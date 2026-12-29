import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'com.jinsea.npbcardbaseball', // 기존 패키지 ID 유지 (내부 식별자, 화면에 노출되지 않음)
  appName: '스타디움 나이트 카드 베이스볼',
  webDir: 'www'
  // 가로 고정: Android는 android/app/src/main/AndroidManifest.xml의 MainActivity에
  //   android:screenOrientation="sensorLandscape"
  // 를 지정하고, iOS는 UISupportedInterfaceOrientations에서 LandscapeLeft/Right만 허용한다.
  // 웹 폴백으로 fitStage()가 세로 화면에서 90° 회전(contain) 처리한다.
  // 서버 연동 시: server: { url: 'https://<render-앱>.onrender.com', cleartext: false }
};
export default config;
