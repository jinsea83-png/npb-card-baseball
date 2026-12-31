# -*- coding: utf-8 -*-
"""Builds public/i18n.js from tools/i18n_tokens.json + tools/tr_part*.json + term tables."""
import json, re, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOK = json.load(open(os.path.join(ROOT, 'tools/i18n_tokens.json'), encoding='utf-8'))
SRC = {t['id']: t['src'] for t in TOK}
SRC['k391'] = SRC['k391'].replace('v1.3.0', 'v1.3.2')
SRC['k056'] = SRC['k056'].replace('<b>{1}</b>을(를) 이용할 수 없어요.', '<b>{1}</b> 이용할 수 없어요.')
SRC['k082'] = SRC['k082'].replace('{2} · {3}', '{2}{3}')

TR = {}
for i in range(1, 5):
    part = json.load(open(os.path.join(ROOT, 'tools/tr_part%d.json' % i), encoding='utf-8'))
    for k, v in part.items():
        if re.fullmatch(r'k\d{3}', k):
            TR[k] = v

for _l in ('en', 'ja', 'zh'):
    TR['k082'][_l] = TR['k082'][_l].replace('{2} · {3}', '{2}{3}')
TR['k265']['en'] = TR['k265']['en'].replace('Out of position', 'Wrong POS')
for _l in ('en', 'ja', 'zh'):
    TR['k268'][_l] = TR['k268'][_l].replace('<span class="bench-name" title="{5} · {6}">{7}</span>', '<span class="bench-name" title="{5} · {6}" style="{17}">{7}</span>')
SRC['k268'] = SRC['k268'].replace('<span class="bench-name" title="{5} · {6}">{7}</span>', '<span class="bench-name" title="{5} · {6}" style="{17}">{7}</span>')


errs_pre = []
# ---- v1.3.1 Big4 P1: launch-ready wording (no "준비 중/출시" dev copy, honest store/ad unavailable notices) ----
W131 = [
 # (token, lang, old, new); lang 'ko' edits SRC
 ('k030', 'ko', '상점은 정식 출시와 함께 열려요', '지금은 상점을 이용할 수 없어요'),
 ('k030', 'en', 'The shop opens at official launch', 'The shop is currently unavailable'),
 ('k030', 'ja', 'ショップは正式リリース時にオープンします', '現在ショップはご利用いただけません'),
 ('k030', 'zh', '商店將於正式上市時開放', '目前無法使用商店'),
 ('k031', 'ko', '광고 보상은 아직 준비 중이에요', '지금은 광고 보상을 이용할 수 없어요'),
 ('k031', 'en', 'Ad rewards are not ready yet', 'Ad rewards are currently unavailable'),
 ('k031', 'ja', '広告報酬はまだ準備中です', '現在広告報酬はご利用いただけません'),
 ('k031', 'zh', '廣告獎勵尚未準備好', '目前無法使用廣告獎勵'),
 ('k371', 'ko', '>준비 중</button>', '>안내 보기</button>'),
 ('k371', 'en', '>Coming Soon</button>', '>Details</button>'),
 ('k371', 'ja', '>準備中</button>', '>案内を見る</button>'),
 ('k371', 'zh', '>準備中</button>', '>查看說明</button>'),
 # hub shop/ad panels
 ('k375', 'ko', '상점 <span class="soon-chip">출시 준비 중</span>', '상점 <span class="soon-chip">이용 불가</span>'),
 ('k375', 'en', 'Shop <span class="soon-chip">Coming at Launch</span>', 'Shop <span class="soon-chip">Unavailable</span>'),
 ('k375', 'ja', 'ショップ <span class="soon-chip">リリース準備中</span>', 'ショップ <span class="soon-chip">利用不可</span>'),
 ('k375', 'zh', '商店 <span class="soon-chip">上市準備中</span>', '商店 <span class="soon-chip">無法使用</span>'),
 ('k375', 'ko', '※ 정식 출시와 함께 열려요 · Google Play 인앱 결제 연동 준비 중<br>지금은 결제와 재화 지급이 진행되지 않습니다.', '※ 이 버전에서는 상점을 이용할 수 없습니다.<br>결제와 재화 지급은 진행되지 않습니다.'),
 ('k375', 'en', '※ Opens at official launch · Google Play in-app billing integration in progress<br>No payments or currency grants are processed right now.', '※ The shop is not available in this version.<br>No payments or currency grants are processed.'),
 ('k375', 'ja', '※ 正式リリース時にオープンします · Google Play アプリ内課金の連携準備中<br>現在は決済と通貨付与は行われません。', '※ このバージョンではショップはご利用いただけません。<br>決済と通貨の付与は行われません。'),
 ('k375', 'zh', '※ 將於正式上市時開放 · Google Play 應用程式內購整合準備中<br>目前不會進行付款或發放貨幣。', '※ 此版本無法使用商店。<br>不會進行付款或發放貨幣。'),
 ('k375', 'ko', '광고 보상 <span class="soon-chip">출시 준비 중</span>', '광고 보상 <span class="soon-chip">이용 불가</span>'),
 ('k375', 'en', 'Ad Rewards <span class="soon-chip">Coming at Launch</span>', 'Ad Rewards <span class="soon-chip">Unavailable</span>'),
 ('k375', 'ja', '広告報酬 <span class="soon-chip">リリース準備中</span>', '広告報酬 <span class="soon-chip">利用不可</span>'),
 ('k375', 'zh', '廣告獎勵 <span class="soon-chip">上市準備中</span>', '廣告獎勵 <span class="soon-chip">無法使用</span>'),
 ('k375', 'ko', '광고 보고 보석 30개 받기', '광고 1회 · 보석 30개'),
 ('k375', 'en', 'Watch an ad for 30 Gems', '1 ad · 30 Gems'),
 ('k375', 'ja', '広告を見てジェム30個もらう', '広告1回 · ジェム30個'),
 ('k375', 'zh', '看廣告領 30 顆寶石', '廣告 1 次 · 30 顆寶石'),
 ('k375', 'ko', '정식 출시 후 광고를 끝까지 보면 지급', '광고 보상은 현재 이용할 수 없어요'),
 ('k375', 'en', 'Granted after watching a full ad post-launch', 'Ad rewards are currently unavailable'),
 ('k375', 'ja', '正式リリース後、広告を最後まで見ると付与', '広告報酬は現在ご利用いただけません'),
 ('k375', 'zh', '正式上市後看完廣告即發放', '目前無法使用廣告獎勵'),
 ('k375', 'ko', '하루 최대 <b>{10}회</b> · 오픈 예정', '하루 최대 <b>{10}회</b>'),
 ('k375', 'en', 'Up to <b>{10} times</b> a day · Opening soon', 'Up to <b>{10} times</b> a day'),
 ('k375', 'ja', '1日最大 <b>{10}回</b> · オープン予定', '1日最大 <b>{10}回</b>'),
 ('k375', 'zh', '每日最多 <b>{10} 次</b> · 即將開放', '每日最多 <b>{10} 次</b>'),
 ('k375', 'ko', '>오픈 준비 중</button>', '>안내 보기</button>'),
 ('k375', 'en', '>Opening Soon</button>', '>Details</button>'),
 ('k375', 'ja', '>オープン準備中</button>', '>案内を見る</button>'),
 ('k375', 'zh', '>開放準備中</button>', '>查看說明</button>'),
 ('k375', 'ko', '광고 SDK 연동 후 정식 오픈됩니다', '광고 재생과 보상 지급은 지원되지 않아요'),
 ('k375', 'en', 'Opens officially after the ad SDK is integrated', 'Ad playback and reward grants are not supported'),
 ('k375', 'ja', '広告SDK連携後に正式オープンします', '広告の再生と報酬付与には対応していません'),
 ('k375', 'zh', '整合廣告 SDK 後正式開放', '不支援廣告播放與獎勵發放'),
 ('k375', 'ko', '※ 광고 미연동 · 지금은 광고 재생과 보상 지급이 없어요', '※ 보석은 출석 · 미션 · 우편함 · PvP 티어 보상으로 모을 수 있어요'),
 ('k375', 'en', '※ No ad SDK yet · No ad playback or rewards right now', '※ You can collect Gems from attendance, missions, mail, and PvP tier rewards'),
 ('k375', 'ja', '※ 広告未連携 · 現在は広告再生と報酬付与がありません', '※ ジェムはログイン · ミッション · メール · PvPティア報酬で集められます'),
 ('k375', 'zh', '※ 尚未整合廣告 · 目前沒有廣告播放與獎勵發放', '※ 可透過簽到 · 任務 · 信箱 · PvP 段位獎勵收集寶石'),
 # shop notice modal
 ('k381', 'ko', '상점 오픈 준비 중', '상점 이용 안내'),
 ('k381', 'en', 'Shop Opening Soon', 'Shop Information'),
 ('k381', 'ja', 'ショップはオープン準備中', 'ショップのご案内'),
 ('k381', 'zh', '商店開放準備中', '商店使用說明'),
 ('k381', 'ko', '상점은 정식 출시와 함께 열려요.<br>Google Play 인앱 결제(Billing) 연동 준비 중이라<br><b>지금은 결제와 재화 지급이 진행되지 않습니다.</b>', '현재 버전에서는 상점의 유료 상품을 구매할 수 없습니다.<br>결제와 재화 지급은 지원되지 않습니다.<br><b>보석은 출석 · 미션 · 우편함 · PvP 티어 보상으로 모아 주세요.</b>'),
 ('k381', 'en', 'The shop opens at official launch.<br>Google Play in-app billing (Billing) integration is in progress,<br><b>so no payments or currency grants are processed right now.</b>', 'Paid items are not available for purchase in this version.<br>Payments and item grants are not supported.<br><b>Collect Gems from attendance, missions, mail, and PvP tier rewards.</b>'),
 ('k381', 'ja', 'ショップは正式リリース時にオープンします。<br>Google Play アプリ内課金(Billing)の連携準備中のため、<br><b>現在は決済と通貨付与は行われません。</b>', '現在のバージョンではショップの有料アイテムはご購入いただけません。<br>決済および通貨の付与には対応していません。<br><b>ジェムはログイン・ミッション・メール・PvPティア報酬で集めてください。</b>'),
 ('k381', 'zh', '商店將於正式上市時開放。<br>Google Play 應用程式內購 (Billing) 整合準備中，<br><b>目前不會進行付款或發放貨幣。</b>', '目前版本無法購買商店的付費商品。<br>不支援付款與發放貨幣。<br><b>請透過簽到、任務、信箱與 PvP 段位獎勵收集寶石。</b>'),
 # ad notice modal
 ('k383', 'ko', '광고 보상 오픈 준비 중', '광고 보상 이용 안내'),
 ('k383', 'en', 'Ad Rewards Opening Soon', 'Ad Rewards Information'),
 ('k383', 'ja', '広告報酬はオープン準備中', '広告報酬のご案内'),
 ('k383', 'zh', '廣告獎勵開放準備中', '廣告獎勵使用說明'),
 ('k383', 'ko', '광고 보상은 광고 SDK 연동 후 정식 출시와 함께 열려요.<br><b>지금은 광고 재생과 보상 지급이 없습니다.</b>', '현재 버전에서는 광고 보상을 이용할 수 없습니다.<br><b>광고 재생과 보상 지급은 지원되지 않습니다.</b>'),
 ('k383', 'en', 'Ad rewards open at official launch after the ad SDK is integrated.<br><b>No ad playback or rewards are available right now.</b>', 'Ad rewards are not available in this version.<br><b>Ad playback and reward grants are not supported.</b>'),
 ('k383', 'ja', '広告報酬は広告SDK連携後、正式リリースとともにオープンします。<br><b>現在は広告再生と報酬付与がありません。</b>', '現在のバージョンでは広告報酬はご利用いただけません。<br><b>広告の再生と報酬付与には対応していません。</b>'),
 ('k383', 'zh', '廣告獎勵將於整合廣告 SDK 後，隨正式上市一併開放。<br><b>目前沒有廣告播放與獎勵發放。</b>', '目前版本無法使用廣告獎勵。<br><b>不支援廣告播放與獎勵發放。</b>'),
 ('k383', 'ko', '<span>오픈 예정 보상</span>', '<span>광고 보상 기준</span>'),
 ('k383', 'en', '<span>Planned Reward</span>', '<span>Ad Reward Details</span>'),
 ('k383', 'ja', '<span>オープン予定報酬</span>', '<span>広告報酬の内容</span>'),
 ('k383', 'zh', '<span>預計獎勵</span>', '<span>廣告獎勵內容</span>'),
 # support / terms copy
 ('k416', 'ko', '<b>상점·광고 보상</b>은 정식 출시와 함께 열립니다. 이 버전에서는 결제와 광고가 진행되지 않으며, 어떤 요금도 청구되지 않습니다.', '<b>상점·광고 보상</b>은 현재 버전에서 이용할 수 없습니다. 결제와 광고가 진행되지 않으며, 어떤 요금도 청구되지 않습니다.'),
 ('k416', 'en', '<b>Shop · Ad Rewards</b> open at official launch. This version processes no payments or ads, and no charges are made.', '<b>Shop · Ad Rewards</b> are not available in this version. No payments or ads are processed, and no charges are made.'),
 ('k416', 'ja', '<b>ショップ・広告報酬</b>は正式リリースとともにオープンします。このバージョンでは決済と広告は行われず、いかなる料金も請求されません。', '<b>ショップ・広告報酬</b>はこのバージョンではご利用いただけません。決済と広告は行われず、いかなる料金も請求されません。'),
 ('k416', 'zh', '<b>商店與廣告獎勵</b>將於正式上市時開放。此版本不會進行付款與廣告，也不會收取任何費用。', '<b>商店與廣告獎勵</b>目前版本無法使用。此版本不會進行付款與廣告，也不會收取任何費用。'),
 ('k417', 'ko', '현재 버전에는 인앱 결제와 광고가 연동되어 있지 않아 결제 정보나 광고 식별자를 수집하지 않습니다.', '이 버전은 인앱 결제와 광고를 제공하지 않으며, 결제 정보나 광고 식별자를 수집하지 않습니다.'),
 ('k417', 'en', 'This version has no in-app purchases or ads integrated, so no payment information or advertising identifiers are collected.', 'This version does not offer in-app purchases or ads, and does not collect payment information or advertising identifiers.'),
 ('k417', 'ja', '現在のバージョンにはアプリ内課金と広告が連携されていないため、決済情報や広告識別子は取得しません。', 'このバージョンはアプリ内課金と広告を提供しておらず、決済情報や広告識別子を取得しません。'),
 ('k417', 'zh', '目前版本未整合應用程式內購與廣告，不會蒐集付款資訊或廣告識別碼。', '此版本不提供應用程式內購與廣告，也不會蒐集付款資訊或廣告識別碼。'),
 ('k417', 'ko', '정식 출시 전 최종 이용약관과 개인정보 처리방침 링크가 연결됩니다.', '최종 이용약관과 개인정보 처리방침은 앱 스토어 등록 정보에서 확인할 수 있습니다.'),
 ('k417', 'en', 'The final Terms of Service and Privacy Policy links will be connected before official launch.', 'The final Terms of Service and Privacy Policy are available in the app store listing.'),
 ('k417', 'ja', '正式リリース前に最終的な利用規約とプライバシーポリシーのリンクが接続されます。', '最終的な利用規約とプライバシーポリシーはアプリストアの登録情報で確認できます。'),
 ('k417', 'zh', '正式上市前將連結最終服務條款與隱私權政策。', '最終服務條款與隱私權政策可於應用商店登錄資訊中查看。'),
 # practice badge (ranking header)
 ('k204', 'ko', '연습 · 가상 유저 데이터 (서버 연동 준비됨)', '연습 · 가상 유저 데이터'),
 ('k204', 'en', 'Practice · Fictional user data (server-ready)', 'Practice · Fictional user data'),
 ('k204', 'ja', '練習 · 仮想ユーザーデータ（サーバー連携準備済み）', '練習 · 仮想ユーザーデータ'),
 ('k204', 'zh', '練習 · 虛擬玩家資料（已配合伺服器）', '練習 · 虛擬玩家資料'),
]
for tok, lang, old, new in W131:
    container = SRC if lang == 'ko' else TR[tok]
    key = tok if lang == 'ko' else lang
    cur = container[key]
    if old not in cur:
        errs_pre.append('%s %s: old not found: %r' % (tok, lang, old[:50]))
        continue
    container[key] = cur.replace(old, new)

