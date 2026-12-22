import Link from "next/link";
import type { ReactNode } from "react";

/** An empty globe: used for missing pages and for pages that failed. */
export function Lost({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="wrap page lost">
      <span className="globe lost-globe" aria-hidden="true"><span className="globe-body"><span className="globe-world"><span className="globe-snow" /></span><span className="globe-shell" /><span className="globe-ring" /></span></span>
      <div><h1>{title}</h1><p>{text}</p><div className="ask-row">{children}<Link href="/games" className="btn snow">See all games</Link></div></div>
    </div>
  );
}
