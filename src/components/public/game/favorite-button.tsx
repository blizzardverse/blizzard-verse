"use client";
import { useIsFavorite } from "@/lib/client/hooks";
import { toggleFavorite } from "@/lib/client/storage";
import { track } from "@/lib/client/analytics";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { sparkBurst } from "@/components/motion/spark-burst";

/** Favorite toggle stored in this browser (no account). Adding one answers with a small ember spark (not on remove, not with reduced motion). */
export function FavoriteButton({ id, slug, title }: { id: string; slug: string; title: string }) {
  const fav = useIsFavorite(id);
  const toast = useToast();
  return (
    <Button
      variant="quiet"
      icon={fav ? "heart-filled" : "heart"}
      aria-pressed={fav}
      className={fav ? "text-ember" : undefined}
      onClick={(e) => {
        const added = toggleFavorite({ id, slug });
        if (added) sparkBurst(e.currentTarget);
        track(added ? "favorite_added" : "favorite_removed", { gameSlug: slug });
        toast({ tone: "success", title: added ? `Added ${title} to favorites` : `Removed ${title} from favorites` });
      }}
    >
      {fav ? "Favorited" : "Favorite"}
    </Button>
  );
}