# ---- v1.3.2: 테스트/목업 연동 UI·문구 전면 제거 (ko·en·ja·zh-TW) ----
# 1) 이메일 OTP '테스트용 코드' 토큰(k422)은 생성물에서 완전히 삭제한다.
SRC.pop('k422', None)
TR.pop('k422', None)

# 2) 계정 연동 화면(k414)의 Google 안내 문장 교체 — Mock/테스트 토큰 문구 제거
W132 = [
 ('k414', 'ko', 'Google 로그인은 앱의 Google 로그인 SDK(네이티브 브리지)가 연결되면 정식으로 열려요. 지금은 Mock 테스트 토큰으로 연동 흐름을 확인할 수 있어요.',
                 'Google 로그인은 지금은 이용할 수 없어요. 이메일 인증번호로 계정을 연동할 수 있어요.'),
 ('k414', 'en', "Google sign-in opens officially once the app's Google Sign-In SDK (native bridge) is connected. For now you can test the linking flow with a Mock test token.",
                 'Google Sign-In is currently unavailable. You can link your account with an email verification code.'),
 ('k414', 'ja', 'Googleログインは、アプリのGoogleログインSDK（ネイティブブリッジ）が接続されると正式に開きます。現在はMockテストトークンで連携フローを確認できます。',
                 'Googleログインは現在ご利用いただけません。メール認証コードでアカウントを連携できます。'),
 ('k414', 'zh', 'Google 登入將在應用程式的 Google 登入 SDK（原生橋接）接妥後正式開放。目前可使用 Mock 測試權杖確認連結流程。',
                 'Google 登入目前無法使用。可使用電子郵件驗證碼連結帳號。'),
]
for tok, lang, old, new in W132:
    container = SRC if lang == 'ko' else TR[tok]
    key = tok if lang == 'ko' else lang
    cur = container[key]
    if old not in cur:
        errs_pre.append('%s %s: old not found: %r' % (tok, lang, old[:50]))
        continue
    container[key] = cur.replace(old, new)

# 3) Google 로그인 안내 모달(k426) — 테스트 토큰 연동 버튼/문구 제거, 닫기 버튼만 있는 안내로 교체
K426 = {
 'ko': '<button class="modal-close" onclick="closeModal()" aria-label="닫기">{0}</button>\n    <div class="modal-title center">Google 로그인</div>\n    <div class="info-text" style="text-align:center">Google 로그인은 지금은 이용할 수 없어요.<br>이메일 인증번호로 계정을 연동할 수 있어요.</div>\n    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal()">확인</button></div>',
 'en': '<button class="modal-close" onclick="closeModal()" aria-label="Close">{0}</button>\n    <div class="modal-title center">Google Sign-In</div>\n    <div class="info-text" style="text-align:center">Google Sign-In is currently unavailable.<br>You can link your account with an email verification code.</div>\n    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal()">OK</button></div>',
 'ja': '<button class="modal-close" onclick="closeModal()" aria-label="閉じる">{0}</button>\n    <div class="modal-title center">Google ログイン</div>\n    <div class="info-text" style="text-align:center">Googleログインは現在ご利用いただけません。<br>メール認証コードでアカウントを連携できます。</div>\n    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal()">確認</button></div>',
 'zh': '<button class="modal-close" onclick="closeModal()" aria-label="關閉">{0}</button>\n    <div class="modal-title center">Google 登入</div>\n    <div class="info-text" style="text-align:center">Google 登入目前無法使用。<br>可使用電子郵件驗證碼連結帳號。</div>\n    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal()">確定</button></div>',
}
SRC['k426'] = K426['ko']
for _l in ('en', 'ja', 'zh'):
    TR['k426'][_l] = K426[_l]

