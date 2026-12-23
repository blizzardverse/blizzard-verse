import { POWER_SCRIPT } from "./power";

/** Runs before the first paint: decides how much motion this device gets. */
export function PowerScript() {
  // eslint-disable-next-line bv-frontend/no-unsafe-html-sinks -- POWER_SCRIPT is a constant in our own code, with nothing from a visitor or the CMS in it
  return <script dangerouslySetInnerHTML={{ __html: POWER_SCRIPT }} />;
}
