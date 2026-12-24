import Link from "next/link";
import { SafeLink } from "@/components/ui/safe-link";
import { Mark } from "./icons";
import { Cap, Drift } from "./drift";
import { Snowfall } from "./snowfall";
import { Shake } from "./header";

export interface FooterProps {
  brand: string;
  games: { slug: string; title: string }[];
  categories: { slug: string; name: string }[];
  collections: { slug: string; name: string }[];
  social: { label: string; href: string }[];
}

export function Footer({ brand, games, categories, collections, social }: FooterProps) {
  return (
    <footer className="foot on-dark band">
      <Snowfall />
      <Cap shape={0} />
      <div className="foot-pip" aria-hidden="true"><span /></div>
      <div className="wrap foot-in">
        <div className="foot-top">
          <p className="foot-say">Can’t decide? <br />Give it a shake.</p>
          <Shake games={games} className="btn big" label="Shake for a game" />
        </div>
        <nav className="foot-nav" aria-label="Footer">
          <div><h2>Play</h2><ul><li><Link href="/games">All games</Link></li>{categories.map((c) => <li key={c.slug}><Link href={`/categories/${c.slug}`}>{c.name}</Link></li>)}</ul></div>
          <div><h2>Shelves</h2><ul>{collections.map((c) => <li key={c.slug}><Link href={`/collections/${c.slug}`}>{c.name}</Link></li>)}<li><Link href="/my">My shelf</Link></li></ul></div>
          <div><h2>{brand}</h2><ul><li><Link href="/about">About</Link></li><li><Link href="/contact">Contact</Link></li><li><Link href="/privacy-policy">Privacy policy</Link></li><li><Link href="/terms">Terms of use</Link></li><li><Link href="/dmca">Copyright</Link></li>{social.map((s) => <li key={s.href}><SafeLink href={s.href}>{s.label}</SafeLink></li>)}</ul></div>
        </nav>
        <p className="foot-end"><Mark width={26} height={29} /> {brand}. Free games in your browser. No download, no account needed.</p>
      </div>
      <div className="foot-ground" aria-hidden="true"><Drift shape={1} color="#dfe8ff" crest="#ffffff" /></div>
    </footer>
  );
}
