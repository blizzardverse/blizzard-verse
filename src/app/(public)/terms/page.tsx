import { TextPage, textMetadata } from "@/components/site/text-page";

export const generateMetadata = () => textMetadata("terms");

export default function TermsPage() {
  return <TextPage slug="terms" dated />;
}
