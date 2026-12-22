/**
 * Creates the e2e admin accounts with the project's own code paths
 * (collections, ensureDefaults, argon2id hashPassword). Run by global setup:
 *
 *   tsx --conditions=react-server tests/e2e/support/create-admins.ts
 *
 * Reads a JSON array of accounts from E2E_ADMIN_ACCOUNTS (passwords never go
 * on the command line). Refuses to run unless MONGODB_DB is the e2e database.
 */
import { ObjectId } from "mongodb";
import { cols } from "../../../src/server/db/collections";
import { ensureIndexes } from "../../../src/server/db/indexes";
import type { Permission } from "../../../src/server/models/types";
import { hashPassword, passwordSchema } from "../../../src/server/security/password";
import { ensureDefaults } from "../../../src/server/services/setup/defaults";
import { runMain } from "../../../scripts/lib/shutdown";

interface Account {
  key: string;
  email: string;
  name: string;
  password: string;
  owner: boolean;
}

/** Editor without games.publish (and without users/settings/audit). */
const LIMITED_ROLE = {
  key: "e2e-editor-no-publish",
  name: "E2E editor (no publish)",
  permissions: ["games.read", "games.write", "uploads.write", "taxonomy.write", "content.write"] satisfies Permission[],
};

function parseAccounts(raw: string | undefined): Account[] {
  const data: unknown = JSON.parse(raw ?? "[]");
  if (!Array.isArray(data)) throw new Error("E2E_ADMIN_ACCOUNTS must be a JSON array");
  return data.map((a: unknown) => {
    if (typeof a !== "object" || a === null) throw new Error("bad account");
    const r = a as Record<string, unknown>;
    if (typeof r.key !== "string" || typeof r.email !== "string" || typeof r.name !== "string" || typeof r.password !== "string" || typeof r.owner !== "boolean") {
      throw new Error("bad account shape");
    }
    return { key: r.key, email: r.email.toLowerCase(), name: r.name, password: r.password, owner: r.owner };
  });
}

runMain(async () => {
  const expected = process.env.E2E_MONGODB_DB || "blizzardverse_e2e";
  if (process.env.MONGODB_DB !== expected) throw new Error(`Refusing to create e2e admins in "${process.env.MONGODB_DB}" (expected "${expected}").`);
  const accounts = parseAccounts(process.env.E2E_ADMIN_ACCOUNTS);

  await ensureIndexes();
  await ensureDefaults();
  const roles = await cols.adminRoles();
  const now = new Date();
  await roles.updateOne(
    { key: LIMITED_ROLE.key },
    {
      $set: { name: LIMITED_ROLE.name, permissions: LIMITED_ROLE.permissions, updatedAt: now },
      $setOnInsert: { _id: new ObjectId(), key: LIMITED_ROLE.key, description: "Created by e2e global setup", system: false, createdAt: now },
    },
    { upsert: true },
  );
  const ownerRole = await roles.findOne({ key: "owner" });
  const limitedRole = await roles.findOne({ key: LIMITED_ROLE.key });
  if (!ownerRole || !limitedRole) throw new Error("roles missing after ensureDefaults()");

  const users = await cols.adminUsers();
  for (const a of accounts) {
    const check = passwordSchema.safeParse(a.password);
    if (!check.success) throw new Error(`weak generated password for ${a.key}`);
    const passwordHash = await hashPassword(a.password);
    await users.updateOne(
      { email: a.email },
      {
        $set: {
          name: a.name,
          passwordHash,
          roleId: a.owner ? ownerRole._id : limitedRole._id,
          isOwner: a.owner,
          status: "active",
          mfa: null,
          passwordChangedAt: new Date(Date.now() - 60_000),
          failedLogins: 0,
          lockedUntil: null,
          updatedAt: now,
        },
        $setOnInsert: { _id: new ObjectId(), email: a.email, lastLoginAt: null, createdAt: now },
      },
      { upsert: true },
    );
    console.log(`e2e admin ready: ${a.key} <${a.email}>${a.owner ? " (owner)" : ` (${LIMITED_ROLE.key})`}`);
  }
});
