import "dotenv/config";
import pg from "pg";

const url = new URL(process.env.DATABASE_URL);
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
  [...url.searchParams.keys()].some(key => !["sslmode","schema"].includes(key)) ||
  process.env.NODE_ENV === "production"
) throw Error("Only local development databases are supported.");

const db = new pg.Client({connectionString:url.href,connectionTimeoutMillis:4000});
const apply = process.argv[2] === "--delete-users";
try {
  await db.connect();
  await db.query("BEGIN");
  await db.query("SET LOCAL lock_timeout = '5s'");
  await db.query("SET LOCAL row_security = off");
  const {rows:[info]}=await db.query(`SELECT current_database() AS name,
    inet_server_addr() IN ('127.0.0.1'::inet,'::1'::inet) AS local,
    to_regclass('public.nomi_buddies') IS NOT NULL AND
    to_regclass('public.household_group_members') IS NOT NULL AND
    to_regclass('public.nomi_orders') IS NOT NULL AS nomi`);
  if (!info.local || !info.nomi) throw Error("Expected a local Nomi database.");
  await db.query("LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE");
  const count=async(table)=>Number((await db.query("SELECT count(*) AS n FROM public."+table)).rows[0].n);
  const before=await count("users");
  const products=await count("products");
  console.log("Database",info.name,"Current users",before);
  if (before && apply) {
    // Clear account-specific records. Keep product data and never reuse old user IDs.
    for (const table of ["user_sessions","nomi_buddies","user_memories","user_preferences","household_group_members","household_members"]) {
      const {rowCount}=await db.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name='user_id'",[table]);
      if(rowCount) await db.query("DELETE FROM public."+table+" WHERE user_id IN (SELECT id FROM public.users)");
    }
    await db.query("DELETE FROM public.household_group_invitation_targets WHERE invitation_id IN (SELECT id FROM public.household_group_invitations WHERE invited_by IN (SELECT id FROM public.users))");
    await db.query("DELETE FROM public.household_group_invitations WHERE invited_by IN (SELECT id FROM public.users)");
    await db.query("DELETE FROM public.nomi_shared_lines WHERE item_id IN (SELECT id FROM public.cart_items WHERE added_by IN (SELECT id FROM public.users))");
    await db.query("DELETE FROM public.cart_items WHERE added_by IN (SELECT id FROM public.users)");
    const {rows:[owner]}=await db.query("SELECT is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='household_groups' AND column_name='created_by'");
    if(owner?.is_nullable==="YES") {
      await db.query("UPDATE public.household_groups SET created_by=NULL WHERE created_by IN (SELECT id FROM public.users)");
    }
    await db.query("DELETE FROM public.users");
    if(await count("users")!==0 || await count("products")!==products) throw Error("Verification failed.");
    await db.query("COMMIT");
    console.log("Deleted",before,"users. Remaining users: 0. Products:",products);
  } else {
    await db.query("ROLLBACK");
    if(before) console.log("Preview only. Use --delete-users to delete accounts.");
  }
} catch(error) {
  await db.query("ROLLBACK").catch(()=>{});
  console.error("User reset failed:",error.code,error.message);
  process.exitCode=1;
} finally {await db.end()}
