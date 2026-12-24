import type { Strip } from "../../engine/people";
/* Countries and their colours are real, every player is invented. */
/** How a man bowls: quick, medium, off spin, leg spin; the arm is separate. */
export type Bowl = "fast" | "medium" | "off" | "leg";
export interface Player { name: string; /** Bats left-handed. */ left: boolean; bat: number; /** 0 when he does not bowl. */ bowl: number; how: Bowl; /** Bowls with the left arm. */ leftArm: boolean; keeper: boolean; /** Power against touch, 0 to 1. */ power: number; head: number; tone: [number, number, number]; no: number }
export interface Team { id: string; name: string; short: string; strength: number; strip: Strip; /** Second shirt for a match against a side in the same colours. */ away: Strip; flag: string; players: Player[] }

/* Everyone's job by place in the order: batting, bowling. Two openers, a middle order, a keeper, all-rounders, bowlers. */
const JOB: [number, number][] = [[88, 0], [86, 0], [92, 20], [87, 30], [82, 0], [80, 62], [70, 76], [48, 84], [38, 86], [26, 90], [18, 88]];
/* Skin tones against the photographed faces: brown faces as they are, light faces shaded for South Asian sides. */
const T = { as: [1, 1, 1], tan: [0.60, 0.50, 0.43], wheat: [0.74, 0.64, 0.56], dark: [0.72, 0.70, 0.68], fair: [1.04, 1.02, 1.0] } as Record<string, [number, number, number]>;
/* Faces a side draws from, in the order of its players. */
const FACES = { south: ["0 as", "6 tan", "1 as", "3 as", "2 as", "7 tan", "0 dark", "6 wheat", "2 dark", "8 tan", "1 wheat"], north: ["6 wheat", "3 as", "8 wheat", "1 as", "7 wheat", "0 as", "6 tan", "5 wheat", "2 as", "3 wheat", "8 tan"], west: ["5 fair", "9 as", "7 as", "8 as", "6 as", "5 as", "9 fair", "7 fair", "8 fair", "6 fair", "5 as"], mixed: ["5 as", "4 as", "9 as", "4 dark", "7 as", "4 as", "8 as", "4 dark", "6 as", "4 as", "9 fair"], islands: ["4 as", "4 dark", "0 dark", "4 as", "2 dark", "4 dark", "4 as", "0 dark", "4 dark", "4 as", "2 dark"], many: ["0 as", "5 as", "4 as", "3 as", "7 as", "6 tan", "9 as", "2 as", "4 dark", "1 as", "8 as"] } as Record<string, string[]>;
/** `spec`: name | L when he bats left-handed | bowling (F M O L, small letter for the left arm) | shirt number, one man a line. */
function side(id: string, name: string, short: string, strength: number, faces: keyof typeof FACES, flag: string, strip: Omit<Strip, "text">, away: Omit<Strip, "text">, spec: string): Team {
  const how: Record<string, Bowl> = { f: "fast", m: "medium", o: "off", l: "leg" }, d = strength - 85;
  const players = spec.trim().split("\n").map((l, i): Player => { const [n, h, b, no] = l.trim().split("|") as [string, string, string, string], [bat, bowl] = JOB[i]!, [head, tone] = FACES[faces]![i]!.split(" ") as [string, string], k = b.toLowerCase(), wob = ((n.length * 7 + i * 5) % 7) - 3; return { name: n, left: h === "L", bat: Math.max(8, Math.min(97, bat + d * 0.7 + wob)), bowl: k === "-" || !k ? 0 : Math.max(25, Math.min(97, (bowl || 30) + d * 0.7 - wob)), how: how[k] ?? "medium", leftArm: b !== "-" && b === k && /[fmol]/.test(b), keeper: b === "K", power: [0.62, 0.7, 0.5, 0.58, 0.72, 0.86, 0.8, 0.6, 0.5, 0.4, 0.35][i]! + wob * 0.03, head: +head, tone: T[tone]!, no: +no }; });
  return { id, name, short, strength, flag, strip: { ...strip, text: name.toUpperCase() }, away: { ...away, text: name.toUpperCase() }, players };
}
export const TEAMS: Team[] = [
  side("ind", "India", "IND", 91, "south", "h3 #ff9933 #ffffff #138808|wheel #1a2f8f", { shirt: "#1457c8", trim: "#ff8a1e", cut: "panels", ink: "#ffffff", trousers: "#1450b8", cap: "#123f9c" }, { shirt: "#ff8a1e", trim: "#14357d", cut: "panels", ink: "#14357d", trousers: "#14357d", cap: "#14357d" }, `Aarav Rathod|R|-|7
Devansh Kaul|L|-|22
Kabir Anand|R|O|18
Ishaan Nair|R|M|45
Rudra Pillai|L|K|17
Vihaan Desai|R|M|33
Samar Gokhale|L|o|8
Neel Chavda|R|L|99
Tejas Borkar|R|F|34
Gurvir Dhanoa|L|f|29
Zaheen Qadri|R|F|73`),
  side("pak", "Pakistan", "PAK", 86, "north", "v2 #ffffff #01411c 25|moon #ffffff", { shirt: "#0b6b3a", trim: "#b7e23a", cut: "sash", ink: "#ffffff", trousers: "#0a5f34", cap: "#084a29" }, { shirt: "#b7e23a", trim: "#0b6b3a", cut: "panels", ink: "#084a29", trousers: "#0a5f34", cap: "#084a29" }, `Faizan Rehmat|L|-|21
Hamza Lodhi|R|-|56
Bilal Sarwar|R|O|10
Saad Munir|R|-|27
Umair Ghazi|R|K|16
Danyal Baig|R|L|5
Rehan Shaikh|L|o|7
Kamil Durrani|R|F|41
Zubair Niazi|L|f|40
Arsal Mirza|R|F|97
Taimur Janjua|R|F|14`),
  side("aus", "Australia", "AUS", 91, "west", "blue #00247d|jack|stars #ffffff", { shirt: "#f2c21a", trim: "#0b5c3a", cut: "panels", ink: "#0b4a30", trousers: "#edbd18", cap: "#0b5c3a", helmet: "#0b5c3a", glove: "#f3f3f0" }, { shirt: "#0b5c3a", trim: "#f2c21a", cut: "panels", ink: "#f2c21a", trousers: "#0b5236", cap: "#0b5236" }, `Lachlan Burke|L|-|31
Cooper Hale|R|-|62
Jed Morrison|R|M|49
Riley Stanton|R|O|32
Nate Calloway|L|K|13
Angus Whitlock|R|M|17
Brody Kerr|R|L|88
Mitch Dunleavy|R|F|30
Toby Rourke|L|f|56
Flynn Garrity|R|F|38
Xavier Boyd|R|L|63`),
  side("eng", "England", "ENG", 88, "west", "cross #ffffff #ce1124", { shirt: "#1c4f9c", trim: "#d7263d", cut: "yoke", ink: "#ffffff", trousers: "#17427f", cap: "#12315f" }, { shirt: "#c81f36", trim: "#12315f", cut: "yoke", ink: "#ffffff", trousers: "#17427f", cap: "#12315f" }, `Oliver Thackeray|R|-|28
Harry Pembroke|L|-|19
George Ashdown|R|O|66
Alfie Radcliffe|R|-|88
Tom Winslow|R|K|63
Jack Hartnell|L|M|55
Samir Haleem|L|O|18
Will Cotterill|R|F|58
Ed Bramwell|R|F|22
Luke Fairfax|R|L|95
Theo Marsden|L|f|15`),
  side("nzl", "New Zealand", "NZ", 87, "west", "blue #00247d|jack|stars #cc142b", { shirt: "#17191d", trim: "#9aa3ad", cut: "panels", ink: "#ffffff", trousers: "#15171a", cap: "#101114", helmet: "#17191d" }, { shirt: "#8fa3b0", trim: "#17191d", cut: "panels", ink: "#101114", trousers: "#17191d", cap: "#101114" }, `Caleb Whitford|L|-|16
Finn Ballantyne|R|-|31
Tane Rewiti|R|-|22
Josh Kirkwood|R|O|75
Liam Harcourt|R|K|48
Matiu Paewai|R|M|50
Blake Sinclair|L|o|74
Reuben Tait|R|F|38
Corey Lindqvist|L|f|18
Hemi Parata|R|F|69
Dylan Osgood|R|L|61`),
  side("rsa", "South Africa", "SA", 87, "mixed", "h2 #de3831 #002395|yband #007a4d #ffffff #ffb612", { shirt: "#0a7a4a", trim: "#f5b81c", cut: "sash", ink: "#ffffff", trousers: "#096a40", cap: "#07522f" }, { shirt: "#f5b81c", trim: "#07522f", cut: "sash", ink: "#07522f", trousers: "#096a40", cap: "#07522f" }, `Ruan Joubert|L|-|12
Themba Dlamini|R|-|11
Hendrik Vosloo|R|-|17
Sipho Khumalo|R|O|4
Pieter Naude|R|K|45
Lwazi Mabena|R|M|29
Christo Brink|L|o|16
Kagiso Molefe|R|F|25
Dewald Marais|R|F|20
Anele Zungu|R|F|21
Tiaan Basson|R|L|26`),
  side("win", "West Indies", "WI", 84, "islands", "blue #7b0041|palm #f9d616", { shirt: "#7c1236", trim: "#f3c623", cut: "yoke", ink: "#f8d548", trousers: "#6d0f2f", cap: "#560b25" }, { shirt: "#f3c623", trim: "#560b25", cut: "yoke", ink: "#560b25", trousers: "#6d0f2f", cap: "#560b25" }, `Kemar Baptiste|L|-|45
Andre Lawes|R|-|2
Delroy Charles|R|O|23
Tyrell Hinds|L|-|29
Jerome Fontaine|R|K|52
Romario Pascal|R|M|55
Akeem Bascombe|R|O|98
Dwight Alleyne|R|F|70
Marlon Greaves|R|F|46
Colin Voss|L|l|7
Javon Telford|R|F|61`),
  side("sri", "Sri Lanka", "SL", 83, "south", "lion #8d153a #ffbe29 #00534e #eb7400", { shirt: "#1a3f95", trim: "#f2b81a", cut: "sash", ink: "#ffd23f", trousers: "#173780", cap: "#122a63" }, { shirt: "#f2b81a", trim: "#122a63", cut: "sash", ink: "#122a63", trousers: "#173780", cap: "#122a63" }, `Kasun Weeraratne|R|-|18
Dinuka Ranasinghe|L|-|8
Pasindu Wickrama|R|O|44
Chamod Senaratne|R|O|72
Nuwan Abeykoon|L|K|11
Ravindu Jayalath|R|M|5
Sahan Edirisinghe|R|L|49
Lahiru Dissanayaka|L|O|61
Thilan Bandara|R|F|25
Isuru Gamage|R|F|78
Malith Samaranayake|L|f|64`),
  side("ban", "Bangladesh", "BAN", 80, "south", "disc #006a4e #f42a41", { shirt: "#0a6b47", trim: "#e0283f", cut: "panels", ink: "#ffffff", trousers: "#095c3d", cap: "#07452e" }, { shirt: "#e0283f", trim: "#07452e", cut: "panels", ink: "#ffffff", trousers: "#095c3d", cap: "#07452e" }, `Tanvir Chowdhury|L|-|28
Rafiul Karim|R|-|59
Imran Talukdar|L|O|75
Nayeem Sikder|R|-|15
Arafat Haider|R|K|77
Shafin Miah|R|O|10
Jubair Alam|L|o|53
Mahfuz Bhuiyan|R|F|91
Rakib Sarker|L|f|90
Sohag Molla|R|L|22
Emon Khandaker|R|F|47`),
  side("afg", "Afghanistan", "AFG", 83, "north", "v3 #000000 #d32011 #007a36", { shirt: "#1f5fd0", trim: "#d3202e", cut: "panels", ink: "#ffffff", trousers: "#1b53b6", cap: "#143c85" }, { shirt: "#d3202e", trim: "#143c85", cut: "panels", ink: "#ffffff", trousers: "#143c85", cap: "#143c85" }, `Hashmat Wardak|R|-|18
Zalmai Noori|R|-|21
Farid Popal|L|O|50
Samiullah Safi|R|-|9
Idris Ahmadi|R|K|1
Naveed Barakzai|R|M|14
Karim Momand|R|L|19
Sharaf Kakar|R|L|88
Wahid Sahak|L|f|77
Mirwais Tokhi|R|O|66
Jamil Orakzai|L|f|5`),
  side("nep", "Nepal", "NEP", 74, "south", "pennon #dc143c #003893", { shirt: "#c4203c", trim: "#1d3f9b", cut: "panels", ink: "#ffffff", trousers: "#1d3f9b", cap: "#172f74", helmet: "#172f74" }, { shirt: "#1d3f9b", trim: "#c4203c", cut: "panels", ink: "#ffffff", trousers: "#172f74", cap: "#172f74" }, `Bibek Thapa|R|-|17
Suraj Gurung|L|-|23
Anil Rai|R|O|7
Kiran Basnet|R|-|45
Dipesh Karki|R|K|1
Prakash Tamang|R|M|55
Nabin Shrestha|R|L|25
Roshan Bista|L|o|27
Umesh Magar|R|F|11
Sagar Adhikari|R|F|99
Binod Lama|L|f|80`),
  side("irl", "Ireland", "IRE", 77, "west", "v3 #169b62 #ffffff #ff883e", { shirt: "#1d9a56", trim: "#f47b35", cut: "yoke", ink: "#ffffff", trousers: "#1a864b", cap: "#12633a" }, { shirt: "#f0f2ee", trim: "#1d9a56", cut: "yoke", ink: "#12633a", trousers: "#12633a", cap: "#12633a" }, `Conor Gallagher|R|-|1
Declan Moriarty|L|-|63
Sean Kinsella|R|O|15
Cian Brannigan|R|-|35
Rory Tierney|R|K|3
Padraig Nolan|L|M|50
Eoin Fahy|R|O|64
Aidan Costigan|R|F|32
Fergus Lynagh|L|f|82
Killian Duffy|R|F|60
Barry Mulcahy|R|L|9`),
  side("zim", "Zimbabwe", "ZIM", 76, "mixed", "h7 #006400 #ffd200 #d40000 #000000", { shirt: "#c9202f", trim: "#f6c51c", cut: "sash", ink: "#ffffff", trousers: "#b11b28", cap: "#7f121c" }, { shirt: "#f6c51c", trim: "#0a6e35", cut: "sash", ink: "#7f121c", trousers: "#0a6e35", cap: "#0a6e35" }, `Tendai Moyo|R|-|24
Brandon Ellery|L|-|37
Simba Chirwa|R|O|47
Craig Hewlett|R|-|10
Tatenda Mhlanga|R|K|54
Kudzai Sithole|R|M|8
Ryan Coetzer|L|o|16
Tapiwa Gumbo|R|F|40
Farai Zhou|R|F|28
Blessing Ncube|R|F|77
Gareth Lomas|R|L|13`),
  side("ned", "Netherlands", "NED", 76, "west", "h3 #ae1c28 #ffffff #21468b", { shirt: "#f36c12", trim: "#1d3f86", cut: "panels", ink: "#ffffff", trousers: "#e0610d", cap: "#1d3f86", helmet: "#f36c12" }, { shirt: "#1d3f86", trim: "#f36c12", cut: "panels", ink: "#ffffff", trousers: "#17316a", cap: "#17316a" }, `Bas Hoekstra|R|-|4
Daan Verkade|L|-|19
Joris Kuiper|R|O|22
Sem de Graaf|R|M|7
Lars Bosman|R|K|12
Arjan Wiersma|R|M|66
Thijs Verhoeven|L|o|30
Ruben Kolk|R|F|72
Floris Akker|R|F|54
Vikrant Joshi|R|L|21
Niels Terpstra|L|f|90`),
  side("uae", "UAE", "UAE", 72, "north", "uae #00732f #ffffff #000000 #ff0000", { shirt: "#e7e9ea", trim: "#c8202c", cut: "panels", ink: "#0a5b31", trousers: "#d9dcde", cap: "#0a5b31", helmet: "#0a5b31" }, { shirt: "#0a5b31", trim: "#c8202c", cut: "panels", ink: "#ffffff", trousers: "#084a28", cap: "#084a28" }, `Rashed Al Marri|R|-|10
Adeel Waqar|L|-|33
Nikhil Suri|R|O|8
Fahad Nawab|R|-|71
Aryan Bedi|R|K|2
Junaid Sabri|L|o|24
Basil Kurian|R|M|44
Harish Pai|R|L|52
Zahid Ansari|L|f|15
Karthik Raman|R|F|81
Ali Shamsi|R|F|93`),
  side("usa", "USA", "USA", 76, "many", "usa #b22234 #ffffff #3c3b6e", { shirt: "#1c2f6b", trim: "#c9243f", cut: "hoop", ink: "#ffffff", trousers: "#182958", cap: "#c9243f", helmet: "#1c2f6b" }, { shirt: "#c9243f", trim: "#1c2f6b", cut: "hoop", ink: "#ffffff", trousers: "#182958", cap: "#182958" }, `Rohit Malhar|R|-|14
Tyler Brandt|L|-|6
Marcus Redd|R|O|1
Sajid Hakim|R|M|23
Evan Castellano|R|K|44
Pranav Kothari|L|o|11
Cole Whitaker|R|M|34
Nitish Bhandari|R|L|20
Darnell Oakes|R|F|91
Imad Shah|L|f|66
Logan Pierce|R|F|50`),
];
export const team = (id: string): Team => TEAMS.find((t) => t.id === id) ?? TEAMS[0]!;
/** Two shirts that cannot be told apart from the boundary? Then the second side wears the other one. */
export function clash(a: string, b: string): boolean { const h = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number], x = h(a), y = h(b), hue = (v: number[]) => { const m = Math.max(...v), n = Math.min(...v), d = m - n || 1; const q = m === v[0] ? ((v[1]! - v[2]!) / d + 6) % 6 : m === v[1] ? (v[2]! - v[0]!) / d + 2 : (v[0]! - v[1]!) / d + 4; return [q * 60, d / (m || 1), m / 255] as const; }, p = hue(x), q = hue(y), dh = Math.min(Math.abs(p[0] - q[0]), 360 - Math.abs(p[0] - q[0])); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 80 || (p[1] > 0.35 && q[1] > 0.35 && dh < 20 && Math.abs(p[2] - q[2]) < 0.45); }
export const lastName = (n: string) => n.split(" ").slice(1).join(" ") || n;
export const shirtName = (n: string) => lastName(n).toUpperCase();
