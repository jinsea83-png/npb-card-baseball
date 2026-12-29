# NPB 카드 베이스볼
일본 프로야구 12구단 선수 카드 뽑기 + 덱 짜기 + 시뮬레이션 경기 게임. 실사진 없이 이름·팀·포지션·능력치 카드.

## 실행
- 로컬 서버: `node server.js` → http://localhost:8080 (계정/서버 저장 포함)
- 단일 파일: `야구카드-실행파일.html` 바로 열기 (로컬 모드, 기기 저장)
- 빌드: `node build-www.js` (www/ + 단일 파일 재생성)

## 구조
- `public/index.html` + `public/app.js` — 게임 클라이언트 (Capacitor www로 복사됨)
- `server.js` — 의존성 없는 Node 서버. 계정 가입/로그인(scrypt 해시+세션 토큰),
  플레이어별 카드·덱·재화·시즌 서버 저장, 뽑기 확률/재화 서버 권위, 상점/광고 테스트 지급 API
- `render.yaml` — Render 무료 배포 설정 (주의: 무료 파일시스템은 재배포 시 초기화될 수 있어
  운영 시 영속 디스크/외부 DB 필요)
- `capacitor.config.ts` + `.github/workflows/build-apk.yml` — GitHub Actions에서 디버그 APK 빌드

## 과금/광고 (현재 단계)
- 앱 내 과금: 상품 구조 + 테스트 결제 지급까지 구현. 실제 Google Play Billing 연동 전.
- 광고: 테스트 광고(5초) + 보상 지급까지 구현. 실제 AdMob 등 SDK 연동 전.

## GitHub/Render 배포 순서
1. GitHub에 새 저장소 생성 후 이 폴더 푸시
2. Render에서 New Web Service → 저장소 연결 (render.yaml 자동 인식)
3. APK: GitHub Actions 탭에서 Build Android APK 실행 → 아티팩트에서 APK 다운로드
