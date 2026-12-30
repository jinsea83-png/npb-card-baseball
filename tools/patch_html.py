# -*- coding: utf-8 -*-
"""Patches public/index.html for v1.3.1: i18n script, fonts, lang UI, disclaimers, localized tiles, CSS."""
import base64, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.path.join(ROOT, 'public/index.html')
s = open(P, encoding='utf-8').read()


def rep(old, new, count=1):
    global s
    assert s.count(old) >= 1, 'missing: ' + old[:100]
    s = s.replace(old, new, count)


# 1) html lang attr
rep('<html lang="ko"><head>', '<html lang="ko" data-lang="ko"><head>')

# 2) title screen markup
rep('<div class="title-kr">스타디움 나이트<br>카드 베이스볼</div>\n      <div class="title-en">CARD BASEBALL</div>',
    '<div class="title-kr" id="titleKr">스타디움 나이트<br>카드 베이스볼</div>\n      <div class="title-en" id="titleEn">CARD BASEBALL</div>')
rep('<div class="title-ver">v1.3.0</div>', '<div class="title-ver">v1.3.1</div>')
rep('<button id="btnStart" class="ds-btn ds-btn-gold ds-btn-xl" onclick="enterGame()" disabled>게임 시작</button>',
    '<button id="btnStart" class="ds-btn ds-btn-gold ds-btn-xl" data-i18n="게임 시작" onclick="enterGame()" disabled>게임 시작</button>')
rep('<div class="title-load" id="titleLoad"><span id="loadTxt" class="title-load-txt">로딩 중 0%</span><div class="ds-progress title-progress"><i id="loadBar" style="width:0%"></i></div></div>\n  </div>\n</div>',
    '<div class="title-load" id="titleLoad"><span id="loadTxt" class="title-load-txt">로딩 중 0%</span><div class="ds-progress title-progress"><i id="loadBar" style="width:0%"></i></div></div>\n'
    '    <div class="lang-row" id="langRowTitle" role="group" aria-label="Language">'
    '<button class="lang-btn" data-lang-btn="ko" lang="ko" onclick="setLang(\'ko\')">한국어</button>'
    '<button class="lang-btn" data-lang-btn="en" lang="en" onclick="setLang(\'en\')">English</button>'
    '<button class="lang-btn" data-lang-btn="ja" lang="ja" onclick="setLang(\'ja\')">日本語</button>'
    '<button class="lang-btn" data-lang-btn="zh-TW" lang="zh-TW" onclick="setLang(\'zh-TW\')">繁體中文</button>'
    '</div>\n  </div>\n  <div id="titleDisclaimer" class="title-disclaimer"></div>\n</div>')

# 3) HUD static attrs
rep('<button class="qbtn" id="btnAtt" onclick="openAttendance()" aria-label="출석 체크" title="출석">',
    '<button class="qbtn" id="btnAtt" onclick="openAttendance()" aria-label="출석 체크" title="출석" data-i18n-aria="출석 체크" data-i18n-title="출석">')
rep('<button class="qbtn" id="btnMission" onclick="openMissions()" aria-label="미션" title="미션">',
    '<button class="qbtn" id="btnMission" onclick="openMissions()" aria-label="미션" title="미션" data-i18n-aria="미션" data-i18n-title="미션">')
rep('<button class="qbtn" id="btnMail" onclick="openMailbox()" aria-label="우편함" title="우편함">',
    '<button class="qbtn" id="btnMail" onclick="openMailbox()" aria-label="우편함" title="우편함" data-i18n-aria="우편함" data-i18n-title="우편함">')
rep('<button class="ds-chip gem" onclick="go(\'shop\')" aria-label="보석 상점 열기"><span class="ic-gen g-gem"></span><span>보석</span>',
    '<button class="ds-chip gem" onclick="go(\'shop\')" aria-label="보석 상점 열기" data-i18n-aria="보석 상점 열기"><span class="ic-gen g-gem"></span><span data-i18n="보석">보석</span>')
rep('<button class="ds-chip coin" onclick="go(\'shop\')" aria-label="골드 상점 열기"><span class="ic-gen g-coin"></span><span>골드</span>',
    '<button class="ds-chip coin" onclick="go(\'shop\')" aria-label="골드 상점 열기" data-i18n-aria="골드 상점 열기"><span class="ic-gen g-coin"></span><span data-i18n="골드">골드</span>')
rep('<button class="ds-iconbtn" id="hudGear" onclick="openSettings()" aria-label="설정">',
    '<button class="ds-iconbtn" id="hudGear" onclick="openSettings()" aria-label="설정" data-i18n-aria="설정">')

