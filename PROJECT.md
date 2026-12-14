# Astra Solaris project

## Identity and purpose

Astra Solaris is an open-source software ecosystem for creating and exploring scientific visualizations. Astra is the language at its center. The interactive Solar System is its flagship application, with astronomy and astronautics as the first areas of focus.

The project should help people learn a concept, find research, or inspect and share a scientific result. Preserve the sources, units, reference frames, time scales, and assumptions needed to interpret a visualization. Share source code, scripts, and inputs when possible.

## Sites and audiences

| Experience | Purpose | Default model mode |
| --- | --- | --- |
| Public and educational site | An immersive introduction, educational content, and a Gallery of standalone visualizations such as Orbital Elements. The Gallery can include work made with other tools. | Normal |
| Scientific site | A direct interface for accessing research workflows and technical Astra resources, including the specification, documentation, and compiler. | Scientific |

The sites and model belong in the same repository, with separate builds for the sites and one deployed Solar System app. The model uses a single set of scientific data and simulation logic. The two modes are interface skins. Normal emphasizes exploration and simple controls. Scientific exposes the data and tools needed for research.

Either site can set the initial mode through the model link. A user can switch at any time while keeping the selected body, camera, and simulation time. A shared scene link should be able to specify its opening mode.

The [Solar System model requirements](SOLAR-SYSTEM-MODEL.md) define what both skins must preserve and how model changes are validated.

## Astra toolchain

- The **Astra Language Definition** specifies syntax and semantics for scripts that describe scenes, images, videos, and diagrams. Its first version, [Astra 1.0](docs/astra-1.0.md), specifies the command language of the Solar System model's terminal; the scene syntax is future work.
- The **Astra Compiler** implements that specification (`packages/compiler`). Release 0.1.0 checks Astra 1.0 command scripts and compiles them to JavaScript that the model runs with `?script=`; Python and LaTeX are planned targets. Version compiler releases independently and make supported capabilities discoverable in the technical documentation.
- **Astra Documentation** serves language users with a reference, examples, and getting-started material.
- **artastra** is the reusable Three.js planet-rendering package.

## Scientific workflows

**Object-linked bibliography.** In Scientific mode, selecting a body should show relevant papers alongside the scene. Store each DOI once and associate it with one or more bodies, with a note about why it belongs under each body. The first milestone is a curated collection for one planet and one of its moons: Mars and Phobos, stored in Netlify Database (Postgres) on the sponsored team. Jupiter and Europa followed (issue #88). See [apps/solarsystem/data/bibliography/README.md](apps/solarsystem/data/bibliography/README.md).

**Trajectory import.** Let scientists load timestamped positions from their own mission analysis, with units, reference frame, origin, and time scale. Display the spacecraft path against moving Solar System bodies and let users inspect an event such as closest approach. The first milestone is to validate an imported published flyby against its documented event geometry. Generation from orbital parameters can follow, with a documented propagation model.

## Delivery and maintenance

The pnpm workspace holds the Solar System app and Gallery (`apps/solarsystem`), the public site built from the refactored-setup landing page (`apps/website`, served at `/`), the scientific site (`apps/science`, served at `/science/`), the Astra Compiler (`packages/compiler`) and a shared package (`packages/shared`). For now both sites share one domain; their addresses are kept in `packages/shared/src/sites.mjs` so they can move to subdomains with redirects. The trajectory workflow is a project target, and the compiler has its first release with more targets planned. Check current code before assuming a capability is implemented.

The hosting target is the sponsored Netlify team. Establish a repeatable build and verify a preview there before moving production traffic. Use GitHub checks and Netlify Deploy Previews to make proposed changes reviewable. Agent Runners can prepare bounded changes while the existing production release remains online. A maintainer can approve and merge changes when ready.
