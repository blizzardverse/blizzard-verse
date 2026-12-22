import { notFound } from "next/navigation";

export const dynamicParams = true;
export function generateStaticParams() {
  return [];
}

/** Unknown addresses get the site's own 404 page, with header, footer and a way out. */
export default function Missing(): never {
  notFound();
}
