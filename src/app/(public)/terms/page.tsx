import { StaticPage, staticPageMetadata } from "@/components/public/static-page";

export function generateMetadata() {
  return staticPageMetadata("terms");
}

export default function TermsPage() {
  return <StaticPage slug="terms" />;
}
