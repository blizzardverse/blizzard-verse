/**
 * Admin-only glyphs on the same 24px / 1.75-stroke grid as the public icon
 * set (src/components/ui/icons.tsx). Decorative unless `title` is passed.
 */
import type { SVGProps } from "react";

export type AdminIconName =
  | "dashboard" | "gamepad" | "folder" | "tag" | "stack" | "home" | "megaphone" | "star" | "flag" | "chart"
  | "ad" | "file" | "menu" | "globe" | "image" | "users" | "key" | "log" | "settings" | "upload" | "trash"
  | "edit" | "copy" | "eye" | "eye-off" | "plus" | "logout" | "arrow-up" | "arrow-down" | "check" | "x"
  | "alert" | "info" | "search" | "lock" | "external" | "clock" | "refresh" | "chevron-down" | "chevron-right"
  | "panel" | "close" | "shield" | "download" | "link";

const P: Record<AdminIconName, React.ReactNode> = {
  dashboard: (<><rect x="4" y="4" width="7" height="9" rx="1.2" /><rect x="13" y="4" width="7" height="5" rx="1.2" /><rect x="13" y="11" width="7" height="9" rx="1.2" /><rect x="4" y="15" width="7" height="5" rx="1.2" /></>),
  gamepad: (<><path d="M7 8h10a4 4 0 0 1 4 4.2l-.3 3.3a2.6 2.6 0 0 1-4.6 1.4L14.6 15H9.4l-1.5 1.9a2.6 2.6 0 0 1-4.6-1.4L3 12.2A4 4 0 0 1 7 8Z" /><path d="M8 10.5v3M6.5 12h3M15.5 11.5h.01M17.5 13h.01" /></>),
  folder: <path d="M3.75 7.5V18a1.5 1.5 0 0 0 1.5 1.5h13.5a1.5 1.5 0 0 0 1.5-1.5V9.75a1.5 1.5 0 0 0-1.5-1.5h-7L9.5 6H5.25a1.5 1.5 0 0 0-1.5 1.5Z" />,
  tag: (<><path d="M4 12.6V5a1 1 0 0 1 1-1h7.6a1 1 0 0 1 .7.3l6.4 6.4a1 1 0 0 1 0 1.4l-7.6 7.6a1 1 0 0 1-1.4 0l-6.4-6.4a1 1 0 0 1-.3-.7Z" /><circle cx="8.5" cy="8.5" r="1.25" /></>),
  stack: (<><path d="m12 4 8.5 4.5L12 13 3.5 8.5 12 4Z" /><path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.25 12 20.75l8.5-4.5" /></>),
  home: (<><path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5Z" /></>),
  megaphone: (<><path d="M4 10v4a1 1 0 0 0 1 1h2l8 4.5V4.5L7 9H5a1 1 0 0 0-1 1Z" /><path d="M8 15.2 9 20h2.5l-.9-4M18.5 9.5a3.5 3.5 0 0 1 0 5" /></>),
  star: <path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8L12 3.8Z" />,
  flag: (<><path d="M5.5 20.5V4" /><path d="M5.5 4.5h11.2l-2.2 4 2.2 4H5.5" /></>),
  chart: (<><path d="M4 20h16" /><rect x="5.5" y="11" width="3" height="6.5" rx=".6" /><rect x="10.5" y="6.5" width="3" height="11" rx=".6" /><rect x="15.5" y="13.5" width="3" height="4" rx=".6" /></>),
  ad: (<><rect x="3.5" y="5.5" width="17" height="13" rx="1.5" /><path d="m7.5 15 2-6 2 6M8.1 13.25h2.8M14 9v6h1.25a2.5 2.5 0 0 0 2.5-2.5V11.5A2.5 2.5 0 0 0 15.25 9H14Z" /></>),
  file: (<><path d="M6 3.75h8l4.25 4.25V19.5a.75.75 0 0 1-.75.75H6a.75.75 0 0 1-.75-.75V4.5A.75.75 0 0 1 6 3.75Z" /><path d="M13.75 3.75V8.25h4.5M8.5 12.5h7M8.5 16h5" /></>),
  menu: <path d="M4 7h16M4 12h16M4 17h10" />,
  globe: (<><circle cx="12" cy="12" r="8.25" /><path d="M3.75 12h16.5M12 3.75c2.2 2.3 3.3 5 3.3 8.25s-1.1 5.95-3.3 8.25c-2.2-2.3-3.3-5-3.3-8.25S9.8 6.05 12 3.75Z" /></>),
  image: (<><rect x="3.75" y="4.75" width="16.5" height="14.5" rx="1.5" /><circle cx="9" cy="10" r="1.6" /><path d="m4.5 17.5 4.75-4.25 3.5 3 3-2.5 4 3.5" /></>),
  users: (<><circle cx="9" cy="8.5" r="3.25" /><path d="M3.5 19.25a5.5 5.5 0 0 1 11 0" /><path d="M15.5 5.6a3.25 3.25 0 0 1 0 5.8M17.5 14.3a5.5 5.5 0 0 1 3 4.95" /></>),
  key: (<><circle cx="8" cy="15" r="3.75" /><path d="m10.75 12.25 8.5-8.5M16.5 6.5l2.25 2.25M14.25 8.75l2 2" /></>),
  log: (<><path d="M8 6h11M8 12h11M8 18h11" /><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></>),
  settings: (<><circle cx="12" cy="12" r="2.75" /><path d="M12 3.75v2M12 18.25v2M3.75 12h2M18.25 12h2M6.2 6.2l1.4 1.4M16.4 16.4l1.4 1.4M6.2 17.8l1.4-1.4M16.4 7.6l1.4-1.4" /></>),
  upload: (<><path d="M12 15.5V4.5M7.75 8.75 12 4.5l4.25 4.25" /><path d="M4.5 14.5v4a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-4" /></>),
  download: (<><path d="M12 4.5v11M7.75 11.25 12 15.5l4.25-4.25" /><path d="M4.5 14.5v4a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-4" /></>),
  trash: (<><path d="M4.5 6.75h15M9.5 6.5V4.75a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V6.5" /><path d="M6.5 6.75 7.3 19.3a1 1 0 0 0 1 .95h7.4a1 1 0 0 0 1-.95l.8-12.55M10 10.5v6M14 10.5v6" /></>),
  edit: (<><path d="M4.5 19.5h4l10.3-10.3a1.8 1.8 0 0 0 0-2.5l-1.5-1.5a1.8 1.8 0 0 0-2.5 0L4.5 15.5v4Z" /><path d="m13.5 6.5 4 4" /></>),
  copy: (<><rect x="8.5" y="8.5" width="11" height="11" rx="1.5" /><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" /></>),
  eye: (<><path d="M2.75 12S6 5.75 12 5.75 21.25 12 21.25 12 18 18.25 12 18.25 2.75 12 2.75 12Z" /><circle cx="12" cy="12" r="2.75" /></>),
  "eye-off": (<><path d="M4 4l16 16M9.9 6.05A9.6 9.6 0 0 1 12 5.75C18 5.75 21.25 12 21.25 12a16 16 0 0 1-2.6 3.4M6.3 7.6A15.6 15.6 0 0 0 2.75 12S6 18.25 12 18.25a9 9 0 0 0 4.1-.95" /><path d="M10 10.1a2.75 2.75 0 0 0 3.9 3.9" /></>),
  plus: <path d="M12 5v14M5 12h14" />,
  logout: (<><path d="M14 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h8" /><path d="M10.5 12h10M16.75 8.25 20.5 12l-3.75 3.75" /></>),
  "arrow-up": <path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" />,
  "arrow-down": <path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" />,
  check: <path d="m5 12.5 4.25 4.25L19 7" />,
  x: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  close: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  alert: (<><path d="M10.6 4.4 3.3 17.2a1.6 1.6 0 0 0 1.4 2.4h14.6a1.6 1.6 0 0 0 1.4-2.4L13.4 4.4a1.6 1.6 0 0 0-2.8 0Z" /><path d="M12 9.5v4M12 16.75h.01" /></>),
  info: (<><circle cx="12" cy="12" r="8.25" /><path d="M12 11v5.25M12 7.75h.01" /></>),
  search: (<><circle cx="10.5" cy="10.5" r="6.25" /><path d="M15.25 15.25 20 20" /></>),
  lock: (<><rect x="5" y="10.5" width="14" height="9.5" rx="1.5" /><path d="M8.25 10.5V7.75a3.75 3.75 0 0 1 7.5 0v2.75" /></>),
  external: (<><path d="M13.5 4.5h6v6M19.5 4.5l-8.25 8.25" /><path d="M17.5 14v4.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1H10" /></>),
  clock: (<><circle cx="12" cy="12" r="8.25" /><path d="M12 7.5V12l3 2" /></>),
  refresh: (<><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 4.5v4.2h-4.2" /></>),
  "chevron-down": <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />,
  "chevron-right": <path d="m9.5 6.5 5.5 5.5-5.5 5.5" />,
  panel: (<><rect x="3.75" y="4.75" width="16.5" height="14.5" rx="1.5" /><path d="M9.25 4.75v14.5" /></>),
  shield: (<><path d="M12 3.75 5 6.5v5.25c0 4.25 3 7.25 7 8.5 4-1.25 7-4.25 7-8.5V6.5l-7-2.75Z" /><path d="m9 12 2.25 2.25L15.5 10" /></>),
  link: (<><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" /><path d="M14 10a4 4 0 0 0-5.66 0l-3 3A4 4 0 0 0 11 18.66l1-1" /></>),
};

export function AdminIcon({ name, size = 18, title, ...rest }: { name: AdminIconName; size?: number; title?: string } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      focusable="false"
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {P[name]}
    </svg>
  );
}
