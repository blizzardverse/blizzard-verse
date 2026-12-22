import { StaticPage, staticPageMetadata } from "@/components/public/static-page";

export function generateMetadata() {
  return staticPageMetadata("dmca");
}

export default function DmcaPage() {
  return <StaticPage slug="dmca" />;
}
