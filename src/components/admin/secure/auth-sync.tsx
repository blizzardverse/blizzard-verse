"use client";
import { useEffect } from "react";
import { installAdminAuthSync } from "@/lib/security/logout";

/**
 * Mount once in the admin panel layout (owner: stream A). Other tabs that log
 * out broadcast on BroadcastChannel("bv-auth"); this tab then wipes in-memory
 * credentials and admin caches and goes to /admin/login. Pages restored from
 * the back/forward cache are reloaded so the server re-checks the session.
 */
export function AdminAuthSync() {
  useEffect(() => installAdminAuthSync(), []);
  return null;
}
