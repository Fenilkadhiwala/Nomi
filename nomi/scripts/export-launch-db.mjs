import "dotenv/config";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";

const source = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(source.hostname)) {
  throw Error("Export only from the local development database");
}
const brew = "/opt/homebrew/opt/postgresql@17/bin/pg_dump";
const dump = process.env.PG_DUMP || (existsSync(brew) ? brew : "pg_dump");
const env = {
  ...process.env,
  PGHOST: source.hostname,
  PGPORT: source.port || "5432",
  PGDATABASE: decodeURIComponent(source.pathname.slice(1)),
  PGUSER: decodeURIComponent(source.username),
  PGPASSWORD: decodeURIComponent(source.password),
};
process.umask(0o077);
mkdirSync(".launch", { recursive: true });
const file = ".launch/nomi.sql";
const tmp = file + "." + process.pid;
try {
  const args = ["--no-owner", "--no-privileges", "--no-comments"];
  const run = (options) =>
    execFileSync(dump, [...args, ...options], {
      env,
      maxBuffer: 64 * 1024 * 1024,
    });
  const schema = run([
    "--schema-only",
    "--schema=public",
    "--exclude-table=public.checkpoint*",
  ]);
  const products = run([
    "--data-only",
    "--table=public.products",
    "--rows-per-insert=100",
    "--column-inserts",
  ]);
  // Database migrations run as SQL, without psql meta-commands or session changes.
  const clean = (output) =>
    output
      .toString()
      .replace(
        /^(?:SET |SELECT pg_catalog.set_config|CREATE SCHEMA public;|\\(?:un)?restrict |--).*$/gm,
        "",
      )
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const sql = [
    "CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;",
    clean(schema),
    clean(products),
  ].join("\n\n");
  writeFileSync(tmp, sql + "\n", { flag: "wx" });
  renameSync(tmp, file);
  console.log("Exported schema and product catalog to", file);
} finally {
  rmSync(tmp, { force: true });
}
