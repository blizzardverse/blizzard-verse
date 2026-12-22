import { StaticPage, staticPageMetadata } from "@/components/public/static-page";

export function generateMetadata() {
  return staticPageMetadata("about");
}

export default function AboutPage() {
  return <StaticPage slug="about" />;
}
