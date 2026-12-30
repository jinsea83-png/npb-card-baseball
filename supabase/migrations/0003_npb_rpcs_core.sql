-- ============================================================================
-- 0003 야구 v1.3.0 핵심 RPC 12종 + 내부 헬퍼 (private.idem_* · rate_limit · ledger_post)
--
-- 핵심 RPC 12종 (모두 public.rpc_* · SECURITY DEFINER · SET search_path='' · service_role 전용)
--   1  rpc_bootstrap_npb         계정 부트스트랩(초기 지갑·스타터·우편 템플릿·PvP 기본행)
--   2  rpc_save_get_npb          세이브 조회(GET /v1/saves/npb)
--   3  rpc_save_put_npb          세이브 저장(prefs·deck·batting·bullpen 한정, rev 낙관적 동시성 → CONFLICT_REV)
--   4  rpc_gacha_npb             가챠(1/10연차 · 30천장 · 10연차 SR+ 보장 · gacha_logs↔cost_txn_id 상호 연결)
--   5  rpc_shop_npb              상점(준비 중 가드 — IAP 영수증 검증 없이는 지급 경로 0)
--   6  rpc_grow_npb              육성/강화(enhance · limit_break · synthesize · equip_chips)
--   7  rpc_match_start_npb       경기 시작(리그 매치 티켓 발급)
--   8  rpc_match_result_npb      경기 종료(정산·보상·시즌표·스탯·미션 카운터·원장)
--   9  rpc_mail_claim_npb        우편 보상 수령(1통 / 모두 받기)
--  10  rpc_migrate_npb           v1.2.1 로컬 세이브 무손실 마이그레이션(1회·멱등)
--  11  rpc_legacy_import_npb     구 server.js 계정 이관(scrypt 검증은 Edge, 90일 유예)
--  12  rpc_account_link_npb      게스트 → 이메일 OTP / Google 계정 전환(연동·기존 계정 병합)
--
-- 공통 규약
--   * 변경 RPC는 p_idem(uuid, 클라 X-Idempotency-Key) 필수 → private.api_idempotency 에 결과 저장.
--     같은 키 + 같은 인자 = 저장 응답 그대로, 같은 키 + 다른 인자 = IDEMPOTENCY_CONFLICT, 진행 중 = IN_PROGRESS.
--   * 예외 메시지 앞부분이 Edge 오류 코드다: 'INSUFFICIENT_FUNDS:gems' → 409 INSUFFICIENT_FUNDS.
--   * 레이트리밋은 각 RPC 첫머리에서 private.rate_limit()로 강제한다(Edge가 빠져도 서버가 막는다).
-- ============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. 내부 헬퍼
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.try_int(p text) returns int
language plpgsql immutable set search_path = '' as $fn$
begin
  if p is null or p !~ '^-?[0-9]{1,9}$' then return null; end if;
  return p::int;
end $fn$;

