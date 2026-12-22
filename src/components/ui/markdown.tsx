import Markdown, { type Components } from "react-markdown";
import { SafeLink } from "./safe-link";
import { cx } from "./cx";
import { safeHref } from "@/lib/security/safe-navigation";

/**
 * Safe markdown renderer shared by public pages and the admin preview.
 * - No raw HTML (no rehype-raw; `skipHtml` drops HTML nodes entirely).
 * - Links restricted to https, mailto and site-relative URLs; external
 *   links open in a new tab with noopener/noreferrer/nofollow/ugc.
 * - Images are not rendered (media goes through the managed library).
 */
export function safeUrl(url: string): string {
  // Shared URL policy (src/lib/security/safe-navigation.ts): internal paths, #fragments,
  // https: and mailto: only. Plain http:, javascript:, data:, vbscript:, protocol-relative
  // and backslash tricks are dropped (the link renders as text).
  return safeHref(url, { allowMailto: true, allowFragment: true, externalHosts: "any" }) ?? "";
}

const components: Components = {
  a({ href, children }) {
    return (
      <SafeLink href={href} rel={["nofollow", "ugc"]} policy={{ allowMailto: true }} className="text-frost underline decoration-frost/40 underline-offset-4 hover:decoration-frost">
        {children}
      </SafeLink>
    );
  },
  h1: ({ children }) => <h2 className="mt-10 text-2xl font-semibold tracking-tight text-fg first:mt-0">{children}</h2>,
  h2: ({ children }) => <h2 className="mt-10 text-xl font-semibold tracking-tight text-fg first:mt-0">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-8 text-lg font-semibold text-fg first:mt-0">{children}</h3>,
  h4: ({ children }) => <h4 className="mt-6 font-semibold text-fg first:mt-0">{children}</h4>,
  p: ({ children }) => <p className="mt-4 first:mt-0">{children}</p>,
  ul: ({ children }) => <ul className="mt-4 list-disc space-y-1.5 pl-5 marker:text-faint">{children}</ul>,
  ol: ({ children }) => <ol className="mt-4 list-decimal space-y-1.5 pl-5 marker:text-faint">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="mt-4 border-l-2 border-line-strong pl-4 text-muted">{children}</blockquote>,
  code: ({ children }) => <code className="rounded-[4px] bg-raised px-1.5 py-0.5 text-[0.9em] text-fg">{children}</code>,
  pre: ({ children }) => <pre className="mt-4 overflow-x-auto rounded-md border border-line bg-sunken p-4 text-sm">{children}</pre>,
  hr: () => <hr className="my-8 border-line" />,
  strong: ({ children }) => <strong className="font-semibold text-fg">{children}</strong>,
  table: ({ children }) => (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b border-line-strong px-3 py-2 font-semibold text-fg">{children}</th>,
  td: ({ children }) => <td className="border-b border-line px-3 py-2">{children}</td>,
};

export function MarkdownContent({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cx("leading-relaxed text-fg/85", className)}>
      <Markdown skipHtml components={components} urlTransform={safeUrl} disallowedElements={["img"]} unwrapDisallowed>
        {children}
      </Markdown>
    </div>
  );
}
