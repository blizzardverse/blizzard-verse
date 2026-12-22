/**
 * One-time creation of the first OWNER account.
 *
 *   pnpm admin:bootstrap [email] [--name "Full Name"] [--generate]
 *
 * - Refuses to run if any owner already exists.
 * - Email from the argument or BOOTSTRAP_ADMIN_EMAIL.
 * - Password is typed interactively (no echo, entered twice). With --generate,
 *   or when stdin is not a terminal, a strong random password is generated and
 *   printed ONCE. There is never a default password.
 */
import "./lib/admin-env";
import { randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { cols } from "../src/server/db/collections";
import { ensureIndexes } from "../src/server/db/indexes";
import { audit } from "../src/server/security/audit";
import { hashPassword, passwordSchema } from "../src/server/security/password";
import { ensureDefaults } from "../src/server/services/setup/defaults";
import { runMain } from "./lib/shutdown";

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          reject(new Error("Aborted."));
          return;
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

/** 24 chars from a 56-symbol alphabet (~139 bits), guaranteed upper/lower/digit. */
function generatePassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  for (;;) {
    const bytes = randomBytes(48);
    let out = "";
    for (const b of bytes) {
      if (b >= 224) continue; // 224 = 4 * 56, avoids modulo bias
      out += alphabet[b % 56];
      if (out.length === 24) break;
    }
    if (out.length === 24 && passwordSchema.safeParse(out).success) return out;
  }
}

runMain(async () => {
  const positional = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--name");
  const email = z.email().parse((positional[0] ?? process.env.BOOTSTRAP_ADMIN_EMAIL ?? "").trim().toLowerCase());
  const name = (arg("--name") ?? process.env.BOOTSTRAP_ADMIN_NAME ?? "Owner").trim().slice(0, 80) || "Owner";

  await ensureIndexes();
  await ensureDefaults();
  const users = await cols.adminUsers();
  if (await users.findOne({ isOwner: true })) {
    console.error("An owner account already exists. Refusing to create another; manage users in Admin → Users.");
    process.exitCode = 1;
    return;
  }
  if (await users.findOne({ email })) {
    console.error("An admin user with that email already exists.");
    process.exitCode = 1;
    return;
  }

  let password: string;
  let generated = false;
  if (process.argv.includes("--generate") || !process.stdin.isTTY) {
    password = generatePassword();
    generated = true;
  } else {
    password = await readHidden("Password (min 12 chars, upper+lower+digit): ");
    const check = passwordSchema.safeParse(password);
    if (!check.success) throw new Error(`Weak password: ${check.error.issues.map((i) => i.message).join("; ")}`);
    if ((await readHidden("Repeat password: ")) !== password) throw new Error("Passwords do not match.");
  }

  const role = await (await cols.adminRoles()).findOne({ key: "owner" });
  if (!role) throw new Error("Owner role missing (db-init failed?).");
  const now = new Date();
  const id = new ObjectId();
  await users.insertOne({
    _id: id,
    email,
    name,
    passwordHash: await hashPassword(password),
    roleId: role._id,
    isOwner: true,
    status: "active",
    mfa: null,
    passwordChangedAt: now,
    lastLoginAt: null,
    failedLogins: 0,
    lockedUntil: null,
    createdAt: now,
    updatedAt: now,
  });
  await audit({ actorId: id, actorEmail: email, action: "admin.bootstrap_owner", targetType: "admin_user", targetId: id });
  console.log(`Owner account created for ${email}.`);
  if (generated) {
    console.log(`\nGenerated password (shown once, store it in a password manager now):\n\n  ${password}\n`);
  }
  console.log("Sign in at /admin/login and enable two-factor authentication. Remove BOOTSTRAP_ADMIN_* from your environment.");
});
