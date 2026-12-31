-- ============================================================================
-- 0007_admob_ssv_automatch.merged.sql
-- 《스타디움 나이트 카드 베이스볼》 AdMob 보상형 광고 SSV 자동 매칭 패치 — 라이브 0006 병합본
--
-- 원본: memory/clones/1bac877a-ohtaeho8/pickle/2026-12-31-1503/received/0-0007_admob_ssv_automatch.sql
--       (sha256 cfec52d46c93c05cfc29ac5cf814f6d318edfe8f2da2d1bcc783d9346d59b6fb)
-- 병합 사유: 적용 전 라이브 public.rpc_ad_reward_claim_npb (0006) 본문 대조에서 아래 차이를 확인.
--   라이브 0006 (work/npb-v131/backup_pre0007_rpc.sql):
--     · 시그니처 (p_uid uuid, p_placement text, p_ssv_trans_id text, p_idem uuid, p_platform text DEFAULT NULL)
--       — p_ssv_trans_id / p_idem 에는 DEFAULT 없음 (Edge 가 항상 5인자 전달)
--     · 보상 지급: private.ledger_post(p_uid,'npb','gems',30,'system:issuance','ad_reward','ad_ssv',
--                                     p_ssv_trans_id, p_idem::text, 'user', p_platform => p_platform)
--       — 0006 의 통화 규약은 'gems' + p_platform 이며 ledger_post 가 양수 델타를 gems_free 버킷으로 보낸다.
--       — 원본 0007 은 'gems_free' 를 직접 넘기고 p_platform 을 빼서 원장 platform 이 'server' 로 찍히는 차이.
--     · 응답 wallets: private.npb_wallets(p_uid, p_platform) (raw 전달 — 내부 normalize)
--   위 2곳을 라이브 0006 규약으로 되돌리고, 원본 0007 의 자동 매칭·선점·TTL·차단 로직은 그대로 유지한다.
--   (gems_free 버킷 적립 · gems_paid_* 무변경 · npb_wallets(p_uid, p_platform) 그대로)
--   rpc_gacha_npb(v_pity_max = gacha_rates.pity 50) 등 다른 함수는 이 파일이 건드리지 않는다.
--
-- 이 파일이 바꾸는 것:
--   1. public.ad_ssv_events 에 claimed_at timestamptz, claimed_idem text 컬럼 추가
--   2. 자동 매칭 조회·선점용 부분 인덱스(verified = true AND claimed_at IS NULL)
--   3. public.rpc_ad_reward_claim_npb 교체
--        - p_ssv_trans_id 가 NULL/빈 문자열이면: 내 이벤트 중 verified·미사용·최근 15분 이내의
--          "가장 최근" 1건을 FOR UPDATE SKIP LOCKED 로 원자적 선점(claimed_at/claimed_idem) 후 보상 지급
--        - 쓸 수 있는 이벤트가 없으면 예외 'AD_SSV_PENDING' (Edge api v4 가 409 retryable 로 매핑)
--        - p_ssv_trans_id 명시 경로는 하위 호환 유지 + 타 유저·타 game/placement·미검증·만료·이미 소비 차단
--        - p_idem 멱등, rate_limit(10/60), kill_switches.ads, 일일 한도(placement 별 5회), 30 보석,
--          adDate/adCount, 응답 필드 모두 보존
--        - 보상 통화는 0006 규칙('gems' + p_platform → gems_free), wallets 응답은 private.npb_wallets(p_uid, p_platform)
--
-- 안전성: 단일 트랜잭션(BEGIN; ... COMMIT;) · 재실행 멱등(IF NOT EXISTS / CREATE OR REPLACE)
-- ============================================================================
BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. ad_ssv_events: 소비(선점) 기록 컬럼 — 없을 때만 추가
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.ad_ssv_events ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
ALTER TABLE public.ad_ssv_events ADD COLUMN IF NOT EXISTS claimed_idem text;

COMMENT ON COLUMN public.ad_ssv_events.claimed_at IS
  '보상 지급으로 소비(선점)된 시각. NULL = 미사용 SSV 이벤트 (0007 자동 매칭)';
COMMENT ON COLUMN public.ad_ssv_events.claimed_idem IS
  '이 이벤트를 소비한 청구의 X-Idempotency-Key(p_idem). 감사·추적용';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. 자동 매칭 조회·선점용 부분 인덱스 (verified = true AND claimed_at IS NULL)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS ad_ssv_events_unclaimed_idx
  ON public.ad_ssv_events (user_id, game_id, placement, created_at DESC)
  WHERE verified = true AND claimed_at IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. 구 4-인자 시그니처 정리 (라이브에는 5-인자만 존재 → no-op)
-- ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.rpc_ad_reward_claim_npb(uuid, text, text, uuid);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. rpc_ad_reward_claim_npb — 자동 매칭 + 명시 경로 하위 호환 (라이브 0006 시그니처 그대로)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.rpc_ad_reward_claim_npb(
  p_uid uuid,
  p_placement text,
  p_ssv_trans_id text,
  p_idem uuid,
  p_platform text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  -- 자동 매칭 TTL 윈도우: 최근 15분. AdMob SSV 콜백은 광고 시청 직후 수초 내 도착한다.
  c_ssv_ttl        CONSTANT interval := interval '15 minutes';
  -- 0004/0006 과 동일한 값: placement 별 일일 5회, 1회 30 보석.
  c_ad_daily_limit CONSTANT int      := 5;
  c_ad_reward      CONSTANT int      := 30;

  v_idem jsonb;
  v_switch jsonb;
  v_ev public.ad_ssv_events%rowtype;
  v_save public.game_saves%rowtype;
  v_today date := private.kst_today();
  v_count int;
  v_resp jsonb;
  v_state jsonb;
  v_wallets jsonb;
  v_has_0006 boolean;
  v_ccy text;
BEGIN
  -- ① 멱등 시작(0004/0006 동일 규약)
  --    같은 X-Idempotency-Key 재전송은 저장된 응답을 그대로 돌려준다(중복 선점·중복 지급 0).
  --    같은 키 + 다른 인자(placement/ssv_trans_id) = IDEMPOTENCY_CONFLICT.
  --    AD_SSV_PENDING 예외가 나면 트랜잭션 전체가 롤백되므로 idem 'in_progress' 행도 함께
  --    사라진다 → 클라이언트는 같은 키로 안전하게 재시도할 수 있다(IN_PROGRESS 없음).
  v_idem := private.idem_begin(p_uid, 'ad_reward_claim_npb', p_idem,
                               md5(coalesce(p_placement, '') || ':' || coalesce(p_ssv_trans_id, '')));
  IF v_idem ? 'cached' THEN RETURN v_idem -> 'cached'; END IF;
  perform private.rate_limit('ad:claim:' || p_uid::text, 10, 60);

  -- ② 킬 스위치(0004/0006 동일): kill_switches.ads = false → AD_NOT_READY
  SELECT value INTO v_switch FROM public.notices_remote_config
   WHERE game_id = 'npb' AND key = 'kill_switches' AND is_active;
  IF v_switch IS NULL OR NOT coalesce(private.try_bool(v_switch -> 'ads', false), false) THEN
    RAISE EXCEPTION 'AD_NOT_READY';
  END IF;

  -- ③ SSV 이벤트 원자적 선점
  IF p_ssv_trans_id IS NULL OR btrim(p_ssv_trans_id) = '' THEN
    -- [자동 매칭 경로] 클라이언트가 AdMob transaction_id 를 모르는 v1.3.4+ 청구.
    --  내 이벤트 중 verified = true · 아직 미사용 · 최근 15분 이내의 "가장 최근" 1건을
    --  잠그고 소비한다. FOR UPDATE SKIP LOCKED 라서 다른 동시 청구가 이미 잠근 행은
    --  기다리지 않고 건너뛴다 → 한 이벤트는 정확히 한 번만 소비된다.
    SELECT * INTO v_ev
      FROM public.ad_ssv_events
     WHERE user_id    = p_uid
       AND game_id    = 'npb'
       AND placement  = p_placement
       AND verified   = true
       AND claimed_at IS NULL
       AND created_at >= now() - c_ssv_ttl
     ORDER BY created_at DESC, trans_id DESC
     LIMIT 1
     FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN
      -- 아직 SSV 콜백이 도착하지 않았거나, 이미 소비했거나, TTL 이 지났거나, 내 이벤트가 없다.
      -- Edge api v4 가 409 AD_SSV_PENDING(retryable) 로 매핑한다.
      RAISE EXCEPTION 'AD_SSV_PENDING';
    END IF;
  ELSE
    -- [명시 경로 — 하위 호환] transaction_id 를 아는 클라이언트/운영 도구용.
    --  타 유저·타 게임·타 placement·verified = false 이벤트는 RECEIPT_INVALID:ssv 로 차단.
    SELECT * INTO v_ev
      FROM public.ad_ssv_events
     WHERE trans_id  = p_ssv_trans_id
       AND user_id   = p_uid
       AND game_id   = 'npb'
       AND placement = p_placement
       AND verified  = true
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RECEIPT_INVALID:ssv';
    END IF;
    IF v_ev.claimed_at IS NOT NULL THEN
      RAISE EXCEPTION 'RECEIPT_INVALID:already_claimed';
    END IF;
    IF v_ev.created_at < now() - c_ssv_ttl THEN
      RAISE EXCEPTION 'RECEIPT_INVALID:ssv_expired';
    END IF;
  END IF;

  -- ④ 세이브 잠금 (0004/0006 동일)
  SELECT * INTO v_save FROM public.game_saves
   WHERE user_id = p_uid AND game_id = 'npb' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NO_SAVE'; END IF;

  -- ⑤ 일일 광고 한도 (0004/0006 동일: user · game · KST day · placement 5회)
  INSERT INTO public.ad_reward_claims (user_id, game_id, day_key, placement, claimed_count)
  VALUES (p_uid, 'npb', v_today, p_placement, 0)
  ON CONFLICT (user_id, game_id, day_key, placement) DO NOTHING;
  SELECT claimed_count INTO v_count
    FROM public.ad_reward_claims
   WHERE user_id = p_uid AND game_id = 'npb' AND day_key = v_today AND placement = p_placement
   FOR UPDATE;
  IF v_count >= c_ad_daily_limit THEN RAISE EXCEPTION 'LIMIT_REACHED:ad_daily'; END IF;
  UPDATE public.ad_reward_claims SET claimed_count = claimed_count + 1
   WHERE user_id = p_uid AND game_id = 'npb' AND day_key = v_today AND placement = p_placement;

  -- ⑥ SSV 이벤트 소비 확정 (행 잠금은 ③ 에서 이미 잡았다. 여기서 예외가 나면 함께 롤백)
  UPDATE public.ad_ssv_events
     SET claimed_at = now(), claimed_idem = p_idem::text
   WHERE trans_id = v_ev.trans_id;

  -- ⑦ 보상 지급 — 라이브 0006 규약 유지:
  --    p_currency = 'gems' (양수 델타 → ledger_post 가 gems_free 버킷으로 적립, gems_paid_* 무변경)
  --    + p_platform => p_platform (원장 platform 기록: android/ios/web/server)
  v_has_0006 := to_regprocedure('private.npb_wallets(uuid,text)') IS NOT NULL;
  IF v_has_0006 THEN
    perform private.ledger_post(p_uid, 'npb', 'gems', c_ad_reward, 'system:issuance',
                                'ad_reward', 'ad_ssv', v_ev.trans_id, p_idem::text, 'user',
                                p_platform => p_platform);
    v_ccy := 'gems_free';
    v_wallets := private.npb_wallets(p_uid, p_platform);
  ELSE
    perform private.ledger_post(p_uid, 'npb', 'gems', c_ad_reward, 'system:issuance',
                                'ad_reward', 'ad_ssv', v_ev.trans_id, p_idem::text, 'user');
    v_ccy := 'gems';
    v_wallets := private.npb_wallets(p_uid);
  END IF;

  -- ⑧ 세이브 상태 갱신 (adDate / adCount — 0004/0006 동일)
  v_state := jsonb_set(v_save.state, '{adDate}', to_jsonb(v_today::text), true);
  v_state := jsonb_set(v_state, '{adCount}', to_jsonb(v_count + 1), true);
  UPDATE public.game_saves SET state = v_state, rev = rev + 1, updated_at = now()
   WHERE user_id = p_uid AND game_id = 'npb';

  -- ⑨ 응답 — 0004/0006 필드(ad_count·wallets·state·rev) 유지 + 추적용 필드 추가
  v_resp := jsonb_build_object(
    'ad_count', v_count + 1,
    'wallets', v_wallets,
    'state', v_state, 'rev', v_save.rev + 1,
    'ssv_trans_id', v_ev.trans_id, 'credit_currency', v_ccy, 'reward_gems', c_ad_reward);
  RETURN private.idem_commit(p_uid, 'ad_reward_claim_npb', p_idem, v_resp);
END $fn$;

COMMENT ON FUNCTION public.rpc_ad_reward_claim_npb(uuid, text, text, uuid, text) IS
  '광고 보상 청구(0007 병합): p_ssv_trans_id NULL/빈문자열 = SSV 자동 매칭(FOR UPDATE SKIP LOCKED, 최근 15분, 미사용 1건). 미도착 시 AD_SSV_PENDING. 명시 경로 하위 호환. 0006 규약 ledger_post(gems, p_platform→gems_free) 30.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. 권한 — 0004/0006 컨벤션과 동일(service_role 전용)
-- ─────────────────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.rpc_ad_reward_claim_npb(uuid, text, text, uuid, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_ad_reward_claim_npb(uuid, text, text, uuid, text) TO service_role;

COMMIT;
