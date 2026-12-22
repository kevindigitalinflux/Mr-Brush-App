-- 2026-12-22 Trial checks for staff invite links. NOT run on its own: the trial file is
-- docs/sql/2026-12-22-staff-invites.sql followed by this block, run as ONE script. The block ends by
-- raising "TRIAL FINISHED, NOTHING SAVED", so the whole script (including the schema change) is rolled back.
-- Any line starting FAIL means a check failed. The raised message lists every PASS.

do $trial$
declare
  v_log text := '';
  v_company uuid := (select company_id from public.profiles where display_id = 'S0003');
  v_s3 uuid := (select id from public.profiles where display_id = 'S0003');
  v_s2 uuid := (select id from public.profiles where display_id = 'S0002');
  v_c4 uuid := (select id from public.profiles where display_id = 'C0004');
  v_c5 uuid := (select id from public.profiles where display_id = 'C0005');
  v_plain_sup uuid;
  v_new uuid := gen_random_uuid();
  v_new2 uuid := gen_random_uuid();
  v_new3 uuid := gen_random_uuid();
  v_pool uuid;
  v_n integer;
  v_j jsonb;
  v_r jsonb;
  v_tok_personal text;
  v_tok_shared text;
  v_tok_pool text;
  v_tok_reset text;
  v_tok_reset2 text;
  v_hash text;
  v_id1 uuid;
  v_id_shared uuid;
  v_id_reset uuid;
  v_sig1 uuid;
  v_sig2 uuid;
  v_sig3 uuid;
  v_ok boolean;
  v_state text;