# 4) script tag: i18n.js before pvp-data.js
rep('<script src="pvp-data.js"></script>\n<script src="app.js"></script>',
    '<script src="i18n.js"></script>\n<script src="pvp-data.js"></script>\n<script src="app.js"></script>')

# 5) inline handOf label via tr()
rep('return {h:left?"L":"R",label:isP?(left?"좌완":"우완"):(left?"좌타":"우타")}}',
    'return {h:left?"L":"R",label:(typeof tr==="function")?tr(isP?(left?"좌완":"우완"):(left?"좌타":"우타")):(isP?(left?"좌완":"우완"):(left?"좌타":"우타"))}}')

# 6) CSS additions before </style>
tiles = ['t-game', 't-pvp', 't-ranking', 't-deck', 't-gacha', 't-season', 't-shop', 't-ad']
tile_css = []
for lang, suffix in (('en', 'en'), ('ja', 'ja'), ('zh-TW', 'zhTW')):
    for t in tiles:
        p = os.path.join(ROOT, 'work_tiles/out/%s_%s.webp' % (t, suffix))
        b64 = base64.b64encode(open(p, 'rb').read()).decode('ascii')
        tile_css.append('html[data-lang="%s"] .ds-menu-tile .tile-art.%s{background-image:url("data:image/webp;base64,%s")}' % (lang, t, b64))
tile_css = '\n'.join(tile_css)

CSS_ADD = '''
/* ===== v1.3.1: 4-language fonts, language switcher, disclaimer, localized tiles, card name clamp ===== */
@font-face{font-family:'Noto Sans KR Sub';src:url("fonts/NotoSansKR-sub.woff2") format("woff2");font-weight:100 900;font-display:swap}
@font-face{font-family:'Noto Sans JP Sub';src:url("fonts/NotoSansJP-sub.woff2") format("woff2");font-weight:100 900;font-display:swap}
@font-face{font-family:'Noto Sans TC Sub';src:url("fonts/NotoSansTC-sub.woff2") format("woff2");font-weight:100 900;font-display:swap}
html[data-lang="ko"] body,html[data-lang="en"] body{font-family:'Noto Sans KR Sub','Noto Sans KR','Noto Sans CJK KR',system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif}
html[data-lang="ja"] body{font-family:'Noto Sans JP Sub','Noto Sans JP','Noto Sans CJK JP','Noto Sans CJK KR',system-ui,-apple-system,sans-serif}
html[data-lang="zh-TW"] body{font-family:'Noto Sans TC Sub','Noto Sans TC','Noto Sans CJK TC','Noto Sans CJK KR',system-ui,-apple-system,sans-serif}
.lang-row{display:flex;flex-wrap:nowrap;gap:8px;align-items:center;justify-content:center;max-width:100%}
.lang-btn{height:44px;min-width:86px;padding:0 13px;border-radius:12px;border:1px solid rgba(246,196,83,.42);background:rgba(11,27,51,.88);color:var(--ds-text-hi);font-size:15px;font-weight:800;cursor:pointer;white-space:nowrap;flex:0 0 auto;font-family:inherit;letter-spacing:.01em}
.lang-btn:hover{filter:brightness(1.14)}
.lang-btn.on{background:linear-gradient(180deg,#FFE7A3 0%,#FFC94A 55%,#C98F1A 100%);color:#1A1206;border-color:#FFF3C4}
.title-cta{bottom:46px}
.title-disclaimer{position:absolute;left:24px;right:24px;bottom:10px;text-align:center;font-size:12px;font-weight:600;color:rgba(190,206,226,.9);line-height:1.35;text-shadow:0 1px 3px #000;z-index:2;pointer-events:none}
.ds-disclaimer{margin-top:10px;padding:9px 12px;border-radius:10px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);font-size:12px;line-height:1.45;color:var(--ds-text-mid);font-weight:600}
.ds-card .ds-name{white-space:normal;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;text-overflow:ellipsis;word-break:break-word;line-height:1.12}
.ds-card.tile .tile-name{white-space:normal;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;line-height:1.1}
.ds-card.result .res-name{white-space:nowrap}
.opp-name,.rk-name-text,.rk-team,.bench-name,.staff-name,.sb-side,.g-prow .ell{overflow:hidden;text-overflow:ellipsis}
.opp-name,.rk-name-text,.rk-team{white-space:nowrap}
''' + tile_css + '\n'
rep('</style></head><body>', CSS_ADD + '</style></head><body>')

open(P, 'w', encoding='utf-8').write(s)
print('index.html patched', len(s))
