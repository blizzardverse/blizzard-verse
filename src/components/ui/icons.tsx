/**
 * BlizzardVerse icon set: original 24px glyphs on a shared grid,
 * 1.75 stroke, round joins, slightly squared terminals. Decorative by
 * default (aria-hidden); pass `title` to expose a label.
 */
import type { SVGProps } from "react";

export type IconName =
  | "search" | "play" | "pause" | "fullscreen" | "exit-fullscreen" | "volume" | "mute" | "restart"
  | "heart" | "heart-filled" | "share" | "star" | "star-filled" | "flag" | "close" | "menu"
  | "chevron-left" | "chevron-right" | "chevron-down" | "chevron-up" | "arrow-right"
  | "desktop" | "mobile" | "tablet" | "trophy" | "check" | "shield-check" | "alert" | "info"
  | "clock" | "link" | "user" | "settings" | "history" | "sparkle" | "grid" | "rotate" | "external"
  | "cat-puzzle" | "cat-action" | "cat-racing" | "cat-strategy" | "cat-arcade" | "cat-casual" | "cat-default" | "calendar";

const paths: Record<IconName, React.ReactNode> = {
  search: (<><circle cx="10.5" cy="10.5" r="6.25" /><path d="M15.25 15.25 20 20" /></>),
  play: <path d="M7.5 5.2v13.6a.8.8 0 0 0 1.2.7l10.9-6.8a.8.8 0 0 0 0-1.4L8.7 4.5a.8.8 0 0 0-1.2.7Z" fill="currentColor" stroke="none" />,
  pause: (<><rect x="6.5" y="5" width="3.75" height="14" rx="1" /><rect x="13.75" y="5" width="3.75" height="14" rx="1" /></>),
  fullscreen: <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />,
  "exit-fullscreen": <path d="M9 4v4a1 1 0 0 1-1 1H4M20 9h-4a1 1 0 0 1-1-1V4M15 20v-4a1 1 0 0 1 1-1h4M4 15h4a1 1 0 0 1 1 1v4" />,
  volume: (<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></>),
  mute: (<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" /><path d="m16 9.5 5 5M21 9.5l-5 5" /></>),
  restart: (<><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" /><path d="M4.5 4.5v4.2h4.2" /></>),
  heart: <path d="M12 19.5s-7.5-4.4-7.5-10A4.25 4.25 0 0 1 12 6.8a4.25 4.25 0 0 1 7.5 2.7c0 5.6-7.5 10-7.5 10Z" />,
  "heart-filled": <path d="M12 19.5s-7.5-4.4-7.5-10A4.25 4.25 0 0 1 12 6.8a4.25 4.25 0 0 1 7.5 2.7c0 5.6-7.5 10-7.5 10Z" fill="currentColor" />,
  share: (<><path d="M12 3.75v11M8 7.5l4-3.75 4 3.75" /><path d="M8.5 10.5H6a1 1 0 0 0-1 1v7.75a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V11.5a1 1 0 0 0-1-1h-2.5" /></>),
  star: <path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8L12 3.8Z" />,
  "star-filled": <path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8L12 3.8Z" fill="currentColor" />,
  flag: (<><path d="M5.5 20.5V4" /><path d="M5.5 4.5h11.2l-2.2 4 2.2 4H5.5" /></>),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  menu: <path d="M4 7h16M4 12h16M4 17h10" />,
  "chevron-left": <path d="m14.5 6-6 6 6 6" />,
  "chevron-right": <path d="m9.5 6 6 6-6 6" />,
  "chevron-down": <path d="m6 9.5 6 6 6-6" />,
  "chevron-up": <path d="m6 14.5 6-6 6 6" />,
  "arrow-right": <path d="M4.5 12h15M14 6.5l5.5 5.5-5.5 5.5" />,
  desktop: (<><rect x="3" y="4.5" width="18" height="12" rx="1.5" /><path d="M9 20h6M12 16.5V20" /></>),
  mobile: (<><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M11 17.75h2" /></>),
  tablet: (<><rect x="4.5" y="3" width="15" height="18" rx="2" /><path d="M11 17.75h2" /></>),
  trophy: (<><path d="M7.5 4.5h9v5a4.5 4.5 0 0 1-9 0v-5Z" /><path d="M7.5 6.5H4.75v1.25A3 3 0 0 0 7.6 10.7M16.5 6.5h2.75v1.25a3 3 0 0 1-2.85 2.95M12 14v3.5M8.5 20h7M9.5 17.5h5" /></>),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  "shield-check": (<><path d="M12 3.5 5 6v5.5c0 4.2 3 7.6 7 9 4-1.4 7-4.8 7-9V6l-7-2.5Z" /><path d="m9 12 2.2 2.2L15.5 10" /></>),
  alert: (<><path d="M12 4 2.8 19.5h18.4L12 4Z" /><path d="M12 10v4.5M12 17.2v.1" /></>),
  info: (<><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.1" /></>),
  clock: (<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>),
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  user: (<><circle cx="12" cy="8.5" r="3.75" /><path d="M4.75 20a7.25 7.25 0 0 1 14.5 0" /></>),
  settings: (<><circle cx="12" cy="12" r="3" /><path d="M12 2.75v2.5M12 18.75v2.5M2.75 12h2.5M18.75 12h2.5M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8" /></>),
  history: (<><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9" /><path d="M4.5 4.5V9H9M12 8v4.25l2.75 1.75" /></>),
  sparkle: <path d="M12 3.5c.6 4.4 2.1 5.9 6.5 6.5-4.4.6-5.9 2.1-6.5 6.5-.6-4.4-2.1-5.9-6.5-6.5 4.4-.6 5.9-2.1 6.5-6.5ZM18.5 15.5c.25 1.8.9 2.45 2.5 2.75-1.6.3-2.25.95-2.5 2.75-.25-1.8-.9-2.45-2.5-2.75 1.6-.3 2.25-.95 2.5-2.75Z" />,
  grid: (<><rect x="4" y="4" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" /></>),
  rotate: (<><rect x="3.5" y="8" width="17" height="10" rx="2" /><path d="M8 4.5h5.5a4 4 0 0 1 4 4M15.5 6.5l2 2 2-2" /></>),
  external: <path d="M13.5 4.5H19.5v6M19.5 4.5l-8 8M10 6H6a1.5 1.5 0 0 0-1.5 1.5V18A1.5 1.5 0 0 0 6 19.5h10.5A1.5 1.5 0 0 0 18 18v-4" />,
  calendar: (<><rect x="4" y="5.5" width="16" height="14.5" rx="1.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>),
  "cat-puzzle": <path d="M5 9h3.25a1.75 1.75 0 1 1 3.5 0H15v3.25a1.75 1.75 0 1 1 0 3.5V19H5V9Z" />,
  "cat-action": <path d="M13.5 3.5 6 13h5l-1 7.5L18 11h-5l.5-7.5Z" />,
  "cat-racing": (<><path d="M5 20V4.5M5 5h13v8H5" /><path d="M9.3 5v8M13.7 5v8M5 9h13" /></>),
  "cat-strategy": (<><path d="M8 20h8M9 20l.75-6h4.5L15 20M8.5 14h7" /><path d="M10 14V9.5l-1.5-2 1.5-3.5h4l1.5 3.5-1.5 2V14" /></>),
  "cat-arcade": (<><rect x="3" y="8" width="18" height="10" rx="3" /><path d="M7.5 11v4M5.5 13h4M15.5 12.25v.1M17.75 14.25v.1" /></>),
  "cat-casual": (<><circle cx="12" cy="12" r="8.5" /><path d="M8.75 14.25a4 4 0 0 0 6.5 0M9.25 9.75v.1M14.75 9.75v.1" /></>),
  "cat-default": <path d="M12 3.5v17M4.6 7.75l14.8 8.5M4.6 16.25l14.8-8.5M12 3.5l-2 2M12 3.5l2 2M12 20.5l-2-2M12 20.5l2-2" />,
};

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
  title?: string;
}

export function Icon({ name, size = 20, title, ...rest }: IconProps) {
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
      {paths[name]}
    </svg>
  );
}

/** Map a category slug / icon key to a category glyph. */
export function categoryIcon(key: string | null | undefined): IconName {
  const k = (key ?? "").toLowerCase();
  const known = ["puzzle", "action", "racing", "strategy", "arcade", "casual"] as const;
  for (const name of known) if (k.includes(name)) return `cat-${name}`;
  return "cat-default";
}
