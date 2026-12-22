import { TextPage, textMetadata } from "@/components/site/text-page";

export const generateMetadata = () => textMetadata("dmca");

export default function DmcaPage() {
  return <TextPage slug="dmca" dated />;
}