# 4) 'demo'가 들어간 CSS 클래스명을 중립 이름으로 (index.html 스타일시트와 동일)
for _k in list(SRC.keys()):
    SRC[_k] = SRC[_k].replace('pv-demo-badge', 'pv-practice-badge')
for _k, _tr in TR.items():
    for _l in ('en', 'ja', 'zh'):
        _tr[_l] = _tr[_l].replace('pv-demo-badge', 'pv-practice-badge')

# 5) 설정 화면 버전 표기 v1.3.1 -> v1.3.2 (en/ja/zh)
for _l in ('en', 'ja', 'zh'):
    TR['k391'][_l] = TR['k391'][_l].replace('v1.3.1', 'v1.3.2')

# ---- v1.3.3: 정식 Google 로그인 · AdMob 보상형 · 가챠 확률표 공개 링크 (ko·en·ja·zh-TW) ----
# 1) 설정 화면 버전 표기 v1.3.2 -> v1.3.3
SRC['k391'] = SRC['k391'].replace('v1.3.2', 'v1.3.3')
for _l in ('en', 'ja', 'zh'):
    TR['k391'][_l] = TR['k391'][_l].replace('v1.3.2', 'v1.3.3')

# 2) v1.3.3 신규 토큰 — 확률표 공개 링크 · Google 로그인 안내 토스트 · 광고 보상 안내
V133_NEW = {
 'k431': {'ko': '확률표 보기', 'en': 'Drop Rates', 'ja': '提供割合', 'zh': '機率說明'},
 'k432': {'ko': 'Google 로그인을 취소했어요', 'en': 'Google sign-in was canceled', 'ja': 'Google ログインをキャンセルしました', 'zh': '已取消 Google 登入'},
 'k433': {'ko': '이 기기에 로그인된 Google 계정이 없어요. 기기 설정에서 Google 계정을 추가한 뒤 다시 시도해 주세요.',
          'en': 'No Google account is signed in on this device. Add a Google account in device settings and try again.',
          'ja': 'この端末にログインしている Google アカウントがありません。端末の設定で Google アカウントを追加してから、もう一度お試しください。',
          'zh': '此裝置沒有已登入的 Google 帳號。請在裝置設定中新增 Google 帳號後再試一次。'},
 'k434': {'ko': 'Google 로그인에 실패했어요. 잠시 후 다시 시도해 주세요.',
          'en': 'Google sign-in failed. Please try again in a moment.',
          'ja': 'Google ログインに失敗しました。しばらくしてからもう一度お試しください。',
          'zh': 'Google 登入失敗，請稍後再試。'},
 'k435': {'ko': '네트워크에 연결할 수 없어 Google 로그인을 완료하지 못했어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.',
          'en': "Couldn't complete Google sign-in because the network is unavailable. Check your connection and try again.",
          'ja': 'ネットワークに接続できないため Google ログインを完了できませんでした。接続を確認してもう一度お試しください。',
          'zh': '無法連線網路，未能完成 Google 登入。請確認連線後再試一次。'},
 'k436': {'ko': '광고를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
          'en': "Couldn't load the ad. Please try again in a moment.",
          'ja': '広告を読み込めませんでした。しばらくしてからもう一度お試しください。',
          'zh': '無法載入廣告，請稍後再試。'},
 'k437': {'ko': '광고 시청 완료! 보석 30개를 받았어요',
          'en': 'Ad completed! You received 30 Gems',
          'ja': '広告視聴完了！ジェム30個を受け取りました',
          'zh': '廣告觀看完成！獲得 30 顆寶石'},
 'k438': {'ko': '오늘은 광고 보상을 모두 받았어요 (하루 최대 {0}회)',
          'en': "You've received all ad rewards for today (up to {0} a day)",
          'ja': '本日の広告報酬はすべて受け取りました（1日最大 {0}回）',
          'zh': '今日的廣告獎勵已全部領取（每日最多 {0} 次）'},
 'k439': {'ko': '광고 보상을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.',
          'en': "Couldn't confirm the ad reward. Please try again in a moment.",
          'ja': '広告報酬を確認できませんでした。しばらくしてからもう一度お試しください。',
          'zh': '無法確認廣告獎勵，請稍後再試。'},
 'k440': {'ko': '광고를 끝까지 보지 않아 보상이 지급되지 않았어요',
          'en': "You didn't watch the ad to the end, so no reward was given",
          'ja': '広告を最後まで視聴しなかったため、報酬は付与されませんでした',
          'zh': '未完整觀看廣告，因此不發放獎勵'},
 'k441': {'ko': '이 기기에서 사용할 수 있는 보석이 부족해요. 다른 OS에서 구매한 유료 보석은 이 기기에서 사용할 수 없어요',
          'en': "Not enough Gems usable on this device. Paid Gems bought on another OS can't be used here.",
          'ja': 'この端末で使用できるジェムが足りません。別のOSで購入した有償ジェムはこの端末では使用できません。',
          'zh': '本裝置可使用的寶石不足。在其他系統購買的付費寶石無法在此裝置使用。'},
 'k442': {'ko': '사용 가능 보석 {0}', 'en': 'Usable Gems {0}', 'ja': '使用可能ジェム {0}', 'zh': '可使用寶石 {0}'},
 'k443': {'ko': '무료 {0} · 유료(Android) {1}', 'en': 'Free {0} · Paid (Android) {1}', 'ja': '無料 {0} · 有償(Android) {1}', 'zh': '免費 {0} · 付費(Android) {1}'},
 'k444': {'ko': '다른 OS에서 구매한 유료 보석 {0}개는 이 기기에서 사용할 수 없어요',
          'en': "Paid Gems bought on another OS ({0}) can't be used on this device",
          'ja': '別のOSで購入した有償ジェム{0}個はこの端末では使用できません',
          'zh': '在其他系統購買的付費寶石 {0} 顆無法在此裝置使用'},
}
for _k, _v in V133_NEW.items():
    SRC[_k] = _v['ko']
    TR[_k] = {'en': _v['en'], 'ja': _v['ja'], 'zh': _v['zh']}

# ---- v1.3.5: AdMob SSV 409 AD_SSV_PENDING 클라이언트 재시도 토스트 (ko·en·ja·zh-TW) ----
# 0) 설정 화면 버전 표기 v1.3.3 -> v1.3.5 (v1.3.4 는 CSS만 수정해 표기가 v1.3.3 으로 남아 있었음)
SRC['k391'] = SRC['k391'].replace('v1.3.3', 'v1.3.5')
for _l in ('en', 'ja', 'zh'):
    TR['k391'][_l] = TR['k391'][_l].replace('v1.3.3', 'v1.3.5')
# 1) v1.3.5 신규 토스트 토큰 — k431~k433 은 v1.3.3(확률표·Google 로그인·AdMob 안내)이 이미 사용 → 다음 빈 번호 k445~k447
V135_NEW = {
 'k445': {'ko': '광고 보상을 확인하고 있어요. 잠시만 기다려 주세요.',
          'en': 'Checking your ad reward. Please wait a moment.',
          'ja': '広告報酬を確認しています。少々お待ちください。',
          'zh': '正在確認廣告獎勵，請稍候片刻。'},
 'k446': {'ko': '광고 보상이 아직 확인되지 않았어요. 잠시 후 다시 확인해 주세요.',
          'en': "Your ad reward isn't confirmed yet. Please check again in a moment.",
          'ja': '広告報酬の確認がまだ完了していません。しばらくしてからもう一度ご確認ください。',
          'zh': '廣告獎勵尚未確認完成，請稍後再確認一次。'},
 'k447': {'ko': '광고 보상으로 보석 {0}개를 받았어요!',
          'en': 'You received {0} Gems as an ad reward!',
          'ja': '広告報酬としてジェム{0}個を受け取りました！',
          'zh': '已獲得 {0} 顆寶石作為廣告獎勵！'},
}
for _k, _v in V135_NEW.items():
    if _k in SRC:
        errs_pre.append('%s: v135 token id already exists' % _k)
    SRC[_k] = _v['ko']
    TR[_k] = {'en': _v['en'], 'ja': _v['ja'], 'zh': _v['zh']}

