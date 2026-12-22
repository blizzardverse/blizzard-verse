"use client";
import { Ico } from "./icons";
import { useNotice } from "./notice";

export function ShareButton({ title, path }: { title: string; path: string }) {
  const say = useNotice();
  return (
    <button
      type="button"
      className="btn small snow"
      onClick={async () => {
        const url = new URL(path, window.location.origin).toString();
        try {
          if (navigator.share && window.matchMedia("(pointer: coarse)").matches) { await navigator.share({ title, url }); return; }
          await navigator.clipboard.writeText(url);
          say({ icon: "check", title: "Link copied" });
        } catch (e) {
          if (!(e instanceof DOMException && e.name === "AbortError")) say({ tone: "bad", title: "Couldn’t copy the link", text: url });
        }
      }}
    >
      <Ico name="share" /> Share
    </button>
  );
}
