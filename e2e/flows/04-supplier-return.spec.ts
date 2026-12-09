// 4 · BR-13 supplier return & AP recovery (brightech-jms CLAUDE.md §4m), across Purchase (registrant + a second Purchase
// authoriser: maker-checker), Stores / Quality and Finance (the configured AP officer).
//
// Precondition (api): Item Master item, BR-11 sales order -> BR-06 sourcing -> supplier PO of 10 @ ₹62,250 for THIS run's
// ACTIVE supplier -> released + acknowledged -> Stores GRN counting 6 (not posted).
// UI: Stores posts the GRN (4 accepted -> MAIN, 2 rejected -> QUARANTINE) and sees them in Quarantine -> Purchase registers the
// return on the quarantine qty (+ defect photo) -> a SECOND Purchase authorises (SRN) -> Purchase raises the formal claim,
// creates the VOUT outward, pack-checks, packing photo, hands over (ledger: quarantine -> supplier return) -> Stores sees the
// quarantine line "Returned to supplier" -> Purchase records the supplier acknowledgement + a VENDOR_CREDIT remedy ->
// Finance registers the original supplier invoice on the case -> Purchase requests the AP action -> Finance posts it from
// its Supplier AP inbox -> Purchase sees the remedy VERIFIED, records the settlement mail and closes the case.
//
// Note (follows what the app really does, §4m): the vendor outward / pack / handover is a PURCHASE action (13B) — Stores
// has no BR-13 screen; its part is the GRN disposition into quarantine and seeing the quarantine outcome.
import { expect, test } from '@playwright/test';
import {
  RUN, apiAs, apiStep, closeDb, closePanels, createCustomer, createSupplier, createTeam, createUser, drawer, go, openPanel, rupees, sql, step,
} from './fx';
import { createItem, evidence, findOnPages, png, supplierPoWithGrn, uploadInputOf } from './lib/supplier-returns';
import { chooseOption } from './lib/sales';

test.afterAll(closeDb);

const RATE = 62_250; // rupees per unit on the PO (PO lines carry no tax)
const PO_QTY = 10;
const TAXABLE = BigInt(PO_QTY * RATE * 100); // 6,22,500.00
const TAX = (TAXABLE * 18n) / 100n; // 1,12,050.00
const TOTAL = TAXABLE + TAX; // 7,34,550.00
// AP line cap (§4m) = qty x PO rate x 100 x invoice total / taxable = 2 x 62,250 x 1.18 = ₹1,46,910.00
const CREDIT = (2n * BigInt(RATE) * 100n * TOTAL) / TAXABLE;
const rupeesInput = (p: bigint) => (p % 100n === 0n ? String(p / 100n) : `${p / 100n}.${String(p % 100n).padStart(2, '0')}`);

