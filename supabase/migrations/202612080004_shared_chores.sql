alter table public.chores
 drop constraint chores_assignment_mode_check,
 add constraint chores_assignment_mode_check
  check (assignment_mode in ('fixed','rotate','together')),
 drop constraint one_time_chores_are_custom_and_fixed,
 add constraint one_time_chores_are_custom_and_not_rotating
  check (frequency<>'One-time' or (catalog_id is null and assignment_mode in ('fixed','together')));

alter table public.chore_completions add column completed_by_ids uuid[];
update public.chore_completions set completed_by_ids=array[completed_by];
alter table public.chore_completions
 alter column completed_by_ids set not null,
 add constraint chore_completion_has_participant
  check (cardinality(completed_by_ids)>0 and completed_by_ids[1] is not distinct from completed_by);

create or replace function public.save_chore(payload jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare house uuid:=(payload->>'household_id')::uuid; cid uuid:=(payload->>'id')::uuid; old public.chores;
 cat text:=nullif(payload->>'catalog_id',''); label text:=regexp_replace(trim(payload->>'name'),'\s+',' ','g');
 roster uuid[]; buyer uuid:=(payload->>'assigned_to')::uuid; mode text:=payload->>'assignment_mode'; freq text:=payload->>'frequency';
 due_date date:=(payload->>'next_due_date')::date; anchor_date date;
begin
 if not public.is_member(house) then raise exception 'Join this household before changing its chores.'; end if;
 select * into old from public.chores where id=cid for update;
 if found and old.household_id<>house then raise exception 'This chore belongs to another household.'; end if;
 if old.id is not null and (payload->>'version')::integer is distinct from old.version then raise exception 'This chore changed. Close and reopen it before saving.'; end if;
 if jsonb_typeof(payload->'member_ids') is distinct from 'array' then raise exception 'Choose current household members for this chore.'; end if;
 select array_agg(value::uuid order by ord) into roster from jsonb_array_elements_text(payload->'member_ids') with ordinality as r(value,ord);
 if coalesce(cardinality(roster),0)=0 or cardinality(roster)<>(select count(distinct x) from unnest(roster) x) then raise exception 'Choose unique household members for this chore.'; end if;
 if exists(select 1 from unnest(roster) r where not exists(select 1 from public.members m where m.id=r and m.household_id=house and m.left_at is null)) then raise exception 'Choose current household members for this chore.'; end if;
 if mode is null or mode not in ('fixed','rotate','together') then raise exception 'Choose a fixed member, a rotation, or a group.'; end if;
 if mode='fixed' and cardinality(roster)<>1 then raise exception 'Choose one fixed member.'; end if;
 if mode='rotate' and cardinality(roster)<2 then raise exception 'Choose at least two roommates to take turns.'; end if;
 if mode='together' and cardinality(roster)<2 then raise exception 'Choose at least two roommates to work together.'; end if;
 if buyer is null or not (buyer=any(roster)) then raise exception 'Choose whose turn comes first.'; end if;
 if freq is null or freq not in ('Daily','Weekly','Biweekly','Monthly','Yearly','One-time') then raise exception 'Choose Daily, Weekly, Biweekly, Monthly, Yearly, or One-time.'; end if;
 if freq='One-time' and (cat is not null or mode='rotate') then raise exception 'Choose a custom chore and one roommate or a group for a one-time task.'; end if;
 if freq='Yearly' then
  if cat is not null then raise exception 'Choose a custom chore for a yearly task.'; end if;
  anchor_date:=case when old.frequency='Yearly' and old.next_due_date=due_date then old.yearly_anchor else due_date end;
 end if;
 if cat is not null then select name into label from public.chore_catalog where id=cat; if not found then raise exception 'Choose a listed chore or add a custom chore.'; end if; end if;
 insert into public.chores(id,household_id,catalog_id,name,frequency,assignment_mode,member_ids,assigned_to,next_due_date,yearly_anchor,created_by)
 values(cid,house,cat,label,freq,mode,roster,buyer,due_date,anchor_date,auth.uid())
 on conflict(id) do update set catalog_id=excluded.catalog_id,name=excluded.name,frequency=excluded.frequency,assignment_mode=excluded.assignment_mode,member_ids=excluded.member_ids,assigned_to=excluded.assigned_to,next_due_date=excluded.next_due_date,yearly_anchor=excluded.yearly_anchor,version=chores.version+1,updated_at=now()
 where chores.household_id=house and chores.version=(payload->>'version')::integer;
 if not found then raise exception 'This chore changed. Close and reopen it before saving.'; end if;
 return cid;
end;$$;

create function public.log_chore_completion_with_members(completion_id uuid,chore_id uuid,completed_on date,expected_version integer,client_timezone text,completion_member_ids uuid[])
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare item public.chores; previous public.chore_completions; actor uuid; roster uuid[]; scheduled uuid; next_member uuid; latest date; advances boolean; next_due date; at_index integer; years_to_add integer; participants uuid[]; rotation_member uuid;
begin
 select * into item from public.chores where id=chore_id for update;
 if not found or not public.is_member(item.household_id) then raise exception 'This chore is not available to your household.'; end if;
 select id into actor from public.members where household_id=item.household_id and user_id=auth.uid() and left_at is null;
 if actor is null then raise exception 'Join this household before logging a chore.'; end if;
 participants:=coalesce(completion_member_ids,array[actor]);
 if cardinality(participants)=0 or array_ndims(participants)<>1 or array_lower(participants,1)<>1 then
  raise exception 'Choose at least one roommate who completed the chore.';
 end if;
 select * into previous from public.chore_completions where id=completion_id;
 if found then
  if previous.chore_id=item.id and previous.recorded_by=auth.uid() and previous.completed_on=log_chore_completion_with_members.completed_on and previous.completed_by_ids=participants then return previous.id; end if;
  raise exception 'This completion reference is already in use.';
 end if;
 if item.version is distinct from expected_version then raise exception 'This chore changed. Close and reopen it before saving.'; end if;
 if item.archived then raise exception 'Restore this chore before logging a completion.'; end if;
 if client_timezone is null or not exists(select 1 from pg_timezone_names where name=client_timezone) then raise exception 'Choose a valid time zone for this completion.'; end if;
 if completed_on is null or completed_on>(clock_timestamp() at time zone client_timezone)::date then raise exception 'Choose a valid completion date on or before today.'; end if;
 if cardinality(participants)<>(select count(distinct id) from unnest(participants) p(id))
  or exists(select 1 from unnest(participants) p(id) where not exists (
   select 1 from public.members m where m.id=p.id and m.household_id=item.household_id and m.left_at is null
  )) then raise exception 'Choose distinct current household members who completed the chore.'; end if;
 if item.frequency='One-time' and exists(
  select 1 from public.chore_completions c
  where c.chore_id=item.id and c.frequency='One-time' and c.voided_at is null
 ) then raise exception 'This one-time chore has already been completed.'; end if;
 if exists(select 1 from public.chore_completions c where c.chore_id=item.id and c.completed_on=log_chore_completion_with_members.completed_on and c.voided_at is null) then raise exception 'This chore already has a completion recorded for that day.'; end if;
 select array_agg(r.id order by r.ord) into roster from unnest(item.member_ids) with ordinality as r(id,ord) join public.members m on m.id=r.id and m.household_id=item.household_id and m.left_at is null;
 if coalesce(cardinality(roster),0)=0 then raise exception 'Reassign this chore to a current roommate before logging a completion.'; end if;
 scheduled:=case when item.assigned_to=any(roster) then item.assigned_to else roster[1] end;
 next_member:=scheduled;
 if item.assignment_mode='rotate' then
  if scheduled=any(participants) then
   rotation_member:=scheduled;
  else
   select r.id into rotation_member from unnest(roster) with ordinality r(id,ord)
    where r.id=any(participants) order by r.ord limit 1;
  end if;
  at_index:=array_position(roster,coalesce(rotation_member,scheduled));
  next_member:=roster[(at_index % cardinality(roster))+1];
 end if;
 select max(c.completed_on) into latest from public.chore_completions c where c.chore_id=item.id and c.voided_at is null;
 advances:=item.frequency<>'One-time' and (latest is null or completed_on>latest);
 if not advances then
  next_due:=item.next_due_date;
  next_member:=item.assigned_to;
 elsif item.frequency='Yearly' then
  -- Keep the original month and day even after a leap-day anniversary is clamped.
  years_to_add:=greatest(extract(year from item.next_due_date)::integer+1,extract(year from completed_on)::integer)
    -extract(year from item.yearly_anchor)::integer;
  next_due:=(item.yearly_anchor+make_interval(years=>years_to_add))::date;
  if next_due<=completed_on then
   next_due:=(item.yearly_anchor+make_interval(years=>years_to_add+1))::date;
  end if;
 else
  next_due:=case item.frequency when 'Daily' then completed_on+1 when 'Weekly' then completed_on+7 when 'Biweekly' then completed_on+14 when 'Monthly' then (completed_on+interval '1 month')::date end;
 end if;
 insert into public.chore_completions(id,household_id,chore_id,chore_name,completed_by,completed_by_ids,recorded_by,completed_on,scheduled_for,scheduled_member_id,frequency,assignment_mode,before_due_date,before_assigned_to,advanced_schedule,after_version,timezone)
 values(completion_id,item.household_id,item.id,item.name,participants[1],participants,auth.uid(),completed_on,item.next_due_date,scheduled,item.frequency,item.assignment_mode,item.next_due_date,item.assigned_to,advances,item.version+1,client_timezone);
 update public.chores set assigned_to=next_member,next_due_date=next_due,version=version+1,updated_at=now() where id=item.id;
 return completion_id;
end;$$;

revoke all on function public.log_chore_completion_with_members(uuid,uuid,date,integer,text,uuid[]) from public,anon;
grant execute on function public.log_chore_completion_with_members(uuid,uuid,date,integer,text,uuid[]) to authenticated;

-- Older clients still use the recorder as the only participant.
create or replace function public.log_chore_completion(completion_id uuid,chore_id uuid,completed_on date,expected_version integer,client_timezone text default 'UTC')
returns uuid language sql security invoker set search_path=public,pg_temp as $$
 select public.log_chore_completion_with_members($1,$2,$3,$4,$5,null::uuid[])
$$;
