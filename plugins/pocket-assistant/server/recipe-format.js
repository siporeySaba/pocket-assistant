// Recipe helpers shared by the page (docs/recipes) and the bot (server/recipe-format.js is an exact copy;
// a test keeps the two identical). No dependencies.
//
// Recipe shape (stored as JSON in f/{key}/recipes/{id}.data):
// { title, cat, serves?: "12 פנקייקים", times?: { prep?, cook?, rest?, total? } (free text, e.g. "20 דקות"),
//   temp?: "180°", groups: [{ title?, items: [{ q?: "1 1/2", u?: "כוס", n: "קמח", note?: "מנופה", c?: shopping cat id }] }],
//   steps: [{ title?, items: ["..."] }], notes?: ["..."], source?: "..." }

export const RECIPE_CATS = [
  { id: "breakfast", name: "ארוחת בוקר", icon: "🥞" },
  { id: "salads", name: "סלטים", icon: "🥗" },
  { id: "soups", name: "מרקים", icon: "🍲" },
  { id: "meat", name: "בשר ועוף", icon: "🍗" },
  { id: "fish", name: "דגים", icon: "🐟" },
  { id: "pasta", name: "פסטה ואורז", icon: "🍝" },
  { id: "veg", name: "ירקות ותוספות", icon: "🥦" },
  { id: "bread", name: "לחמים ומאפים", icon: "🥖" },
  { id: "cakes", name: "עוגות ועוגיות", icon: "🍰" },
  { id: "desserts", name: "קינוחים", icon: "🍮" },
  { id: "sauces", name: "רטבים וממרחים", icon: "🥣" },
  { id: "drinks", name: "משקאות", icon: "🥤" },
  { id: "other", name: "אחר", icon: "🍽️" },
];
export const RECIPE_CAT_IDS = RECIPE_CATS.map((c) => c.id);
export const catName = (id) => { const c = RECIPE_CATS.find((x) => x.id === id) || RECIPE_CATS.at(-1); return `${c.icon} ${c.name}`; };

