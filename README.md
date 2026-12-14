# AstraSolaris

Live site: [production](https://astra-solaris.netlify.app/) · [develop preview](https://develop--astra-solaris.netlify.app/).

![banner](./img_as/bg-readme.jpg?raw=true)

![Node.js CI](https://github.com/SDEscobedo/AstraSolaris/workflows/Node.js%20CI/badge.svg)
![GitHub](https://img.shields.io/github/license/SDEscobedo/AstraSolaris)
[![Netlify Status](https://api.netlify.com/api/v1/badges/fb766ed0-27e1-4c4e-82bf-a0fd455113a6/deploy-status)](https://app.netlify.com/sites/astrasolaris/deploys)

_Open Source 3d modeling for astronomy and astronautics._

## Overview
Astra Solaris is a set of software projects dedicated to astronomy and astronautics. All Astra Solaris projects are open source under MIT licence. The Institute of Astronomy and Meteorology of the University of Guadalajara is official partner and main scientific collaborator. You can contact us for participating in the development. Collaboration is NOT restricted to scientists and programmers.

## Visit website

Know more about this project at [www.astrasolaris.org](https://astrasolaris.org). The on-line access to the main model can be found at [www.astrasolaris.org/app/solarsystem.](https://astrasolaris.org/app/solarsystem)

For the list of active projects you can visit www.astrasolaris.org/site/projects

## Collaboration
This project is mean to be open to different kinds of collaboration. You can contribute in the next items:

* Proposing ideas for new projects or for improving the existing ones.
* Scientific reviews and tests.
* Making graphic material for projects and media (pictures, banners, etc.)
* Using Astra Solaris projects and finding problems.
* Sharing.

To collaborate this way you can join in the [discussions](https://github.com/SDEscobedo/AstraSolaris/discussions). You can also contact us at www.astrasolaris.org/site/contact

* Supporting Astra Soalaris. For supporting refer to the _Sponsor this project_ in this repo.

* Contribute with code development. For development guide view [collaboration instructions](.github/CONTRIBUTING.md)

If you will participate please follow the [code of conduct](.github/CODE_OF_CONDUCT.md).

## Development

The repository is a [pnpm](https://pnpm.io/) workspace. Use Node.js 22 (see `.nvmrc`) and the pnpm version pinned in `package.json` (`corepack enable` installs it).

```bash
pnpm install --frozen-lockfile   # install every workspace package
pnpm test                        # Solar System checks (ephemeris, accuracy, modes, commands, lighting, bibliography)
pnpm build                       # build all packages and assemble the site in dist/
pnpm start                       # serve dist/ locally
pnpm dev:website                 # public site (apps/website) with Vite
```

| Path | Contents |
| --- | --- |
| `apps/solarsystem` | Solar System model and Gallery (Orbital Elements, Sky, Bennu, planet sizes, periodic table), their sources, data and checks |
| `apps/website` | Public and educational site at `/`: landing page and Gallery, opens the model in Normal mode |
| `apps/science` | Scientific site at `/science/`: research tools, the Astra language page, the terminal reference, the terminal script compiler and documentation, opens the model in Scientific mode |
| `packages/compiler` | Terminal script compiler: checks scripts of terminal lines (the terminal's partial implementation of Astra 1.1) and compiles them to JavaScript (`pnpm astra check <file>`, `pnpm astra compile <file>`) |
| `packages/shared` | Shared constants, utilities and types; site addresses in `src/sites.mjs` |
| `site/`, `img_as/` | Legacy site pages and images |
| `netlify/`, `db/` | Netlify Functions and Netlify Database migrations and schema |

### Netlify build settings

The settings are in [netlify.toml](netlify.toml), which takes precedence over the project's UI settings:

| Setting | Value |
| --- | --- |
| Base directory | repository root (empty) |
| Package directory | empty (the root workspace builds every package) |
| Build command | `pnpm build` |
| Publish directory | `dist` |
| Functions directory | `netlify/functions` |
| Node.js | from `.nvmrc` (22) |
| Package manager | pnpm, detected from `pnpm-lock.yaml`; version from `packageManager` in `package.json` |

`dist/` holds the public site at `/`, the scientific site at `/science/`, the Solar System app and Gallery at `/app/solarsystem` and `/app/gallery/…` (with `/build/`, `/css/`, `/data/`, `/docs/`), and the legacy pages at `/site/`. `_redirects` keeps the old `/solarsystem` and `/galery/…` URLs working. Site addresses are defined once in `packages/shared/src/sites.mjs`.

## Working with agents

Contributors and AI agents should read [AGENTS.md](AGENTS.md) for workspace instructions and verification guidance, and [PROJECT.md](PROJECT.md) for the project identity, architecture, and planned workflows. Before changing the Solar System model, its scientific data, or its rendering, read [SOLAR-SYSTEM-MODEL.md](SOLAR-SYSTEM-MODEL.md) for model requirements and validation expectations.






## License

This project is licensed under the [MIT License](LICENSE).
