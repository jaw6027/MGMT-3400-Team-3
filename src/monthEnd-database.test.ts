import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
let db: PGlite;
const a = "10000000-0000-4000-8000-000000000001",
  b = "10000000-0000-4000-8000-000000000002";
const house = "20000000-0000-4000-8000-000000000001",
  ma = "30000000-0000-4000-8000-000000000001",
  mb = "30000000-0000-4000-8000-000000000002",
  order = "40000000-0000-4000-8000-000000000001";
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;create schema storage;
    create table auth.users(id uuid primary key,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth,storage,public to anon,authenticated,service_role;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant select,insert,update,delete on storage.objects to authenticated;`);
  for (const file of readdirSync("supabase/migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
  await db.exec(`insert into auth.users values('${a}','{}'),('${b}','{}');
    insert into households(id,name,currency) values('${house}','Home','USD');
    insert into members(id,household_id,user_id,name) values('${ma}','${house}','${a}','Alex'),('${mb}','${house}','${b}','Jordan');
    insert into billing_accounts(user_id,customer_id) values('${a}','cus_a');`);
});
afterAll(async () => {
  await db?.close();
});

const as = async (user: string) =>
  db.exec(
    `reset role;set role authenticated;select set_config('request.jwt.claim.sub','${user}',false)`,
  );
const get = async () =>
  (await db.query<any>("select month_review_snapshot($1) as state", [house]))
    .rows[0].state;
const apply = async (command: object, version: number) =>
  db.query("select month_review_apply($1,$2::jsonb,$3)", [
    house,
    JSON.stringify(command),
    version,
  ]);
it("authorizes individual votes, separates proposal consent from ledger entries, and protects versioned writes", async () => {
  await as(a);
  let s = await get();
  const id = crypto.randomUUID();
  await apply(
    { type: "propose", id, name: "Supplies", cents: 3000, date: "2026-11-25" },
    s.version,
  );
  s = await get();
  await expect(
    apply({ type: "proposal_vote", id, decision: "approve", note: "" }, 0),
  ).rejects.toThrow("Refresh");
  await apply(
    { type: "proposal_vote", id, decision: "approve", note: "" },
    s.version,
  );
  await as(b);
  s = await get();
  expect(s.proposals[0].status).toBe("pending");
  await expect(apply({ type: "cancel", id }, s.version)).rejects.toThrow(
    "Only the proposer",
  );
  await apply(
    { type: "proposal_vote", id, decision: "approve", note: "" },
    s.version,
  );
  expect((await get()).proposals[0].status).toBe("approved");
  expect((await db.query("select * from expenses")).rows).toHaveLength(0);
  expect((await db.query("select * from repayments")).rows).toHaveLength(0);
  await expect(
    db.query("update month_reviews set state='{}'"),
  ).rejects.toThrow();
  await expect(
    db.query("select month_review_ledger($1,'2026-11')", [house]),
  ).rejects.toThrow();
  await as("10000000-0000-4000-8000-000000000099");
  await expect(get()).rejects.toThrow("Only active");
});
it("freezes authoritative statement history and rejects superseded and changed approvals", async () => {
  await as(a);
  let s = await get();
  const id = crypto.randomUUID();
  await apply({ type: "issue", id, month: "2026-11" }, s.version);
  s = await get();
  expect(s.statements[0].snapshot.expenses).toHaveLength(0);
  await apply(
    { type: "statement_vote", id, decision: "approve", note: "" },
    s.version,
  );
  await as(b);
  s = await get();
  await apply(
    { type: "statement_vote", id, decision: "changes", note: "Missing bill" },
    s.version,
  );
  await as(a);
  s = await get();
  const next = crypto.randomUUID();
  await apply({ type: "issue", id: next, month: "2026-11" }, s.version);
  s = await get();
  expect(s.statements[1].revision).toBe(2);
  expect(s.statements[1].votes).toHaveLength(0);
  await expect(
    apply(
      { type: "statement_vote", id, decision: "approve", note: "" },
      s.version,
    ),
  ).rejects.toThrow("superseded");
  await db.exec("reset role");
  await db.query(
    "insert into repayments(id,household_id,from_id,to_id,cents,date,recorded_by,method) values(gen_random_uuid(),$1,$2,$3,100,'2026-11-10',$4,'other')",
    [house, ma, mb, a],
  );
  await as(a);
  await expect(
    apply(
      { type: "statement_vote", id: next, decision: "approve", note: "" },
      s.version,
    ),
  ).rejects.toThrow("new revision");
  expect((await get()).statements[1].snapshot.repayments).toHaveLength(0);
});
