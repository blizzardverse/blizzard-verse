import { TextPage, textMetadata } from "@/components/site/text-page";

export const generateMetadata = () => textMetadata("privacy-policy");

export default function PrivacyPolicyPage() {
  return <TextPage slug="privacy-policy" dated />;
}
