-- Expense consent and statement acknowledgement are not payment confirmation.
create table public.month_reviews(household_id uuid primary key references public.households(id) on delete cascade, state jsonb not null default '{"version":0,"proposals":[],"statements":[]}');
alter table public.month_reviews enable row level security;
revoke all on public.month_reviews from anon,authenticated;
create function public.month_review_ledger(house uuid, month text) returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
select jsonb_build_object(
'members',coalesce((select jsonb_agg(jsonb_build_object('id',id,'user_id',user_id,'name',name,'left_at',left_at) order by id) from members where household_id=house),'[]'::jsonb),
'expenses',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.name,'cents',e.cents,'date',e.date,'paid_by',e.paid_by,'category',e.category,'shares',coalesce((select jsonb_agg(jsonb_build_object('member_id',member_id,'cents',cents) order by member_id) from expense_shares where expense_id=e.id),'[]'::jsonb)) order by e.id) from expenses e where household_id=house and to_char(date,'YYYY-MM')<=month),'[]'::jsonb),
'repayments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'from_id',from_id,'to_id',to_id,'cents',cents,'date',date,'method',method) order by id) from repayments where household_id=house and to_char(date,'YYYY-MM')<=month),'[]'::jsonb));
$$;
revoke all on function public.month_review_ledger(uuid,text) from public,anon,authenticated;
create function public.month_review_snapshot(household_id uuid) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not is_member(household_id) then raise exception 'Only active household members can review.';end if;
 return coalesce((select state from month_reviews r where r.household_id=month_review_snapshot.household_id),'{"version":0,"proposals":[],"statements":[]}'::jsonb);
end $$;
create function public.month_review_apply(household_id uuid, command jsonb, expected_version integer) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare house uuid:=household_id; actor uuid; st jsonb; target jsonb; item jsonb; items jsonb; votes jsonb; participants jsonb; typ text:=command->>'type'; bucket text; idx integer; mo text; amount numeric; revision integer;
begin
 if auth.uid() is null or not is_member(house) then raise exception 'Only active household members can review.';end if;
 select id into actor from members where members.household_id=house and user_id=auth.uid() and left_at is null;
 -- Serialize versioned review changes. Ledger snapshots use a single SQL statement.
 perform 1 from households where id=house for update;
 insert into month_reviews(household_id) values(house) on conflict do nothing;
 select state into st from month_reviews r where r.household_id=house for update;
 if expected_version is distinct from (st->>'version')::integer then raise exception 'Review changed. Refresh and try again.';end if;
 select coalesce(jsonb_agg(id order by id),'[]'::jsonb) into participants from members where members.household_id=house and left_at is null;
 if typ in ('propose','issue') then
  perform (command->>'id')::uuid;
  if command->>'id' is null then raise exception 'A reference is required.';end if;
  bucket:=case when typ='propose' then 'proposals' else 'statements' end;
  if exists(select 1 from jsonb_array_elements(st->bucket) x where x->>'id'=command->>'id') then raise exception 'Reference already used.';end if;
  if typ='propose' then
   amount:=(command->>'cents')::numeric;
   if amount is null or amount<>trunc(amount) or amount<=0 or amount>100000000 or length(trim(coalesce(command->>'name','')))=0 or length(trim(command->>'name'))>120 or command->>'date' is null or (command->>'date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Enter a name, valid date and positive amount.';end if;
   perform (command->>'date')::date;
   item:=jsonb_build_object('id',command->>'id','name',trim(command->>'name'),'cents',amount,'date',command->>'date','author',actor,'participants',participants,'votes','[]'::jsonb,'status','pending');
  else
   mo:=command->>'month';
   if mo is null or mo !~ '^\d{4}-(0[1-9]|1[0-2])$' or mo>=to_char(current_date,'YYYY-MM') then raise exception 'Choose a completed month (YYYY-MM).';end if;
   select count(*)+1 into revision from jsonb_array_elements(st->bucket) x where x->>'month'=mo;
   item:=jsonb_build_object('id',command->>'id','month',mo,'revision',revision,'issued',now(),'author',actor,'participants',participants,'votes','[]'::jsonb,'snapshot',month_review_ledger(house,mo));
  end if;
  st:=jsonb_set(st,array[bucket],(st->bucket)||jsonb_build_array(item));
 elsif typ in ('proposal_vote','statement_vote','cancel') then
  bucket:=case when typ='statement_vote' then 'statements' else 'proposals' end;
  select (ord-1)::integer,value into idx,target from jsonb_array_elements(st->bucket) with ordinality a(value,ord) where value->>'id'=command->>'id';
  if target is null or target->>'status'='cancelled' then raise exception 'This review is unavailable.';end if;
  if typ='cancel' then
   if target->>'author'<>actor::text then raise exception 'Only the proposer can cancel.';end if;
   target:=jsonb_set(target,'{status}','"cancelled"');
  else
   if not (target->'participants' ? actor::text) then raise exception 'You are not a reviewer.';end if;
   if command->>'decision' is null or command->>'decision' not in ('approve','changes') or length(coalesce(command->>'note',''))>500 or (command->>'decision'='changes' and trim(coalesce(command->>'note',''))='') then raise exception 'Explain the requested change (up to 500 characters).';end if;
   if typ='statement_vote' and (target->'snapshot' is distinct from month_review_ledger(house,target->>'month') or exists(select 1 from jsonb_array_elements(st->bucket) x where x->>'month'=target->>'month' and (x->>'revision')::integer>(target->>'revision')::integer)) then raise exception 'Statement changed or was superseded. Issue a new revision before approving.';end if;
   select coalesce(jsonb_agg(value),'[]'::jsonb) into votes from jsonb_array_elements(target->'votes') where value->>'member'<>actor::text;
   votes:=votes||jsonb_build_array(jsonb_build_object('member',actor,'decision',command->>'decision','note',trim(coalesce(command->>'note','')),'at',now()));
   target:=jsonb_set(target,'{votes}',votes);
   if typ='proposal_vote' then
    target:=jsonb_set(target,'{status}',to_jsonb(case when exists(select 1 from jsonb_array_elements(votes) v where v->>'decision'='changes') then 'changes' when jsonb_array_length(votes)=jsonb_array_length(target->'participants') then 'approved' else 'pending' end));
   end if;
  end if;
  st:=jsonb_set(st,array[bucket,idx::text],target);
 else raise exception 'Unknown review action.';
 end if;
 st:=jsonb_set(st,'{version}',to_jsonb(expected_version+1));
 update month_reviews r set state=st where r.household_id=house;
end $$;
revoke all on function public.month_review_snapshot(uuid),public.month_review_apply(uuid,jsonb,integer) from public,anon;
grant execute on function public.month_review_snapshot(uuid),public.month_review_apply(uuid,jsonb,integer) to authenticated;
