import Link from "next/link";
import Markdown, { type Components } from "react-markdown";
import { safeUrl } from "@/components/ui/markdown";

const parts: Components = {
  a({ href, children }) {
    if (!href) return <>{children}</>;
    if (href.startsWith("/") || href.startsWith("#")) return <Link href={href}>{children}</Link>;
    return <a href={href} target={href.startsWith("mailto:") ? undefined : "_blank"} rel="noopener noreferrer nofollow">{children}</a>;
  },
  h1: ({ children }) => <h2>{children}</h2>,
};

/** Longer text from a manifest, a built-in page or the admin. No raw HTML, no images, safe links only. */
export function Prose({ children, className = "" }: { children: string; className?: string }) {
  return (
    <div className={`prose ${className}`}>
      <Markdown skipHtml components={parts} urlTransform={safeUrl} disallowedElements={["img"]} unwrapDisallowed>{children}</Markdown>
    </div>
  );
}
