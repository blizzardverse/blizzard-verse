import type { SVGProps } from "react";

const PATHS = {
  play: <path d="M8 5.2v13.6c0 .9 1 1.4 1.7.9l10-6.800c.7-.4.7-1.400 0-1.800l-10-6.800C9 3.800 8 4.300 8 5.200z" fill="currentColor" stroke="none" />,
  search: <><circle cx="10.800" cy="10.800" r="6.300" /><path d="M15.600 15.600L20.500 20.500" /></>,
  heart: <path d="M12 20s-7.500-4.600-9-9.300C2 7 4.300 4.500 7 4.500c2 0 3.600 1.100 5 3 1.400-1.900 3-3 5-3 2.700 0 5 2.500 4 6.200-1.500 4.700-9 9.300-9 9.300z" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  full: <path d="M4 9.500V6a2 2 0 0 1 2-2h3.500M14.500 4H18a2 2 0 0 1 2 2v3.500M20 14.500V18a2 2 0 0 1-2 2h-3.500M9.500 20H6a2 2 0 0 1-2-2v-3.500" />,
  shrink: <path d="M9.500 4v3.500a2 2 0 0 1-2 2H4M20 9.500h-3.500a2 2 0 0 1-2-2V4M14.500 20v-3.500a2 2 0 0 1 2-2H20M4 14.500h3.500a2 2 0 0 1 2 2V20" />,
  sound: <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.700 7.700 0 0 1 0 11" />,
  mute: <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5" />,
  again: <path d="M20 12a8 8 0 1 1-2.500-5.800M20 4v5h-5" />,
  share: <><path d="M12 14.500V4M8 7.500L12 3.500l4 4" /><path d="M6.500 11.500H6a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4.500a2 2 0 0 0-2-2h-.500" /></>,
  flag: <path d="M6 21V4h11l-2.500 4L17 12H6" />,
  pause: <><rect x="6" y="5" width="4.200" height="14" rx="1.400" fill="currentColor" stroke="none" /><rect x="13.800" y="5" width="4.200" height="14" rx="1.400" fill="currentColor" stroke="none" /></>,
  shelf: <><path d="M3 19.500h18" /><circle cx="8" cy="12.500" r="4" /><circle cx="17" cy="13.500" r="3" /><path d="M5.500 19.500l.7-2.300h3.600l.7 2.300M15 19.500l.5-2h3l.500 2" /></>,
  globe: <><circle cx="12" cy="10" r="7" /><path d="M7 20.500l1.200-4h7.600l1.200 4z" /></>,
  shake: <><circle cx="12" cy="10" r="5.200" /><path d="M8.300 18.500l1-3.300h5.400l1 3.300zM3.800 6.200a8.500 8.500 0 0 0 0 7.600M20.200 6.200a8.500 8.500 0 0 1 0 7.600" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  check: <path d="M5 12.500l4.500 4.500L19 7.500" />,
  cup: <path d="M7 3.500h10v5a5 5 0 0 1-10 0zM7 5H4c0 3.500 1.500 5 4 5.500M17 5h3c0 3.500-1.500 5-4 5.500M12 13.500V17M8.500 20.500h7" />,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2.500" fill="currentColor" stroke="none" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  trash: <path d="M5 7h14M10 7V4.500h4V7M7 7l.800 11.500a1.500 1.500 0 0 0 1.500 1.500h5.400a1.500 1.500 0 0 0 1.500-1.500L17 7" />,
  star: <path d="M12 2.800l2.800 5.900 6.400.800-4.700 4.500 1.200 6.400L12 17.300l-5.700 3.100 1.200-6.400L2.800 9.500l6.400-.800z" fill="currentColor" stroke="none" />,
  person: <><circle cx="12" cy="8.200" r="4.200" /><path d="M4.500 20.500c.600-4 3.500-6.300 7.500-6.300s6.900 2.300 7.500 6.300" /></>,
  gear: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.300" /><circle cx="9" cy="17" r="2.300" /></>,
} as const;

export type SiteIconName = keyof typeof PATHS;

export function Ico({ name, filled, ...p }: { name: SiteIconName; filled?: boolean } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.300" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
      {PATHS[name]}
    </svg>
  );
}

/** The mark: a snow globe with a peak and one falling flake. */
export function Mark(p: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 68 76" width="34" height="38" aria-hidden="true" {...p}>
      <circle cx="34" cy="31" r="30" fill="#2f63ea" />
      <path d="M5.600 40.500C12 33 17 25 23 17.500c1.600-2 4.600-2 6.200 0l7.300 9.600 3.300-3.600c1.700-1.900 4.700-1.700 6.200.300l16.400 17.300A30 30 0 0 1 5.600 40.500z" fill="#fff" />
      <path d="M4.400 36.500C15 31 25 39.500 36 38c10.500-1.500 16.500-6 27.700-3.800A30 30 0 0 1 4.400 36.500z" fill="#d6e4ff" />
      <circle cx="47" cy="13.500" r="2.900" fill="#fff" /><circle cx="13.500" cy="22.500" r="2" fill="#fff" /><circle cx="55" cy="24.500" r="1.800" fill="#fff" />
      <path d="M14.500 13.500a27 27 0 0 1 11-7.600" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="3.600" strokeLinecap="round" />
      <path d="M15.500 57.500h37l5 13.200c.900 2.500-.900 5-3.500 5H14c-2.600 0-4.400-2.500-3.500-5z" fill="#ffc531" />
      <path d="M12.800 65h42.400l1.900 5H10.900z" fill="#ff4d5e" />
    </svg>
  );
}
