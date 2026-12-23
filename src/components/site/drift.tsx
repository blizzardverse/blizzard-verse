/** Snow rising from below: the bottom edge of a scene. */
const HILLS = [
  "M0 118V62C110 30 232 18 372 40c150 24 250 38 402 10 168-31 292-42 446-14 118 22 224 20 340-6v88z",
  "M0 118V74C96 40 180 16 300 20c176 6 268 54 448 50 158-4 262-52 424-52 160 0 264 34 388 50v50z",
];
const CREST = [
  "M0 74C110 42 232 30 372 52c150 24 250 38 402 10 168-31 292-42 446-14 118 22 224 20 340-6v20c-116 28-222 30-340 8-154-28-278-17-446 14-152 28-252 14-402-10C232 50 110 62 0 94z",
  "M0 86C96 52 180 28 300 32c176 6 268 54 448 50 158-4 262-52 424-52 160 0 264 34 388 50v20c-124-16-228-50-388-50-162 0-266 48-424 52-180 4-272-44-448-50C180 48 96 72 0 106z",
];
export function Drift({ shape = 0, color = "var(--snow)", crest = "#ffffff" }: { shape?: 0 | 1; color?: string; crest?: string }) {
  return (
    <svg className="drift" viewBox="0 0 1560 118" preserveAspectRatio="xMidYMax slice" aria-hidden="true" style={{ color }}>
      <path d={HILLS[shape]} fill="currentColor" />
      <path d={CREST[shape]} fill={crest} opacity=".7" />
    </svg>
  );
}

/** Snow lying on a ledge and hanging over it: the top edge of a coloured section. */
const CAPS = [
  "M-40 -20V16C-36 64 0 74 56 74S153 60 159 13C163 68 198 79 253 79S348 63 354 19C358 57 390 67 441 67S530 53 535 22C537 44 553 51 578 51S622 41 624 24C626 33 638 38 658 38S692 30 694 22C698 71 736 83 795 83S898 66 905 15C907 42 928 49 961 49S1018 39 1021 15C1026 63 1067 74 1131 74S1243 59 1250 17C1254 61 1291 71 1349 71S1451 57 1457 21C1461 74 1494 86 1546 86S1637 68 1642 12V-20z",
  "M-40 -20V16C-37 52 -7 61 39 61S119 49 124 16C127 56 148 65 182 65S241 52 245 16C247 57 270 66 306 66S369 53 373 26C377 65 418 76 480 76S589 60 596 23C600 74 639 86 699 86S805 69 811 14C813 51 835 59 870 59S930 47 933 21C935 40 954 46 982 46S1032 37 1035 17C1038 48 1061 55 1097 55S1161 44 1164 22C1167 52 1186 61 1216 61S1268 49 1272 16C1275 58 1307 68 1357 68S1443 54 1449 14C1451 52 1470 60 1500 60S1553 48 1556 12C1558 50 1577 58 1605 58S1656 47 1659 14V-20z",
  "M-40 -20V16C-35 78 12 91 84 91S210 73 218 20C223 79 266 92 334 92S452 74 459 22C464 79 510 92 582 92S708 74 715 17C720 79 760 92 822 92S931 74 937 26C939 48 959 56 989 56S1041 45 1045 20C1048 62 1081 72 1132 72S1221 58 1226 25C1228 34 1242 40 1265 40S1303 32 1306 25C1310 71 1346 82 1402 82S1499 66 1505 15C1507 41 1523 48 1547 48S1589 38 1592 17C1597 79 1637 92 1701 92S1812 74 1818 23V-20z",
];
export function Cap({ shape = 0, color = "var(--snow)", shade = "#c3d4f5" }: { shape?: 0 | 1 | 2; color?: string; shade?: string }) {
  return (
    <svg className="cap" viewBox="0 0 1560 118" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      <path d={CAPS[shape]} fill="#0a1040" opacity=".17" transform="translate(0 13)" />
      <path d={CAPS[shape]} fill={shade} />
      <path d={CAPS[shape]} fill={color} transform="translate(0 -9)" />
    </svg>
  );
}
