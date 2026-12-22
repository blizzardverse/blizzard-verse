import { TextPage, textMetadata } from "@/components/site/text-page";

export const generateMetadata = () => textMetadata("contact");

export default function ContactPage() {
  return <TextPage slug="contact" />;
}
