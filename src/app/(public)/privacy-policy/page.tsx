import { StaticPage, staticPageMetadata } from "@/components/public/static-page";

export function generateMetadata() {
  return staticPageMetadata("privacy-policy");
}

export default function PrivacyPolicyPage() {
  return <StaticPage slug="privacy-policy" />;
}
