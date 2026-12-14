// Pages of the scientific site (issue #29). Each page is plain HTML; links come from the shared
// site addresses in packages/shared/src/sites.mjs, so no address is written here.
//
// Status tags: "available" (deployed and usable), "progress" (being written), "planned" (a project
// target in PROJECT.md with nothing deployed yet). Keep them honest; check the code before
// marking something available.

import {
    APP_PATHS,
    REPOSITORY,
    appUrl,
    modelUrl,
    repositoryUrl,
    siteUrl,
} from '../../../packages/shared/src/sites.mjs';

const status = (kind) => {
    const label = { available: 'Available', progress: 'In progress', planned: 'Planned' }[kind];
    return `<span class="status status-${kind}">${label}</span>`;
};

const ext = (href, text) => `<a href="${href}" rel="noopener">${text}</a>`;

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
      <p>The terminal inside the model controls the same scene as the buttons: set the date, change mode, point the camera, or view a body's phase from another body.</p>
      <p class="links">
        <a href="${appUrl(APP_PATHS.commandReference)}">Command reference (Spanish)</a>
        <a href="${siteUrl('science', 'astra/')}#commands">Examples</a>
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
      <div class="entry-head"><h3><a href="${siteUrl('science', 'astra/')}">Language specification</a></h3>${status('progress')}</div>
      <p>Syntax and semantics for scripts that describe scenes, images, videos and diagrams.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${siteUrl('science', 'compiler/')}">Compiler</a></h3>${status('planned')}</div>
      <p>An implementation of the specification, versioned independently. Candidate targets: Python, LaTeX and JavaScript.</p>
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
        nav: 'Specification',
        title: 'Astra language specification',
        description: 'Status of the Astra Language Definition and the commands the Solar System model runs today.',
        body: () => `
<header class="page-head">
  <p class="kicker">Astra</p>
  <h1>Language specification ${status('progress')}</h1>
  <p class="lede">The Astra Language Definition will specify the syntax and semantics of scripts that describe scenes, images, videos and diagrams. It has not been published yet. This page will hold it, versioned, with the date of each revision.</p>
</header>

<section aria-labelledby="scope-title">
  <h2 id="scope-title">What the specification must cover</h2>
  <p>Astra scripts are meant to be shared as scientific results, so the language must carry what is needed to interpret one:</p>
  <ul class="plain">
    <li>sources of the data a scene uses,</li>
    <li>units, reference frames and time scales,</li>
    <li>assumptions and display approximations, kept apart from physical values.</li>
  </ul>
  <p class="source">From ${ext(repositoryUrl('PROJECT.md'), 'PROJECT.md')} and ${ext(repositoryUrl('SOLAR-SYSTEM-MODEL.md'), 'the Solar System model requirements')}.</p>
</section>

<section aria-labelledby="commands">
  <h2 id="commands">Astra 1.0 commands in the model today</h2>
  <p>The model's terminal runs the Astra 1.0 command set. Command names, arguments and behavior are kept stable while the model changes. A few examples:</p>
  <table>
    <thead><tr><th scope="col">Command</th><th scope="col">Effect</th></tr></thead>
    <tbody>
      <tr><td><code>date</code></td><td>Shows the simulation time in UTC, its TDB equivalent, and whether positions come from the Horizons tables or an approximate model.</td></tr>
      <tr><td><code>date 2030-06-01</code></td><td>Sets the simulation date (UTC). Time keeps running at the real rate.</td></tr>
      <tr><td><code>date now</code></td><td>Returns to the current date and time.</td></tr>
      <tr><td><code>mode scientific</code></td><td>Switches the interface skin; body, camera and time stay the same.</td></tr>
      <tr><td><code>view Moon from Earth</code></td><td>Places the camera at Earth looking at the Moon and reports the phase angle and illuminated fraction from the model's positions.</td></tr>
      <tr><td><code>hide orbits</code> / <code>show orbits</code></td><td>Hides or shows the orbit lines.</td></tr>
    </tbody>
  </table>
  <p class="links">
    <a href="${appUrl(APP_PATHS.commandReference)}">Full command reference (Spanish)</a>
    <a href="${modelUrl('scientific')}">Try them in Scientific mode</a>
  </p>
  <p class="note">Commands marked with an asterisk in the reference are not implemented yet.</p>
</section>

<section aria-labelledby="contribute-title">
  <h2 id="contribute-title">Contributing to the definition</h2>
  <p>Proposals and questions about the language go to ${ext(REPOSITORY.discussions, 'GitHub Discussions')} or ${ext(REPOSITORY.issues, 'the issue tracker')}.</p>
</section>
`,
    },
    {
        page: 'compiler/',
        nav: 'Compiler',
        title: 'Astra compiler',
        description: 'Status, planned output targets and releases of the Astra compiler.',
        body: () => `
<header class="page-head">
  <p class="kicker">Astra</p>
  <h1>Compiler ${status('planned')}</h1>
  <p class="lede">The Astra Compiler will implement the <a href="${siteUrl('science', 'astra/')}">language specification</a>. Its releases will be versioned independently of the specification and the model, and each release will list the capabilities it supports.</p>
</header>

<section aria-labelledby="targets-title">
  <h2 id="targets-title">Candidate output targets</h2>
  <table>
    <thead><tr><th scope="col">Target</th><th scope="col">Status</th></tr></thead>
    <tbody>
      <tr><td>Python</td><td>${status('planned')}</td></tr>
      <tr><td>LaTeX</td><td>${status('planned')}</td></tr>
      <tr><td>JavaScript</td><td>${status('planned')}</td></tr>
    </tbody>
  </table>
  <p class="source">Targets from ${ext(repositoryUrl('PROJECT.md') + '#astra-toolchain', 'PROJECT.md')}.</p>
</section>

<section aria-labelledby="releases-title">
  <h2 id="releases-title">Releases</h2>
  <div class="empty">
    <p><strong>No releases yet.</strong> The first release will appear here with its version, supported capabilities and changelog.</p>
    <p class="links">${ext(REPOSITORY.url + '/releases', 'Watch releases on GitHub')}</p>
  </div>
</section>
`,
    },
    {
        page: 'docs/',
        nav: 'Documentation',
        title: 'Documentation',
        description: 'Model requirements, data provenance, lighting, audit notes and the Astra command reference.',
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
      <div class="entry-head"><h3><a href="${appUrl(APP_PATHS.commandReference)}">Astra 1.0 command reference</a> <span class="where">this deploy</span></h3></div>
      <p>Every terminal command of the model, in Spanish. Commands marked with an asterisk are not implemented yet.</p>
    </li>
    <li>
      <div class="entry-head"><h3><a href="${siteUrl('science', 'astra/')}">Language specification</a></h3>${status('progress')}</div>
      <p>Getting-started material, a language reference and examples will follow the specification.</p>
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
