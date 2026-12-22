import Link from "next/link";
import type { ReactNode } from "react";

export function PageHead({ title, intro, trail, children }: { title: string; intro?: ReactNode; trail?: { label: string; href: string }[]; children?: ReactNode }) {
  return (
    <header className="page-head">
      {trail?.length ? <nav aria-label="Breadcrumb"><ol className="trail">{trail.map((t) => <li key={t.href}><Link href={t.href}>{t.label}</Link></li>)}</ol></nav> : null}
      <div className="field-head"><h1>{title}</h1>{intro ? <p>{intro}</p> : null}</div>
      {children}
    </header>
  );
}
