# supabase/ — 《스타디움 나이트 카드 베이스볼》 v1.3.0 서버 선행 패키지 (초안)

> 설계서: `jinguni-backend-security-admin-blueprint.md` (초안 v1.0) · M1~M2 선행 코드 패키지.
> **실제 Supabase 프로젝트 배포·실환경 실행은 이 저장소 작업 환경에서 미검증**이다. SQL은 로컬 PostgreSQL 16.2(pgserver)에서 실제 적용·검증했다(`sql-tests-results.json`).

## 구성

| 경로 | 내용 |
|---|---|
| `migrations/0001_core_schema.sql` | `private`/`public` 스키마 · 공용 테이블 · APPEND ONLY 트리거(원장·감사) · RLS ENABLE 정책 0개 · 클라 역할(anon/authenticated) 권한 전면 회수 · pg_cron 등록(가능한 환경에서만) |
| `migrations/0002_npb_players_seed.sql` | `private.npb_players` **144명 시드** (SSR 10 · SR 50 · R 55 · N 29) — `public/index.html` TEAMS와 100% 동일(가상 선수·가상 구단만) |
| `migrations/0003_npb_rpcs_core.sql` | `ledger_post` · `idem_begin/commit` · `rate_limit` + **핵심 RPC 12종** |
| `migrations/0004_npb_rpcs_aux.sql` | 보조 RPC(출석·미션·티어·PvP 시작/정산·우편 읽음·광고 보상·계정 삭제·SSV 기록·랭킹 스냅샷·레거시 유예 요약) |
| `migrations/0005_seed_config.sql` | `gacha_rates` · `kill_switches`(npb_iap/npb_shop/ads=false) · `legacy_grace`(90일, 2027-03-30) · `iap_products` |
| `verify_invariants.sql` | 원장·가챠 상호연결·RLS·권한 불변식 점검 (전 항목 0행이 정상) |
| `functions/api/` | Edge Function `api` 골격(Deno TS): JWT 검증 · 익명/이메일 OTP/Google · Idempotency-Key · 오류 봉투 · RPC 라우팅 · `.env.example` |
| `seed/npb_players_v121.json` | 선수 풀 원본 JSON(시드 생성 검증용) |
| `tests/` | `local_stub.sql`(로컬 전용 auth/role 스텁) · `pg_local.py` · `run_sql_tests.py` |

## 핵심 RPC 12종 (`public.rpc_*`, SECURITY DEFINER, `search_path=''`, service_role 전용)

| # | RPC | API | 비고 |
|---|---|---|---|
| 1 | `rpc_bootstrap_npb` | `POST /v1/accounts/bootstrap` | 초기 지갑(5,000코인·600보석, `starter_grant`) · 스타터 17장 · 우편 3통 · PvP 기본행 |
| 2 | `rpc_save_get_npb` | `GET /v1/saves/npb` | state+wallets+mail+pvp+prefs 합성 |
| 3 | `rpc_save_put_npb` | `PUT /v1/saves/npb` | **prefs·deck·batting·bullpen만** 허용 · `rev` 불일치 → `CONFLICT_REV` |
| 4 | `rpc_gacha_npb` | `POST /v1/games/npb/gacha` | 보완 #1: `gacha_logs.cost_txn_id` ↔ `currency_ledger.ref_id` 양방향 1:1 원자 연결 |
| 5 | `rpc_shop_npb` | `POST /v1/games/npb/shop` | v1.3.0 준비 중: `SHOP_NOT_READY` (킬스위치 ON이어도 미검증 토큰은 지급 없음) |
| 6 | `rpc_grow_npb` | `POST …/cards/{id}/enhance · limit-break · synthesize · chips` | enhance·limit_break·synthesize·equip_chips |
| 7 | `rpc_match_start_npb` | `POST /v1/games/npb/matches` | 매치 티켓(1인 오픈 1개·30분) |
| 8 | `rpc_match_result_npb` | `POST …/matches/{id}/result` | 승 800코인+20보석/무 500/패 300 · 시즌표·스탯·미션·원장 한 트랜잭션 |
| 9 | `rpc_mail_claim_npb` | `POST /v1/mail/{id}/claim` · `POST /v1/mail/claim-all` | 1통/모두 받기 · PK·행잠금으로 1회 |
| 10 | `rpc_migrate_npb` | `POST /v1/saves/npb/migrate` | v1.2.1 로컬 세이브 무손실 · 1회 · 멱등(다른 키 → `ALREADY_MIGRATED`) |
| 11 | `rpc_legacy_import_npb` | `POST /v1/legacy/npb/import` | 구 server.js 계정 이관(scrypt 검증은 Edge) · **90일 유예**(`legacy_grace`) |
| 12 | `rpc_account_link_npb` | (Edge `/v1/auth/email/verify`, `/v1/auth/google` 후속) | 게스트 → 이메일 OTP/Google 계정 전환 · 기존 계정에 이미 연동된 자격 증명이면 **기존 계정 우선 + 게스트 취향만 덮기** |

