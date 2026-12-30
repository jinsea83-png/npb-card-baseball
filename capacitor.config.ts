import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'com.jinguni.stadiumnight', // v1.3.1: 앱 고유 ID 통일 (iOS bundleId 도 com.jinguni.stadiumnight 기준으로 설정)
  appName: '스타디움 나이트 카드 베이스볼',
  webDir: 'www'
  // 가로 고정: Android는 android/app/src/main/AndroidManifest.xml의 MainActivity에
  //   android:screenOrientation="sensorLandscape"
  // 를 지정하고, iOS는 UISupportedInterfaceOrientations에서 LandscapeLeft/Right만 허용한다.
  // 웹 폴백으로 fitStage()가 세로 화면에서 90° 회전(contain) 처리한다.
  // v1.3.1: 언어(ko·en·ja·zh-TW) 전환은 public/i18n.js(setLang) — localStorage 'lang' 저장
  // v1.3.0: API 는 HTTPS Edge Function(`api`) 또는 로컬 Mock(origin+/v1). window.__NPB_API_BASE 로 주입한다.
  //   예: https://<project-ref>.supabase.co/functions/v1/api/v1
  server: { androidScheme: 'https', cleartext: false },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
};
export default config;
