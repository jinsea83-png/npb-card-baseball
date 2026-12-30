-- ============================================================================
-- verify_invariants.sql — 원장·보안 불변식 점검 (모든 쿼리는 0행이어야 정상)
-- 실행: psql "$DATABASE_URL" -f supabase/verify_invariants.sql
-- 실패(1행 이상) 시 psql 종료코드를 내려면: psql -v ON_ERROR_STOP=1 ...  + 각 쿼리 앞뒤 설명 참고
-- ============================================================================

-- [I1] 트랜잭션 합계 0 (지갑 라인 + 시스템 라인 합 = 0) — 0행이어야 정상
select 'I1_txn_unbalanced' as check_name, txn_id, currency, sum(amount) as total
  from public.currency_ledger group by txn_id, currency having sum(amount) <> 0;

-- [I2] 지갑 잔액 = 원장 지갑 라인 합계 — 0행이어야 정상
select 'I2_wallet_vs_ledger' as check_name, w.user_id, w.game_id, w.currency, w.balance, coalesce(sum(l.amount), 0) as ledger_sum
  from public.wallets w
  left join public.currency_ledger l
    on l.user_id = w.user_id and l.game_id = w.game_id and l.currency = w.currency and l.account = 'wallet'
 group by 1, 2, 3, 4, 5
having w.balance <> coalesce(sum(l.amount), 0);

-- [I3] 같은 멱등 키로 서로 다른 트랜잭션이 2건 이상(재지급 의심) — 0행이어야 정상
select 'I3_duplicate_idem_txns' as check_name, user_id, idempotency_key, count(distinct txn_id) as txns
  from public.currency_ledger
 where idempotency_key is not null
 group by user_id, idempotency_key having count(distinct txn_id) > 1;

-- [I4] 음수 잔고(제약 위반은 커밋 자체가 막지만 방어적 점검) — 0행이어야 정상
select 'I4_negative_wallet' as check_name, user_id, game_id, currency, balance
  from public.wallets where balance < 0;

-- [I5] balance_after 연속성: 지갑 라인의 balance_after = 해당 지갑 라인 누적 합 — 0행이어야 정상
select * from (
  select 'I5_balance_after_chain' as check_name, id, balance_after, running_sum
    from (select l.*, sum(l.amount) over (partition by l.user_id, l.game_id, l.currency order by l.id) as running_sum
            from public.currency_ledger l where l.account = 'wallet') x
   where balance_after <> running_sum
) bad;

-- [I6] 트랜잭션은 정확히 2줄(지갑 1 + 시스템 1) — 0행이어야 정상
select 'I6_txn_line_count' as check_name, txn_id, count(*) as lines
  from public.currency_ledger group by txn_id having count(*) <> 2;

-- [I7] 가챠 상호 연결: gacha_logs.cost_txn_id ↔ currency_ledger(ref_type='gacha_log', ref_id=log id) 1:1 — 0행이어야 정상
--      (초기 의사 SQL의 ref_id='pending' 잔재나 한쪽만 있는 경우를 잡는다)
select 'I7_gacha_link_missing' as check_name, g.id as gacha_log_id, g.user_id, g.cost_txn_id
  from public.gacha_logs g
 where g.cost_txn_id is null
    or not exists (
      select 1 from public.currency_ledger l
       where l.txn_id = g.cost_txn_id and l.ref_type = 'gacha_log' and l.ref_id = g.id::text
         and l.account = 'wallet' and l.reason_code = 'gacha_npb' and l.amount = -(case g.count when 1 then 60 else 540 end))
    or (select count(*) from public.currency_ledger l2 where l2.txn_id = g.cost_txn_id and l2.ref_type = 'gacha_log' and l2.ref_id = g.id::text) <> 2;

select 'I7b_ledger_pending_ref' as check_name, id, txn_id, ref_type, ref_id
  from public.currency_ledger where ref_type = 'gacha_log' and (ref_id = 'pending' or ref_id is null);

-- [I8] gacha_logs 의 txn 을 가리키는 원장이 2건보다 많은/중복 연결 — 0행이어야 정상
select 'I8_gacha_txn_shared' as check_name, cost_txn_id, count(*) as logs
  from public.gacha_logs group by cost_txn_id having count(*) > 1;