# 3) 가챠 확률·천장(SSR 3% · SR 12% · R 35% · N 50% · 천장 50회) + 확률표 공개 링크 버튼 · 대만 고정 문구 자리
V133 = []
# k211 뽑기 화면
V133 += [
 ('k211', 'ko', '30회', '50회'), ('k211', 'ko', '{3}/30', '{3}/50'), ('k211', 'ko', '{14}/30', '{14}/50'),
 ('k211', 'en', '30-draw', '50-draw'), ('k211', 'en', 'within 30 draws', 'within 50 draws'), ('k211', 'en', '{3}/30', '{3}/50'), ('k211', 'en', '{14}/30', '{14}/50'),
 ('k211', 'ja', '30回', '50回'), ('k211', 'ja', '{3}/30', '{3}/50'), ('k211', 'ja', '{14}/30', '{14}/50'),
 ('k211', 'zh', '30 抽', '50 抽'), ('k211', 'zh', '{3}/30', '{3}/50'), ('k211', 'zh', '{14}/30', '{14}/50'),
]
# k217 뽑기 결과 모달
V133 += [
 ('k217', 'ko', '30회 천장 SSR 보장 · 10연차 SR 이상 1장 보장 · 현재 천장 {7}/30', '50회 천장 SSR 보장 · 10연차 SR 이상 1장 보장 · 현재 천장 {7}/50'),
 ('k217', 'en', '30-draw SSR pity · 10-draw guarantees 1 SR+ · Current pity {7}/30', '50-draw SSR pity · 10-draw guarantees 1 SR+ · Current pity {7}/50'),
 ('k217', 'ja', '30回天井 SSR保証 · 10連でSR以上1枚保証 · 現在の天井 {7}/30', '50回天井 SSR保証 · 10連でSR以上1枚保証 · 現在の天井 {7}/50'),
 ('k217', 'zh', '30 抽保底 SSR · 10 連抽保證 SR 以上 1 張 · 目前保底 {7}/30', '50 抽保底 SSR · 10 連抽保證 SR 以上 1 張 · 目前保底 {7}/50'),
]
# k221 인게임 확률 모달
V133 += [
 ('k221', 'ko', 'SSR 5% · SR 20% · R 45% · N 30%', 'SSR 3% · SR 12% · R 35% · N 50%'),
 ('k221', 'ko', '(SSR 3% · SR 12% · R 35% · N 50%)', '({6})'),
 ('k221', 'ko', '<b>30회 천장</b> — 30회 연속 SSR이 나오지 않으면 30번째 추첨은 SSR로 확정됩니다. SSR을 얻으면 천장 카운트가 0으로 초기화됩니다. (현재 {3}/30)',
                '<b>50회 천장</b> — 50회 연속 SSR이 나오지 않으면 50번째 추첨은 SSR로 확정됩니다. SSR을 얻으면 천장 카운트가 0으로 초기화됩니다. (현재 {3}/50)'),
 ('k221', 'en', 'SSR 5% · SR 20% · R 45% · N 30%', 'SSR 3% · SR 12% · R 35% · N 50%'),
 ('k221', 'en', '(SSR 3% · SR 12% · R 35% · N 50%)', '({6})'),
 ('k221', 'en', '<b>30-draw pity</b> — If no SSR appears in 29 consecutive draws, the 30th draw is guaranteed SSR. Getting an SSR resets the pity counter to 0. (Current {3}/30)',
                '<b>50-draw pity</b> — If no SSR appears in 49 consecutive draws, the 50th draw is guaranteed SSR. Getting an SSR resets the pity counter to 0. (Current {3}/50)'),
 ('k221', 'ja', 'SSR 5% · SR 20% · R 45% · N 30%', 'SSR 3% · SR 12% · R 35% · N 50%'),
 ('k221', 'ja', '（SSR 3% · SR 12% · R 35% · N 50%）', '（{6}）'),
 ('k221', 'ja', '<b>30回天井</b> — 30回連続でSSRが出なかった場合、30回目の抽選はSSRで確定します。SSRを獲得すると天井カウントは0にリセットされます。（現在 {3}/30）',
                '<b>50回天井</b> — 50回連続でSSRが出なかった場合、50回目の抽選はSSRで確定します。SSRを獲得すると天井カウントは0にリセットされます。（現在 {3}/50）'),
 ('k221', 'zh', 'SSR 5% · SR 20% · R 45% · N 30%', 'SSR 3% · SR 12% · R 35% · N 50%'),
 ('k221', 'zh', '（SSR 3% · SR 12% · R 35% · N 50%）', '（{6}）'),
 ('k221', 'zh', '<b>30 抽保底</b> — 連續 30 抽未出現 SSR 時，第 30 抽必定為 SSR。獲得 SSR 後保底計數歸零。（目前 {3}/30）',
                '<b>50 抽保底</b> — 連續 50 抽未出現 SSR 時，第 50 抽必定為 SSR。獲得 SSR 後保底計數歸零。（目前 {3}/50）'),
]
# k221 하단: 확률표 공개 링크 버튼({4}) + 대만 고정 문구 자리({5})
V133 += [
 ('k221', 'ko', '<div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeOdds()">닫기</button></div>',
                '{5}\n    <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeOdds();openRatesPage()">{4}</button><button class="ds-btn ds-btn-gold" onclick="closeOdds()">닫기</button></div>'),
 ('k221', 'en', '<div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeOdds()">Close</button></div>',
                '{5}\n    <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeOdds();openRatesPage()">{4}</button><button class="ds-btn ds-btn-gold" onclick="closeOdds()">Close</button></div>'),
 ('k221', 'ja', '<div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeOdds()">閉じる</button></div>',
                '{5}\n    <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeOdds();openRatesPage()">{4}</button><button class="ds-btn ds-btn-gold" onclick="closeOdds()">閉じる</button></div>'),
 ('k221', 'zh', '<div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeOdds()">關閉</button></div>',
                '{5}\n    <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeOdds();openRatesPage()">{4}</button><button class="ds-btn ds-btn-gold" onclick="closeOdds()">關閉</button></div>'),
]
for tok, lang, old, new in V133:
    container = SRC if lang == 'ko' else TR[tok]
    key = tok if lang == 'ko' else lang
    cur = container[key]
    if old not in cur:
        errs_pre.append('%s %s: v133 old not found: %r' % (tok, lang, old[:60]))
        continue
    container[key] = cur.replace(old, new)

# k211: 뽑기 버튼 바로 아래에 확률표 공개 링크 버튼({15}) + 대만 고정 문구 자리({16}) 추가
K211_LINK = {
 'ko': ('      <button class="ds-btn ds-btn-ghost" style="height:48px;font-size:17px" onclick="openOdds()">{8} 확률 보기</button>\n',
        '      <div style="display:flex;gap:8px;flex:0 0 auto">\n        <button class="ds-btn ds-btn-ghost" style="height:48px;font-size:16px;flex:1 1 0;padding:0 8px" onclick="openOdds()">{8} 확률 보기</button>\n        <button class="ds-btn ds-btn-ghost rates-link-btn" style="height:48px;font-size:16px;flex:1 1 0;padding:0 8px;width:auto" onclick="openRatesPage()">{15}</button>\n      </div>\n      {16}\n'),
 'en': ('      <button class="ds-btn ds-btn-ghost" style="height:48px;font-size:17px" onclick="openOdds()">{8} View Rates</button>\n',
        '      <div style="display:flex;gap:8px;flex:0 0 auto">\n        <button class="ds-btn ds-btn-ghost" style="height:48px;font-size:16px;flex:1 1 0;padding:0 8px" onclick="openOdds()">{8} View Rates</button>\n        <button class="ds-btn ds-btn-ghost rates-link-btn" style="height:48px;font-size:16px;flex:1 1 0;padding:0 8px;width:auto" onclick="openRatesPage()">{15}</button>\n      </div>\n      {16}\n'),
 'ja': ('      <button class="ds-btn ds-btn-ghost" style="height:48px;font-size:17px" onclick="openOdds()">{8} 確率を見る</button>\n',
        '      <div style="display:flex;gap:8px;flex:0 0 auto">\n        <button class="ds-btn ds-btn-ghost" style="height:48px;font-size:16px;flex:1 1 0;padding:0 8px" onclick="openOdds()">{8} 確率を見る</button>\n        <button class="ds-btn ds-btn-ghost rates-link-btn" style="height:48px;font-size:16px;flex:1 1 0;padding:0 8px;width:auto" onclick="openRatesPage()">{15}</button>\n      </div>\n      {16}\n'),
 'zh': ('      <button class="ds-btn ds-btn-ghost" style="height:48px;font-size:17px" onclick="openOdds()">{8} 查看機率</button>\n',
        '      <div style="display:flex;gap:8px;flex:0 0 auto">\n        <button class="ds-btn ds-btn-ghost" style="height:48px;font-size:16px;flex:1 1 0;padding:0 8px" onclick="openOdds()">{8} 查看機率</button>\n        <button class="ds-btn ds-btn-ghost rates-link-btn" style="height:48px;font-size:16px;flex:1 1 0;padding:0 8px;width:auto" onclick="openRatesPage()">{15}</button>\n      </div>\n      {16}\n'),
}
for _lang, (_old, _new) in K211_LINK.items():
    _cont = SRC if _lang == 'ko' else TR['k211']
    _key = 'k211' if _lang == 'ko' else _lang
    if _old not in _cont[_key]:
        errs_pre.append('k211 %s: v133 link anchor old not found' % _lang)
        continue
    _cont[_key] = _cont[_key].replace(_old, _new)

