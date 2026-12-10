// Object-linked bibliography (PROJECT.md "Scientific workflows", issue #30).
//
// One row per DOI in `papers`, one row per Solar System body in `objects`, and the many-to-many
// link in `paper_objects`, which carries the note on why a paper belongs under that body.
// Paper metadata is copied from Crossref (see data/bibliography/), never typed in by hand.
import { sql } from "drizzle-orm";
import { check, integer, pgTable, primaryKey, serial, text, timestamp } from "drizzle-orm/pg-core";

export const papers = pgTable(
  "papers",
  {
    id: serial().primaryKey(),
    // Lower-case DOI without a resolver prefix, e.g. "10.1029/2000je001364". DOIs are case-insensitive.
    doi: text().notNull().unique(),
    title: text().notNull(),
    // Author display names in publication order ("Given Family", or the group name).
    authors: text().array().notNull(),
    year: integer(),
    // Journal, book or series title.
    containerTitle: text("container_title"),
    volume: text(),
    issue: text(),
    pages: text(),
    publisher: text(),
    // Crossref work type, e.g. "journal-article".
    workType: text("work_type"),
    // Where the metadata came from (Crossref REST API URL) and when it was retrieved.
    metadataSource: text("metadata_source").notNull(),
    retrievedAt: timestamp("retrieved_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("papers_doi_lowercase", sql`${t.doi} = lower(${t.doi})`)],
);

export const objects = pgTable(
  "objects",
  {
    id: serial().primaryKey(),
    // URL and API key, lower case: "mars", "phobos".
    slug: text().notNull().unique(),
    // Name of the body in the Solar System model scene: "Mars", "Phobos".
    name: text().notNull(),
    // "planet", "moon", ...
    kind: text().notNull(),
    // NAIF ID, as used for the body in the model's JPL Horizons files (data/horizons/).
    naifId: integer("naif_id").unique(),
    parentSlug: text("parent_slug"),
  },
  (t) => [check("objects_slug_format", sql`${t.slug} ~ '^[a-z0-9-]+$'`)],
);

export const paperObjects = pgTable(
  "paper_objects",
  {
    paperId: integer("paper_id")
      .notNull()
      .references(() => papers.id, { onDelete: "cascade" }),
    objectId: integer("object_id")
      .notNull()
      .references(() => objects.id, { onDelete: "cascade" }),
    // Why this paper belongs under this body (curator's note).
    relevance: text().notNull(),
    // Display order within the body's list (lower first).
    position: integer().notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.paperId, t.objectId] })],
);
