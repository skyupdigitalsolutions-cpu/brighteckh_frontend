# Cross-role flow suite (`e2e/flows`)

Drives the real multi-role workflows **through the UI**: one authenticated browser context per role, all in one test per
lifecycle, asserting every handoff (role A acts → role B sees it in their own queue → role B acts), the role boundaries
(a role without the right never sees the action) and the final money figures as the UI formats them (`₹1,24,500.00`).

| Spec | Lifecycle |
|---|---|
| `00-infra.spec.ts` | Every role's panel opens on the disposable stack (seeded logins, no password typing) |
| `01-repair-job.spec.ts` | Purchase intake → Engineer inspect (+photo) → authorise → PO → Stores receive → repair & test → dispatch → Finance invoice |
| `02-sales-order.spec.ts` | Sales quote → order → Stores receive → Finance product invoice |
| `03-customer-return.spec.ts` | BR-12: Sales register → approve (maker-checker) → quarantine → Engineer inspect → credit note → refund (cap, ₹0 disables "Post refund") |
| `04-supplier-return.spec.ts` | BR-13: Purchase raise → Stores → AP request → Finance posting |
| `05-cash-bill.spec.ts` | No-GSTIN customer sale → Finance issues a CASH_BILL: `CB/<PREFIX>/<seq>/<FY>`, zero tax, total = taxable; tax invoice refused |
| `06-advance-payment.spec.ts` | Order with a 20 % advance: reservation / outward / invoice blocked until Finance confirms the advance receipt, then dispatch + invoice |
| `07-warranty.spec.ts` | Admin sets an assembly's warranty (18 months) → repair job → invoice → BR-09 case and warranty credit note use POD + 18 months |
| `08-unhappy-paths.spec.ts` | 8a Stores quality rejection (accepted / rejected / held split, quarantine, PO state) · 8b partial delivery (short POD, damaged, invoiceable qty) · 8c partial customer return (1 of 3, over-return refused) |
| `09-replacement-outward.spec.ts` | BR-12 return with remedy REPLACE → replacement outward (ROUT-…) ships, delivers, links back to the RMA → case closed |
| `10-management-admin.spec.ts` | Management walks every /mg screen: run data visible, read-only, NO supplier cost in the page OR in any API response · Admin changes a policy, it saves and persists, then is restored |
| `11-password-reset.spec.ts` | Login "Forgot password?" (same answer for known / unknown login) → Admin › Users › Reset password (temporary password shown once) → the user's open session ends → temporary sign-in is forced to Set a new password (weak refused) → used temporary password dead · audit names the admin, never the password · non-admin refused |

## Isolated data — never the Neon tester dataset

`e2e/flows/stack.mjs` brings up a **disposable stack** and the suite refuses any non-local database (`assertDisposable`):

1. Postgres 15 in a throwaway Docker container (`brightech-e2e-flows-pg`, host port 5434, data on tmpfs: nothing survives).
2. All `brightech-jms` migrations applied to it, then `POST /api/dashboard/seed` (company BLR, ledger locations, calendar,
   entity profile) and the client-config seed.
3. The built API (`brightech-jms/dist/src/main.js`) on port 3100, pointed at that DB, CORS = the preview origin.
4. This app's production build (`dist-e2e/`, compiled with `VITE_API_BASE_URL=http://localhost:3100`) served by
   `vite preview` on port 4174.

Each flow then seeds **its own** employees (one login per role, suffixed with a per-run id), customer, supplier, items and
assembly, and asserts only on those. Nothing is shared between flows or runs.

## Run

Needs Docker Desktop running and the API built (`cd ../brightech-jms && npm run build`).

```bash
npm run test:e2e:flows                 # stack up -> build + preview -> all flows -> stack down
npm run test:e2e:flows -- 03-customer  # one flow
FLOW_KEEP=1 npm run test:e2e:flows     # leave the stack up afterwards (inspect: docker exec brightech-e2e-flows-pg psql -U bt -d bt_e2e)
npm run test:e2e:flows:report          # HTML report (steps, screenshots, videos, traces)
```

Iterating: `npm run flows:stack -- up` once, serve the preview yourself, then run flows with
`node e2e/flows/locked.mjs <spec> --reporter=line` (sets `FLOW_STACK=external FLOW_REUSE_UI=1` and takes a lock so two runs
never start browsers at the same time). `npm run flows:stack -- down` removes everything.

