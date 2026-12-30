-- ============================================================================
-- 0004 야구 v1.3.0 보조 RPC (핵심 12종 위에 얹는 보상·PvP·계정 관리)
--   rpc_attendance_claim_npb · rpc_mission_claim_npb · rpc_tier_claim_npb
--   rpc_pvp_start_npb · rpc_pvp_result_npb · rpc_mail_read_npb
--   rpc_ad_reward_claim_npb · rpc_admob_ssv_record · rpc_account_delete_npb
--   private.refresh_rankings · private.npb_legacy_sweep (90일 유예 확인용)
-- ============================================================================

-- ── 출석 체크 (KST 1일 1회 · 7일 사이클) ────────────────────────────────────
create or replace function public.rpc_attendance_claim_npb(p_uid uuid, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_save public.game_saves%rowtype; v_state jsonb; v_att jsonb; v_today text := private.kst_today()::text;
  v_day int; v_cyc int; v_coins int; v_gems int; v_t1 uuid; v_t2 uuid; v_resp jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'attendance_claim_npb', p_idem, md5('attendance'));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('att:claim:' || p_uid::text, 30, 60);

  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;
  v_state := private.npb_roll_periods(v_save.state);
  v_att := coalesce(v_state -> 'att', '{"lastKey":"","day":0,"total":0}'::jsonb);
  if coalesce(v_att ->> 'lastKey', '') = v_today then raise exception 'ALREADY_CLAIMED'; end if;
  if exists (select 1 from public.attendance_claims where user_id = p_uid and game_id = 'npb' and day_key = private.kst_today()) then
    raise exception 'ALREADY_CLAIMED';
  end if;

  v_day := coalesce((v_att ->> 'day')::int, 0);
  v_cyc := case when v_day >= 7 then 1 else v_day + 1 end;
  v_coins := (array[500,800,0,1200,0,2000,3000])[v_cyc];
  v_gems  := (array[0,0,15,0,25,0,60])[v_cyc];

  insert into public.attendance_claims (user_id, game_id, day_key, cycle_day) values (p_uid, 'npb', private.kst_today(), v_cyc);
  if v_coins > 0 then
    v_t1 := private.ledger_post(p_uid, 'npb', 'coins', v_coins, 'system:issuance', 'attendance', 'attendance_claim', v_today || ':' || v_cyc, p_idem::text || ':coins', 'user');
  end if;
  if v_gems > 0 then
    v_t2 := private.ledger_post(p_uid, 'npb', 'gems', v_gems, 'system:issuance', 'attendance', 'attendance_claim', v_today || ':' || v_cyc, p_idem::text || ':gems', 'user');
  end if;
  update public.attendance_claims set txn_id = coalesce(v_t1, v_t2) where user_id = p_uid and game_id = 'npb' and day_key = private.kst_today();

  v_state := jsonb_set(v_state, '{att}', jsonb_build_object('lastKey', v_today, 'day', v_cyc, 'total', coalesce((v_att ->> 'total')::int, 0) + 1), true);
  update public.game_saves set state = v_state, rev = v_save.rev + 1, updated_at = now() where user_id = p_uid and game_id = 'npb';

  v_resp := jsonb_build_object('cycle_day', v_cyc, 'reward', jsonb_build_object('coins', v_coins, 'gems', v_gems),
                               'state', v_state, 'wallets', private.npb_wallets(p_uid), 'rev', v_save.rev + 1);
  return private.idem_commit(p_uid, 'attendance_claim_npb', p_idem, v_resp);
end $fn$;

