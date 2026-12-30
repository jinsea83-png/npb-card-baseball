-- ============================================================================
-- 진구니 스튜디오 공용 서버 · 0001 core schema (초안 v1.0 기준 구현)
-- 《스타디움 나이트 카드 베이스볼》 v1.3.0 (versionCode 7) M1~M2 선행 패키지
--
-- 원칙
--   * public 테이블은 전부 RLS ENABLE + 정책 0개 (anon/authenticated 직접 접근 전면 차단)
--   * 클라이언트는 Edge Function `api`(service_role)를 통해서만 데이터에 닿는다
--   * 모든 재화 변동은 private.ledger_post() 한 곳으로만 (지갑 라인 + 시스템 라인 2줄)
--   * public 스키마의 모든 변경 RPC는 SECURITY DEFINER + SET search_path = '' + service_role 전용
--   * 날짜 경계는 전부 KST(Asia/Seoul), 서버 시각 기준
-- ============================================================================

-- gen_random_uuid() 는 PostgreSQL 13+ 내장. Supabase에는 pgcrypto도 함께 켠다(없으면 생략).
do $$
begin
  begin
    create extension if not exists pgcrypto;
  exception when others then
    raise notice 'pgcrypto 생략(내장 gen_random_uuid 사용): %', sqlerrm;
  end;
end $$;

-- ── 스키마 ──────────────────────────────────────────────────────────────────
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

-- ── 공통 헬퍼 ───────────────────────────────────────────────────────────────
create or replace function private.kst_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Seoul')::date
$$;

create or replace function private.kst_week_key() returns text
language sql stable set search_path = '' as $$
  select to_char(now() at time zone 'Asia/Seoul', 'IYYY-"W"IW')
$$;

-- APPEND ONLY 테이블 보호 트리거 (UPDATE/DELETE 금지)
create or replace function private.deny_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'APPEND_ONLY_TABLE';
end $$;

-- 트랜잭션 합계 0 검증 (지연 제약 트리거: 커밋 시점에 검사)
create or replace function private.assert_txn_zero() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.currency_ledger
              where txn_id = new.txn_id and currency = new.currency
              group by txn_id, currency having sum(amount) <> 0) then
    raise exception 'LEDGER_UNBALANCED:%', new.txn_id;
  end if;
  return null;
end $$;

-- ── 계정 ────────────────────────────────────────────────────────────────────
create table public.users (
  id uuid primary key references auth.users(id) on delete restrict,
  status text not null default 'active'
    check (status in ('active','suspended','banned','deleted')),
  signup_platform text,
  signup_app_version text,
  install_id text,
  is_guest boolean not null default true,            -- v1.3.0: 익명(게스트) → 이메일 OTP/Google 연동 시 false
  linked_provider text check (linked_provider in ('email','google')),
  link_email_masked text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  deleted_at timestamptz
);

-- v1.3.0 계정 연동(게스트 → 이메일 OTP / Google) 식별자. 원문 이메일은 저장하지 않는다(마스킹만).
create table public.account_identities (
  provider text not null check (provider in ('email','google')),
  external_hash text not null,                       -- 이메일/Google sub 문자열의 SHA-256 (Edge에서 계산, 원문 비저장)
  user_id uuid not null references public.users(id) on delete cascade,
  email_masked text,
  created_at timestamptz not null default now(),
  primary key (provider, external_hash)
);
create index account_identities_user_idx on public.account_identities (user_id);

create table public.profiles (
  user_id uuid not null references public.users(id) on delete cascade,
  game_id text not null check (game_id in ('npb','db')),
  nickname text not null default '',
  language text not null default 'ko',
  prefs jsonb not null default '{}'::jsonb,          -- bgm/sfx/bgmSet/sfxSet/speed
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id)
);

-- ── 지갑 / 이중 원장 ────────────────────────────────────────────────────────
create table public.wallets (
  user_id uuid not null references public.users(id) on delete cascade,
  game_id text not null check (game_id in ('npb','db')),
  currency text not null,                            -- npb: 'coins','gems'
  balance bigint not null default 0 check (balance >= 0),
  is_premium boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id, currency)
);

create table public.currency_ledger (
  id bigint generated always as identity primary key,
  txn_id uuid not null,
  created_at timestamptz not null default now(),
  user_id uuid null references public.users(id),
  game_id text not null,
  currency text not null,
  account text not null check (account in
    ('wallet','system:issuance','system:sink','system:iap','system:refund','system:admin','system:migration')),
  amount bigint not null check (amount <> 0),
  balance_after bigint null,
  reason_code text not null,
  ref_type text, ref_id text,
  idempotency_key text,
  actor text not null default 'system',
  constraint ledger_balance_after_wallet_only check ((account = 'wallet') = (balance_after is not null)),
  constraint ledger_wallet_has_user check ((account = 'wallet') = (user_id is not null))
);
create index currency_ledger_wallet_idx on public.currency_ledger (user_id, game_id, currency, id desc);
create index currency_ledger_txn_idx    on public.currency_ledger (txn_id);
create index currency_ledger_ref_idx    on public.currency_ledger (ref_type, ref_id);

