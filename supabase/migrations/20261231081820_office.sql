set local lock_timeout='2s';
-- New accounts inherit the catalogue via apply_plan_catalog_to_institute.
-- Existing trial terms and negotiated limits remain untouched.
alter table public.institutes alter column plan set default 'free';

-- Historical balances retain their recorded dates and an explicit legacy label.
-- The write lock closes the gap between opening snapshot and trigger installation.
lock table public.fees in share row exclusive mode;
create table public.office_events(
 id uuid primary key default gen_random_uuid(), institute_id uuid not null references public.institutes on delete cascade,
 fee_id uuid not null, paid_date date, amount_paid numeric(16,2) not null,
 method text, receipt_no text, legacy boolean not null default false, actor uuid default auth.uid(),
 created_at timestamptz not null default now()
);
create index office_events_period on public.office_events(institute_id,paid_date,id);
alter table public.office_events enable row level security;
revoke all on public.office_events from public, anon, authenticated;
grant select on public.office_events to authenticated;
create policy read_events on public.office_events for select to authenticated using (
 institute_id=public.current_institute_id() and (public.is_superadmin() or public.role_in_institute(institute_id,array['owner','admin','accountant','receptionist']::public.app_role[]))
);
insert into public.office_events(institute_id,fee_id,paid_date,amount_paid,method,receipt_no,legacy)
 select institute_id,id,paid_date,amount_paid,method,receipt_no,true from public.fees where amount_paid<>0;
create function public.log_office_delta() returns trigger language plpgsql security definer set search_path=public as $$
declare delta numeric; f public.fees%rowtype;
begin
 if tg_op='DELETE' then f:=old; delta:=-coalesce(old.amount_paid,0);
 else
  f:=new;
  delta:=coalesce(new.amount_paid,0)-case when tg_op='INSERT' then 0 else coalesce(old.amount_paid,0) end;
  if delta<0 then f:=old; end if;
 end if;
 if delta<>0 then
  insert into public.office_events(institute_id,fee_id,paid_date,amount_paid,method,receipt_no)
  values(f.institute_id,f.id,(now() at time zone 'Asia/Kolkata')::date,delta,f.method,f.receipt_no);
 end if;
 return null;
end $$;
revoke all on function public.log_office_delta() from public,anon,authenticated;
create trigger log_office_delta after insert or delete or update of amount_paid on public.fees for each row execute function public.log_office_delta();

-- Overpayment revision and collection share the same transaction and lock.
create function public.office_collect(_actor uuid,_request_id uuid,_fee_id uuid,_received numeric,_method text,_carry boolean,_expected numeric)
returns jsonb language plpgsql security definer set search_path=public as $$
declare f public.fees%rowtype; due numeric;
begin
 if _actor is null or _expected is null or _expected<=0 or _received is null or _received<=0 or round(_received,2)<>_received then raise exception 'Invalid payment'; end if;
 perform set_config('request.jwt.claim.sub',_actor::text,true);
 select * into f from public.fees where id=_fee_id for update;
 if not found or f.institute_id is distinct from public.current_institute_id() or not coalesce(public.is_superadmin() or public.role_in_institute(f.institute_id,array['owner','admin','accountant','receptionist']::public.app_role[]),false) then raise exception 'Payment unavailable'; end if;
 if not exists(select 1 from public.fee_collection_requests where request_id=_request_id) then
  due:=f.amount-coalesce(f.amount_paid,0);
  if due<>_expected or f.status in ('paid','cancelled','waived') then raise exception 'Balance changed. Refresh the ledger.'; end if;
  if _received>due then
   perform public.revise_installment(_fee_id,coalesce(f.amount_paid,0)+_received,null,true,'Overpayment allocated to next instalment','next');
  end if;
 end if;
 return public.collect_fee_payment_atomic(_request_id,_fee_id,_received,_method,_carry);
end $$;
revoke all on function public.office_collect(uuid,uuid,uuid,numeric,text,boolean,numeric) from public,anon,authenticated;
grant execute on function public.office_collect(uuid,uuid,uuid,numeric,text,boolean,numeric) to service_role;

