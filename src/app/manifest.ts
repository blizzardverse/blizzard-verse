import type { MetadataRoute } from "next";

/** Lets phones add the site to the home screen as an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BlizzardVerse",
    short_name: "BlizzardVerse",
    description: "Free 3D browser games that open in seconds.",
    id: "/",
    start_url: "/",
    display: "standalone",
    background_color: "#f4f8ff",
    theme_color: "#f4f8ff",
    categories: ["games", "entertainment"],
    icons: [
      { src: "/art/app-192.png", sizes: "192x192", type: "image/png" },
      { src: "/art/app-512.png", sizes: "512x512", type: "image/png" },
      { src: "/art/app-mask.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
