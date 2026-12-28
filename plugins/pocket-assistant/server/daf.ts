// Daf Yomi tools: mark pages in the owner's progress on the daf-yomi-app site, through Firestore REST
// with a Service Account (the site's rules are not changed). No dependencies.
// Key:    ~/.claude/pocket-assistant/daf-yomi-sa.json  (Firebase console → Project settings → Service accounts)
// Config: ~/.claude/pocket-assistant/daf.env           DAF_UID=<the owner's uid>, written by: bun daf.ts setup <email>
// Data format (from the site's store.js, do not change): users/{uid}/progress/{masechet}_{daf}
//   → { masechet, daf, status: "learned" | "skipped", timestamp, note?, noteUpdated? }
import { existsSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { createSign } from "crypto";

const DIR = join(homedir(), ".claude", "pocket-assistant");
const KEY_FILE = process.env.DAF_KEY ?? join(DIR, "daf-yomi-sa.json");
const ENV_FILE = join(DIR, "daf.env");

// ---------- schedule (copied from the site's schedule.js and gemaraRenderer.js) ----------
type M = { name: string; first: number; last: number };
export const MASECHTOT: M[] = [
  ["ברכות", 2, 64], ["שבת", 2, 157], ["עירובין", 2, 105], ["פסחים", 2, 121], ["שקלים", 2, 22], ["יומא", 2, 88],
  ["סוכה", 2, 56], ["ביצה", 2, 40], ["ראש השנה", 2, 35], ["תענית", 2, 31], ["מגילה", 2, 32], ["מועד קטן", 2, 29],
  ["חגיגה", 2, 27], ["יבמות", 2, 122], ["כתובות", 2, 112], ["נדרים", 2, 91], ["נזיר", 2, 66], ["סוטה", 2, 49],
  ["גיטין", 2, 90], ["קידושין", 2, 82], ["בבא קמא", 2, 119], ["בבא מציעא", 2, 119], ["בבא בתרא", 2, 176],
  ["סנהדרין", 2, 113], ["מכות", 2, 24], ["שבועות", 2, 49], ["עבודה זרה", 2, 76], ["הוריות", 2, 14],
  ["זבחים", 2, 120], ["מנחות", 2, 110], ["חולין", 2, 142], ["בכורות", 2, 61], ["ערכין", 2, 34], ["תמורה", 2, 34],
  ["כריתות", 2, 28], ["מעילה", 2, 22], ["קינים", 23, 25], ["תמיד", 26, 33], ["מידות", 34, 37], ["נדה", 2, 73],
].map(([name, first, last]) => ({ name: name as string, first: first as number, last: last as number }));

const UNITS = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז", "ח", "ט"];
const TENS = ["", "י", "כ", "ל", "מ", "נ", "ס", "ע", "פ", "צ"];
const HUNDREDS = ["", "ק", "ר", "ש", "ת"];
const SPECIAL: Record<number, string> = { 15: "טו", 16: "טז", 115: "קטו", 116: "קטז" };
/** The page as the site stores it, e.g. 2 → "ב׳", 115 → "קטו׳". */
export function dafStr(n: number): string {
  if (SPECIAL[n]) return SPECIAL[n] + "׳";
  return HUNDREDS[Math.floor(n / 100)] + TENS[Math.floor((n % 100) / 10)] + UNITS[n % 10] + "׳";
}

const count = (m: M) => m.last - m.first + 1;
const CYCLE_DAYS = MASECHTOT.reduce((s, m) => s + count(m), 0);
const DAY = 86_400_000;
/** Today's daf, by the date in Israel (the site uses the device's local date). */
export function dafYomiFor(now = new Date()): { masechet: string; num: number } {
  const [y, mo, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(now).split("-").map(Number);
  let idx = ((Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(2020, 0, 5)) / DAY) % CYCLE_DAYS) + CYCLE_DAYS) % CYCLE_DAYS;
  for (const m of MASECHTOT) { if (idx < count(m)) return { masechet: m.name, num: m.first + idx }; idx -= count(m); }
  throw new Error("schedule overflow");
}

