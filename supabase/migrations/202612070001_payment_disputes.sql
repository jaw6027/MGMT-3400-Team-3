create table public.payment_disputes (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  repayment_id uuid not null references public.repayments(id) on delete cascade,
  opened_by uuid not null references public.members(id),
  reason text not null check (char_length(reason) between 1 and 500),
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index payment_disputes_one_open
  on public.payment_disputes(repayment_id) where closed_at is null;
create index payment_disputes_household on public.payment_disputes(household_id, id);
alter table public.payment_disputes enable row level security;
revoke all on public.payment_disputes from anon, authenticated;
grant select on public.payment_disputes to authenticated;

create policy payment_disputes_participant_read on public.payment_disputes
for select to authenticated using (
  exists (
    select 1 from public.repayments r
    join public.members m on m.household_id = r.household_id and m.id in (r.from_id, r.to_id)
    where r.id = payment_disputes.repayment_id
      and r.household_id = payment_disputes.household_id
      and m.user_id = auth.uid() and m.left_at is null
  )
);

create function public.payment_dispute_apply(household_id uuid, command jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  house uuid := household_id;
  action text := command->>'type';
  dispute_id uuid := (command->>'id')::uuid;
  actor uuid;
  payment_id uuid;
  target public.repayments%rowtype;
  prior public.payment_disputes%rowtype;
  details text := regexp_replace(coalesce(command->>'reason',''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
begin
  select m.id into actor from public.members m
    where m.household_id = house and m.user_id = auth.uid() and m.left_at is null;
  if actor is null then raise exception 'Join an active household to manage disputes.'; end if;

  if action = 'open' then
    payment_id := (command->>'repayment_id')::uuid;
  elsif action = 'close' then
    select d.repayment_id into payment_id from public.payment_disputes d
      where d.id = dispute_id and d.household_id = house and d.opened_by = actor;
    if not found then raise exception 'Only the person who opened this dispute can close it.'; end if;
  else
    raise exception 'Invalid payment dispute action.';
  end if;

  -- Serialize actions for the same payment and keep the ledger untouched.
  select r.* into target from public.repayments r
    where r.id = payment_id and r.household_id = house for update;
  if not found or actor not in (target.from_id, target.to_id) then
    raise exception 'Only the sender or recipient can dispute this payment.';
  end if;

  if action = 'close' then
    update public.payment_disputes d set closed_at = now()
      where d.id = dispute_id and d.household_id = house and d.opened_by = actor and d.closed_at is null;
    return;
  end if;

  if char_length(details) not between 1 and 500 then
    raise exception 'Enter a reason of 1 to 500 characters.';
  end if;
  select d.* into prior from public.payment_disputes d where d.id = dispute_id;
  if found then
    if prior.repayment_id = payment_id and prior.opened_by = actor and prior.reason = details then return; end if;
    raise exception 'Dispute reference already used.';
  end if;
  if exists (select 1 from public.payment_disputes d where d.repayment_id = payment_id and d.closed_at is null) then
    raise exception 'There is already an open dispute for this payment.';
  end if;
  insert into public.payment_disputes(id, household_id, repayment_id, opened_by, reason)
    values (dispute_id, house, payment_id, actor, details);
end;
$$;
revoke all on function public.payment_dispute_apply(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.payment_dispute_apply(uuid,jsonb) to authenticated;

-- Export the financial activity visible to the caller for this household.
-- Account details, provider identifiers, and other households stay out.
create function public.activity_payment_export(household_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  house uuid := household_id;
  actor uuid;
begin
  select m.id into actor from public.members m
    where m.household_id = house and m.user_id = auth.uid() and m.left_at is null;
  if actor is null then raise exception 'Join an active household to export activity.'; end if;

  return jsonb_build_object(
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'from', p.from_id, 'to', coalesce(p.recipient_id::text, 'app'),
        'cents', p.cents, 'fee', case when p.from_id = actor then p.fee end,
        'method', p.funding, 'status', p.status, 'created', p.created_at,
        'completed', p.completed_at, 'request', p.request_id
      ) order by p.created_at desc, p.id)
      from public.payment_orders p where p.household_id = house and actor in (p.from_id, p.recipient_id)
    ), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'requester', r.requester_id, 'payer', r.payer_id, 'cents', r.cents,
        'note', r.note, 'expenseId', r.expense_id, 'canceled', r.canceled, 'created_at', r.created_at
      ) order by r.created_at desc, r.id)
      from public.payment_requests r where r.household_id = house and actor in (r.requester_id, r.payer_id)
    ), '[]'::jsonb),
    'dues', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'recipient', coalesce(d.recipient_id::text, 'app'), 'cents', d.cents,
        'label', d.label, 'category', d.category, 'day', d.due_day, 'automatic', d.automatic,
        'paused', d.paused, 'created_at', d.created_at
      ) order by d.created_at desc, d.id)
      from public.payment_dues d where d.household_id = house and d.user_id = auth.uid()
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.activity_payment_export(uuid) from public, anon, authenticated;
grant execute on function public.activity_payment_export(uuid) to authenticated;
