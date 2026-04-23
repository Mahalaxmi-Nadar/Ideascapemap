# Deploying Ideascape to Vercel

This monorepo is wired so that **Vercel can build and serve the entire app** —
the React + Three.js frontend as a static Vite build, and the analysis API as
two Node serverless functions under `/api/*`.

## What lives where

| Path                              | Role                                                         |
| --------------------------------- | ------------------------------------------------------------ |
| `artifacts/thoughts/`             | Vite + React + Three.js frontend (Ideascape UI)              |
| `api/graph.ts`                    | `POST /api/graph` — embeddings + topology + insights         |
| `api/healthz.ts`                  | `GET /api/healthz` — health probe                            |
| `lib/api-zod/`                    | Shared Zod schemas + TypeScript types (used by FE + API)     |
| `artifacts/api-server/src/lib/`   | Pure TS analysis modules reused by the serverless functions  |
| `vercel.json`                     | Vercel build, routing, and function config                   |
| `.vercelignore`                   | Files excluded from the Vercel deployment                    |

> The legacy `artifacts/api-server` (Express) is **not** deployed to Vercel.
> It still runs on Replit; on Vercel its `src/lib/*` modules are imported
> directly by the serverless functions in `/api`.

## One-time setup

1. Push this repo to GitHub.
2. In Vercel, **Import Project** from that GitHub repo.
3. **Framework preset**: leave as "Other" (Vercel will read `vercel.json`).
4. **Root directory**: leave as the repo root.
5. **Build & install commands**: leave blank — `vercel.json` already specifies
   `pnpm install --no-frozen-lockfile` and
   `pnpm --filter @workspace/thoughts run build`.
6. Click **Deploy**.

That's it — Vercel will:

- install the pnpm workspace,
- build the React app to `artifacts/thoughts/dist/public`,
- bundle each `api/*.ts` file into a Node serverless function.

## Environment variables

None are required. The frontend calls `/api/graph` and `/api/healthz` on the
same origin, so no `VITE_API_URL` is needed.

## Plan tier requirements

The `/api/graph` function loads a ~25 MB ONNX embedding model
(`Xenova/all-MiniLM-L6-v2`). It's configured in `vercel.json` as:

```json
"functions": {
  "api/graph.ts": {
    "maxDuration": 60,
    "memory": 3008
  }
}
```

- **Hobby tier**: function timeout is capped at 10 s and memory at 1024 MB.
  The first cold-start often exceeds 10 s while the model downloads to `/tmp`.
  → You may see timeouts on first request.
- **Pro tier (recommended)**: 60 s timeout and 3008 MB memory both work, and
  warm requests typically complete in well under a second.

The model is cached in `/tmp/transformers` for the lifetime of a warm
container, so subsequent calls in the same instance are fast.

## Local Vercel testing

If you have the Vercel CLI installed:

```bash
pnpm install
vercel dev
```

This runs the static build and the serverless functions on a local port
exactly the way Vercel would in production.