const FRAC = { "½": 0.5, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 0.25, "¾": 0.75, "⅛": 0.125, "⅕": 0.2 };
const SHOW = [[0.125, "⅛"], [0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"]];

// One number: "2", "0.5", "2,5", "1/2", "1 1/2", "1½", "½"
function num(s) {
  s = String(s).trim().replace(",", ".");
  let m = s.match(/^(\d+(?:\.\d+)?)?\s*([½⅓⅔¼¾⅛⅕])$/);
  if (m) return (m[1] ? Number(m[1]) : 0) + FRAC[m[2]];
  m = s.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/);
  if (m && Number(m[3])) return (m[1] ? Number(m[1]) : 0) + Number(m[2]) / Number(m[3]);
  m = s.match(/^\d+(?:\.\d+)?$/);
  return m ? Number(s) : null;
}

// Parse a quantity: a number or a range "2-3". Returns [from, to?] or null when it is not numeric ("קורט").
export function parseQty(q) {
  if (q === undefined || q === null || String(q).trim() === "") return null;
  const s = String(q).trim();
  const r = s.split(/\s*[-–]\s*/);
  if (r.length === 2) { const a = num(r[0]), b = num(r[1]); return a !== null && b !== null ? [a, b] : null; }
  const a = num(s);
  return a === null ? null : [a];
}

// 1.5 -> "1½", 0.333 -> "⅓", 2.4 -> "2.4", 7 -> "7"
export function fmtNum(n) {
  if (Math.abs(n - Math.round(n)) < 0.02) return String(Math.round(n));
  const whole = Math.floor(n), frac = n - whole;
  for (const [v, g] of SHOW) if (Math.abs(frac - v) < 0.02) return (whole ? whole : "") + g;
  return String(Math.round(n * 10) / 10);
}

// Scale a quantity string by f (1 just tidies it: "1 1/2" -> "1½"). Non-numeric quantities stay as they are.
export function scaleQty(q, f) {
  if (q === undefined || q === null) return "";
  const p = parseQty(q);
  if (!p) return String(q);
  return p.map((x) => fmtNum(x * f)).join("-");
}

// "12 פנקייקים" -> "24 פנקייקים"; leaves text without a leading number untouched.
export function scaleServes(s, f) {
  if (!s || f === 1) return s || "";
  const m = String(s).match(/^\s*(\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)(.*)$/);
  return m ? `${scaleQty(m[1], f)}${m[2]}` : `${s} (×${f})`;
}

export function ingLine(it, f = 1) {
  const q = scaleQty(it.q, f);
  return [q, it.u, it.n].filter((x) => x && String(x).trim()).join(" ") + (it.note ? ` (${it.note})` : "");
}

const TIMES = [["prep", "הכנה"], ["cook", "בישול/אפייה"], ["rest", "המתנה"], ["total", "סה״כ"]];
export function timesLine(r) {
  const t = r.times || {};
  const parts = TIMES.filter(([k]) => t[k]).map(([k, l]) => `${l}: ${t[k]}`);
  if (r.temp) parts.push(`תנור: ${r.temp}`);
  return parts.join(" | ");
}

// Plain text for WhatsApp (*bold*), ready to paste as is.
export function waText(r, f = 1) {
  const L = [];
  L.push(`*${r.title}*${f !== 1 ? ` (כמות ×${f})` : ""}`);
  const meta = [];
  if (r.serves) meta.push(`🍽️ ${scaleServes(r.serves, f)}`);
  const tl = timesLine(r);
  if (tl) meta.push(`⏱️ ${tl}`);
  if (meta.length) L.push(...meta);
  L.push("", "*🛒 רכיבים*");
  for (const g of r.groups || []) {
    if (g.title) L.push(`_${g.title}_`);
    for (const it of g.items || []) L.push(`• ${ingLine(it, f)}`);
    if (g.title) L.push("");
  }
  if (L.at(-1) !== "") L.push("");
  L.push("*👩‍🍳 אופן ההכנה*");
  let n = 0;
  for (const s of r.steps || []) {
    if (s.title) L.push(`_${s.title}_`);
    for (const t of s.items || []) L.push(`${++n}. ${t}`);
  }
  if (r.notes?.length) { L.push("", "*💡 הערות*"); for (const t of r.notes) L.push(`• ${t}`); }
  if (r.source) L.push("", `מקור: ${r.source}`);
  return L.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Validate and clean a recipe object. Throws a Hebrew message on bad input.
export function cleanRecipe(r, shopCats = []) {
  const s = (v, n) => (v === undefined || v === null ? "" : String(v).trim().slice(0, n));
  if (!r || typeof r !== "object") throw new Error("חסר מתכון");
  const title = s(r.title, 100);
  if (!title) throw new Error("חסר שם למתכון");
  const groups = (Array.isArray(r.groups) ? r.groups : []).slice(0, 15).map((g) => ({
    ...(s(g?.title, 80) && { title: s(g.title, 80) }),
    items: (Array.isArray(g?.items) ? g.items : []).slice(0, 60).map((it) => {
      const o = { n: s(it?.n, 120) };
      for (const [k, n] of [["q", 20], ["u", 30], ["note", 120]]) if (s(it?.[k], n)) o[k] = s(it[k], n);
      if (it?.c && shopCats.includes(it.c)) o.c = it.c;
      return o;
    }).filter((it) => it.n),
  })).filter((g) => g.items.length);
  const steps = (Array.isArray(r.steps) ? r.steps : []).slice(0, 15).map((g) => ({
    ...(s(g?.title, 80) && { title: s(g.title, 80) }),
    items: (Array.isArray(g?.items) ? g.items : []).slice(0, 60).map((t) => s(t, 1000)).filter(Boolean),
  })).filter((g) => g.items.length);
  if (!groups.length && !steps.length) throw new Error("לא נמצאו רכיבים או שלבי הכנה");
  const times = {};
  for (const [k] of TIMES) if (s(r.times?.[k], 40)) times[k] = s(r.times[k], 40);
  const out = { title, cat: RECIPE_CAT_IDS.includes(r.cat) ? r.cat : "other", groups, steps };
  if (s(r.serves, 60)) out.serves = s(r.serves, 60);
  if (Object.keys(times).length) out.times = times;
  if (s(r.temp, 30)) out.temp = s(r.temp, 30);
  const notes = (Array.isArray(r.notes) ? r.notes : []).map((t) => s(t, 500)).filter(Boolean).slice(0, 20);
  if (notes.length) out.notes = notes;
  if (s(r.source, 300)) out.source = s(r.source, 300);
  return out;
}
