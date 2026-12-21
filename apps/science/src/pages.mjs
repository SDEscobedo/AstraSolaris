// Pages of the scientific site (issue #29). Each page is plain HTML; links come from the shared
// site addresses in packages/shared/src/sites.mjs, so no address is written here.
//
// Status tags: "available" (deployed and usable), "progress" (being written), "planned" (a project
// target in PROJECT.md with nothing deployed yet). Keep them honest; check the code before
// marking something available.

import {
    APP_PATHS,
    EXTERNAL_LINKS,
    REPOSITORY,
    appUrl,
    modelUrl,
    repositoryUrl,
    siteUrl,
} from '../../../packages/shared/src/sites.mjs';
import { readFileSync } from 'node:fs';
import { renderMarkdown, tableUnder } from './markdown.mjs';
import { VERSION as COMPILER_VERSION, SUPPORTED_SPEC, TARGETS } from '../../../packages/compiler/src/index.mjs';

// Astra is the language of EXTERNAL_LINKS.astraSpecification (version 1.1); this repository does not
// define it (issue #102). The model's terminal is a partial implementation of it, and its reference
// is written once, in docs/astra-terminal.md, and rendered on /science/terminal/ (issues #89, #102).
export const ASTRA_VERSION = '1.1';
export const ASTRA_TERMINAL_PATH = 'docs/astra-terminal.md';
const terminalRef = readFileSync(new URL('../../../' + ASTRA_TERMINAL_PATH, import.meta.url), 'utf8');
const refField = (name) => {
    const m = terminalRef.match(new RegExp('^\\| ' + name + ' \\| ([^|]+) \\|', 'm'));
    if (!m) throw new Error(ASTRA_TERMINAL_PATH + ': no ' + name + ' row');
    return m[1].trim();
};
export const ASTRA_TERMINAL = {
    revision: refField('Revision').replace(/\s*\(.*\)$/, ''),
    forms: (tableUnder(terminalRef, /^Command forms$/) || []).map((row) => row[0].replace(/^`|`$/g, '')),
};
// Everything after the metadata table: the reference itself.
const terminalRefBody = () => renderMarkdown(terminalRef.split('\n').slice(terminalRef.split('\n').findIndex((l, i, a) => i > 0 && a[i - 1].startsWith('| Published at')) + 1).join('\n'));

const status = (kind) => {
    const label = { available: 'Available', progress: 'In progress', planned: 'Planned' }[kind];
    return `<span class="status status-${kind}">${label}</span>`;
};

const ext = (href, text) => `<a href="${href}" rel="noopener">${text}</a>`;

// Display names of the compiler's output targets (packages/compiler/src/index.mjs).
const TARGET_NAMES = { javascript: 'JavaScript' };

const api = (slug) => appUrl(APP_PATHS.bibliographyApi + slug);

