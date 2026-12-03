# Contributing to BugarHub

## Branch rules

- `main`: stable, reviewed code only.
- `feature/<short-name>`: new functionality.
- `fix/<short-name>`: bug fixes.
- `ui/<short-name>`: UI or styling changes.
- `docs/<short-name>`: documentation changes.

Examples:

```text
feature/payment-gateway
feature/member-profile
fix/login-validation
ui/admin-dashboard
```

## Recommended workflow

1. Update your local `main` branch before starting:

   ```bash
   git switch main
   git pull origin main
   ```

2. Create a branch for one task:

   ```bash
   git switch -c feature/short-task-name
   ```

3. Make changes and test them locally:

   ```bash
   npm run lint
   npm run build
   ```

4. Review the changed files in VS Code Source Control. Do not stage `.env.local`, credentials, generated `dist/`, or `node_modules/`.
5. Commit with a clear message, then push the branch:

   ```bash
   git add .
   git commit -m "feat: describe the change"
   git push -u origin feature/short-task-name
   ```

6. Open a Pull Request from your branch into `main`.
7. Explain what changed, how it was tested, and add screenshots for UI changes.
8. Merge only after review and checks are complete. Delete the feature branch after merging if it is no longer needed.

## Commit message examples

- `feat: add member profile editing`
- `fix: correct trainer login redirect`
- `style: improve admin dashboard spacing`
- `refactor: split membership page components`
- `docs: update local setup instructions`
- `chore: update dependencies`

## Team coordination

- Keep each branch focused on one task.
- Before editing a shared file, tell the team which file or feature you are working on.
- Avoid two people editing the same component at the same time where possible.
- Do not commit real environment values, passwords, tokens, or Supabase privileged keys.
- Never force-push to `main`.
