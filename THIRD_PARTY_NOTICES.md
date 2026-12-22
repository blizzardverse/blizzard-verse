# Third-party notices

BlizzardVerse includes code adapted from the projects below. Each adapted file
also carries a header naming its source and pointing here.

## React Bits

- Source: https://github.com/DavidHDev/react-bits (snapshot `c58b18c`, 2026-12-06)
- Used as part of the BlizzardVerse application only. The adapted components are
  **not** sold, sublicensed or redistributed on their own, in a bundle, or as a
  ported version (Commons Clause condition below).
- Adapted files (all rewritten to TypeScript + our Tailwind tokens, no runtime dependencies):

| BlizzardVerse file | React Bits source (`src/ts-tailwind/...`) |
|---|---|
| `src/components/motion/reveal-text.tsx`, `motion.module.css` (word reveal) | `TextAnimations/BlurText` |
| `src/components/motion/spotlight-layer.tsx`, `spotlight-field.tsx`, `motion.module.css` (spotlight) | `Components/SpotlightCard` |
| `src/components/motion/count-up.tsx` | `TextAnimations/CountUp` |
| `src/components/motion/magnetic.tsx` | `Animations/Magnet` |
| `src/components/motion/spark-burst.ts` | `Animations/ClickSpark` |
| `src/components/motion/pixel-snow.tsx` | `Backgrounds/PixelSnow` |
| `src/components/motion/reveal-group.tsx` | `Components/AnimatedList`, `Animations/AnimatedContent` |
| `src/components/motion/lib.ts` (snow sprites/levels, spring step) | `Backgrounds/PixelSnow`, `Animations/Magnet` |

License (verbatim):

```
MIT + Commons Clause License Condition v1.0

Copyright (c) 2026 David Haz

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, and distribute the Software **as part of an application, website, or product**, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

## Commons Clause Restriction

You may use this Software, including for any commercial purpose, **so long as you do not sell, sublicense, or redistribute the components themselves-whether alone, in a bundle, or as a ported version.**

The same restriction covers the React Bits tools (Background Studio, Texture Lab, Shape Magic, Center Stage, Sound Lab and any tools added later) and the sounds in the sound library. **You may not sell, sublicense, or redistribute the tools or the sounds themselves, or offer the tools or a substantially similar copy of them as a hosted service-whether alone, in a bundle, or as a ported version.**

What you make with the tools is yours to use. You can use exported code, images, videos, and audio files in any personal or commercial application, website, or product, including paid ones. **You may not sell or redistribute the exports on their own, either individually or as the product itself, such as a sound, texture, background, or template pack.**

## No Warranty

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## three.js

- Source: https://github.com/mrdoob/three.js (npm `three` 0.187.0, r187)
- Bundled unmodified (minified into one script) as `games/last-light/three.min.js`,
  which renders Last Light's isometric and third-person 3D views. The bundle holds the
  core library plus these post-processing add-ons from `three/examples/jsm`:
  EffectComposer, RenderPass, ShaderPass, UnrealBloomPass, OutputPass and GTAOPass
  (with the shaders and helpers they import).
- License: MIT — Copyright © 2010-2025 three.js authors. Permission is hereby granted,
  free of charge, to any person obtaining a copy of this software and associated
  documentation files, to deal in the Software without restriction, subject to the
  copyright notice and this permission notice being included in all copies or
  substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT
  WARRANTY OF ANY KIND.
