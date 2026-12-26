import { applyPhotos } from "./product-photos.mjs";
import "dotenv/config";
import { readFile } from "node:fs/promises";
import pg from "pg";

if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL first");
const db = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 10000,
});
try {
  await db.connect();
  await db.query(
    await readFile(new URL("./shopping.sql", import.meta.url), "utf8"),
  );
  await db.query(await readFile(new URL("./consent.sql", import.meta.url), "utf8"));
  await db.query(await readFile(new URL("./migrations/password-reset.sql", import.meta.url), "utf8"));
  await applyPhotos(db);
  console.log("Shopping tables are ready.");
} catch (error) {
  console.error("Shopping migration failed:", error.code, error.message);
  if (error.code === "42501" && error.message.includes("schema public")) {
    console.error(
      "The DATABASE_URL role needs CREATE on schema public to create the Nomi tables. No ownership change to cart_items is needed.",
    );
  }
  process.exitCode = 1;
} finally {
  await db.end();
}
