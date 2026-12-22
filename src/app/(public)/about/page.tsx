import { TextPage, textMetadata } from "@/components/site/text-page";

export const generateMetadata = () => textMetadata("about");

export default function AboutPage() {
  return <TextPage slug="about" />;
}