# 4) k375 허브 광고 보상 패널 — 실제 보상형 광고 시청 버튼으로 전환
K375_AD = {
 'ko': ('      <div class="panel-title">광고 보상 <span class="soon-chip">이용 불가</span></div>\n'
        '      <div class="ad-body">\n'
        '        <div class="ad-tv ic-badge">{9}</div>\n'
        '        <div class="ad-headline">광고 1회 · 보석 30개</div>\n'
        '        <div class="ad-sub">광고 보상은 현재 이용할 수 없어요</div>\n'
        '        <div class="ad-limit">하루 최대 <b>{10}회</b></div>\n'
        '        <button class="ds-btn ds-btn-gold ad-btn" onclick="openAdNotice()">안내 보기</button>\n'
        '        <div class="ad-reset">광고 재생과 보상 지급은 지원되지 않아요</div>\n'
        '      </div>\n',
        '      <div class="panel-title">광고 보상</div>\n'
        '      <div class="ad-body">\n'
        '        <div class="ad-tv ic-badge">{9}</div>\n'
        '        <div class="ad-headline">광고 1회 · 보석 30개</div>\n'
        '        <div class="ad-sub">광고를 끝까지 보면 보석 30개를 받아요</div>\n'
        '        <div class="ad-limit">하루 최대 <b>{10}회</b></div>\n'
        '        <button class="ds-btn ds-btn-gold ad-btn" onclick="watchAd()">광고 보고 받기</button>\n'
        '        <div class="ad-reset">광고 시청을 끝까지 완료한 경우에만 보상이 지급돼요</div>\n'
        '      </div>\n'),
 'en': ('      <div class="panel-title">Ad Rewards <span class="soon-chip">Unavailable</span></div>\n'
        '      <div class="ad-body">\n'
        '        <div class="ad-tv ic-badge">{9}</div>\n'
        '        <div class="ad-headline">1 ad · 30 Gems</div>\n'
        '        <div class="ad-sub">Ad rewards are currently unavailable</div>\n'
        '        <div class="ad-limit">Up to <b>{10} times</b> a day</div>\n'
        '        <button class="ds-btn ds-btn-gold ad-btn" onclick="openAdNotice()">Details</button>\n'
        '        <div class="ad-reset">Ad playback and reward grants are not supported</div>\n'
        '      </div>\n',
        '      <div class="panel-title">Ad Rewards</div>\n'
        '      <div class="ad-body">\n'
        '        <div class="ad-tv ic-badge">{9}</div>\n'
        '        <div class="ad-headline">1 ad · 30 Gems</div>\n'
        '        <div class="ad-sub">Watch an ad to the end to get 30 Gems</div>\n'
        '        <div class="ad-limit">Up to <b>{10} times</b> a day</div>\n'
        '        <button class="ds-btn ds-btn-gold ad-btn" onclick="watchAd()">Watch &amp; Earn</button>\n'
        '        <div class="ad-reset">Rewards are granted only after you watch the ad to the end</div>\n'
        '      </div>\n'),
 'ja': ('      <div class="panel-title">広告報酬 <span class="soon-chip">利用不可</span></div>\n'
        '      <div class="ad-body">\n'
        '        <div class="ad-tv ic-badge">{9}</div>\n'
        '        <div class="ad-headline">広告1回 · ジェム30個</div>\n'
        '        <div class="ad-sub">広告報酬は現在ご利用いただけません</div>\n'
        '        <div class="ad-limit">1日最大 <b>{10}回</b></div>\n'
        '        <button class="ds-btn ds-btn-gold ad-btn" onclick="openAdNotice()">案内を見る</button>\n'
        '        <div class="ad-reset">広告の再生と報酬付与には対応していません</div>\n'
        '      </div>\n',
        '      <div class="panel-title">広告報酬</div>\n'
        '      <div class="ad-body">\n'
        '        <div class="ad-tv ic-badge">{9}</div>\n'
        '        <div class="ad-headline">広告1回 · ジェム30個</div>\n'
        '        <div class="ad-sub">広告を最後まで視聴するとジェム30個もらえます</div>\n'
        '        <div class="ad-limit">1日最大 <b>{10}回</b></div>\n'
        '        <button class="ds-btn ds-btn-gold ad-btn" onclick="watchAd()">広告を見て受け取る</button>\n'
        '        <div class="ad-reset">広告を最後まで視聴した場合のみ報酬が付与されます</div>\n'
        '      </div>\n'),
 'zh': ('      <div class="panel-title">廣告獎勵 <span class="soon-chip">無法使用</span></div>\n'
        '      <div class="ad-body">\n'
        '        <div class="ad-tv ic-badge">{9}</div>\n'
        '        <div class="ad-headline">廣告 1 次 · 30 顆寶石</div>\n'
        '        <div class="ad-sub">目前無法使用廣告獎勵</div>\n'
        '        <div class="ad-limit">每日最多 <b>{10} 次</b></div>\n'
        '        <button class="ds-btn ds-btn-gold ad-btn" onclick="openAdNotice()">查看說明</button>\n'
        '        <div class="ad-reset">不支援廣告播放與獎勵發放</div>\n'
        '      </div>\n',
        '      <div class="panel-title">廣告獎勵</div>\n'
        '      <div class="ad-body">\n'
        '        <div class="ad-tv ic-badge">{9}</div>\n'
        '        <div class="ad-headline">廣告 1 次 · 30 顆寶石</div>\n'
        '        <div class="ad-sub">完整觀看廣告即可獲得 30 顆寶石</div>\n'
        '        <div class="ad-limit">每日最多 <b>{10} 次</b></div>\n'
        '        <button class="ds-btn ds-btn-gold ad-btn" onclick="watchAd()">觀看廣告領取</button>\n'
        '        <div class="ad-reset">僅於完整觀看廣告後發放獎勵</div>\n'
        '      </div>\n'),
}
for _lang, (_old, _new) in K375_AD.items():
    _cont = SRC if _lang == 'ko' else TR['k375']
    _key = 'k375' if _lang == 'ko' else _lang
    if _old not in _cont[_key]:
        errs_pre.append('k375 %s: v133 ad panel old not found' % _lang)
        continue
    _cont[_key] = _cont[_key].replace(_old, _new)

# 5) k414 계정 연동 화면 — 정식 Google 로그인 안내 문구로 교체
V133_G = [
 ('k414', 'ko', 'Google 로그인은 지금은 이용할 수 없어요. 이메일 인증번호로 계정을 연동할 수 있어요.', 'Google 계정으로 로그인해 다른 기기에서도 이어서 플레이할 수 있어요.'),
 ('k414', 'en', 'Google Sign-In is currently unavailable. You can link your account with an email verification code.', 'Sign in with Google to continue playing on other devices.'),
 ('k414', 'ja', 'Googleログインは現在ご利用いただけません。メール認証コードでアカウントを連携できます。', 'Google アカウントでログインすると、他の端末でも続きをプレイできます。'),
 ('k414', 'zh', 'Google 登入目前無法使用。可使用電子郵件驗證碼連結帳號。', '使用 Google 帳號登入，即可在其他裝置接續遊玩。'),
]
for tok, lang, old, new in V133_G:
    container = SRC if lang == 'ko' else TR[tok]
    key = tok if lang == 'ko' else lang
    cur = container[key]
    if old not in cur:
        errs_pre.append('%s %s: v133 google note old not found' % (tok, lang))
        continue
    container[key] = cur.replace(old, new)

# 6) k426 Google 로그인 안내 모달 — 웹(브라우저)에서만 표시되는 안내로 교체
K426B = {
 'ko': '<button class="modal-close" onclick="closeModal()" aria-label="닫기">{0}</button>\n    <div class="modal-title center">Google 로그인</div>\n    <div class="info-text" style="text-align:center">Google 로그인은 앱에서 이용할 수 있어요.<br>이메일 인증번호로도 계정을 연동할 수 있어요.</div>\n    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal()">확인</button></div>',
 'en': '<button class="modal-close" onclick="closeModal()" aria-label="Close">{0}</button>\n    <div class="modal-title center">Google Sign-In</div>\n    <div class="info-text" style="text-align:center">Google Sign-In is available in the app.<br>You can also link your account with an email verification code.</div>\n    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal()">OK</button></div>',
 'ja': '<button class="modal-close" onclick="closeModal()" aria-label="閉じる">{0}</button>\n    <div class="modal-title center">Google ログイン</div>\n    <div class="info-text" style="text-align:center">Google ログインはアプリでご利用いただけます。<br>メール認証コードでもアカウントを連携できます。</div>\n    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal()">確認</button></div>',
 'zh': '<button class="modal-close" onclick="closeModal()" aria-label="關閉">{0}</button>\n    <div class="modal-title center">Google 登入</div>\n    <div class="info-text" style="text-align:center">Google 登入可在應用程式內使用。<br>也可使用電子郵件驗證碼連結帳號。</div>\n    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal()">確定</button></div>',
}
SRC['k426'] = K426B['ko']
for _l in ('en', 'ja', 'zh'):
    TR['k426'][_l] = K426B[_l]

# ---- validate ----
errs = list(errs_pre)
missing = [k for k in SRC if k not in TR]
if missing:
    errs.append('missing ids: %s' % missing[:20])
han = re.compile(r'[가-힣]')
for k, tr in TR.items():
    if k not in SRC:
        errs.append('unknown id %s' % k)
        continue
    src = SRC[k]
    ph_src = set(re.findall(r'\{(\d+)\}', src))
    for lang in ('en', 'ja', 'zh'):
        v = tr.get(lang)
        if not v:
            errs.append('%s %s empty' % (k, lang))
            continue
        if lang != 'ko' and han.search(v):
            errs.append('%s %s has hangul: %r' % (k, lang, v[:60]))
        ph = set(re.findall(r'\{(\d+)\}', v))
        if ph != ph_src:
            errs.append('%s %s placeholder mismatch %s vs %s' % (k, lang, sorted(ph), sorted(ph_src)))
        # stray braces
        if re.search(r'[{}]', re.sub(r'\{\d+\}', '', v)):
            errs.append('%s %s stray brace' % (k, lang))
if errs:
    print('\n'.join(errs[:40]))
    print('TOTAL ERRORS', len(errs))
    sys.exit(1)
print('token translations ok:', len(TR))

