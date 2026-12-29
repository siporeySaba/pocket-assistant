// Daily Daf Yomi study summary: pulls today's daf from Sefaria (Gemara, Rashi, Tosafot, other commentaries,
// the halachic sources it links to and their commentaries), asks Claude to write a Hebrew study summary from those
// texts only, checks every citation against the fetched text, and saves one JSON file per daf in docs/daf/data/.
// The page docs/daf/index.html renders it; the morning briefing links to it.
//
// Usage: bun daf-summary.ts [--date YYYY-MM-DD] [--force] [--push] [--sources-only]
//   --push          commit and push only the new data files (skipped when the branch already has unpushed commits)
//   --sources-only  fetch and save the sources, do not call Claude
// Claude runs in its own folder (~/.claude/pocket-assistant/daf-summary-work), never in the bot's folder:
// a claude started there would open a second Telegram listener.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join, resolve } from "path";
import { dafStr, dafYomiFor } from "../server/daf";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT = join(ROOT, "docs", "daf", "data");
const WORK = join(homedir(), ".claude", "pocket-assistant", "daf-summary-work");
const CLAUDE = process.env.CLAUDE_BIN ?? join(homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
const SITE = "https://siporeysaba.github.io/pocket-assistant/daf/";

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const flag = (n: string) => process.argv.includes(n);

// Sefaria's names for the masechtot, in the order of daf.ts.
const EN: Record<string, string> = {
  "ברכות": "Berakhot", "שבת": "Shabbat", "עירובין": "Eruvin", "פסחים": "Pesachim", "שקלים": "Shekalim", "יומא": "Yoma",
  "סוכה": "Sukkah", "ביצה": "Beitzah", "ראש השנה": "Rosh Hashanah", "תענית": "Taanit", "מגילה": "Megillah", "מועד קטן": "Moed Katan",
  "חגיגה": "Chagigah", "יבמות": "Yevamot", "כתובות": "Ketubot", "נדרים": "Nedarim", "נזיר": "Nazir", "סוטה": "Sotah",
  "גיטין": "Gittin", "קידושין": "Kiddushin", "בבא קמא": "Bava Kamma", "בבא מציעא": "Bava Metzia", "בבא בתרא": "Bava Batra",
  "סנהדרין": "Sanhedrin", "מכות": "Makkot", "שבועות": "Shevuot", "עבודה זרה": "Avodah Zarah", "הוריות": "Horayot",
  "זבחים": "Zevachim", "מנחות": "Menachot", "חולין": "Chullin", "בכורות": "Bekhorot", "ערכין": "Arakhin", "תמורה": "Temurah",
  "כריתות": "Keritot", "מעילה": "Meilah", "קינים": "Kinnim", "תמיד": "Tamid", "מידות": "Middot", "נדה": "Niddah",
};

// ---------- Sefaria ----------
export const sefariaUrl = (ref: string) =>
  "https://www.sefaria.org/" + encodeURIComponent(ref.replace(/ (?=[\d])/, ".").replace(/:/g, ".").replace(/ /g, "_")).replace(/%2C/g, ",") + "?lang=he";

async function get(path: string): Promise<any> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`https://www.sefaria.org/api/${path}`, { signal: AbortSignal.timeout(30_000), headers: { "User-Agent": "daf-summary/1.0" } });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`Sefaria HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (i >= 2) throw e; await Bun.sleep(2000 * (i + 1)); }
  }
}
const clean = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
async function text(ref: string): Promise<{ he: string; text: any } | null> {
  const j = await get(`v3/texts/${encodeURIComponent(ref)}?version=hebrew&return_format=text_only`);
  const v = j?.versions?.[0];
  return v ? { he: j.heRef ?? ref, text: v.text } : null;
}
const flat = (t: any): string => (Array.isArray(t) ? t.map(flat).filter(Boolean).join(" ") : clean(String(t ?? "")));

export type Source = { ref: string; he: string; kind: string; text: string };
const AMUD = { a: "ע״א", b: "ע״ב" } as const;

export async function fetchSources(en: string, masechet: string, num: number): Promise<Source[]> {
  const out: Source[] = [];
  const seen = new Set<string>();
  const add = (s: Source) => { if (s.text && !seen.has(s.ref)) { seen.add(s.ref); out.push(s); } };
  const links: any[] = [];
  for (const a of ["a", "b"] as const) {
    const amud = `${en} ${num}${a}`, amudHe = `${masechet} ${dafStr(num)} ${AMUD[a]}`;
    const g = await text(amud);
    if (!g) continue;
    (g.text as string[]).forEach((t, i) => add({ ref: `${amud}:${i + 1}`, he: `${amudHe}`, kind: "גמרא", text: clean(t) }));
    for (const [name, he] of [["Rashi", "רש״י"], ["Tosafot", "תוספות"]]) {
      const c = await text(`${name} on ${amud}`);
      (c?.text ?? []).forEach((seg: string[], i: number) => (seg ?? []).forEach((t, k) => {
        const s = clean(t);
        add({ ref: `${name} on ${amud}:${i + 1}:${k + 1}`, he: `${he}, ${amudHe}, ד״ה ${s.split(/ - |\. /)[0].slice(0, 40)}`, kind: he, text: s });
      }));
    }
    links.push(...((await get(`links/${encodeURIComponent(amud)}?with_text=0`)) ?? []));
  }
  if (!out.length) throw new Error(`Sefaria has no text for ${en} ${num}`);

  // Other commentaries on the daf (Rishonim and Acharonim) and the halachic sources it links to.
  const skip = /^(Rashi|Tosafot|Steinsaltz)$/;
  // At most `per` from one book, so one commentator does not fill the whole quota.
  const pick = (pred: (l: any) => boolean, max: number, per = max) => {
    const res: any[] = [], refs = new Set<string>(), books: Record<string, number> = {};
    for (const l of links) {
      const b = l.collectiveTitle?.en ?? l.index_title;
      if (!pred(l) || refs.has(l.ref) || res.length >= max || (books[b] ?? 0) >= per) continue;
      refs.add(l.ref); books[b] = (books[b] ?? 0) + 1; res.push(l);
    }
    return res;
  };
  const commentary = pick((l) => l.category === "Commentary" && !skip.test(l.collectiveTitle?.en ?? ""), 30, 8);
  const halakhah = pick((l) => l.category === "Halakhah", 12);
  const responsa = pick((l) => l.category === "Responsa", 5);
  const steinsaltz = pick((l) => l.collectiveTitle?.en === "Steinsaltz", 60);
  const limit = (s: string, n: number) => (s.length > n ? s.slice(0, n) + " …" : s);

  for (const l of steinsaltz) { const t = await text(l.ref); if (t) add({ ref: l.ref, he: t.he, kind: "ביאור שטיינזלץ", text: limit(flat(t.text), 1500) }); }
  for (const l of commentary) { const t = await text(l.ref); if (t) add({ ref: l.ref, he: t.he, kind: "מפרשים על הדף", text: limit(flat(t.text), 1500) }); }
  for (const l of halakhah) {
    const t = await text(l.ref);
    if (!t) continue;
    add({ ref: l.ref, he: t.he, kind: /Shulchan Arukh/.test(l.ref) ? "שולחן ערוך" : /^Tur/.test(l.ref) ? "טור" : /Mishneh Torah/.test(l.ref) ? "רמב״ם" : "הלכה", text: limit(flat(t.text), 2500) });
    // Commentaries on that halacha (Kessef Mishneh, Ra'avad, Mishnah Berurah, Shach, Beit Yosef ...).
    const hl = ((await get(`links/${encodeURIComponent(l.ref)}?with_text=0`)) ?? []).filter((x: any) => x.category === "Commentary" && !/Steinsaltz/.test(x.collectiveTitle?.en ?? ""));
    const done = new Set<string>();
    for (const x of hl) {
      if (done.size >= 5 || done.has(x.ref)) continue;
      done.add(x.ref);
      const c = await text(x.ref);
      if (c) add({ ref: x.ref, he: c.he, kind: "נושאי כלים", text: limit(flat(c.text), 1500) });
    }
  }
  for (const l of responsa) { const t = await text(l.ref); if (t) add({ ref: l.ref, he: t.he, kind: "שו״ת", text: limit(flat(t.text), 1800) }); }
  return out;
}

// ---------- checking citations ----------
const norm = (s: string) => s.replace(/[\u0591-\u05C7]/g, "").replace(/[^\u05D0-\u05EA0-9 ]/g, " ").replace(/\s+/g, " ").trim();
type Cite = { ref: string; quote?: string };
export function checkCite(c: Cite, by: Map<string, Source>) {
  const s = by.get(c?.ref);
  if (!s) return null;
  const q = c.quote && norm(s.text).includes(norm(c.quote)) && norm(c.quote).length >= 4 ? c.quote.trim() : undefined;
  return { ref: s.ref, label: s.he, kind: s.kind, url: sefariaUrl(s.ref), quote: q, quoteChecked: !!q, quoteDropped: !!c.quote && !q };
}

// ---------- Claude ----------
const PROMPT = (masechet: string, d: string, srcs: Source[]) => `אתה מכין ללומד דף יומי מתקדם סיכום הכנה לדף ${masechet} ${d}, בעברית, לקריאה של כ-7 דקות (כ-1200 עד 1500 מילים בסך הכול).
המטרה: להבין את הדף לפני הלימוד, ולפתוח פתח ללימוד הלכה לעומק.

