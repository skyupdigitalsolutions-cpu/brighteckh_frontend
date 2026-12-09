# Browser smoke tests (Playwright)

Headless Chromium logs in as each role's demo user and opens every screen that role can reach. It fails on a white
screen, a crash, a "not built" placeholder, or a page with no recognisable content. It never asserts on specific data,
so it stays green on any database that has the demo logins.

## Run

You need **both servers up**:

```bash
# 1. API on :3000 (in brightech-jms)
npm run start:dev                       # or: npm run build && node --env-file=.env dist/src/main.js

# 2. Vite on :5173 (in brightech-frontend, another terminal)
npm run dev

# 3. The smoke tests (in brightech-frontend)
export PLAYWRIGHT_DEMO_PASSWORD=...     # the demo logins' password (brightech-jms .env DEMO_LOGIN_PASSWORD); never commit it
npm run test:e2e                        # headless, HTML report in playwright-report/
npm run test:e2e:headed                 # watch it in a real browser window
npm run test:e2e:report                 # open the last HTML report (screenshots + traces of failures)
```

**Faster: run against the production build.** `npm run test:e2e:preview` builds the app, starts `vite preview` on :4173 by
itself, and runs the same tests. You only need the API up, not Vite. It takes about 4 s per screen instead of about 17 s:
the dev server compiles modules on request, and every test opens a fresh browser context. Use this one on every build.

The dev-server run warms Vite once in `e2e/global-setup.ts` before the tests. A cold first page load can take longer than a
test's wait and would look like a white screen.

One-time setup on a new machine: `npx playwright install chromium`.

Optional variables:
- `PLAYWRIGHT_BASE_URL`: the UI origin. Default `http://localhost:5173`.
- `PLAYWRIGHT_API_URL`: the API origin. Default `VITE_API_BASE_URL`, else `http://localhost:3000`.

The demo logins are DEMO-ENG, DEMO-PUR, DEMO-SAL, DEMO-STO, DEMO-MGT, DEMO-FIN and DEMO-ADM. In brightech-jms they come
from `npm run seed:demo-purchase`, `seed:demo-stores` and `seed:demo-mis`.

## How it logs in

No credentials are typed into the UI. For each test, `e2e/support.ts`:

1. Calls `POST /api/auth/login` with the role's login and `PLAYWRIGHT_DEMO_PASSWORD`.
2. Checks `GET /api/auth/me` reports the expected role.
3. Seeds the tokens before the app boots, exactly where the app keeps them: `sessionStorage['bt.access']` and
   `localStorage['bt.refresh']` (see `src/api/http.ts`).

Every test gets a fresh login and browser context. The backend rotates refresh tokens and revokes the chain when an old one
is replayed, so tokens are never shared between tests.

## What a page must show (`expectHealthy`)

- The URL is not `/login`, meaning the session was accepted.
- `#root` has rendered text. The app has no error boundary, so a crashed render is a blank root.
- The role's shell is present: the desktop top nav (`nav[aria-label=Main]`), or the engineer's mobile app bar.
- A page title (`h1`), plus at least one content element: rows / table / card section / form / list, or the loading,
  empty or error state. Any of the four screen states is a pass.
- No "isn't built yet" or placeholder text, and no uncaught page error.

## Coverage

| Spec | Screens |
|---|---|
| `roles/engineer.spec.ts` | My jobs, Returns worklist |
| `roles/purchase.spec.ts` | 10 pills, plus Supplier returns and Sales & Supply Orders / Outwards sub-tabs |
| `roles/sales.spec.ts` | 8 pills (incl. Returns, BR-12) |
| `roles/stores.spec.ts` | 5 pills |
| `roles/management.spec.ts` | 9 pills (incl. the authoriser-only Approvals route) |
| `roles/finance.spec.ts` | 4 pills, plus Supplier AP Invoices / Returns sub-tabs |
| `roles/admin.spec.ts` | 6 pills |
| `details.spec.ts` | 12 detail screens with real ids from the list APIs (see below) |
| `refund-drawer.spec.ts` | Finance refund drawer with missing / null money fields, a 500 and a 401 on the credit-note read: no crash, disabled submit, 401 -> /login |
| `crawl.spec.ts` | **Glitch crawler**, one test per role, at a 1280px laptop width (`CRAWL_WIDTH`; Engineer at 390px): every pill, then every in-app link and tab it finds (budget `CRAWL_BUDGET`, default 70 pages; at most 2 pages of the same shape). Fails on uncaught errors, console errors, the error-boundary card, a blank page, a redirect to /login, any API call >= 400 (except `EXPECTED_404` / `EXPECTED_400`), visible `undefined` / `NaN` / `[object Object]` / `Invalid Date` / `null`, **raw server text** (`raw-text.ts` `RAW_ERROR`: "Cannot GET /api/…", API paths / localhost URLs, "… should not exist" / `x.property`, stack frames, database errors, "Internal server error", "Request failed with status code …"), any **browser-native `<select>`** (its list ignores the dark theme: use the kit's `Select` / `SelectField`), and **layout glitches** (`layout-check.ts`): the page scrolling sideways, any element whose content is wider than its box outside a contained scroll region (truncation with an ellipsis is fine), and text drawn over other text. **Drawers:** it clicks each page's buttons (each label once per role, at most `CRAWL_BUTTONS` = 12 per page; never the top nav, tabs, pagination or sign-out / print / export), checks every drawer that opens, picks its first picker / select option (both are `role=combobox`) or pick-list row and checks it again, then closes it. Read-only: **every API write is aborted in the browser** (`page.route`) except token refresh and invoice previews, and forms are never submitted. Issues print as they are found (`[crawl] ROLE \| kind \| page \| detail`); `CRAWL_DEBUG=1` also prints every click. About 5-30 min per role (Purchase is the longest); run with `--trace=off`. |
| `error-text.spec.ts` | Plain errors + themed dropdowns: simulates an out-of-date server (`GET /api/customers` 404 "Cannot GET …"; Authorisers save 400 "roles.property … should not exist") with `page.route` and checks the screen shows a plain sentence + Try again and no `RAW_ERROR` text; checks Settings › Authorisers has no native `<select>`, its role list opens / closes with Escape in light and dark, and its colours change with the theme. |
| `drawer-layout.spec.ts` | The return drawers whose field rows appear only after a pick: Register customer return (Sales: order → Return qty / Reason / Serial) and Register supplier return (Purchase: PO → GRN → Qty / Narrative), driven to the line inputs and layout-checked at 1280px and 480px (drawer narrowed to the window). Skips if the database has no eligible order / PO. Writes aborted. |

The pill routes come straight from `src/auth/access.ts` (`NAV`), so a new pill is covered automatically.

`details.spec.ts` covers:
- the BR-12 return case on the Purchase, Sales and Finance desks;
- the BR-13 supplier return on the Purchase and Finance desks;
- the sales order on the Purchase and Sales desks;
- the Purchase job workspace and inward receipt;
- the engineer's job;
- the engineer's BR-12 inspection and BR-13 opinion screens.

A detail test whose list is empty on the current database is skipped with the reason, not failed.
