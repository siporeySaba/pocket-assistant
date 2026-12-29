// Recipe helpers shared by the page (docs/recipes) and the bot (server/recipe-format.js is an exact copy;
// a test keeps the two identical). No dependencies.
//
// Recipe shape (stored as JSON in f/{key}/recipes/{id}.data):
// { title, cat, serves?: "12 פנקייקים", times?: { prep?, cook?, rest?, total? } (free text, e.g. "20 דקות"),
//   temp?: "180°", groups: [{ title?, items: [{ q?: "1 1/2", u?: "כוס", n: "קמח", note?: "מנופה", c?: shopping cat id }] }],
//   steps: [{ title?, items: ["..."] }], notes?: ["..."], source?: "..." ,
//   meals?: ["breakfast", ...] (MEALS ids), kind?: "dairy"|"meat"|"parve", level?: "easy"|"medium"|"hard",
//   tags?: ["מהיר", ...], fav?: true, made?: 3, lastMade?: ms }
// A photo, when there is one, is not in data: a small one in the doc's img field, the full one in recipePics/{id}.
// The doc recipes/_book holds the book's own name (title); ids starting with "_" are not recipes.

export const MEALS = [
  { id: "breakfast", name: "בוקר", icon: "☀️" },
  { id: "lunch", name: "צהריים", icon: "🍲" },
  { id: "dinner", name: "ערב", icon: "🌙" },
  { id: "shabbat", name: "שבת וחג", icon: "🕯️" },
  { id: "box", name: "ארוחת עשר", icon: "🎒" },
  { id: "snack", name: "נשנוש", icon: "🍿" },
];
export const KINDS = [
  { id: "dairy", name: "חלבי", icon: "🥛" },
  { id: "meat", name: "בשרי", icon: "🥩" },
  { id: "parve", name: "פרווה", icon: "🌿" },
];
export const LEVELS = [
  { id: "easy", name: "קל" },
  { id: "medium", name: "בינוני" },
  { id: "hard", name: "מאתגר" },
];
const ids = (a) => a.map((x) => x.id);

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
  const meals = [...new Set(Array.isArray(r.meals) ? r.meals : [])].filter((m) => ids(MEALS).includes(m));
  if (meals.length) out.meals = meals;
  if (ids(KINDS).includes(r.kind)) out.kind = r.kind;
  if (ids(LEVELS).includes(r.level)) out.level = r.level;
  const tags = [...new Set((Array.isArray(r.tags) ? r.tags : []).map((t) => s(t, 30).replace(/^#/, "")).filter(Boolean))].slice(0, 12);
  if (tags.length) out.tags = tags;
  if (r.fav === true) out.fav = true;
  if (Number.isFinite(r.made) && r.made > 0) out.made = Math.min(Math.round(r.made), 9999);
  if (Number.isFinite(r.lastMade) && r.lastMade > 0) out.lastMade = Math.round(r.lastMade);
  return out;
}

// --- time text -> minutes ("20 דקות", "שעה וחצי", "1:30", "חצי שעה", "45-50 דק'") ---
const HEB_NUM = { אחת: 1, אחד: 1, שתי: 2, שתיים: 2, שניים: 2, שלוש: 3, שלושה: 3, ארבע: 4, ארבעה: 4, חמש: 5, חמישה: 5, עשר: 10, עשרה: 10, עשרים: 20, שלושים: 30, ארבעים: 40, חמישים: 50 };
export function parseMin(t) {
  if (t === undefined || t === null) return null;
  let s = String(t).trim();
  if (!s) return null;
  let m = s.match(/^(\d+):(\d{2})\b/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)/g, "$2"); // ranges: the longer end
  for (const [w, n] of Object.entries(HEB_NUM)) s = s.replace(new RegExp(`(^|\\s)${w}(?=\\s)`, "g"), `$1${n}`);
  let min = 0, hit = false;
  const add = (v) => { min += v; hit = true; };
  s = s.replace(/רבע\s*שעה/g, () => (add(15), " "));
  s = s.replace(/חצי\s*שעה/g, () => (add(30), " "));
  s = s.replace(/שעתיים(\s*וחצי)?/g, (_, h) => (add(h ? 150 : 120), " "));
  s = s.replace(/(\d+(?:[.,]\d+)?)?\s*(?:שעות|שעה|ש['׳]|hours?|h\b)(\s*ו?-?\s*(?:חצי|רבע))?/gi, (_, n, x) => {
    add(Math.round((n ? Number(n.replace(",", ".")) : 1) * 60 + (x ? (x.includes("חצי") ? 30 : 15) : 0))); return " ";
  });
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*(?:דקות|דקה|דק['׳]?|min\w*|m\b)/gi, (_, n) => (add(Math.round(Number(n.replace(",", ".")))), " "));
  if (!hit && /^\d+$/.test(s.trim())) return Number(s.trim());
  return hit && min > 0 ? min : null;
}
// Total minutes of a recipe: the stated total, else prep + cook + rest.
export function totalMin(r) {
  const t = r?.times || {};
  const tot = parseMin(t.total);
  if (tot) return tot;
  const parts = ["prep", "cook", "rest"].map((k) => parseMin(t[k])).filter((x) => x);
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
}
export function fmtMin(m) {
  if (!m) return "";
  if (m < 60) return `${m} דק׳`;
  const h = Math.floor(m / 60), r = m % 60;
  const hs = h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`;
  if (!r) return hs;
  if (r === 30) return `${hs} וחצי`;
  if (r === 15) return `${hs} ורבע`;
  return `${hs} ו-${r} דק׳`;
}

// --- one ingredient line of free text -> { q, u, n, note } (the editor on the page) ---
const UNITS = ["כוסות", "כוס", "כפות", "כף", "כפיות", "כפית", "גרם", "גר׳", "גר'", "ג׳", "ג'", 'ק"ג', "ק״ג", "קילו", 'מ"ל', "מ״ל", "ליטר", "ליטרים",
  "יח׳", "יח'", "יחידות", "יחידה", "שקיות", "שקית", "חבילות", "חבילה", "קופסאות", "קופסה", "קופסת", "פחיות", "פחית", "צרור", "צרורות",
  "שיני", "שן", "שיניים", "קורט", "ראשי", "ראש", "פרוסות", "פרוסה", "מקלות", "מקל", "חופן", "חופנים", "קוביות", "קוביה", "גביע", "גביעים",
  "מכל", "בקבוק", "ענפי", "ענף", "עלי", "תבנית", "תבניות", "מנות", "מנה", "kg", "g", "ml"];
const QTY = "(?:\\d+\\s+\\d+\\s*\\/\\s*\\d+|\\d+\\s*\\/\\s*\\d+|\\d+(?:[.,]\\d+)?\\s*[½⅓⅔¼¾⅛⅕]?|[½⅓⅔¼¾⅛⅕])";
const QTY_RE = new RegExp(`^(${QTY}(?:\\s*[-–]\\s*${QTY})?)(?=\\s|$|[^\\d./,])\\s*`);
export function parseIngLine(line) {
  let s = String(line ?? "").trim().replace(/^[•\-*·▪◦]+\s*/, "").replace(/\s+/g, " ");
  if (!s) return null;
  const o = {};
  const nm = s.match(/\s*\(([^()]*)\)\s*$/);
  if (nm) { if (nm[1].trim()) o.note = nm[1].trim(); s = s.slice(0, nm.index).trim(); }
  const qm = s.match(QTY_RE);
  if (qm) { o.q = qm[1].replace(/\s*\/\s*/g, "/").replace(/\s*([-–])\s*/, "-").trim(); s = s.slice(qm[0].length); }
  const first = s.split(" ")[0];
  if (s.includes(" ") && UNITS.includes(first)) { o.u = first; s = s.slice(first.length).trim(); }
  o.n = s.trim();
  if (!o.n) { if (o.u) { o.n = o.u; delete o.u; } else return null; }
  return { ...(o.q && { q: o.q }), ...(o.u && { u: o.u }), n: o.n, ...(o.note && { note: o.note }) };
}