כללים מחייבים:
- כתוב רק על סמך המקורות שלמטה. אל תצטט ואל תזכיר מקור שלא מופיע ברשימה. אם אין במקורות שולחן ערוך או אחרונים לנושא, כתוב זאת במפורש, ואל תמציא.
- כל ציטוט הוא אובייקט {"ref","quote"}: ref הוא בדיוק אחד מה-ref שבסוגריים המרובעים למטה. quote הוא 3 עד 10 מילים רצופות שמועתקות בדיוק מהטקסט של אותו ref (בלי שינוי כתיב).
- הסבר מושגים במילים פשוטות, למי שמכיר לימוד גמרא אבל לא את הנושא הזה. בלי ארמית לא מתורגמת.
- אל תכריע הלכה למעשה. בפרק "הלכה" תאר מה כתבו הפוסקים, וציין שזה לעיון.

החזר JSON בלבד, בלי טקסט לפניו או אחריו, במבנה הזה:
{
 "title": "כותרת קצרה לנושא הדף",
 "topics": ["3 עד 5 נושאים עיקריים, כל אחד עד 6 מילים"],
 "overview": "2 עד 3 משפטים: על מה הדף, ואיך הוא ממשיך את מה שלפניו",
 "sugyot": [
  {"title": "שם הסוגיה", "where": "למשל: ט׳ ע״א", "summary": "הסבר הסוגיה במהלך שלה: השאלה, השיטות, ההכרעה או התיקו. 80 עד 160 מילים",
   "concepts": [{"term": "מושג", "meaning": "הסבר קצר"}], "sources": [{"ref": "...", "quote": "..."}]}
 ],
 "spotlight": {
  "sugya": "הסוגיה שנבחרה להעמקה (העדף סוגיה שיש לה המשך בהלכה במקורות שלמטה)",
  "why": "משפט: למה דווקא היא",
  "layers": [
   {"level": "גמרא|ראשונים|רמב״ם ופוסקים|שולחן ערוך|אחרונים", "name": "שם המקור או המפרש", "text": "מה הוא אומר ומה החידוש, 40 עד 90 מילים", "cite": {"ref": "...", "quote": "..."}}
  ],
  "question": "שאלה אחת לחשוב עליה בזמן הלימוד"
 }
}
בין 3 ל-6 סוגיות. ב-spotlight בין 4 ל-7 שכבות, לפי הסדר: גמרא, ראשונים, רמב״ם ופוסקים, שולחן ערוך (רק אם יש במקורות), אחרונים.

