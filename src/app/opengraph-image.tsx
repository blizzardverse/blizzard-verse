import { ImageResponse } from "next/og";

export const alt = "BlizzardVerse: free browser games";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Static default social card (pages with artwork override it). Colors mirror globals.css tokens.
const INK = "#0b0d10";
const FG = "#eef1f5";
const MUTED = "#9aa3ae";
const FROST = "#7fe3f0";
const LINE = "#232830";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: INK, padding: 80, borderBottom: `12px solid ${FROST}` }}>
        <svg width="120" height="120" viewBox="0 0 32 32" fill="none">
          <g stroke={FG} strokeWidth="2.25" strokeLinecap="round">
            <path d="M16 2.5v6M16 23.5v6" />
            <path d="M4.3 9.25l5.2 3M22.5 19.75l5.2 3" />
            <path d="M4.3 22.75l5.2-3M22.5 12.25l5.2-3" />
            <path d="M16 2.5l-2.4 2.4M16 2.5l2.4 2.4M16 29.5l-2.4-2.4M16 29.5l2.4-2.4" />
          </g>
          <path d="M14 10.75h4v3.25h3.25v4H18v3.25h-4V18h-3.25v-4H14v-3.25Z" fill={FROST} />
        </svg>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: 104, fontWeight: 700, color: FG, letterSpacing: "-0.04em", lineHeight: 1 }}>BlizzardVerse</div>
          <div style={{ fontSize: 40, color: MUTED, borderTop: `2px solid ${LINE}`, paddingTop: 24 }}>Free browser games. Press play, no downloads.</div>
        </div>
      </div>
    ),
    size,
  );
}
