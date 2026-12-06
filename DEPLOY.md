# Deploy: Brightech JMS UI → Cloudflare Workers (staging)

A static Vite build (`dist/`) served as Cloudflare Workers static assets. It talks to the API on Railway (see `DEPLOY.md`
in brightech-jms).

## Live addresses (staging)

| What | URL |
|---|---|
| Frontend (Cloudflare) | `https://brighteckh-frontend.skyupdigitalsolutions.workers.dev` |
| API (Railway) | `https://brighteckhbackend-production.up.railway.app` (health: `/api/health`) |

If either address changes, update this table, the backend `DEPLOY.md` and the comment in `src/api/http.ts`.

## What the repo already defines

| File | Purpose |
|---|---|
| `wrangler.jsonc` | Worker `brighteckh-frontend`, serves `./dist` as static assets. **SPA fallback** (`not_found_handling: single-page-application`): unknown paths return `index.html`, so deep links such as `/p/returns/<id>` and browser refresh work. |
| `package.json` `engines` + `.nvmrc` | Node 22.x |
| `vercel.json` | Left over from an earlier Vercel setup; Cloudflare ignores it. |

Build command: `npm run build` (typecheck + `vite build` → `dist/`). Deploy command: `npx wrangler deploy`.

## Build variable (Cloudflare → Workers & Pages → brighteckh-frontend → Settings → Build → Variables)

| Key | Value | Notes |
|---|---|---|
| `VITE_API_BASE_URL` | `https://brighteckhbackend-production.up.railway.app` | **No `/api` suffix needed** (the app adds `/api`; a value ending in `/api` is also accepted). **Build-time:** Vite bakes it into the bundle, so it must be a *build* variable (not a runtime Worker variable), and after changing it you must **rebuild / redeploy**. If it is missing, the app refuses to start and the browser console says so. |

No other variables are needed: the app has no secrets, and identity / role / company always come from the API.

## Steps

1. Deploy the API first and confirm `https://brighteckhbackend-production.up.railway.app/api/health` returns
   `{"status":"ok","db":"up",...}`.
2. Cloudflare → the `brighteckh-frontend` Worker, connected to this repo (branch `main`). Build command
   `npm run build`, deploy command `npx wrangler deploy`.
3. Set the `VITE_API_BASE_URL` build variable above, then deploy.
4. In Railway, `CORS_ORIGIN` must contain exactly `https://brighteckh-frontend.skyupdigitalsolutions.workers.dev`
   (no trailing slash); redeploy the API after changing it. Without it the browser blocks every API call (a CORS error in
   the console, and login fails).
5. Open the frontend URL → log in as a demo user (`DEMO-PUR`, `DEMO-SAL`, `DEMO-ENG`, `DEMO-STO`, `DEMO-MGT`, `DEMO-FIN`,
   `DEMO-ADM`; the password is shared privately). Refresh on a deep link to confirm the SPA fallback.

## Checking which build is live

- API: `GET /api/health` returns `version` = the short git sha Railway built. Compare it with `git log -1 --format=%h`
  in brightech-jms; a mismatch means Railway has not redeployed.
- Frontend: the bundle must contain the API origin above (`curl` the page, open the `/assets/index-*.js` it references and
  search for `brighteckhbackend`).

## Smoke check after deploy (optional)

The Playwright suite can run against the deployed site:

```bash
PLAYWRIGHT_BASE_URL=https://brighteckh-frontend.skyupdigitalsolutions.workers.dev \
PLAYWRIGHT_API_URL=https://brighteckhbackend-production.up.railway.app \
PLAYWRIGHT_DEMO_PASSWORD=... npm run test:e2e
```

## Verified locally before pushing

- `VITE_API_BASE_URL=https://…railway.app npm run build`: clean typecheck and build, output in `dist/`. The bundle
  contains the given origin and no `localhost:3000`.
- `grep localhost src/` finds only a doc comment. The API origin comes from `VITE_API_BASE_URL` alone
  (`src/api/http.ts`).
- Lint: 0 errors.
