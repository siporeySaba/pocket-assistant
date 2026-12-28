// Pocket Assistant – phone bridge MCP server (stdio, no dependencies).
// Sends commands to the user's phone through an automation-app webhook
// (Android: MacroDroid "Webhook (URL)" trigger; iPhone: Pushcut webhook – later).
// Config file: ~/.claude/pocket-assistant/phone.env  →  PHONE_WEBHOOK_URL=https://...
import { existsSync, readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { DAF_TOOLS, dafTool } from "./daf";
import { RECIPE_TOOLS, recipeTool } from "./recipes";

const CONFIG = join(homedir(), ".claude", "pocket-assistant", "phone.env");

function webhookUrl(): string | null {
  if (process.env.PHONE_WEBHOOK_URL) return process.env.PHONE_WEBHOOK_URL;
  try {
    for (const raw of readFileSync(CONFIG, "utf8").split("\n")) {
      const line = raw.replace(/\r$/, "");
      const m = line.match(/^PHONE_WEBHOOK_URL=(.+)$/);
      if (m) return m[1].trim();
    }
  } catch {}
  return null;
}

type Tool = { name: string; description: string; inputSchema: any; build: (a: any) => Record<string, string> };

const int = (v: any, lo: number, hi: number, name: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${name} must be an integer ${lo}-${hi}`);
  return String(n);
};
const clean = (s: any, max = 80) => String(s ?? "").replace(/[\r\n]/g, " ").slice(0, max);

const TOOLS: Tool[] = [
  {
    name: "phone_set_alarm",
    description: "Set an alarm on the user's phone clock app at a local time (24h). Use for 'wake me at…', 'תעיר אותי ב…'. If the user did not say today or tomorrow and the time already passed today, the phone will ring at the next occurrence; mention that.",
    inputSchema: { type: "object", properties: { hour: { type: "integer", minimum: 0, maximum: 23 }, minute: { type: "integer", minimum: 0, maximum: 59 }, label: { type: "string", description: "Short label shown on the alarm" } }, required: ["hour", "minute"] },
    build: (a) => ({ action: "alarm", p1: int(a.hour, 0, 23, "hour"), p2: int(a.minute, 0, 59, "minute"), p3: clean(a.label, 40) }),
  },
  {
    name: "phone_set_timer",
    description: "Start a countdown timer on the user's phone.",
    inputSchema: { type: "object", properties: { seconds: { type: "integer", minimum: 1, maximum: 86399, description: "Total length in seconds" }, label: { type: "string" } }, required: ["seconds"] },
    build: (a) => ({ action: "timer", p1: int(a.seconds, 1, 86399, "seconds"), p2: "", p3: clean(a.label, 40) }),
  },
  {
    name: "phone_media",
    description: "Control whatever media is playing on the phone (YouTube Music, Spotify, etc.).",
    inputSchema: { type: "object", properties: { command: { type: "string", enum: ["play", "pause", "next", "previous"] } }, required: ["command"] },
    build: (a) => {
      if (!["play", "pause", "next", "previous"].includes(a.command)) throw new Error("bad command");
      return { action: "media_" + a.command, p1: "", p2: "", p3: "" };
    },
  },
  {
    name: "phone_play_music",
    description: "Play music on the phone in YouTube Music by search (song, artist, playlist, e.g. 'שירי שבת', 'Ishay Ribo'). If it only opens the app, tell the user to tap play.",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    build: (a) => ({ action: "music", p1: clean(a.query, 100), p2: "", p3: "" }),
  },
  {
    name: "phone_find",
    description: "Make the phone ring loudly (even on silent) so the user can find it.",
    inputSchema: { type: "object", properties: {} },
    build: () => ({ action: "find", p1: "", p2: "", p3: "" }),
  },
];

// --- local tools (run on the computer, not the phone) ---
// ~/.claude/pocket-assistant/tools.env: UV=<path to uv>, HF_HUB_CACHE=<existing model cache>, FFMPEG=<path>
const TOOLS_ENV = join(homedir(), ".claude", "pocket-assistant", "tools.env");
function toolsEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (const raw of readFileSync(TOOLS_ENV, "utf8").split("\n")) {
      const m = raw.replace(/\r$/, "").match(/^(\w+)=(.*)$/);
      if (m) out[m[1]] = m[2].trim();
    }
  } catch {}
  return out;
}
const TRANSCRIBE = {
  name: "transcribe_audio",
  description: "Transcribe a Hebrew (or other) audio/video file on this computer to text with timestamps. Use for Telegram voice messages and audio files: first call the telegram download_attachment tool, then pass the returned path here. Free and offline; ~1 minute of processing per few minutes of audio.",
  inputSchema: { type: "object", properties: { path: { type: "string", description: "Absolute path of the downloaded file" } }, required: ["path"] },
};
async function transcribe(path: string) {
  if (!path || !existsSync(path)) return text("הקובץ לא נמצא. קודם הורד אותו עם download_attachment.", true);
  const env = toolsEnv();
  const uv = env.UV || "uv";
  const script = join(import.meta.dir, "transcribe.py");
  const proc = Bun.spawn([uv, "run", "--quiet", script, path], {
    env: { ...process.env, ...env, PYTHONIOENCODING: "utf-8" }, stdout: "pipe", stderr: "pipe",
  });
  const timer = setTimeout(() => proc.kill(), 20 * 60 * 1000);
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  clearTimeout(timer);
  if ((await proc.exited) !== 0) return text(`התמלול נכשל: ${err.trim().split("\n").slice(-3).join(" ")}`, true);
  return text(out.trim());
}

// --- weather: Open-Meteo (free, no key) ---
const WEATHER = {
  name: "weather_forecast",
  description: "Real weather forecast (Open-Meteo) for a place: current temperature + daily max/min, conditions and rain chance. Use this for every weather question – never web search for weather. Pass the place name in ENGLISH (e.g. 'Maale Adumim', 'Jerusalem', 'Haifa').",
  inputSchema: { type: "object", properties: { place: { type: "string", description: "Place name in English" }, days: { type: "integer", minimum: 1, maximum: 7, description: "Days to return, default 2 (today+tomorrow)" } }, required: ["place"] },
};
const WMO: Record<number, string> = { 0: "☀️ בהיר", 1: "🌤️ בהיר ברובו", 2: "⛅ מעונן חלקית", 3: "☁️ מעונן", 45: "🌫️ ערפל", 48: "🌫️ ערפל", 51: "🌦️ טפטוף קל", 53: "🌦️ טפטוף", 55: "🌦️ טפטוף חזק", 61: "🌧️ גשם קל", 63: "🌧️ גשם", 65: "🌧️ גשם חזק", 66: "🌧️ גשם קפוא", 67: "🌧️ גשם קפוא", 71: "🌨️ שלג קל", 73: "🌨️ שלג", 75: "❄️ שלג כבד", 77: "🌨️ שלג", 80: "🌦️ ממטרים קלים", 81: "🌦️ ממטרים", 82: "⛈️ ממטרים חזקים", 85: "🌨️ ממטרי שלג", 86: "🌨️ ממטרי שלג", 95: "⛈️ סופת רעמים", 96: "⛈️ סופה וברד", 99: "⛈️ סופה וברד" };
const DAYS = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "שבת"];
async function weather(place: string, days = 2) {
  if (!place) return text("חסר שם מקום (באנגלית).", true);
  const g: any = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=he&name=${encodeURIComponent(place)}`, { signal: AbortSignal.timeout(10000) })).json();
  const r = g?.results?.[0];
  if (!r) return text(`לא מצאתי את המקום "${place}". נסה שם באנגלית אחר או עיר קרובה.`, true);
  const n = Math.min(Math.max(Number(days) || 2, 1), 7);
  const w: any = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${r.latitude}&longitude=${r.longitude}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=${n}`, { signal: AbortSignal.timeout(10000) })).json();
  const d = w.daily;
  const lines = [`מקום: ${r.name}${r.admin1 ? ", " + r.admin1 : ""}`, `עכשיו: ${Math.round(w.current.temperature_2m)}° ${WMO[w.current.weather_code] ?? ""}`];
  d.time.forEach((t: string, i: number) => {
    const day = i === 0 ? "היום" : i === 1 ? "מחר" : "יום " + DAYS[new Date(t + "T12:00:00").getDay()];
    lines.push(`${day}: ${Math.round(d.temperature_2m_min[i])}°–${Math.round(d.temperature_2m_max[i])}° ${WMO[d.weather_code[i]] ?? ""}, סיכוי לגשם ${d.precipitation_probability_max[i] ?? 0}%`);
  });
  return text(lines.join("\n"));
}

// --- family shopping list: Firestore REST (shared with the web page) ---
// ~/.claude/pocket-assistant/family.env: FAMILY_KEY=<32+ random chars>, optional FIREBASE_API_KEY / FIREBASE_PROJECT / LIST_URL
const FAMILY_ENV = join(homedir(), ".claude", "pocket-assistant", "family.env");
const FAMILY_DEFAULTS = { FIREBASE_API_KEY: "", FIREBASE_PROJECT: "", LIST_URL: "https://siporeysaba.github.io/pocket-assistant/list/" };
function familyCfg() {
  const c: Record<string, string> = { ...FAMILY_DEFAULTS };
  try { for (const raw of readFileSync(FAMILY_ENV, "utf8").split("\n")) { const m = raw.replace(/\r$/, "").match(/^(\w+)=(.*)$/); if (m) c[m[1]] = m[2].trim(); } } catch {}
  return c;
}
const CAT_IDS = ["veg", "dairy", "bread", "meat", "spreads", "canned", "dry", "baking", "breakfast", "frozen", "drinks", "snacks", "clean", "care", "baby", "other"];
const CAT_NAMES: Record<string, string> = { veg: "🥬 ירקות ופירות", dairy: "🧀 מוצרי חלב וביצים", bread: "🍞 לחם ומאפים", meat: "🍗 בשר, עוף ודגים", spreads: "🥣 ממרחים, סלטים ורטבים", canned: "🥫 שימורים", dry: "🌾 יבשים, דגנים וקטניות", baking: "🧂 תבלינים, שמנים ואפייה", breakfast: "☕ קפה, תה ודגני בוקר", frozen: "🧊 קפואים", drinks: "🥤 משקאות", snacks: "🍫 חטיפים ומתוקים", clean: "🧽 ניקיון ובית", care: "🧴 טואלטיקה ופארם", baby: "👶 תינוקות וילדים", other: "🛒 אחר" };
const SHOP_TOOLS = [
  { name: "shopping_list", description: "Show the family's shared shopping list (grouped by category) and the link to the live page where family members check items off while shopping. Use for 'מה ברשימה', 'תשלח לי את רשימת הקניות', /list.", inputSchema: { type: "object", properties: { by: { type: "string", description: "First name of who asked (from notes/family.md) – puts their name in the link so items they add on the page are signed automatically" } } } },
  { name: "shopping_add", description: "Add items to the family's shared shopping list. Split the user's text into separate items; put quantities in qty; choose the category id yourself. An item already open on the list is merged (quantities add up). The result starts with 'reaction: <emoji>': react with that emoji on the user's message (telegram react tool) INSTEAD of a text reply; send text only if quantities were merged (one short line) or something failed.", inputSchema: { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { name: { type: "string" }, qty: { type: "string", description: "e.g. '2', '1 ק\"ג'" }, cat: { type: "string", enum: CAT_IDS, description: "spreads = חומוס/טחינה/מטבוחה/סלטים/קטשופ/מיונז/ריבה/דבש; canned = טונה, תירס, זיתים, חמוצים, רסק, וכל דבר \"בשימורים\"; dry = אורז, פסטה, קמח, סוכר, מלח וקטניות יבשות (חומוס יבש, אפונה יבשה); baking = שמנים, תבלינים, חומץ, אפייה; breakfast = קפה, תה, קורנפלקס. Plain \"חומוס\" = spreads." } }, required: ["name", "cat"] } }, by: { type: "string", description: "First name of who asked (from the Telegram message), if known" } }, required: ["items"] } },
  { name: "shopping_remove", description: "Remove items from the shopping list by name (partial match). Use for 'תוריד את החלב', 'כבר לא צריך ביצים'.", inputSchema: { type: "object", properties: { names: { type: "array", items: { type: "string" } } }, required: ["names"] } },
  { name: "shopping_mark", description: "Mark items as bought (done=true) or not bought (done=false). Use for 'קניתי חלב'.", inputSchema: { type: "object", properties: { names: { type: "array", items: { type: "string" } }, done: { type: "boolean" } }, required: ["names", "done"] } },
  { name: "shopping_finish", description: "Finish a shopping trip: delete every item marked as bought; unbought items stay for next time. Use for 'סיימתי קנייה'.", inputSchema: { type: "object", properties: {} } },
];
type FsItem = { id: string; name: string; cat: string; qty: string; done: boolean; by: string };
const fsVal = (v: any): any => v == null ? null : "stringValue" in v ? v.stringValue : "booleanValue" in v ? v.booleanValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue : null;
const toFs = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? { integerValue: String(Math.round(v)) } : { stringValue: String(v ?? "") }]));
async function fsReq(path: string, init: RequestInit = {}, query = "") {
  const c = familyCfg();
  if (!c.FAMILY_KEY || !c.FIREBASE_API_KEY || !c.FIREBASE_PROJECT) throw new Error(`רשימת הקניות עוד לא הוגדרה (חסר ${FAMILY_ENV}). הרץ setup-family.ps1.`);
  const url = `https://firestore.googleapis.com/v1/projects/${c.FIREBASE_PROJECT}/databases/(default)/documents/f/${c.FAMILY_KEY}${path}?key=${c.FIREBASE_API_KEY}${query}`;
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Firestore ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 ? null : res.json();
}
async function shopItems(): Promise<FsItem[]> {
  const out: FsItem[] = []; let token = "";
  do {
    const r: any = await fsReq("/items", {}, `&pageSize=300${token ? "&pageToken=" + token : ""}`);
    for (const d of r?.documents ?? []) {
      const f = d.fields ?? {};
      if ((fsVal(f.list) ?? "shopping") !== "shopping") continue;
      out.push({ id: d.name.split("/").pop(), name: fsVal(f.name) ?? "", cat: fsVal(f.cat) ?? "other", qty: fsVal(f.qty) ?? "", done: !!fsVal(f.done), by: fsVal(f.by) ?? "" });
    }
    token = r?.nextPageToken ?? "";
  } while (token);
  return out;
}
// Telegram lets bots react only with a fixed emoji set, so categories map to the closest allowed one.
const CAT_REACTION: Record<string, string> = { veg: "🍓", dairy: "👌", bread: "👌", meat: "🌭", spreads: "👌", canned: "👌", dry: "👌", baking: "👌", breakfast: "👌", frozen: "☃", drinks: "🍾", snacks: "🎉", clean: "🆒", care: "💊", baby: "😇", other: "✍" };
function addQty(a: string, b: string) {
  const p = (q: string) => { const m = String(q || "1").trim().match(/^(\d+(?:\.\d+)?)\s*(.*)$/); return m ? { n: Number(m[1]), u: m[2] } : null; };
  const x = p(a), y = p(b);
  if (x && y && x.u === y.u) { const s = x.n + y.n; return (Number.isInteger(s) ? String(s) : s.toFixed(1)) + (x.u ? " " + x.u : ""); }
  return [a || "1", b || "1"].join(" + ");
}
const catalogId = (name: string) => "c_" + String(name).trim().replace(/[\/\s.]+/g, "_").slice(0, 80);
const matchAny =(it: FsItem, names: string[]) => names.some((n) => n && (it.name.includes(n.trim()) || n.trim().includes(it.name)));
async function shopping(name: string, a: any) {
  const c = familyCfg();
  const link = c.LIST_URL + (a?.by ? "?by=" + encodeURIComponent(clean(a.by, 40)) : "") + "#" + c.FAMILY_KEY;
  if (name === "shopping_add") {
    const list: any[] = Array.isArray(a?.items) ? a.items : [];
    const existing = await shopItems();
    const added: string[] = [], merged: string[] = [], cats = new Set<string>();
    for (const it of list.slice(0, 40)) {
      const n = clean(it?.name, 80).trim().replace(/\s+/g, " "); if (!n) continue;
      const cat = CAT_IDS.includes(it.cat) ? it.cat : "other"; cats.add(cat);
      const q = clean(it.qty, 20).trim();
      const ex = existing.find((e) => !e.done && e.name.trim() === n);
      if (ex) {
        const nq = addQty(ex.qty, q);
        await fsReq(`/items/${ex.id}`, { method: "PATCH", body: JSON.stringify({ fields: toFs({ qty: nq, ts: Date.now() }) }) }, "&updateMask.fieldPaths=qty&updateMask.fieldPaths=ts");
        merged.push(`${n}: ${ex.qty || "1"} + ${q || "1"} = ${nq}`);
      } else {
        await fsReq("/items", { method: "POST", body: JSON.stringify({ fields: toFs({ name: n, cat, list: "shopping", qty: q && q !== "1" ? q : "", done: false, by: clean(a?.by, 40), ts: Date.now(), doneAt: 0 }) }) });
        added.push(n + (q ? ` × ${q}` : ""));
      }
      // remember the product in the family catalog (shown in the page's "הוספה מהמאגר")
      await fsReq(`/items/${encodeURIComponent(catalogId(n))}`, { method: "PATCH", body: JSON.stringify({ fields: toFs({ name: n, cat, list: "catalog", qty: "", done: false, by: "", ts: Date.now(), doneAt: 0 }) }) }).catch(() => {});
    }
    const reaction = cats.size === 1 ? CAT_REACTION[[...cats][0]] : "✍";
    return text(`reaction: ${reaction}\nנוספו: ${added.join(", ") || "—"}${merged.length ? `\nאוחדו כמויות: ${merged.join("; ")}` : ""}`);
  }
  if (name === "shopping_remove" || name === "shopping_mark") {
    const names: string[] = (a?.names ?? []).map((s: any) => clean(s, 80));
    const hit = (await shopItems()).filter((i) => matchAny(i, names));
    if (!hit.length) return text(`לא מצאתי ברשימה: ${names.join(", ")}`);
    for (const i of hit) {
      if (name === "shopping_remove") await fsReq(`/items/${i.id}`, { method: "DELETE" });
      else await fsReq(`/items/${i.id}`, { method: "PATCH", body: JSON.stringify({ fields: toFs({ done: !!a?.done, doneAt: a?.done ? Date.now() : 0 }) }) }, "&updateMask.fieldPaths=done&updateMask.fieldPaths=doneAt");
    }
    return text(`${name === "shopping_remove" ? "הוסרו" : a?.done ? "סומנו כנקנו" : "סומנו כלא נקנו"}: ${hit.map((i) => i.name).join(", ")}`);
  }
  if (name === "shopping_finish") {
    const done = (await shopItems()).filter((i) => i.done);
    for (const i of done) await fsReq(`/items/${i.id}`, { method: "DELETE" });
    return text(`הוסרו ${done.length} פריטים שנקנו. נשארו ${(await shopItems()).length} לקנייה הבאה.`);
  }
  // shopping_list
  const items = await shopItems();
  if (!items.length) return text(`הרשימה ריקה.\nקישור: ${link}`);
  const lines: string[] = [];
  for (const cat of CAT_IDS) {
    const rows = items.filter((i) => (CAT_IDS.includes(i.cat) ? i.cat : "other") === cat);
    if (!rows.length) continue;
    lines.push(CAT_NAMES[cat]);
    for (const i of rows) lines.push(`${i.done ? "✅" : "☐"} ${i.name}${i.qty ? " × " + i.qty : ""}`);
  }
  return text(`${lines.join("\n")}\n\nפתוחים: ${items.filter((i) => !i.done).length} מתוך ${items.length}\nקישור לסימון בזמן הקנייה: ${link}`);
}