create or replace function private.try_bool(p jsonb, p_default boolean default false) returns boolean
language sql immutable set search_path = '' as $fn$
  select case when p is null then p_default
              when jsonb_typeof(p) = 'boolean' then p #>> '{}' = 'true'
              when jsonb_typeof(p) = 'string' then (p #>> '{}') in ('true','1')
              else p_default end
$fn$;

-- 멱등 시작/완료
create or replace function private.idem_begin(p_uid uuid, p_endpoint text, p_idem uuid, p_req_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_row private.api_idempotency%rowtype;
begin
  if p_idem is null then raise exception 'INVALID_INPUT:missing_idempotency_key'; end if;
  select * into v_row from private.api_idempotency
   where user_id = p_uid and endpoint = p_endpoint and idem_key = p_idem for update;
  if found then
    if v_row.request_hash <> p_req_hash then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    if v_row.status = 'done' then return jsonb_build_object('cached', v_row.response); end if;
    raise exception 'IN_PROGRESS';
  end if;
  insert into private.api_idempotency (user_id, endpoint, idem_key, request_hash, status)
  values (p_uid, p_endpoint, p_idem, p_req_hash, 'in_progress');
  return '{}'::jsonb;
end $fn$;

create or replace function private.idem_commit(p_uid uuid, p_endpoint text, p_idem uuid, p_response jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  update private.api_idempotency set status = 'done', response = p_response
   where user_id = p_uid and endpoint = p_endpoint and idem_key = p_idem;
  return p_response;
end $fn$;

-- 레이트리밋(원자적 upsert) · 초과 시 RATE_LIMITED:<retry_after_sec>
create or replace function private.rate_limit(p_bucket text, p_limit int, p_window_secs int)
returns void language plpgsql security definer set search_path = '' as $fn$
declare v_count int; v_start timestamptz; v_retry int;
begin
  insert into private.rate_limits (bucket_key, window_start, count)
  values (p_bucket, now(), 1)
  on conflict (bucket_key) do update set
    count = case when private.rate_limits.window_start + make_interval(secs => p_window_secs) <= now() then 1
                 else private.rate_limits.count + 1 end,
    window_start = case when private.rate_limits.window_start + make_interval(secs => p_window_secs) <= now() then now()
                        else private.rate_limits.window_start end
  returning count, window_start into v_count, v_start;
  if v_count > p_limit then
    v_retry := greatest(1, ceil(extract(epoch from (v_start + make_interval(secs => p_window_secs) - now())))::int);
    raise exception 'RATE_LIMITED:%', v_retry;
  end if;
end $fn$;

-- 단일 원장 함수: 지갑 행 잠금(조건부 감산) → 지갑 라인 + 시스템 라인 2줄 기록
--   * p_txn 을 넘기면 호출자가 미리 발급한 txn_id 로 기록한다(가챠 gacha_logs.cost_txn_id 상호 연결용).
--   * 잔고가 음수가 되는 감산은 UPDATE ... WHERE balance + delta >= 0 이 0행을 반환해 INSUFFICIENT_FUNDS 로 실패한다.
create or replace function private.ledger_post(
  p_uid uuid, p_game text, p_currency text, p_wallet_delta bigint,
  p_sys_account text, p_reason text, p_ref_type text, p_ref_id text,
  p_idem text default null, p_actor text default 'system', p_txn uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $fn$
declare v_txn uuid := coalesce(p_txn, gen_random_uuid()); v_bal bigint;
begin
  if p_wallet_delta = 0 then raise exception 'INVALID_INPUT:zero_delta'; end if;
  if p_sys_account not in ('system:issuance','system:sink','system:iap','system:refund','system:admin','system:migration') then
    raise exception 'INVALID_INPUT:sys_account';
  end if;

  update public.wallets w
     set balance = w.balance + p_wallet_delta, updated_at = now()
   where w.user_id = p_uid and w.game_id = p_game and w.currency = p_currency
     and w.balance + p_wallet_delta >= 0
  returning w.balance into v_bal;
  if not found then raise exception 'INSUFFICIENT_FUNDS:%', p_currency; end if;

  insert into public.currency_ledger
    (txn_id, user_id, game_id, currency, account, amount, balance_after,
     reason_code, ref_type, ref_id, idempotency_key, actor)
  values
    (v_txn, p_uid, p_game, p_currency, 'wallet',       p_wallet_delta,  v_bal,
     p_reason, p_ref_type, p_ref_id, p_idem, p_actor),
    (v_txn, null,  p_game, p_currency, p_sys_account, -p_wallet_delta,  null,
     p_reason, p_ref_type, p_ref_id, p_idem, p_actor);
  -- (txn_id, currency) 합계 0 은 trg_ledger_zero(지연 제약 트리거)가 커밋 시점에 검증한다.
  return v_txn;
end $fn$;

create or replace function private.ensure_wallet(p_uid uuid, p_game text, p_currency text, p_premium boolean default false)
returns void language sql security definer set search_path = '' as $fn$
  insert into public.wallets (user_id, game_id, currency, balance, is_premium)
  values (p_uid, p_game, p_currency, 0, p_premium)
  on conflict (user_id, game_id, currency) do nothing
$fn$;

create or replace function private.npb_wallets(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object(
    'coins', jsonb_build_object('balance', coalesce((select balance from public.wallets where user_id = p_uid and game_id = 'npb' and currency = 'coins'), 0), 'is_premium', false),
    'gems',  jsonb_build_object('balance', coalesce((select balance from public.wallets where user_id = p_uid and game_id = 'npb' and currency = 'gems'), 0),  'is_premium', true))
$fn$;

-- 칩 12종(클라 CHIPS 상수와 동일)
create or replace function private.npb_chip_ids(p_kind text default null) returns text[]
language sql immutable set search_path = '' as $fn$
  select case p_kind
    when 'bat' then array['power','contact','speed','defense','clutch','slugger']
    when 'pit' then array['velocity','control','stamina','leftykiller','closer','strikeout']
    else array['power','contact','speed','defense','clutch','slugger','velocity','control','stamina','leftykiller','closer','strikeout']
  end
$fn$;

create or replace function private.npb_chip_kind(p_chip text) returns text
language sql immutable set search_path = '' as $fn$
  select case when p_chip = any(array['velocity','control','stamina','leftykiller','closer','strikeout']) then 'pit' else 'bat' end
$fn$;

create or replace function private.npb_player_kind(p_player text) returns text
language sql stable security definer set search_path = '' as $fn$
  select case when pos = 'P' then 'pit' else 'bat' end from private.npb_players where id = p_player
$fn$;

-- 카드 맵 검증(범위·소유·풀 검증) → 정규화된 cards jsonb 반환
create or replace function private.npb_validate_cards(p_cards jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare v_out jsonb := '{}'::jsonb; k text; c jsonb; v_lv int; v_lb int; v_n int; v_chips jsonb; v_i int; v_s text; arr text[]; nxt text;
begin
  if p_cards is null or jsonb_typeof(p_cards) <> 'object' then raise exception 'INVALID_INPUT:cards'; end if;
  for k in select jsonb_object_keys(p_cards) loop
    if not exists (select 1 from private.npb_players where id = k) then raise exception 'INVALID_INPUT:unknown_player:%', k; end if;
    c := p_cards -> k;
    if jsonb_typeof(c) <> 'object' then raise exception 'INVALID_INPUT:card_shape:%', k; end if;
    v_lv := coalesce(private.try_int(c ->> 'lv'), 0);
    v_lb := coalesce(private.try_int(c ->> 'lb'), 0);
    v_n  := coalesce(private.try_int(c ->> 'n'), 0);
    if v_lv < 0 or v_lv > 5 then raise exception 'INVALID_INPUT:lv_range:%', k; end if;
    if v_lb < 0 or v_lb > 5 then raise exception 'INVALID_INPUT:lb_range:%', k; end if;
    if v_n < 0 or v_n > 100000 then raise exception 'INVALID_INPUT:n_range:%', k; end if;
    v_chips := coalesce(c -> 'chips', '[]'::jsonb);
    if jsonb_typeof(v_chips) <> 'array' then raise exception 'INVALID_INPUT:chips_shape:%', k; end if;
    arr := array[]::text[]; v_i := 0;
    for v_s in select jsonb_array_elements_text(v_chips) loop
      if not (v_s = any(private.npb_chip_ids(null))) then raise exception 'INVALID_INPUT:unknown_chip:%', v_s; end if;
      if v_i >= 2 then raise exception 'INVALID_INPUT:chips_len:%', k; end if;
      arr := arr || v_s; v_i := v_i + 1;
    end loop;
    if array_length(arr, 1) = 2 and v_lb < 1 then raise exception 'INVALID_INPUT:slot2_locked:%', k; end if;
    if array_length(arr, 1) = 2 and private.npb_chip_kind(arr[1]) <> private.npb_player_kind(k) then raise exception 'INVALID_INPUT:chip_kind:%', k; end if;
    if array_length(arr, 1) = 1 and private.npb_chip_kind(arr[1]) <> private.npb_player_kind(k) then raise exception 'INVALID_INPUT:chip_kind:%', k; end if;
    v_out := v_out || jsonb_build_object(k, c || jsonb_build_object('n', v_n, 'lv', v_lv, 'lb', v_lb, 'chips', to_jsonb(arr)));
  end loop;
  return v_out;
end $fn$;

-- 칩 보관함 검증
create or replace function private.npb_validate_chip_inv(p_chips jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare v_out jsonb := '{}'::jsonb; k text; v int;
begin
  if p_chips is null or p_chips = 'null'::jsonb then return '{}'::jsonb; end if;
  if jsonb_typeof(p_chips) <> 'object' then raise exception 'INVALID_INPUT:chips_inventory'; end if;
  for k in select jsonb_object_keys(p_chips) loop
    if not (k = any(private.npb_chip_ids(null))) then raise exception 'INVALID_INPUT:unknown_chip:%', k; end if;
    v := coalesce(private.try_int(p_chips ->> k), 0);
    if v < 0 or v > 100000 then raise exception 'INVALID_INPUT:chip_count:%', k; end if;
    if v > 0 then v_out := v_out || jsonb_build_object(k, v); end if;
  end loop;
  return v_out;
end $fn$;

-- 라인업(deck/batting/bullpen) 검증
create or replace function private.npb_validate_deck(p_deck jsonb, p_cards jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare v_out jsonb := '{}'::jsonb; k text; id text; seen text[] := array[]::text[];
begin
  if p_deck is null or p_deck = 'null'::jsonb then return '{}'::jsonb; end if;
  if jsonb_typeof(p_deck) <> 'object' then raise exception 'INVALID_INPUT:deck'; end if;
  for k in select jsonb_object_keys(p_deck) loop
    if not (k = any(array['P','C','1B','2B','3B','SS','LF','CF','RF','DH'])) then raise exception 'INVALID_INPUT:deck_slot:%', k; end if;
    if p_deck ->> k is null or p_deck -> k = 'null'::jsonb then continue; end if;
    id := p_deck ->> k;
    if not (p_cards ? id) then raise exception 'NOT_OWNED:%', id; end if;
    if id = any(seen) then raise exception 'INVALID_INPUT:deck_duplicate:%', id; end if;
    seen := seen || id;
    v_out := v_out || jsonb_build_object(k, id);
  end loop;
  return v_out;
end $fn$;

create or replace function private.npb_validate_batting(p_batting jsonb, p_deck jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare v_out jsonb := '[]'::jsonb; s text; seen text[] := array[]::text[];
begin
  if p_batting is null or p_batting = 'null'::jsonb then return to_jsonb(array['C','1B','2B','3B','SS','LF','CF','RF','DH']); end if;
  if jsonb_typeof(p_batting) <> 'array' then raise exception 'INVALID_INPUT:batting'; end if;
  for s in select jsonb_array_elements_text(p_batting) loop
    if not (s = any(array['C','1B','2B','3B','SS','LF','CF','RF','DH'])) then raise exception 'INVALID_INPUT:batting_slot:%', s; end if;
    if s = any(seen) then raise exception 'INVALID_INPUT:batting_duplicate:%', s; end if;
    seen := seen || s; v_out := v_out || to_jsonb(s);
  end loop;
  return v_out;
end $fn$;

create or replace function private.npb_validate_bullpen(p_bullpen jsonb, p_cards jsonb, p_starter text) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare v_out jsonb := '[]'::jsonb; v_id text; seen text[] := array[]::text[];
begin
  if p_bullpen is null or p_bullpen = 'null'::jsonb then return '[]'::jsonb; end if;
  if jsonb_typeof(p_bullpen) <> 'array' then raise exception 'INVALID_INPUT:bullpen'; end if;
  if jsonb_array_length(p_bullpen) > 5 then raise exception 'LIMIT_REACHED:bullpen_max'; end if;
  for v_id in select jsonb_array_elements_text(p_bullpen) loop
    if not (p_cards ? v_id) then raise exception 'NOT_OWNED:%', v_id; end if;
    if not exists (select 1 from private.npb_players where id = v_id and pos = 'P') then raise exception 'INVALID_INPUT:bullpen_not_pitcher:%', v_id; end if;
    if v_id = any(seen) then raise exception 'INVALID_INPUT:bullpen_duplicate:%', v_id; end if;
    if p_starter is not null and v_id = p_starter then raise exception 'INVALID_INPUT:bullpen_starter:%', v_id; end if;
    seen := seen || v_id; v_out := v_out || to_jsonb(v_id);
  end loop;
  return v_out;
end $fn$;

-- 우편 JSON (클라 v1.2.1 mailbox 항목 모양과 동일: id, tag, title, body, coins, gems, read, claimed, date)
create or replace function private.npb_mail_json(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', coalesce(m.mail_key, m.id::text),
      'tag', m.tag, 'title', m.title, 'body', m.body,
      'coins', coalesce((select (a ->> 'amount')::bigint from jsonb_array_elements(m.attachments) a where a ->> 'currency' = 'coins'), 0),
      'gems',  coalesce((select (a ->> 'amount')::bigint from jsonb_array_elements(m.attachments) a where a ->> 'currency' = 'gems'), 0),
      'read', m.read_at is not null, 'claimed', m.claimed_at is not null,
      'date', coalesce(m.client_date, to_char(m.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'))
    ) order by m.sort_idx asc, m.created_at asc), '[]'::jsonb)
  from public.mailboxes m where m.user_id = p_uid and m.game_id = 'npb'
$fn$;

create or replace function private.npb_pvp_json(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select coalesce((
    select jsonb_build_object(
      'rp', r.rp, 'w', r.w, 'l', r.l, 'd', r.d, 'streak', r.streak, 'bestStreak', r.best_streak,
      'day', to_char(r.day_key, 'YYYY-MM-DD'), 'dailyCount', r.daily_count, 'weekKey', r.week_key,
      'weekRp', r.week_rp, 'weekW', r.week_w, 'weekL', r.week_l,
      'claimed', coalesce((select jsonb_object_agg(t.tier_id, true) from public.pvp_tier_claims t
                           where t.user_id = p_uid and t.season_id = r.season_id), '{}'::jsonb))
    from public.pvp_ratings r where r.user_id = p_uid and r.game_id = 'npb' and r.season_id = 1
  ), jsonb_build_object('rp', 1000, 'w', 0, 'l', 0, 'd', 0, 'streak', 0, 'bestStreak', 0, 'day', private.kst_today()::text,
      'dailyCount', 0, 'weekKey', private.kst_week_key(), 'weekRp', 1000, 'weekW', 0, 'weekL', 0, 'claimed', '{}'::jsonb))
$fn$;

-- 세이브 합성 응답: {rev, schema_version, state, wallets, mail, pvp, prefs, migrated_from}
create or replace function private.npb_compose_save(p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare v_save public.game_saves%rowtype; v_prefs jsonb; v_schema int := 3;
begin
  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb';
  if not found then raise exception 'NO_SAVE'; end if;
  select coalesce(p.prefs, '{}'::jsonb) into v_prefs from public.profiles p where p.user_id = p_uid and p.game_id = 'npb';
  return jsonb_build_object(
    'rev', v_save.rev,
    'schema_version', v_save.schema_version,
    'state', v_save.state,
    'wallets', private.npb_wallets(p_uid),
    'mail', private.npb_mail_json(p_uid),
    'pvp', private.npb_pvp_json(p_uid),
    'prefs', coalesce(v_prefs, '{}'::jsonb),
    'migrated_from', v_save.migrated_from,
    'migrated_at', v_save.migrated_at);
end $fn$;

-- 미션 정의(클라 DAILY_MISSIONS/WEEKLY_MISSIONS 상수와 동일)
create or replace function private.npb_mission_defs() returns jsonb
language sql immutable set search_path = '' as $fn$
  select '[
    {"id":"d_match","scope":"d","goal":1,"counter":"match","coins":500,"gems":0},
    {"id":"d_pvp","scope":"d","goal":1,"counter":"pvp","coins":800,"gems":0},
    {"id":"d_pvpwin","scope":"d","goal":1,"counter":"pvpWin","coins":0,"gems":20},
    {"id":"d_gacha","scope":"d","goal":1,"counter":"gacha","coins":600,"gems":0},
    {"id":"d_enh","scope":"d","goal":1,"counter":"enh","coins":0,"gems":15},
    {"id":"w_match","scope":"w","goal":5,"counter":"match","coins":0,"gems":60},
    {"id":"w_pvp","scope":"w","goal":5,"counter":"pvp","coins":0,"gems":80},
    {"id":"w_pvpwin","scope":"w","goal":3,"counter":"pvpWin","coins":1500,"gems":50},
    {"id":"w_gacha","scope":"w","goal":10,"counter":"gacha","coins":3000,"gems":0},
    {"id":"w_enh","scope":"w","goal":3,"counter":"enh","coins":2500,"gems":0}
  ]'::jsonb
$fn$;

-- KST 일/주 경계가 바뀌었으면 일일·주간 미션 카운터를 초기화
create or replace function private.npb_roll_periods(p_state jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
declare v jsonb := coalesce(p_state, '{}'::jsonb); m jsonb; t text := private.kst_today()::text; w text := private.kst_week_key();
begin
  m := coalesce(v -> 'missions', '{}'::jsonb);
  if coalesce(m ->> 'day', '') <> t then
    m := m || jsonb_build_object('day', t, 'd', '{}'::jsonb, 'cd', '[]'::jsonb);
  end if;
  if coalesce(m ->> 'week', '') <> w then
    m := m || jsonb_build_object('week', w, 'w', '{}'::jsonb, 'cw', '[]'::jsonb);
  end if;
  m := m || jsonb_build_object('d', coalesce(m -> 'd', '{}'::jsonb), 'w', coalesce(m -> 'w', '{}'::jsonb),
                               'cd', coalesce(m -> 'cd', '[]'::jsonb), 'cw', coalesce(m -> 'cw', '[]'::jsonb));
  if coalesce(v ->> 'att', '') = '' then v := v || jsonb_build_object('att', jsonb_build_object('lastKey', '', 'day', 0, 'total', 0)); end if;
  return v || jsonb_build_object('missions', m);
end $fn$;

create or replace function private.npb_bump_mission(p_state jsonb, p_counter text, p_n int default 1) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
declare v jsonb := private.npb_roll_periods(p_state); m jsonb := v -> 'missions';
begin
  m := jsonb_set(m, array['d', p_counter], to_jsonb(coalesce((m -> 'd' ->> p_counter)::int, 0) + p_n));
  m := jsonb_set(m, array['w', p_counter], to_jsonb(coalesce((m -> 'w' ->> p_counter)::int, 0) + p_n));
  return v || jsonb_build_object('missions', m);
end $fn$;

create or replace function private.npb_team_ids() returns text[]
language sql immutable set search_path = '' as $fn$
  select array['G','T','DB','C','D','S','H','F','M','E','B','L']
$fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. rpc_bootstrap_npb — 계정 부트스트랩 (GET/POST /v1/accounts/bootstrap)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.rpc_bootstrap_npb(
  p_uid uuid, p_platform text default 'android', p_app_version text default '1.3.0', p_install_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_cards jsonb := '{}'::jsonb; v_table jsonb := '{}'::jsonb; v_tid text; v_id text; v_state jsonb; v_added int;
begin
  perform private.rate_limit('auth:bootstrap:' || p_uid::text, 10, 3600);

  insert into public.users (id, signup_platform, signup_app_version, install_id)
  values (p_uid, coalesce(p_platform, 'android'), coalesce(p_app_version, '1.3.0'), p_install_id)
  on conflict (id) do update set last_seen_at = now();
  insert into public.profiles (user_id, game_id, prefs)
  values (p_uid, 'npb', '{"bgm":true,"sfx":true,"bgmSet":false,"sfxSet":false,"speed":"normal"}'::jsonb)
  on conflict (user_id, game_id) do nothing;
  insert into public.pvp_ratings (user_id, game_id, season_id, week_key, day_key)
  values (p_uid, 'npb', 1, private.kst_week_key(), private.kst_today())
  on conflict (user_id, game_id, season_id) do nothing;

  if exists (select 1 from public.game_saves where user_id = p_uid and game_id = 'npb') then
    return private.npb_compose_save(p_uid) || jsonb_build_object('bootstrapped', false);
  end if;

  perform private.ensure_wallet(p_uid, 'npb', 'coins', false);
  perform private.ensure_wallet(p_uid, 'npb', 'gems', true);

  -- 스타터: 포지션별 1명(10명) + 투수 4명 + 야수 3명 (클라 starter()와 같은 구성)
  foreach v_tid in array array['P','C','1B','2B','3B','SS','LF','CF','RF','DH'] loop
    select id into v_id from private.npb_players where pos = v_tid order by random() limit 1;
    v_cards := v_cards || jsonb_build_object(v_id, jsonb_build_object('n', 1, 'lv', 0, 'lb', 0, 'chips', '[]'::jsonb));
  end loop;
  v_added := 0;
  for v_id in select id from private.npb_players where pos = 'P' and not (v_cards ? id) order by random() loop
    exit when v_added >= 4;
    v_cards := v_cards || jsonb_build_object(v_id, jsonb_build_object('n', 1, 'lv', 0, 'lb', 0, 'chips', '[]'::jsonb));
    v_added := v_added + 1;
  end loop;
  v_added := 0;
  for v_id in select id from private.npb_players where pos <> 'P' and not (v_cards ? id) order by random() loop
    exit when v_added >= 3;
    v_cards := v_cards || jsonb_build_object(v_id, jsonb_build_object('n', 1, 'lv', 0, 'lb', 0, 'chips', '[]'::jsonb));
    v_added := v_added + 1;
  end loop;

  foreach v_tid in array private.npb_team_ids() loop
    v_table := v_table || jsonb_build_object(v_tid, jsonb_build_object('w', 0, 'l', 0, 'd', 0));
  end loop;

  v_state := jsonb_build_object(
    'schema', 2, 'cards', v_cards, 'deck', '{}'::jsonb,
    'batting', to_jsonb(array['C','1B','2B','3B','SS','LF','CF','RF','DH']), 'bullpen', '[]'::jsonb,
    'chips', '{"contact":1,"velocity":1}'::jsonb, 'pity', 0, 'starterUsed', false,
    'adDate', private.kst_today()::text, 'adCount', 0,
    'season', jsonb_build_object('game', 1, 'w', 0, 'l', 0, 'd', 0, 'table', v_table), 'stats', '{}'::jsonb,
    'att', jsonb_build_object('lastKey', '', 'day', 0, 'total', 0),
    'missions', jsonb_build_object('day', private.kst_today()::text, 'week', private.kst_week_key(),
                                   'd', '{}'::jsonb, 'w', '{}'::jsonb, 'cd', '[]'::jsonb, 'cw', '[]'::jsonb));

  insert into public.game_saves (user_id, game_id, rev, schema_version, state)
  values (p_uid, 'npb', 1, 3, v_state);

  perform private.ledger_post(p_uid, 'npb', 'coins', 5000, 'system:issuance', 'starter_grant', 'bootstrap', p_uid::text, p_uid::text || ':bootstrap:coins', 'system');
  perform private.ledger_post(p_uid, 'npb', 'gems',    600, 'system:issuance', 'starter_grant', 'bootstrap', p_uid::text, p_uid::text || ':bootstrap:gems',  'system');

  -- 시스템 우편 3통 (클라 defMailbox()와 같은 id·내용·첨부)
  insert into public.mailboxes (user_id, game_id, mail_key, tag, title, body, attachments, sort_idx) values
   (p_uid, 'npb', 'm_welcome', '시스템', 'v1.1 업데이트 기념 보상',
    $m$스타디움 나이트 카드 베이스볼 v1.1 업데이트를 기념해 보석 100개와 코인 3,000을 드려요.

새로 열린 대전(PvP) 랭킹전과 주간/전체 랭킹, 7일 출석, 일일·주간 미션을 함께 즐겨 주세요!$m$,
    '[{"currency":"coins","amount":3000},{"currency":"gems","amount":100}]'::jsonb, 0),
   (p_uid, 'npb', 'm_season', '시즌', '시즌 1 개막 지원금',
    $m$새 시즌 개막을 축하해 코인 2,000을 지원해 드려요.$m$,
    '[{"currency":"coins","amount":2000}]'::jsonb, 1),
   (p_uid, 'npb', 'm_pvp', '안내', '대전(PvP) 랭킹전 오픈 안내',
    $m$가상의 매니저 32명과 겨루는 연습용 대전 랭킹전이 열렸어요.

· 상대 매니저의 실제 라인업과 9이닝 경기를 치러요.
· 승리하면 RP가 오르고, 패배하면 RP가 내려가요.
· 주간 랭킹은 매주 월요일, 전체 랭킹은 누적 RP 기준이에요.
· RP가 티어 기준에 도달하면 티어 보상을 받을 수 있어요.$m$,
    '[]'::jsonb, 2);

  return private.npb_compose_save(p_uid) || jsonb_build_object('bootstrapped', true);
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. rpc_save_get_npb — GET /v1/saves/npb
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.rpc_save_get_npb(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.rate_limit('save:get:' || p_uid::text, 60, 60);
  return private.npb_compose_save(p_uid);
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. rpc_save_put_npb — PUT /v1/saves/npb (prefs·deck·batting·bullpen 한정 · rev 낙관적 동시성)
--    클라가 보낸 재화·카드·천장은 절대 받지 않는다: 허용 키 외 → INVALID_INPUT
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.rpc_save_put_npb(p_uid uuid, p_rev bigint, p_patch jsonb, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_save public.game_saves%rowtype; v_state jsonb; v_k text; v_prefs jsonb; v_keys text[];
  v_deck jsonb; v_batting jsonb; v_bullpen jsonb; v_settings jsonb; v_out jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'save_put_npb', p_idem, md5(coalesce(p_rev::text, '') || ':' || md5(coalesce(p_patch::text, ''))));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('grow:saveput:' || p_uid::text, 60, 60);

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then raise exception 'INVALID_INPUT:patch'; end if;
  select array_agg(k) into v_keys from jsonb_object_keys(p_patch) k;
  if v_keys is not null and exists (select 1 from unnest(v_keys) k where k not in ('settings','deck','batting','bullpen')) then
    raise exception 'INVALID_INPUT:forbidden_field';
  end if;

  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;
  if p_rev is null or p_rev <> v_save.rev then raise exception 'CONFLICT_REV:%', v_save.rev; end if;

  v_state := v_save.state;

  if p_patch ? 'settings' then
    v_settings := p_patch -> 'settings';
    if jsonb_typeof(v_settings) <> 'object' then raise exception 'INVALID_INPUT:settings'; end if;
    if exists (select 1 from jsonb_object_keys(v_settings) k where k not in ('bgm','sfx','bgmSet','sfxSet','speed')) then
      raise exception 'INVALID_INPUT:settings_key';
    end if;
    if v_settings ? 'speed' and (v_settings ->> 'speed') not in ('normal','fast') then raise exception 'INVALID_INPUT:speed'; end if;
    if (v_settings ? 'bgm' and jsonb_typeof(v_settings -> 'bgm') <> 'boolean')
       or (v_settings ? 'sfx' and jsonb_typeof(v_settings -> 'sfx') <> 'boolean')
       or (v_settings ? 'bgmSet' and jsonb_typeof(v_settings -> 'bgmSet') <> 'boolean')
       or (v_settings ? 'sfxSet' and jsonb_typeof(v_settings -> 'sfxSet') <> 'boolean') then
      raise exception 'INVALID_INPUT:settings_type';
    end if;
    v_prefs := coalesce((select prefs from public.profiles where user_id = p_uid and game_id = 'npb'), '{}'::jsonb) || v_settings;
    update public.profiles set prefs = v_prefs, updated_at = now() where user_id = p_uid and game_id = 'npb';
  end if;

  if p_patch ? 'deck' then
    v_deck := private.npb_validate_deck(p_patch -> 'deck', v_state -> 'cards');
    v_state := jsonb_set(v_state, '{deck}', v_deck, true);
  end if;
  if p_patch ? 'batting' then
    v_batting := private.npb_validate_batting(p_patch -> 'batting', v_state -> 'deck');
    v_state := jsonb_set(v_state, '{batting}', v_batting, true);
  end if;
  if p_patch ? 'bullpen' then
    v_bullpen := private.npb_validate_bullpen(p_patch -> 'bullpen', v_state -> 'cards', v_state -> 'deck' ->> 'P');
    v_state := jsonb_set(v_state, '{bullpen}', v_bullpen, true);
  end if;

  update public.game_saves set state = v_state, rev = rev + 1, updated_at = now()
   where user_id = p_uid and game_id = 'npb';
  v_out := private.npb_compose_save(p_uid);
  return private.idem_commit(p_uid, 'save_put_npb', p_idem, v_out);
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. rpc_gacha_npb — 가챠 (보완 #1: cost_txn_id 상호 연결 원자화)
--    순서: ① txn uuid 선발급 ② 확률표 스냅샷 ③ 추첨(메모리) ④ gacha_logs insert(cost_txn_id=v_txn) → log_id
--         ⑤ ledger_post(p_txn=v_txn, ref_type='gacha_log', ref_id=log_id)  — 보석 차감·잔고 검증(부족 시 예외→전체 롤백)
--         ⑥ game_saves 갱신 ⑦ idem_commit
--    ⇒ ledger.ref_id = gacha_logs.id, gacha_logs.cost_txn_id = ledger.txn_id (양방향 1:1, 'pending' 잔재 0)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.rpc_gacha_npb(p_uid uuid, p_count int, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_save public.game_saves%rowtype; v_state jsonb; v_rev bigint;
  v_cost int; v_pity int; v_pity_before int; v_got jsonb := '[]'::jsonb;
  v_txn uuid; v_log_id bigint; v_i int; v_r numeric; v_grade text; v_pick text; v_rare boolean := false;
  v_rates jsonb; v_bal bigint; v_resp jsonb; v_card jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'gacha_npb', p_idem, md5(coalesce(p_count::text, '')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('gacha:' || p_uid::text, 30, 60);

  if p_count is null or p_count not in (1, 10) then raise exception 'INVALID_INPUT:count'; end if;

  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;
  v_state := private.npb_roll_periods(v_save.state);
  v_rev := v_save.rev;

  v_cost := case p_count when 1 then 60 else 540 end;
  select balance into v_bal from public.wallets where user_id = p_uid and game_id = 'npb' and currency = 'gems';
  if coalesce(v_bal, 0) < v_cost then raise exception 'INSUFFICIENT_FUNDS:gems'; end if;

  select value into v_rates from public.notices_remote_config
   where game_id = 'npb' and key = 'gacha_rates' and is_active;
  if v_rates is null then raise exception 'INTERNAL:gacha_rates_missing'; end if;

  v_pity := coalesce((v_state ->> 'pity')::int, 0);
  v_pity_before := v_pity;
  v_txn := gen_random_uuid();                -- ① 원장 txn을 미리 발급해 로그와 상호 참조한다

  -- ②③ 추첨(DB 쓰기 없음)
  for v_i in 1..p_count loop
    v_pity := v_pity + 1;
    v_r := random() * 100;
    v_grade := case
      when v_r < (v_rates ->> 'SSR')::numeric then 'SSR'
      when v_r < (v_rates ->> 'SSR')::numeric + (v_rates ->> 'SR')::numeric then 'SR'
      when v_r < (v_rates ->> 'SSR')::numeric + (v_rates ->> 'SR')::numeric + (v_rates ->> 'R')::numeric then 'R'
      else 'N' end;
    if v_pity >= 30 then v_grade := 'SSR'; end if;                                                  -- 30회 천장
    if p_count = 10 and v_i = 10 and not v_rare and v_grade <> 'SSR' then v_grade := 'SR'; end if;  -- 10연차 SR+ 보장
    if v_grade in ('SSR','SR') then v_rare := true; end if;

    select id into v_pick from private.npb_players where grade = v_grade order by random() limit 1;
    if v_pick is null then raise exception 'INTERNAL:pool_empty:%', v_grade; end if;

    v_got := v_got || to_jsonb(v_pick);
    v_card := coalesce(v_state -> 'cards' -> v_pick, jsonb_build_object('n', 0, 'lv', 0, 'lb', 0, 'chips', '[]'::jsonb));
    v_card := v_card || jsonb_build_object('n', coalesce((v_card ->> 'n')::int, 0) + 1,
                                           'lv', coalesce((v_card ->> 'lv')::int, 0),
                                           'lb', coalesce((v_card ->> 'lb')::int, 0),
                                           'chips', coalesce(v_card -> 'chips', '[]'::jsonb));
    v_state := jsonb_set(v_state, array['cards', v_pick], v_card, true);
    v_pity := case when v_grade = 'SSR' then 0 else v_pity end;
    v_state := jsonb_set(v_state, '{pity}', to_jsonb(v_pity), true);
  end loop;

  -- ④ 가챠 로그 먼저 기록(cost_txn_id = v_txn) → log id 확보
  insert into public.gacha_logs (user_id, game_id, banner, count, cost_txn_id, results,
                                 pity_before, pity_after, rates_snapshot)
  values (p_uid, 'npb', 'standard_npb', p_count, v_txn, v_got, v_pity_before, v_pity, v_rates)
  returning id into v_log_id;

  -- ⑤ 원장 차감: 같은 txn_id로 지갑/시스템 2줄 + ref_id = gacha_logs.id (양방향 연결 완성)
  perform private.ledger_post(p_uid, 'npb', 'gems', -v_cost, 'system:sink', 'gacha_npb',
                              'gacha_log', v_log_id::text, p_idem::text, 'user', v_txn);

  -- 미션 카운터(서버 권위)
  v_state := private.npb_bump_mission(v_state, 'gacha', p_count);

  -- ⑥ 세이브 갱신
  update public.game_saves set state = v_state, rev = v_rev + 1, updated_at = now()
   where user_id = p_uid and game_id = 'npb';

  v_resp := jsonb_build_object('got', v_got, 'state', v_state, 'wallets', private.npb_wallets(p_uid),
                               'rev', v_rev + 1, 'txn_id', v_txn, 'gacha_log_id', v_log_id,
                               'pity', v_pity, 'cost', v_cost);
  return private.idem_commit(p_uid, 'gacha_npb', p_idem, v_resp);
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. rpc_shop_npb — 상점 (v1.3.0: 준비 중 가드. IAP 영수증 검증 경로 없이는 절대 지급하지 않는다)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.rpc_shop_npb(p_uid uuid, p_product_id text, p_purchase_token text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_idem jsonb; v_switch jsonb; v_prod private.iap_products%rowtype;
begin
  v_idem := private.idem_begin(p_uid, 'shop_npb', p_idem, md5(coalesce(p_product_id, '') || ':' || coalesce(p_purchase_token, '')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('shop:' || p_uid::text, 20, 60);

  select value into v_switch from public.notices_remote_config where game_id = 'npb' and key = 'kill_switches' and is_active;
  if v_switch is null or not coalesce(private.try_bool(v_switch -> 'npb_iap', false), false) or not coalesce(private.try_bool(v_switch -> 'npb_shop', false), false) then
    raise exception 'SHOP_NOT_READY';
  end if;
  select * into v_prod from private.iap_products where game_id = 'npb' and product_id = p_product_id and is_active;
  if not found then raise exception 'INVALID_INPUT:unknown_product'; end if;
  if p_purchase_token is null or length(p_purchase_token) < 8 then raise exception 'RECEIPT_INVALID'; end if;
  -- Google Play purchases.products.get 검증·지급은 M3(결제 오픈) 범위다. 검증 없는 지급 경로를 만들지 않는다.
  raise exception 'RECEIPT_NOT_VERIFIED';
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. rpc_grow_npb — 육성/강화: enhance · limit_break · synthesize · equip_chips
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.rpc_grow_npb(p_uid uuid, p_action text, p_player_id text, p_payload jsonb, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_save public.game_saves%rowtype; v_state jsonb; v_rev bigint; v_card jsonb;
  v_lv int; v_lb int; v_n int; v_old_chips text[]; v_new_chips text[]; v_kind text; v_chip text;
  v_dup int; v_coins int; v_extra jsonb := '{}'::jsonb; v_chk record; v_owner int; v_have int;
  v_pool text[]; v_resp jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'grow_npb', p_idem, md5(coalesce(p_action, '') || ':' || coalesce(p_player_id, '') || ':' || md5(coalesce(p_payload::text, ''))));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('grow:' || p_uid::text, 60, 60);

  if p_action not in ('enhance','limit_break','synthesize','equip_chips') then raise exception 'INVALID_INPUT:action'; end if;

  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;
  v_state := private.npb_roll_periods(v_save.state);
  v_rev := v_save.rev;

  v_card := v_state -> 'cards' -> coalesce(p_player_id, '');
  if p_player_id is null or v_card is null or jsonb_typeof(v_card) <> 'object' then raise exception 'NOT_OWNED'; end if;
  v_lv := coalesce((v_card ->> 'lv')::int, 0);
  v_lb := coalesce((v_card ->> 'lb')::int, 0);
  v_n  := coalesce((v_card ->> 'n')::int, 0);
  v_kind := private.npb_player_kind(p_player_id);
  if v_kind is null then raise exception 'INVALID_INPUT:unknown_player'; end if;

  if p_action = 'enhance' then
    if v_lv >= 5 then raise exception 'LIMIT_REACHED:lv_max'; end if;
    if v_n < 2 then raise exception 'INVALID_INPUT:duplicate_required'; end if;
    perform private.ledger_post(p_uid, 'npb', 'coins', -500, 'system:sink', 'enhance_npb', 'card', p_player_id, p_idem::text, 'user');
    v_card := v_card || jsonb_build_object('lv', v_lv + 1, 'n', v_n - 1);
    v_state := private.npb_bump_mission(jsonb_set(v_state, array['cards', p_player_id], v_card, true), 'enh', 1);
    v_extra := jsonb_build_object('lv', v_lv + 1, 'coins_cost', 500);

  elsif p_action = 'limit_break' then
    if v_lb >= 5 then raise exception 'LIMIT_REACHED:lb_max'; end if;
    v_dup   := (array[2,3,4,5,6])[v_lb + 1];
    v_coins := (array[800,1500,2500,4000,6000])[v_lb + 1];
    if v_n < v_dup then raise exception 'INVALID_INPUT:duplicate_required'; end if;
    perform private.ledger_post(p_uid, 'npb', 'coins', -v_coins, 'system:sink', 'limit_break_npb', 'card', p_player_id, p_idem::text, 'user');
    v_card := v_card || jsonb_build_object('lb', v_lb + 1, 'n', v_n - v_dup);
    v_state := private.npb_bump_mission(jsonb_set(v_state, array['cards', p_player_id], v_card, true), 'enh', 1);
    v_extra := jsonb_build_object('lb', v_lb + 1, 'coins_cost', v_coins);

  elsif p_action = 'synthesize' then
    if v_n < 2 then raise exception 'INVALID_INPUT:duplicate_required'; end if;
    perform private.ledger_post(p_uid, 'npb', 'coins', -800, 'system:sink', 'synth_npb', 'card', p_player_id, p_idem::text, 'user');
    v_pool := private.npb_chip_ids(v_kind);
    v_chip := v_pool[1 + floor(random() * array_length(v_pool, 1))::int];
    v_card := v_card || jsonb_build_object('n', v_n - 2);
    v_state := jsonb_set(v_state, array['cards', p_player_id], v_card, true);
    v_state := jsonb_set(v_state, '{chips}', coalesce(v_state -> 'chips', '{}'::jsonb) || jsonb_build_object(v_chip, coalesce((v_state -> 'chips' ->> v_chip)::int, 0) + 1), true);
    v_state := private.npb_bump_mission(v_state, 'enh', 1);
    v_extra := jsonb_build_object('chip_id', v_chip, 'coins_cost', 800);

  else -- equip_chips: p_payload = {"chips": [chipId|null, chipId|null]}
    if jsonb_typeof(p_payload -> 'chips') <> 'array' then raise exception 'INVALID_INPUT:chips'; end if;
    if jsonb_array_length(p_payload -> 'chips') > 2 then raise exception 'INVALID_INPUT:chips_len'; end if;
    v_new_chips := array[]::text[];
    for v_chip in select coalesce(x, '') from jsonb_array_elements_text(p_payload -> 'chips') x loop
      if v_chip = '' then continue; end if;
      if not (v_chip = any(private.npb_chip_ids(v_kind))) then raise exception 'INVALID_INPUT:chip_kind:%', v_chip; end if;
      if v_chip = any(v_new_chips) then raise exception 'INVALID_INPUT:chip_duplicate:%', v_chip; end if;
      v_new_chips := v_new_chips || v_chip;
    end loop;
    if array_length(v_new_chips, 1) > 2 then raise exception 'INVALID_INPUT:chips_len'; end if;
    if array_length(v_new_chips, 1) = 2 and v_lb < 1 then raise exception 'INVALID_INPUT:slot2_locked'; end if;
    v_old_chips := array(select jsonb_array_elements_text(coalesce(v_card -> 'chips', '[]'::jsonb)));

    -- 보관함: 새 배열에 없는 칩은 반환(+) , 새로 생긴 칩은 차감(-) — 장착 전 보유 수 검증
    v_state := jsonb_set(v_state, '{chips}', coalesce(v_state -> 'chips', '{}'::jsonb), true);
    foreach v_chip in array v_new_chips loop
      if not (v_chip = any(v_old_chips)) then
        v_have := coalesce((v_state -> 'chips' ->> v_chip)::int, 0);
        if v_have < 1 then raise exception 'NOT_OWNED:chip:%', v_chip; end if;
        if v_have - 1 <= 0 then v_state := v_state #- array['chips', v_chip];
        else v_state := jsonb_set(v_state, array['chips', v_chip], to_jsonb(v_have - 1), true); end if;
      end if;
    end loop;
    foreach v_chip in array v_old_chips loop
      if not (v_chip = any(v_new_chips)) then
        v_state := jsonb_set(v_state, array['chips', v_chip], to_jsonb(coalesce((v_state -> 'chips' ->> v_chip)::int, 0) + 1), true);
      end if;
    end loop;
    v_card := v_card || jsonb_build_object('chips', to_jsonb(v_new_chips));
    v_state := jsonb_set(v_state, array['cards', p_player_id], v_card, true);
  end if;

  update public.game_saves set state = v_state, rev = v_rev + 1, updated_at = now()
   where user_id = p_uid and game_id = 'npb';

  v_resp := jsonb_build_object('action', p_action, 'player_id', p_player_id, 'rev', v_rev + 1,
                               'state', v_state, 'wallets', private.npb_wallets(p_uid)) || v_extra;
  return private.idem_commit(p_uid, 'grow_npb', p_idem, v_resp);
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. rpc_match_start_npb — 경기 시작(리그 매치 티켓 발급)  POST /v1/games/npb/matches
--    * 1인 오픈 티켓 1개. 유효한 오픈 티켓이 있으면 그대로 반환(중복 발급 0)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.rpc_match_start_npb(p_uid uuid, p_mode text, p_opp_team_id text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_save public.game_saves%rowtype; v_t public.pvp_matches%rowtype;
  v_game int; v_opp text; v_teams text[] := private.npb_team_ids(); v_seed text; v_exp timestamptz;
begin
  v_idem := private.idem_begin(p_uid, 'match_start_npb', p_idem, md5(coalesce(p_mode,'season') || ':' || coalesce(p_opp_team_id,'')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('match:start:' || p_uid::text, 30, 60);

  if coalesce(p_mode, 'season') <> 'season' then raise exception 'INVALID_INPUT:mode'; end if;

  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;
  v_game := coalesce((v_save.state -> 'season' ->> 'game')::int, 1);

  select * into v_t from public.pvp_matches
   where attacker_id = p_uid and mode = 'season' and status = 'open' and expires_at > now()
   order by created_at desc limit 1 for update;
  if found then
    return private.idem_commit(p_uid, 'match_start_npb', p_idem, jsonb_build_object(
      'match_id', v_t.id, 'seed', v_t.seed, 'opp_snapshot', v_t.opponent_snapshot,
      'expires_at', v_t.expires_at, 'mode', 'season', 'reused', true));
  end if;
  update public.pvp_matches set status = 'expired' where attacker_id = p_uid and mode = 'season' and status = 'open';

  v_opp := p_opp_team_id;
  if v_opp is null or not (v_opp = any(v_teams)) then
    v_opp := v_teams[((v_game - 1) % array_length(v_teams, 1)) + 1];
  end if;
  v_seed := substr(md5(random()::text || clock_timestamp()::text || gen_random_uuid()::text), 1, 16);
  v_exp := now() + interval '30 minutes';
  insert into public.pvp_matches (season_id, mode, attacker_id, opponent_kind, opponent_id, opponent_snapshot, seed, expires_at)
  values (1, 'season', p_uid, 'bot', v_opp, jsonb_build_object('team_id', v_opp, 'season_game', v_game), v_seed, v_exp)
  returning * into v_t;

  return private.idem_commit(p_uid, 'match_start_npb', p_idem, jsonb_build_object(
    'match_id', v_t.id, 'seed', v_seed, 'opp_snapshot', v_t.opponent_snapshot,
    'expires_at', v_exp, 'mode', 'season', 'reused', false));
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. rpc_match_result_npb — 경기 종료(정산)  POST /v1/games/npb/matches/{id}/result
--    보상: 승 800코인+20보석 · 무 500코인 · 패 300코인 (서버 계산)
--    시즌표·다른 구단 경기·미션 카운터·스탯(제출값 검증 병합)·원장 지급을 한 트랜잭션으로
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.rpc_match_result_npb(
  p_uid uuid, p_match_id uuid, p_result text, p_score jsonb, p_innings int, p_digest text, p_stats jsonb, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_t public.pvp_matches%rowtype; v_save public.game_saves%rowtype; v_state jsonb; v_season jsonb; v_table jsonb;
  v_u int; v_o int; v_expect text; v_coins int; v_gems int; v_txn_coins uuid; v_txn_gems uuid;
  v_teams text[] := private.npb_team_ids(); v_rest text[]; v_i int; v_a text; v_b text; v_win text; v_lose text;
  v_game int; v_opp text; k text; v_st jsonb; v_stats jsonb; v_field text; v_val int; v_resp jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'match_result_npb', p_idem, md5(coalesce(p_match_id::text,'') || ':' || coalesce(p_result,'') || ':' || coalesce(p_score::text,'')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('match:result:' || p_uid::text, 60, 60);

  select * into v_t from public.pvp_matches where id = p_match_id and attacker_id = p_uid for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_t.mode <> 'season' then raise exception 'INVALID_INPUT:mode'; end if;
  if v_t.status = 'settled' then raise exception 'ALREADY_SETTLED'; end if;
  if v_t.status <> 'open' or v_t.expires_at < now() then raise exception 'MATCH_EXPIRED'; end if;

  if p_result not in ('win','lose','draw') then raise exception 'INVALID_INPUT:result'; end if;
  v_u := private.try_int(p_score ->> 'user'); v_o := private.try_int(p_score ->> 'opp');
  if v_u is null or v_o is null or v_u < 0 or v_o < 0 or v_u > 99 or v_o > 99 then raise exception 'INVALID_INPUT:score'; end if;
  v_expect := case when v_u > v_o then 'win' when v_u < v_o then 'lose' else 'draw' end;
  if v_expect <> p_result then raise exception 'INVALID_INPUT:result_mismatch'; end if;
  if p_innings is not null and (p_innings < 9 or p_innings > 20) then raise exception 'INVALID_INPUT:innings'; end if;

  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;
  v_state := private.npb_roll_periods(v_save.state);

  -- 보상 (서버 고정표)
  v_coins := case p_result when 'win' then 800 when 'draw' then 500 else 300 end;
  v_gems  := case p_result when 'win' then 20 else 0 end;
  v_txn_coins := private.ledger_post(p_uid, 'npb', 'coins', v_coins, 'system:issuance', 'match_reward_npb', 'pvp_match', p_match_id::text, p_idem::text || ':coins', 'user');
  if v_gems > 0 then
    v_txn_gems := private.ledger_post(p_uid, 'npb', 'gems', v_gems, 'system:issuance', 'match_reward_npb', 'pvp_match', p_match_id::text, p_idem::text || ':gems', 'user');
  end if;

  -- 시즌표 갱신 + 다른 구단 경기 시뮬레이션(서버)
  v_season := coalesce(v_state -> 'season', '{"game":1,"w":0,"l":0,"d":0,"table":{}}'::jsonb);
  v_table := coalesce(v_season -> 'table', '{}'::jsonb);
  v_game := coalesce((v_season ->> 'game')::int, 1) + 1;
  v_opp := v_t.opponent_id;
  v_table := v_table || jsonb_build_object(v_opp, coalesce(v_table -> v_opp, '{"w":0,"l":0,"d":0}'::jsonb));
  if p_result = 'win' then v_table := jsonb_set(v_table, array[v_opp, 'l'], to_jsonb(coalesce((v_table -> v_opp ->> 'l')::int, 0) + 1));
  elsif p_result = 'lose' then v_table := jsonb_set(v_table, array[v_opp, 'w'], to_jsonb(coalesce((v_table -> v_opp ->> 'w')::int, 0) + 1));
  else v_table := jsonb_set(v_table, array[v_opp, 'd'], to_jsonb(coalesce((v_table -> v_opp ->> 'd')::int, 0) + 1)); end if;

  v_rest := array(select x from unnest(v_teams) x where x <> v_opp order by random());
  for v_i in 1..(array_length(v_rest,1) / 2) loop
    v_a := v_rest[v_i * 2 - 1]; v_b := v_rest[v_i * 2];
    if v_a is null or v_b is null then continue; end if;
    v_table := v_table || jsonb_build_object(v_a, coalesce(v_table -> v_a, '{"w":0,"l":0,"d":0}'::jsonb))
                       || jsonb_build_object(v_b, coalesce(v_table -> v_b, '{"w":0,"l":0,"d":0}'::jsonb));
    if random() < 0.5 then v_win := v_a; v_lose := v_b; else v_win := v_b; v_lose := v_a; end if;
    v_table := jsonb_set(v_table, array[v_win, 'w'], to_jsonb(coalesce((v_table -> v_win ->> 'w')::int, 0) + 1));
    v_table := jsonb_set(v_table, array[v_lose, 'l'], to_jsonb(coalesce((v_table -> v_lose ->> 'l')::int, 0) + 1));
  end loop;

  v_season := v_season || jsonb_build_object('game', v_game, 'table', v_table,
    'w', coalesce((v_season ->> 'w')::int, 0) + case when p_result = 'win' then 1 else 0 end,
    'l', coalesce((v_season ->> 'l')::int, 0) + case when p_result = 'lose' then 1 else 0 end,
    'd', coalesce((v_season ->> 'd')::int, 0) + case when p_result = 'draw' then 1 else 0 end);
  v_state := jsonb_set(v_state, '{season}', v_season, true);

  -- 스탯: 클라가 제출한 경기 후 누적값을 범위 검증 후 병합(P1 시드 재현 전 P0 단계)
  if p_stats is not null and jsonb_typeof(p_stats) = 'object' then
    v_stats := coalesce(v_state -> 'stats', '{}'::jsonb);
    for k in select jsonb_object_keys(p_stats) loop
      if not exists (select 1 from private.npb_players where id = k) then continue; end if;
      v_st := '{}'::jsonb;
      foreach v_field in array array['pa','ab','h','hr','rbi','bb','k','sb','ipOuts','er','kp','w','l','sv'] loop
        v_val := coalesce(private.try_int(coalesce((p_stats -> k) ->> v_field, '0')), 0);
        v_val := greatest(0, least(99999, v_val));
        v_st := v_st || jsonb_build_object(v_field, v_val);
      end loop;
      v_stats := v_stats || jsonb_build_object(k, v_st);
    end loop;
    v_state := jsonb_set(v_state, '{stats}', v_stats, true);
  end if;

  v_state := private.npb_bump_mission(v_state, 'match', 1);

  update public.game_saves set state = v_state, rev = v_save.rev + 1, updated_at = now()
   where user_id = p_uid and game_id = 'npb';
  update public.pvp_matches set status = 'settled', result = p_result, reward_txn_id = v_txn_coins,
         settled_at = now(), client_digest = p_digest
   where id = p_match_id;

  v_resp := jsonb_build_object('match_id', p_match_id, 'result', p_result,
    'score', jsonb_build_object('user', v_u, 'opp', v_o),
    'rewards', jsonb_build_object('coins', v_coins, 'gems', v_gems),
    'state', v_state, 'wallets', private.npb_wallets(p_uid), 'rev', v_save.rev + 1,
    'txn_coins', v_txn_coins, 'txn_gems', v_txn_gems);
  return private.idem_commit(p_uid, 'match_result_npb', p_idem, v_resp);
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. rpc_mail_claim_npb — 우편 보상 수령 (p_mail_id null = 모두 받기)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.rpc_mail_claim_npb(p_uid uuid, p_mail_id text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_save public.game_saves%rowtype; v_m public.mailboxes%rowtype; v_a jsonb;
  v_cur text; v_amt bigint; v_txn uuid; v_last uuid; v_claimed jsonb := '[]'::jsonb; v_resp jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'mail_claim_npb', p_idem, md5(coalesce(p_mail_id, 'ALL')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('mail:claim:' || p_uid::text, 30, 60);

  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;

  if p_mail_id is null then
    -- 보상 우편만 실제 수령 처리한다. 보상이 없는 안내 우편은 읽음 처리만(클라 claimAllMail과 동일 동작).
    for v_m in select * from public.mailboxes
                  where user_id = p_uid and game_id = 'npb' and claimed_at is null
                    and exists (select 1 from jsonb_array_elements(attachments) a
                                 where a ->> 'currency' in ('coins','gems') and coalesce(private.try_int(a ->> 'amount'), 0) > 0)
                  order by sort_idx, created_at for update loop
      v_last := null;
      for v_a in select jsonb_array_elements(v_m.attachments) loop
        v_cur := v_a ->> 'currency'; v_amt := coalesce(private.try_int(v_a ->> 'amount'), 0);
        if v_cur in ('coins','gems') and v_amt > 0 then
          v_txn := private.ledger_post(p_uid, 'npb', v_cur, v_amt, 'system:issuance', 'mail_claim', 'mail', v_m.id::text,
                                       p_idem::text || ':' || coalesce(v_m.mail_key, v_m.id::text) || ':' || v_cur, 'user');
          v_last := coalesce(v_last, v_txn);
        end if;
      end loop;
      update public.mailboxes set claimed_at = now(), read_at = coalesce(read_at, now()), claim_txn_id = v_last where id = v_m.id;
      v_claimed := v_claimed || to_jsonb(coalesce(v_m.mail_key, v_m.id::text));
    end loop;
    update public.mailboxes set read_at = coalesce(read_at, now()) where user_id = p_uid and game_id = 'npb' and read_at is null;
  else
    select * into v_m from public.mailboxes
     where user_id = p_uid and game_id = 'npb' and (mail_key = p_mail_id or id::text = p_mail_id) for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if v_m.claimed_at is not null then raise exception 'ALREADY_CLAIMED'; end if;
    v_last := null;
    for v_a in select jsonb_array_elements(v_m.attachments) loop
      v_cur := v_a ->> 'currency'; v_amt := coalesce(private.try_int(v_a ->> 'amount'), 0);
      if v_cur in ('coins','gems') and v_amt > 0 then
        v_txn := private.ledger_post(p_uid, 'npb', v_cur, v_amt, 'system:issuance', 'mail_claim', 'mail', v_m.id::text,
                                     p_idem::text || ':' || coalesce(v_m.mail_key, v_m.id::text) || ':' || v_cur, 'user');
        v_last := coalesce(v_last, v_txn);
      end if;
    end loop;
    update public.mailboxes set claimed_at = now(), read_at = coalesce(read_at, now()), claim_txn_id = v_last where id = v_m.id;
    v_claimed := jsonb_build_array(coalesce(v_m.mail_key, v_m.id::text));
  end if;

  update public.game_saves set rev = rev + 1, updated_at = now() where user_id = p_uid and game_id = 'npb';
  v_resp := jsonb_build_object('claimed', v_claimed, 'wallets', private.npb_wallets(p_uid),
                               'mail', private.npb_mail_json(p_uid), 'rev', v_save.rev + 1);
  return private.idem_commit(p_uid, 'mail_claim_npb', p_idem, v_resp);
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 10. rpc_migrate_npb — v1.2.1 로컬 세이브 무손실 마이그레이션 (1회 · 멱등)
--     * 같은 Idempotency-Key 재호출 = 저장 응답 그대로, 다른 키 재호출 = ALREADY_MIGRATED(409 + 현재 상태)
--     * 지갑: `system:migration` 원장 개시(부트스트랩 지급분은 migration_replace로 상계 → 잔고 = 로컬 값)
--     * 설정 → profiles.prefs, 우편 → mailboxes, PvP → pvp_ratings + pvp_tier_claims
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.npb_migrate_apply(p_uid uuid, p_local jsonb, p_from text, p_idem_text text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_save public.game_saves%rowtype; v_state jsonb; v_cards jsonb; v_chips jsonb; v_deck jsonb; v_batting jsonb; v_bullpen jsonb;
  v_coins bigint; v_gems bigint; v_cur bigint; v_pity int; v_adcount int; v_addate text; v_schema int;
  v_prefs jsonb; v_m jsonb; v_idx int; v_pvp jsonb; v_tier text; v_day date; v_att jsonb; v_mis jsonb; v_n int;
  v_extra text[] := array['coins','gems','settings','pvp','mailbox'];
  v_k text; v_att_json jsonb;
begin
  select * into v_save from public.game_saves where user_id = p_uid and game_id = 'npb' for update;
  if not found then raise exception 'NO_SAVE'; end if;
  if v_save.migrated_from is not null then raise exception 'ALREADY_MIGRATED'; end if;
  if p_local is null or jsonb_typeof(p_local) <> 'object' then raise exception 'INVALID_INPUT:local_state'; end if;

  v_coins := private.try_int(p_local ->> 'coins'); v_gems := private.try_int(p_local ->> 'gems');
  if v_coins is null or v_gems is null or v_coins < 0 or v_gems < 0 or v_coins > 1000000000 or v_gems > 1000000000 then
    raise exception 'INVALID_INPUT:currency';
  end if;
  if jsonb_typeof(p_local -> 'season') <> 'object' or jsonb_typeof(p_local -> 'cards') <> 'object' then
    raise exception 'INVALID_INPUT:state_shape';
  end if;

  v_cards := private.npb_validate_cards(p_local -> 'cards');
  v_chips := private.npb_validate_chip_inv(p_local -> 'chips');
  v_deck := private.npb_validate_deck(coalesce(p_local -> 'deck', '{}'::jsonb), v_cards);
  v_batting := private.npb_validate_batting(coalesce(p_local -> 'batting', 'null'::jsonb), v_deck);
  v_bullpen := private.npb_validate_bullpen(coalesce(p_local -> 'bullpen', '[]'::jsonb), v_cards, v_deck ->> 'P');

  v_pity := coalesce(private.try_int(p_local ->> 'pity'), 0);
  if v_pity < 0 or v_pity > 29 then raise exception 'INVALID_INPUT:pity'; end if;
  v_adcount := coalesce(private.try_int(p_local ->> 'adCount'), 0);
  if v_adcount < 0 or v_adcount > 5 then raise exception 'INVALID_INPUT:adCount'; end if;
  v_addate := coalesce(p_local ->> 'adDate', private.kst_today()::text);
  v_schema := coalesce(private.try_int(p_local ->> 'schema'), 2);

  v_att := coalesce(p_local -> 'att', jsonb_build_object('lastKey', '', 'day', 0, 'total', 0));
  v_mis := coalesce(p_local -> 'missions', jsonb_build_object('day', private.kst_today()::text, 'week', private.kst_week_key(),
                    'd', '{}'::jsonb, 'w', '{}'::jsonb, 'cd', '[]'::jsonb, 'cw', '[]'::jsonb));
  if jsonb_typeof(v_att) <> 'object' or jsonb_typeof(v_mis) <> 'object' then raise exception 'INVALID_INPUT:att_missions'; end if;

  -- state: 지갑·설정·PvP·우편을 뺀 나머지를 그대로 보존(클라 전용 키 포함 무손실) + 검증된 카드/라인업으로 갱신
  v_state := p_local - v_extra;
  v_state := v_state || jsonb_build_object(
    'schema', v_schema, 'cards', v_cards, 'deck', v_deck, 'batting', v_batting, 'bullpen', v_bullpen,
    'chips', v_chips, 'pity', v_pity, 'starterUsed', private.try_bool(p_local -> 'starterUsed', false),
    'adDate', v_addate, 'adCount', v_adcount, 'att', v_att, 'missions', v_mis);

  -- 지갑: 기존 잔고(부트스트랩 지급분)를 migration_replace로 상계한 뒤, 로컬 잔고를 migration_open으로 개시
  perform private.ensure_wallet(p_uid, 'npb', 'coins', false);
  perform private.ensure_wallet(p_uid, 'npb', 'gems', true);
  select balance into v_cur from public.wallets where user_id = p_uid and game_id = 'npb' and currency = 'coins' for update;
  if coalesce(v_cur, 0) <> 0 then
    perform private.ledger_post(p_uid, 'npb', 'coins', -v_cur, 'system:migration', 'migration_replace', 'game_save', 'npb',
                                p_idem_text || ':replace:coins', 'system');
  end if;
  if v_coins > 0 then
    perform private.ledger_post(p_uid, 'npb', 'coins', v_coins, 'system:migration', 'migration_open', 'game_save', 'npb',
                                p_idem_text || ':open:coins', 'system');
  end if;
  select balance into v_cur from public.wallets where user_id = p_uid and game_id = 'npb' and currency = 'gems' for update;
  if coalesce(v_cur, 0) <> 0 then
    perform private.ledger_post(p_uid, 'npb', 'gems', -v_cur, 'system:migration', 'migration_replace', 'game_save', 'npb',
                                p_idem_text || ':replace:gems', 'system');
  end if;
  if v_gems > 0 then
    perform private.ledger_post(p_uid, 'npb', 'gems', v_gems, 'system:migration', 'migration_open', 'game_save', 'npb',
                                p_idem_text || ':open:gems', 'system');
  end if;

  -- 설정 → profiles.prefs (+ game_saves.moved_prefs 에 원형 보관)
  v_prefs := coalesce(p_local -> 'settings', '{}'::jsonb);
  if jsonb_typeof(v_prefs) <> 'object' then v_prefs := '{}'::jsonb; end if;
  update public.profiles set prefs = v_prefs, updated_at = now() where user_id = p_uid and game_id = 'npb';

  -- 우편 이관(부트스트랩 템플릿을 지우고 로컬 mailbox 배열을 원래 순서대로)
  delete from public.mailboxes where user_id = p_uid and game_id = 'npb';
  v_idx := 0;
  if jsonb_typeof(p_local -> 'mailbox') = 'array' then
    for v_m in select jsonb_array_elements(p_local -> 'mailbox') loop
      v_att_json := '[]'::jsonb;
      if coalesce(private.try_int(v_m ->> 'coins'), 0) > 0 then v_att_json := v_att_json || jsonb_build_array(jsonb_build_object('currency','coins','amount',(v_m ->> 'coins')::bigint)); end if;
      if coalesce(private.try_int(v_m ->> 'gems'), 0) > 0 then v_att_json := v_att_json || jsonb_build_array(jsonb_build_object('currency','gems','amount',(v_m ->> 'gems')::bigint)); end if;
      insert into public.mailboxes (user_id, game_id, mail_key, tag, title, body, attachments, client_date, sort_idx, read_at, claimed_at)
      values (p_uid, 'npb', coalesce(v_m ->> 'id', 'm' || v_idx::text), coalesce(v_m ->> 'tag', '시스템'), coalesce(v_m ->> 'title', '우편'), coalesce(v_m ->> 'body', ''),
              v_att_json, coalesce(v_m ->> 'date', private.kst_today()::text), v_idx,
              case when private.try_bool(v_m -> 'read', false) then now() else null end,
              case when private.try_bool(v_m -> 'claimed', false) then now() else null end);
      v_idx := v_idx + 1;
    end loop;
  end if;

  -- PvP → pvp_ratings + pvp_tier_claims
  v_pvp := coalesce(p_local -> 'pvp', '{}'::jsonb);
  v_day := private.kst_today();
  if coalesce(v_pvp ->> 'day', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then v_day := (v_pvp ->> 'day')::date; end if;
  insert into public.pvp_ratings (user_id, game_id, season_id, rp, week_key, week_rp, w, l, d, week_w, week_l, streak, best_streak, day_key, daily_count)
  values (p_uid, 'npb', 1, coalesce(private.try_int(v_pvp ->> 'rp'), 1000), coalesce(v_pvp ->> 'weekKey', private.kst_week_key()),
          coalesce(private.try_int(v_pvp ->> 'weekRp'), 1000), coalesce(private.try_int(v_pvp ->> 'w'), 0), coalesce(private.try_int(v_pvp ->> 'l'), 0),
          coalesce(private.try_int(v_pvp ->> 'd'), 0), coalesce(private.try_int(v_pvp ->> 'weekW'), 0), coalesce(private.try_int(v_pvp ->> 'weekL'), 0),
          coalesce(private.try_int(v_pvp ->> 'streak'), 0), coalesce(private.try_int(v_pvp ->> 'bestStreak'), 0), v_day, coalesce(private.try_int(v_pvp ->> 'dailyCount'), 0))
  on conflict (user_id, game_id, season_id) do update set
    rp = excluded.rp, week_key = excluded.week_key, week_rp = excluded.week_rp, w = excluded.w, l = excluded.l, d = excluded.d,
    week_w = excluded.week_w, week_l = excluded.week_l, streak = excluded.streak, best_streak = excluded.best_streak,
    day_key = excluded.day_key, daily_count = excluded.daily_count, updated_at = now();
  delete from public.pvp_tier_claims where user_id = p_uid and season_id = 1;
  if jsonb_typeof(v_pvp -> 'claimed') = 'object' then
    for v_tier in select jsonb_object_keys(v_pvp -> 'claimed') loop
      if v_tier in ('bronze','silver','gold','platinum','diamond','master') and private.try_bool(v_pvp -> 'claimed' -> v_tier, false) then
        insert into public.pvp_tier_claims (user_id, season_id, tier_id, txn_id) values (p_uid, 1, v_tier, gen_random_uuid())
        on conflict do nothing;
      end if;
    end loop;
  end if;

  update public.game_saves
     set state = v_state, rev = rev + 1, schema_version = 3, migrated_from = p_from, migrated_at = now(),
         moved_prefs = v_prefs, updated_at = now()
   where user_id = p_uid and game_id = 'npb';

  return private.npb_compose_save(p_uid) || jsonb_build_object('migrated', true, 'migrated_from', p_from);
end $fn$;

create or replace function public.rpc_migrate_npb(
  p_uid uuid, p_local_state jsonb, p_local_saved_at timestamptz, p_client_version text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_idem jsonb; v_out jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'migrate_npb', p_idem,
              md5(coalesce(p_client_version, '') || ':' || coalesce(p_local_saved_at::text, '') || ':' || md5(coalesce(p_local_state::text, ''))));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('migrate:' || p_uid::text, 5, 60);

  v_out := private.npb_migrate_apply(p_uid, p_local_state, 'local_v1.2.1', p_idem::text);
  return private.idem_commit(p_uid, 'migrate_npb', p_idem, v_out);
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 11. rpc_legacy_lookup_npb / rpc_legacy_import_npb — 구 server.js 계정 이관(90일 유예)
--     * scrypt 비밀번호 검증은 Edge(Deno node:crypto)가 lookup으로 받은 salt/hash로 수행한다.
--     * 유예 기간: notices_remote_config('npb','legacy_grace').days (기본 90) · closes_at 경과 시 LEGACY_WINDOW_CLOSED
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.npb_legacy_grace() returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select coalesce((select value from public.notices_remote_config where game_id = 'npb' and key = 'legacy_grace' and is_active),
                  jsonb_build_object('days', 90, 'import_enabled', true))
$fn$;

create or replace function public.rpc_legacy_lookup_npb(p_username text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v private.npb_legacy_accounts%rowtype; v_grace jsonb := private.npb_legacy_grace();
begin
  perform private.rate_limit('legacy:lookup:' || coalesce(p_username, ''), 20, 60);
  select * into v from private.npb_legacy_accounts where username = p_username;
  if not found then raise exception 'NOT_FOUND'; end if;
  return jsonb_build_object(
    'username', v.username, 'salt', v.salt, 'hash', v.hash,
    'imported', v.imported_user_id is not null,
    'imported_at', v.imported_at,
    'expires_at', coalesce(v.expires_at, v.imported_at, now()) + make_interval(days => coalesce((v_grace ->> 'days')::int, 90)),
    'import_enabled', coalesce(private.try_bool(v_grace -> 'import_enabled', true), true),
    'closes_at', v_grace ->> 'closes_at');
end $fn$;

create or replace function public.rpc_legacy_import_npb(p_uid uuid, p_username text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v private.npb_legacy_accounts%rowtype; v_grace jsonb := private.npb_legacy_grace();
  v_days int := coalesce((v_grace ->> 'days')::int, 90); v_close timestamptz; v_out jsonb; v_existing uuid;
begin
  v_idem := private.idem_begin(p_uid, 'legacy_import_npb', p_idem, md5(coalesce(p_username, '')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('legacy:import:' || p_uid::text, 10, 60);

  if v_grace ->> 'closes_at' is not null then
    v_close := (v_grace ->> 'closes_at')::timestamptz;
    if now() > v_close then raise exception 'LEGACY_WINDOW_CLOSED'; end if;
  elsif coalesce(private.try_bool(v_grace -> 'import_enabled', true), true) = false then
    raise exception 'LEGACY_WINDOW_CLOSED';
  end if;

  select * into v from private.npb_legacy_accounts where username = p_username for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v.imported_user_id is not null then
    raise exception 'ALREADY_IMPORTED:%', v.imported_user_id::text;
  end if;
  if v.expires_at is not null and now() > v.expires_at then raise exception 'LEGACY_WINDOW_CLOSED'; end if;

  v_out := private.npb_migrate_apply(p_uid, coalesce(v.state, '{}'::jsonb), 'legacy_npb', p_idem::text);
  update private.npb_legacy_accounts
     set imported_user_id = p_uid, imported_at = now(),
         expires_at = coalesce(expires_at, now() + make_interval(days => v_days))
   where username = p_username;
  v_out := v_out || jsonb_build_object('legacy_username', p_username, 'grace_days', v_days,
                                       'grace_expires_at', now() + make_interval(days => v_days));
  return private.idem_commit(p_uid, 'legacy_import_npb', p_idem, v_out);
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 12. rpc_account_link_npb — 게스트(익명) → 이메일 OTP / Google 계정 전환
--     * 신규 연동: account_identities 등록 + users.is_guest=false
--     * 이미 다른 계정에 연동된 자격 증명: 기존 계정 상태 우선(병합). 게스트의 취향(prefs)만 기존 계정에 덮어쓴다.
--       게스트 세이브는 감사용으로 남기고 users.status='deleted', deleted_at=now() 처리.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.rpc_account_link_npb(
  p_uid uuid, p_provider text, p_external_hash text, p_email_masked text, p_idem uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_idem jsonb; v_ident public.account_identities%rowtype; v_owner uuid; v_out jsonb; v_gprefs jsonb; v_oprefs jsonb;
begin
  v_idem := private.idem_begin(p_uid, 'account_link_npb', p_idem, md5(coalesce(p_provider,'') || ':' || coalesce(p_external_hash,'')));
  if v_idem ? 'cached' then return v_idem -> 'cached'; end if;
  perform private.rate_limit('account:link:' || p_uid::text, 20, 60);

  if p_provider not in ('email','google') then raise exception 'INVALID_INPUT:provider'; end if;
  if p_external_hash is null or length(p_external_hash) < 32 then raise exception 'INVALID_INPUT:external_hash'; end if;
  if not exists (select 1 from public.users where id = p_uid) then raise exception 'NO_SAVE'; end if;

  select * into v_ident from public.account_identities where provider = p_provider and external_hash = p_external_hash for update;
  if found and v_ident.user_id = p_uid then
    update public.users set is_guest = false, linked_provider = p_provider, link_email_masked = coalesce(p_email_masked, link_email_masked) where id = p_uid;
    v_out := jsonb_build_object('linked', true, 'merged', false, 'user_id', p_uid, 'provider', p_provider)
             || private.npb_compose_save(p_uid);
    return private.idem_commit(p_uid, 'account_link_npb', p_idem, v_out);
  end if;

  if found then
    v_owner := v_ident.user_id;
    -- 기존 계정: 서버 상태 우선. 게스트 취향만 덮어쓴다.
    select prefs into v_gprefs from public.profiles where user_id = p_uid and game_id = 'npb';
    select prefs into v_oprefs from public.profiles where user_id = v_owner and game_id = 'npb';
    update public.profiles set prefs = coalesce(v_oprefs, '{}'::jsonb) || coalesce(v_gprefs, '{}'::jsonb), updated_at = now()
     where user_id = v_owner and game_id = 'npb';
    update public.users set status = 'deleted', deleted_at = now() where id = p_uid and id <> v_owner;
    v_out := jsonb_build_object('linked', true, 'merged', true, 'merged_into', v_owner, 'user_id', v_owner, 'provider', p_provider)
             || private.npb_compose_save(v_owner);
    return private.idem_commit(p_uid, 'account_link_npb', p_idem, v_out);
  end if;

  insert into public.account_identities (provider, external_hash, user_id, email_masked)
  values (p_provider, p_external_hash, p_uid, p_email_masked);
  update public.users set is_guest = false, linked_provider = p_provider, link_email_masked = coalesce(p_email_masked, link_email_masked) where id = p_uid;
  v_out := jsonb_build_object('linked', true, 'merged', false, 'user_id', p_uid, 'provider', p_provider)
           || private.npb_compose_save(p_uid);
  return private.idem_commit(p_uid, 'account_link_npb', p_idem, v_out);
end $fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 실행 권한: anon/authenticated 회수 → service_role(Edge)만 실행
-- ─────────────────────────────────────────────────────────────────────────────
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
