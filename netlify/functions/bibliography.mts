// GET /api/bibliography/:object — papers linked to a Solar System body (issue #30).
//
//   /api/bibliography/mars
//   /api/bibliography/phobos
//   /api/bibliography/jupiter
//   /api/bibliography/europa
//
// Reads the Netlify Database tables defined in db/schema.ts. The connection is provided by
// Netlify (production database, or the deploy preview's own branch); no credentials in code.
import { eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { objects, paperObjects, papers } from "../../db/schema.js";
import { objectSlug, shapeBibliography } from "../../apps/solarsystem/src/bibliography.mjs";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=0, must-revalidate",
      ...headers,
    },
  });

export default async (req: Request, context: { params: Record<string, string> }) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return json({ error: "Method not allowed" }, 405, { Allow: "GET, HEAD" });
  }
  const slug = objectSlug(context.params?.object);
  if (!slug) return json({ error: "Unknown object name" }, 400);

  try {
    const [object] = await db.select().from(objects).where(eq(objects.slug, slug)).limit(1);
    if (!object) {
      return json({ error: "No curated bibliography for this object yet", object: { slug }, count: 0, papers: [] }, 404);
    }
    const rows = await db
      .select({ paper: papers, relevance: paperObjects.relevance, position: paperObjects.position })
      .from(paperObjects)
      .innerJoin(papers, eq(paperObjects.paperId, papers.id))
      .where(eq(paperObjects.objectId, object.id));
    // The list changes only with a deploy (seed migrations), so the CDN may keep it briefly.
    return json(shapeBibliography(object, rows), 200, {
      "Netlify-CDN-Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
    });
  } catch (error) {
    console.error("Bibliography query failed", error);
    return json({ error: "Bibliography database unavailable" }, 503);
  }
};

export const config = {
  path: "/api/bibliography/:object",
};
