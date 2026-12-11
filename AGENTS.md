# Working on Astra Solaris

Read [PROJECT.md](PROJECT.md) for the project identity, audiences, architecture, and planned scientific workflows. Read [Solar System model requirements](SOLAR-SYSTEM-MODEL.md) before changing the model, its scientific data, or its rendering. Use the checked-out code and package scripts to confirm what is implemented on the current branch.

## Workspace

Check which branch you are on; the layout differs.

- **develop and master** (current site): npm with `package-lock.json`. Install with `npm ci`, build with `npm run build` (Rollup), serve locally with `npm start`. The site pages are in `site/` and `app/`, sources in `src/`, data in `data/`.
- **refactored-setup** (new layout): Node.js 20 or newer and the pnpm version pinned in the root package.json; the landing page is in `apps/website`, shared code in `packages/shared`. Install with `pnpm install --frozen-lockfile`, start with `pnpm dev:website --host 127.0.0.1`, build with `pnpm build:website`.
- Run relevant tests where they exist.
- For UI changes, verify the affected behavior in a local browser or Deploy Preview. Report any checks you could not run.

## Agent Runner workflow

Use the issue or run prompt to determine the scope and acceptance criteria. Make a focused change, explain how you verified it, and include the Deploy Preview in the handoff when available. Report any effect on scientific behavior, compatibility, or deployment. Leave production publication and merging to the maintainer.

Changes to ephemerides, time scales, frames, units, trajectory interpretation, or compiler semantics need a cited reference or representative fixture and maintainer review. Fetch scientific values and references from their sources with the shell (for example `curl` to JPL Horizons) and cite the URL or query; never rely on recalled values. See [Solar System model requirements](SOLAR-SYSTEM-MODEL.md). Keep credentials in the deployment environment. Use preview or test data when verifying database changes.

Never create or change files under `.github/` (workflows, actions, settings). The runner cannot push them, so its PR is refused and the backlog stops. If CI should run a new test, add it to a package script that CI already runs (for example `pnpm test`), and describe any CI change the maintainer should make in the PR description.

## Netlify project context

Use this short prompt in the saved Project context for each GitHub-connected Astra Solaris project on the sponsored team.

> Read AGENTS.md and PROJECT.md from the checked-out branch before making changes. Follow the task scope and verification guidance. For model work, read SOLAR-SYSTEM-MODEL.md. Preserve one shared Solar System model with Normal and Scientific modes. Return your checks, preview link when available, and anything the maintainer needs to review.
