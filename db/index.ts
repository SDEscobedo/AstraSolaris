import { drizzle } from "drizzle-orm/netlify-db";
import * as schema from "./schema.js";

// The connection is configured by Netlify (production database or the deploy's branch);
// no credentials live in the repository.
export const db = drizzle({ schema });
