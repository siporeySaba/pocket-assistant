// bun test – recipe format and tools, against an in-memory fake of Firestore REST.
import { test, expect } from "bun:test";
import { readFileSync } from "fs";
import { join } from "path";
import { parseQty, scaleQty, scaleServes, waText, cleanRecipe } from "./recipe-format.js";
import { recipeTool, type RecipeDeps } from "./recipes";

test("page and server copies of the format module are identical", () => {
  expect(readFileSync(join(import.meta.dir, "recipe-format.js"), "utf8")).toBe(readFileSync(join(import.meta.dir, "../../../docs/recipes/format.js"), "utf8"));
});

test("quantities scale, text quantities stay", () => {
  expect(parseQty("1 1/2")).toEqual([1.5]);
  expect(parseQty("קורט")).toBeNull();
  expect(scaleQty("1/2", 2)).toBe("1");
  expect(scaleQty("1 1/2", 3)).toBe("4½");
  expect(scaleQty("½", 3)).toBe("1½");
  expect(scaleQty("2-3", 2)).toBe("4-6");
  expect(scaleQty("200", 1.5)).toBe("300");
  expect(scaleQty("1/3", 2)).toBe("⅔");
  expect(scaleQty("0.75", 2)).toBe("1½");
  expect(scaleQty("קורט", 3)).toBe("קורט");
  expect(scaleQty("1", 0.5)).toBe("½");
  expect(scaleServes("12 פנקייקים", 2)).toBe("24 פנקייקים");
  expect(scaleServes("תבנית אחת", 2)).toBe("תבנית אחת (×2)");
});

const PANCAKE = {
  title: "פנקייק", cat: "breakfast", serves: "12 פנקייקים", times: { prep: "10 דקות", cook: "15 דקות" },
  groups: [{ items: [{ q: "1 1/2", u: "כוס", n: "קמח", c: "dry" }, { q: "2", n: "ביצים", c: "dairy" }, { n: "מלח", note: "קורט" }] }],
  steps: [{ items: ["מערבבים הכול.", "מטגנים במחבת חמה."] }],
  notes: ["אפשר להקפיא."],
};

test("WhatsApp text, plain and doubled", () => {
  const t = waText(cleanRecipe(PANCAKE, ["dry", "dairy"]));
  expect(t).toContain("*פנקייק*");
  expect(t).toContain("• 1 1/2 כוס קמח");
  expect(t).toContain("1. מערבבים הכול.\n2. מטגנים במחבת חמה.");
  expect(t).toContain("⏱️ הכנה: 10 דקות | בישול/אפייה: 15 דקות");
  const d = waText(cleanRecipe(PANCAKE), 2);
  expect(d).toContain("*פנקייק* (כמות ×2)");
  expect(d).toContain("• 3 כוס קמח");
  expect(d).toContain("• 4 ביצים");
  expect(d).toContain("• מלח (קורט)");
  expect(d).toContain("24 פנקייקים");
});

test("cleanRecipe refuses empty recipes and drops unknown fields", () => {
  expect(() => cleanRecipe({ title: "x", groups: [], steps: [] })).toThrow();
  expect(() => cleanRecipe({ groups: [{ items: [{ n: "a" }] }] })).toThrow();
  const r: any = cleanRecipe({ ...PANCAKE, cat: "nope", evil: 1 }, []);
  expect(r.cat).toBe("other"); expect(r.evil).toBeUndefined(); expect(r.groups[0].items[0].c).toBeUndefined();
});

function fake(): RecipeDeps & { db: Map<string, any> } {
  const db = new Map<string, any>();
  let n = 0;
  return {
    db, shopCats: ["dry", "dairy"],
    cfg: () => ({ LIST_URL: "https://x.test/pa/list/", FAMILY_KEY: "K".repeat(32) }),
    fsReq: async (path, init: any = {}) => {
      const m = init.method ?? "GET";
      if (path === "/recipes" && m === "POST") { const id = "r" + ++n; db.set(id, JSON.parse(init.body).fields); return { name: `x/recipes/${id}` }; }
      if (path === "/recipes") return { documents: [...db].map(([id, fields]) => ({ name: `x/recipes/${id}`, fields })) };
      const id = path.split("/").pop()!;
      if (!db.has(id)) throw new Error("Firestore 404: not found");
      if (m === "PATCH") { db.set(id, JSON.parse(init.body).fields); return {}; }
      if (m === "DELETE") { db.delete(id); return {}; }
      return { name: `x/recipes/${id}`, fields: db.get(id) };
    },
  };
}

test("save, duplicate, list, get scaled, update, delete", async () => {
  const d = fake();
  const out = await recipeTool("recipe_save", { recipe: PANCAKE, by: "אבא" }, d);
  expect(out).toContain("נשמר: פנקייק");
  expect(out).toContain(`https://x.test/pa/recipes/?r=r1#${"K".repeat(32)}`);
  expect(out.split("---WHATSAPP---\n")[1]).toStartWith("*פנקייק*");
  await expect(recipeTool("recipe_save", { recipe: PANCAKE }, d)).rejects.toThrow("כבר יש מתכון");
  expect(await recipeTool("recipe_list", {}, d)).toContain("🥞 ארוחת בוקר\n• פנקייק (id r1)");
  expect(await recipeTool("recipe_list", { query: "קמח" }, d)).toContain("פנקייק");
  expect(await recipeTool("recipe_list", { query: "שוקולד" }, d)).toContain("לא נמצאו");
  const g = await recipeTool("recipe_get", { title: "פנקי", scale: 3 }, d);
  expect(g).toContain("• 4½ כוס קמח");
  const upd = await recipeTool("recipe_save", { id: "r1", recipe: { ...PANCAKE, title: "פנקייק אמריקאי" } }, d);
  expect(upd).toContain("עודכן: פנקייק אמריקאי");
  expect(d.db.get("r1").by.stringValue).toBe("אבא");
  expect(await recipeTool("recipe_delete", { id: "r1" }, d)).toContain("נמחק: פנקייק אמריקאי");
  expect(d.db.size).toBe(0);
  await expect(recipeTool("recipe_get", { id: "../items" }, d)).rejects.toThrow();
});
