# -*- coding: utf-8 -*-
"""Subsets Noto Sans KR/JP/TC to only the characters used by the app and writes woff2 into public/fonts/."""
import json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
js = open(os.path.join(ROOT, 'public/i18n.js'), encoding='utf-8').read()
start = js.index('var I18N_DATA=') + len('var I18N_DATA=')
end = js.index(';\n', start)
data = json.loads(js[start:end].replace('<\\/', '</'))

BASE = ''.join(chr(c) for c in range(0x20, 0x7F)) + '·…★☆▲▼●✓→←±₩※「」『』（）！？：；、。，．・ー〜–—‘’“”《》【】｜×÷°％＋－＝#＆'
# extra literals from runtime (lang buttons, static labels, disclaimers, titles)
EXTRA_STATIC = {
 'ko': '한국어 스타디움 나이트 카드 베이스볼 게임 시작 로딩 중 로딩 완료 언어 출석 미션 우편함 보석 골드 상점 열기 설정 프로필 및 설정 열기 뒤로 가기 닫기 취소 확인 본 게임의 등장인물·구단·지명·단체는 모두 가상으로 창작된 것이며, 실제 인물·단체·기업과 무관합니다.',
 'en': 'English STADIUM NIGHT CARD BASEBALL Game Start Loading Loading complete Language Attendance Missions Mailbox Gems Gold shop Settings Open profile and settings Back Close Cancel OK All characters, teams, places, and organizations in this game are fictional and unrelated to any real entities.',
 'ja': '日本語 スタジアムナイト カードベースボール ゲーム開始 読み込み中 読み込み完了 言語 ログイン ミッション メールボックス ジェム ゴールド ショップ 設定 プロフィールと設定を開く 戻る 閉じる キャンセル 確認 本ゲームの登場人物・球団・地名・団体はすべて架空のものであり、実在の個人・団体・企業とは関係ありません。',
 'zh-TW': '繁體中文 球場之夜 卡牌棒球 開始遊戲 載入中 載入完成 語言 簽到 任務 信箱 寶石 金幣 商店 設定 開啟個人資料與設定 返回 關閉 取消 確定 本遊戲中之人物、球團、地名與團體均為虛構創作，與現實中之個人、團體或企業無關。',
}
SRC_FONT = {'ko': 'NotoSansKR[wght].ttf', 'en': 'NotoSansKR[wght].ttf', 'ja': 'NotoSansJP[wght].ttf', 'zh-TW': 'NotoSansTC[wght].ttf'}
OUT_NAME = {'ko': 'NotoSansKR-sub.woff2', 'en': 'NotoSansKR-sub.woff2', 'ja': 'NotoSansJP-sub.woff2', 'zh-TW': 'NotoSansTC-sub.woff2'}

def collect(lang):
    chars = set(BASE) | set(EXTRA_STATIC[lang])
    if lang == 'ko':
        for v in data['src'].values(): chars |= set(v)
        for p in data['players'].values(): chars |= set(p['ko'])
        for t in data['teams'].values(): chars |= set(t['ko']) | set(t['ko_short']) | set(t['league_ko'])
        for k in data['extra']: chars |= set(k)
    else:
        for v in data['dict'][lang].values(): chars |= set(v)
        for p in data['players'].values():
            chars |= set(p[lang]) | set(p.get(lang + '_short', ''))
        for t in data['teams'].values():
            chars |= set(t[lang]) | set(t.get(lang + '_short', ''))
        for v in data['leagues'].values(): chars |= set(v[lang])
        for v in data['extra'].values(): chars |= set(v[lang])
    # drop control chars
    return ''.join(sorted(c for c in chars if c.isprintable() or c == ' '))

for lang in ('ko', 'ja', 'zh-TW'):
    text = collect(lang)
    tf = os.path.join(ROOT, 'tools/fonts_src/chars_%s.txt' % lang)
    open(tf, 'w', encoding='utf-8').write(text)
    src = os.path.join(ROOT, 'tools/fonts_src', SRC_FONT[lang])
    out = os.path.join(ROOT, 'public/fonts', OUT_NAME[lang])
    cmd = ['pyftsubset', src, '--text-file=' + tf, '--flavor=woff2', '--output-file=' + out,
           '--layout-features=*', '--no-hinting', '--desubroutinize', '--name-IDs=*', '--notdef-outline']
    subprocess.run(cmd, check=True)
    print(lang, 'chars', len(text), '->', OUT_NAME[lang], os.path.getsize(out), 'bytes')
