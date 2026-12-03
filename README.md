# BugarHub

BugarHub is a gym-management web application built with React and Vite. The frontend contains member, admin, and trainer areas, with Supabase used for the application's backend services.

## Tech stack

- React
- Vite
- React Router
- Tailwind CSS
- Supabase (`@supabase/supabase-js`)

## Requirements

- Node.js (use a current supported LTS release)
- npm
- Access to the team's Supabase project

## Run locally

1. Clone the repository.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Create a local environment file by copying `.env.example` to `.env.local`.
4. Fill in the Supabase project URL and publishable key in `.env.local`.
5. Start the development server:

   ```bash
   npm run dev
   ```

The development server will print the local URL in the terminal (usually `http://localhost:5173`).

## Environment variables

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable/anon key used by the frontend |

Never commit `.env.local` or other files containing real credentials. Do not put a Supabase `service_role` key or other privileged secret in a variable prefixed with `VITE_`; Vite exposes `VITE_` variables to browser code. Keep database access protected with appropriate Supabase Row Level Security (RLS) policies.

## Useful commands

```bash
npm run dev     # Start local development server
npm run build   # Build the production frontend
npm run preview # Preview the production build
npm run lint    # Run ESLint
```

## Project structure

```text
src/
  assets/       Images and other frontend assets
  components/   Shared UI components
  lib/          Service/client setup (including Supabase)
  pages/        Member, admin, and trainer pages
  utils/        Shared helpers and demo/local data utilities
public/         Static files served as-is
idea/           UI/design references used during development
```

## Team workflow

- Keep `main` as the stable branch.
- Do not develop directly on `main`.
- Create a branch for each feature or bug fix (examples: `feature/member-profile`, `fix/login-validation`).
- Commit small, focused changes with descriptive messages.
- Push the branch and open a Pull Request targeting `main`.
- Ask another teammate to review the Pull Request before merging when repository settings and team permissions allow it.
- Pull the latest `main` before starting new work.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the team's Git workflow.