המקורות (ref בסוגריים מרובעים, אחריו הכותרת בעברית והטקסט):
${srcs.map((s) => `[${s.ref}] (${s.kind}: ${s.he}) ${s.text}`).join("\n")}
`;

async function askClaude(prompt: string): Promise<{ data: any; model?: string; cost?: number }> {
  mkdirSync(WORK, { recursive: true });
  if (resolve(WORK).toLowerCase().includes("pocket-assistant-home")) throw new Error("refusing to run claude in the bot folder");
  const args = [CLAUDE, "-p", "--output-format", "json", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"];
  if (process.env.DAF_MODEL) args.push("--model", process.env.DAF_MODEL);
  const p = Bun.spawn(args, { cwd: WORK, stdin: new Blob([prompt]), stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => p.kill(), 15 * 60_000);
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  clearTimeout(timer);
  if ((await p.exited) !== 0) throw new Error(`claude exited ${p.exitCode}: ${(err || out).slice(0, 300)}`);
  const j = JSON.parse(out);
  if (j.is_error) throw new Error(`claude error: ${String(j.result).slice(0, 300)}`);
  const r = String(j.result ?? "");
  const data = JSON.parse(r.slice(r.indexOf("{"), r.lastIndexOf("}") + 1));
  return { data, model: Object.keys(j.modelUsage ?? {})[0], cost: j.total_cost_usd };
}

// ---------- build the file ----------
export function build(raw: any, by: Map<string, Source>) {
  const stats = { cites: 0, kept: 0, dropped: 0, quotesChecked: 0, quotesDropped: 0 };
  const cite = (c: Cite) => {
    stats.cites++;
    const r = checkCite(c, by);
    if (!r) { stats.dropped++; return null; }
    stats.kept++; if (r.quoteChecked) stats.quotesChecked++; if (r.quoteDropped) stats.quotesDropped++;
    const { quoteDropped, ...rest } = r;
    return rest;
  };
  const str = (v: any) => (typeof v === "string" ? v.trim() : "");
  return {
    summary: {
      title: str(raw.title),
      topics: (raw.topics ?? []).map(str).filter(Boolean).slice(0, 6),
      overview: str(raw.overview),
      sugyot: (raw.sugyot ?? []).map((s: any) => ({
        title: str(s.title), where: str(s.where), summary: str(s.summary),
        concepts: (s.concepts ?? []).map((c: any) => ({ term: str(c.term), meaning: str(c.meaning) })).filter((c: any) => c.term),
        sources: (s.sources ?? []).map(cite).filter(Boolean),
      })),
      spotlight: raw.spotlight && {
        sugya: str(raw.spotlight.sugya), why: str(raw.spotlight.why), question: str(raw.spotlight.question),
        layers: (raw.spotlight.layers ?? []).map((l: any) => ({ level: str(l.level), name: str(l.name), text: str(l.text), cite: l.cite ? cite(l.cite) : null })),
      },
    },
    check: stats,
  };
}

async function git(...a: string[]) {
  const p = Bun.spawn(["git", ...a], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [o, e] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  if ((await p.exited) !== 0) throw new Error(`git ${a[0]}: ${(e || o).trim().slice(0, 200)}`);
  return o;
}

async function generate(date: string): Promise<string | null> {
  const { masechet, num } = dafYomiFor(new Date(`${date}T09:00:00+02:00`));
  const en = EN[masechet];
  const id = `${en.replace(/ /g, "_")}-${num}`;
  const file = join(OUT, `${id}.json`);
  const log = (m: string) => console.log(`${new Date().toISOString()} ${date} ${id}: ${m}`);
  mkdirSync(OUT, { recursive: true });

  if (existsSync(file) && !flag("--force") && !flag("--sources-only")) log("already exists");
  else {
    const srcs = await fetchSources(en, masechet, num);
    const by = new Map(srcs.map((s) => [s.ref, s]));
    log(`${srcs.length} sources, ${srcs.reduce((n, s) => n + s.text.length, 0)} chars`);
    mkdirSync(WORK, { recursive: true });
    writeFileSync(join(WORK, `${id}.sources.json`), JSON.stringify(srcs, null, 1));
    if (flag("--sources-only")) return null;
    const t0 = Date.now();
    const ans = await askClaude(PROMPT(masechet, dafStr(num), srcs));
    writeFileSync(join(WORK, `${id}.raw.json`), JSON.stringify(ans.data, null, 1));
    const { summary, check } = build(ans.data, by);
    if (!summary.topics.length || !summary.sugyot.length) throw new Error("summary came back empty");
    const doc = {
      id, masechet, daf: num, dafHe: dafStr(num), date, ref: `${en} ${num}`, url: `${SITE}?d=${id}`, sefaria: sefariaUrl(`${en} ${num}a`),
      generatedAt: new Date().toISOString(), generator: { model: ans.model, seconds: Math.round((Date.now() - t0) / 1000) },
      sourcesCount: srcs.length, check, ...summary,
    };
    writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
    log(`written (${check.kept}/${check.cites} citations kept, ${check.quotesChecked} quotes checked${ans.cost ? `, $${ans.cost.toFixed(2)}` : ""})`);
  }

  // The list of summaries, newest first, for the page and the briefing.
  const idxFile = join(OUT, "index.json");
  const idx: any[] = existsSync(idxFile) ? JSON.parse(readFileSync(idxFile, "utf8")) : [];
  const d = JSON.parse(readFileSync(file, "utf8"));
  const entry = { id, date, masechet, dafHe: d.dafHe, title: d.title, topics: d.topics };
  const rest = idx.filter((x) => x.id !== id);
  writeFileSync(idxFile, JSON.stringify([entry, ...rest].sort((a, b) => b.date.localeCompare(a.date)), null, 1) + "\n");
  return id;
}

if (import.meta.main) {
  const today = arg("--date") ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
  // On Friday also Shabbat's daf, since the scheduled task does not run on Shabbat.
  const dates = [today];
  const [y, m, dd] = today.split("-").map(Number);
  if (new Date(Date.UTC(y, m - 1, dd)).getUTCDay() === 5) dates.push(new Date(Date.UTC(y, m - 1, dd + 1)).toISOString().slice(0, 10));
  const ids: string[] = [];
  let failed = 0;
  for (const date of dates) {
    try { const id = await generate(date); if (id) ids.push(id); }
    catch (e: any) { failed++; console.log(`${new Date().toISOString()} ${date}: FAILED ${String(e?.message ?? e).slice(0, 300)}`); }
  }

  if (flag("--push") && ids.length) {
    const log = (m: string) => console.log(`${new Date().toISOString()} push: ${m}`);
    const rel = [...ids.map((id) => `docs/daf/data/${id}.json`), "docs/daf/data/index.json"];
    try {
      await git("fetch", "-q", "origin");
      const ahead = (await git("rev-list", "--count", "@{u}..HEAD")).trim();
      if (ahead !== "0") log(`not pushed: the branch already has ${ahead} unpushed commit(s)`);
      else if (!(await git("status", "--porcelain", "--", ...rel)).trim()) log("nothing to push");
      else {
        await git("pull", "-q", "--ff-only");
        await git("add", "--", ...rel);
        await git("commit", "-q", "-m", `Daf summary: ${ids.join(", ")}`, "--", ...rel);
        await git("push", "-q");
        log(`pushed ${ids.join(", ")}`);
      }
    } catch (e: any) { failed++; log(`FAILED ${String(e?.message ?? e).slice(0, 300)}`); }
  }
  process.exit(failed ? 1 : 0);
}