-- Append-only follow-ups, day-close submissions, approvals and bank references.
create table public.office_actions(
 id uuid primary key default gen_random_uuid(), institute_id uuid not null default public.current_institute_id() references public.institutes on delete cascade,
 kind text not null check(kind in ('promise','call','close','approve','verify','opening')),
 subject uuid, due date, amount numeric(16,2) check(amount>=0), note text not null check(length(trim(note)) between 1 and 500),
 actor uuid not null default auth.uid(), created_at timestamptz not null default clock_timestamp()
);
create index office_actions_lookup on public.office_actions(institute_id,kind,subject,created_at desc);
create unique index office_verified on public.office_actions(institute_id,subject,kind) where kind in ('approve','verify');
alter table public.office_actions enable row level security;
revoke all on public.office_actions from public,anon,authenticated;
grant select on public.office_actions to authenticated;
grant insert(kind,subject,due,amount,note) on public.office_actions to authenticated;
create policy read_actions on public.office_actions for select to authenticated using (
 institute_id=public.current_institute_id() and (public.is_superadmin() or public.role_in_institute(institute_id,array['owner','admin','accountant','receptionist']::public.app_role[]))
);
create policy write_actions on public.office_actions for insert to authenticated with check (
 actor=auth.uid() and institute_id=public.current_institute_id() and
 (public.is_superadmin() or case
 when kind in ('opening','approve') then public.role_in_institute(institute_id,array['owner','admin']::public.app_role[])
 when kind in ('verify','close') then public.role_in_institute(institute_id,array['owner','admin','accountant']::public.app_role[])
 else public.role_in_institute(institute_id,array['owner','admin','accountant','receptionist']::public.app_role[]) end)
 and case
 when kind in ('promise','call') then due is not null and (kind='call' or coalesce(amount,0)>0) and exists(select 1 from public.fees f where f.id=subject and f.institute_id=office_actions.institute_id)
 when kind='verify' then exists(select 1 from public.office_events e where e.id=subject and e.institute_id=office_actions.institute_id)
 when kind='approve' then exists(select 1 from public.office_actions a where a.id=office_actions.subject and a.institute_id=office_actions.institute_id and a.kind='close')
 when kind='close' then due is not null and amount is not null
 else subject is null end
);

-- Subscription receipts belong to the platform, separate from student money.
create table public.platform_receipts(
 id uuid primary key default gen_random_uuid(), institute_id uuid not null references public.institutes,
 reference text not null unique check(length(trim(reference)) between 1 and 100),
 received numeric(16,2) not null check(received>0), paid_on date not null,
 starts_on date not null, renew_on date not null check(renew_on>starts_on),
 actor uuid not null default auth.uid(),created_at timestamptz not null default now()
);
alter table public.platform_receipts enable row level security;
revoke all on public.platform_receipts from public,anon,authenticated;
grant select on public.platform_receipts to authenticated;
grant insert(institute_id,reference,received,paid_on,starts_on,renew_on) on public.platform_receipts to authenticated;
create policy platform_read on public.platform_receipts for select to authenticated using(public.is_superadmin());
create policy platform_add on public.platform_receipts for insert to authenticated with check(public.is_superadmin() and actor=auth.uid());

-- One scoped read for dashboard totals, independent of the API page size.
create function public.office_totals() returns jsonb language sql stable security invoker set search_path=public as $$
 with ctx as (select (now() at time zone 'Asia/Kolkata')::date d,public.current_institute_id() inst),
 bills as (
 select student_id,due_date,d,greatest(amount-coalesce(amount_paid,0),0) n
 from public.fees,ctx where institute_id=inst and status not in ('cancelled','paid','waived') and amount>coalesce(amount_paid,0)
 ), payments as (
 select coalesce(sum(amount_paid),0) n from public.office_events,ctx where institute_id=inst and paid_date between date_trunc('month',d)::date and d
 )
 select jsonb_build_object('outstanding',coalesce(sum(n),0),'collectedThisMonth',(select n from payments),
 'recovery',jsonb_build_object('students',count(distinct student_id),'past',count(distinct student_id) filter(where due_date<d),
 'overdue',coalesce(sum(n) filter(where due_date<d),0),'dueNow',coalesce(sum(n) filter(where due_date=d),0),
 'week',coalesce(sum(n) filter(where due_date between d+1 and d+7),0),'future',coalesce(sum(n) filter(where due_date>d+7),0),
 'unscheduled',coalesce(sum(n) filter(where due_date is null),0))) from bills
$$;
revoke all on function public.office_totals() from public,anon;
grant execute on function public.office_totals() to authenticated;

-- Internal sales diary. Separate from institute admission leads.
create table public.platform_pipeline(
 id uuid primary key default gen_random_uuid(), prospect uuid not null default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 120), source text not null,
 stage text not null check(stage in ('Contacted','Demo','Pilot','Activated','Paid','Support','Lost','Opted out','Churned')),
 next_on date, notes text not null check(length(trim(notes)) between 1 and 500),
 minutes integer not null default 0 check(minutes>=0), cost numeric(12,2) not null default 0 check(cost>=0),
 actor uuid not null default auth.uid(), created_at timestamptz not null default clock_timestamp(),
 check(stage in ('Lost','Opted out','Churned') or next_on is not null)
);
alter table public.platform_pipeline enable row level security;
revoke all on public.platform_pipeline from public,anon,authenticated;
grant select on public.platform_pipeline to authenticated;
grant insert(prospect,name,source,stage,next_on,notes,minutes,cost) on public.platform_pipeline to authenticated;
create policy sales_read on public.platform_pipeline for select to authenticated using(public.is_superadmin());
create policy sales_append on public.platform_pipeline for insert to authenticated with check(public.is_superadmin() and actor=auth.uid());
