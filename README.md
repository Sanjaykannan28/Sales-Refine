# SalesLift — Marketing Mix Modeling & Budget Optimization

SalesLift is a full-stack Marketing Mix Modeling (MMM) and budget optimization SaaS built with React, TypeScript, Vite, Tailwind CSS, Express, Recharts, PDFKit, Firebase Authentication/Firestore, and the Gemini API.

It never generates dummy or mock analytics. All metrics, regional models, saturation curves, forecasts, and PDF reports are computed directly from the datasets you upload.

---

## Key Capabilities

- **Multi-Dataset Combination & Saturation Gate**
  - Automatically combines **all** datasets in a workspace before analyzing or training.
  - Infers date order consistently across each column (`YYYY-MM-DD`, `DD/MM/YYYY`, `MM/DD/YYYY`, Excel serial dates, `DD-MMM-YYYY`, `MMM YYYY`).
  - Counts **unique time periods** (never raw rows or file counts) and removes only true duplicates keyed by `(date, region, channel)` (or `(date, region)` for KPI).
  - Unlocks saturation curves only when at least **52 unique weeks** or **12 unique months** exist; otherwise displays a lock banner explaining the exact shortfall.
- **One Graph Per Channel Saturation Analysis**
  - Spend vs. sales chart for every channel with observed data points, fitted Hill curve, 95% confidence band, and current spend marker (`Below saturation`, `Near saturation`, or `Above saturation`).
  - Marks the spend where marginal return falls below the configurable threshold (default `1.00`, editable in Settings). Displays **"Not reached in your data"** when observed spend never crosses that threshold.
- **Base & Hierarchical MMM Models**
  - **Base Model**: overall attribution, ROAS, marginal ROAS, organic baseline, R², MAPE, RMSE, and saturation across all regions.
  - **Hierarchical Model**: empirical-Bayes partial pooling across regions with a region selector, per-region accuracy/ROAS/saturation, comparison heatmap & charts, plain-English explanations, and automatic **Low data** flags for sparse regions.
- **Grow & Budget Optimization**
  - Smooth, touch-friendly range sliders bidirectionally synced with numeric type boxes.
  - Live backend recalculation via `/api/compute/predict-allocation` and constrained optimization via `/api/compute/optimize`.
  - Shows each channel's saturation spend in both the Grow allocation controls and the Budget Optimization comparison table.
- **Saved Scenarios & Side-by-Side Comparison**
  - **Save Scenario** on both **Data Analysis** (saves name, tab, model type, date range, regions, channels, filters, and chart types) and **Budget Optimization / Grow** (saves name, budget, duration, channel limits, optimized/manual split, expected sales 95% range, and date).
  - Full **Saved Scenarios** list per project with **Open**, **Rename**, **Duplicate**, **Delete**, and **Compare (2 or 3 side by side)**.
  - Persists in **Firestore** for signed-in users and browser `localStorage` for guests. Automatically flags **"Saved on older data"** when project datasets change and offers one-click **Recalculate**.
- **CSV & Excel (UTF-8) Scenario Export**
  - Export any budget scenario (new/unsaved or saved, optimized or manual) to **UTF-8 CSV (with BOM)** or **Excel (`.xlsx`)** with scenario metadata, budget, duration, channel amounts & percentages, saturation status/spend, expected sales & 95% confidence range, and clear filenames (preserving currency symbols like `₹`, `€`, `£`, `¥`, `$` in Excel).
  - Export buttons stay disabled until a valid plan exists and work on desktop and mobile.
