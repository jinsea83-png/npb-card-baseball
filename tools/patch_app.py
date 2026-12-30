# -*- coding: utf-8 -*-
"""Manual post-patch after i18n_apply: tr() for canonical data + displayName/shortName + lang listener."""
p = 'public/app.js'
s = open(p, encoding='utf-8').read()


def rep(old, new, count=1):
    global s
    assert s.count(old) >= 1, ('missing: ' + old[:90])
    s = s.replace(old, new, count)


rep('const err=new ApiErr("NETWORK",ERR_KO.NETWORK)', 'const err=new ApiErr("NETWORK",tr(ERR_KO.NETWORK))')
rep('ERR_KO[e.code]||e.message||(T("k040")', 'tr(ERR_KO[e.code]||e.message)||(T("k040")')
rep('[ic("back"),SCREEN_TITLE[tab]||""]', '[ic("back"),tr(SCREEN_TITLE[tab]||"")]')
rep('offlineNotice("카드 뽑기")', 'offlineNotice(tr("카드 뽑기"))')
rep('${esc(d.title)}', '${esc(tr(d.title))}')
rep('<span class="mail-title">${esc(m.title)}</span>', '<span class="mail-title">${esc(tr(m.title))}</span>')
rep('<span class="mail-tag">${esc(m.tag||"시스템")}</span>', '<span class="mail-tag">${esc(tr(m.tag||"시스템"))}</span>')
rep('T("k146",[ic("close"),ic("back"),esc(m.title),esc(m.tag||"시스템"),esc(m.date||""),esc(m.body||"")',
    'T("k146",[ic("close"),ic("back"),esc(tr(m.title)),esc(tr(m.tag||"시스템")),esc(m.date||""),esc(tr(m.body||""))')
rep('icGen("g-"+p.id.replace(/_/g,"-")),p.name,p.gems.toLocaleString()', 'icGen("g-"+p.id.replace(/_/g,"-")),tr(p.name),p.gems.toLocaleString()')
rep('T("k382",[p.name,p.price.toLocaleString()', 'T("k382",[tr(p.name),p.price.toLocaleString()')
rep('<div class="ds-name">${esc(p.name)}</div>', '<div class="ds-name">${esc(displayName(id))}</div>')
rep('p.pos,esc(p.name),p.lv,c.n])}', 'p.pos,esc(displayName(id)),p.lv,c.n])}')
rep('<div class="res-name">${esc(p.name)}</div>', '<div class="res-name">${esc(displayName(id))}</div>')
rep('fullCard(id,"full"),esc(p.name),emblem(t.id)', 'fullCard(id,"full"),esc(displayName(id)),emblem(t.id)')
rep('<span class="bench-name">${esc(p.name)}</span>', '<span class="bench-name">${esc(shortName(id))}</span>')
rep('[i+1,sl,i+1,bustOf(id),teamOf(id).color,esc(p.name),p.pos,esc(p.name),h.h,h.label,p.ovr',
    '[i+1,sl,i+1,bustOf(id),teamOf(id).color,esc(displayName(id)),p.pos,esc(shortName(id)),h.h,h.label,p.ovr')
rep('<span class="staff-name" title="${esc(p.name)}">${esc(p.name)}</span>', '<span class="staff-name" title="${esc(displayName(id))}">${esc(shortName(id))}</span>')
rep('T("k354",[esc(PLAYERS[curBatter()].name),bench.map(id=>{const p=eff(id,lv(id));return `<button class="sheet-row" onclick="doPinch(\'${id}\')"><span class="bench-bust bust-${bustOf(id)}" style="--tc:${teamOf(id).color}"></span><span class="bench-pos">${p.pos}</span><span class="bench-name">${esc(p.name)}</span>',
    'T("k354",[esc(displayName(curBatter())),bench.map(id=>{const p=eff(id,lv(id));return `<button class="sheet-row" onclick="doPinch(\'${id}\')"><span class="bench-bust bust-${bustOf(id)}" style="--tc:${teamOf(id).color}"></span><span class="bench-pos">${p.pos}</span><span class="bench-name">${esc(shortName(id))}</span>')
rep('T("k357",[esc(PLAYERS[cur].name),defSide().pitchCount', 'T("k357",[esc(displayName(cur)),defSide().pitchCount')
rep('<span class="bench-pos">P</span><span class="bench-name">${esc(p.name)}</span>', '<span class="bench-pos">P</span><span class="bench-name">${esc(shortName(id))}</span>')
rep('esc(PLAYERS[b].name),PLAYERS[b].pos,bh.h', 'esc(shortName(b)),PLAYERS[b].pos,bh.h')
rep('esc(PLAYERS[p].name),def.pitchCount,ph.h', 'esc(shortName(p)),def.pitchCount,ph.h')
rep('.map(([s,id])=>`${s} ${PLAYERS[id].name}`).join(" · ")', '.map(([s,id])=>`${s} ${shortName(id)}`).join(" · ")')
rep('const ace=PLAYERS[o.ace]||{name:"-",ovr:0};', 'const ace=PLAYERS[o.ace]||{id:"-",name:"-",ovr:0};')
rep('.slice(0,2).map(p=>p.name).join(", ")', '.slice(0,2).map(p=>shortName(p.id)).join(", ")')
rep('o.ovr,esc(ace.name),o.rp.toLocaleString()', 'o.ovr,esc(shortName(o.ace)||ace.name),o.rp.toLocaleString()')
rep("r.isMe?ic(\"star\",\"emblem\"):emblem(r.teamId),esc(r.name),", "r.isMe?ic(\"star\",\"emblem\"):emblem(r.teamId),esc(tr(r.name)),")
rep("r.isMe?T(\"k202\"):\"\",esc(r.teamName)", "r.isMe?T(\"k202\"):\"\",esc(tr(r.teamName))")
rep('rows,me.rank,esc(me.name),esc(me.teamName),me.w,me.l', 'rows,me.rank,esc(tr(me.name)),esc(tr(me.teamName)),me.w,me.l')
rep('T("k212",[id,esc(PLAYERS[id].name),', 'T("k212",[id,esc(displayName(id)),')
s = s.replace('"X-App-Version":"1.3.0"', '"X-App-Version":"1.3.1"')
s = s.replace('client_version:"1.3.0"', 'client_version:"1.3.1"')

old = 'if(document.getElementById("app")){boot()}'
assert old in s
new = ('window.addEventListener("npb-lang-change",function(){try{applyI18nStatic();'
       'if(typeof render==="function"&&titleEntered)render();'
       'if(typeof renderNetBadge==="function")renderNetBadge();'
       'if(typeof modalOpen!=="undefined"&&modalOpen){const l=$("#modalLayer");'
       'if(l&&l.dataset.kind==="settings")renderSettings();}}catch(e){}});\n'
       'if(document.getElementById("app")){try{applyI18nStatic()}catch(e){}boot()}')
s = s.replace(old, new)
open(p, 'w', encoding='utf-8').write(s)
print('patched ok')
