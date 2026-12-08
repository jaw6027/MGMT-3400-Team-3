import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

let db: PGlite;
const [sender, recipient, roommate, outsider] = Array.from({ length: 4 }, () =>
  crypto.randomUUID(),
);
const [house, otherHouse, from, to, third, fourth, repayment, order, dispute] =
  Array.from({ length: 9 }, () => crypto.randomUUID());

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth,storage,public to anon,authenticated,service_role;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    grant select,insert,update,delete on storage.objects to authenticated;`);
  for (const file of readdirSync("supabase/migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));

  await db.exec(`
    insert into auth.users values ('${sender}','{}'), ('${recipient}','{}'), ('${roommate}','{}'), ('${outsider}','{}');
    insert into households(id,name,currency) values ('${house}','Home','USD'), ('${otherHouse}','Away','USD');
    insert into members(id,household_id,user_id,name)
      values ('${from}','${house}','${sender}','Sender'), ('${to}','${house}','${recipient}','Recipient'),
        ('${third}','${house}','${roommate}','Roommate'), ('${fourth}','${otherHouse}','${outsider}','Outsider');
    insert into repayments(id,household_id,from_id,to_id,cents,date,recorded_by,method)
      values ('${repayment}','${house}','${from}','${to}',1500,'2026-12-05','${sender}','other');
    insert into payment_orders(id,user_id,household_id,from_id,recipient_id,cents,fee,funding,payment_method,status)
      values ('${order}','${sender}','${house}','${from}','${to}',2000,50,'credit','private-provider-reference','processing');
  `);
});

afterAll(async () => {
  await db?.close();
});

const useAccount = (user: string) =>
  db.exec(
    `reset role; set role authenticated; select set_config('request.jwt.claim.sub','${user}',false)`,
  );
const list = () => db.query("select * from payment_disputes");
const apply = (command: object) =>
  db.query("select payment_dispute_apply($1,$2::jsonb)", [
    house,
    JSON.stringify(command),
  ]);
const activity = async () =>
  (
    await db.query<{ report: { orders: object[] } }>(
      "select activity_payment_export($1) as report",
      [house],
    )
  ).rows[0].report;

it("preserves the ledger and restricts live disputes and account activity to permitted users", async () => {
  await useAccount(sender);
  const command = {
    type: "open",
    id: dispute,
    repayment_id: repayment,
    reason: "  Wrong amount  ",
  };
  await apply(command);
  await apply(command);
  expect((await list()).rows).toMatchObject([
    { reason: "Wrong amount", closed_at: null },
  ]);
  expect((await activity()).orders).toMatchObject([{ id: order, fee: 50 }]);
  expect(JSON.stringify(await activity())).not.toContain(
    "private-provider-reference",
  );

  await useAccount(recipient);
  expect((await list()).rows).toHaveLength(1);
  expect((await activity()).orders).toMatchObject([{ id: order, fee: null }]);
  await expect(apply({ type: "close", id: dispute })).rejects.toThrow(
    /person who opened/,
  );

  await useAccount(roommate);
  expect((await list()).rows).toHaveLength(0);
  expect((await activity()).orders).toHaveLength(0);
  await expect(apply(command)).rejects.toThrow(/sender or recipient/);
  await expect(
    db.query("update payment_disputes set reason = 'edited'"),
  ).rejects.toThrow();

  await useAccount(outsider);
  await expect(activity()).rejects.toThrow(/active household/);
  await useAccount(sender);
  await apply({ type: "close", id: dispute });
  await apply({ type: "close", id: dispute });
  expect((await list()).rows).toMatchObject([{ closed_at: expect.any(Date) }]);
  expect(
    (await db.query("select cents from repayments where id = $1", [repayment]))
      .rows,
  ).toEqual([{ cents: 1500 }]);
});