보조 RPC: `rpc_attendance_claim_npb`, `rpc_mission_claim_npb`, `rpc_tier_claim_npb`, `rpc_pvp_start_npb`, `rpc_pvp_result_npb`, `rpc_mail_read_npb`, `rpc_ad_reward_claim_npb`, `rpc_admob_ssv_record`, `rpc_account_delete_npb`.

## 무결성 규칙 요약

- 모든 재화 변동은 `private.ledger_post()` 하나: 지갑 잔고 조건부 감산(`balance + delta >= 0`) + 지갑/시스템 2줄 + `(txn_id,currency)` 합계 0 지연 제약 트리거.
- 멱등: 모든 변경 RPC가 `p_idem`(uuid) 필수 → `private.api_idempotency`. 같은 키·같은 인자 = 저장 응답, 다른 인자 = `IDEMPOTENCY_CONFLICT`, 진행 중 = `IN_PROGRESS`.
- 레이트리밋: 각 RPC 첫머리 `private.rate_limit(bucket, limit, window)` — 초과 시 `RATE_LIMITED:<retry_after>`.
- `state`에는 진행도만(cards·deck·batting·bullpen·chips·pity·season·stats·att·missions). `coins/gems`→`wallets`, `pvp`→`pvp_ratings`, `mailbox`→`mailboxes`, `settings`→`profiles.prefs`.
- RLS: `public` 전 테이블 ENABLE + 정책 0개, `anon/authenticated` 권한 0, `public.rpc_*` EXECUTE는 `service_role`만.

## 배포 순서 (형님 측 Actions/수동)

```bash
supabase link --project-ref <ref>
supabase db push                          # migrations 0001~0005
supabase secrets set --env-file supabase/functions/api/.env
supabase functions deploy api             # Edge Function api
```
- `gacha_rates`·`kill_switches`·`legacy_grace`·`iap_products` 는 0005 시드로 들어간다(운영 중에는 GM API/Studio에서 수정).
- 클라이언트는 `window.__NPB_API_BASE = "https://<ref>.supabase.co/functions/v1/api/v1"` 로 Edge 주소를 주입한다(APK 빌드 시 `www/config` 또는 빌드 스크립트 치환 — 비밀 아님).
- `pg_cron` 이 있는 프로젝트에서만 TTL 정리(`cleanup_expired`)·랭킹 스냅샷(`refresh_rankings`) 잡이 자동 등록된다(없으면 notice만 남김).

## 로컬 검증

```bash
python3 supabase/tests/run_sql_tests.py --out deliverables-v1.3.0/qa/sql-tests-results.json
```
- pgserver(pip) PostgreSQL 16.2 임시 클러스터 → `local_stub.sql`(auth.users·anon/authenticated/service_role 스텁) → 0001~0005 적용 → 82개 검사(무손실 마이그레이션 2종·멱등·가챠 상호연결·동시성 409·경기·PvP·우편·출석·미션·틀리미엄·계정 연동/병합·레거시 90일 유예·원장 공격 시도·RLS/권한·불변식 0행).
- 로컬 클러스터는 Supabase `auth` 스키마·JWT·pg_cron·PostgREST 가 없는 스텁 환경이다 → 실제 Auth 발송/Google OAuth/Edge 배포는 미검증(보고서 참조).
