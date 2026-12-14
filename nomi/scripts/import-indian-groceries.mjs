import { applyPhotos } from "./product-photos.mjs";
import "dotenv/config";
import { readFile } from "node:fs/promises";
import pg from "pg";
import assert from "node:assert/strict";

const sql = await readFile(
  new URL("../data/indian-groceries.sql", import.meta.url),
  "utf8",
);
const [, payload] = sql.split("$nomi_data$");
const rows = JSON.parse(payload);
const keys = new Set();
for (const item of rows) {
  assert(item.name.trim() && item.category && item.search_text);
  assert(Number.isSafeInteger(item.price_cents) && item.price_cents > 0);
  assert(
    Array.isArray(item.keywords) &&
      item.keywords.length &&
      item.keywords.every((k) => typeof k === "string" && k.length),
  );
  const key = JSON.stringify([
    item.name,
    item.brand ?? "",
    item.pack_size ?? "",
  ]).toLowerCase();
  assert(!keys.has(key), "Duplicate product: " + key);
  keys.add(key);
}
console.log(
  "Validated",
  rows.length,
  "priced products in",
  new Set(rows.map((x) => x.category)).size,
  "categories.",
);
if (process.argv.includes("--check")) process.exit(0);

if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL in nomi/.env.");
const db = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
db.on("notice", (notice) => console.log(notice.message));
try {
  await db.connect();
  await db.query("BEGIN");
  await db.query("SET LOCAL lock_timeout = '10s'");
  const count = async () =>
    Number(
      (await db.query("SELECT count(*) AS n FROM public.products")).rows[0].n,
    );
  const before = await count();
  await db.query(sql);
  await db.query(
    "UPDATE public.products SET image_url='/api/product-image/'||id::text WHERE nullif(trim(image_url),'') IS NULL",
  );
  await applyPhotos(db);
  const after = await count();
  await db.query("COMMIT");
  console.log("Products before:", before, "Products after:", after);
} catch (e) {
  await db.query("ROLLBACK").catch(() => {});
  console.error("Catalog import failed.", e.code, e.message, e.detail ?? "");
  process.exitCode = 1;
} finally {
  await db.end();
}
