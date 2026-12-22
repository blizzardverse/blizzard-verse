/** Security center DTOs (shared by API routes, server pages and client components). */
import type { SecuritySeverity } from "@/server/models/types";

export type AlertStatus = "open" | "acknowledged" | "resolved";

export interface AdminRefDTO {
  id: string;
  name: string | null;
  email: string | null;
}

export interface SecurityAlertDTO {
  id: string;
  rule: string;
  ruleTitle: string;
  severity: SecuritySeverity;
  summary: string;
  status: AlertStatus;
  count: number;
  ipHash: string | null;
  actor: AdminRefDTO | null;
  firstSeenAt: string;
  lastSeenAt: string;
  actionsTaken: string[];
  notified: { webhook: boolean; email: boolean };
  acknowledgedBy: AdminRefDTO | null;
  acknowledgedAt: string | null;
  resolvedBy: AdminRefDTO | null;
  resolvedAt: string | null;
  note: string | null;
}

export interface SecurityEventDTO {
  id: string;
  type: string;
  severity: SecuritySeverity;
  ipHash: string | null;
  actor: AdminRefDTO | null;
  meta: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface IpBlockDTO {
  id: string;
  ipHash: string;
  reason: string;
  source: "auto" | "manual";
  createdBy: AdminRefDTO | null;
  createdAt: string;
  expiresAt: string;
}

export interface LockdownDTO {
  enabled: boolean;
  reason: string | null;
  since: string | null;
  by: AdminRefDTO | null;
}

export interface SecurityCountersDTO {
  windowHours: number;
  total: number;
  bySeverity: Record<SecuritySeverity, number>;
  topTypes: { type: string; count: number }[];
  openAlerts: number;
  activeBlocks: number;
}

export interface SecurityRuleDTO {
  id: string;
  title: string;
  condition: string;
  events: string[];
  windowSec: number;
  threshold: number;
  distinctMin: number | null;
  severity: SecuritySeverity;
  responses: string[];
}

export interface SecurityOverviewDTO {
  counters: SecurityCountersDTO;
  lockdown: LockdownDTO;
  autoResponse: { blockIps: boolean; revokeSessionsOnHijack: boolean; lockdownOnCritical: boolean };
  notifications: { webhookConfigured: boolean; emailConfigured: boolean; misconfigured: string[] };
  rules: SecurityRuleDTO[];
  retentionDays: number;
}

export interface PagedDTO<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AlertDetailDTO {
  alert: SecurityAlertDTO;
  related: SecurityEventDTO[];
}

export interface EventFilterDTO {
  type: string | null;
  severity: SecuritySeverity | null;
  window: "1h" | "24h" | "7d" | "30d";
  ipHash: string | null;
}