- **Mandatory Google Sign-In & Private Cloud Persistence**
  - Opens directly to a **Sign in with Google** screen (Firebase Authentication) — no page, project, direct link, or AI assistant opens without signing in.
  - Shows a session-check loading state on refresh so the login screen never flashes for signed-in users.
  - Displays the user's name and photo after sign-in, offers a one-time prompt to import any previously saved browser projects (`localStorage`) into Firestore, and clears all previous user data from screen immediately on Sign out.
  - All projects, chunked datasets (row-count and byte-size capped well under Firestore's 1 MiB limit), models, scenarios, settings, and AI chats live privately under `/users/{uid}/...` with strict owner-only Firestore security rules.
  - Every backend API route (except `GET /api/health`) strictly verifies the Firebase ID token (`Authorization: Bearer <token>`) server-side using Google's public JWKS keys (no service account JSON secret needed on Render).
- **AI Analyst & PDF Reports**
  - Optional server-side Gemini integration via `GEMINI_API_KEY` (app works without it; key is never exposed to the browser).
  - On-demand PDF performance and optimization reports streamed statelessly with PDFKit.

---

## Architecture & Commands

- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 + Recharts
- **Backend**: Node 22 + Express (`server.ts`, compiled to `dist-server/server.mjs`)
- **Database**: Firebase Firestore (signed-in users) / browser `localStorage` (guests)
- **Compute**: Native TypeScript Adstock-Hill Ridge & Empirical-Bayes Hierarchical MMM engine (`server/mmmEngine.ts`, `server/combinedDatasetService.ts`, `server/optimizer.ts`)

| Command | Description |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Start dev server (`tsx server.ts`) on `http://0.0.0.0:3000` |
| `npm run build` | Build frontend (`dist/`) and backend bundle (`dist-server/server.mjs`) |
| `npm start` | Start production server (`node dist-server/server.mjs`) |
| `npm run lint` | Run TypeScript type check (`tsc --noEmit`) |

### Backend Endpoints

All `/api/*` endpoints require a valid `Authorization: Bearer <firebase-id-token>` header **except** `GET /api/health`:

- `GET /api/health` — Public Render health check (`ok`, `geminiConfigured`, `engine`, `authRequired`)
- `POST /api/compute/parse-dataset` — Parse CSV/XLSX upload and detect schema/mapping
- `POST /api/compute/validate-dataset` — Validate mapped rows
- `POST /api/compute/inspect-update` — Compare incoming update file with existing dataset
- `POST /api/compute/combine-summary` — Combine project datasets and compute saturation gate
- `POST /api/compute/train` — Train Base or Hierarchical MMM model on combined datasets
- `POST /api/compute/optimize` — Compute constrained optimal channel allocation
- `POST /api/compute/predict-allocation` — Recalculate KPI/ROAS/mROAS for manual allocations
- `POST /api/compute/ai-chat` — Server-side Gemini AI Analyst chat
- `POST /api/compute/report-pdf` — Stream generated PDF report without storing files on disk

---

## Environment Variables

Copy `.env.example` to `.env` for local development (never commit secrets):

| Variable | Required | Description |
| --- | --- | --- |
| `FIREBASE_PROJECT_ID` | **Yes** | Firebase project ID (`decisive-pager-8tpdm`) used by the server to verify Firebase ID tokens |
| `PORT` | No (default `3000`) | HTTP port bound to `0.0.0.0` (automatically injected by Render) |
| `NODE_ENV` | No | Set to `production` in deployed environments |
| `GEMINI_API_KEY` | No | Server-side key enabling the AI Analyst tab |
| `APP_URL` | No | Public URL of the deployed app |
| `VITE_FIREBASE_*` | Optional | Client-side Firebase config overrides (`PROJECT_ID`, `APP_ID`, `API_KEY`, `AUTH_DOMAIN`, `FIRESTORE_DATABASE_ID`, `STORAGE_BUCKET`, `MESSAGING_SENDER_ID`); defaults to `firebase-applet-config.json` when omitted |

---

## Memory & Python / PyMC Note

Render's free tier provides **512 MB RAM**. Full **PyMC + PyTensor** MCMC graph compilation and sampling typically consumes **600 MB–1.5 GB RAM** and will OOM-kill on a 512 MB instance. For that reason, the production Dockerfile runs SalesLift's native TypeScript Adstock-Hill Ridge & Empirical-Bayes Hierarchical MMM engine in Node 22 (well under 150 MB RAM). `requirements.txt` is included only as a reference for optional Python experimentation on larger instances (≥ 2 GB RAM).

---

## Deploying to Render

1. Push this repository to GitHub/GitLab (ensure `.env`, `node_modules/`, `dist/`, `dist-server/`, and `data/` remain ignored).
2. In the **Render Dashboard**, click **New → Blueprint** (uses `render.yaml`) **or** **New → Web Service** (select Docker runtime using `Dockerfile`).
3. Confirm health check path is `/api/health` and the container binds `0.0.0.0:$PORT`.
4. Add environment variables under **Environment**:
   - `NODE_ENV` = `production`
   - `PORT` = `3000` (Render may override dynamically; the server always reads `process.env.PORT`)
   - `FIREBASE_PROJECT_ID` = `decisive-pager-8tpdm`
   - `GEMINI_API_KEY` = your Gemini API key *(optional, required only for AI Analyst)*
   - `APP_URL` = your Render service URL *(optional)*
5. In **Firebase Console** (project `decisive-pager-8tpdm`):
   - **Authentication → Sign-in method**: enable **Google** provider and set a support email.
   - **Authentication → Settings → Authorized domains**: add your Render hostname (`<your-service>.onrender.com`), plus any preview/custom domains.
   - **Firestore Database → Rules**: select database `ai-studio-saleslift-0bf0a54f-5350-43e4-85b1-4103144814da` and publish `firestore.rules`.
6. Deploy and verify `https://<your-service>.onrender.com/api/health` returns `{"ok": true, ..., "authRequired": true}`, and confirm unauthenticated `POST /api/compute/train` returns HTTP `401`.

### Deploying Firestore Security Rules

If automated rule deployment encounters a permission error in your environment, deploy `firestore.rules` manually to Firebase project **`decisive-pager-8tpdm`**, database **`ai-studio-saleslift-0bf0a54f-5350-43e4-85b1-4103144814da`**:

```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules --project decisive-pager-8tpdm
```

Or open **Firebase Console → Firestore Database → Rules**, select database `ai-studio-saleslift-0bf0a54f-5350-43e4-85b1-4103144814da`, paste the contents of `firestore.rules`, and click **Publish**.

---

## Two 32-Week CSV Verification Summary

- **What was previously broken**: Training analyzed only a single selected dataset rather than combining all files in the workspace; slash-dates were parsed row-by-row instead of consistently per column; and saturation lacked the unique-period gate (52 weeks / 12 months), observed scatter points, 95% confidence bands, and configurable marginal-return threshold marker.
- **Verified with two 32-week CSV files**:
  - **24 overlapping weeks (`YYYY-MM-DD` + `DD/MM/YYYY`, 2 regions)**: Combined to **40 unique weeks**, removed **48 true duplicates**, and kept Saturation **LOCKED** with a plain-English reason (`12 more weeks needed`).
  - **12 overlapping weeks (`YYYY-MM-DD` + `DD/MM/YYYY`, 2 regions + 10-week low-data region)**: Combined to **52 unique weeks**, removed **24 true duplicates**, **UNLOCKED** Saturation, fit R² = `0.95` / MAPE = `2.02%`, marked channels below threshold as `"Not reached in your data"`, marked reached channel (`social`) at `3,000/period`, and flagged `SmallRegion` as **Low data**.
