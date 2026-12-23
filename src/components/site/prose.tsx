import Markdown, { type Components } from "react-markdown";
import { safeUrl } from "@/components/ui/markdown";
import { SafeLink } from "@/components/ui/safe-link";

const parts: Components = {
  a({ href, children }) {
    return <SafeLink href={href} rel={["nofollow"]} policy={{ allowMailto: true }}>{children}</SafeLink>;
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
