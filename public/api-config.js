/* v1.3.1-online: 실서버 API 베이스 — Supabase Edge Function `api` (jinguni-games, 공개 엔드포인트 · 비밀 아님)
   · 네이티브 앱(Capacitor Android WebView origin: https://localhost, 포트 없음)은 이 실서버 주소로 연결한다.
   · 브라우저 로컬 Mock(http://localhost:<port>)과 오프라인 실행파일(file://)은 기존 동작(origin+"/v1" 또는 오프라인)을 유지한다.
   · window.__NPB_API_BASE 를 먼저 지정하면 그 값을 우선한다. */
(function () {
  var PROD_API_BASE = "https://inushkensrckkxowubqw.supabase.co/functions/v1/api/v1";
  var isNativeApp = (location.protocol === "https:" && location.hostname === "localhost" && !location.port) ||
    !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
  if (!window.__NPB_API_BASE && isNativeApp) window.__NPB_API_BASE = PROD_API_BASE;
})();
