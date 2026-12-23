import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { devices } from "@playwright/test";
import { AUTH_DIR, CREDS_FILE } from "./env";

export interface Account {
  email: string;
  password: string;
  name: string;
}

export interface Creds {
  owner: Account;
  /** Limited role without games.publish. */
  editor: Account;
  /** For wrong passwords, so real sessions are never affected. Each test has its own: a wrong password makes the next try on that account wait. */
  probes: Account[];
  /** Sign in for the first time in journey 7 (one for each attempt). */
  newcomers: Account[];
  db: string;
}

/** Admin sessions are bound to the browser they were opened in, so every admin client uses this one. */
export const ADMIN_UA = devices["Desktop Chrome"].userAgent;

export type Role = "owner" | "editor";

export function readCreds(): Creds {
  if (!existsSync(CREDS_FILE)) throw new Error("tests/e2e/.auth/creds.json is missing: global setup did not run (see tests/e2e/README.md).");
  return JSON.parse(readFileSync(CREDS_FILE, "utf8")) as Creds;
}

/** Playwright storage state (session cookie) written by auth.setup.ts. */
export function storageStatePath(role: Role): string {
  return path.join(AUTH_DIR, `${role}.json`);
}