Ports/paths: `FLOW_DB_PORT` (5434), `FLOW_API_PORT` (3100), `FLOW_UI_PORT` (4174), `BRIGHTECH_JMS_DIR` (`../brightech-jms`).

## What you get per flow (`test-results/flows/<test>/`)

- `trace.zip` — every role panel, step by step: `npx playwright show-trace test-results/flows/<test>/trace.zip`
- `video-<role>/*.webm` — one video per role panel
- `step-NN-<role>-<what>.png` — a full-page screenshot after every step
- `test-results/flows/matrix.md` / `matrix.json` — the flow × role pass/fail matrix (also printed at the end of the run)

## Conventions (`fx.ts`)

- `step(panel, '[what]', fn)` is titled `[ROLE] what`, screenshots the panel, and **fails on any API error response or page
  error** that panel saw during the step (every error toast / FormErrors in this app comes from one). A negative check
  passes `{ expectError: /.../ }` — then that error must happen and nothing else.
- `apiStep(user, 'what', fn)` is a step done through the API, titled `[ROLE] (api) what`. Used only for preconditions and
  connective steps that are not the handoff under test, or where the UI has no screen (recorded as a `gap` annotation).
  The matrix counts `ui` and `api` steps separately so UI coverage is never overstated.
- Planned roles are declared on the test (`annotation: { type: 'roles', ... }`) so the matrix can say "not reached".

## Findings from the first runs (3 Dec 2026)

Fixed in `src/` (each now covered by a flow):
- **A · Hidden required fields in drawers.** `CompactInput` (src/pages/supply/order/ui.tsx) always added `w-full`, so a
  caller's fixed width (`w-[110px] shrink-0`) lost and the field beside it collapsed to zero width: Reason in *Register
  return*, Serial / Discrepancy in *Record receipt*, Narrative in *Register supplier return*. Flows 3 and 4.
- **C · Same-minute proof of delivery refused.** The POD drawer sent the picked minute's first second, which fell before a
  dispatch in the same minute (DB: dispatch <= delivered_at <= now). It now sends min(end of the picked minute, now). Flow 2
  records the POD straight after dispatch.
- **Invoice preview flashed "refused" after issue.** The preview query sat under the `['supply']` key that every supply
  mutation invalidates, so issuing refetched it for a fully invoiced order (400). Flow 2.

- **C2 · Same-minute replacement delivery refused** (round 2). The BR-12 replacement-delivery drawer had the same defect
  as C; both drawers now use `minuteInputToIso` (src/lib/datetime.ts). Flow 9.

Known, not changed (decision pending):
- **B · No Reserve / Authorise sourcing button on a fresh sales-order line.** The button shows only when
  `reservation_pending_qty > 0`, which the view defines as quantity already REQUESTED (0 on a new line)
  (src/pages/supply/order/OrderDetailPage.tsx lineAction). Flow 2 reserves / sources through the API (`gap` + `bug` notes).

UI gaps (the flow uses an `(api)` step and records a `gap` annotation):
- Repair: Engineer *My jobs* does not list a newly assigned job (GET /api/my-jobs exists but is unused); no UI for the
  BR-08 repair dispatch batch / delivery challan; no UI to preview or issue a repair tax invoice; the invoice detail page
  shows no lines for a repair invoice (it maps `sales_lines` only).
- Items: no screen or API field sets an item's HSN (product invoicing requires it) — flows set it by SQL on their own item.
- Stores' quarantine list shows GRN holds only, not customer-return units (flow 3 checks them on Stores › Inventory).
- No screen records a customer payment receipt (`POST /payments`); the Confirm-advance drawer only lists receipts (flow 6).
- A BR-12 replacement outward has no screen of its own; the ROUT → RMA link shows only on the return case (flow 9).
- Warranty months show only in Admin › Settings › Warranty: not on the job, the invoice or its print data; no UI for
  repair proof of delivery, BR-09 after-sales cases or the repair credit note (flow 7).
- BR-02 `assemblies` (repair) have no master screen; Masters › Assemblies reads the BR-01 Assembly Master (flow 10).
- Finding, not a bug: under the DISPATCH trigger, shipped-but-damaged or short-delivered units stay invoiceable (backend
  open decision G20, flow 8b).
