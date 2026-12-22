import Link from "next/link";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { classifyHref, type HrefPolicy } from "@/lib/security/safe-navigation";

type AnchorProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "target" | "rel" | "children">;

export interface SafeLinkProps extends AnchorProps {
  /** Untrusted href (CMS, API, ads). Validated with classifyHref(). */
  href: string | null | undefined;
  children: ReactNode;
  /** Extra rel tokens for external links, e.g. ["sponsored"] for ads, ["nofollow", "ugc"] for user content. */
  rel?: readonly ("sponsored" | "nofollow" | "ugc")[];
  /** Open external links in the same tab (default: new tab). */
  sameTab?: boolean;
  policy?: Pick<HrefPolicy, "allowMailto" | "allowFragment" | "externalHosts">;
  /** Rendered when the href is rejected. Default: the children in a <span>. */
  invalid?: ReactNode;
  prefetch?: boolean;
}

/**
 * The one way to render a link whose href comes from data. Internal paths use
 * next/link; external https links always get rel="noopener noreferrer" (plus
 * any extra tokens) and open in a new tab; javascript:, data:, protocol-
 * relative and other unsafe values render as plain text.
 */
export function SafeLink({ href, children, rel = [], sameTab = false, policy, invalid, prefetch, className, ...rest }: SafeLinkProps) {
  const c = classifyHref(href, { allowMailto: policy?.allowMailto ?? false, allowFragment: policy?.allowFragment ?? true, externalHosts: policy?.externalHosts ?? "any" });
  if (!c) {
    return invalid !== undefined ? <>{invalid}</> : <span className={className}>{children}</span>;
  }
  if (c.kind === "internal") {
    return (
      <Link {...rest} href={c.href} className={className} prefetch={prefetch}>
        {children}
      </Link>
    );
  }
  if (c.kind === "mailto") {
    return (
      // eslint-disable-next-line bv-frontend/no-unsafe-href, react/jsx-no-target-blank -- c.href validated by classifyHref (mailto only); props type excludes target/rel
      <a {...rest} href={c.href} className={className}>
        {children}
      </a>
    );
  }
  const relValue = ["noopener", "noreferrer", ...rel].join(" ");
  return (
    // eslint-disable-next-line bv-frontend/no-unsafe-href, react/jsx-no-target-blank -- c.href validated by classifyHref (https only); rel always starts with "noopener noreferrer"
    <a {...rest} href={c.href} className={className} rel={relValue} target={sameTab ? undefined : "_blank"} referrerPolicy="no-referrer">
      {children}
    </a>
  );
}