-- ── 미션 보상 수령 (p_mission_id null = 해당 기간 모두 받기) ────────────────
create or replace function public.rpc_mission_claim_npb(p_uid uuid, p_scope text, p_mission_id text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_save public.game_saves%rowtype; v_state jsonb; v_m jsonb; v_counters jsonb; v_claimed jsonb;
  v_period text; v_def jsonb; v_id text; v_prog int; v_goal int; v_coins int; v_gems int; v_got jsonb := '[]'::jsonb;
  v_list_key text; v_claim_key text; v_t1 uuid; v_t2 uuid; v_resp jsonb; v_found boolean := false;
begin
  v_idem := private.idem_begin(p_uid, 'mission_claim_npb', p_idem, md5(coalesce(p_scope,'') || ':' || coalesce(p_mission_id,'ALL')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('mission:claim:' || p_uid::text, 30, 60);

  if p_scope not in ('d','w') then raise exception 'INVALID_INPUT:scope'; end if;
  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;
  v_state := private.npb_roll_periods(v_save.state);
  v_m := v_state -> 'missions';
  v_counters := coalesce(v_m -> p_scope, '{}'::jsonb);
  v_list_key := case when p_scope = 'd' then 'cd' else 'cw' end;
  v_claim_key := case when p_scope = 'd' then 'mission_claims_d' else 'mission_claims_w' end;
  v_claimed := coalesce(v_m -> v_list_key, '[]'::jsonb);
  v_period := case when p_scope = 'd' then private.kst_today()::text else private.kst_week_key() end;

  for v_def in select jsonb_array_elements(private.npb_mission_defs()) loop
    if (v_def ->> 'scope') <> p_scope then continue; end if;
    v_id := v_def ->> 'id';
    if p_mission_id is not null and v_id <> p_mission_id then continue; end if;
    v_found := true;
    if v_claimed ? v_id then
      if p_mission_id is not null then raise exception 'ALREADY_CLAIMED'; end if;
      continue;
    end if;
    v_prog := coalesce((v_counters ->> (v_def ->> 'counter'))::int, 0);
    v_goal := (v_def ->> 'goal')::int;
    if v_prog < v_goal then
      if p_mission_id is not null then raise exception 'INVALID_INPUT:not_completed'; end if;
      continue;
    end if;
    insert into public.mission_claims (user_id, game_id, period_key, mission_id) values (p_uid, 'npb', v_period, v_id)
    on conflict do nothing;
    if not found then continue; end if;
    v_coins := (v_def ->> 'coins')::int; v_gems := (v_def ->> 'gems')::int;
    v_t1 := null; v_t2 := null;
    if v_coins > 0 then
      v_t1 := private.ledger_post(p_uid, 'npb', 'coins', v_coins, 'system:issuance', 'mission_reward', 'mission', v_period || ':' || v_id, p_idem::text || ':' || v_id || ':coins', 'user');
    end if;
    if v_gems > 0 then
      v_t2 := private.ledger_post(p_uid, 'npb', 'gems', v_gems, 'system:issuance', 'mission_reward', 'mission', v_period || ':' || v_id, p_idem::text || ':' || v_id || ':gems', 'user');
    end if;
    update public.mission_claims set txn_id = coalesce(v_t1, v_t2) where user_id = p_uid and game_id = 'npb' and period_key = v_period and mission_id = v_id;
    v_claimed := v_claimed || to_jsonb(v_id);
    v_got := v_got || to_jsonb(v_id);
  end loop;

  if not v_found then raise exception 'NOT_FOUND'; end if;
  v_state := jsonb_set(v_state, array['missions', v_list_key], v_claimed, true);
  update public.game_saves set state = v_state, rev = v_save.rev + 1, updated_at = now() where user_id = p_uid and game_id = 'npb';

  v_resp := jsonb_build_object('claimed', v_got, 'wallets', private.npb_wallets(p_uid), 'state', v_state, 'rev', v_save.rev + 1);
  return private.idem_commit(p_uid, 'mission_claim_npb', p_idem, v_resp);
end $fn$;

-- ── PvP 티어 보상 (pvp_tier_claims PK 1회) ──────────────────────────────────
create or replace function private.npb_tiers() returns jsonb
language sql immutable set search_path = '' as $fn$
  select '[
    {"id":"bronze","min":0,"coins":1000,"gems":10},
    {"id":"silver","min":1100,"coins":2000,"gems":20},
    {"id":"gold","min":1300,"coins":3000,"gems":40},
    {"id":"platinum","min":1550,"coins":5000,"gems":60},
    {"id":"diamond","min":1850,"coins":8000,"gems":100},
    {"id":"master","min":2200,"coins":12000,"gems":200}
  ]'::jsonb
$fn$;

create or replace function public.rpc_tier_claim_npb(p_uid uuid, p_tier_id text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_t jsonb; v_rp int; v_save public.game_saves%rowtype; v_resp jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'tier_claim_npb', p_idem, md5(coalesce(p_tier_id, '')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('tier:claim:' || p_uid::text, 30, 60);

  select t into v_t from jsonb_array_elements(private.npb_tiers()) t where t ->> 'id' = p_tier_id;
  if v_t is null then raise exception 'INVALID_INPUT:tier'; end if;
  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;
  select rp into v_rp from public.pvp_ratings where user_id = p_uid and game_id = 'npb' and season_id = 1 for update;
  if coalesce(v_rp, 0) < (v_t ->> 'min')::int then raise exception 'LIMIT_REACHED:tier_not_reached'; end if;
  if exists (select 1 from public.pvp_tier_claims where user_id = p_uid and season_id = 1 and tier_id = p_tier_id) then
    raise exception 'ALREADY_CLAIMED';
  end if;
  insert into public.pvp_tier_claims (user_id, season_id, tier_id, txn_id) values (p_uid, 1, p_tier_id, gen_random_uuid());
  perform private.ledger_post(p_uid, 'npb', 'coins', (v_t ->> 'coins')::bigint, 'system:issuance', 'tier_claim', 'pvp_tier', p_tier_id, p_idem::text || ':coins', 'user');
  perform private.ledger_post(p_uid, 'npb', 'gems', (v_t ->> 'gems')::bigint, 'system:issuance', 'tier_claim', 'pvp_tier', p_tier_id, p_idem::text || ':gems', 'user');
  update public.game_saves set rev = rev + 1, updated_at = now() where user_id = p_uid and game_id = 'npb';
  v_resp := jsonb_build_object('tier_id', p_tier_id, 'reward', jsonb_build_object('coins', (v_t ->> 'coins')::int, 'gems', (v_t ->> 'gems')::int),
                               'wallets', private.npb_wallets(p_uid), 'pvp', private.npb_pvp_json(p_uid), 'rev', v_save.rev + 1);
  return private.idem_commit(p_uid, 'tier_claim_npb', p_idem, v_resp);
end $fn$;

-- ── PvP 상대 풀(가상 매니저 32명 RP — public/pvp-data.js PROFILES와 동일) ────
create or replace function private.npb_bot_rp(p_opp text) returns int
language sql immutable set search_path = '' as $fn$
  select (array[2640,2510,2385,2240,2170,2095,2020,1950,1905,1865,1825,1790,1750,1710,1675,1640,1600,1560,1520,1475,1430,1395,1360,1320,1285,1250,1215,1180,1145,1080,985,880])[
    private.try_int(substring(p_opp from 2)) ]
$fn$;

-- ── PvP 경기 시작 (일일 10회 · 서버 KST) ────────────────────────────────────
create or replace function public.rpc_pvp_start_npb(p_uid uuid, p_opp_id text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_r public.pvp_ratings%rowtype; v_t public.pvp_matches%rowtype; v_opp_rp int; v_gain int; v_loss int;
  v_seed text; v_exp timestamptz; v_today date := private.kst_today(); v_wk text := private.kst_week_key();
begin
  v_idem := private.idem_begin(p_uid, 'pvp_start_npb', p_idem, md5(coalesce(p_opp_id, '')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('pvp:match:' || p_uid::text, 12, 60);

  v_opp_rp := private.npb_bot_rp(p_opp_id);
  if v_opp_rp is null then raise exception 'INVALID_INPUT:opponent'; end if;

  select * into v_r from public.pvp_ratings where user_id = p_uid and game_id = 'npb' and season_id = 1 for update;
  if not found then
    insert into public.pvp_ratings (user_id, game_id, season_id, week_key, day_key) values (p_uid, 'npb', 1, v_wk, v_today)
    returning * into v_r;
  end if;
  if v_r.day_key <> v_today then
    update public.pvp_ratings set day_key = v_today, daily_count = 0 where user_id = p_uid and game_id = 'npb' and season_id = 1
    returning * into v_r;
  end if;
  if v_r.week_key <> v_wk then
    update public.pvp_ratings set week_key = v_wk, week_rp = 1000, week_w = 0, week_l = 0 where user_id = p_uid and game_id = 'npb' and season_id = 1
    returning * into v_r;
  end if;
  if v_r.daily_count >= 10 then raise exception 'LIMIT_REACHED:daily_pvp'; end if;

  select * into v_t from public.pvp_matches
   where attacker_id = p_uid and mode = 'pvp' and status = 'open' and expires_at > now()
   order by created_at desc limit 1 for update;
  if found then
    return private.idem_commit(p_uid, 'pvp_start_npb', p_idem, jsonb_build_object(
      'match_id', v_t.id, 'seed', v_t.seed, 'opp_snapshot', v_t.opponent_snapshot,
      'gain', (v_t.opponent_snapshot ->> 'gain')::int, 'loss', (v_t.opponent_snapshot ->> 'loss')::int,
      'daily_left', 10 - v_r.daily_count, 'rp', v_r.rp, 'expires_at', v_t.expires_at, 'reused', true));
  end if;
  update public.pvp_matches set status = 'expired' where attacker_id = p_uid and mode = 'pvp' and status = 'open';

  v_gain := greatest(7, least(42, 14 + round((v_opp_rp - v_r.rp) / 28.0)::int));
  v_loss := greatest(5, least(32, 10 + round((v_r.rp - v_opp_rp) / 32.0)::int));
  v_seed := substr(md5(random()::text || clock_timestamp()::text || gen_random_uuid()::text), 1, 16);
  v_exp := now() + interval '30 minutes';
  insert into public.pvp_matches (season_id, mode, attacker_id, opponent_kind, opponent_id, opponent_snapshot, seed, expires_at)
  values (1, 'pvp', p_uid, 'bot', p_opp_id, jsonb_build_object('opp_id', p_opp_id, 'rp', v_opp_rp, 'gain', v_gain, 'loss', v_loss), v_seed, v_exp)
  returning * into v_t;

  return private.idem_commit(p_uid, 'pvp_start_npb', p_idem, jsonb_build_object(
    'match_id', v_t.id, 'seed', v_seed, 'opp_snapshot', v_t.opponent_snapshot, 'gain', v_gain, 'loss', v_loss,
    'daily_left', 10 - v_r.daily_count, 'rp', v_r.rp, 'expires_at', v_exp, 'reused', false));
end $fn$;

-- ── PvP 경기 결과 정산 ──────────────────────────────────────────────────────
create or replace function public.rpc_pvp_result_npb(
  p_uid uuid, p_match_id uuid, p_result text, p_score jsonb, p_digest text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_t public.pvp_matches%rowtype; v_r public.pvp_ratings%rowtype; v_save public.game_saves%rowtype;
  v_state jsonb; v_gain int; v_loss int; v_delta int; v_opp_rp int; v_coins int; v_gems int; v_bonus_c int := 0; v_bonus_g int := 0;
  v_u int; v_o int; v_expect text; v_resp jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'pvp_result_npb', p_idem, md5(coalesce(p_match_id::text,'') || ':' || coalesce(p_result,'') || ':' || coalesce(p_score::text,'')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('pvp:result:' || p_uid::text, 60, 60);

  select * into v_t from public.pvp_matches where id = p_match_id and attacker_id = p_uid for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_t.mode <> 'pvp' then raise exception 'INVALID_INPUT:mode'; end if;
  if v_t.status = 'settled' then raise exception 'ALREADY_SETTLED'; end if;
  if v_t.status <> 'open' or v_t.expires_at < now() then raise exception 'MATCH_EXPIRED'; end if;

  if p_result not in ('win','lose','draw') then raise exception 'INVALID_INPUT:result'; end if;
  if p_score is not null and jsonb_typeof(p_score) = 'object' then
    v_u := private.try_int(p_score ->> 'user'); v_o := private.try_int(p_score ->> 'opp');
    if v_u is not null and v_o is not null then
      if v_u < 0 or v_o < 0 or v_u > 99 or v_o > 99 then raise exception 'INVALID_INPUT:score'; end if;
      v_expect := case when v_u > v_o then 'win' when v_u < v_o then 'lose' else 'draw' end;
      if v_expect <> p_result then raise exception 'INVALID_INPUT:result_mismatch'; end if;
    end if;
  end if;

  select * into v_r from public.pvp_ratings where user_id = p_uid and game_id = 'npb' and season_id = 1 for update;
  if not found then raise exception 'NO_SAVE'; end if;
  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;

  v_opp_rp := (v_t.opponent_snapshot ->> 'rp')::int;
  v_gain := greatest(7, least(42, 14 + round((v_opp_rp - v_r.rp) / 28.0)::int));
  v_loss := greatest(5, least(32, 10 + round((v_r.rp - v_opp_rp) / 32.0)::int));
  v_delta := case p_result when 'win' then v_gain when 'lose' then -v_loss else 1 end;

  if p_result = 'win' then
    v_r.streak := v_r.streak + 1; v_r.best_streak := greatest(v_r.best_streak, v_r.streak);
    v_r.w := v_r.w + 1; v_r.week_w := v_r.week_w + 1;
  elsif p_result = 'lose' then
    v_r.streak := 0; v_r.l := v_r.l + 1; v_r.week_l := v_r.week_l + 1;
  else
    v_r.d := v_r.d + 1;
  end if;
  v_r.rp := greatest(0, v_r.rp + v_delta);
  v_r.week_rp := greatest(0, v_r.week_rp + v_delta);
  v_r.daily_count := v_r.daily_count + 1;
  update public.pvp_ratings set rp = v_r.rp, week_rp = v_r.week_rp, w = v_r.w, l = v_r.l, d = v_r.d, week_w = v_r.week_w,
         week_l = v_r.week_l, streak = v_r.streak, best_streak = v_r.best_streak, daily_count = v_r.daily_count, updated_at = now()
   where user_id = p_uid and game_id = 'npb' and season_id = 1;

  v_coins := case p_result when 'win' then 1200 when 'lose' then 400 else 600 end;
  v_gems  := case p_result when 'win' then 30 else 0 end;
  if p_result = 'win' and v_r.streak >= 2 then v_bonus_c := least(2000, v_r.streak * 200); end if;
  if p_result = 'win' and v_r.streak > 0 and v_r.streak % 3 = 0 then v_bonus_g := 20; end if;

  perform private.ledger_post(p_uid, 'npb', 'coins', v_coins + v_bonus_c, 'system:issuance', 'pvp_reward_npb', 'pvp_match', p_match_id::text, p_idem::text || ':coins', 'user');
  if v_gems + v_bonus_g > 0 then
    perform private.ledger_post(p_uid, 'npb', 'gems', v_gems + v_bonus_g, 'system:issuance', 'pvp_reward_npb', 'pvp_match', p_match_id::text, p_idem::text || ':gems', 'user');
  end if;

  v_state := private.npb_roll_periods(v_save.state);
  v_state := private.npb_bump_mission(v_state, 'pvp', 1);
  if p_result = 'win' then v_state := private.npb_bump_mission(v_state, 'pvpWin', 1); end if;
  -- PvP 평점 원본은 pvp_ratings (state 에는 넣지 않는다 — 응답의 pvp 로 클라가 합성)
  update public.game_saves set state = v_state, rev = v_save.rev + 1, updated_at = now() where user_id = p_uid and game_id = 'npb';
  update public.pvp_matches set status = 'settled', result = p_result, rp_delta = v_delta, week_rp_delta = v_delta,
         settled_at = now(), client_digest = p_digest where id = p_match_id;

  v_resp := jsonb_build_object('match_id', p_match_id, 'result', p_result, 'delta', v_delta, 'rp', v_r.rp, 'week_rp', v_r.week_rp,
    'streak', v_r.streak, 'best_streak', v_r.best_streak,
    'rewards', jsonb_build_object('coins', v_coins + v_bonus_c, 'gems', v_gems + v_bonus_g, 'bonus_coins', v_bonus_c, 'bonus_gems', v_bonus_g),
    'state', v_state, 'wallets', private.npb_wallets(p_uid), 'pvp', private.npb_pvp_json(p_uid), 'rev', v_save.rev + 1);
  return private.idem_commit(p_uid, 'pvp_result_npb', p_idem, v_resp);
end $fn$;

-- ── 우편 읽음 처리 ──────────────────────────────────────────────────────────
create or replace function public.rpc_mail_read_npb(p_uid uuid, p_mail_id text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_id uuid;
begin
  perform private.rate_limit('mail:read:' || p_uid::text, 60, 60);
  update public.mailboxes set read_at = coalesce(read_at, now())
   where user_id = p_uid and game_id = 'npb' and (mail_key = p_mail_id or id::text = p_mail_id)
  returning id into v_id;
  if v_id is null then raise exception 'NOT_FOUND'; end if;
  return jsonb_build_object('read', true);
end $fn$;

-- ── 광고 보상 (SSV 검증 이벤트가 있을 때만 · 일일 5회 · 킬 스위치 off면 AD_NOT_READY) ──
create or replace function public.rpc_ad_reward_claim_npb(p_uid uuid, p_placement text, p_ssv_trans_id text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_switch jsonb; v_ev public.ad_ssv_events%rowtype; v_save public.game_saves%rowtype;
  v_today date := private.kst_today(); v_count int; v_resp jsonb; v_state jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'ad_reward_claim_npb', p_idem, md5(coalesce(p_placement,'') || ':' || coalesce(p_ssv_trans_id,'')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('ad:claim:' || p_uid::text, 10, 60);

  select value into v_switch from public.notices_remote_config where game_id = 'npb' and key = 'kill_switches' and is_active;
  if v_switch is null or not coalesce(private.try_bool(v_switch -> 'ads', false), false) then raise exception 'AD_NOT_READY'; end if;
  if p_ssv_trans_id is null then raise exception 'RECEIPT_INVALID:missing_ssv'; end if;
  select * into v_ev from public.ad_ssv_events where trans_id = p_ssv_trans_id and verified = true and user_id = p_uid for update;
  if not found then raise exception 'RECEIPT_INVALID:ssv'; end if;
  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;

  insert into public.ad_reward_claims (user_id, game_id, day_key, placement, claimed_count) values (p_uid, 'npb', v_today, p_placement, 0)
  on conflict (user_id, game_id, day_key, placement) do nothing;
  select claimed_count into v_count from public.ad_reward_claims where user_id = p_uid and game_id = 'npb' and day_key = v_today and placement = p_placement for update;
  if v_count >= 5 then raise exception 'LIMIT_REACHED:ad_daily'; end if;
  update public.ad_reward_claims set claimed_count = claimed_count + 1 where user_id = p_uid and game_id = 'npb' and day_key = v_today and placement = p_placement;

  perform private.ledger_post(p_uid, 'npb', 'gems', 30, 'system:issuance', 'ad_reward', 'ad_ssv', p_ssv_trans_id, p_idem::text, 'user');
  v_state := jsonb_set(v_save.state, '{adDate}', to_jsonb(v_today::text), true);
  v_state := jsonb_set(v_state, '{adCount}', to_jsonb(v_count + 1), true);
  update public.game_saves set state = v_state, rev = rev + 1, updated_at = now() where user_id = p_uid and game_id = 'npb';
  v_resp := jsonb_build_object('ad_count', v_count + 1, 'wallets', private.npb_wallets(p_uid), 'state', v_state, 'rev', v_save.rev + 1);
  return private.idem_commit(p_uid, 'ad_reward_claim_npb', p_idem, v_resp);
end $fn$;

create or replace function public.rpc_admob_ssv_record(
  p_trans_id text, p_user_id uuid, p_game text, p_placement text, p_verified boolean, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  insert into public.ad_ssv_events (trans_id, user_id, game_id, placement, verified, payload)
  values (p_trans_id, p_user_id, p_game, p_placement, coalesce(p_verified, false), p_payload)
  on conflict (trans_id) do nothing;
  return jsonb_build_object('recorded', found);
end $fn$;

-- ── 계정 삭제(확인 문구 필수 · 30일 후 purge 대상) ──────────────────────────
create or replace function public.rpc_account_delete_npb(p_uid uuid, p_confirm text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_idem jsonb; v_at timestamptz := now();
begin
  v_idem := private.idem_begin(p_uid, 'account_delete', p_idem, md5(coalesce(p_confirm, '')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('account:delete:' || p_uid::text, 5, 3600);
  if p_confirm is distinct from 'DELETE' then raise exception 'INVALID_INPUT:confirm'; end if;
  update public.users set status = 'deleted', deleted_at = v_at where id = p_uid;
  return private.idem_commit(p_uid, 'account_delete', p_idem, jsonb_build_object('deleted_at', v_at));
end $fn$;

-- ── 랭킹 스냅샷(5분 주기 cron 대상) ─────────────────────────────────────────
create or replace function private.refresh_rankings() returns int
language plpgsql security definer set search_path = '' as $fn$
declare v_n int;
begin
  delete from public.pvp_rankings where season_id = 1;
  insert into public.pvp_rankings (season_id, scope, week_key, rank, user_id, rp, w, l)
  select 1, 'all', '', row_number() over (order by rp desc, (w - l) desc, w desc, user_id), user_id, rp, w, l
    from public.pvp_ratings where game_id = 'npb' and season_id = 1;
  get diagnostics v_n = row_count;
  insert into public.pvp_rankings (season_id, scope, week_key, rank, user_id, rp, w, l)
  select 1, 'weekly', week_key, row_number() over (partition by week_key order by week_rp desc, (week_w - week_l) desc, week_w desc, user_id),
         user_id, week_rp, week_w, week_l
    from public.pvp_ratings where game_id = 'npb' and season_id = 1;
  return v_n;
end $fn$;

-- ── 레거시 계정 90일 유예 상태 요약(운영 점검용) ────────────────────────────
create or replace function private.npb_legacy_sweep() returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare v_grace jsonb := private.npb_legacy_grace(); v_total int; v_imported int; v_expired int;
begin
  select count(*), count(imported_user_id) into v_total, v_imported from private.npb_legacy_accounts;
  select count(*) into v_expired from private.npb_legacy_accounts
   where imported_user_id is null and (imported_at is null) and (now() > coalesce((v_grace ->> 'closes_at')::timestamptz, to_timestamp(0)));
  return jsonb_build_object('grace_days', coalesce((v_grace ->> 'days')::int, 90), 'closes_at', v_grace ->> 'closes_at',
                            'total', v_total, 'imported', v_imported, 'unimported_after_close', v_expired);
end $fn$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    execute 'grant execute on function ' || f.sig || ' to service_role';
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    execute 'grant execute on function ' || f.sig || ' to service_role';
  end loop;
end $$;
