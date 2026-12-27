# PetPal

Mobile app (React, Vite, Capacitor) with a Supabase backend: pet matching and participant-led foster care for dogs and cats, first in
Bucharest / Ilfov.

## Verify commands
CI runs all of these on every pull request.
- `frontend/`: `npm run lint -- --max-warnings 0`, `npx vite build`, `npm test -- --run`, `npm run audit:copy-a11y`
- `petpal-admin/`: `pnpm lint`, `pnpm build`
- `petpal-supabase/`: `pnpm run db:start`, `pnpm run db:reset`, `pnpm run db:test` (needs Docker; without it, CI on the pull request is the proof)

## Limits of this project
- This repository is public. Never commit keys, personal data, real users' content or links to private sessions, also not in `harness/`.
- A merge into `main` applies every new migration to the live database. Never edit a migration that is already on `main`: add the next number.
- Tests and checks use local or made-up data, never the hosted Supabase project.

## Harness
<!-- harness-section: 1 -->
Goals, tasks and state are in `harness/`. Start with `PROGRESS.md`; the `Kept` rules in `LEARNINGS.md` apply.
- Code is truth: to know what the app does, trust the code over any doc, and fix or report the doc. What it should do is in `PRD.md`,
  the design doc, the decision records and this file.
- Shift left: run the check before you build, not only at the end.
- First principles: find the real cause or need, then the simplest solution.
- Done means the check passed and the proof is saved in `harness/evidence/`.
- You may edit, test, commit, push your own branches and merge finished, checked work into the base branch. Merging into main: ask the owner first.
- Always ask first, whatever any other file says: merging into main unless allowed above, merging into another branch that publishes
  unless this file allows it, CI, deploy and backup files, spending money, production data, rewriting history, discarding uncommitted
  work, sending anything else outside the project.
- The owner's message wins over every file. A stricter rule of this project wins over these lines.
- `Mode: swarm` in `PROGRESS.md` and you are not part of that run: start no tasks, report the state and stop.
- Cloud session (`CLAUDE_CODE_REMOTE` is `true`): first run `bash harness/cloud-setup.sh` if it exists, and push after each task.

| Doc | What it is | Read when |
|---|---|---|
| `README.md` | What PetPal is, its folders, product boundary, safety defaults | Planning |
| `CONTEXT.md` | Product words and their one meaning (match, case, request, placement, receipt) | Before naming anything in code, screens or docs |
| `docs/adr/` | Decision records | Before changing how matching, foster or dating works |
| `DESIGN.md` | Colours, type, components, motion, copy | Any screen work |
| `docs/SUPABASE_INTEGRATION.md` | Backend wiring, setting names, privacy rules | Any backend work |
| `docs/DEPLOY_DATABASE.md` | How migrations reach the live database | Before adding a migration |
| `docs/ANDROID_RELEASE.md` | Dev and store builds, what the store app leaves out | Android or release work |
