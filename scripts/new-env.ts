/** Usage: pnpm env:new [https://your-site]   prints the settings a new deployment needs, with fresh secrets. Nothing is saved. */
import { randomBytes } from "node:crypto";

const site = process.argv[2] ?? "https://your-site.vercel.app";
if (!/^https:\/\/[a-z0-9.-]+$/i.test(site)) {
  console.error("Usage: pnpm env:new https://your-site   (the address of the site, without a slash at the end)");
  process.exit(1);
}
const secret = () => randomBytes(48).toString("base64url");
console.log(`# Fill in the two addresses, then paste everything into Vercel > Settings > Environment Variables (Production).
# These are secrets: don't commit them, and make new ones for every deployment.
MONGODB_URI=
REDIS_URL=

APP_ENV=production
APP_URL=${site}
MONGODB_DB=blizzardverse
RATE_LIMIT_DRIVER=redis
TRUSTED_PROXY_HOPS=1
STORAGE_DRIVER=none
EMAIL_PROVIDER=none
SESSION_SECRET=${secret()}
SCORE_SIGNING_SECRET=${secret()}
ANON_ID_SALT=${secret()}
CRON_SECRET=${secret()}
DATA_ENCRYPTION_KEYS=k1:${randomBytes(32).toString("base64")}`);
