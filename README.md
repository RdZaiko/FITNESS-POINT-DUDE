# Fitness Point Dude

Fitness Point Dude is a responsive Next.js App Router website with a public gym homepage and a Supabase-backed gym management portal.

## Run locally

Requirements: Node.js 22 and pnpm 11.25.0. From this folder, install dependencies and start the development server:

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:3000`. If port 3000 is already in use, stop the other development server or choose another port with `pnpm dev -- --port 3001`.

The public homepage can render without Supabase configuration. The management portal requires `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Add them to a local `.env.local` file for development or to the hosting provider's environment-variable settings for production. Do not put a service-role key in a `NEXT_PUBLIC_` variable.

## Gym management setup

Before using the admin portal, follow [the beginner Supabase and Hostinger setup guide](supabase/GYM_MANAGEMENT_SETUP.md). The guide covers the migration, RLS checks, first administrator allow-list entry, Hostinger configuration, and portal checks. The migration is not applied automatically.

Admin pages are under `/admin`; the sign-in page is `/admin/login`. Only authenticated users whose UID is present in `public.gym_admins` can use the management APIs.

## Verification commands

```powershell
pnpm test
pnpm typecheck
pnpm lint
pnpm run build
```

## Production hosting

This app needs a Node.js server because it uses Next.js server rendering, protected admin pages, API routes, and Supabase authentication. Build with `pnpm run build` and start with `pnpm start`. The production build uses the standard `.next` directory; do not configure static export or a `dist`/`out` output folder.

No changes in this repository apply a migration to Supabase, deploy the website, or publish commits.
