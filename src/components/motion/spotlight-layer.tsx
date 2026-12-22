/**
 * Server-renderable markup for the pointer spotlight (no client JS per card).
 * Put `{...spotlightAttrs}` on a positioned element (it needs `position:
 * relative` and its own border radius) and render <SpotlightLayer /> as its
 * last child. One <SpotlightField /> per page moves the light. If a stretched
 * link covers the card, put `{...spotlightScopeAttrs}` on the card root.
 *
 * Adapted from React Bits "SpotlightCard" (https://github.com/DavidHDev/react-bits,
 * src/ts-tailwind/Components/SpotlightCard). Copyright (c) 2026 David Haz.
 * MIT + Commons Clause License Condition v1.0: used as part of BlizzardVerse,
 * not redistributed as a component. Full notice: THIRD_PARTY_NOTICES.md.
 */
import styles from "./motion.module.css";

export const spotlightAttrs = { "data-spotlight": "" } as const;
/** Put on the card root when a stretched link covers the art. */
export const spotlightScopeAttrs = { "data-spotlight-scope": "" } as const;

export function SpotlightLayer() {
  return (
    <>
      <span aria-hidden="true" className={styles.spotFill} />
      <span aria-hidden="true" className={styles.spotRim} />
    </>
  );
}