export const pages = [
    {
        page: '',
        nav: 'Overview',
        title: 'Astra Solaris Science',
        description: 'Research tools, the Solar System model in Scientific mode, and the Astra language specification, compiler and documentation.',
        body: () => `
<header class="page-head">
  <p class="kicker">Scientific site</p>
  <h1>Astra Solaris for research</h1>
  <p class="lede">A direct way into the shared Solar System model, its data and the Astra toolchain. Each entry says whether it is available, in progress or planned.</p>
</header>

<section class="launch" aria-labelledby="model-title">
  <div>
    <h2 id="model-title">Solar System model</h2>
    <p>The same model as the public site, opened in Scientific mode. The view shows the simulation time and its time scale, the frame and units, where each position comes from, and which display approximations are active. You can switch to Normal mode at any time; the selected body, camera and simulation time stay as they are.</p>
    <dl class="spec">
      <div><dt>Positions</dt><dd>Planets, Moon, Ceres, Vesta, Pluto: JPL Horizons tables, geometric (no light-time or aberration), 2000-01-01 to 2031-01-01 TDB</dd></div>
      <div><dt>Approximate</dt><dd>Moons of Mars, Jupiter and Saturn outside their validation windows (two-body orbits from Horizons elements at 2027-01-01 TDB, within 1&nbsp;% of Horizons positions only in a window around that date); every body outside the covered dates</dd></div>
      <div><dt>Frame</dt><dd>Ecliptic of J2000.0, <code>REF_SYSTEM=ICRF</code></dd></div>
      <div><dt>Units</dt><dd>au, au/d</dd></div>
      <div><dt>Time</dt><dd>UTC input, evaluated in TDB</dd></div>
    </dl>
    <p class="source">From <a href="${appUrl(APP_PATHS.ephemerisProvenance)}">the ephemeris provenance file</a> deployed with the model.</p>
  </div>
  <p class="launch-actions">
    <a class="button" href="${modelUrl('scientific')}">Open in Scientific mode</a>
    <a class="button-quiet" href="${modelUrl('normal')}">Open in Normal mode</a>
  </p>
</section>

<section aria-labelledby="tools-title">
  <h2 id="tools-title">Research tools</h2>
  <ul class="entries">
    <li>
      <div class="entry-head"><h3>Object-linked bibliography</h3>${status('available')}</div>
      <p>Curated papers for a body, shown next to the scene when the body is selected. Each DOI is stored once and linked to one or more bodies with a note on why it belongs there. Curated so far: Mars and Phobos, Jupiter and Europa, in Netlify Database.</p>
      <p class="links">
        <a href="${modelUrl('scientific', { body: 'Mars', hash: 'bibliography' })}">Mars in the model</a>
        <a href="${modelUrl('scientific', { body: 'Phobos', hash: 'bibliography' })}">Phobos in the model</a>
        <a href="${modelUrl('scientific', { body: 'Jupiter', hash: 'bibliography' })}">Jupiter in the model</a>
        <a href="${modelUrl('scientific', { body: 'Europa', hash: 'bibliography' })}">Europa in the model</a>
        <a href="${api('mars')}"><code>GET ${APP_PATHS.bibliographyApi}mars</code></a>
        <a href="${api('phobos')}"><code>GET ${APP_PATHS.bibliographyApi}phobos</code></a>
        <a href="${api('jupiter')}"><code>GET ${APP_PATHS.bibliographyApi}jupiter</code></a>
        <a href="${api('europa')}"><code>GET ${APP_PATHS.bibliographyApi}europa</code></a>
        ${ext(repositoryUrl('apps/solarsystem/data/bibliography/README.md'), 'How the list is curated')}
      </p>
    </li>
    <li>
      <div class="entry-head"><h3>Verified position accuracy</h3>${status('available')}</div>
      <p>Every build compares the model's positions of the planets and the Moon with JPL Horizons at 11 UTC instants and fails when a tolerance is exceeded. The tolerances are for visual placement, not for eclipse, occultation or navigation work.</p>
      <p class="links">
        ${ext(repositoryUrl('SOLAR-SYSTEM-MODEL.md') + '#verified-position-accuracy', 'Tolerances and measured errors')}
        ${ext(repositoryUrl('apps/solarsystem/test/fixtures/horizons-accuracy-reference.json'), 'Reference values and queries')}
      </p>
    </li>
    <li>
      <div class="entry-head"><h3>Ephemeris provenance</h3>${status('available')}</div>
      <p>The Horizons queries, retrieval date, targets, origins, ephemeris sources, sampling step and interpolation method behind every tabulated body.</p>
      <p class="links">
        <a href="${appUrl(APP_PATHS.ephemerisProvenance)}">PROVENANCE.md</a>
        <a href="${appUrl(APP_PATHS.data + 'horizons/manifest.json')}">manifest.json</a>
      </p>
    </li>
    <li>
      <div class="entry-head"><h3>Command terminal</h3>${status('available')}</div>
      <p>The terminal inside the model controls the same scene as the buttons: set the date, change mode, point the camera, or view a body's phase from another body. It is a partial implementation of Astra ${ASTRA_VERSION}: it runs the observer actions the model supports, one line at a time, and adds commands of its own.</p>
      <p class="links">
        <a href="${appUrl(APP_PATHS.commandReference)}">Command reference (Spanish)</a>
        <a href="${siteUrl('science', 'terminal/')}">Reference: Astra in the terminal</a>
        <a href="${siteUrl('science', 'terminal/')}#6-scripts">Examples</a>
      </p>
    </li>
    <li>
      <div class="entry-head"><h3>Trajectory import</h3>${status('progress')}</div>
      <p>Load timestamped positions from your own mission analysis, with units, frame, origin and time scale, and inspect events such as closest approach against the moving bodies. A file in the documented format can be loaded in the model (<code>load xyz</code> or the simulation panel) and is shown as imported data, with its metadata, sample range and interpolation. <code>closest &lt;body&gt;</code> and the Scientific panel give the closest approach to a body over the samples: time in TDB and UTC, distance from the body's center, altitude above its mean radius and relative speed, with the interpolation used.</p>
      <p>Validated on one event: the Juno Earth flyby of 2013-10-09, from a JPL Horizons file of Earth-centered positions and velocities every minute (ecliptic J2000, TDB). The model finds closest approach at 19:22:32.034 TDB (19:21:24.852 UTC), 6,932.489 km from Earth's center, 561.479 km above the mean radius, at 14.931 km/s. That is within 1.0 ms, 3.2 m and 0.033 m/s of the closest approach computed from Horizons states every second. NASA's published value is about 559 km at 19:21 UT. The model's time is in that minute, and its altitude is 2.5 km higher, within the stated 7.6 km tolerance (rounding, and the reference surface is not stated). With the bundled 10-minute example, the result is 4 s and 10.8 km off. Other bodies, events and samplings are not validated. Pending maintainer review.</p>
      <p class="links">
        <a href="${modelUrl('scientific', { date: '2013-10-09T19:20', body: 'Juno', trajectory: APP_PATHS.trajectoryExample })}">Juno Earth flyby example in the model</a>
        <a href="${modelUrl('scientific', { date: '2013-10-09T19:21:25', body: 'Juno', trajectory: APP_PATHS.trajectoryFlybyValidation })}">Validated flyby (1-minute samples): type closest Earth</a>
        <a href="${appUrl(APP_PATHS.trajectoryDocs)}">Format, transform and loading</a>
        <a href="${appUrl(APP_PATHS.trajectoryDocs)}#closest-approach">Closest-approach validation</a>
        ${ext(repositoryUrl('PROJECT.md') + '#scientific-workflows', 'Workflow description')}
      </p>
    </li>
  </ul>
</section>

<section aria-labelledby="astra-title">
  <h2 id="astra-title">Astra toolchain</h2>
  <ul class="entries entries-compact">
    <li>
      <div class="entry-head"><h3><a href="${siteUrl('science', 'astra/')}">Astra language</a></h3>${status('available')}</div>
      <p>Astra ${ASTRA_VERSION} is specified, with a formal grammar, in ${ext(EXTERNAL_LINKS.astraSpecification, 'its own repository')}: a script describes a space, an observer and the products to make, such as 3D scenes, images, videos and diagrams.</p>
    </li>
    <li>
      <div class="entry-head"><h3>${ext(EXTERNAL_LINKS.astraCompiler, 'Astra compiler')}</h3>${status('progress')}</div>
      <p>The full compiler for Astra ${ASTRA_VERSION} is developed in its own repository. Its first release is a design document; nothing compiles complete Astra scripts yet.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${siteUrl('science', 'terminal/')}">Astra in the terminal</a></h3>${status('available')}</div>
      <p>The model's terminal is a partial implementation of Astra ${ASTRA_VERSION}. The reference lists the Astra statements it supports, the commands it adds, and the exact form, answer and errors of every terminal line.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${siteUrl('science', 'compiler/')}">Terminal script compiler</a></h3>${status('available')}</div>
      <p>Terminal script compiler ${COMPILER_VERSION}: checks scripts of terminal lines and compiles them to JavaScript that runs in the model. It belongs to the terminal's partial implementation of Astra ${SUPPORTED_SPEC} and is not the Astra compiler.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${siteUrl('science', 'docs/')}">Documentation</a></h3>${status('available')}</div>
      <p>Model requirements, data provenance, lighting and audit notes, and the command reference.</p>
    </li>
  </ul>
</section>
`,
    },
    {
        page: 'astra/',
        nav: 'Astra',
        title: 'Astra language',
        description: `Astra ${ASTRA_VERSION}, the language for astronomy and astronautics simulation, modeling and visualization: where it is specified and what implements it.`,
        body: () => `
<header class="page-head">
  <p class="kicker">Astra</p>
  <h1>Astra language ${status('available')}</h1>
  <p class="lede">Astra is a language for astronomy and astronautics simulation, modeling and visualization, written in sentences close to plain English. A script describes a space and its objects, an observer, and the products to make: 3D scenes, images, videos and diagrams.</p>
  <p class="links">
    ${ext(EXTERNAL_LINKS.astraSpecification, `Astra ${ASTRA_VERSION} specification`)}
    ${ext(EXTERNAL_LINKS.astraCompiler, 'Astra compiler')}
    <a href="${siteUrl('science', 'terminal/')}">Astra in the terminal</a>
  </p>
</header>

<section aria-labelledby="spec-title">
  <h2 id="spec-title">Specification</h2>
  <article class="doc">
  <p>The language is defined in ${ext(EXTERNAL_LINKS.astraSpecification, 'SDEscobedo/astra-language-specification')}, version ${ASTRA_VERSION}, with a formal grammar. That repository is the only definition of Astra: a script has <code>space</code>, <code>observer</code> and <code>output</code> blocks, and the specification gives its object types, reserved constants, universe and observer actions, sequences, processes, sets, systems and functions. It also says what a full and a partial implementation must do.</p>
  <pre><code class="language-astra">Start space
  Venus
End space

Start observer heliocentric
  in front of Venus
End observer

Start output image</code></pre>
  </article>
</section>

<section aria-labelledby="implementations-title">
  <h2 id="implementations-title">Implementations</h2>
  <ul class="entries">
    <li>
      <div class="entry-head"><h3>${ext(EXTERNAL_LINKS.astraCompiler, 'Astra compiler')}</h3>${status('progress')}</div>
      <p>A full implementation of Astra ${ASTRA_VERSION}, developed in its own repository: it will read complete scripts and make each product with an output stage, from three.js pages to LaTeX. Its first release is a design document; nothing compiles complete Astra scripts yet.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${siteUrl('science', 'terminal/')}">Solar System terminal</a></h3>${status('available')}</div>
      <p>A partial implementation of Astra ${ASTRA_VERSION} in the model: each line typed into the terminal runs at once, as an observer action would. It supports <code>goto</code>, <code>jump to</code>, <code>show</code>, <code>hide</code>, <code>around</code> and <code>zoom</code> in the forms the model can perform, and adds commands of its own. The <a href="${siteUrl('science', 'compiler/')}">terminal script compiler</a> checks files of terminal lines and compiles them to JavaScript for the model.</p>
    </li>
  </ul>
</section>

<section aria-labelledby="contribute-title">
  <h2 id="contribute-title">Contributing to the definition</h2>
  <p>Proposals for the language go to ${ext(EXTERNAL_LINKS.astraSpecification, 'the specification repository')}. Proposals for the model's terminal go to ${ext(REPOSITORY.discussions, 'GitHub Discussions')} or ${ext(REPOSITORY.issues, 'the issue tracker')}.</p>
</section>
`,
    },
    {
        page: 'terminal/',
        nav: 'Terminal',
        title: 'Astra in the Solar System terminal',
        description: `The Solar System model's terminal, a partial implementation of Astra ${ASTRA_VERSION}: supported statements, extensions, and the grammar, semantics and errors of every terminal line.`,
        body: () => `
<header class="page-head">
  <p class="kicker">Astra</p>
  <h1>Astra in the Solar System terminal ${status('available')}</h1>
  <p class="lede">The model's terminal is a partial implementation of <a href="${siteUrl('science', 'astra/')}">Astra ${ASTRA_VERSION}</a>. This reference gives exactly what it accepts and does, revision ${ASTRA_TERMINAL.revision}.</p>
  <p class="links">
    <a href="${modelUrl('scientific')}">Try the terminal in Scientific mode</a>
    ${ext(repositoryUrl(ASTRA_TERMINAL_PATH), 'Source of this page on GitHub')}
    <a href="${appUrl(APP_PATHS.commandReference)}">Command reference (Spanish)</a>
    ${ext(EXTERNAL_LINKS.astraSpecification, `Astra ${ASTRA_VERSION} specification`)}
  </p>
</header>

<article class="doc" aria-label="Astra in the Solar System terminal">
${terminalRefBody()}
</article>

<section aria-labelledby="contribute-title">
  <h2 id="contribute-title">Contributing</h2>
  <p>Proposals for the terminal go to ${ext(REPOSITORY.discussions, 'GitHub Discussions')} or ${ext(REPOSITORY.issues, 'the issue tracker')}. Proposals for the language go to ${ext(EXTERNAL_LINKS.astraSpecification, 'the specification repository')}.</p>
</section>
`,
    },
    {
        page: 'compiler/',
        nav: 'Script compiler',
        title: 'Terminal script compiler',
        description: `Terminal script compiler ${COMPILER_VERSION}: compiles scripts of Solar System terminal lines, a partial implementation of Astra ${SUPPORTED_SPEC}, to JavaScript for the model.`,
        body: () => `
<header class="page-head">
  <p class="kicker">Astra</p>
  <h1>Terminal script compiler ${status('available')}</h1>
  <p class="lede">The terminal script compiler is part of the Solar System terminal's <a href="${siteUrl('science', 'terminal/')}">partial implementation</a> of <a href="${siteUrl('science', 'astra/')}">Astra ${SUPPORTED_SPEC}</a>. Release ${COMPILER_VERSION} reads scripts of terminal lines, reports errors with their line and column, and compiles them to JavaScript that runs in the Solar System model exactly as if the lines were typed into its terminal. Releases are versioned independently of the specification and the model.</p>
  <p>It is not the Astra compiler. The full compiler, which reads any Astra script and produces scenes, images, videos and documents, is designed in ${ext(EXTERNAL_LINKS.astraCompiler, 'its own repository')}.</p>
</header>

<section aria-labelledby="release-title">
  <h2 id="release-title">Current release</h2>
  <table>
    <tbody>
      <tr><th scope="row">Release</th><td>${COMPILER_VERSION} (2026-12-14)</td></tr>
      <tr><th scope="row">Implements</th><td>The terminal profile of Astra ${SUPPORTED_SPEC}: <a href="${siteUrl('science', 'terminal/')}">terminal reference</a>, revision ${ASTRA_TERMINAL.revision}</td></tr>
      <tr><th scope="row">Package</th><td>${ext(repositoryUrl('packages/compiler/README.md'), '@astra-solaris/compiler')} in the repository (command line: <code>pnpm astra</code>)</td></tr>
    </tbody>
  </table>
</section>

<section aria-labelledby="targets-title">
  <h2 id="targets-title">Output targets</h2>
  <table>
    <thead><tr><th scope="col">Target</th><th scope="col">Status</th></tr></thead>
    <tbody>
${Object.keys(TARGETS).map((t) => [t, 'available'])
    .map(([t, kind]) => `      <tr><td>${TARGET_NAMES[t] || t}</td><td>${status(kind)}</td></tr>`).join('\n')}
    </tbody>
  </table>
  <p class="source">JavaScript, for the model, is its only target (${ext(repositoryUrl('PROJECT.md') + '#astra-toolchain', 'PROJECT.md')}); other outputs of Astra belong to the Astra compiler. The JavaScript target emits an ES module whose <code>run(model)</code> executes the commands, one after the other, through the model's command controller, the function the terminal calls.</p>
</section>

<section aria-labelledby="usage-title">
  <h2 id="usage-title">Usage</h2>
  <article class="doc">
  <p>Write one terminal command per line in a <code>.astra</code> file (terminal reference, <a href="${siteUrl('science', 'terminal/')}#6-scripts">section 6</a>). From the repository:</p>
  <pre><code>pnpm astra check tour.astra
pnpm astra compile tour.astra --target javascript -o tour.js</code></pre>
  <p><code>check</code> lists every error and warning as <code>file:line:column: message</code>, with the terminal reference's messages, and compiles nothing. <code>compile</code> writes the module, or nothing if the script has an error.</p>
  <p>The model runs a script from its address with <code>?script=</code> and a path on the same site: a <code>.js</code> file as a compiled module, any other file as terminal script source, checked in the page and then run. A source with an error runs nothing. Before each line the page waits for the camera to stop and the positions to be redrawn, and the Scientific panel shows which script ran and each line's answer. Examples:</p>
  <ul>
    <li><a href="${modelUrl('scientific', { script: APP_PATHS.scriptExample })}">The Moon's phase from Earth on 1 June 2030</a> (source: ${ext(appUrl(APP_PATHS.scriptExample), 'moon-phase.astra')})</li>
    <li><a href="${modelUrl('scientific', { script: APP_PATHS.scriptCompiledExample })}">A tour of the Jupiter system</a> (compiled: ${ext(appUrl(APP_PATHS.scriptCompiledExample), 'jupiter-system.js')})</li>
  </ul>
  <p><code>load xyz</code> is interactive: it opens a file picker and the script waits for the file. Errors that depend on the scene, such as an object that is not in it, are the model's answers when the script runs.</p>
  </article>
</section>

<section aria-labelledby="releases-title">
  <h2 id="releases-title">Releases</h2>
  <ul class="entries">
    <li>
      <div class="entry-head"><h3>${COMPILER_VERSION}</h3>${status('available')}</div>
      <p>2026-12-14 (issue #103). Renamed the terminal script compiler: it records the terminal profile of Astra ${SUPPORTED_SPEC} in compiled modules, and the planned Python and LaTeX targets were dropped, since full compilation belongs to the Astra compiler.</p>
    </li>
    <li>
      <div class="entry-head"><h3>0.1.0</h3></div>
      <p>First release, 2026-12-14 (issue #90). Parser with line and column diagnostics for every form of the terminal reference, JavaScript target, the <code>astra compile</code> and <code>astra check</code> commands, and <code>?script=</code> in the Solar System model. Tested against the terminal: a compiled script, the same script run from source and its lines typed one by one leave the model in the same state.</p>
      <p class="links">${ext(repositoryUrl('packages/compiler/README.md'), 'Release notes and documentation')}</p>
    </li>
  </ul>
</section>
`,
    },
    {
        page: 'docs/',
        nav: 'Documentation',
        title: 'Documentation',
        description: 'Model requirements, data provenance, lighting, audit notes, and the Astra specification and terminal references.',
        body: () => `
<header class="page-head">
  <p class="kicker">Reference</p>
  <h1>Documentation</h1>
  <p class="lede">Documents for people who use the model's results or change the model. Repository documents open on GitHub (<code>${REPOSITORY.branch}</code> branch); files marked "this deploy" are the copies served with the model you are using.</p>
</header>

<section aria-labelledby="model-docs-title">
  <h2 id="model-docs-title">Solar System model</h2>
  <ul class="entries entries-compact">
    <li>
      <div class="entry-head"><h3>${ext(repositoryUrl('SOLAR-SYSTEM-MODEL.md'), 'Model requirements')}</h3></div>
      <p>One model with two skins, data and accuracy rules, illumination, imported trajectories, how changes are verified, and the verified position accuracy table.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${appUrl(APP_PATHS.ephemerisProvenance)}">Ephemeris provenance</a> <span class="where">this deploy</span></h3></div>
      <p>Generated from the Horizons responses: queries, retrieval date, coverage, frame, origins, sources and interpolation.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${appUrl(APP_PATHS.modelDocs + 'lighting.md')}">Lighting</a> <span class="where">this deploy</span></h3></div>
      <p>The Sun as the only light source, what is a display approximation, and how the terminator and phases were checked. ${ext(repositoryUrl('apps/solarsystem/docs/lighting.md'), 'On GitHub')}.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${appUrl(APP_PATHS.modelDocs + 'model-audit.md')}">Model audit</a> <span class="where">this deploy</span></h3></div>
      <p>How the model is implemented: entry point, positions, data, epoch, frame and units. ${ext(repositoryUrl('apps/solarsystem/docs/model-audit.md'), 'On GitHub')}.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${appUrl(APP_PATHS.bibliographyData + 'README.md')}">Bibliography data</a> <span class="where">this deploy</span></h3></div>
      <p>Storage, sources and citation of the object-linked bibliography, and how to update it. ${ext(repositoryUrl('apps/solarsystem/data/bibliography/README.md'), 'On GitHub')}.</p>
    </li>
  </ul>
</section>

<section aria-labelledby="astra-docs-title">
  <h2 id="astra-docs-title">Astra</h2>
  <ul class="entries entries-compact">
    <li>
      <div class="entry-head"><h3>${ext(EXTERNAL_LINKS.astraSpecification, `Astra ${ASTRA_VERSION} specification`)}</h3>${status('available')}</div>
      <p>The definition of the language, with its formal grammar, in its own repository.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${siteUrl('science', 'terminal/')}">Astra in the Solar System terminal</a></h3>${status('available')}</div>
      <p>The terminal as a partial implementation of Astra ${ASTRA_VERSION}: supported statements, extensions, and the grammar, semantics, errors and examples of every terminal line, revision ${ASTRA_TERMINAL.revision}. ${ext(repositoryUrl(ASTRA_TERMINAL_PATH), 'On GitHub')}.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${appUrl(APP_PATHS.commandReference)}">Terminal command reference (Spanish)</a> <span class="where">this deploy</span></h3></div>
      <p>Every terminal command of the model, in Spanish, as a partial implementation of Astra ${ASTRA_VERSION}. Commands marked with an asterisk are not implemented yet.</p>
    </li>
  </ul>
</section>

<section aria-labelledby="project-docs-title">
  <h2 id="project-docs-title">Project</h2>
  <ul class="entries entries-compact">
    <li>
      <div class="entry-head"><h3>${ext(repositoryUrl('PROJECT.md'), 'Project overview')}</h3></div>
      <p>Identity, the two sites and their audiences, the Astra toolchain and the planned scientific workflows.</p>
    </li>
    <li>
      <div class="entry-head"><h3>${ext(repositoryUrl('AGENTS.md'), 'Working on Astra Solaris')}</h3></div>
      <p>Workspace layout, build, tests and verification for contributors. See also ${ext(repositoryUrl('.github/CONTRIBUTING.md'), 'the contributing guide')}.</p>
    </li>
  </ul>
</section>
`,
    },
];
