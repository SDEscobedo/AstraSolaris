# Object-linked bibliography

The object-linked bibliography in [PROJECT.md](../../../../PROJECT.md): curated lists of papers shown in the Scientific skin of the Solar System model. The first milestone (issue #30) covers **Mars** and its moon **Phobos**; issue #88 added **Jupiter** and its moon **Europa**.

| Body | Papers | API | Model link |
| --- | --- | --- | --- |
| Mars | 8 | `/api/bibliography/mars` | `/app/solarsystem?mode=scientific&body=Mars#bibliography` |
| Phobos | 9 | `/api/bibliography/phobos` | `/app/solarsystem?mode=scientific&body=Phobos#bibliography` |
| Jupiter | 9 | `/api/bibliography/jupiter` | `/app/solarsystem?mode=scientific&body=Jupiter#bibliography` |
| Europa | 9 | `/api/bibliography/europa` | `/app/solarsystem?mode=scientific&body=Europa#bibliography` |

## Where it lives

| Part | File |
| --- | --- |
| Curated list: DOIs, linked bodies, relevance notes | [curation.json](curation.json) |
| Paper metadata fetched from Crossref (cited, never typed in) | [papers.json](papers.json) |
| Database schema (Drizzle ORM) | [db/schema.ts](../../../../db/schema.ts) |
| Migrations (schema, then seed generated from the two files above) | `netlify/database/migrations/` |
| API | [netlify/functions/bibliography.mts](../../../../netlify/functions/bibliography.mts): `GET /api/bibliography/<body>` (`mars`, `phobos`, `jupiter`, `europa`) |
| Page panel | `#biblio_panel` in [app/solarsystem.html](../../app/solarsystem.html), logic in [src/astra.js](../../src/astra.js) and [src/bibliography.mjs](../../src/bibliography.mjs) |
| Checks (`pnpm test`) | [scripts/verify-bibliography.mjs](../../scripts/verify-bibliography.mjs) |

## Storage: Netlify Database

The papers are stored in Netlify Database (managed Postgres) on the sponsored team's `astra-solaris` project, in three tables:

- `papers`: one row per DOI (lower case, unique), with title, authors in order, year, venue, Crossref work type, the Crossref request URL and the retrieval time.
- `objects`: one row per Solar System body (`slug`, scene `name`, `kind`, NAIF ID from the model's Horizons files, parent).
- `paper_objects`: links a paper to a body, with a required `relevance` note and a display `position`. A paper can belong to several bodies (of the 28 papers, three are linked to both Mars and Phobos and two to both Jupiter and Europa; the IAU rotational elements report is linked to all four bodies).

Netlify provisions the database when the first deploy that contains migrations is built, and applies the migrations in `netlify/database/migrations/` automatically: on each Deploy Preview, to that preview's own database branch (a copy of production), and on production, just before a deploy is published. No connection string or password is stored in the repository; Netlify supplies the connection to the function at runtime.

## Sources and citation

- **DOIs** were found with Crossref bibliographic searches: Mars and Phobos on 2026-12-10, Jupiter and Europa on 2026-12-14. Each search URL is recorded in `curation.json` (`found`). None were written from memory.
- **Metadata** (title, authors, year, journal, volume, issue, pages, publisher) is fetched per DOI from the Crossref REST API, `https://api.crossref.org/works/<DOI>`. The exact URL and retrieval time are stored for each paper in `papers.json` and in the `metadata_source` and `retrieved_at` columns. Crossref metadata is CC0. Titles are kept as Crossref gives them (one is in capitals).
- **Relevance notes** are curator notes for maintainer review. They use the paper's title, its Crossref abstract where Crossref has one, and the model's own data files (for example the `mar099`, `jup365_merged` and `DE441` ephemeris sources in `data/horizons/`). They contain no numerical values.

## Shareable links

- Model, Scientific skin, with the body selected and its papers shown: `/app/solarsystem?mode=scientific&body=Phobos#bibliography` (the panel's "Shareable link" and "Copy link" give this URL).
- JSON: `/api/bibliography/phobos`.

`body=` works with any scene body name. Bodies without a curated list show "No curated papers … yet".

## Updating the list

1. Find the DOI with a Crossref search and record the search URL in `curation.json`, together with the linked bodies and a relevance note for each.
2. `pnpm fetch:bibliography` to refresh `papers.json` from Crossref.
3. Create a new seed migration and fill it from the data files. Run these from the repository root, where `drizzle.config.ts` and `netlify/database/migrations/` are:

   ```bash
   pnpm exec drizzle-kit generate --custom --name seed_<what_changed>_bibliography
   node apps/solarsystem/scripts/bibliography-sql.mjs --out netlify/database/migrations/<new folder>/migration.sql
   ```

   The seed statements are upserts, so a new seed updates existing rows in place. Removing a paper or a link needs an explicit `DELETE` in a migration. Never edit a migration that has already been applied.
4. `pnpm test`. The checks confirm that the newest seed migration matches the data files.
