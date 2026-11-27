# Fitness Point Dude Gym Management: Setup Guide

This guide connects the gym management pages to your Supabase project. It does not change the public website. Complete these steps in the browser; you do not need to write application code.

> **Important:** Use the Supabase project intended for the live Fitness Point Dude website. Applying the migration creates the gym tables in that project's database. Do not run the unrelated classroom/tuition migrations for this setup.

## 1. Identify the correct Supabase project

1. Open [Supabase](https://supabase.com/dashboard) and sign in.
2. In the project list, select the project already connected to Fitness Point Dude. Check its project name and project URL against the values configured for the website. The project URL is shown under **Project Settings → API**. Do not paste those values into a public message.
3. If you are unsure which project the website uses, stop before running SQL and ask the person who manages your hosting to confirm the project. Running the migration in the wrong project creates tables in the wrong database.

## 2. Check the PostgreSQL version

1. In the selected project, open **SQL Editor** from the left menu and choose **New query**.
2. Run this read-only query:

   ```sql
   select current_setting('server_version') as postgresql_version;
   ```

3. Confirm that the major version is **15 or newer**. This migration creates a security-invoker view, which requires PostgreSQL 15+. If the version is older, do not apply the migration; contact Supabase support or your database administrator about upgrading first.

## 3. Turn off public sign-ups

1. In the Supabase project, open **Authentication → Settings** (the dashboard may show this under **Authentication → Sign In / Providers**).
2. Find the user sign-up setting and turn **Allow new users to sign up** off.
3. Save the setting.

The administrator account will be created by you in the dashboard, so public registration is not needed. This keeps visitors from creating accounts.

## 4. Apply the gym database migration

Apply this file once, in the project confirmed in Step 1:

`supabase/migrations/202611220001_gym_management.sql`

1. Open the file in the project folder using File Explorer and a text editor such as VS Code or Notepad. Select and copy the entire file.
2. Return to the correct Supabase project’s **SQL Editor**, select **New query**, and paste the file contents.
3. Before running it, confirm the project name shown in the Supabase dashboard is still the intended one.
4. Click **Run** once and wait for the success message. If it reports an error, stop and share the error text (with any credentials or private information removed). Do not repeatedly run a failed query without checking the error.

This migration creates the gym management tables, the fee-balance view, Row Level Security policies, and the database payment-recording function. It has not been applied automatically by this website.

## 5. Apply the later gym portal migrations only if they are still pending

The original migration `202611220001_gym_management.sql` creates the member, attendance, fee and payment tables. The live project owner has previously confirmed that this migration was applied. **Do not run it again.** The current code also has two newer migrations, which must be reviewed and applied in order if they are not already present:

1. `supabase/migrations/202611230001_gym_admin_scaling.sql` adds shared admin API rate limiting, dashboard aggregates, reports and stable pagination functions.
2. `supabase/migrations/202611260001_gym_portal_and_audit.sql` adds member logins/profiles, scores and consent, challenges, staff-reviewed attendance requests, and reversible financial corrections with an audit log.

Before applying either file, confirm with the project owner whether it has already been applied. Do not paste a migration twice: the migrations create policies and a private schema, and are not designed as repeatable dashboard scripts. If both are pending, apply the complete 23 migration first, verify its success, then apply the complete 26 migration. Take a Supabase backup/restore point first if the project plan supports it. These migrations are additive and do not delete or rewrite existing member, attendance, fee, or payment rows, but they do add columns, tables, views, policies and functions. Stop and review any SQL error before retrying.

The portal migration also expects PostgreSQL 15+ for the existing security-invoker view. Do not apply it to a lower version.

## 6. Verify the tables and view

In the same project’s **SQL Editor**, open a new query, paste the following read-only check, and click **Run**:

```sql
select name, kind
from (
  select table_name as name, 'table' as kind
  from information_schema.tables
  where table_schema = 'public'
    and table_name in ('gym_admins', 'gym_members', 'gym_attendance', 'gym_fees', 'gym_payments')
  union all
  select table_name as name, 'view' as kind
  from information_schema.views
  where table_schema = 'public' and table_name = 'gym_fee_balances'
) objects
order by kind, name;
```

You should see these five tables and one view:

- `gym_admins`
- `gym_members`
- `gym_attendance`
- `gym_fees`
- `gym_payments`
- `gym_fee_balances` (view)

You can also open **Table Editor** and confirm the five `gym_` tables are listed. The view may appear under the views section rather than with tables.

### Verify Row Level Security

Run this read-only query in **SQL Editor**. For each table, `rls_enabled` should be `true`, and the listed policy names should include the expected admin policy. `gym_admins` should have only the self-read policy.

```sql
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  coalesce(string_agg(p.policyname, ', ' order by p.policyname), 'NO POLICIES') as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policies p on p.schemaname = n.nspname and p.tablename = c.relname
where n.nspname = 'public'
  and c.relname in ('gym_admins', 'gym_members', 'gym_attendance', 'gym_fees', 'gym_payments')
group by c.relname, c.relrowsecurity
order by c.relname;
```

Expected policy names are `gym_admins_read_self`, `gym_members_admin_all`, `gym_attendance_admin_all`, `gym_fees_admin_all`, and `gym_payments_admin_all`. If a table is missing, RLS is false, or its policy is missing, stop before using the portal and review the migration result.

## 7. Create the first administrator account

Create an account directly in Supabase so public sign-ups can stay disabled:

1. Open **Authentication → Users**.
2. Click **Add user** and choose **Create new user** (not “Invite user”).
3. Enter the administrator’s email and set a strong password. Mark the email as confirmed if Supabase offers that option.
4. Create the user. In the users list, open the new user and copy its **UID**. This is the account’s identifier; it is not a password or API key.

### Add the UID to the gym administrator allow-list

Creating an Auth user alone does **not** grant gym access. Add only the intended administrator’s UID to `gym_admins`:

1. In **SQL Editor**, choose **New query**.
2. Paste the statement below, replacing the example text with the UID copied from that user’s details. Keep the single quotes around the UID.
3. Click **Run** and check that it completes successfully.

   ```sql
   insert into public.gym_admins (user_id)
   values ('PASTE-THE-ADMIN-UID-HERE')
   on conflict (user_id) do nothing;
   ```

Only allow-list accounts you trust. An account not listed in `gym_admins` cannot enter the management portal, even if it can authenticate.

## 8. Set the website’s Supabase and feedback environment variables in Hostinger

Configure these variable names in the Hostinger Node.js app settings. Keep actual secret values only in Hostinger’s private server-side environment settings; never put them in source files, screenshots, chat, or browser-visible settings.

- NEXT_PUBLIC_SUPABASE_URL — URL for the intended Supabase project.
- NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY — publishable client key for that same project.
- APP_URL — required server-side canonical site origin for feedback origin validation and direct-upload CORS. Production: https://fitnesspointdude.com. Use HTTPS and the origin only, with no path or route. Local development may use http://localhost:3000. Do not use a NEXT_PUBLIC_ name.
- NEXT_PUBLIC_TURNSTILE_SITE_KEY — public Cloudflare Turnstile site key used by the feedback widget.
- TURNSTILE_SECRET_KEY — private server-side Cloudflare Siteverify key. Never use a NEXT_PUBLIC_ prefix.
- GYM_FEEDBACK_SESSION_SECRET — private server-side signing/protection key with at least 32 cryptographically random bytes. Never use a NEXT_PUBLIC_ prefix.
- SUPABASE_SERVICE_ROLE_KEY — private server-side elevated Supabase service-role/secret API key. It is used for member account administration and by the feedback API for server-side feedback insertion and the service-role-only feedback rate-limit and Turnstile replay-protection RPCs. Never use a NEXT_PUBLIC_ prefix. Feedback moderation requests still use authenticated gym-admin checks; this elevated key does not replace admin authorization.

Feedback submissions fail closed if APP_URL, either required Turnstile key, GYM_FEEDBACK_SESSION_SECRET, or the required Supabase key is missing or invalid. Keep proxy-header trust disabled.

To set the values safely:

1. In Supabase, open Project Settings → API. Use the URL and publishable key for this same project. For SUPABASE_SERVICE_ROLE_KEY, use that project’s elevated service_role key or supported secret key; never put it in a NEXT_PUBLIC_ variable.
2. In Cloudflare, use the Turnstile site key and matching secret key for the widget configured for fitnesspointdude.com and the feedback_submit action. Put only the site key in NEXT_PUBLIC_TURNSTILE_SITE_KEY; the secret belongs only in TURNSTILE_SECRET_KEY on the server.
3. In Hostinger hPanel, open Websites → Manage for the Fitness Point Dude site → Node.js app settings → Environment variables. Add the names above, including APP_URL set exactly to https://fitnesspointdude.com in production. Generate GYM_FEEDBACK_SESSION_SECRET locally from at least 32 cryptographically random bytes and enter it directly in Hostinger; do not store it in the repository.
4. Save the settings, then restart or rebuild the app so it loads them.

### Feedback replay migration status

The separate additive migration supabase/migrations/202611280001_gym_feedback_turnstile_replay.sql creates atomic one-time Turnstile token replay protection. For a fresh database, apply it only after all five migrations in supabase/FITNESS_POINT_DUDE_PENDING_FEATURE_MIGRATIONS_2026-11-27.sql. It has already been applied to the current production database. Do not reapply it there; use the read-only post-migration verification script to inspect its objects and permissions.
## 9. Test the login and management portal

After Hostinger has restarted or redeployed the site:

1. Visit `https://fitnesspointdude.com/admin/login`.
2. Sign in with the email and password created in Step 6.
3. A user who is in `gym_admins` should reach `/admin` and see the management dashboard.
4. Check that the **Members**, **Attendance**, **Fees**, and **Payment history** pages open. Initially, empty lists are expected until you add gym records.
5. Sign out and try signing in with an account that is not in `gym_admins`; it should be denied access.
6. When testing payment entry, a date after today (India time) should be rejected with **“Payment date cannot be in the future.”** The server and database operation both enforce this rule.

7. In **Members**, add a test member, open their details, edit the record, search for them, and archive them. Archiving preserves their history; it is not a permanent database deletion. Use a controlled test member, not real customer information, when testing.
8. Admins can create or reset a member login from the member row. Share the temporary password privately and have the member change it. Public registration remains disabled.
9. In **Attendance**, mark a member present once, confirm a second check-in is blocked, and try the daily, weekly, and monthly reports and CSV download. Use **Correct** only to remove a mistaken row so you can record the intended check-in. Member camera/location requests remain pending until staff physically verify the member; browser GPS and camera permission do not establish gym presence or clothing compliance.
10. In **Fees**, add a fee and record a partial payment. Confirm that the remaining balance is correct, then open the WhatsApp reminder. WhatsApp shows a prefilled message for you to review and send; the website does not send it automatically. Financial corrections and voids require a reason and remain in the audit history.
11. Review a test workout score before approving it. Public leaderboard entries require both approval and the member's opt-in consent. Test challenge creation, joining and member progress with test accounts.

## 10. Deploy safely with Hostinger

These instructions are for the existing **Hostinger Node.js Web App** deployment, not static hosting:

1. In Hostinger hPanel, open **Websites → Manage** for `fitnesspointdude.com`, then open the **Node.js** app settings.
2. Confirm the GitHub repository and branch are the intended ones (`master`) and select **Node.js 22**.
3. Set the package manager to **pnpm**. Use the repository's frozen lockfile for installation (`pnpm install --frozen-lockfile`).
4. Use the production build command `pnpm run build` and the start command `pnpm start` (the app's scripts run `next build --webpack` and `next start`).
5. The production build writes to the standard `.next` directory. For Hostinger's managed Next.js app, choose its Next.js/Node.js deployment option; do not configure a static export or ask it to look for a `dist` or `out` folder.
6. Set the required environment variables described in Section 8, including `APP_URL`, save, then trigger a fresh build/restart so the server loads them.
7. Only deploy after the SQL migration and first-admin allow-list entry are complete. Review the deployment log and confirm `/admin/login` opens after Hostinger reports the app is running.

Do not use **static export** for this project: the admin pages and API routes need a running Next.js Node.js server. Do not deploy from an unreviewed local checkout. Publishing code to GitHub or starting a Hostinger deployment requires your approval.

## 11. Troubleshooting

- **“Gym management is not configured” or the login cannot connect:** check that both environment-variable names are present in Hostinger and that their values belong to the same Supabase project. Save the settings and restart/rebuild the Node.js app.
- **“Check the Supabase migration” or missing table/view:** confirm you are in the right Supabase project and applied `202611220001_gym_management.sql`. Re-run the table/view and RLS checks above; do not apply the unrelated classroom migrations for gym setup.
- **Correct email/password still cannot enter:** in **Authentication → Users**, confirm the user exists and their email is confirmed; then verify the exact same user's UID is in `public.gym_admins`.
- **“Not authorized” or empty lists after login:** verify the account is allow-listed and that every gym table has RLS enabled with the expected policy. Do not make tables public to fix this.
- **A future payment date is rejected:** use today or an earlier date in India time. Future payments are intentionally blocked by the app and database function.
- **Member account creation says setup is unavailable:** confirm `SUPABASE_SERVICE_ROLE_KEY` is present as a private Hostinger server variable and belongs to the same Supabase project. Never expose it in browser-visible settings or messages.
- **Admin APIs say protection is not configured:** confirm the 23 migration is applied before the 26 migration. The shared rate limiter is intentionally required for administrative APIs.
- **Member portal/challenges/leaderboard say setup is pending:** verify whether the 26 migration was applied once, after the 23 migration. Do not rerun either migration; inspect the Supabase error and existing schema first.
- **Port 3000 is busy during local preview:** close the other development-server window before starting another local server. Hostinger uses its assigned Node.js port and does not need your Windows port 3000.
- **Hostinger says no output folder exists:** check that the app is configured as a managed Next.js/Node.js app, that the build command is `pnpm run build`, and that no static-export or custom output-folder setting is enabled. This app produces `.next` and must run with `pnpm start`.

## What this setup does not do

- It does not apply the migration or create users automatically; you perform those actions in the Supabase dashboard.
- It does not configure email invitations, self-service admin registration, or automated account recovery. Admins issue or reset member passwords from the Members page and share temporary passwords privately.
- Monthly charges are added manually from **Fees**; no automatic recurring charge or scheduled WhatsApp message is configured.
- Deleting a member in the portal archives the record so attendance and payment history are retained.
- Supabase login and data features cannot be fully verified until the migration is applied and the Hostinger environment variables are set.