# ---- player names ----
SUR = {
 '사토': ('Sato', '佐藤', '佐藤'), '다카하시': ('Takahashi', '高橋', '高橋'), '와타나베': ('Watanabe', '渡辺', '渡邊'),
 '이토': ('Ito', '伊藤', '伊藤'), '나카무라': ('Nakamura', '中村', '中村'), '고바야시': ('Kobayashi', '小林', '小林'),
 '가토': ('Kato', '加藤', '加藤'), '야마다': ('Yamada', '山田', '山田'), '야마구치': ('Yamaguchi', '山口', '山口'),
 '마쓰모토': ('Matsumoto', '松本', '松本'), '이노우에': ('Inoue', '井上', '井上'), '기무라': ('Kimura', '木村', '木村'),
 '하야시': ('Hayashi', '林', '林'), '시미즈': ('Shimizu', '清水', '清水'), '야마자키': ('Yamasaki', '山崎', '山崎'),
 '모리': ('Mori', '森', '森'), '이케다': ('Ikeda', '池田', '池田'), '하시모토': ('Hashimoto', '橋本', '橋本'),
 '야마시타': ('Yamashita', '山下', '山下'), '이시이': ('Ishii', '石井', '石井'), '나카지마': ('Nakajima', '中島', '中島'),
 '후지타': ('Fujita', '藤田', '藤田'), '사카이': ('Sakai', '酒井', '酒井'), '오카다': ('Okada', '岡田', '岡田'),
 '고토': ('Goto', '後藤', '後藤'), '나가이': ('Nagai', '永井', '永井'), '하세가와': ('Hasegawa', '長谷川', '長谷川'),
 '오노': ('Ono', '小野', '小野'), '마쓰다': ('Matsuda', '松田', '松田'), '다케다': ('Takeda', '武田', '武田'),
 '우치다': ('Uchida', '内田', '內田'), '기타무라': ('Kitamura', '北村', '北村'), '니시무라': ('Nishimura', '西村', '西村'),
 '후쿠다': ('Fukuda', '福田', '福田'), '미즈노': ('Mizuno', '水野', '水野'), '히라노': ('Hirano', '平野', '平野'),
 '다카다': ('Takada', '高田', '高田'), '이시카와': ('Ishikawa', '石川', '石川'), '오카자키': ('Okazaki', '岡崎', '岡崎'),
 '세키': ('Seki', '関', '關'), '구리하라': ('Kurihara', '栗原', '栗原'), '구보타': ('Kubota', '久保田', '久保田'),
 '사쿠라이': ('Sakurai', '桜井', '櫻井'), '후지모토': ('Fujimoto', '藤本', '藤本'), '오구라': ('Ogura', '小倉', '小倉'),
 '다카노': ('Takano', '高野', '高野'), '모리타': ('Morita', '森田', '森田'), '시마다': ('Shimada', '島田', '島田'),
}
GIV = {
 '렌': ('Ren', '蓮', '蓮'), '하루토': ('Haruto', '陽翔', '陽翔'), '소타': ('Sota', '颯太', '颯太'),
 '유토': ('Yuto', '悠斗', '悠斗'), '리쿠': ('Riku', '陸', '陸'), '카이토': ('Kaito', '海斗', '海斗'),
 '잇세이': ('Issei', '一成', '一成'), '다이키': ('Daiki', '大輝', '大輝'), '쇼타': ('Shota', '翔太', '翔太'),
 '고타': ('Kota', '康太', '康太'), '료타': ('Ryota', '涼太', '涼太'), '유마': ('Yuma', '悠真', '悠真'),
 '하야토': ('Hayato', '隼人', '隼人'), '겐토': ('Kento', '健人', '健人'), '준페이': ('Junpei', '俊平', '俊平'),
 '다이스케': ('Daisuke', '大輔', '大輔'), '게이타': ('Keita', '啓太', '啟太'), '가즈키': ('Kazuki', '一輝', '一輝'),
 '마사토': ('Masato', '雅人', '雅人'), '나오야': ('Naoya', '直哉', '直哉'), '유스케': ('Yusuke', '祐介', '祐介'),
 '고헤이': ('Kohei', '浩平', '浩平'), '다쿠마': ('Takuma', '拓真', '拓真'), '료스케': ('Ryosuke', '亮介', '亮介'),
 '신고': ('Shingo', '真吾', '真吾'), '도모야': ('Tomoya', '智也', '智也'), '준야': ('Junya', '純也', '純也'),
 '세이야': ('Seiya', '聖也', '聖也'), '히로토': ('Hiroto', '大翔', '大翔'), '아키토': ('Akito', '昭人', '昭人'),
 '켄타': ('Kenta', '健太', '健太'), '유타': ('Yuta', '優太', '優太'), '쓰바사': ('Tsubasa', '翼', '翼'),
 '유이토': ('Yuito', '結斗', '結斗'), '히카루': ('Hikaru', '光', '光'), '유헤이': ('Yuhei', '雄平', '雄平'),
 '다이치': ('Daichi', '大地', '大地'), '고키': ('Goki', '剛毅', '剛毅'), '하루키': ('Haruki', '春樹', '春樹'),
 '미나토': ('Minato', '湊', '湊'), '료헤이': ('Ryohei', '凌平', '凌平'), '쇼마': ('Shoma', '翔真', '翔真'),
 '마사야': ('Masaya', '雅哉', '雅哉'), '다쓰야': ('Tatsuya', '達也', '達也'), '아쓰시': ('Atsushi', '敦史', '敦史'),
 '가이토': ('Gaito', '凱斗', '凱斗'),
 '신페이': ('Shinpei', '真平', '真平'), '게이스케': ('Keisuke', '啓介', '啟介'),
}

html = open(os.path.join(ROOT, 'public/index.html'), encoding='utf-8').read()
line = [l for l in html.split('\n') if l.startswith('const TEAMS=')][0]
TEAMS_JSON = json.loads(line[len('const TEAMS='):].rstrip(';'))

players = {}
for team in TEAMS_JSON:
    for i, (ko, pos, ovr) in enumerate(team['players']):
        pid = '%s-%d' % (team['id'], i)
        sur, giv = ko.split(' ')
        s = SUR[sur]
        g = GIV[giv]
        players[pid] = {
            'ko': ko,
            'en': '%s %s' % (g[0], s[0]), 'en_short': '%s. %s' % (g[0][0], s[0]),
            'ja': '%s %s' % (s[1], g[1]), 'ja_short': s[1],
            'zh-TW': '%s %s' % (s[2], g[2]), 'zh-TW_short': s[2],
        }
assert len(players) == 144
assert all(all(v for v in p.values()) for p in players.values())
assert len(set(p['en'] for p in players.values())) == 144
longest = sorted(players.items(), key=lambda kv: -len(kv[1]['en']))[:5]
print('longest en:', [(k, v['en'], len(v['en'])) for k, v in longest])

# ---- teams / leagues / tiers / pvp / chips / hands ----
TEAMS = {
 'G':  ('Hoshimiya Phoenix', 'Hoshimiya', '星宮フェニックス', '星宮', '星宮鳳凰', '星宮'),
 'T':  ('Asahina Strikers', 'Asahina', '朝比奈ストライカーズ', '朝比奈', '朝比奈突擊者', '朝比奈'),
 'DB': ('Tsukishiro Captains', 'Tsukishiro', '月城キャプテンズ', '月城', '月城隊長', '月城'),
 'C':  ('Kazane Raptors', 'Kazane', '風音ラプターズ', '風音', '風音猛禽', '風音'),
 'D':  ('Aose Vortex', 'Aose', '青瀬ヴォルテックス', '青瀬', '青瀨旋渦', '青瀨'),
 'S':  ('Haruse Wings', 'Haruse', '春瀬ウィングス', '春瀬', '春瀨翼隊', '春瀨'),
 'H':  ('Yunami Typhoons', 'Yunami', '夕波タイフーンズ', '夕波', '夕波颱風', '夕波'),
 'F':  ('Sorano Gliders', 'Sorano', '空野グライダーズ', '空野', '空野滑翔者', '空野'),
 'M':  ('Shirahoshi Comets', 'Shirahoshi', '白星コメッツ', '白星', '白星彗星', '白星'),
 'E':  ('Kaguya Outlaws', 'Kaguya', '香具耶アウトローズ', '香具耶', '香具耶亡命者', '香具耶'),
 'B':  ('Rindo Tridents', 'Rindo', '凜堂トライデンツ', '凜堂', '凜堂三叉戟', '凜堂'),
 'L':  ('Hotaru Meteors', 'Hotaru', '蛍メテオーズ', '蛍', '螢火流星', '螢火'),
}
teams = {}
for t in TEAMS_JSON:
    e = TEAMS[t['id']]
    # display name + short name per language
    teams[t['id']] = {'ko': t['name'], 'ko_short': t['short'], 'en': e[0], 'en_short': e[1], 'ja': e[2], 'ja_short': e[3], 'zh-TW': e[4], 'zh-TW_short': e[5], 'league_ko': t['league']}

leagues = {
 '아오바': {'en': 'Aoba', 'ja': '青葉', 'zh-TW': '青葉'},
 '아카츠키': {'en': 'Akatsuki', 'ja': '暁', 'zh-TW': '曉'},
}

tiers = {
 '브론즈': {'en': 'Bronze', 'ja': 'ブロンズ', 'zh-TW': '青銅'},
 '실버': {'en': 'Silver', 'ja': 'シルバー', 'zh-TW': '白銀'},
 '골드': {'en': 'Gold', 'ja': 'ゴールド', 'zh-TW': '黃金'},
 '플래티넘': {'en': 'Platinum', 'ja': 'プラチナ', 'zh-TW': '白金'},
 '다이아': {'en': 'Diamond', 'ja': 'ダイヤ', 'zh-TW': '鑽石'},
 '마스터': {'en': 'Master', 'ja': 'マスター', 'zh-TW': '大師'},
}