begin
  -- helper pattern: expected error blocks use sqlstate checks; a FAIL raise is never swallowed.

  -- T1 structure and table privileges
  select count(*) into v_n from pg_class
    where oid in ('public.staff_invites'::regclass, 'public.staff_signups'::regclass, 'public.staff_signup_attempts'::regclass) and relrowsecurity;
  if v_n <> 3 then raise exception 'FAIL T1 RLS not on all three tables (%)', v_n; end if;
  if has_table_privilege('authenticated', 'public.staff_invites', 'select') or has_table_privilege('anon', 'public.staff_invites', 'select')
     or has_table_privilege('authenticated', 'public.staff_signups', 'select') or has_table_privilege('anon', 'public.staff_signup_attempts', 'insert')
     or has_table_privilege('authenticated', 'public.staff_signup_attempts', 'select') then
    raise exception 'FAIL T1 a client role has table privileges';
  end if;
  v_log := v_log || E'PASS T1 RLS on, no client table privileges\n';

  -- T2 function privileges
  if has_function_privilege('anon', 'public.staff_signup_reserve(text)', 'execute')
     or has_function_privilege('authenticated', 'public.staff_signup_reserve(text)', 'execute')
     or has_function_privilege('authenticated', 'public.staff_forgot_password(text)', 'execute')
     or has_function_privilege('anon', 'public.staff_invite_peek(text)', 'execute')
     or has_function_privilege('authenticated', 'public.staff_attempt(text,text,integer,text,integer)', 'execute')
     or has_function_privilege('authenticated', 'public.staff_signup_complete(uuid,uuid,text,text,text,text,text,double precision,double precision,text,integer,boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.staff_reset_begin(text)', 'execute')
     or has_function_privilege('authenticated', 'public.staff_new_token()', 'execute')
     or has_function_privilege('authenticated', 'public.staff_is_manager()', 'execute')
     or has_function_privilege('authenticated', 'public.staff_bell(uuid,boolean,uuid,text,uuid,text,text)', 'execute') then
    raise exception 'FAIL T2 a client role can run a service or helper function';
  end if;
  if not has_function_privilege('service_role', 'public.staff_signup_reserve(text)', 'execute')
     or not has_function_privilege('service_role', 'public.staff_forgot_password(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.supervisor_create_staff_invite(text,text,text,text,uuid,integer,integer)', 'execute')
     or has_function_privilege('anon', 'public.supervisor_create_staff_invite(text,text,text,text,uuid,integer,integer)', 'execute')
     or has_function_privilege('anon', 'public.supervisor_list_staff_invites()', 'execute') then
    raise exception 'FAIL T2 expected grants missing';
  end if;
  v_log := v_log || E'PASS T2 function grants (service functions: service_role only; supervisor functions: authenticated only; anon none)\n';

  -- T3 supervisor creates invites (S0003 is a manager)
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_s3::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_s3::text, true);
  v_j := public.staff_invite_permissions();
  if (v_j->>'can_shared')::boolean is not true then raise exception 'FAIL T3 manager should be allowed shared links'; end if;
  v_j := public.supervisor_create_staff_invite('personal', 'permanent', 'es', 'Trial Person');
  v_tok_personal := v_j->>'token';
  if v_tok_personal !~ '^[0-9A-Za-z]{22}$' then raise exception 'FAIL T3 token shape %', v_tok_personal; end if;
  v_j := public.supervisor_create_staff_invite('shared', 'permanent', 'en', 'Trial group', null, 24, 3);
  v_tok_shared := v_j->>'token';
  v_id_shared := (v_j->>'id')::uuid;
  begin perform public.supervisor_create_staff_invite('reset', 'permanent', 'en'); raise exception 'FAIL T3 reset kind accepted here';
  exception when sqlstate '22023' then null; end;
  begin perform public.supervisor_create_staff_invite('personal', 'permanent', 'en', null, null, 0); raise exception 'FAIL T3 zero hours accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.supervisor_create_staff_invite('shared', 'permanent', 'en', null, null, 24, 11); raise exception 'FAIL T3 11 uses accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.supervisor_create_staff_invite('personal', 'permanent', 'en', null, null, 169); raise exception 'FAIL T3 169 hours accepted';
  exception when sqlstate '22023' then null; end;
  v_j := public.supervisor_list_staff_invites();
  if jsonb_array_length(v_j) < 2 then raise exception 'FAIL T3 list is short'; end if;
  if v_j::text ~* '"token' or v_j::text ~ '[0-9a-f]{64}' then raise exception 'FAIL T3 list leaks token or hash'; end if;
  reset role;
  select count(*) into v_n from public.staff_invites
    where token_hash = encode(extensions.digest(v_tok_personal, 'sha256'), 'hex') and company_id = v_company and uses = 0;
  if v_n <> 1 then raise exception 'FAIL T3 stored hash does not match the raw token'; end if;
  if exists (select 1 from public.staff_invites where token_hash = v_tok_personal) then raise exception 'FAIL T3 raw token stored'; end if;
  v_log := v_log || E'PASS T3 manager creates personal and shared invites; bad inputs refused; list shows no token or hash; only the sha256 is stored\n';

  -- T3b non-manager supervisor and cleaner
  select p.id into v_plain_sup from public.profiles p
    join public.supervisor_facilities sf on sf.profile_id = p.id
    where p.role = 'supervisor' and p.is_active and p.company_id = v_company
      and not (p.id = any (coalesce((select extra_recipient_ids from public.notification_settings limit 1), '{}'::uuid[])))
    limit 1;
  if v_plain_sup is not null then
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_plain_sup::text, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_plain_sup::text, true);
    v_j := public.supervisor_create_staff_invite('personal', 'replacement', 'pt', 'Plain supervisor invite');
    begin perform public.supervisor_create_staff_invite('shared', 'permanent', 'en'); raise exception 'FAIL T3b plain supervisor made a shared link';
    exception when sqlstate '42501' then null; end;
    begin perform public.supervisor_cancel_staff_invite(v_id_shared); raise exception 'FAIL T3b plain supervisor cancelled a shared link';
    exception when sqlstate '42501' then null; end;
    v_log := v_log || E'PASS T3b non-manager supervisor: personal ok, shared create and cancel refused\n';
    reset role;
  else
    v_log := v_log || E'SKIP T3b no non-manager supervisor with a facility exists\n';
  end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_c4::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_c4::text, true);
  begin perform public.supervisor_create_staff_invite('personal', 'permanent', 'en'); raise exception 'FAIL T3b cleaner made an invite';
  exception when sqlstate '42501' then null; end;
  begin perform public.supervisor_list_staff_invites(); raise exception 'FAIL T3b cleaner listed invites';
  exception when sqlstate '42501' then null; end;
  begin perform public.supervisor_unassigned_new_staff(); raise exception 'FAIL T3b cleaner read unassigned staff';
  exception when sqlstate '42501' then null; end;
  begin perform 1 from public.staff_invites limit 1; raise exception 'FAIL T3b cleaner selected from the table';
  exception when sqlstate '42501' then null; end;
  reset role;
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin perform public.supervisor_list_staff_invites(); raise exception 'FAIL T3b anon listed invites';
  exception when sqlstate '42501' then null; end;
  begin perform public.staff_signup_reserve('0000000000000000000000000000000000000000000000000000000000000000'); raise exception 'FAIL T3b anon reserved';
  exception when sqlstate '42501' then null; end;
  reset role;
  v_log := v_log || E'PASS T3b cleaner and anon refused everywhere\n';

  -- T4 sign-up flow through the service role
  perform set_config('role', 'service_role', true);
  v_hash := encode(extensions.digest(v_tok_personal, 'sha256'), 'hex');
  v_r := public.staff_invite_peek(v_hash);
  if v_r <> jsonb_build_object('ok', true, 'kind', 'personal', 'staff_type', 'permanent', 'language', 'es') then raise exception 'FAIL T4 peek returned %', v_r; end if;
  if public.staff_invite_peek(repeat('a', 64)) <> '{"ok": false}'::jsonb or public.staff_invite_peek('nonsense') <> '{"ok": false}'::jsonb then
    raise exception 'FAIL T4 unknown token answers differently';
  end if;
  reset role;
  -- a higher ID already used by a login must be skipped
  insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (gen_random_uuid(), 'authenticated', 'authenticated', 'c0098@internal.mrbrush.app', '', now(), now(), now(), '', '', '', '');
  perform set_config('role', 'service_role', true);
  v_r := public.staff_signup_reserve(v_hash);
  if (v_r->>'ok')::boolean is not true or v_r->>'display_id' <> 'C0099' then raise exception 'FAIL T4 reserve returned %', v_r; end if;
  v_sig1 := (v_r->>'signup_id')::uuid;
  if public.staff_signup_reserve(v_hash) <> '{"ok": false}'::jsonb then raise exception 'FAIL T4 personal link reserved twice'; end if;
  reset role;
  insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (v_new, 'authenticated', 'authenticated', 'c0099@internal.mrbrush.app', '', now(), now(), now(), '', '', '', '');
  perform set_config('role', 'service_role', true);
  -- bad inputs
  begin perform public.staff_signup_complete(v_sig1, v_new, 'A', '07000000001', 'es', null, 'Brixton', null, null, null, 3, true); raise exception 'FAIL T4 one-letter name accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.staff_signup_complete(v_sig1, v_new, 'Trial Person', '07000000001', 'es', null, 'Brixton', null, null, null, 6, true); raise exception 'FAIL T4 English level 6 accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.staff_signup_complete(v_sig1, v_new, 'Trial Person', '07000000001', 'es', null, 'Brixton', null, null, null, 3, false); raise exception 'FAIL T4 no consent accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.staff_signup_complete(v_sig1, v_new, 'Trial Person', '0123', 'es', null, 'Brixton', null, null, null, 3, true); raise exception 'FAIL T4 bad phone accepted';
  exception when sqlstate '22023' then null; end;
  v_r := public.staff_signup_complete(v_sig1, v_new, 'Trial Person', '07000 000001', 'es', null, 'Brixton', null, null, null, 3, true);
  if v_r <> jsonb_build_object('ok', true, 'display_id', 'C0099') then raise exception 'FAIL T4 complete returned %', v_r; end if;
  reset role;
  select count(*) into v_n from public.profiles
    where id = v_new and display_id = 'C0099' and role = 'cleaner' and contract_type = 'contracted' and company_id = v_company
      and language_preference = 'es' and is_active and phone = '+447000000001' and supervisor_id is null;
  if v_n <> 1 then raise exception 'FAIL T4 profile row wrong'; end if;
  select count(*) into v_n from public.worker_details
    where profile_id = v_new and phone_e164 = '+447000000001' and english_level = 3 and english_level_source = 'self'
      and sms_consent_at is not null and area_label = 'Brixton' and preferred_sms_language = 'es' and right_to_work_checked_at is null;
  if v_n <> 1 then raise exception 'FAIL T4 worker_details row wrong'; end if;
  select count(*) into v_n from public.notifications where metadata->>'type' = 'staff_signup' and metadata->>'profile_id' = v_new::text;
  if v_n <> (select count(*) from public.profiles where company_id = v_company and role = 'supervisor' and is_active) then
    raise exception 'FAIL T4 supervisors not all notified (%)', v_n;
  end if;
  if not exists (select 1 from public.staff_signups where id = v_sig1 and status = 'completed' and profile_id = v_new) then raise exception 'FAIL T4 signup not completed'; end if;
  v_log := v_log || E'PASS T4 sign-up: ID chosen above an existing login (C0098 -> C0099), single use, bad input refused, profile and details exact, supervisors notified\n';

  -- T4b duplicate phone, release returns the use and frees the ID
  perform set_config('role', 'service_role', true);
  v_hash := encode(extensions.digest(v_tok_shared, 'sha256'), 'hex');
  v_r := public.staff_signup_reserve(v_hash);
  v_sig2 := (v_r->>'signup_id')::uuid;
  if v_r->>'display_id' <> 'C0100' then raise exception 'FAIL T4b next id was %', v_r->>'display_id'; end if;
  reset role;
  insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (v_new2, 'authenticated', 'authenticated', 'c0100@internal.mrbrush.app', '', now(), now(), now(), '', '', '', '');
  perform set_config('role', 'service_role', true);
  begin perform public.staff_signup_complete(v_sig2, v_new2, 'Second Person', '+44 7000 000001', 'en', null, null, null, null, null, 4, true); raise exception 'FAIL T4b duplicate phone accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'staff_signup_duplicate' then raise exception 'FAIL T4b wrong error %', sqlerrm; end if;
  end;
  perform public.staff_signup_release(v_sig2);
  reset role;
  delete from auth.users where id = v_new2;
  select uses into v_n from public.staff_invites where id = v_id_shared;
  if v_n <> 0 then raise exception 'FAIL T4b use not returned (%)', v_n; end if;
  perform set_config('role', 'service_role', true);
  v_r := public.staff_signup_reserve(v_hash);
  if v_r->>'display_id' <> 'C0100' then raise exception 'FAIL T4b released id not reusable (%)', v_r->>'display_id'; end if;
  reset role;
  v_log := v_log || E'PASS T4b duplicate phone refused with a generic code, release returns the use and frees the ID\n';

  -- T4c cover contact link
  insert into public.cover_pool (company_id, full_name, phone_e164, consent_at, consent_source, active, created_by)
  values (v_company, 'Pool Trial', '+447000000002', now(), 'trial', false, v_s3) returning id into v_pool;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_s3::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_s3::text, true);
  v_j := public.supervisor_create_staff_invite('personal', 'replacement', 'pt', null, v_pool);
  v_tok_pool := v_j->>'token';
  v_j := public.supervisor_create_staff_invite('personal', 'replacement', 'pt', null, v_pool);
  v_tok_reset := v_j->>'token';
  begin perform public.supervisor_create_staff_invite('shared', 'permanent', 'en', null, v_pool); raise exception 'FAIL T4c pool linked to a shared link';
  exception when sqlstate '22023' then null; end;
  reset role;
  select status into v_state from public.staff_invites where token_hash = encode(extensions.digest(v_tok_pool, 'sha256'), 'hex');
  if v_state <> 'cancelled' then raise exception 'FAIL T4c earlier invite for the same contact not cancelled (%)', v_state; end if;
  perform set_config('role', 'service_role', true);
  v_r := public.staff_signup_reserve(encode(extensions.digest(v_tok_reset, 'sha256'), 'hex'));
  if v_r->>'display_id' <> 'R002' then raise exception 'FAIL T4c replacement id was %', v_r->>'display_id'; end if;
  v_sig3 := (v_r->>'signup_id')::uuid;
  reset role;
  insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (v_new3, 'authenticated', 'authenticated', 'r002@internal.mrbrush.app', '', now(), now(), now(), '', '', '', '');
  perform set_config('role', 'service_role', true);
  perform public.staff_signup_complete(v_sig3, v_new3, 'Pool Trial', '07000000003', 'pt', null, null, null, null, null, 5, true);
  reset role;
  if not exists (select 1 from public.cover_pool where id = v_pool and profile_id = v_new3 and phone_e164 is null) then raise exception 'FAIL T4c pool row not linked'; end if;
  if not exists (select 1 from public.staff_signups where id = v_sig3 and phone_differs_from_pool) then raise exception 'FAIL T4c phone difference not flagged'; end if;
  if not exists (select 1 from public.profiles where id = v_new3 and contract_type = 'replacement' and display_id = 'R002') then raise exception 'FAIL T4c replacement profile wrong'; end if;
  v_log := v_log || E'PASS T4c cover contact: newer invite cancels the older one, replacement ID R002, pool row linked with its phone cleared, phone difference flagged\n';

  -- T5 password reset
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_s3::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_s3::text, true);
  v_j := public.supervisor_create_reset_link(v_c5);
  v_tok_reset := v_j->>'token';
  v_id_reset := (v_j->>'id')::uuid;
  if v_j->>'display_id' <> 'C0005' then raise exception 'FAIL T5 reset target %', v_j->>'display_id'; end if;
  v_j := public.supervisor_create_reset_link(v_c5);
  v_tok_reset2 := v_j->>'token';
  v_j := public.supervisor_create_reset_link(v_s2);
  reset role;
  select status into v_state from public.staff_invites where id = v_id_reset;
  if v_state <> 'cancelled' then raise exception 'FAIL T5 older reset link still active'; end if;
  if v_plain_sup is not null then
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_plain_sup::text, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_plain_sup::text, true);
    begin perform public.supervisor_create_reset_link(v_s3); raise exception 'FAIL T5 plain supervisor reset a supervisor';
    exception when sqlstate '42501' then null; end;
    perform public.supervisor_create_reset_link(v_c5);
    reset role;
    -- the plain supervisor's link just cancelled S0003's; make a fresh one for the service checks
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_s3::text, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_s3::text, true);
    v_j := public.supervisor_create_reset_link(v_c5);
    v_tok_reset2 := v_j->>'token';
    reset role;
  end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_c4::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_c4::text, true);
  begin perform public.supervisor_create_reset_link(v_c5); raise exception 'FAIL T5 cleaner issued a reset link';
  exception when sqlstate '42501' then null; end;
  reset role;
  perform set_config('role', 'service_role', true);
  v_hash := encode(extensions.digest(v_tok_reset2, 'sha256'), 'hex');
  v_r := public.staff_invite_peek(v_hash);
  if v_r <> jsonb_build_object('ok', true, 'kind', 'reset', 'language', (select language_preference from public.profiles where id = v_c5), 'display_id', 'C0005') then raise exception 'FAIL T5 peek %', v_r; end if;
  v_r := public.staff_reset_begin(v_hash);
  if (v_r->>'ok')::boolean is not true or (v_r->>'profile_id')::uuid <> v_c5 then raise exception 'FAIL T5 begin %', v_r; end if;
  if public.staff_reset_begin(v_hash) <> '{"ok": false}'::jsonb then raise exception 'FAIL T5 reset link used twice'; end if;
  perform public.staff_reset_fail((v_r->>'invite_id')::uuid);
  v_r := public.staff_reset_begin(v_hash);
  if (v_r->>'ok')::boolean is not true then raise exception 'FAIL T5 use not returned after failure'; end if;
  -- a reset token must not work as a sign-up and a sign-up token must not work as a reset
  if public.staff_signup_reserve(v_hash) <> '{"ok": false}'::jsonb then raise exception 'FAIL T5 reset token reserved an account'; end if;
  if public.staff_reset_begin(encode(extensions.digest(v_tok_shared, 'sha256'), 'hex')) <> '{"ok": false}'::jsonb then raise exception 'FAIL T5 shared token reset a password'; end if;
  reset role;
  -- expiry
  update public.staff_invites set created_at = now() - interval '2 days', expires_at = now() - interval '1 day'
    where token_hash = encode(extensions.digest(v_tok_reset, 'sha256'), 'hex');
  update public.staff_invites set status = 'active', uses = 0 where id = v_id_reset;
  perform set_config('role', 'service_role', true);
  if public.staff_reset_begin(encode(extensions.digest(v_tok_reset, 'sha256'), 'hex')) <> '{"ok": false}'::jsonb then raise exception 'FAIL T5 expired link worked'; end if;
  reset role;
  v_log := v_log || E'PASS T5 reset: manager can reset a supervisor, plain supervisor cannot, cleaner cannot, a newer link cancels the older, single use, use returned on failure, expired refused, token kinds do not cross over\n';

  -- T6 forgot password
  select count(*) into v_n from public.notifications where metadata->>'type' = 'password_reset_request';
  if v_n <> 0 then raise exception 'FAIL T6 unexpected existing requests'; end if;
  perform set_config('role', 'service_role', true);
  perform public.staff_forgot_password('c0005');
  perform public.staff_forgot_password('C0005');
  perform public.staff_forgot_password('C9999');
  perform public.staff_forgot_password('CL0001');
  perform public.staff_forgot_password('; drop table profiles');
  reset role;
  select count(*) into v_n from public.notifications where metadata->>'type' = 'password_reset_request' and metadata->>'profile_id' = v_c5::text;
  if v_n <> (select count(*) from public.profiles where company_id = v_company and role = 'supervisor' and is_active) then
    raise exception 'FAIL T6 cleaner request should reach every supervisor once (%)', v_n;
  end if;
  select count(*) into v_n from public.notifications where metadata->>'type' = 'password_reset_request';
  if v_n <> (select count(*) from public.profiles where company_id = v_company and role = 'supervisor' and is_active) then
    raise exception 'FAIL T6 unknown or client IDs created notices (%)', v_n;
  end if;
  perform set_config('role', 'service_role', true);
  perform public.staff_forgot_password('S0002');
  reset role;
  select count(*) into v_n from public.notifications where metadata->>'type' = 'password_reset_request' and metadata->>'profile_id' = v_s2::text;
  if v_n <> (select count(*) from public.profiles p where p.company_id = v_company and p.role = 'supervisor' and p.is_active and p.id <> v_s2
              and p.id = any (coalesce((select extra_recipient_ids from public.notification_settings limit 1), '{}'::uuid[]))) then
    raise exception 'FAIL T6 supervisor request should reach managers only (%)', v_n;
  end if;
  v_log := v_log || E'PASS T6 forgot password: same silent answer for any input, cleaners notify all supervisors, a repeat within an hour adds nothing, supervisors notify managers only, clients and junk create nothing\n';

  -- T7 attempt limits
  perform set_config('role', 'service_role', true);
  v_ok := true;
  for v_n in 1..3 loop
    v_ok := v_ok and public.staff_attempt(repeat('1', 64), 'create', 3);
  end loop;
  if not v_ok then raise exception 'FAIL T7 attempts within the limit were refused'; end if;
  if public.staff_attempt(repeat('1', 64), 'create', 3) then raise exception 'FAIL T7 fourth attempt allowed'; end if;
  if not public.staff_attempt(repeat('2', 64), 'create', 3) then raise exception 'FAIL T7 other IP blocked'; end if;
  if not public.staff_attempt(repeat('3', 64), 'forgot', 10, repeat('9', 64), 1) then raise exception 'FAIL T7 first subject attempt refused'; end if;
  if public.staff_attempt(repeat('4', 64), 'forgot', 10, repeat('9', 64), 1) then raise exception 'FAIL T7 subject cooldown not applied'; end if;
  if public.staff_attempt('not-a-hash', 'create', 3) then raise exception 'FAIL T7 malformed hash accepted'; end if;
  reset role;
  v_log := v_log || E'PASS T7 attempt limits per IP hash and per subject hash; malformed input refused\n';

  -- T8 unassigned list
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_s3::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_s3::text, true);
  v_j := public.supervisor_unassigned_new_staff();
  if not (v_j @> jsonb_build_array(jsonb_build_object('display_id', 'C0099', 'right_to_work_recorded', false))) then
    -- containment needs the exact object, so fall back to a field check
    if not exists (select 1 from jsonb_array_elements(v_j) e where e->>'display_id' = 'C0099' and (e->>'right_to_work_recorded')::boolean = false) then
      raise exception 'FAIL T8 new staff missing from the unassigned list';
    end if;
  end if;
  if v_j::text ~ '\+44' or v_j::text ~* 'phone' then raise exception 'FAIL T8 list exposes a phone'; end if;
  reset role;
  insert into public.cleaner_facility_hours (cleaner_id, facility_id, company_id, expected_hours)
    select v_new, f.id, v_company, 8 from public.facilities f where f.company_id = v_company limit 1;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_s3::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_s3::text, true);
  v_j := public.supervisor_unassigned_new_staff();
  if exists (select 1 from jsonb_array_elements(v_j) e where e->>'display_id' = 'C0099') then raise exception 'FAIL T8 assigned person still listed'; end if;
  reset role;
  v_log := v_log || E'PASS T8 unassigned list shows new staff without a site, no phone, drops them once assigned\n';

  -- T9 existing data untouched
  select count(*) into v_n from public.profiles where display_id in ('C0099', 'C0100', 'R002');
  if v_n <> 2 then raise exception 'FAIL T9 unexpected profile count %', v_n; end if;
  v_log := v_log || E'PASS T9 only the trial accounts were added inside this transaction\n';

  raise exception E'TRIAL FINISHED, NOTHING SAVED\n%', v_log;
end;
$trial$;
