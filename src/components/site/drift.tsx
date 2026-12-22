/** Snow lying on the top edge of a section. Three shapes, so neighbours never match. */
const SHAPES = [
  "M0 118V64C120 30 236 22 372 46c150 27 250 40 402 10 168-33 292-44 446-14 118 23 214 22 340-4v80z",
  "M0 118V38c150 34 262 46 414 22C566 36 690 6 856 22c150 15 232 46 392 42 122-3 214-26 312-44v98z",
  "M0 118V72C96 40 180 16 300 20c176 6 268 54 448 50 158-4 262-52 424-52 160 0 264 34 388 50v50z",
];
const SHADE = [
  "M0 84C130 46 250 40 380 62c152 25 250 34 402 6 166-30 296-40 440-12 122 24 216 22 338-2v6c-122 24-216 26-340 4-146-26-276-18-440 12-152 28-252 18-400-8C250 46 130 58 0 96z",
  "M0 54c150 34 268 44 416 20 150-24 274-54 440-38 152 15 236 44 394 40 120-3 214-24 310-42v6c-96 20-190 42-312 45-158 4-242-25-392-39-166-16-290 14-440 38C268 108 150 98 0 66z",
  "M0 90c96-32 182-56 300-52 176 6 270 52 448 48 160-4 264-50 424-50 158 0 266 32 388 48v7c-122-16-230-44-388-44-160 0-264 46-424 50-178 4-272-42-448-48C182 46 96 70 0 102z",
];
export function Drift({ shape = 0, color, flip }: { shape?: 0 | 1 | 2; color?: string; flip?: boolean }) {
  return (
    <svg className="drift" viewBox="0 0 1560 118" preserveAspectRatio="none" aria-hidden="true" style={{ color, transform: flip ? "scaleX(-1)" : undefined }}>
      <path d={SHAPES[shape]} fill="currentColor" />
      <path d={SHADE[shape]} fill="#fff" opacity=".5" />
    </svg>
  );
}
