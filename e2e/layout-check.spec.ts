// Fixture test for the crawler's layout checks (e2e/layout-check.ts): known-bad label / value rows must be flagged, the
// fixed versions must not. Static HTML with inline styles equivalent to the Tailwind classes involved (no app page needed).
import { expect, test } from '@playwright/test';
import { layoutIssues } from './layout-check';

const LONG = 'PRFQ-000115 · Sri Venkateswara Electronics Private Limited, Peenya Industrial Area';
const row = (label: string, value: string) => `<div style="display:flex;width:320px;gap:8px;align-items:flex-start;font:14px/20px sans-serif">${label}${value}</div>`;

test.describe('layout check fixtures', () => {
  test('old SumRow (label min-w-px flex-1, value shrink-0 nowrap): long value is flagged', async ({ page }) => {
    // The "Cost & margin" card bug, 12 Dec 2026: label "PO reference" squeezed under the long offer label.
    await page.setContent(row(
      '<p style="min-width:1px;flex:1 1 0%;margin:0">Pricing reference</p>',
      `<p style="flex-shrink:0;white-space:nowrap;margin:0">${LONG}</p>`,
    ));
    const kinds = (await layoutIssues(page, null)).map((i) => i.kind);
    expect(kinds.some((k) => k === 'text-overlap' || k === 'squeezed-text')).toBe(true);
  });

  test('same row clipped by overflow:hidden (label silently disappears) is flagged as squeezed-text', async ({ page }) => {
    await page.setContent(row(
      '<p style="min-width:1px;flex:1 1 0%;margin:0;overflow:hidden">Procurement offer</p>',
      `<p style="flex-shrink:0;white-space:nowrap;margin:0;overflow:hidden">${LONG}</p>`,
    ));
    const kinds = (await layoutIssues(page, null)).map((i) => i.kind);
    expect(kinds).toContain('squeezed-text');
  });

  test('two labels absolutely positioned on top of each other are flagged as text-overlap', async ({ page }) => {
    await page.setContent('<div style="position:relative;width:300px;height:40px;font:14px/20px sans-serif">'
      + '<span style="position:absolute;left:0;top:0">Offer reference</span><span style="position:absolute;left:20px;top:2px">Supplier name</span></div>');
    expect((await layoutIssues(page, null)).map((i) => i.kind)).toContain('text-overlap');
  });

  test('fixed SumRow (label own column, value wraps right-aligned) is clean', async ({ page }) => {
    await page.setContent(row(
      '<p style="max-width:60%;flex-shrink:0;margin:0">Pricing reference</p>',
      `<p style="min-width:0;flex:1 1 0%;text-align:right;overflow-wrap:anywhere;margin:0">${LONG}</p>`,
    ));
    expect(await layoutIssues(page, null)).toEqual([]);
  });

  test('visually-hidden text and 1-2 character badges are not squeezed-text', async ({ page }) => {
    await page.setContent('<div style="font:14px/20px sans-serif">'
      + '<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">Screen reader label</span>'
      + '<span style="display:inline-block;width:12px">3</span></div>');
    expect((await layoutIssues(page, null)).filter((i) => i.kind === 'squeezed-text')).toEqual([]);
  });
});
