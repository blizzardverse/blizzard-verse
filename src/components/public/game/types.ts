import type { AdSlotDTO, GameDetailDTO } from "@/types/dto";
import type { H5GameEligibility } from "@/types/monetization";

/** The subset of the game detail the player needs (keeps the client payload small). */
export type PlayerGame = Pick<
  GameDetailDTO,
  "id" | "slug" | "title" | "thumbnail" | "banner" | "launch" | "capabilities" | "scoring" | "orientation" | "aspectRatio" | "achievements" | "devices"
> & { categorySlug: string | null };

export interface PlayerProps {
  game: PlayerGame;
  preAd: AdSlotDTO | null;
  postAd: AdSlotDTO | null;
  leaderboardsEnabled: boolean;
  /** H5 Games Ads eligibility (manifest ∧ admin ∧ env); omitted = no in-game ads. */
  h5?: H5GameEligibility;
}
