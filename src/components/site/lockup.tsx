import type { CSSProperties } from "react";
import type { Lockup as Data } from "@/content/types";

/** A game title set as one block: each line is stretched to the same length with the font's width axis. */
export function Lockup({ data, as: Tag = "h2", className = "", id }: { data: Data; as?: "h1" | "h2" | "h3" | "span"; className?: string; id?: string }) {
  return (
    <Tag id={id} className={`lock ${className}`} style={{ "--em": data.em } as CSSProperties}>
      {data.lines.map((l, i) => (
        <span key={i} data-gap={l.gap} style={{ "--w": `${l.w}%`, "--n": i } as CSSProperties}>
          <b>{l.t}</b>{" "}
        </span>
      ))}
    </Tag>
  );
}