async function callTool(name: string, args: any) {
  if (SHOP_TOOLS.some((t) => t.name === name)) {
    try { return await shopping(name, args ?? {}); } catch (e: any) { return text(String(e?.message ?? e), true); }
  }
  if (RECIPE_TOOLS.some((t) => t.name === name)) {
    try { return text(await recipeTool(name, args ?? {}, { fsReq, cfg: familyCfg, shopCats: CAT_IDS })); } catch (e: any) { return text(String(e?.message ?? e), true); }
  }
  if (DAF_TOOLS.some((t) => t.name === name)) {
    try { return text(await dafTool(name, args ?? {})); } catch (e: any) { return text(String(e?.message ?? e), true); }
  }
  if (name === TRANSCRIBE.name) return transcribe(String(args?.path ?? args?.file_path ?? args?.file ?? ""));
  if (name === WEATHER.name) {
    try { return await weather(String(args?.place ?? args?.location ?? args?.city ?? ""), args?.days); }
    catch (e: any) { return text(`שירות מזג האוויר לא זמין: ${e?.message ?? e}`, true); }
  }
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`unknown tool ${name}`);
  const base = webhookUrl();
  if (!base) return text(`הטלפון עוד לא מחובר. חסר PHONE_WEBHOOK_URL בקובץ ${CONFIG}. הרץ את set-phone-webhook.ps1.`, true);
  const params = new URLSearchParams(tool.build(args ?? {}));
  const url = base + (base.includes("?") ? "&" : "?") + params.toString();
  try {
    const res = await fetch(url, { method: "GET", signal: AbortSignal.timeout(15000) });
    if (!res.ok) return text(`הטלפון לא קיבל את הפקודה (HTTP ${res.status}).`, true);
    return text(`נשלח לטלפון: ${params.get("action")} ${params.get("p1") ?? ""}`.trim());
  } catch (e: any) {
    return text(`שגיאה בשליחה לטלפון: ${e?.message ?? e}`, true);
  }
}

