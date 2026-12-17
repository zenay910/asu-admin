-- R2 verification script (disposable database only).
--
-- INSTRUCTION: Apply migration 20261216190000_refurbishment_completion.sql first, then run
-- this entire file inside a single transaction on a throwaway Postgres/Supabase instance.
-- Do not run against production. Do not COMMIT.
--
--   BEGIN;
--   \i supabase_postgresql/verification/20261216190000_complete_refurbishment.sql
--   ROLLBACK;

begin;

do $$
declare
  v_user_id uuid := 'aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee';
  v_appliance_id uuid := gen_random_uuid();
  v_refurb_id uuid := gen_random_uuid();
  v_bay_id uuid;
  v_version timestamp with time zone;
  v_hist_refurb integer;
  v_hist_appliance integer;
  v_status text;
  v_bay_after uuid;
  v_lifecycle text;
  v_product_status text;
begin
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_user_id)::text,
    true
  );

  select id into v_bay_id
  from public.bays
  where machine_type = 'Washer' and position = 3
  limit 1;

  if v_bay_id is null then
    raise exception 'VERIFY SETUP FAILED: seed Washer Bay 3 not found';
  end if;

  insert into public.appliances (
    id,
    title,
    brand,
    price,
    model_number,
    type,
    lifecycle_state,
    status
  )
  values (
    v_appliance_id,
    'R2 verify appliance',
    'Verify',
    0,
    'R2-VERIFY',
    'Washer',
    'Refurbishment',
    'Draft'
  );

  insert into public.products (
    id,
    title,
    brand,
    price,
    model_number,
    type,
    status
  )
  values (
    v_appliance_id,
    'R2 verify appliance',
    'Verify',
    0,
    'R2-VERIFY',
    'Washer',
    'Draft'
  );

  insert into public.refurbishments (
    id,
    appliance_id,
    bay_id,
    status,
    updated_at,
    test_mode_used,
    cleaning_status,
    test_outcome
  )
  values (
    v_refurb_id,
    v_appliance_id,
    v_bay_id,
    'testing',
    now(),
    'Full cycle',
    'cleaned',
    null
  )
  returning updated_at into v_version;

  -- 1) Anonymous denial
  begin
    perform set_config('request.jwt.claims', '', true);
    perform public.complete_refurbishment(
      v_refurb_id,
      v_bay_id,
      v_version,
      null,
      null,
      null,
      null,
      'cleaned',
      'Full cycle',
      'passed',
      null
    );
    raise exception 'VERIFY FAIL: anonymous complete_refurbishment should be denied';
  exception
    when others then
      if sqlerrm not like '%Authentication required%' then
        raise exception 'VERIFY FAIL: anonymous denial expected Authentication required, got %', sqlerrm;
      end if;
  end;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_user_id)::text,
    true
  );

  -- 2) Failed outcome rejected
  begin
    perform public.complete_refurbishment(
      v_refurb_id,
      v_bay_id,
      v_version,
      null,
      null,
      null,
      null,
      'cleaned',
      'Full cycle',
      'failed',
      null
    );
    raise exception 'VERIFY FAIL: failed test_outcome should be rejected';
  exception
    when others then
      if sqlerrm not like '%Test outcome must be passed%' then
        raise exception 'VERIFY FAIL: failed outcome message mismatch: %', sqlerrm;
      end if;
  end;

  -- 3) Missing product mirror
  delete from public.products where id = v_appliance_id;

  begin
    perform public.complete_refurbishment(
      v_refurb_id,
      v_bay_id,
      v_version,
      null,
      null,
      null,
      null,
      'cleaned',
      'Full cycle',
      'passed',
      null
    );
    raise exception 'VERIFY FAIL: missing product should be rejected';
  exception
    when others then
      if sqlerrm not like '%Product mirror not found%' then
        raise exception 'VERIFY FAIL: missing product message mismatch: %', sqlerrm;
      end if;
  end;

  insert into public.products (
    id,
    title,
    brand,
    price,
    model_number,
    type,
    status
  )
  values (
    v_appliance_id,
    'R2 verify appliance',
    'Verify',
    0,
    'R2-VERIFY',
    'Washer',
    'Draft'
  );

  -- 4) Stale version
  begin
    perform public.complete_refurbishment(
      v_refurb_id,
      v_bay_id,
      v_version - interval '1 second',
      null,
      null,
      null,
      null,
      'cleaned',
      'Full cycle',
      'passed',
      null
    );
    raise exception 'VERIFY FAIL: stale timestamp should be rejected';
  exception
    when others then
      if sqlerrm not like '%version conflict%' then
        raise exception 'VERIFY FAIL: stale version message mismatch: %', sqlerrm;
      end if;
  end;

  -- 5) Wrong bay id
  begin
    perform public.complete_refurbishment(
      v_refurb_id,
      gen_random_uuid(),
      v_version,
      null,
      null,
      null,
      null,
      'cleaned',
      'Full cycle',
      'passed',
      null
    );
    raise exception 'VERIFY FAIL: wrong bay should be rejected';
  exception
    when others then
      if sqlerrm not like '%Bay assignment mismatch%' then
        raise exception 'VERIFY FAIL: bay mismatch message mismatch: %', sqlerrm;
      end if;
  end;

  -- 6) Forced refurb history failure rolls back (bay stays occupied)
  create or replace function public._r2_verify_fail_refurb_history()
  returns trigger
  language plpgsql
  as $trg$
  begin
    raise exception 'R2 forced refurb history failure';
  end;
  $trg$;

  drop trigger if exists _r2_verify_fail_refurb_history on public.refurbishment_state_history;
  create trigger _r2_verify_fail_refurb_history
    before insert on public.refurbishment_state_history
    for each row
    execute function public._r2_verify_fail_refurb_history();

  begin
    perform public.complete_refurbishment(
      v_refurb_id,
      v_bay_id,
      v_version,
      'Not draining',
      null,
      null,
      'Cleared obstruction',
      'cleaned',
      'Full cycle',
      'passed',
      null
    );
    raise exception 'VERIFY FAIL: forced history failure should abort completion';
  exception
    when others then
      if sqlerrm not like '%R2 forced refurb history failure%' then
        raise exception 'VERIFY FAIL: forced history got %', sqlerrm;
      end if;
  end;

  drop trigger if exists _r2_verify_fail_refurb_history on public.refurbishment_state_history;
  drop function if exists public._r2_verify_fail_refurb_history();

  select status, bay_id into v_status, v_bay_after
  from public.refurbishments
  where id = v_refurb_id;

  if v_status <> 'testing' or v_bay_after is distinct from v_bay_id then
    raise exception 'VERIFY FAIL: rollback should leave bay occupied in testing (status=%, bay=%)', v_status, v_bay_after;
  end if;

  select count(*) into v_hist_refurb
  from public.refurbishment_state_history
  where refurbishment_id = v_refurb_id;

  if v_hist_refurb <> 0 then
    raise exception 'VERIFY FAIL: forced failure should not insert refurbishment history';
  end if;

  -- 7) Successful completion
  perform public.complete_refurbishment(
    v_refurb_id,
    v_bay_id,
    v_version,
    'Not draining',
    null,
    null,
    'Cleared obstruction',
    'cleaned',
    'Full cycle',
    'passed',
    null
  );

  select status, bay_id, updated_at into v_status, v_bay_after, v_version
  from public.refurbishments
  where id = v_refurb_id;

  if v_status <> 'completed' or v_bay_after is not null then
    raise exception 'VERIFY FAIL: completion should free bay and mark completed';
  end if;

  select lifecycle_state into v_lifecycle
  from public.appliances
  where id = v_appliance_id;

  if v_lifecycle <> 'Listed' then
    raise exception 'VERIFY FAIL: appliance should be Listed, got %', v_lifecycle;
  end if;

  select status into v_product_status
  from public.products
  where id = v_appliance_id;

  if v_product_status <> 'Draft' then
    raise exception 'VERIFY FAIL: product mirror should remain Draft, got %', v_product_status;
  end if;

  select count(*) into v_hist_refurb
  from public.refurbishment_state_history
  where refurbishment_id = v_refurb_id and to_state = 'completed';

  select count(*) into v_hist_appliance
  from public.appliance_state_history
  where appliance_id = v_appliance_id and to_state = 'Listed';

  if v_hist_refurb <> 1 or v_hist_appliance <> 1 then
    raise exception 'VERIFY FAIL: expected one refurb and one appliance history row';
  end if;

  -- 8) Second completion rejected
  begin
    perform public.complete_refurbishment(
      v_refurb_id,
      v_bay_id,
      v_version,
      null,
      null,
      null,
      null,
      'cleaned',
      'Full cycle',
      'passed',
      null
    );
    raise exception 'VERIFY FAIL: second completion should be rejected';
  exception
    when others then
      if sqlerrm not like '%active work status%' then
        raise exception 'VERIFY FAIL: second completion message mismatch: %', sqlerrm;
      end if;
  end;

  raise notice 'R2 VERIFY PASS: all complete_refurbishment checks succeeded (transaction will ROLLBACK)';
end;
$$;

rollback;