pvp = {
 '타카하시_감독': ('Coach_Takahashi', '高橋_監督', '高橋_教練'), '사쿠라나인': ('Sakura Nine', '桜ナイン', '櫻花九人'),
 '하야부사XI': ('Hayabusa XI', 'ハヤブサXI', '隼XI'), '하야부사': ('Hayabusa', 'ハヤブサ', '隼'),
 '미도리카와_감독': ('Coach_Midorikawa', '緑川_監督', '綠川_教練'), '그린소드': ('Green Sword', 'グリーンソード', '綠劍'),
 '쿠로가네_감독': ('Coach_Kurogane', '黒鉄_監督', '黑鐵_教練'), '흑철 나인': ('Black Iron Nine', '黒鉄ナイン', '黑鐵九人'),
 '아카츠키 마사토': ('Masato Akatsuki', '暁 雅人', '曉 雅人'), '새벽의 검': ('Dawn Blade', '夜明けの剣', '黎明之劍'),
 '시라유키 렌': ('Ren Shirayuki', '白雪 蓮', '白雪 蓮'), '백설 이글스': ('Snow Eagles', '白雪イーグルス', '白雪老鷹'),
 '오로라 켄지': ('Kenji Aurora', 'オーロラ 健司', '歐若拉 健司'), '오로라 스톰': ('Aurora Storm', 'オーロラストーム', '極光風暴'),
 '호타루 쇼': ('Sho Hotaru', '蛍 翔', '螢 翔'), '반딧불 파이어': ('Firefly Blaze', 'ホタルファイア', '螢火烈焰'),
 '미나토 하루키': ('Haruki Minato', '湊 春樹', '湊 春樹'), '항구의 매': ('Harbor Falcon', '港の鷹', '港灣之鷹'),
 '코토네 유이': ('Yui Kotone', '琴音 結衣', '琴音 結衣'), '고요한 날개': ('Silent Wings', '静寂の翼', '寂靜之翼'),
 '류진 소타': ('Sota Ryujin', '龍神 颯太', '龍神 颯太'), '류진 클럽': ('Ryujin Club', '龍神クラブ', '龍神俱樂部'),
 '아사히 카나타': ('Kanata Asahi', '朝日 奏', '朝日 奏'), '아침노을 클럽': ('Morning Glow Club', '朝焼けクラブ', '朝霞俱樂部'),
 '카제하야 료': ('Ryo Kazahaya', '風早 亮', '風早 亮'), '바람의 칼날': ('Wind Blade', '風の刃', '風之刃'),
 '츠바키 아오이': ('Aoi Tsubaki', '椿 葵', '椿 葵'), '동백 가디언': ('Camellia Guardians', '椿ガーディアン', '山茶守護者'),
 '나기사 켄토': ('Kento Nagisa', '渚 健人', '渚 健人'), '파도소리 나인': ('Wave Sound Nine', '波音ナイン', '浪濤九人'),
 '스즈카_감독': ('Coach_Suzuka', '鈴鹿_監督', '鈴鹿_教練'), '스즈카 스파크': ('Suzuka Spark', '鈴鹿スパーク', '鈴鹿火花'),
 '히카리 마나부': ('Manabu Hikari', '光 学', '光 學'), '빛의 방패': ('Shield of Light', '光の盾', '光之盾'),
 '사쿠라이 유우마': ('Yuma Sakurai', '桜井 悠真', '櫻井 悠真'), '사쿠라이 나이츠': ('Sakurai Knights', '桜井ナイツ', '櫻井騎士'),
 '미즈호 타쿠미': ('Takumi Mizuho', '瑞穂 拓海', '瑞穗 拓海'), '미즈호 웨이브': ('Mizuho Wave', '瑞穂ウェーブ', '瑞穗浪潮'),
 '요루노 케이': ('Kei Yoruno', '夜野 圭', '夜野 圭'), '야행성 팬텀': ('Nocturnal Phantom', '夜行ファントム', '夜行魅影'),
 '아마기리 슌': ('Shun Amagiri', '雨霧 俊', '雨霧 俊'), '소나기 클럽': ('Shower Club', '通り雨クラブ', '陣雨俱樂部'),
 '하나비시_감독': ('Coach_Hanabishi', '花菱_監督', '花菱_教練'), '꽃불 로얄': ('Fireworks Royal', '花火ロイヤル', '煙火皇家'),
 '츠키노 렌': ('Ren Tsukino', '月野 蓮', '月野 蓮'), '달빛 루나틱': ('Moonlight Lunatic', '月光ルナティック', '月光狂想'),
 '타치바나 쇼헤이': ('Shohei Tachibana', '橘 翔平', '橘 翔平'), '타치바나 크로스': ('Tachibana Cross', '橘クロス', '橘十字'),
 '후유키 나오': ('Nao Fuyuki', '冬木 直', '冬木 直'), '설원 프리즈': ('Snowfield Freeze', '雪原フリーズ', '雪原冰封'),
 '아키츠키_감독': ('Coach_Akitsuki', '秋月_監督', '秋月_教練'), '가을달 블레이드': ('Autumn Moon Blade', '秋月ブレイド', '秋月之刃'),
 '시오카제 히나타': ('Hinata Shiokaze', '潮風 陽太', '潮風 陽太'), '소금바람 세일즈': ('Saltwind Sails', '潮風セイルズ', '鹽風帆隊'),
 '야마네 코우': ('Kou Yamane', '山根 航', '山根 航'), '야마네 크래커즈': ('Yamane Crackers', '山根クラッカーズ', '山根爆竹'),
 '노조미 카이': ('Kai Nozomi', '望 海', '望 海'), '노조미 레이더스': ('Nozomi Raiders', '望レイダース', '希望掠奪者'),
 '히메카와 켄': ('Ken Himekawa', '姫川 健', '姬川 健'), '히메카와 발키리': ('Himekawa Valkyrie', '姫川ヴァルキリー', '姬川女武神'),
 '세이란 아오': ('Ao Seiran', '青嵐 碧', '青嵐 碧'), '세이란 스파이크': ('Seiran Spike', '青嵐スパイク', '青嵐尖刺'),
 '미하루 토와': ('Towa Miharu', '美春 永遠', '美春 永遠'), '봄안개 나인': ('Spring Mist Nine', '春霞ナイン', '春霧九人'),
}

chips = {
 '파워 스윙': ('Power Swing', 'パワースイング', '強力揮擊'),
 '파워 +10': ('Power +10', 'パワー +10', '力量 +10'),
 '정밀 타격': ('Contact Hit', '精密打撃', '精準打擊'),
 '타격 +10': ('Contact +10', 'ミート +10', '打擊 +10'),
 '번개 주루': ('Lightning Dash', '電光走塁', '閃電跑壘'),
 '주력 +10 · 도루 성공률 +8%p': ('Speed +10 · Steal success +8%p', '走力 +10 · 盗塁成功率 +8%p', '速度 +10 · 盜壘成功率 +8%'),
 '철벽 수비': ('Iron Wall Defense', '鉄壁守備', '銅牆守備'),
 '수비 +10': ('Defense +10', '守備 +10', '守備 +10'),
 '클러치 히터': ('Clutch Hitter', 'クラッチヒッター', '關鍵打者'),
 '7회 이후·득점권에서 타격/파워 +8': ('Contact/Power +8 from the 7th inning or with runners in scoring position', '7回以降・得点圏でミート/パワー +8', '7 局後或得點圈時打擊/力量 +8'),
 '홈런 스윙': ('Home Run Swing', 'ホームランスイング', '全壘打揮擊'),
 '홈런 확률 +2.5%p': ('Home run chance +2.5%p', 'ホームラン確率 +2.5%p', '全壘打機率 +2.5%'),
 '강속구': ('Power Fastball', '剛速球', '強速球'),
 '구위 +10': ('Stuff +10', '球威 +10', '球威 +10'),
 '제구의 달인': ('Control Master', '制球の達人', '控球大師'),
 '제구 +10': ('Control +10', '制球 +10', '控球 +10'),
 '체력왕': ('Stamina King', 'スタミナ王', '體力王'),
 '체력 +10 · 피로 30% 감소': ('Stamina +10 · Fatigue -30%', 'スタミナ +10 · 疲労30%減少', '體力 +10 · 疲勞減少 30%'),
 '좌타 킬러': ('Lefty Killer', '左打者キラー', '左打剋星'),
 '좌타 상대 구위 +8': ('Stuff +8 vs left-handed batters', '左打者相手に球威 +8', '對左打者球威 +8'),
 '마무리 본능': ('Closer Instinct', '抑えの本能', '終結者本能'),
 '8회 이후 등판 시 구위/제구 +8': ('Stuff/Control +8 when pitching from the 8th inning', '8回以降登板時、球威/制球 +8', '8 局後登板時球威/控球 +8'),
 '탈삼진 머신': ('Strikeout Machine', '奪三振マシン', '三振機器'),
 '삼진 확률 +3%p': ('Strikeout chance +3%p', '三振確率 +3%p', '三振機率 +3%'),
 '좌완': ('LHP', '左腕', '左投'), '우완': ('RHP', '右腕', '右投'), '좌타': ('LHB', '左打', '左打'), '우타': ('RHB', '右打', '右打'),
 '상대를 찾을 수 없어요': ('Opponent not found', '相手が見つかりません', '找不到對手'),
}

static_terms = {
 '언어': ('Language', '言語', '語言'),
 '게임 시작': ('Game Start', 'ゲーム開始', '開始遊戲'),
 '출석': ('Attendance', 'ログイン', '簽到'),
 '미션': ('Missions', 'ミッション', '任務'),
 '우편함': ('Mailbox', 'メールボックス', '信箱'),
 '보석 상점 열기': ('Open Gem Shop', 'ジェムショップを開く', '開啟寶石商店'),
 '보석': ('Gems', 'ジェム', '寶石'),
 '골드 상점 열기': ('Open Gold Shop', 'ゴールドショップを開く', '開啟金幣商店'),
 '골드': ('Gold', 'ゴールド', '金幣'),
 '설정': ('Settings', '設定', '設定'),
 '프로필 및 설정 열기': ('Open profile and settings', 'プロフィールと設定を開く', '開啟個人資料與設定'),
 '뒤로 가기': ('Back', '戻る', '返回'),
 '닫기': ('Close', '閉じる', '關閉'),
 '스타디움 나이트 카드 베이스볼': ('Stadium Night Card Baseball', 'スタジアムナイト カードベースボール', '球場之夜 卡牌棒球'),
}
extra_pairs = {}
for k, v in static_terms.items():
    extra_pairs[k] = {'en': v[0], 'ja': v[1], 'zh-TW': v[2]}
for k, v in tiers.items():
    extra_pairs[k] = v
for d in (chips, pvp):
    for k, v in d.items():
        extra_pairs[k] = {'en': v[0], 'ja': v[1], 'zh-TW': v[2]}
for k, v in leagues.items():
    extra_pairs[k] = v

# sanity: EXTRA Korean keys must not collide with SRC values differently (tr checks SRC first)
src_vals = set(SRC.values())
for k in extra_pairs:
    if k in src_vals:
        print('note: EXTRA key also exists in SRC:', k, extra_pairs[k]['en'], TR.get([i for i, s in SRC.items() if s == k][0], {}).get('en'))

# ---- output ----
dict_out = {'en': {}, 'ja': {}, 'zh-TW': {}}
for k, tr in TR.items():
    dict_out['en'][k] = tr['en']
    dict_out['ja'][k] = tr['ja']
    dict_out['zh-TW'][k] = tr['zh']

data = {
    'src': SRC,
    'dict': dict_out,
    'extra': extra_pairs,
    'players': players,
    'teams': teams,
    'leagues': leagues,
}

