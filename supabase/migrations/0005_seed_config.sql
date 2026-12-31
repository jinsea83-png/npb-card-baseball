-- ============================================================================
-- 0005 야구 v1.3.0 리모트 컨피그 · 상품표 시드
--   * gacha_rates  : 가챠 확률표 단일 소스 (SSR 3 · SR 12 · R 35 · N 50 · 50천장 · 10연차 SR+ 보장) — 2026-12-31 수익형 조정 확정
--   * kill_switches: npb_iap/npb_shop/ads = false (v1.3.0 "상점·광고 준비 중" — 지급 경로 없음)
--   * legacy_grace : 레거시 서버 계정 90일 유예 (부록 A #6 확정: 기본 90일)
--   * iap_products : 서버 상품표(지급량 단일 소스 · M3 결제 오픈 시 사용)
-- ============================================================================

insert into public.notices_remote_config (game_id, key, value, is_active, version) values
  ('npb', 'gacha_rates',
   '{"SSR":3,"SR":12,"R":35,"N":50,"pity":50,"ten_pull_guarantee":"SR","pool":144}'::jsonb, true, 2),
  ('npb', 'kill_switches',
   '{"npb_gacha":true,"npb_pvp":true,"npb_iap":false,"npb_shop":false,"ads":false}'::jsonb, true, 1),
  ('npb', 'feature_flags',
   '{"server_authority":true,"legacy_import":true,"account_link_email":true,"account_link_google":true}'::jsonb, true, 1),
  ('npb', 'maintenance',
   '{"enabled":false,"message":"","ends_at":null}'::jsonb, true, 1),
  ('npb', 'min_supported_version',
   '{"version":"1.3.0","store_url":"https://play.google.com/store/apps/details?id=com.jinguni.stadiumnight"}'::jsonb, true, 1),
  ('npb', 'legacy_grace',
   '{"days":90,"import_enabled":true,"opened_at":"2026-12-30T00:00:00Z","closes_at":"2027-03-30T00:00:00Z"}'::jsonb, true, 1)
on conflict (game_id, key) do update
  set value = excluded.value, is_active = true, version = excluded.version, updated_at = now();

insert into private.iap_products (game_id, product_id, currency, amount, bonus, once_per_account, is_active) values
  ('npb', 'gems_60',  'gems', 60,  '{}'::jsonb, false, true),
  ('npb', 'gems_330', 'gems', 330, '{}'::jsonb, false, true),
  ('npb', 'gems_760', 'gems', 760, '{}'::jsonb, false, true),
  ('npb', 'starter',  'gems', 600, '{"coins":10000}'::jsonb, true, true)
on conflict (game_id, product_id) do update
  set currency = excluded.currency, amount = excluded.amount, bonus = excluded.bonus,
      once_per_account = excluded.once_per_account, is_active = excluded.is_active;
