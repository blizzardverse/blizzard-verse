import type { Permission } from "@/server/models/types";
import type { AdminIconName } from "./admin-icons";

export interface AdminNavItem {
  href: string;
  label: string;
  icon: AdminIconName;
  /** null = every signed-in admin. */
  perm: Permission | null;
}

export interface AdminNavGroup {
  label: string;
  items: AdminNavItem[];
}

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    label: "Overview",
    items: [
      { href: "/admin/dashboard", label: "Dashboard", icon: "dashboard", perm: null },
      { href: "/admin/analytics", label: "Analytics", icon: "chart", perm: "analytics.read" },
    ],
  },
  {
    label: "Catalog",
    items: [
      { href: "/admin/games", label: "Games", icon: "gamepad", perm: "games.read" },
      { href: "/admin/categories", label: "Categories", icon: "folder", perm: "taxonomy.write" },
      { href: "/admin/tags", label: "Tags", icon: "tag", perm: "taxonomy.write" },
      { href: "/admin/collections", label: "Collections", icon: "stack", perm: "taxonomy.write" },
    ],
  },
  {
    label: "Content",
    items: [
      { href: "/admin/homepage", label: "Homepage", icon: "home", perm: "content.write" },
      { href: "/admin/banners", label: "Banners", icon: "megaphone", perm: "content.write" },
      { href: "/admin/pages", label: "Pages", icon: "file", perm: "content.write" },
      { href: "/admin/menus", label: "Menus", icon: "menu", perm: "content.write" },
      { href: "/admin/seo", label: "SEO", icon: "globe", perm: "content.write" },
      { href: "/admin/media", label: "Media", icon: "image", perm: "content.write" },
      { href: "/admin/advertisements", label: "Advertisements", icon: "ad", perm: "ads.write" },
    ],
  },
  {
    label: "Community",
    items: [
      { href: "/admin/reviews", label: "Reviews", icon: "star", perm: "moderation.manage" },
      { href: "/admin/reports", label: "Reports & scores", icon: "flag", perm: "moderation.manage" },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/admin/admin-users", label: "Admin users", icon: "users", perm: "users.manage" },
      { href: "/admin/roles", label: "Roles", icon: "key", perm: "users.manage" },
      { href: "/admin/audit-logs", label: "Audit log", icon: "log", perm: "audit.read" },
      { href: "/admin/security", label: "Security", icon: "shield", perm: "security.manage" },
      { href: "/admin/security", label: "Security", icon: "shield", perm: "security.manage" },
      { href: "/admin/settings", label: "Settings", icon: "settings", perm: null },
    ],
  },
];

/** Pass the role GRANTS (privileged included): privileged sections open the elevation flow when not elevated. */
export function visibleNav(permissions: ReadonlySet<Permission> | readonly Permission[]): AdminNavGroup[] {
  const has = (p: Permission) => (Array.isArray(permissions) ? permissions.includes(p) : (permissions as ReadonlySet<Permission>).has(p));
  return ADMIN_NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.perm === null || has(i.perm)) })).filter((g) => g.items.length > 0);
}
