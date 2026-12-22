/** Creates indexes and inserts default roles, settings, menus, pages and (disabled) ad placements. Idempotent. */
import "./lib/admin-env";
import { ensureIndexes } from "../src/server/db/indexes";
import { ensureDefaults } from "../src/server/services/setup/defaults";
import { runMain } from "./lib/shutdown";

runMain(async () => {
  const indexes = await ensureIndexes();
  console.log(`Indexes ensured: ${indexes.length}`);
  const inserted = await ensureDefaults();
  console.log(`Defaults inserted: ${JSON.stringify(inserted)}`);
});
