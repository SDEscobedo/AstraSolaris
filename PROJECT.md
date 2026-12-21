# Astra Solaris project

## Identity and purpose

Astra Solaris is an open-source software ecosystem for creating and exploring scientific visualizations. Astra is the language at its center. The interactive Solar System is its flagship application, with astronomy and astronautics as the first areas of focus.

The project should help people learn a concept, find research, or inspect and share a scientific result. Preserve the sources, units, reference frames, time scales, and assumptions needed to interpret a visualization. Share source code, scripts, and inputs when possible.

## Sites and audiences

| Experience | Purpose | Default model mode |
| --- | --- | --- |
| Public and educational site | An immersive introduction, educational content, and a Gallery of standalone visualizations such as Orbital Elements. The Gallery can include work made with other tools. | Normal |
| Scientific site | A direct interface for accessing research workflows and technical Astra resources: the language page, the terminal reference, documentation, and links to the specification and the compiler. | Scientific |

Gallery items are Solar System, astronomy or astronautics visualizations. Each one states what it teaches, its sources and its approximations, and links to its source code, in an information panel in English and Spanish declared in `apps/solarsystem/src/gallery-info.mjs`. Pages that are not Gallery items, such as the old Periodic Table and development test pages, may stay reachable by their own address, but they are marked `noindex` and are not listed or linked (`UNLISTED_GALLERY_PAGES` in `packages/shared/src/sites.mjs`).

The sites and model belong in the same repository, with separate builds for the sites and one deployed Solar System app. The model uses a single set of scientific data and simulation logic. The two modes are interface skins. Normal emphasizes exploration and simple controls. Scientific exposes the data and tools needed for research.

Either site can set the initial mode through the model link. A user can switch at any time while keeping the selected body, camera, and simulation time. A shared scene link should be able to specify its opening mode.

The [Solar System model requirements](SOLAR-SYSTEM-MODEL.md) define what both skins must preserve and how model changes are validated.

## Languages

The public and educational site, the Gallery and the Solar System model are offered in English (`en`) and Spanish (`es`). The scientific site stays in English.

- The page opens in the language given by `?lang=en|es` in the address, then the reader's saved choice, then the browser's language, then English. A language switch on each page saves the choice, and links between the site, the Gallery and the model carry `?lang=`.
- Terminal commands, their arguments and the terminal's replies stay in English in both languages, so scripts and shared commands work everywhere. The command reference is offered in both languages, with the commands themselves in English.
- Every new user-facing string is written in both languages. Scientific names, symbols, units and Astra code are not translated.
- In the Solar System model, the interface (buttons, panels, labels, status and help text) follows the language. The generated scientific readouts of the Scientific mode (a body's data source, frame and lighting, trajectory and closest-approach details, script results and paper metadata) stay in English, like the terminal, because they quote data sources and terms that are checked against them. Body names on buttons and labels are translated; terminal commands take the English names.
- The shared language code is `packages/shared/src/i18n.mjs`; the public site's strings are in `apps/website/src/i18n/es.json` and the model's in `apps/solarsystem/src/model-i18n.mjs`. `scripts/verify-i18n.mjs` checks that each dictionary has the same keys in both languages and that every string of the model page has Spanish.

## Astra toolchain

Astra is one language with one definition, and several implementations of it. Keep these three things apart:

- The **Astra language specification** defines the language and nothing else: its syntax, its meaning and its formal grammar, with no implementation details. It lives in its own repository, [SDEscobedo/astra-language-specification](https://github.com/SDEscobedo/astra-language-specification); the current version is **Astra 1.1**. Changes to the language are made there, never in this repository.
- The **Astra compiler** is the full implementation of the specification: it reads any Astra script and produces scenes, images, videos and documents through output stages. It lives in its own repository, [SDEscobedo/astra-compiler](https://github.com/SDEscobedo/astra-compiler); its first release is a design document, so it does not compile scripts yet.
- The **Solar System terminal** in this repository is a **partial implementation** of Astra 1.1. Its commands are the observer actions of the language (`goto`, `jump to`, `around`, `zoom`, `target`, `date`, `show`/`hide map`) that make sense in the Solar System model, plus a few model extensions. [docs/astra-terminal.md](docs/astra-terminal.md) is its reference: which part of Astra it implements, its matching rules and its scripts. The **terminal script compiler** (`packages/compiler`) belongs to that partial implementation: it checks files of terminal lines and compiles them to JavaScript that the model runs with `?script=`. It is not the Astra compiler and gains no other targets here.

Work on the terminal, its reference or its script compiler is work on the partial implementation, and it follows the specification: a terminal feature that the specification does not define is a model extension and is documented as one. Work on the language goes to the specification repository, and work on full compilation goes to the compiler repository.
- **Astra Documentation** serves language users with a reference, examples, and getting-started material.
- **artastra** is the reusable Three.js planet-rendering package.

## Scientific workflows

**Object-linked bibliography.** In Scientific mode, selecting a body should show relevant papers alongside the scene. Store each DOI once and associate it with one or more bodies, with a note about why it belongs under each body. The first milestone is a curated collection for one planet and one of its moons: Mars and Phobos, stored in Netlify Database (Postgres) on the sponsored team. Jupiter and Europa followed (issue #88). See [apps/solarsystem/data/bibliography/README.md](apps/solarsystem/data/bibliography/README.md).

**Trajectory import.** Let scientists load timestamped positions from their own mission analysis, with units, reference frame, origin, and time scale. Display the spacecraft path against moving Solar System bodies and let users inspect an event such as closest approach. The first milestone is to validate an imported published flyby against its documented event geometry. Generation from orbital parameters can follow, with a documented propagation model.

## Delivery and maintenance

The pnpm workspace holds the Solar System app and Gallery (`apps/solarsystem`), the public site built from the refactored-setup landing page (`apps/website`, served at `/`), the scientific site (`apps/science`, served at `/science/`), the terminal script compiler (`packages/compiler`) and a shared package (`packages/shared`). For now both sites share one domain; their addresses are kept in `packages/shared/src/sites.mjs` so they can move to subdomains with redirects. The trajectory workflow is a project target. Check current code before assuming a capability is implemented.

The hosting target is the sponsored Netlify team. Establish a repeatable build and verify a preview there before moving production traffic. Use GitHub checks and Netlify Deploy Previews to make proposed changes reviewable. Agent Runners can prepare bounded changes while the existing production release remains online. A maintainer can approve and merge changes when ready.