-- [I9] 가챠 결과는 144명 풀 안의 선수이고 count 와 길이가 같다 — 0행이어야 정상
select 'I9_gacha_results_invalid' as check_name, g.id, g.count, jsonb_array_length(g.results) as got_len
  from public.gacha_logs g
 where jsonb_array_length(g.results) <> g.count
    or exists (select 1 from jsonb_array_elements_text(g.results) r where not exists (select 1 from private.npb_players p where p.id = r));

-- [I10] 미수령 우편 claim_txn_id는 수령된 우편에만, 지급 txn 은 원장에 존재 — 0행이어야 정상
select 'I10_mail_claim_txn' as check_name, m.id, m.mail_key, m.claim_txn_id
  from public.mailboxes m
 where (m.claimed_at is null and m.claim_txn_id is not null)
    or (m.claimed_at is not null and m.claim_txn_id is not null
        and not exists (select 1 from public.currency_ledger l where l.txn_id = m.claim_txn_id and l.ref_type = 'mail' and l.ref_id = m.id::text));

-- [I11] 세이브 state 에 재화·우편·PvP 권위 필드가 섞여 있지 않다(서버 권위 분리 확인) — 0행이어야 정상
select 'I11_state_has_server_fields' as check_name, s.user_id, s.game_id
  from public.game_saves s
 where s.state ? any (array['coins','gems','pvp','mailbox']);

-- [I12] pvp_matches 한 사용자·모드당 오픈 티켓 최대 1개 — 0행이어야 정상
select 'I12_multiple_open_tickets' as check_name, attacker_id, mode, count(*)
  from public.pvp_matches where status = 'open' group by attacker_id, mode having count(*) > 1;

-- [I13] 정산된 경기 티켓은 result 와 settled_at 을 가진다 — 0행이어야 정상
select 'I13_settled_without_result' as check_name, id, status, result, settled_at
  from public.pvp_matches where status = 'settled' and (result is null or settled_at is null);

-- [I14] RLS: public 전 테이블 RLS ENABLE + 정책 0개 — 0행이어야 정상
select 'I14_rls_disabled' as check_name, c.relname as table_name
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

select 'I14b_rls_policies' as check_name, schemaname, tablename, policyname
  from pg_policies where schemaname = 'public';

-- [I15] anon/authenticated 가 public 테이블·private 스키마에 갖는 권한 0건 — 0행이어야 정상
select 'I15_client_privileges' as check_name, grantee, table_schema, table_name, privilege_type
  from information_schema.role_table_grants
 where grantee in ('anon','authenticated') and table_schema in ('public','private');

select 'I15b_client_schema_usage' as check_name, has_schema_privilege('anon','private','USAGE') as anon_private, has_schema_privilege('authenticated','private','USAGE') as auth_private
 where has_schema_privilege('anon','private','USAGE') or has_schema_privilege('authenticated','private','USAGE');

-- [I16] 클라 역할이 public.rpc_* 실행 권한을 갖지 않는다 — 0행이어야 정상
select 'I16_client_rpc_execute' as check_name, p.oid::regprocedure as fn, r.rolname
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 cross join (values ('anon'),('authenticated')) as r(rolname)
 where n.nspname = 'public' and has_function_privilege(r.rolname, p.oid, 'EXECUTE');

-- [I17] npb_players 시드 분포(SSR 10 · SR 50 · R 55 · N 29 = 144) — 0행이어야 정상
select 'I17_npb_players_count' as check_name, count(*) as total from private.npb_players having count(*) <> 144;
select 'I17b_npb_players_grade' as check_name, grade, count(*) from private.npb_players group by grade
having count(*) <> case grade when 'SSR' then 10 when 'SR' then 50 when 'R' then 55 when 'N' then 29 else -1 end;

-- [I18] 레거시 계정 90일 유예: 이관된 계정은 imported_at 과 expires_at 을 가진다 — 0행이어야 정상
select 'I18_legacy_import_meta' as check_name, username from private.npb_legacy_accounts
 where imported_user_id is not null and (imported_at is null or expires_at is null);

-- [I19] 감사 로그·원장 APPEND ONLY 트리거 존재 — 0행이어야 정상
select 'I19_immutable_triggers' as check_name, expected.tbl
  from (values ('currency_ledger'),('admin_audit_logs')) as expected(tbl)
 where not exists (select 1 from pg_trigger tg join pg_class c on c.oid = tg.tgrelid
                    where c.relname = expected.tbl and tg.tgname like 'trg_%immutable' and not tg.tgisinternal);
