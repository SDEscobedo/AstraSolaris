# Working on Astra Solaris

Read [PROJECT.md](PROJECT.md) for the project identity, audiences, architecture, and planned scientific workflows. Its "Astra toolchain" section says what Astra is: the language is defined only in [SDEscobedo/astra-language-specification](https://github.com/SDEscobedo/astra-language-specification) (Astra 1.1), the full compiler is designed in [SDEscobedo/astra-compiler](https://github.com/SDEscobedo/astra-compiler), and the Solar System terminal here is a partial implementation of Astra 1.1. Issues that change the language or the full compiler belong in those repositories, not here. Read [Solar System model requirements](SOLAR-SYSTEM-MODEL.md) before changing the model, its scientific data, or its rendering. Use the checked-out code and package scripts to confirm what is implemented on the current branch.

## Workspace

The repository is a pnpm workspace (issue #21). Use Node.js 22 (`.nvmrc`; 20 or newer works) and the pnpm version pinned in `packageManager` in the root package.json (`corepack enable` picks it up). `pnpm-lock.yaml` is the only lockfile; do not add a `package-lock.json`.

- Install with `pnpm install --frozen-lockfile`.
- Build everything with `pnpm build`: it builds each workspace package and assembles the deployed site in `dist/`. Serve that locally with `pnpm start`, or run `pnpm build` and then `netlify dev --port 8889` to include `_redirects` and the `/api/bibliography` function.
- Test with `pnpm test` (the compiler's tests, the Solar System checks in `apps/solarsystem/scripts/`, the public site's vitest suite in a jsdom environment (`pnpm --filter @astra-solaris/website test:run`), then `scripts/verify-i18n.mjs` for the language dictionaries, `scripts/verify-sites.mjs` for the two sites and their links into the model, and `scripts/verify-astra-terminal.mjs`). Run relevant tests where they exist.

| Path | Contents | URL on the site |
| --- | --- | --- |
| `apps/solarsystem` | Solar System model (`app/solarsystem.html`) and Gallery (`app/gallery/`), sources in `src/`, data in `data/`, checks in `scripts/` and `test/`, model docs in `docs/`. Rollup builds `build/`. | `/app/`, `/build/`, `/css/`, `/data/`, `/docs/` |
| `apps/website` | Public and educational site: the immersive landing from `refactored-setup` (Vite), with the Gallery; opens the model in Normal mode. Start it with `pnpm dev:website --host 127.0.0.1`. | `/` |
| `apps/science` | Scientific site: research tools, the Astra language page, the terminal reference, the terminal script compiler and documentation pages (static HTML from `src/pages.mjs`); opens the model in Scientific mode. | `/science/` |
| `packages/compiler` | Terminal script compiler (`@astra-solaris/compiler`), part of the terminal's partial implementation of Astra 1.1, not the full Astra compiler: parser for terminal lines, JavaScript target and the `astra` CLI (`pnpm astra check <file>`, `pnpm astra compile <file>`); tests in `test/`, run by `pnpm test`. Sample scripts are in `apps/solarsystem/data/scripts/` and run in the model with `?script=`. | none |
| `packages/shared` | Shared constants, utilities and types. `src/sites.mjs` holds every site address and the model and Gallery link helpers; change site paths only there. `src/i18n.mjs` picks the page language and translates (issue #106). | none |
| `site/`, `img_as/` | Legacy site pages and images, kept so old links keep working | `/site/`, `/img_as/` |
| `docs/` | Repository documents: `astra-terminal.md`, the reference of the terminal's partial implementation of Astra 1.1 (not the language specification, which is in its own repository), rendered on the scientific site at `/science/terminal/` (`scripts/verify-astra-terminal.mjs` keeps it in step with the terminal's `COMMANDS`) | `/science/terminal/` (rendered) |
| `netlify/`, `db/`, `drizzle.config.ts` | Netlify Functions, Netlify Database migrations and schema | `/api/bibliography/:object` |

Keep the `*/<name>` patterns in `pnpm-workspace.yaml` (see the comment there): with `apps/*` and `packages/*`, the Netlify CLI finds several projects and `netlify deploy` fails in the Agent Runner.

The Gallery and the model reference each other with relative paths (`../build/`, `../../css/`), so `scripts/assemble-site.mjs` keeps these directories as siblings at the root of `dist/`, places the public site at the root and the scientific site at its path from `sites.mjs`. Old URLs are redirected in `_redirects`.
- Write every user-facing string of the public site, the Gallery and the model in English and Spanish, through `packages/shared/src/i18n.mjs` and the page's dictionaries (PROJECT.md, "Languages"); `scripts/verify-i18n.mjs` fails when a key is missing in either language. Terminal commands and replies stay in English.
- For UI changes, verify the affected behavior in a local browser or Deploy Preview. Report any checks you could not run.

## Agent Runner workflow

Use the issue or run prompt to determine the scope and acceptance criteria. Make a focused change, explain how you verified it, and include the Deploy Preview in the handoff when available. Report any effect on scientific behavior, compatibility, or deployment. Leave production publication and merging to the maintainer.

Changes to ephemerides, time scales, frames, units, trajectory interpretation, or compiler semantics need a cited reference or representative fixture and maintainer review. Fetch scientific values and references from their sources with the shell (for example `curl` to JPL Horizons) and cite the URL or query; never rely on recalled values. See [Solar System model requirements](SOLAR-SYSTEM-MODEL.md). Keep credentials in the deployment environment. Use preview or test data when verifying database changes.

Never create or change files under `.github/` (workflows, actions, settings). The runner cannot push them, so its PR is refused and the backlog stops. If CI should run a new test, add it to a package script that CI already runs (for example `pnpm test`), and describe any CI change the maintainer should make in the PR description.

## Netlify project context

Use this short prompt in the saved Project context for each GitHub-connected Astra Solaris project on the sponsored team.

> Read AGENTS.md and PROJECT.md from the checked-out branch before making changes. Follow the task scope and verification guidance. For model work, read SOLAR-SYSTEM-MODEL.md. Preserve one shared Solar System model with Normal and Scientific modes. Return your checks, preview link when available, and anything the maintainer needs to review.
