-- R2: report columns + atomic complete_refurbishment (admin refurbishment workflow)

alter table public.refurbishments
  add column if not exists work_performed text null;

alter table public.refurbishments
  add column if not exists test_outcome text null;

comment on column public.refurbishments.work_performed is
  'Repair work performed; newline-separated preset lines and optional custom notes.';

comment on column public.refurbishments.test_outcome is
  'Canonical test result: passed, failed, or not_tested. Null means unset (including legacy rows).';

alter table public.refurbishments
  drop constraint if exists refurbishments_test_outcome_check;

alter table public.refurbishments
  add constraint refurbishments_test_outcome_check
  check (
    test_outcome is null
    or test_outcome in ('passed', 'failed', 'not_tested')
  );

drop function if exists public.complete_refurbishment(
  uuid,
  uuid,
  timestamp with time zone,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text
);

create function public.complete_refurbishment(
  p_refurbishment_id uuid,
  p_expected_bay_id uuid,
  p_expected_updated_at timestamp with time zone,
  p_initial_symptoms text,
  p_error_codes text,
  p_work_needed text,
  p_work_performed text,
  p_cleaning_status text,
  p_test_mode_used text,
  p_test_outcome text,
  p_final_results text,
  p_symptom_option_ids text[] default null,
  p_symptom_notes text default null,
  p_repair_option_ids text[] default null,
  p_repair_notes text default null,
  p_test_method_option_ids text[] default null,
  p_test_method_notes text default null
)
returns table (
  refurbishment_id uuid,
  appliance_id uuid,
  updated_at timestamp with time zone
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_actor uuid;
  v_from_state text;
  v_appliance_id uuid;
  v_bay_id uuid;
  v_refurb_updated_at timestamp with time zone;
  v_new_updated_at timestamp with time zone;
  v_appliance_type text;
  v_appliance_lifecycle text;
  v_appliance_status text;
  v_product_status text;
  v_bay_machine_type text;
  v_refurb_rows integer;
  v_appliance_rows integer;
begin
  v_actor := auth.uid();
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select
    r.status,
    r.appliance_id,
    r.bay_id,
    r.updated_at
  into
    v_from_state,
    v_appliance_id,
    v_bay_id,
    v_refurb_updated_at
  from public.refurbishments as r
  where r.id = p_refurbishment_id
  for update;

  if not found then
    raise exception 'Refurbishment not found';
  end if;

  if v_from_state not in ('diagnostic', 'repair', 'testing') then
    raise exception 'Refurbishment is not in an active work status';
  end if;

  if v_bay_id is null or v_bay_id is distinct from p_expected_bay_id then
    raise exception 'Bay assignment mismatch';
  end if;

  if v_refurb_updated_at is distinct from p_expected_updated_at then
    raise exception 'Refurbishment version conflict';
  end if;

  if btrim(coalesce(p_test_mode_used, '')) = '' then
    raise exception 'Test method is required';
  end if;

  if lower(btrim(p_test_mode_used)) = 'not tested' then
    raise exception 'Test method is required';
  end if;

  if p_test_outcome is distinct from 'passed' then
    raise exception 'Test outcome must be passed for completion';
  end if;

  if p_cleaning_status is distinct from 'cleaned'
    and p_cleaning_status is distinct from 'not_needed' then
    raise exception 'Cleaning status must be cleaned or not_needed for completion';
  end if;

  select a.type, a.lifecycle_state, a.status
  into v_appliance_type, v_appliance_lifecycle, v_appliance_status
  from public.appliances as a
  where a.id = v_appliance_id
  for update;

  if not found then
    raise exception 'Appliance not found';
  end if;

  if v_appliance_lifecycle is distinct from 'Refurbishment'
    or v_appliance_status is distinct from 'Draft' then
    raise exception 'Appliance is not Refurbishment/Draft';
  end if;

  if v_appliance_type is distinct from 'Washer'
    and v_appliance_type is distinct from 'Dryer' then
    raise exception 'Appliance type is not supported for bay assignment';
  end if;

  select b.machine_type
  into v_bay_machine_type
  from public.bays as b
  where b.id = v_bay_id;

  if not found then
    raise exception 'Bay not found';
  end if;

  if v_appliance_type is distinct from v_bay_machine_type then
    raise exception 'Appliance type mismatch for bay';
  end if;

  select p.status
  into v_product_status
  from public.products as p
  where p.id = v_appliance_id
  for update;

  if not found then
    raise exception 'Product mirror not found';
  end if;

  if v_product_status is distinct from 'Draft' then
    raise exception 'Product mirror is not Draft';
  end if;

  update public.refurbishments as r
  set
    initial_symptoms = p_initial_symptoms,
    error_codes = p_error_codes,
    work_needed = p_work_needed,
    work_performed = p_work_performed,
    cleaning_status = p_cleaning_status,
    test_mode_used = p_test_mode_used,
    test_outcome = p_test_outcome,
    final_results = p_final_results,
    symptom_option_ids = p_symptom_option_ids,
    symptom_notes = p_symptom_notes,
    repair_option_ids = p_repair_option_ids,
    repair_notes = p_repair_notes,
    test_method_option_ids = p_test_method_option_ids,
    test_method_notes = p_test_method_notes,
    status = 'completed',
    bay_id = null
  where r.id = p_refurbishment_id;

  get diagnostics v_refurb_rows = row_count;
  if v_refurb_rows <> 1 then
    raise exception 'Failed to update refurbishment';
  end if;

  select r.updated_at
  into v_new_updated_at
  from public.refurbishments as r
  where r.id = p_refurbishment_id;

  insert into public.refurbishment_state_history (
    refurbishment_id,
    from_state,
    to_state,
    changed_by,
    reason
  )
  values (
    p_refurbishment_id,
    v_from_state,
    'completed',
    v_actor,
    'Refurbishment completed'
  );

  update public.appliances as a
  set lifecycle_state = 'Listed'
  where a.id = v_appliance_id
    and a.lifecycle_state = 'Refurbishment'
    and a.status = 'Draft';

  get diagnostics v_appliance_rows = row_count;
  if v_appliance_rows <> 1 then
    raise exception 'Failed to update appliance lifecycle';
  end if;

  insert into public.appliance_state_history (
    appliance_id,
    from_state,
    to_state,
    changed_by,
    reason
  )
  values (
    v_appliance_id,
    'Refurbishment',
    'Listed',
    v_actor,
    'Refurbishment completed'
  );

  return query
  select p_refurbishment_id, v_appliance_id, v_new_updated_at;
end;
$$;

revoke all on function public.complete_refurbishment(
  uuid, uuid, timestamp with time zone,
  text, text, text, text, text, text, text, text,
  text[], text, text[], text, text[], text
) from public;

revoke all on function public.complete_refurbishment(
  uuid, uuid, timestamp with time zone,
  text, text, text, text, text, text, text, text,
  text[], text, text[], text, text[], text
) from anon;

grant execute on function public.complete_refurbishment(
  uuid, uuid, timestamp with time zone,
  text, text, text, text, text, text, text, text,
  text[], text, text[], text, text[], text
) to authenticated;

-- Standardized option catalog. Identifiers are stable; labels are display-only.
create table if not exists public.refurbishment_option_catalog (
  option_id text primary key,
  kind text not null,
  machine_type text null,
  label text not null,
  sort_order integer not null,
  constraint refurbishment_option_catalog_kind_check
    check (kind in ('symptom', 'repair', 'test_method')),
  constraint refurbishment_option_catalog_machine_type_check
    check (machine_type is null or machine_type in ('Washer', 'Dryer'))
);

alter table public.refurbishments
  add column if not exists symptom_option_ids text[] null,
  add column if not exists symptom_notes text null,
  add column if not exists repair_option_ids text[] null,
  add column if not exists repair_notes text null,
  add column if not exists test_method_option_ids text[] null,
  add column if not exists test_method_notes text null;

insert into public.refurbishment_option_catalog (option_id, kind, machine_type, label, sort_order)
values
  ('symptom.washer.not_draining', 'symptom', 'Washer', 'Not draining', 10),
  ('symptom.washer.not_spinning', 'symptom', 'Washer', 'Not spinning', 20),
  ('symptom.washer.leaking', 'symptom', 'Washer', 'Leaking', 30),
  ('symptom.dryer.no_heat', 'symptom', 'Dryer', 'No heat', 10),
  ('symptom.dryer.drum_not_turning', 'symptom', 'Dryer', 'Drum not turning', 20),
  ('symptom.dryer.long_dry_time', 'symptom', 'Dryer', 'Long dry time', 30),
  ('symptom.shared.no_power', 'symptom', null, 'No power', 40),
  ('symptom.shared.noise', 'symptom', null, 'Noise', 50),
  ('symptom.shared.no_fault_found', 'symptom', null, 'No fault found', 60),
  ('repair.cleared_obstruction', 'repair', null, 'Cleared obstruction', 10),
  ('repair.replaced_part', 'repair', null, 'Replaced part', 20),
  ('repair.adjusted_component', 'repair', null, 'Adjusted component', 30),
  ('repair.cleaned', 'repair', null, 'Cleaned', 40),
  ('repair.no_repair_needed', 'repair', null, 'No repair needed', 50),
  ('test.shared.diagnostic_mode', 'test_method', null, 'Diagnostic mode', 10),
  ('test.shared.full_cycle', 'test_method', null, 'Full cycle', 20),
  ('test.washer.drain_spin', 'test_method', 'Washer', 'Drain/spin', 30),
  ('test.dryer.heat_cycle', 'test_method', 'Dryer', 'Heat cycle', 30)
on conflict (option_id) do update
set kind = excluded.kind,
    machine_type = excluded.machine_type,
    label = excluded.label,
    sort_order = excluded.sort_order;

alter table public.refurbishment_option_catalog enable row level security;

drop policy if exists refurbishment_option_catalog_read on public.refurbishment_option_catalog;
create policy refurbishment_option_catalog_read
  on public.refurbishment_option_catalog
  for select
  to authenticated
  using (true);

grant select on public.refurbishment_option_catalog to authenticated;