test('4 · Supplier return (BR-13): raise → stores → AP request → Finance posting',
  { annotation: { type: 'roles', description: 'PURCHASE,STORES_QUALITY,FINANCE' } },
  async ({ browser }, info) => {
    const t = await createTeam('SR');
    const purchase2 = await createUser('PURCHASE', 'SR-PUR2'); // maker-checker: the authoriser is never the registrant

    // ---------------------------------------------------------------- preconditions (api)
    const { supplier, item, po, grn } = await apiStep(t.purchase, 'seed: supplier, item, SO -> supplier PO 10 @ ₹62,250 -> Stores GRN of 6', async () => {
      // canonical_supplier_master_live is UNSET (NULL) in the client config seed: the formal claim (and so every AP request)
      // is BLOCKED until it is true. Set only when unset — never overwrite a configured value.
      await sql(`UPDATE company_policy_config SET canonical_supplier_master_live = true
                  WHERE company_id = (SELECT id FROM legal_entities WHERE entity_code='BLR') AND canonical_supplier_master_live IS NULL`);
      const cfg = (await sql<{ ap: string | null; ret: string | null; master: boolean | null }>(
        `SELECT supplier_refund_authority_role AS ap, supplier_return_authority_role AS ret, canonical_supplier_master_live AS master
           FROM company_policy_config WHERE company_id = (SELECT id FROM legal_entities WHERE entity_code='BLR')`))[0];
      expect(cfg, 'client config: AP officer FINANCE, return authority PURCHASE, Supplier Master live').toEqual({ ap: 'FINANCE', ret: 'PURCHASE', master: true });
      const customer = await createCustomer('SR');
      // fx.createSupplier: supplier_code 'FL-SUP-<label>-<RUN>' must fit varchar(20) -> a 1-char label
      const supplier = await createSupplier('R');
      const item = await createItem(t, 'SR');
      const { po, grn } = await supplierPoWithGrn(t, { customerId: customer.id, supplier, itemId: item.id, qty: PO_QTY, rate: RATE, received: 6 });
      return { supplier, item, po, grn };
    });

    const pur = await openPanel(browser, info, t.purchase);
    const pur2 = await openPanel(browser, info, purchase2);
    const sto = await openPanel(browser, info, t.stores);
    const fin = await openPanel(browser, info, t.finance);
    const quarantineRow = () => sto.page.getByRole('row').filter({ has: sto.page.getByRole('link', { name: `${grn.grn_number} · line 1`, exact: true }) });

    // ---------------------------------------------------------------- Stores: GRN disposition -> quarantine
    await step(sto, `posts ${grn.grn_number}: 4 accepted → main store, 2 rejected → quarantine (photo gate)`, async () => {
      await go(sto, `/st/grns/${grn.id}`);
      const p = sto.page;
      await expect(p.getByRole('heading', { name: 'Inspect & post · line 1' })).toBeVisible();
      await p.locator('input[type=file]').first().setInputFiles(png('grn-line.png'));
      await expect(p.getByText('1 photo attached')).toBeVisible();
      await p.getByLabel('Accept', { exact: true }).fill('4');
      await p.getByLabel('Reject', { exact: true }).fill('2');
      await p.getByLabel('Hold', { exact: true }).fill('0');
      await p.getByRole('button', { name: 'Post line' }).click();
      await expect(p.getByText('Line posted')).toBeVisible();
      await expect(p.getByText(/2 NOS → QUARANTINE/)).toBeVisible();
    });
    await step(sto, 'sees the 2 rejected units in Quarantine: "Supplier return by Purchase", no Stores action', async () => {
      await go(sto, '/st/quarantine');
      await findOnPages(sto.page, quarantineRow(), `quarantine row ${grn.grn_number} · line 1`);
      const row = quarantineRow();
      await expect(row).toContainText('2 NOS');
      await expect(row).toContainText('Rejected', { ignoreCase: true });
      await expect(row).toContainText('Supplier return by Purchase');
      await expect(row.getByRole('button')).toHaveCount(0); // read-only: the return is Purchase's
    });

    // ---------------------------------------------------------------- Purchase: register the return
    let caseId = '';
    await step(pur, `registers a supplier return on ${po.po_number} / ${grn.grn_number}: 2 from quarantine (failed inspection)`, async () => {
      const p = pur.page;
      await go(pur, '/p/returns/supplier');
      await p.getByRole('button', { name: 'Register supplier return' }).first().click();
      const dlg = drawer(p, 'Register supplier return');
      await dlg.getByPlaceholder('PO number, supplier, job, sales order').fill(po.po_number);
      await dlg.getByText(po.po_number, { exact: true }).click();
      await expect(dlg.getByText('Supplier from the PO.')).toBeVisible();
      await dlg.getByRole('radio', { name: new RegExp(`^${grn.grn_number} · 6 received`) }).click();
      const box = dlg.locator('div').filter({ has: p.getByText('Quarantine', { exact: true }) }).filter({ has: p.getByLabel('Qty') }).last();
      await expect(box).toContainText('up to 2 (GRN)');
      await box.getByLabel('Qty').fill('2');
      const narrative = box.getByLabel('Narrative');
      const narrativeUsable = await narrative.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false);
      // APP BUG (layout): RegisterSupplierReturnDrawer.tsx:147 passes className "w-[90px] shrink-0" to CompactInput, whose root
      // already has "w-full" (src/pages/supply/order/ui.tsx:185; cx() does not merge Tailwind classes) -> the Qty field takes
      // the whole row and the required Narrative input (line 148) is squeezed to zero width: a user cannot type it, so a
      // supplier return cannot be registered through the UI. Fails the test (soft) and continues via the API so the rest of
      // the BR-13 handoffs are still exercised.
      expect.soft(narrativeUsable, 'APP BUG: Register supplier return drawer — the required "Narrative" input is not visible '
        + '(Qty CompactInput "w-[90px]" overridden by its own "w-full": RegisterSupplierReturnDrawer.tsx:147 / supply/order/ui.tsx:185)').toBe(true);
      if (narrativeUsable) {
        await narrative.fill(`Coil open on 2 units at incoming QC (${RUN})`);
        await dlg.getByRole('radio', { name: 'Failed inspection' }).click();
        await dlg.getByLabel('Problem description').fill(`2 relays failed incoming inspection — return to ${supplier.legal_name}`);
        await dlg.getByRole('button', { name: 'Register', exact: true }).click();
        await expect(p).toHaveURL(/\/p\/returns\/supplier\/[0-9a-f-]{36}$/);
        caseId = p.url().split('/').pop()!;
      } else {
        test.info().annotations.push({ type: 'gap', description: 'BR-13 register: Narrative input squeezed to 0 width (RegisterSupplierReturnDrawer.tsx:147-148, CompactInput w-full in supply/order/ui.tsx:185) — return registered via API' });
        await dlg.getByRole('button', { name: 'Cancel' }).click();
        await expect(dlg).toHaveCount(0);
      }
    });
    if (!caseId) {
      caseId = await apiStep(t.purchase, 'registers the supplier return (UI drawer unusable, see gap)', async () => (await apiAs<{ id: string }>(
        t.purchase, 'POST', '/supplier-returns', {
          po_id: po.id, grn_id: grn.id, problem_description: `2 relays failed incoming inspection — return to ${supplier.legal_name}`,
          lines: [{ grn_line_id: grn.lines[0].id, source_location: 'QUARANTINE', qty: 2, reason_code: 'FAILED_INSPECTION', narrative: `Coil open on 2 units at incoming QC (${RUN})` }],
        })).id);
    }
    await step(pur, 'sees the draft return (REGISTERED, no SRN yet)', async () => {
      const p = pur.page;
      await go(pur, `/p/returns/supplier/${caseId}`);
      await expect(p.getByRole('heading', { level: 1, name: 'Supplier return (draft)' })).toBeVisible();
      await expect(p.getByText(`${po.po_number} · ${grn.grn_number}`, { exact: false }).first()).toBeVisible();
      await expect(p.getByText('Failed inspection', { exact: false }).first()).toBeVisible();
    });
    await step(pur, 'adds the defect photo; cannot authorise own registration (maker-checker)', async () => {
      const p = pur.page;
      await uploadInputOf(p.getByRole('button', { name: 'Add defect photo' })).setInputFiles(png('defect-1.png'));
      await expect(p.getByText('1 DEFECT PHOTO')).toBeVisible();
      await expect(p.getByText('You registered this return')).toBeVisible();
      await expect(p.getByRole('button', { name: 'Authorise / reject / hold' })).toHaveCount(0);
    });

    // ---------------------------------------------------------------- Purchase (2nd): authorise
    let srn = '';
    await step(pur2, 'sees the draft return in Supplier returns ("Awaiting the supplier-return authoriser") and authorises it → SRN', async () => {
      const p = pur2.page;
      await go(pur2, '/p/returns/supplier');
      await p.getByPlaceholder('SRN, PO, GRN, supplier').fill(supplier.legal_name);
      const row = p.getByRole('row').filter({ hasText: po.po_number });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('Draft');
      await expect(row).toContainText('Awaiting the supplier-return authoriser');
      await row.click();
      await expect(p).toHaveURL(new RegExp(`/p/returns/supplier/${caseId}$`));
      await p.getByRole('button', { name: 'Authorise / reject / hold' }).click();
      const dlg = drawer(p, 'Decide supplier return');
      await dlg.getByRole('radio', { name: 'Authorise' }).click();
      await dlg.getByLabel('Reason').fill('QC report and photo confirm the coil failure');
      await dlg.getByRole('button', { name: 'Authorise · assign SRN' }).click();
      await expect(dlg).toHaveCount(0);
      const h1 = p.getByRole('heading', { level: 1 });
      await expect(h1).toHaveText(/^SRN-BLR-\d{6}$/);
      srn = (await h1.textContent())!.trim();
    });

    // ---------------------------------------------------------------- Purchase: formal claim + vendor outward (13B)
    await step(pur, `raises the formal claim on ${srn || 'the SRN'}`, async () => {
      const p = pur.page;
      await p.reload();
      await expect(p.getByRole('heading', { level: 1, name: srn })).toBeVisible();
      await p.getByRole('button', { name: 'Raise formal claim' }).click();
      const dlg = drawer(p, 'Raise formal supplier claim');
      await evidence(dlg, 'claim-letter.png');
      await dlg.getByLabel('Supplier claim / RMA reference (optional)').fill(`SUP-RMA-${RUN}`);
      await dlg.getByRole('button', { name: 'Raise claim' }).click();
      await expect(dlg).toHaveCount(0);
      await expect(p.getByText(`supplier ref SUP-RMA-${RUN}`, { exact: false })).toBeVisible();
    });
    await step(pur, 'creates the VOUT outward (courier), pack-checks the line and adds the packing photo', async () => {
      const p = pur.page;
      await p.getByRole('button', { name: 'Create outward' }).click();
      let dlg = drawer(p, 'Create supplier outward');
      await dlg.getByRole('radio', { name: 'Courier' }).click();
      await dlg.getByLabel('Carrier (optional)').fill('Flow Courier');
      await dlg.getByLabel('Tracking / AWB (required for COURIER by handover)').fill(`AWB-${RUN}`);
      await expect(dlg.getByLabel('Qty')).toHaveValue('2');
      await dlg.getByRole('button', { name: 'Create draft outward' }).click();
      await expect(dlg).toHaveCount(0);
      await expect(p.getByText(/^VOUT-BLR-\d{6}$/)).toBeVisible();
      await p.getByRole('button', { name: 'Pack check' }).click();
      dlg = drawer(p, 'Pack check');
      await dlg.getByLabel('Part number').fill(item.code);
      await dlg.getByLabel('Serial(s) (when serialised)').fill(`SN-${RUN}`);
      await dlg.getByLabel('Quantity packed').fill('2');
      await dlg.getByRole('button', { name: 'Confirm packed' }).click();
      await expect(dlg).toHaveCount(0);
      await expect(p.getByText(`PACKED · SN-${RUN}`)).toBeVisible();
      await uploadInputOf(p.getByRole('button', { name: 'Add packing photo' })).setInputFiles(png('packing-1.png'));
      await expect(p.getByText('1 PACKING PHOTO')).toBeVisible();
    });
    await step(pur, 'hands the quarantine goods over to the courier (ledger: quarantine → supplier return)', async () => {
      const p = pur.page;
      await p.getByRole('button', { name: 'Hand over to supplier' }).click();
      const dlg = drawer(p, 'Hand over to the supplier');
      await dlg.getByLabel('Collected by').fill('Flow Courier rider');
      await evidence(dlg, 'handover-receipt.png');
      await expect(dlg.getByLabel('Tracking / AWB', { exact: true })).toHaveValue(`AWB-${RUN}`);
      await dlg.getByRole('button', { name: 'Record handover' }).click();
      await expect(dlg).toHaveCount(0);
      await expect(p.getByText('Collected by Flow Courier rider', { exact: false })).toBeVisible();
      await expect(p.getByText(/Ledger: 2 out of Quarantine → supplier return · acknowledged/)).toBeVisible();
      const j = await sql<{ n: number }>(
        `SELECT count(*)::int AS n FROM fdn_inventory_journal WHERE movement_type='SUPPLIER_RETURN' AND reference_kind='BR13_VENDOR_OUTWARD'
            AND item_id=$1 AND qty=2`, [item.id]);
      expect(j[0].n, 'one SUPPLIER_RETURN ledger movement of 2').toBe(1);
    });

    // ---------------------------------------------------------------- Stores: sees the outcome; no Purchase/AP action
    await step(sto, 'sees the quarantine line "Returned to supplier"; the supplier-return screens are not open to Stores', async () => {
      const p = sto.page;
      await go(sto, '/st/quarantine');
      await findOnPages(p, quarantineRow().filter({ hasText: 'Returned to supplier' }), `returned quarantine row ${grn.grn_number} · line 1`);
      await expect(quarantineRow()).toContainText('Returned to supplier');
      await expect(quarantineRow().getByRole('button')).toHaveCount(0);
      await p.goto(`/p/returns/supplier/${caseId}`);
      await expect(p).toHaveURL(/\/st(\/|$)/); // RoleGate sends Stores home
      await expect(p.getByRole('button', { name: /Request AP action/ })).toHaveCount(0);
      await expect(p.getByRole('button', { name: 'Create outward' })).toHaveCount(0);
    });

    // ---------------------------------------------------------------- Purchase: supplier ack + remedy
    await step(pur, 'records the supplier acknowledgement (2 accepted) and a VENDOR_CREDIT remedy of ' + rupees(CREDIT), async () => {
      const p = pur.page;
      await p.getByRole('button', { name: 'Record ack' }).click();
      let dlg = drawer(p, 'Supplier acknowledgement');
      await dlg.getByLabel('Accepted').fill('2');
      await dlg.getByLabel('Supplier reference (optional)').fill(`SUP-ACK-${RUN}`);
      await evidence(dlg, 'supplier-ack.png');
      await dlg.getByRole('button', { name: 'Record acknowledgement' }).click();
      await expect(dlg).toHaveCount(0);
      await expect(p.getByText('Supplier ack 2 / 2')).toBeVisible();

      await p.getByRole('button', { name: 'Record remedy' }).click();
      dlg = drawer(p, 'Record supplier remedy');
      await dlg.getByRole('radio', { name: 'Vendor credit' }).click();
      await dlg.getByLabel('Quantity').fill('2');
      await dlg.getByLabel('Amount (₹)').fill(rupeesInput(CREDIT));
      await dlg.getByLabel('Reason').fill('Supplier issues a credit note for the 2 failed relays');
      await dlg.getByRole('button', { name: 'Record remedy' }).click();
      await expect(dlg).toHaveCount(0);
      await expect(p.getByText('VENDOR CREDIT', { exact: true })).toBeVisible();
      await expect(p.getByText(rupees(CREDIT), { exact: true }).first()).toBeVisible();
      await expect(p.getByText('PENDING', { exact: true })).toBeVisible();
      // AP request needs the original supplier invoice (Finance enters it): the request button is there, the drawer says so
      await expect(p.getByRole('button', { name: `Request AP action · ${rupees(CREDIT)} left` })).toBeVisible();
      await expect(p.getByText('None registered — Finance registers it.')).toBeVisible();
    });

    // ---------------------------------------------------------------- Finance: register the original supplier invoice
    await step(fin, `finds ${srn} in Supplier AP → Supplier returns and registers the original supplier invoice (${rupees(TOTAL)})`, async () => {
      const p = fin.page;
      await go(fin, '/f/supplier-ap/returns');
      await expect(p.getByRole('button', { name: 'Register supplier return' })).toHaveCount(0); // Finance can't raise a return
      await p.getByPlaceholder('SRN, PO, GRN, supplier').fill(srn);
      const row = p.getByRole('row').filter({ hasText: srn });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(supplier.legal_name);
      await row.click();
      await expect(p.getByRole('heading', { level: 1, name: srn })).toBeVisible();
      await expect(p.getByText(`PO rate`)).toHaveCount(0); // supplier unit cost is Purchase-only
      await expect(p.getByRole('button', { name: 'Record remedy' })).toHaveCount(0);
      await expect(p.getByRole('button', { name: /Request AP action/ })).toHaveCount(0);
      await p.getByRole('button', { name: 'Register', exact: true }).click();
      const dlg = drawer(p, 'Register original supplier invoice');
      await dlg.getByLabel('Supplier invoice number').fill(`SINV-${RUN}`);
      await dlg.getByLabel('Taxable (₹)').fill(rupeesInput(TAXABLE));
      await dlg.getByLabel('Tax (₹)').fill(rupeesInput(TAX));
      await expect(dlg.getByText(`Total ${rupees(TOTAL)}`)).toBeVisible();
      await dlg.getByLabel('Paid to the supplier (₹)').fill(rupeesInput(TOTAL));
      await evidence(dlg, 'supplier-invoice.png');
      await dlg.getByRole('button', { name: 'Register invoice' }).click();
      await expect(dlg).toHaveCount(0);
      await expect(p.getByText(`Total ${rupees(TOTAL)} · paid ${rupees(TOTAL)} · credited ${rupees(0)} · refunded ${rupees(0)}`)).toBeVisible();
    });

    // ---------------------------------------------------------------- Purchase: AP request
    await step(pur, `requests the vendor credit of ${rupees(CREDIT)} against SINV-${RUN}; no Finance "Post" action`, async () => {
      const p = pur.page;
      await p.reload();
      await expect(p.getByText(`Total ${rupees(TOTAL)} · paid ${rupees(TOTAL)} · credited ${rupees(0)} · refunded ${rupees(0)}`)).toBeVisible();
      await p.getByRole('button', { name: `Request AP action · ${rupees(CREDIT)} left` }).click();
      const dlg = drawer(p, 'Request vendor credit');
      await expect(dlg.getByText(`remedy ${rupees(CREDIT)}`, { exact: false })).toBeVisible();
      await chooseOption(dlg, p, 'Original supplier invoice',
        `SINV-${RUN} · total ${rupees(TOTAL)} · paid ${rupees(TOTAL)} · credited ${rupees(0)}`);
      await expect(dlg.getByLabel('Amount (₹)')).not.toHaveValue('');
      await dlg.getByLabel('Amount (₹)').fill(rupeesInput(CREDIT));
      await dlg.getByRole('button', { name: 'Request AP action' }).click();
      await expect(dlg).toHaveCount(0);
      await expect(p.getByText('Credit request', { exact: true })).toBeVisible();
      await expect(p.getByRole('button', { name: /Request AP action/ })).toHaveCount(0); // fully requested
      await expect(p.getByRole('button', { name: 'Post', exact: true })).toHaveCount(0); // posting is Finance's
    });

    // ---------------------------------------------------------------- Finance: AP inbox -> post
    const ext = `VCN-${RUN}`;
    await step(fin, `sees the ${srn} vendor credit (${rupees(CREDIT)}) in its Supplier AP inbox and posts it`, async () => {
      const p = fin.page;
      await go(fin, '/f/supplier-ap');
      const row = p.getByRole('row').filter({ has: p.getByRole('link', { name: srn, exact: true }) });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(supplier.legal_name);
      await expect(row).toContainText('Vendor credit');
      await expect(row).toContainText(`SINV-${RUN}`);
      await expect(row).toContainText(rupees(CREDIT));
      await expect(row).toContainText(t.purchase.name);
      await row.getByRole('button', { name: 'Verify & post' }).click();
      const dlg = drawer(p, 'Post vendor credit');
      await expect(dlg.getByText(`${srn} · ${supplier.legal_name} · ${rupees(CREDIT)} on SINV-${RUN}`)).toBeVisible();
      await expect(dlg.getByLabel('Bank / UTR reference')).toHaveCount(0); // a credit needs no bank reference
      await dlg.getByLabel('Posted AP document reference').fill(ext);
      await dlg.getByRole('button', { name: 'Verify & post' }).click();
      await expect(dlg).toHaveCount(0);
      await expect(p.getByRole('link', { name: srn, exact: true })).toHaveCount(0); // gone from "To post"
    });
    await step(fin, `sees the posting and the invoice credited ${rupees(CREDIT)}`, async () => {
      const p = fin.page;
      await go(fin, '/f/supplier-ap/invoices');
      const inv = p.getByRole('row').filter({ hasText: `SINV-${RUN}` });
      await expect(inv).toHaveCount(1);
      await expect(inv).toContainText(po.po_number);
      await expect(inv).toContainText(rupees(TOTAL));
      await expect(inv).toContainText(rupees(CREDIT));
      await go(fin, `/f/supplier-ap/returns/${caseId}`);
      await expect(p.getByText(`· ${ext} ·`, { exact: false })).toBeVisible();
      await expect(p.getByRole('button', { name: 'Post', exact: true })).toHaveCount(0);
      await expect(p.getByText(`credited ${rupees(CREDIT)}`, { exact: false })).toBeVisible();
    });

    // ---------------------------------------------------------------- Purchase: verified -> communication -> close
    await step(pur, 'sees the credit posted (remedy VERIFIED), records the settlement mail and closes the case', async () => {
      const p = pur.page;
      await p.reload();
      await expect(p.getByText('VERIFIED', { exact: true })).toBeVisible();
      await expect(p.getByText(`· ${ext} ·`, { exact: false })).toBeVisible();
      await p.getByRole('button', { name: 'Record', exact: true }).click();
      let dlg = drawer(p, 'Record supplier communication');
      await dlg.getByRole('radio', { name: 'Settlement' }).click();
      await dlg.getByRole('radio', { name: 'Email' }).click();
      await dlg.getByLabel('Summary').fill(`Supplier confirmed credit note ${ext} for ${rupees(CREDIT)}`);
      await dlg.getByRole('button', { name: 'Record', exact: true }).click();
      await expect(dlg).toHaveCount(0);
      await p.getByRole('button', { name: 'Close supplier return' }).click();
      dlg = drawer(p, 'Close supplier return');
      await evidence(dlg, 'closure-review.png');
      await dlg.getByLabel('Closure reason').fill(`Recovered ${rupees(CREDIT)} vendor credit; goods back with the supplier`);
      await dlg.getByRole('button', { name: 'Close case' }).click();
      await expect(dlg).toHaveCount(0);
      await expect(p.getByRole('heading', { name: 'Closed' })).toBeVisible();
      const st = await sql<{ status: string; paid: string }>(
        `SELECT c.status, (SELECT sum(ps.amount_paise)::text FROM br08_supplier_ap_postings ps JOIN br13_ap_requests r ON r.id = ps.ap_request_id WHERE r.case_id = c.id) AS paid
           FROM br13_cases c WHERE c.id = $1`, [caseId]);
      expect(st[0]).toEqual({ status: 'CLOSED', paid: CREDIT.toString() });
    });

    await closePanels(pur, pur2, sto, fin);
  });
