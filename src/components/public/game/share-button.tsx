"use client";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";

/** Web Share API with a clipboard fallback. */
export function ShareButton({ title, text, url }: { title: string; text: string; url: string }) {
  const toast = useToast();
  async function share() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return; // user cancelled
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast({ tone: "success", title: "Link copied", description: "Paste it anywhere to share this game." });
    } catch {
      toast({ tone: "error", title: "Couldn't copy the link", description: url });
    }
  }
  return (
    <Button variant="quiet" icon="share" onClick={share}>
      Share
    </Button>
  );
}