create trigger trg_ledger_immutable before update or delete on public.currency_ledger
  for each row execute function private.deny_mutation();
create constraint trigger trg_ledger_zero after insert on public.currency_ledger
  deferrable initially deferred for each row execute function private.assert_txn_zero();

-- ── 세이브 ──────────────────────────────────────────────────────────────────
create table public.game_saves (
  user_id uuid not null references public.users(id) on delete cascade,
  game_id text not null check (game_id in ('npb','db')),
  rev bigint not null default 1,
  schema_version int not null,
  state jsonb not null,
  moved_prefs jsonb not null default '{}'::jsonb,   -- v1.2.1 설정을 profiles.prefs로 옮긴 사본(무손실 대조용)
  migrated_from text,                               -- 'local_v1.2.1' | 'legacy_npb' | null
  migrated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id)
);

-- ── 우편 ────────────────────────────────────────────────────────────────────
create table public.mailboxes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  game_id text not null,
  mail_key text,                                    -- 클라 우편 id(m_welcome 등) 또는 'admin:<audit_id>' — 중복 지급 방지
  tag text not null default '시스템',
  title text not null,
  body text not null default '',
  attachments jsonb not null default '[]'::jsonb,   -- [{"currency":"gems","amount":100}]
  sender text not null default 'system',
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  read_at timestamptz,
  claimed_at timestamptz,
  claim_txn_id uuid,
  client_date text,                                 -- v1.2.1 우편 date 표기(YYYY-MM-DD) 보존
  sort_idx int not null default 0,                  -- v1.2.1 mailbox 배열 순서 보존(작을수록 앞)
  unique (user_id, game_id, mail_key)
);
create index mailboxes_unclaimed_idx on public.mailboxes (user_id, game_id) where claimed_at is null;

-- ── 결제 영수증(공용 · M3 결제 오픈 시 사용) ──────────────────────────────
create table public.iap_receipts (
  purchase_token text primary key,
  user_id uuid not null references public.users(id),
  game_id text not null,
  product_id text not null,
  order_id text,
  purchase_state smallint not null,
  acknowledgement_state smallint,
  consumption_state smallint,
  obfuscated_account_id text,
  region_code text,
  quantity int not null default 1,
  status text not null check (status in ('verified','granted','consumed','canceled','pending','voided','failed')),
  granted_txn_id uuid, void_txn_id uuid,
  purchase_time timestamptz, verified_at timestamptz, acknowledged_at timestamptz, consumed_at timestamptz,
  voided_at timestamptz, void_reason text,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index iap_receipts_user_idx on public.iap_receipts (user_id, game_id, created_at desc);

create table private.iap_products (
  game_id text not null, product_id text not null,
  currency text not null, amount bigint not null,
  bonus jsonb not null default '{}'::jsonb,
  once_per_account boolean not null default false,
  is_active boolean not null default true,
  primary key (game_id, product_id)
);

-- ── 리모트 컨피그 / 공지 ────────────────────────────────────────────────────
create table public.notices_remote_config (
  game_id text not null,                            -- 'npb' | 'db' | 'common'
  key text not null,
  value jsonb not null,
  is_active boolean not null default true,
  version int not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (game_id, key)
);

-- ── PvP / 랭킹 (야구) ──────────────────────────────────────────────────────
create table public.pvp_ratings (
  user_id uuid not null references public.users(id) on delete cascade,
  game_id text not null default 'npb',
  season_id int not null default 1,
  rp int not null default 1000,
  week_key text not null,
  week_rp int not null default 1000,
  w int not null default 0, l int not null default 0, d int not null default 0,
  week_w int not null default 0, week_l int not null default 0,
  streak int not null default 0, best_streak int not null default 0,
  day_key date not null default private.kst_today(),
  daily_count int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id, season_id)
);
create index pvp_ratings_all_idx    on public.pvp_ratings (season_id, rp desc);
create index pvp_ratings_weekly_idx on public.pvp_ratings (season_id, week_key, week_rp desc);

