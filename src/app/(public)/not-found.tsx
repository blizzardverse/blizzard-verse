import { Lost } from "@/components/site/lost";
import { Shake } from "@/components/site/header";
import { getGames } from "@/server/content";

export default async function NotFound() {
  const games = (await getGames()).map(({ slug, title }) => ({ slug, title }));
  return <Lost title="This globe is empty" text="The page you were looking for isn’t here any more, or never was. Give it a shake and land somewhere better."><Shake games={games} className="btn" label="Shake for a game" /></Lost>;
}