RUNTIME = r'''
/* ===== STADIUM NIGHT v1.3.2 i18n runtime (ko · en · ja · zh-TW) ===== */
(function(){
"use strict";
var SUPPORTED=["ko","en","ja","zh-TW"];
var LANG_LABELS={"ko":"한국어","en":"English","ja":"日本語","zh-TW":"繁體中文"};
function detectLang(){
  try{var saved=localStorage.getItem("lang");if(saved&&SUPPORTED.indexOf(saved)>=0)return saved}catch(e){}
  var nav="";
  try{nav=(navigator.languages&&navigator.languages[0])||navigator.language||"ko"}catch(e){nav="ko"}
  nav=String(nav);
  if(/^ko/i.test(nav))return "ko";
  if(/^ja/i.test(nav))return "ja";
  if(/^zh-(hant|tw|hk|mo)/i.test(nav)||/^zh$/i.test(nav))return "zh-TW";
  return "en";
}
var LANG=detectLang();
var SRC=I18N_DATA.src, DICT=I18N_DATA.dict, EXTRA=I18N_DATA.extra, PLAYERS_N=I18N_DATA.players, TEAMS_N=I18N_DATA.teams, LEAGUES_N=I18N_DATA.leagues;
var BY_KO={};for(var k in SRC){if(SRC[k].indexOf("{")<0&&!(k in BY_KO))BY_KO[SRC[k]]=k}
function T(id,args){
  var d=DICT[LANG]||{};
  var s=(d[id]!==undefined)?d[id]:(SRC[id]!==undefined?SRC[id]:id);
  if(!args||!args.length)return s;
  return s.replace(/\{(\d+)\}/g,function(m,n){var v=args[+n];return (v===undefined||v===null)?"":String(v)});
}
function tr(text){
  if(text===undefined||text===null)return text;
  var s=String(text);
  if(LANG==="ko")return s;
  var ex=EXTRA[s];if(ex&&ex[LANG])return ex[LANG];
  var id=BY_KO[s];if(id&&DICT[LANG]&&DICT[LANG][id]!==undefined)return DICT[LANG][id];
  return s;
}
function displayName(id,lang){
  var l=lang||LANG;var p=PLAYERS_N[id];if(!p)return id;
  if(l==="ko")return p.ko;return p[l]||p.en||p.ko;
}
function shortName(id,lang){
  var l=lang||LANG;var p=PLAYERS_N[id];if(!p)return id;
  if(l==="ko")return p.ko;return p[l+"_short"]||p[l]||p.en||p.ko;
}
function teamName(t,lang){
  var l=lang||LANG;var id=t;var e=TEAMS_N[id];if(!e){ // allow Korean team name lookup
    for(var k in TEAMS_N){if(TEAMS_N[k].ko===t||TEAMS_N[k].zh===t||TEAMS_N[k].en===t){e=TEAMS_N[k];break}}
  }
  if(!e)return t;if(l==="ko")return e.ko;return e[l]||e.en||e.ko;
}
function teamShort(t,lang){
  var l=lang||LANG;var e=TEAMS_N[t];if(!e)return t;if(l==="ko")return e.ko_short;return e[l+"_short"]||e[l]||e.ko_short;
}
function leagueName(t,lang){
  var l=lang||LANG;var e=LEAGUES_N[t];if(!e)return t;if(l==="ko")return t;return e[l]||t;
}
function applyI18nStatic(){
  try{document.documentElement.lang=LANG}catch(e){}
  try{document.documentElement.setAttribute("data-lang",LANG)}catch(e){}
  if(typeof PLAYERS!=="undefined"){
    for(var id in PLAYERS){var p=PLAYERS[id];p.name=displayName(id,LANG);var tm=TEAMS_N[p.team];p.teamName=tm?(LANG==="ko"?tm.ko:(tm[LANG]||tm.en)):p.teamName}
  }
  if(typeof TEAMS!=="undefined"){
    for(var i=0;i<TEAMS.length;i++){var t=TEAMS[i];var e=TEAMS_N[t.id];if(!e)continue;
      t.name=(LANG==="ko")?e.ko:(e[LANG]||e.en);t.short=(LANG==="ko")?e.ko_short:(e[LANG+"_short"]||e.ko_short);t.league=leagueName(e.league_ko,LANG)}
  }
  if(typeof CHIPS!=="undefined"){
    for(var c=0;c<CHIPS.length;c++){var ch=CHIPS[c];if(!ch._koName){ch._koName=ch.name;ch._koDesc=ch.desc}ch.name=tr(ch._koName);ch.desc=tr(ch._koDesc)}
  }
  if(typeof PVP!=="undefined"&&PVP&&PVP.TIERS){
    for(var ti=0;ti<PVP.TIERS.length;ti++){var tt=PVP.TIERS[ti];if(!tt._koName)tt._koName=tt.name;tt.name=tr(tt._koName)}
    try{var pool=PVP.pool();for(var pi=0;pi<pool.length;pi++){var o=pool[pi];if(!o._koHandle){o._koHandle=o.handle;o._koTeam=o.teamName}o.handle=tr(o._koHandle);o.teamName=tr(o._koTeam)}}catch(e){}
  }
  document.querySelectorAll("[data-i18n]").forEach(function(el){
    var key=el.getAttribute("data-i18n");var v=tr(key);if(el.innerHTML!==v)el.innerHTML=v;
  });
  document.querySelectorAll("[data-i18n-aria]").forEach(function(el){
    var key=el.getAttribute("data-i18n-aria");el.setAttribute("aria-label",tr(key));
  });
  document.querySelectorAll("[data-i18n-title]").forEach(function(el){
    var key=el.getAttribute("data-i18n-title");el.setAttribute("title",tr(key));
  });
  document.querySelectorAll("[data-i18n-ph]").forEach(function(el){
    var key=el.getAttribute("data-i18n-ph");el.setAttribute("placeholder",tr(key));
  });
  document.querySelectorAll("[data-lang-btn]").forEach(function(el){
    var on=el.getAttribute("data-lang-btn")===LANG;el.classList.toggle("on",on);el.setAttribute("aria-pressed",on?"true":"false");
  });
  try{document.title=tr("스타디움 나이트 카드 베이스볼")}catch(e){}
}
function setLang(lang){
  if(SUPPORTED.indexOf(lang)<0)return;
  LANG=lang;
  try{localStorage.setItem("lang",lang)}catch(e){}
  applyI18nStatic();
  try{window.dispatchEvent(new CustomEvent("npb-lang-change",{detail:{lang:lang}}))}catch(e){}
}
var TITLE_HTML={"ko":"스타디움 나이트<br>카드 베이스볼","en":"STADIUM NIGHT<br>CARD BASEBALL","ja":"スタジアムナイト<br>カードベースボール","zh-TW":"球場之夜<br>卡牌棒球"};
var DISCLAIMER={"ko":"본 게임의 등장인물·구단·지명·단체는 모두 가상으로 창작된 것이며, 실제 인물·단체·기업과 무관합니다.","en":"All characters, teams, places, and organizations in this game are fictional and unrelated to any real entities.","ja":"本ゲームの登場人物・球団・地名・団体はすべて架空のものであり、実在の個人・団体・企業とは関係ありません。","zh-TW":"本遊戲中之人物、球團、地名與團體均為虛構創作，與現實中之個人、團體或企業無關。"};
function disclaimerText(lang){return DISCLAIMER[lang||LANG]||DISCLAIMER.ko}
function langRowHTML(){
  var b="";for(var i=0;i<SUPPORTED.length;i++){var l=SUPPORTED[i];b+='<button class="lang-btn'+(l===LANG?" on":"")+'" data-lang-btn="'+l+'" lang="'+l+'" aria-pressed="'+(l===LANG?"true":"false")+'" onclick="setLang(\''+l+'\')">'+LANG_LABELS[l]+'</button>'}
  return '<div class="lang-row" role="group" aria-label="'+tr("언어")+'">'+b+'</div>';
}
function disclaimerHTML(){return '<div class="ds-disclaimer">'+disclaimerText()+'</div>'}
var _origApply=applyI18nStatic;
applyI18nStatic=function(){
  _origApply();
  try{var tk=document.getElementById("titleKr");if(tk)tk.innerHTML=TITLE_HTML[LANG]||TITLE_HTML.ko}catch(e){}
  try{var td=document.getElementById("titleDisclaimer");if(td)td.textContent=disclaimerText()}catch(e){}
  try{var trEl=document.getElementById("titleEn");if(trEl)trEl.textContent=(LANG==="zh-TW"?"CARD BASEBALL":"CARD BASEBALL")}catch(e){}
  try{var le=document.getElementById("loadTxt");if(le&&!(typeof loadDone!=="undefined"&&loadDone))le.textContent=tr("로딩 중 ")+((typeof loadPct!=="undefined")?loadPct:0)+"%"}catch(e){}
};
window.disclaimerText=disclaimerText;window.langRowHTML=langRowHTML;window.disclaimerHTML=disclaimerHTML;window.DISCLAIMER=DISCLAIMER;
window.SUPPORTED_LANGS=SUPPORTED;
window.LANG_LABELS=LANG_LABELS;
window.T=T;window.tr=tr;window.displayName=displayName;window.shortName=shortName;
window.teamName=teamName;window.teamShort=teamShort;window.leagueName=leagueName;
window.applyI18nStatic=applyI18nStatic;window.setLang=setLang;
window.NPB_LANG={get lang(){return LANG}};
window.I18N_SRC=SRC;
})();
'''

payload = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
# protect against </script> sequences in strings (none expected)
payload = payload.replace('</', '<\\/')
out = '/* Auto-generated by tools/build_i18n.py — do not edit by hand */\nvar I18N_DATA=' + payload + ';\n' + RUNTIME
with open(os.path.join(ROOT, 'public/i18n.js'), 'w', encoding='utf-8') as f:
    f.write(out)
print('wrote public/i18n.js', len(out), 'bytes')
json.dump(players, open(os.path.join(ROOT, 'tools/players_i18n.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
