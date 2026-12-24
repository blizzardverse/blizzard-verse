import type { GameArt } from "./types";

/** Address of one of a game's own pictures or films in public/art. The version lets browsers keep it for as long as it is current. */
export const artUrl = (game: { slug: string; art: Pick<GameArt, "v"> }, file: string): string => `/art/${game.slug}/${file}?v=${game.art.v}`;
