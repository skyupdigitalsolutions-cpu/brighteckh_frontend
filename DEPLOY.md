# Deploy: Brightech JMS UI → Vercel (staging)

A static Vite build (`dist/`) on Vercel. It talks to the API on Railway (see `DEPLOY.md` in brightech-jms).

## What the repo already defines

| File | Purpose |
|---|---|
| `vercel.json` | Framework Vite, install `npm ci`, build `npm run build` (typecheck + `vite build`), output `dist`. **SPA rewrite:** every path goes to `/index.html`, so deep links such as `/p/returns/<id>` and browser refresh work. |
| `package.json` `engines` + `.nvmrc` | Node 22.x |

## Environment variable (Vercel → Project → Settings → Environment Variables)

| Key | Value | Notes |
|---|---|---|
| `VITE_API_BASE_URL` | the Railway API origin, e.g. `https://brightech-jms-production.up.railway.app` | **No `/api` suffix needed** (the app adds `/api`; a value ending in `/api` is also accepted). **Build-time:** it is baked into the bundle, so after changing it, **redeploy**. If it is missing, the app refuses to start and the browser console says so. |

Set it for **Production** (and **Preview** if you use preview deployments). No other variables are needed: the app has no
secrets, and identity / role / company always come from the API.

## Steps

1. Deploy the API first and note its Railway domain.
2. Vercel → **Add New… → Project** → import this repo, branch `main`. Vercel reads `vercel.json`. If it asks, the
   framework is Vite, the build command is `npm run build` and the output directory is `dist`.
3. Add `VITE_API_BASE_URL` = the Railway domain. Set Node.js Version to 22.x (Settings → General) if it isn't detected.
4. Deploy. Copy the production URL (e.g. `https://brightech-jms.vercel.app`).
5. In Railway, set `CORS_ORIGIN` to exactly that URL (no trailing slash) and redeploy the API. Without it the browser
   blocks every API call (a CORS error in the console, and login fails).
6. Open the Vercel URL → log in as a demo user (`DEMO-PUR`, `DEMO-SAL`, `DEMO-ENG`, `DEMO-STO`, `DEMO-MGT`, `DEMO-FIN`,
   `DEMO-ADM`; the password is shared privately). Refresh on a deep link to confirm the rewrite.

Preview deployments get their own `*.vercel.app` URLs. To use them against the API, add each one to `CORS_ORIGIN`
(comma-separated).

## Smoke check after deploy (optional)

The Playwright suite can run against the deployed site:

```bash
PLAYWRIGHT_BASE_URL=https://<vercel-url> PLAYWRIGHT_API_URL=https://<railway-domain> \
PLAYWRIGHT_DEMO_PASSWORD=... npm run test:e2e
```

## Verified locally before pushing

- `VITE_API_BASE_URL=https://…railway.app npm run build`: clean typecheck and build, output in `dist/`. The bundle
  contains the given origin and no `localhost:3000`.
- `grep localhost src/` finds only a doc comment. The API origin comes from `VITE_API_BASE_URL` alone
  (`src/api/http.ts`).
- Lint: 0 errors.
