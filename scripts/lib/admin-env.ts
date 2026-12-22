/**
 * Privileged script environment (db:init, admin:bootstrap, seed, migrations).
 * Loads .env.local like ./env, then, when MONGODB_ADMIN_URI is set, makes it the
 * connection for this process so every `db()`/`cols.*` call (indexes, defaults,
 * bootstrap) runs as the migration user instead of the least-privilege runtime user.
 * Equivalent to `adminDb()` for code paths that do not take a Db parameter.
 * Import this INSTEAD of ./env, before anything that reads env().
 *
 * With X.509, put the migration user's certificate in MONGODB_ADMIN_TLS_CERT_KEY_PEM;
 * it replaces MONGODB_TLS_CERT_KEY_PEM for this process only.
 */
import "./env";

if (process.env.MONGODB_ADMIN_URI) {
  process.env.MONGODB_URI = process.env.MONGODB_ADMIN_URI;
  if (process.env.MONGODB_ADMIN_TLS_CERT_KEY_PEM) process.env.MONGODB_TLS_CERT_KEY_PEM = process.env.MONGODB_ADMIN_TLS_CERT_KEY_PEM;
  console.error("[scripts] using MONGODB_ADMIN_URI (migration identity)");
}
