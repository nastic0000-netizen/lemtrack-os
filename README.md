# LemTrack // Campaign Execution & Proof Verification OS

Full-stack, pilot-ready campaign execution & proof verification OS for marketing agencies, campus reps, and brand sponsors.

## 3 Separate App Surfaces
1. **Agency Console (`/` or `/app`)** — Protected by Supabase Auth in Live Cloud mode (instant entry in Demo Sandbox mode). Includes Campaigns Manager (CRUD + copyable public links), Creator Roster + Bulk CSV Import, Verification Queue + Side-by-Side Review Drawer (real screenshot preview, SHA-256 duplicate alert, deterministic rules, AI checklist with quoted evidence, mandatory-reason overrides), Audit Logs, and Print/PDF Executive Report + Verified Sign-Off CSV.
2. **Public Creator / Rep Portal (`/submit/:campaignSlug`)** — Mobile-first, no login, no agency sidebar. Real camera/gallery upload, client-side `SHA-256` hash + instant duplicate warning, uploads to Supabase Storage (`proof-uploads`), runs `/api/verify`, and issues a clean Receipt ID.
3. **Public Read-Only Client / Sponsor Portal (`/share/:shareToken`)** — Brand-safe, no login, verified deliverables and metrics only.

## 3-Step Launch Checklist (Supabase + Vercel)
1. **Create Supabase Project & Run Schema:** Paste [supabase/schema.sql](supabase/schema.sql) into Supabase Dashboard → **SQL Editor** → **Run**. This creates all 5 tables, the `proof-uploads` storage bucket, hardened RLS policies, and public RPCs.
2. **Configure Env Vars in Vercel:** Push this repo to GitHub, import into Vercel, and set:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - *(Optional, server-only)* `OPENROUTER_API_KEY`
   - *(Optional, server-only)* `NVIDIA_API_KEY`
3. **Deploy:** Redeploy on Vercel. The top bar switches automatically from `DEMO SANDBOX — LOCAL MODE` to `LIVE CLOUD (SUPABASE)`. Create your first agency login account from the login screen.

## Local Development
```powershell
npm.cmd install
npm.cmd run dev
npm.cmd run build
```