// ---------- parsing what the user wrote ----------
const LETTER: Record<string, number> = Object.fromEntries([
  ...UNITS.slice(1).map((c, i) => [c, i + 1]), ...TENS.slice(1).map((c, i) => [c, (i + 1) * 10]), ...HUNDREDS.slice(1).map((c, i) => [c, (i + 1) * 100]),
  ["ך", 20], ["ם", 40], ["ן", 50], ["ף", 80], ["ץ", 90],
]);
/** "ב", "ב׳", "ב'", "קטו", "12" → page number. */
export function parseDaf(v: unknown): number {
  const s = String(v ?? "").replace(/דף|עמוד|[׳״'"`\s.:]/g, "");
  const d = s.match(/^(\d+)[אב]?$/);
  if (d) return Number(d[1]);
  if (!s || [...s].some((c) => !LETTER[c])) throw new Error(`לא הבנתי את הדף "${v}"`);
  return [...s].reduce((n, c) => n + LETTER[c], 0);
}
const norm = (s: string) => s.replace(/[\s\-־"'׳״]/g, "").replace(/יי/g, "י").replace(/וו/g, "ו");
export function findMasechet(v: unknown): M {
  const w = norm(String(v ?? ""));
  if (!w) throw new Error("חסר שם מסכת");
  const exact = MASECHTOT.filter((m) => norm(m.name) === w);
  if (exact.length) return exact[0];
  const hits = MASECHTOT.filter((m) => norm(m.name).includes(w) || w.includes(norm(m.name)));
  if (hits.length === 1) return hits[0];
  throw new Error(hits.length ? `איזו מסכת? ${hits.map((m) => m.name).join(" / ")}` : `לא מצאתי מסכת "${v}"`);
}

// ---------- Firestore REST with the Service Account ----------
type Key = { project_id: string; client_email: string; private_key: string };
let key: Key | null = null, token: { v: string; exp: number } | null = null;
function loadKey(): Key {
  if (key) return key;
  try { key = JSON.parse(readFileSync(KEY_FILE, "utf8")); } catch { throw new Error(`מפתח הגישה לאתר הדף היומי לא נמצא (${KEY_FILE}).`); }
  if (!key?.project_id || !key.client_email || !key.private_key) throw new Error("מפתח הגישה לאתר הדף היומי לא תקין.");
  return key;
}
const b64 = (s: string) => Buffer.from(s).toString("base64url");
async function accessToken(scope = "https://www.googleapis.com/auth/datastore"): Promise<string> {
  if (process.env.DAF_FAKE_TOKEN) return process.env.DAF_FAKE_TOKEN;
  if (token && token.exp > Date.now() + 60_000 && scope.endsWith("datastore")) return token.v;
  const k = loadKey(), now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64(JSON.stringify({ iss: k.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const sig = createSign("RSA-SHA256").update(`${head}.${claim}`).sign(k.private_key).toString("base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${head}.${claim}.${sig}`, signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error("ההתחברות לאתר הדף היומי נכשלה. ייתכן שהמפתח בוטל.");
  const j: any = await r.json();
  if (scope.endsWith("datastore")) token = { v: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}
const project = () => process.env.DAF_PROJECT ?? loadKey().project_id;
const BASE = () => process.env.DAF_FIRESTORE_URL ?? "https://firestore.googleapis.com/v1";
const docsRoot = () => `projects/${project()}/databases/(default)/documents`;
async function api(method: string, path: string, body?: unknown): Promise<any> {
  const r = await fetch(`${BASE()}/${path}`, {
    method, headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`אתר הדף היומי החזיר שגיאה (HTTP ${r.status}).`);
  return r.json();
}

function uid(): string {
  if (process.env.DAF_UID) return process.env.DAF_UID;
  try { const m = readFileSync(ENV_FILE, "utf8").match(/^DAF_UID=(\S+)/m); if (m) return m[1]; } catch {}
  throw new Error(`חסר DAF_UID בקובץ ${ENV_FILE}. הרץ פעם אחת: bun daf.ts setup <המייל שמתחבר לאתר>`);
}

type Entry = { masechet: string; daf: string; status?: string; timestamp?: string; note?: string };
const progressPath = () => `${docsRoot()}/users/${uid()}/progress`;
const enc = (id: string) => encodeURIComponent(id);
export async function progress(): Promise<Entry[]> {
  const out: Entry[] = [];
  let pageToken = "";
  do {
    const j = await api("GET", `${progressPath()}?pageSize=300${pageToken ? `&pageToken=${enc(pageToken)}` : ""}`);
    for (const d of j.documents ?? []) out.push(Object.fromEntries(Object.entries(d.fields ?? {}).map(([k, v]: any) => [k, v.stringValue])) as Entry);
    pageToken = j.nextPageToken ?? "";
  } while (pageToken);
  return out;
}

/** Same rules as the site's applyStatus: set merges masechet/daf/status/timestamp; clearing keeps a note. */
export function writesFor(masechet: string, dafs: string[], status: "learned" | "skipped" | "clear", existing: Entry[], timestamp: string, root: string) {
  return dafs.map((daf) => {
    const name = `${root}/${masechet}_${daf}`;
    if (status !== "clear")
      return { update: { name, fields: { masechet: { stringValue: masechet }, daf: { stringValue: daf }, status: { stringValue: status }, timestamp: { stringValue: timestamp } } }, updateMask: { fieldPaths: ["masechet", "daf", "status", "timestamp"] } };
    const prev = existing.find((e) => e.masechet === masechet && e.daf === daf);
    if (prev?.note) return { update: { name }, updateMask: { fieldPaths: ["status", "timestamp"] } };
    return { delete: name };
  });
}

// ---------- tools ----------
export const DAF_TOOLS = [
  {
    name: "daf_mark",
    description: "Mark Daf Yomi pages on the owner's daf-yomi-app progress: learned, skipped, or clear (removes the mark, keeps a note). With no masechet and no page it marks today's daf. A range (from..to) marks every page in it. Owner only. The result starts with 'reaction: <emoji>': react with it on the owner's message instead of a text reply.",
    inputSchema: { type: "object", properties: { masechet: { type: "string", description: "e.g. תמורה. Omit for today's masechet" }, from: { type: "string", description: "page in Hebrew letters or digits, e.g. ב" }, to: { type: "string", description: "last page of a range, e.g. ד" }, status: { type: "string", enum: ["learned", "skipped", "clear"] } }, required: ["status"] },
  },
  {
    name: "daf_progress",
    description: "How far the owner is in a masechet on daf-yomi-app: pages learned, skipped, and the next page to learn. Omit masechet for today's.",
    inputSchema: { type: "object", properties: { masechet: { type: "string" } } },
  },
];

export async function dafTool(name: string, a: any): Promise<string> {
  const today = dafYomiFor();
  if (name === "daf_mark") {
    const status = a.status;
    if (!["learned", "skipped", "clear"].includes(status)) throw new Error("status must be learned, skipped or clear");
    const m = a.masechet ? findMasechet(a.masechet) : MASECHTOT.find((x) => x.name === today.masechet)!;
    if (!a.masechet && a.from === undefined && a.to !== undefined) throw new Error("חסר הדף הראשון");
    const from = a.from === undefined || a.from === "" ? (a.masechet ? NaN : today.num) : parseDaf(a.from);
    if (Number.isNaN(from)) throw new Error(`באיזה דף ב${m.name}?`);
    const to = a.to === undefined || a.to === "" ? from : parseDaf(a.to);
    if (from < m.first || to > m.last || to < from) throw new Error(`ב${m.name} יש דפים ${dafStr(m.first)} עד ${dafStr(m.last)}`);
    if (to - from > 60) throw new Error("יותר מדי דפים בבת אחת (עד 60)");
    const dafs = Array.from({ length: to - from + 1 }, (_, i) => dafStr(from + i));
    const existing = status === "clear" ? await progress() : [];
    await api("POST", `${docsRoot()}:commit`, { writes: writesFor(m.name, dafs, status, existing, new Date().toISOString(), progressPath()) });
    const what = { learned: "נלמד", skipped: "דולג", clear: "הסימון בוטל" }[status as "learned"];
    return `reaction: 👌\n${m.name} ${dafs.length > 1 ? `${dafs[0]}–${dafs.at(-1)} (${dafs.length} דפים)` : dafs[0]}: ${what}`;
  }
  if (name === "daf_progress") {
    const m = a.masechet ? findMasechet(a.masechet) : MASECHTOT.find((x) => x.name === today.masechet)!;
    const mine = (await progress()).filter((e) => e.masechet === m.name && e.status);
    const learned = mine.filter((e) => e.status === "learned").length, skipped = mine.filter((e) => e.status === "skipped").length;
    let next = "";
    for (let n = m.first; n <= m.last; n++) if (!mine.some((e) => e.daf === dafStr(n))) { next = dafStr(n); break; }
    const t = today.masechet === m.name ? `\nהדף היומי היום: ${dafStr(today.num)}` : "";
    return `${m.name}: נלמדו ${learned} מתוך ${count(m)}${skipped ? `, דולגו ${skipped}` : ""}. ${next ? `הדף הבא: ${next}` : "המסכת הושלמה 🎉"}${t}`;
  }
  throw new Error(`unknown tool ${name}`);
}

// One-time setup: find the owner's uid by the e-mail they sign in with, and save it in daf.env.
if (import.meta.main && process.argv[2] === "setup") {
  const email = process.argv[3];
  if (!email) { console.error("usage: bun daf.ts setup <email>"); process.exit(1); }
  const t = await accessToken("https://www.googleapis.com/auth/cloud-platform");
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${project()}/accounts:lookup`, {
    method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify({ email: [email] }),
  });
  const j: any = await r.json();
  const id = j.users?.[0]?.localId;
  if (!id) { console.error(r.ok ? "לא נמצא משתמש עם המייל הזה באתר הדף היומי." : `שגיאה (HTTP ${r.status})`); process.exit(1); }
  const keep = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("DAF_UID=")) : [];
  writeFileSync(ENV_FILE, [...keep, `DAF_UID=${id}`].join("\n") + "\n");
  console.log("נשמר: DAF_UID ב-daf.env");
}
