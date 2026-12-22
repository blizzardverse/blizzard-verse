import type { Metadata } from "next";
import { Container, PageHeading } from "@/components/public/container";
import { MyPage } from "@/components/public/my-page";
import { pageMetadata } from "@/components/public/seo";

export function generateMetadata(): Metadata {
  return pageMetadata({ title: "My games", description: "Your favorites, recently played games, achievements and preferences.", path: "/my", noindex: true });
}

export default function MyGamesPage() {
  return (
    <Container>
      <PageHeading title="My games" description="Saved in this browser only. No account needed, and nothing here is shared with other devices." />
      <MyPage />
    </Container>
  );
}
