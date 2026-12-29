// Family recipe book: tools for the bot. Recipes live next to the shopping list, in f/{key}/recipes/{id},
// as one JSON string (data) + title/cat for listing. The page is docs/recipes (same family link key).
import { RECIPE_CATS, RECIPE_CAT_IDS, MEALS, KINDS, LEVELS, catName, cleanRecipe, waText } from "./recipe-format.js";

export type RecipeDeps = {
  fsReq: (path: string, init?: RequestInit, query?: string) => Promise<any>;
  cfg: () => Record<string, string>;
  shopCats: string[];
};
type Row = { id: string; title: string; cat: string; ts: number };

const ING = {
  type: "object", required: ["n"],
  properties: {
    q: { type: "string", description: "Quantity as digits: '2', '1/2', '1 1/2', '2-3'. Write 'חצי' as '1/2'. Empty for 'קורט', 'לפי הטעם'." },
    u: { type: "string", description: "Unit: כוס, כף, כפית, גרם, ק\"ג, מ\"ל, ליטר, יח', שקית, חבילה..." },
    n: { type: "string", description: "Ingredient name" },
    note: { type: "string", description: "e.g. 'מנופה', 'בטמפרטורת החדר', 'קצוץ דק'" },
    c: { type: "string", description: "Shopping-list category of this ingredient (same ids as shopping_add)" },
  },
};
const RECIPE = {
  type: "object", required: ["title", "cat", "groups", "steps"],
  description: "The recipe, taken ONLY from what the user sent (text or photos). Do not invent quantities, times or steps; leave missing fields out.",
  properties: {
    title: { type: "string" },
    cat: { type: "string", enum: RECIPE_CAT_IDS, description: RECIPE_CATS.map((c) => `${c.id}=${c.name}`).join(", ") },
    serves: { type: "string", description: "Yield, starting with the number: '12 פנקייקים', '6 מנות', '1 תבנית 26'" },
    times: { type: "object", properties: { prep: { type: "string" }, cook: { type: "string" }, rest: { type: "string" }, total: { type: "string" } }, description: "Free text like '20 דקות', 'שעה וחצי'" },
    temp: { type: "string", description: "Oven, e.g. '180°'" },
    groups: { type: "array", description: "Ingredient groups in recipe order (e.g. לבצק, למילוי). One group without title if the recipe has none.", items: { type: "object", properties: { title: { type: "string" }, items: { type: "array", items: ING } }, required: ["items"] } },
    steps: { type: "array", description: "Preparation steps, grouped like the ingredients when the recipe does so. Each step a short clear sentence.", items: { type: "object", properties: { title: { type: "string" }, items: { type: "array", items: { type: "string" } } }, required: ["items"] } },
    notes: { type: "array", items: { type: "string" }, description: "Tips, storage, variations from the source" },
    source: { type: "string", description: "Where it came from: a link, a book, 'סבתא רחל'..." },
    meals: { type: "array", items: { type: "string", enum: MEALS.map((m) => m.id) }, description: "Which meals it suits (you may judge this): " + MEALS.map((m) => `${m.id}=${m.name}`).join(", ") },
    kind: { type: "string", enum: KINDS.map((k) => k.id), description: "Kashrut by the ingredients: dairy=חלבי (milk, butter, cheese, cream), meat=בשרי (meat, chicken), parve=פרווה (neither). Leave out if unsure." },
    level: { type: "string", enum: LEVELS.map((l) => l.id), description: "easy / medium / hard, by how much work it is" },
    tags: { type: "array", items: { type: "string" }, description: "A few short tags, only if clear: 'מהיר', 'צמחוני', 'טבעוני', 'ללא גלוטן', 'לילדים', 'לאירוח'" },
  },
};