create table public.pvp_matches (                   -- 경기 티켓(리그 시즌·PvP 공용)
  id uuid primary key default gen_random_uuid(),
  season_id int not null default 1,
  mode text not null check (mode in ('season','pvp')),
  attacker_id uuid not null references public.users(id),
  opponent_kind text not null check (opponent_kind in ('bot','user')),
  opponent_id text not null,
  opponent_snapshot jsonb not null,
  seed text not null,
  status text not null default 'open' check (status in ('open','settled','expired','void')),
  result text check (result in ('win','lose','draw')),
  rp_delta int, week_rp_delta int,
  reward_txn_id uuid,
  client_digest text,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  expires_at timestamptz not null
);
create index pvp_matches_attacker_idx on public.pvp_matches (attacker_id, created_at desc);
create unique index pvp_matches_one_open_idx on public.pvp_matches (attacker_id, mode) where status = 'open';

create table public.pvp_rankings (
  season_id int not null,
  scope text not null check (scope in ('all','weekly')),
  week_key text not null default '',
  rank int not null,
  user_id uuid not null references public.users(id),
  rp int not null, w int not null, l int not null,
  captured_at timestamptz not null default now(),
  primary key (season_id, scope, week_key, user_id)
);

create table public.pvp_tier_claims (
  user_id uuid not null references public.users(id) on delete cascade,
  season_id int not null default 1,
  tier_id text not null,
  claimed_at timestamptz not null default now(),
  txn_id uuid not null,
  primary key (user_id, season_id, tier_id)
);

-- ── 가챠 로그 ───────────────────────────────────────────────────────────────
create table public.gacha_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id),
  game_id text not null,
  banner text not null,
  count int not null,
  cost_txn_id uuid,
  results jsonb not null,
  pity_before int, pity_after int,
  rates_snapshot jsonb not null,
  created_at timestamptz not null default now()
);
create index gacha_logs_user_idx on public.gacha_logs (user_id, created_at desc);
create index gacha_logs_cost_txn_idx on public.gacha_logs (cost_txn_id);

-- ── 제재 / 관리자 / 감사 ────────────────────────────────────────────────────
create table public.admin_users (
  admin_id uuid primary key references auth.users(id),
  role text not null check (role in ('owner','gm','auditor')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.bans (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id),
  game_id text,
  scope text not null check (scope in ('login','purchase','rank','chat')),
  reason_code text not null,
  note text not null default '',
  issued_by uuid not null references public.admin_users(admin_id),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  lifted_at timestamptz,
  lifted_by uuid,
  created_at timestamptz not null default now()
);
create index bans_active_idx on public.bans (user_id) where lifted_at is null;

create table public.admin_audit_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  admin_id uuid not null references public.admin_users(admin_id),
  action text not null,
  target_type text not null, target_id text not null,
  reason text not null check (length(btrim(reason)) >= 10),
  before jsonb, after jsonb,
  result text not null default 'ok' check (result in ('ok','denied','error')),
  error text,
  request_id uuid not null default gen_random_uuid(),
  prev_hash text, row_hash text
);
create index admin_audit_logs_time_idx on public.admin_audit_logs (created_at desc);
create index admin_audit_logs_target_idx on public.admin_audit_logs (target_type, target_id);
create trigger trg_audit_immutable before update or delete on public.admin_audit_logs
  for each row execute function private.deny_mutation();

-- ── 보조 테이블 ─────────────────────────────────────────────────────────────
create table public.attendance_claims (
  user_id uuid not null references public.users(id) on delete cascade,
  game_id text not null, day_key date not null,
  cycle_day smallint not null,
  txn_id uuid, created_at timestamptz not null default now(),
  primary key (user_id, game_id, day_key)
);

create table public.mission_claims (
  user_id uuid not null references public.users(id) on delete cascade,
  game_id text not null, period_key text not null, mission_id text not null,
  txn_id uuid, claimed_at timestamptz not null default now(),
  primary key (user_id, game_id, period_key, mission_id)
);

create table public.ad_reward_claims (
  user_id uuid not null references public.users(id) on delete cascade,
  game_id text not null, day_key date not null, placement text not null,
  claimed_count int not null default 0,
  primary key (user_id, game_id, day_key, placement)
);
create table public.ad_ssv_events (
  trans_id text primary key,
  user_id uuid, game_id text, placement text,
  verified boolean not null default false,
  payload jsonb, created_at timestamptz not null default now()
);

create table public.refund_debts (
  user_id uuid not null references public.users(id) on delete cascade,
  game_id text not null, currency text not null,
  outstanding bigint not null check (outstanding > 0),
  receipt_token text references public.iap_receipts(purchase_token),
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id, currency)
);