const text = (t: string, isError = false) => ({ content: [{ type: "text", text: t }], isError });

// --- minimal MCP over stdio (newline-delimited JSON-RPC) ---
function send(msg: any) { process.stdout.write(JSON.stringify(msg) + "\n"); }

async function handle(msg: any) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notification
  try {
    if (method === "initialize") {
      return send({ jsonrpc: "2.0", id, result: { protocolVersion: params?.protocolVersion ?? "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "pocket-phone", version: "0.1.0" } } });
    }
    if (method === "tools/list") {
      return send({ jsonrpc: "2.0", id, result: { tools: [...TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })), TRANSCRIBE, WEATHER, ...SHOP_TOOLS, ...RECIPE_TOOLS, ...DAF_TOOLS] } });
    }
    if (method === "tools/call") {
      return send({ jsonrpc: "2.0", id, result: await callTool(params?.name, params?.arguments) });
    }
    if (method === "ping") return send({ jsonrpc: "2.0", id, result: {} });
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (e: any) {
    send({ jsonrpc: "2.0", id, result: text(String(e?.message ?? e), true) });
  }
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (line) { try { pending++; handle(JSON.parse(line)).finally(() => { pending--; if (ended && !pending) process.exit(0); }); } catch { pending--; } }
  }
});
let pending = 0, ended = false;
process.stdin.on("end", () => { ended = true; if (!pending) process.exit(0); });