export const RECIPE_TOOLS = [
  {
    name: "recipe_save",
    description: "Save a recipe to the family recipe book (a web page like the shopping list). Use when the user sends a recipe as text or as one or more photos. To change a saved recipe: recipe_get, edit the object, then recipe_save with its id. Returns the page link and, after a line '---WHATSAPP---', the recipe as plain text for WhatsApp: send the link as one message and that text, exactly as is, as a second message.",
    inputSchema: { type: "object", required: ["recipe"], properties: { recipe: RECIPE, id: { type: "string", description: "Only to overwrite an existing recipe (from recipe_list / recipe_get)" }, by: { type: "string", description: "First name of the sender" } } },
  },
  {
    name: "recipe_list",
    description: "List saved recipes by category (or search by name or ingredient) and give the link to the recipe book page.",
    inputSchema: { type: "object", properties: { query: { type: "string" } } },
  },
  {
    name: "recipe_get",
    description: "Get one saved recipe: its JSON (for editing), the page link and the WhatsApp text, optionally scaled (scale 2 = double quantities, 3 = triple, 0.5 = half).",
    inputSchema: { type: "object", properties: { id: { type: "string" }, title: { type: "string", description: "Name or part of it, if there is no id" }, scale: { type: "number", minimum: 0.25, maximum: 10 } } },
  },
  {
    name: "recipe_delete",
    description: "Delete a recipe from the recipe book. Tell the user in one line which recipe will be deleted before calling.",
    inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" } } },
  },
];

const fsStr = (v: any) => v?.stringValue ?? "";
const fsNum = (v: any) => Number(v?.integerValue ?? 0);
const norm = (s: string) => String(s ?? "").trim().replace(/\s+/g, " ");

function pageUrl(d: RecipeDeps, id?: string) {
  const c = d.cfg();
  const base = c.RECIPES_URL || String(c.LIST_URL || "").replace(/list\/?$/, "recipes/");
  return `${base}${id ? `?r=${encodeURIComponent(id)}` : ""}#${c.FAMILY_KEY}`;
}

async function rows(d: RecipeDeps): Promise<Row[]> {
  const out: Row[] = [];
  let token = "";
  do {
    const r = await d.fsReq("/recipes", {}, `&pageSize=300&mask.fieldPaths=title&mask.fieldPaths=cat&mask.fieldPaths=ts${token ? "&pageToken=" + token : ""}`);
    for (const doc of r?.documents ?? []) {
      const f = doc.fields ?? {};
      if (doc.name.split("/").pop().startsWith("_")) continue; // _book = the book's settings, not a recipe
      out.push({ id: doc.name.split("/").pop(), title: fsStr(f.title), cat: fsStr(f.cat) || "other", ts: fsNum(f.ts) });
    }
    token = r?.nextPageToken ?? "";
  } while (token);
  return out;
}

// The name the family gave the book on the page (recipes/_book), for the bot's messages.
async function bookName(d: RecipeDeps) {
  const doc = await d.fsReq("/recipes/_book", {}, "&mask.fieldPaths=title").catch(() => null);
  return fsStr(doc?.fields?.title) || "ספר המתכונים";
}

async function load(d: RecipeDeps, id: string) {
  if (!/^[\w-]{1,100}$/.test(id)) throw new Error("מזהה מתכון לא תקין");
  const doc = await d.fsReq(`/recipes/${id}`, {}, "&mask.fieldPaths=data&mask.fieldPaths=by&mask.fieldPaths=ts").catch((e: any) => { if (String(e?.message).includes("404")) throw new Error("המתכון לא נמצא"); throw e; });
  const f = doc.fields ?? {};
  return { id, recipe: JSON.parse(fsStr(f.data) || "{}"), by: fsStr(f.by), ts: fsNum(f.ts) };
}

async function findOne(d: RecipeDeps, a: any) {
  if (a?.id) return load(d, String(a.id));
  const q = norm(a?.title);
  if (!q) throw new Error("צריך id או שם מתכון");
  const all = await rows(d);
  const exact = all.filter((r) => norm(r.title) === q);
  const hits = exact.length ? exact : all.filter((r) => norm(r.title).includes(q) || q.includes(norm(r.title)));
  if (!hits.length) throw new Error(`לא נמצא מתכון בשם "${q}"`);
  if (hits.length > 1) throw new Error(`נמצאו כמה מתכונים: ${hits.map((h) => `${h.title} (id ${h.id})`).join(", ")}. בחר אחד.`);
  return load(d, hits[0].id);
}