-- 던블 스테이지 입장 티켓(공용 스키마 설계에 포함 · M3에서 사용)
create table public.db_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null check (kind in ('stage','special')),
  stage_idx int not null check (stage_idx between 0 and 39),
  diff smallint not null check (diff between 0 and 2),
  special_id text,
  status text not null default 'open' check (status in ('open','completed','abandoned','rejected')),
  flags text[] not null default '{}',
  entered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  completed_at timestamptz,
  duration_ms int,
  reward_txn_id uuid,
  created_at timestamptz not null default now()
);
create index db_runs_user_idx on public.db_runs (user_id, entered_at desc);

-- ── private: 레이트리밋 · API 멱등 ─────────────────────────────────────────
create table private.rate_limits (
  bucket_key text primary key, window_start timestamptz not null, count int not null
);
create table private.api_idempotency (
  user_id uuid not null, endpoint text not null, idem_key uuid not null,
  request_hash text not null,
  status text not null default 'in_progress' check (status in ('in_progress','done')),
  response jsonb, created_at timestamptz not null default now(),
  primary key (user_id, endpoint, idem_key)
);
create index api_idempotency_created_idx on private.api_idempotency (created_at);

-- ── private: 야구 정적 선수 풀 144명 (0002 시드) ──────────────────────────
create table private.npb_players (
  id text primary key,
  grade text not null check (grade in ('SSR','SR','R','N')),
  pos text not null check (pos in ('P','C','1B','2B','3B','SS','LF','CF','RF','DH')),
  name text not null,
  team_id text not null,
  team_name text not null,
  league text not null,
  ovr int not null check (ovr between 1 and 99)
);
create index npb_players_grade_idx on private.npb_players (grade);

-- ── private: 야구 구 server.js 계정 이관 테이블 — 90일 유예 후 삭제 ─────
create table private.npb_legacy_accounts (
  username text primary key, salt text not null, hash text not null,
  state jsonb, imported_user_id uuid, imported_at timestamptz, expires_at timestamptz
);

-- ── 권한: 클라 역할(anon/authenticated)은 아무것도 못 한다 ────────────────
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all sequences in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant select, update on all sequences in schema public to service_role;
grant select, insert, update, delete on all tables in schema private to service_role;
grant select, update on all sequences in schema private to service_role;

-- APPEND ONLY: service_role도 수정·삭제 불가
revoke update, delete, truncate on public.currency_ledger from anon, authenticated, service_role;
revoke update, delete, truncate on public.admin_audit_logs from anon, authenticated, service_role;

-- 향후 생성되는 객체의 기본 권한도 막는다
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema private revoke all on tables from anon, authenticated;
alter default privileges in schema private revoke all on functions from anon, authenticated;

-- ── RLS: public 전 테이블 ENABLE + 정책 0개 (anon/authenticated 전면 차단) ─
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
end $$;

-- ── TTL 정리 잡 (pg_cron 사용 가능한 환경에서만 등록) ─────────────────────
create or replace function private.cleanup_expired() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_idem int; v_rate int; v_mail int; v_match int; v_legacy int;
begin
  delete from private.api_idempotency where created_at < now() - interval '7 days';
  get diagnostics v_idem = row_count;
  delete from private.rate_limits where window_start < now() - interval '1 hour';
  get diagnostics v_rate = row_count;
  delete from public.mailboxes where claimed_at is not null and claimed_at < now() - interval '90 days';
  get diagnostics v_mail = row_count;
  update public.pvp_matches set status = 'expired'
   where status = 'open' and expires_at < now() - interval '24 hours';
  get diagnostics v_match = row_count;
  -- 90일 유예 종료 후에도 미이관 레거시 계정은 행 자체를 지우지 않고 imported_user_id가 null인 채 남긴다(감사용).
  -- 실제 삭제는 유예 종료 후 운영자가 수동 실행한다(보고서 6.6).
  return jsonb_build_object('idempotency', v_idem, 'rate_limits', v_rate, 'mailboxes', v_mail, 'expired_matches', v_match);
end $$;
revoke all on function private.cleanup_expired() from public, anon, authenticated;
grant execute on function private.cleanup_expired() to service_role;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      execute 'create extension if not exists pg_cron';
      execute 'select cron.schedule(''npb_cleanup_expired'', ''15 * * * *'', ''select private.cleanup_expired()'')';
      execute 'select cron.schedule(''npb_rank_snapshot'', ''*/5 * * * *'', ''select private.refresh_rankings()'')';
    exception when others then
      raise notice 'pg_cron 스케줄 등록 생략: %', sqlerrm;
    end;
  else
    raise notice 'pg_cron 미설치: TTL 정리·랭킹 스냅샷 잡은 Supabase 배포 시 등록된다';
  end if;
end $do$;
