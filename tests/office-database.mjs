import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const inst = "11111111-1111-4111-8111-111111111111",
  actor = "22222222-2222-4222-8222-222222222222",
  fee = "33333333-3333-4333-8333-333333333333",
  req = "44444444-4444-4444-8444-444444444444";
const read = (x) =>
  fs.readFileSync(
    "supabase/migrations/" +
      fs.readdirSync("supabase/migrations").find((f) => f.startsWith(x) || f.endsWith(x)),
    "utf8",
  );
const query = async (s) => (await db.query(s)).rows;
try {
  await db.exec(`create role anon; create role authenticated;create role service_role;create schema auth;
create type app_role as enum('owner','admin','receptionist','accountant');
create function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$;
grant usage on schema auth to authenticated;
create function current_institute_id() returns uuid language sql as $$select '${inst}'::uuid$$;
create function is_superadmin() returns boolean language sql as $$select false$$;
create function role_in_institute(uuid,app_role[]) returns boolean language sql as $$select $1=current_institute_id() and 'owner'=any($2)$$;
create function update_updated_at_column() returns trigger language plpgsql as $$begin return new;end$$;
create table institutes(id uuid primary key,plan text);
create table fees(id uuid primary key,institute_id uuid,amount numeric,amount_paid numeric,student_id uuid,due_date date,status text,paid_date date,method text,receipt_no text);
grant select on fees to authenticated;
insert into institutes values('${inst}','trial');
insert into fees values('${fee}','${inst}',100,20,null,null,'partial','2026-01-31','Cash','one');
create function revise_installment(uuid,numeric,date,boolean,text,text) returns void language sql as $$update fees set amount=$2 where id=$1$$;
create function collect_fee_payment(uuid,numeric,text,text) returns void language plpgsql as $$begin if $3='FAIL' then raise exception 'injected';end if; update fees set amount_paid=amount_paid+$2,method=$3 where id=$1;end$$;
create function _settle_partial_fee_core(uuid) returns void language sql as $$select null::void$$;`);
  await db.exec(read("20261116040718"));
  await db.exec(read("20261116040820"));
  await db.exec("begin;" + read("_office.sql") + "commit;");
  const call = (method) =>
    query(`select office_collect('${actor}','${req}','${fee}',90,'${method}',false,80)`);
  await assert.rejects(call("FAIL"), /injected/);
  assert.equal((await query("select amount from fees"))[0].amount, "100");
  await call("Cash");
  await call("Cash");
  assert.equal((await query("select sum(amount_paid) n from office_events"))[0].n, "110.00");
  await assert.rejects(call("UPI"), /different details/);
  await db.exec("update fees set amount_paid=20");
  assert.equal((await query("select sum(amount_paid) n from office_events"))[0].n, "20.00");
  await db.exec(
    `insert into office_events(institute_id,fee_id,amount_paid) values('${inst}','${fee}',1);set role authenticated;`,
  );
  await query(
    `insert into office_actions(kind,subject,note,amount,due) values('promise','${fee}','synthetic',20,current_date)`,
  );
  await query(
    `insert into office_actions(kind,note,amount,due) values('close','synthetic',20,current_date)`,
  );
  await query(
    `insert into office_actions(kind,note,subject) select 'approve','synthetic',id from office_actions where kind='close'`,
  );
  await assert.rejects(query("update office_actions set amount=0"));
  assert.equal((await query("select * from platform_receipts")).length, 0);
  await assert.rejects(
    query(
      `insert into platform_receipts(institute_id,reference,received,paid_on,starts_on,renew_on) values('${inst}','test',10,current_date,current_date,current_date+1)`,
    ),
  );
  await assert.rejects(
    query(
      "insert into platform_pipeline(name,source,stage,notes,next_on) values('Fixture','Test','Pilot','Test',current_date)",
    ),
  );
  assert.equal((await query("select office_totals() totals"))[0].totals.outstanding, 90);
  console.log("passed");
} catch (e) {
  console.error(e.message, e.where, e.stack?.slice(0, 300));
  process.exitCode = 1;
}
await db.close();
