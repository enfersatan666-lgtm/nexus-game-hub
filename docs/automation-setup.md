# Automation setup (one-time, about 15 minutes)

This repo has three new automations. They need a few switches turned on in GitHub and Supabase. Do each step once, in order.

| Workflow | File | What it does |
|---|---|---|
| Deploy Site | `.github/workflows/deploy-site.yml` | Publishes the landing page and legal pages |
| DB Migrate | `.github/workflows/db-migrate.yml` | Applies new database migrations and deploys Edge Functions |

The existing `CI` workflow (job name: `check`) and `Build Desktop` keep working as before.

> **Auto-merge was removed.** The workflow called `gh pr merge --auto`, which merges a pull request immediately when nothing
> requires checks, even with the repository setting off, so PRs were merged before CI finished and (because merges made with the
> built-in token do not start other workflows) without starting the desktop build. Merging is manual again: click **Merge pull request**.
> The sections about auto-merge below only apply if you decide to add it back together with a branch protection rule that
> requires the `check` job.

## 1. Allow auto-merge

1. Open the repo on GitHub: `https://github.com/enfersatan666-lgtm/nexus-game-hub`.
2. Click **Settings** (top tab).
3. Stay on **General** and scroll to **Pull Requests**.
4. Tick **Allow auto-merge**.
5. Also tick **Allow squash merging** (untick the others if you like).
6. Optional: tick **Automatically delete head branches**.

## 2. Protect `main` (this is what makes auto-merge safe)

Auto-merge only waits for checks that you mark as **required**. Without this step, a PR could merge before CI finishes.

1. **Settings** > **Rules** > **Rulesets** > **New ruleset** > **New branch ruleset**. (Or the older path: **Settings** > **Branches** > **Add branch protection rule**.)
2. Name: `protect-main`. Enforcement status: **Active**.
3. Target branches: **Add target** > **Include default branch**.
4. Tick **Require a pull request before merging**.
5. Tick **Require status checks to pass**, then **Add checks** and pick **`check`** (the job in the `CI` workflow; it appears in the list after CI has run once on a PR).
6. Leave **Block force pushes** ticked. Click **Create**.

Do NOT mark the `DB Migrate` check as required: that workflow only runs when migration files change, so a required check that never appears would block unrelated PRs.

Note: pull requests opened by `GITHUB_TOKEN` itself (for example by another workflow) do not start CI, so they would wait forever. PRs that you or Claude open normally are fine.

## 3. Turn on GitHub Pages

1. **Settings** > **Pages**.
2. Under **Build and deployment** > **Source**, choose **GitHub Actions**.
3. After the first deploy the site is at `https://enfersatan666-lgtm.github.io/nexus-game-hub/`.
4. To publish right away without a code change: **Actions** > **Deploy Site** > **Run workflow**.

## 4. Connect Supabase (3 secrets)

1. Create an access token: Supabase Dashboard > click your avatar (bottom left) > **Account preferences** > **Access Tokens** > **Generate new token**. Name it `github-actions` and copy it now (it is shown once).
2. Find the project ref: open the project > **Project Settings** > **General** > **Reference ID**. For production it is `zfeiwcidonffdghnqvhj`.
3. Find the database password: **Project Settings** > **Database** > **Database password**. If you forgot it, click **Reset database password**, choose a new one and save it in a password manager. Resetting changes it for anything else that uses it.
4. In GitHub: **Settings** > **Secrets and variables** > **Actions** > **Secrets** tab > **New repository secret**. Add these three, with these exact names:
   - `SUPABASE_ACCESS_TOKEN` = the token from step 1
   - `SUPABASE_PROJECT_ID` = the reference ID from step 2
   - `SUPABASE_DB_PASSWORD` = the password from step 3
5. Never paste these values in chat, issues or commits.

The secrets already used by the app and desktop build (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `TAURI_SIGNING_PRIVATE_KEY`, ...) are unchanged.

If you use Stripe later, add its secrets as Edge Function secrets in Supabase (**Edge Functions** > **Secrets**), not in GitHub. A function named `stripe-webhook` is deployed without JWT verification because Stripe cannot send a Supabase login token; the function must verify the Stripe signature itself.

## 5. Optional: legal page details

The legal pages contain placeholders. Until you fill them they show a yellow `[to be completed]`. To fill them:

1. **Settings** > **Secrets and variables** > **Actions** > **Variables** tab > **New repository variable**.
2. Add any of: `LEGAL_OPERATOR_NAME`, `LEGAL_OPERATOR_ADDRESS`, `LEGAL_CONTACT_EMAIL`, `LEGAL_OPERATOR_STATUS`, `LEGAL_SIRET`, `LEGAL_VAT_NOTE`, `LEGAL_GOVERNING_LAW`. Use the Variables tab, not Secrets: these are shown publicly on the site.
3. Run **Actions** > **Deploy Site** > **Run workflow** again.

## 6. What happens after each merge to `main`

| You changed... | Result |
|---|---|
| anything | `Build Desktop` builds a new Windows release `v0.1.<run number>`; installed apps see it and auto-update |
| `site/**` or `legal/**` | `Deploy Site` rebuilds and republishes the website |
| `supabase/migrations/**` or `supabase/functions/**` | `DB Migrate` applies new migrations to production, then deploys Edge Functions |

On pull requests: `CI` runs, and `DB Migrate` runs a file-only check (naming, order, warnings) without touching any database. `Auto-merge` then merges your PR by itself once `check` is green.

How `DB Migrate` works in short: the Supabase tool wants file names like `20260101000004_name.sql`, so the workflow copies your `0004_name.sql` files into a temporary folder using that name format. Migrations `0001` to `0003` were applied by hand earlier, so the workflow first marks them "applied" (safe to repeat). Then only newer files run.

## 7. Rolling back and safety

- Migrations only go forward. To undo something, write a new migration (for example `0006_undo_x.sql`) that reverses it. Never edit or delete a migration that already ran.
- Each migration file runs inside one transaction. If a statement fails, nothing from that file is saved, the job turns red and production data is untouched. Fix the SQL in a new commit (editing a file that never succeeded is fine) and the next push retries it.
- Write migrations so they can run twice: `create table if not exists`, and `drop policy if exists ...;` before each `create policy`. The PR check warns when they are not.
- A failed migration blocks later files until it is fixed. Check **Actions** > **DB Migrate** for the error text.
- Bad app release: fix the code and merge a new commit (a new, higher version is built). Deleting a release does not downgrade installed apps.
- Bad site deploy: revert the commit and merge; the site redeploys.
- Stop auto-merge on one PR: click **Disable auto-merge** at the bottom of the PR, or open it as a **Draft**.