export async function recipeTool(name: string, a: any, d: RecipeDeps): Promise<string> {
  if (name === "recipe_save") {
    let id = a?.id ? String(a.id) : "";
    const old = id ? await load(d, id) : null;
    // the family's own marks from the page stay unless the bot sets them
    const keep = Object.fromEntries(["fav", "made", "lastMade"].filter((k) => old?.recipe?.[k] !== undefined && a?.recipe?.[k] === undefined).map((k) => [k, old!.recipe[k]]));
    const r = cleanRecipe({ ...a?.recipe, ...keep }, d.shopCats);
    const fields = (extra: Record<string, any>) => ({
      title: { stringValue: r.title }, cat: { stringValue: r.cat }, data: { stringValue: JSON.stringify(r) },
      updated: { integerValue: String(Date.now()) }, ...extra,
    });
    if (old) {
      // updateMask: the photo (img) and anything else on the doc stay as they are
      await d.fsReq(`/recipes/${id}`, { method: "PATCH", body: JSON.stringify({ fields: fields({ by: { stringValue: old.by }, ts: { integerValue: String(old.ts || Date.now()) } }) }) },
        ["title", "cat", "data", "updated", "by", "ts"].map((k) => "&updateMask.fieldPaths=" + k).join(""));
    } else {
      const same = (await rows(d)).find((x) => norm(x.title) === norm(r.title));
      if (same) throw new Error(`כבר יש מתכון בשם "${r.title}" (id ${same.id}). שאל את המשתמש: לעדכן אותו (recipe_save עם id) או לשמור בשם אחר.`);
      const doc = await d.fsReq("/recipes", { method: "POST", body: JSON.stringify({ fields: fields({ by: { stringValue: norm(a?.by).slice(0, 40) }, ts: { integerValue: String(Date.now()) } }) }) });
      id = doc.name.split("/").pop();
    }
    return `${a?.id ? "עודכן" : "נשמר"}: ${r.title} (${catName(r.cat)})\nשם הספר: ${await bookName(d)}\nקישור: ${pageUrl(d, id)}\n---WHATSAPP---\n${waText(r)}`;
  }
  if (name === "recipe_list") {
    const q = norm(a?.query);
    let all = await rows(d);
    if (q) {
      const byTitle = all.filter((r) => norm(r.title).includes(q));
      if (byTitle.length) all = byTitle;
      else {
        const full = await Promise.all(all.map((r) => load(d, r.id).catch(() => null)));
        const ids = new Set(full.filter((x) => x && JSON.stringify(x.recipe.groups ?? []).includes(q)).map((x) => x!.id));
        all = all.filter((r) => ids.has(r.id));
      }
    }
    if (!all.length) return `${q ? `לא נמצאו מתכונים עם "${q}".` : "ספר המתכונים ריק."}\nקישור: ${pageUrl(d)}`;
    const lines: string[] = [];
    for (const c of RECIPE_CATS) {
      const rs = all.filter((r) => (RECIPE_CAT_IDS.includes(r.cat) ? r.cat : "other") === c.id).sort((x, y) => x.title.localeCompare(y.title, "he"));
      if (!rs.length) continue;
      lines.push(`${c.icon} ${c.name}`);
      for (const r of rs) lines.push(`• ${r.title} (id ${r.id})`);
    }
    return `${lines.join("\n")}\n\nקישור לספר המתכונים: ${pageUrl(d)}`;
  }
  if (name === "recipe_get") {
    const x = await findOne(d, a);
    const f = a?.scale === undefined ? 1 : Number(a.scale);
    if (!(f >= 0.25 && f <= 10)) throw new Error("scale must be 0.25-10");
    return `id: ${x.id}\nקישור: ${pageUrl(d, x.id)}\nJSON: ${JSON.stringify(x.recipe)}\n---WHATSAPP---\n${waText(x.recipe, f)}`;
  }
  if (name === "recipe_delete") {
    const x = await load(d, String(a?.id ?? ""));
    await d.fsReq(`/recipes/${x.id}`, { method: "DELETE" });
    await d.fsReq(`/recipePics/${x.id}`, { method: "DELETE" }).catch(() => {});
    return `נמחק: ${x.recipe.title ?? x.id}`;
  }
  throw new Error(`unknown tool ${name}`);
}
