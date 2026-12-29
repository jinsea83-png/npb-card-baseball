"use strict";
const $=s=>document.querySelector(s), esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const API=(location.protocol.startsWith("http")?location.origin:"") ;
let token=localStorage.getItem("bb_token")||"", userName=localStorage.getItem("bb_user")||"", serverOk=false, tab="home", match=null, selSlot=null;
function starter(){const ids=Object.keys(PLAYERS);const cards={};
 // 포지션별로 1장씩 + 투수 4장 보장 지급
 SLOTS.forEach(s=>{const pool=ids.filter(id=>PLAYERS[id].pos===s);const id=pool[Math.floor(Math.random()*pool.length)];cards[id]={n:1,lv:0}});
 ids.filter(id=>PLAYERS[id].pos==="P"&&!cards[id]).sort(()=>Math.random()-.5).slice(0,4).forEach(id=>cards[id]={n:1,lv:0});
 ids.filter(id=>PLAYERS[id].pos!=="P"&&!cards[id]).sort(()=>Math.random()-.5).slice(0,3).forEach(id=>cards[id]={n:1,lv:0});
 const table={};TEAMS.forEach(t=>table[t.id]={w:0,l:0,d:0});
 return {coins:5000,gems:600,cards,deck:{},season:{game:1,w:0,l:0,d:0,table},stats:{},pity:0}}
let S; try{S=JSON.parse(localStorage.getItem("bb_state"))||starter()}catch(e){S=starter()}
if(!S.season)S=starter();
function save(){localStorage.setItem("bb_state",JSON.stringify(S));renderHead();if(token&&serverOk)api("/api/state","PUT",{state:S}).catch(()=>{})}
async function api(path,method,body){const r=await fetch(API+path,{method:method||"GET",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:body?JSON.stringify(body):undefined});
 const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||("HTTP "+r.status));return j}
async function checkServer(){try{const j=await api("/api/health");serverOk=true;$("#srv").textContent="서버 연결됨";if(token){const me=await api("/api/me");S=me.state;userName=me.username;localStorage.setItem("bb_state",JSON.stringify(S))}}catch(e){serverOk=false;$("#srv").textContent="로컬 모드(서버 없음)";if(!API)$("#srv").textContent="로컬 모드"}render()}
function owned(id){return S.cards[id]} function lv(id){return S.cards[id]?S.cards[id].lv:0}
function cardHTML(id,extra){const p=eff(id,lv(id)),c=S.cards[id];const stats=p.pos==="P"?[["구위",p.pit],["제구",p.ctl],["체력",p.sta]]:[["타격",p.bat],["파워",p.pow],["주력",p.spd],["수비",p.def]];
 return `<div class="card ${p.grade}" style="--c:${p.color}"><div class="stripe"></div><div class="body"><div class="ovr">${p.ovr}</div><span class="grade">${p.grade} · ${p.pos}${p.lv?" +"+p.lv:""}</span><div class="avatar">${esc(p.name.slice(0,1))}</div><b class="name">${esc(p.name)}</b><div class="small">⚾ ${esc(p.teamName)}</div>${stats.map(s=>`<div class="stat"><label><span>${s[0]}</span><span>${s[1]}</span></label><div class="bar"><i style="width:${Math.min(100,s[1])}%"></i></div></div>`).join("")}${c?`<div class="small">보유 ${c.n}장</div>`:""}${extra||""}</div></div>`}
function renderHead(){$("#coins").textContent=S.coins.toLocaleString();$("#gems").textContent=S.gems.toLocaleString();$("#who").textContent=userName?("👤 "+userName):"게스트(로컬)"}
const TABS=[["home","🏠 홈"],["gacha","🃏 카드 뽑기"],["deck","📋 덱/라인업"],["game","⚾ 경기"],["season","🏆 시즌 순위"],["shop","🛒 상점/광고"],["account","👤 계정"]];
function render(){renderHead();$("#tabs").innerHTML=TABS.map(t=>`<button class="${tab===t[0]?"on":""}" onclick="go('${t[0]}')">${t[1]}</button>`).join("");
 ({home:vHome,gacha:vGacha,deck:vDeck,game:vGame,season:vSeason,shop:vShop,account:vAccount}[tab])()}
function go(t){tab=t;render()}
function modal(html){$("#modalBox").innerHTML=html;$("#modal").style.display="flex"} function closeModal(){$("#modal").style.display="none"}
$("#modal").onclick=e=>{if(e.target.id==="modal")closeModal()};
function vHome(){const next=TEAMS[(S.season.game-1)%12];$("#app").innerHTML=`<div class="panel"><div class="big">내 팀 ${S.season.w}승 ${S.season.l}패 ${S.season.d}무</div>
<p class="muted">보유 카드 ${Object.keys(S.cards).length}종 · 다음 상대 ${next.name} · 시즌 ${S.season.game}경기째</p>
<div class="row"><button class="gold" onclick="go('game')">경기 시작</button><button onclick="go('gacha')">카드 뽑기</button><button onclick="autoDeck();go('deck')">자동 덱 짜기</button></div>
<p class="muted">12구단 대표 선수 카드(실사진 없음, 이름·팀·포지션·능력치). 로그인하면 카드·덱·재화·시즌이 서버에 플레이어별로 저장돼요. 서버가 없으면 이 기기에 저장돼요.</p></div>
<div class="panel"><b>내 라인업</b><div class="grid">${SLOTS.map(s=>S.deck[s]?cardHTML(S.deck[s],`<div class="small">슬롯 ${s}</div>`):`<div class="card"><b>${s}</b><div class="small">비어 있음</div></div>`).join("")}</div></div>`}
function rollOne(){let r=Math.random()*100,g="N";for(const [name,p] of ODDS){if(r<p){g=name;break}r-=p}
 if(S.pity>=29)g="SSR";const pool=Object.values(PLAYERS).filter(p=>p.grade===g);const p=pool[Math.floor(Math.random()*pool.length)];
 S.pity=g==="SSR"?0:S.pity+1;return p.id}
async function draw(n){const cost=n===1?60:540;if(S.gems<cost)return alert("보석이 부족해요. 상점/광고에서 충전하세요(테스트).");
 let got=[];try{if(token&&serverOk){const j=await api("/api/gacha","POST",{count:n});S=j.state;got=j.got}else throw 0}
 catch(e){if(token&&serverOk)return alert(e.message);S.gems-=cost;for(let i=0;i<n;i++){const id=rollOne();got.push(id);S.cards[id]=S.cards[id]||{n:0,lv:0};S.cards[id].n++}}
 save();modal(`<h3>뽑기 결과</h3><div class="grid">${got.map(id=>cardHTML(id)).join("")}</div><p><button class="gold" onclick="closeModal();render()">확인</button></p>`);render()}
function vGacha(){$("#app").innerHTML=`<div class="panel"><div class="big">카드 뽑기</div>
<p class="muted">확률: SSR 5% · SR 20% · R 45% · N 30% / 30회 천장 SSR 보장 (현재 ${S.pity}/30) / 10연차 SR 이상 1장 보장(서버·로컬 공통 규칙은 천장만 적용)</p>
<div class="row"><button class="gold" onclick="draw(1)">1회 💎60</button><button class="gold" onclick="draw(10)">10회 💎540</button></div>
<p class="muted">${token&&serverOk?"서버가 확률·재화를 관리합니다.":"로컬 모드: 이 기기에서 추첨합니다."}</p></div>
<div class="panel"><b>보유 카드 ${Object.keys(S.cards).length}종</b> <span class="muted">중복 카드는 강화 재료로 써요.</span>
<div class="grid">${Object.keys(S.cards).sort((a,b)=>eff(b,lv(b)).ovr-eff(a,lv(a)).ovr).map(id=>cardHTML(id,`<div class="row"><button onclick="enhance('${id}')">강화(중복1+🪙500)</button></div>`)).join("")}</div></div>`}
function enhance(id){const c=S.cards[id];if(!c||c.n<2)return alert("중복 카드가 필요해요");if(S.coins<500)return alert("코인이 부족해요");
 if(c.lv>=5)return alert("최대 +5예요");c.n--;c.lv++;S.coins-=500;save();render();alert(PLAYERS[id].name+" +"+c.lv+" 강화! 능력치 +2")}
function autoDeck(){const used=new Set();SLOTS.forEach(s=>{const pool=Object.keys(S.cards).filter(id=>!used.has(id)&&(PLAYERS[id].pos===s||(s!=="P"&&PLAYERS[id].pos!=="P")))
 .sort((a,b)=>(PLAYERS[b].pos===s)-(PLAYERS[a].pos===s)||eff(b,lv(b)).ovr-eff(a,lv(a)).ovr);if(pool[0]){S.deck[s]=pool[0];used.add(pool[0])}});save()}
function vDeck(){if(!Object.keys(S.deck).length)autoDeck();
 $("#app").innerHTML=`<div class="panel"><div class="big">덱 / 라인업</div><p class="muted">슬롯을 누른 뒤 아래 카드를 누르면 교체돼요. 포지션이 다르면 수비 -5 페널티.</p>
 <div class="row"><button class="gold" onclick="autoDeck();render()">자동 편성(최고 능력치)</button></div>
 <div class="grid">${SLOTS.map(s=>`<div onclick="selSlot='${s}';render()" style="cursor:pointer;${selSlot===s?"outline:3px solid #ffd34d;border-radius:14px":""}">${S.deck[s]?cardHTML(S.deck[s],`<div class="small">슬롯 ${s} · 타순 ${SLOTS.indexOf(s)}</div>`):`<div class="card"><b>${s}</b></div>`}</div>`).join("")}</div></div>
 <div class="panel"><b>보유 카드</b> ${selSlot?`<span class="muted">${selSlot} 슬롯에 넣을 카드 선택</span>`:""}
 <div class="grid">${Object.keys(S.cards).sort((a,b)=>eff(b,lv(b)).ovr-eff(a,lv(a)).ovr).map(id=>`<div onclick="pickCard('${id}')" style="cursor:pointer">${cardHTML(id)}</div>`).join("")}</div></div>`}
function pickCard(id){if(!selSlot)return alert("먼저 위 슬롯을 선택하세요");for(const s of SLOTS)if(S.deck[s]===id)delete S.deck[s];S.deck[selSlot]=id;selSlot=null;save();render()}
// ===== 경기 엔진 =====
function aiLineup(team){const ids=Object.keys(PLAYERS).filter(id=>PLAYERS[id].team===team.id);const deck={},used=new Set();
 SLOTS.forEach(s=>{const p=ids.filter(id=>!used.has(id)&&PLAYERS[id].pos===s).sort((a,b)=>PLAYERS[b].ovr-PLAYERS[a].ovr)[0]||ids.find(id=>!used.has(id));deck[s]=p;used.add(p)});
 return deck}
function mkSide(name,deck,isUser){const order=SLOTS.slice(1).map(s=>deck[s]);return {name,deck,order,idx:0,score:0,hits:0,err:0,
 pitcher:deck.P,pitchCount:0,usedPitchers:new Set([deck.P]),isUser,ipOuts:0,reliefOuts:{},starter:deck.P}}
function newMatch(oppId){if(!Object.keys(S.deck).length)autoDeck();const opp=TEAMS.find(t=>t.id===oppId)||TEAMS[(S.season.game-1)%12];
 match={inning:1,half:"top",outs:0,bases:[null,null,null],balls:0,strikes:0,log:[],over:false,bunt:false,
  user:mkSide("내 팀",{...S.deck},true),opp:mkSide(opp.name,aiLineup(opp),false),oppId:opp.id,line:{user:[],opp:[]},cur:{user:0,opp:0}};
 log(`⚾ 경기 시작! 내 팀(선공) vs ${opp.name}`);return match}
function batSide(){return match.half==="top"?match.user:match.opp} function defSide(){return match.half==="top"?match.opp:match.user}
function curBatter(){const s=batSide();return s.order[s.idx%9]} function curPitcher(){return defSide().pitcher}
function pEff(id){const side=defSide();return eff(id,side.isUser?lv(id):0)} function bEff(id){const side=batSide();return eff(id,side.isUser?lv(id):0)}
function log(t){match.log.unshift(t);const el=$("#log");if(el)el.innerHTML=match.log.map(esc).join("<br>")}
function stat(id){S.stats[id]=S.stats[id]||{pa:0,ab:0,h:0,hr:0,rbi:0,bb:0,k:0,sb:0,ipOuts:0,er:0,kp:0,w:0,l:0,sv:0};return S.stats[id]}
function fatigue(){const p=pEff(curPitcher());return Math.max(0,(defSide().pitchCount-(60+p.sta))/100)}
// 투구 1개
function pitch(){if(!match||match.over)return;const b=bEff(curBatter()),p=pEff(curPitcher());defSide().pitchCount++;
 if(match.bunt){match.bunt=false;return buntPlay(b,p)}
 const diff=(b.bat-p.pit)/100+fatigue()*.5;let r=Math.random();
 const pBall=.34-p.ctl/500, pStrike=.42+ (p.pit-b.bat)/400;
 if(r<pBall){match.balls++;log(`볼 (${match.balls}-${match.strikes}) ${b.name}`);if(match.balls>=4)return endPA("bb")}
 else if(r<pBall+pStrike){const foul=Math.random()<.38;if(foul&&match.strikes<2){match.strikes++;log(`파울 (${match.balls}-${match.strikes})`)}
   else if(foul){log(`파울 (카운트 유지 ${match.balls}-${match.strikes})`)}
   else{match.strikes++;log(`${Math.random()<.5?"헛스윙":"루킹"} 스트라이크 (${match.balls}-${match.strikes})`);
     if(match.strikes>=3)return endPA("k")}}
 else return inPlay(b,p,diff);
 renderGame()}
function buntPlay(b,p){const r=Math.random();if(r<.62&&match.bases.some(Boolean)){log(`번트 성공! ${b.name} 희생번트`);
  advance(1,true);match.outs++;recordPA("out");nextBatter()}else if(r<.8){log(`번트 안타! ${b.name}`);hitAdvance(1,b);recordPA("h",1);nextBatter()}
 else{log(`번트 실패, 아웃`);match.outs++;recordPA("out");nextBatter()}afterOuts()}
function inPlay(b,p,diff){let r=Math.random();const hr=.035+b.pow/2500+diff*.12, hit=.24+diff*.35;
 if(r<hr)return endPA("hr");r-=hr;if(r<hit*.18)return endPA("2b");r-=hit*.18;if(r<hit*.04)return endPA("3b");r-=hit*.04;
 if(r<hit*.78)return endPA("1b");if(r<hit*.84)return endPA("err");
 // 아웃: 병살/희생플라이
 if(match.bases[0]&&match.outs<2&&Math.random()<.28)return endPA("dp");
 if(match.bases[2]&&match.outs<2&&Math.random()<.45)return endPA("sf");
 return endPA("out")}
function scoreRuns(n){if(n<=0)return;const s=batSide();s.score+=n;match.cur[s.isUser?"user":"opp"]+=n;
 if(s.isUser)stat(curBatter()).rbi+=n;log(`🏃 ${n}득점! ${match.user.score} - ${match.opp.score}`)}
function advance(n,sac){let runs=0;const nb=[null,null,null];
 for(let i=2;i>=0;i--){if(!match.bases[i])continue;const dest=i+n+(sac?0:(n===1&&i===1&&Math.random()<.45?1:0));
  if(dest>=3)runs++;else nb[dest]=match.bases[i]}
 match.bases=nb;scoreRuns(runs);return runs}
function hitAdvance(n,b){batSide().hits++;let runs=0;const nb=[null,null,null];
 for(let i=2;i>=0;i--){if(!match.bases[i])continue;let dest=i+n;if(n===1&&i===1&&Math.random()<.5)dest=3;if(n===1&&i===0)dest=2;
  if(dest>=3)runs++;else nb[dest]=match.bases[i]}
 if(n>=4)runs++;else nb[n-1]=curBatter();match.bases=nb;scoreRuns(runs)}
function recordPA(kind,bases){const s=batSide();if(!s.isUser)return;const st=stat(curBatter());st.pa++;
 if(kind!=="bb")st.ab++;if(["h","1b","2b","3b","hr"].includes(kind)){st.h++;if(kind==="hr")st.hr++}
 if(kind==="bb")st.bb++;if(kind==="k")st.k++;
 const d=defSide();if(d.isUser){const ps=stat(d.pitcher);if(kind==="k")ps.kp++}}
function endPA(kind){const b=bEff(curBatter());recordPA(kind);
 if(kind==="bb"){log(`볼넷 출루 ${b.name}`);let runs=0;if(match.bases[0]&&match.bases[1]&&match.bases[2])runs=1;
  if(match.bases[0]&&match.bases[1])match.bases[2]=match.bases[1];if(match.bases[0])match.bases[1]=match.bases[0];match.bases[0]=curBatter();scoreRuns(runs)}
 else if(kind==="k"){log(`삼진 아웃 ${b.name}`);match.outs++}
 else if(kind==="hr"){log(`💥 홈런!! ${b.name}`);hitAdvance(4,b)}
 else if(kind==="3b"){log(`3루타! ${b.name}`);hitAdvance(3,b)}
 else if(kind==="2b"){log(`2루타! ${b.name}`);hitAdvance(2,b)}
 else if(kind==="1b"){log(`안타 ${b.name}`);hitAdvance(1,b)}
 else if(kind==="err"){log(`수비 실책으로 출루 ${b.name}`);defSide().err++;hitAdvance(1,b);batSide().hits--}
 else if(kind==="dp"){log(`병살타! ${b.name}`);match.bases[0]=null;match.outs+=2}
 else if(kind==="sf"){log(`희생플라이 ${b.name}`);match.bases[2]=null;scoreRuns(1);match.outs++}
 else{log(`${["땅볼","뜬공","라인드라이브"][Math.floor(Math.random()*3)]} 아웃 ${b.name}`);match.outs++}
 nextBatter();afterOuts()}
function nextBatter(){batSide().idx++;match.balls=0;match.strikes=0}
function afterOuts(){if(checkEnd())return renderGame();
 if(match.outs>=3){const s=batSide();match.line[s.isUser?"user":"opp"].push(match.cur[s.isUser?"user":"opp"]);
  match.cur={user:0,opp:0};log(`--- ${match.inning}회${match.half==="top"?"초":"말"} 종료 (${match.user.score}-${match.opp.score}) ---`);
  // 투수 이닝 기록
  const d=defSide();d.ipOuts+=3;if(d.isUser){stat(d.pitcher).ipOuts+=3;d.reliefOuts[d.pitcher]=(d.reliefOuts[d.pitcher]||0)+3}
  match.outs=0;match.bases=[null,null,null];match.balls=match.strikes=0;
  if(match.half==="top")match.half="bottom";else{match.half="top";match.inning++}
  aiPitchChange()}
 renderGame()}
function checkEnd(){const u=match.user.score,o=match.opp.score;
 if(match.inning>=9&&match.half==="bottom"&&u<o){finish();return true}
 if(match.inning>9&&match.half==="top"&&u!==o){finish();return true}
 if(match.inning>=12&&match.half==="bottom"){finish();return true}
 return false}
function aiPitchChange(){const d=defSide();if(d.isUser)return;if(d.pitchCount>95||(match.inning>=8&&d.pitcher===d.starter)){
 const pool=Object.keys(PLAYERS).filter(id=>PLAYERS[id].team===match.oppId&&PLAYERS[id].pos==="P"&&!d.usedPitchers.has(id));
 if(pool.length){d.pitcher=pool[0];d.usedPitchers.add(pool[0]);d.pitchCount=0;log(`🔄 상대 투수 교체: ${PLAYERS[pool[0]].name}`)}}}
function steal(){const i=match.bases[0]?0:match.bases[1]?1:-1;if(i<0||match.bases[i+1])return alert("도루할 주자가 없어요");
 const runner=match.bases[i],sp=eff(runner,batSide().isUser?lv(runner):0).spd;
 if(Math.random()<.55+sp/250){match.bases[i+1]=runner;match.bases[i]=null;log(`🏃 도루 성공! ${PLAYERS[runner].name}`);if(batSide().isUser)stat(runner).sb++}
 else{match.bases[i]=null;match.outs++;log(`도루 실패! ${PLAYERS[runner].name} 아웃`);afterOuts();return}renderGame()}
function changePitcher(id){const d=defSide();if(!d.isUser)return alert("수비 이닝 전에 교체하세요");
 if(d.usedPitchers.has(id))return alert("이미 등판한 투수예요");d.pitcher=id;d.usedPitchers.add(id);d.pitchCount=0;
 log(`🔄 투수 교체: ${PLAYERS[id].name}`);renderGame()}
function pinchHit(id){const s=batSide();if(!s.isUser)return;const i=s.idx%9;log(`🔄 대타 ${PLAYERS[id].name} (교체: ${PLAYERS[s.order[i]].name})`);
 s.order[i]=id;match.balls=match.strikes=0;renderGame()}
function simPA(){let guard=0;const idx=batSide().idx,half=match.half,inn=match.inning;
 while(!match.over&&guard++<30){pitch();if(batSide().idx!==idx||match.half!==half||match.inning!==inn)break}}
function simHalf(){const half=match.half,inn=match.inning;let g=0;
 while(!match.over&&match.half===half&&match.inning===inn&&g++<60)simPA();renderGame()}
function simAll(){let g=0;while(match&&!match.over&&g++<200)simHalf();renderGame()}
function finish(){match.over=true;const u=match.user.score,o=match.opp.score;
 const res=u>o?"승리":u<o?"패배":"무승부";log(`🏁 경기 종료 ${u}-${o} ${res}`);
 // 승/패/세이브
 const up=match.user.pitcher,starter=match.user.starter;
 if(u>o){stat(match.user.ipOuts>=15?starter:up).w++;if(up!==starter&&o>=u-3)stat(up).sv++}
 if(u<o)stat(starter).l++;
 S.season.game++;if(u>o)S.season.w++;else if(u<o)S.season.l++;else S.season.d++;
 const T=S.season.table;T[match.oppId]=T[match.oppId]||{w:0,l:0,d:0};
 if(u>o)T[match.oppId].l++;else if(u<o)T[match.oppId].w++;else T[match.oppId].d++;
 // 다른 경기 시뮬레이션으로 순위 변동
 const others=TEAMS.filter(t=>t.id!==match.oppId).sort(()=>Math.random()-.5);
 for(let i=0;i+1<others.length;i+=2){const a=others[i],b=others[i+1];
  const sa=TEAMS.indexOf(a),sb=TEAMS.indexOf(b);const win=Math.random()<.5?a:b,lose=win===a?b:a;
  T[win.id].w++;T[lose.id].l++}
 const reward=u>o?800:u<o?300:500;S.coins+=reward;if(u>o)S.gems+=20;
 log(`보상 🪙${reward}${u>o?" 💎20":""}`);save();
 if(token&&serverOk)api("/api/reward","POST",{coins:0,gems:0}).catch(()=>{});
 modal(`<h3>경기 종료 ${u} - ${o} ${res}</h3><p>보상 🪙${reward}${u>o?" · 💎20":""}</p><button class="gold" onclick="closeModal();go('season')">시즌 순위 보기</button>`)}
// ===== 화면 =====
function scoreboard(){const n=Math.max(9,match.line.user.length,match.line.opp.length);
 const row=(label,arr,side)=>`<tr><td>${label}</td>${Array.from({length:n},(_,i)=>`<td>${arr[i]!==undefined?arr[i]:(match.inning===i+1&&!match.over?match.cur[side]:"-")}</td>`).join("")}<td class="rhe">${side==="user"?match.user.score:match.opp.score}</td><td class="rhe">${side==="user"?match.user.hits:match.opp.hits}</td><td class="rhe">${side==="user"?match.user.err:match.opp.err}</td></tr>`;
 return `<table class="board"><tr><th>팀</th>${Array.from({length:n},(_,i)=>`<th>${i+1}</th>`).join("")}<th>R</th><th>H</th><th>E</th></tr>
 ${row("내 팀",match.line.user,"user")}${row(esc(match.opp.name),match.line.opp,"opp")}</table>`}
function vGame(){if(!match)newMatch();const b=curBatter(),p=curPitcher(),bat=batSide(),def=defSide();
 const bench=Object.keys(S.cards).filter(id=>PLAYERS[id].pos!=="P"&&!match.user.order.includes(id));
 const relievers=Object.keys(S.cards).filter(id=>PLAYERS[id].pos==="P"&&!match.user.usedPitchers.has(id));
 const defPos=Object.entries(def.deck).filter(([s])=>s!=="DH").map(([s,id])=>`${s} ${PLAYERS[id].name}`).join(" · ");
 $("#app").innerHTML=`<div class="panel"><div class="row"><b class="big">${match.inning}회${match.half==="top"?"초":"말"} · ${match.outs}아웃</b>
 <span class="pill">카운트 <span class="count">${[0,1,2,3].map(i=>`<i class="dot ${i<match.balls?"b":""}"></i>`).join("")}</span> ${match.balls}B <span class="count">${[0,1,2].map(i=>`<i class="dot ${i<match.strikes?"s":""}"></i>`).join("")}</span> ${match.strikes}S · 아웃 <span class="count">${[0,1,2].map(i=>`<i class="dot ${i<match.outs?"o":""}"></i>`).join("")}</span></span><span class="pill">타자 ${esc(PLAYERS[b].name)} (${PLAYERS[b].pos})</span>
 <span class="pill">투수 ${esc(PLAYERS[p].name)} ${def.pitchCount}구</span></div>${scoreboard()}
 <div class="diamond">
  <div class="base ${match.bases[1]?"occ":""}" id="b2">2루<br>${match.bases[1]?esc(PLAYERS[match.bases[1]].name):""}</div>
  <div class="base ${match.bases[2]?"occ":""}" id="b3">3루<br>${match.bases[2]?esc(PLAYERS[match.bases[2]].name):""}</div>
  <div class="base ${match.bases[0]?"occ":""}" id="b1">1루<br>${match.bases[0]?esc(PLAYERS[match.bases[0]].name):""}</div>
  <div class="base" id="mound">투수<br>${esc(PLAYERS[p].name)}</div><div class="base" id="home">홈 · 포수 ${esc(PLAYERS[def.deck.C].name)}</div>
  <span class="defpos" style="left:18%;top:55%">SS</span><span class="defpos" style="right:18%;top:55%">2B</span>
  <span class="defpos" style="left:6%;top:22%">LF</span><span class="defpos" style="left:47%;top:6%">CF</span><span class="defpos" style="right:6%;top:22%">RF</span>
  <span class="defpos" style="left:16%;bottom:18%">3B</span><span class="defpos" style="right:16%;bottom:18%">1B</span></div>
 <p class="muted">수비 포지션: ${esc(defPos)}</p>
 ${match.over?`<div class="row"><button class="gold" onclick="match=null;render()">다음 경기</button></div>`:
 `<div class="row"><button class="gold" onclick="pitch()">투구 1개</button><button onclick="simPA()">타석 끝까지</button>
 <button onclick="simHalf()">이닝 진행</button><button onclick="simAll()">경기 끝까지</button>
 ${bat.isUser?`<button class="ghost" onclick="match.bunt=true;pitch()">번트</button><button class="ghost" onclick="steal()">도루 시도</button>`:""}
 </div>
 <div class="row" style="margin-top:8px">
 ${bat.isUser&&bench.length?`<select id="ph">${bench.map(id=>`<option value="${id}">대타: ${esc(PLAYERS[id].name)} ${PLAYERS[id].pos} ${eff(id,lv(id)).ovr}</option>`).join("")}</select><button class="ghost" onclick="pinchHit(document.getElementById('ph').value)">대타 투입</button>`:""}
 ${def.isUser&&relievers.length?`<select id="rp">${relievers.map(id=>`<option value="${id}">교체 투수: ${esc(PLAYERS[id].name)} ${eff(id,lv(id)).ovr}</option>`).join("")}</select><button class="ghost" onclick="changePitcher(document.getElementById('rp').value)">투수 교체</button>`:""}
 </div>`}
 <div class="row" style="margin-top:8px"><select id="oppSel">${TEAMS.map(t=>`<option value="${t.id}" ${t.id===match.oppId?"selected":""}>${t.name}</option>`).join("")}</select>
 <button class="ghost" onclick="newMatch(document.getElementById('oppSel').value);renderGame()">상대 바꿔 새 경기</button></div></div>
 <div class="panel"><b>경기 기록</b><div id="log">${match.log.map(esc).join("<br>")}</div></div>
 <div class="panel"><b>내 선수 누적 스탯</b>${statsTable()}</div>`}
function renderGame(){if(tab==="game")vGame();renderHead()}
function statsTable(){const rows=Object.entries(S.stats).filter(([,s])=>s.pa||s.ipOuts).sort((a,b)=>b[1].pa-a[1].pa).slice(0,20);
 if(!rows.length)return `<p class="muted">아직 기록이 없어요.</p>`;
 return `<table class="board"><tr><th>선수</th><th>타율</th><th>안타</th><th>홈런</th><th>타점</th><th>도루</th><th>이닝</th><th>탈삼진</th><th>승</th><th>패</th><th>세이브</th></tr>
 ${rows.map(([id,s])=>`<tr><td>${esc(PLAYERS[id].name)}</td><td>${s.ab?(s.h/s.ab).toFixed(3).slice(1):"-"}</td><td>${s.h}</td><td>${s.hr}</td><td>${s.rbi}</td><td>${s.sb}</td><td>${Math.floor(s.ipOuts/3)}.${s.ipOuts%3}</td><td>${s.kp}</td><td>${s.w}</td><td>${s.l}</td><td>${s.sv}</td></tr>`).join("")}</table>`}
function vSeason(){const rows=[{name:"내 팀 ⭐",w:S.season.w,l:S.season.l,d:S.season.d},
 ...TEAMS.map(t=>({name:t.name,...(S.season.table[t.id]||{w:0,l:0,d:0})}))].sort((a,b)=>b.w-a.w||a.l-b.l);
 $("#app").innerHTML=`<div class="panel"><div class="big">시즌 순위</div><p class="muted">${S.season.game}경기째 · 내 경기 후 다른 구단 경기도 시뮬레이션돼 순위가 바뀌어요.</p>
 <table><tr><th>순위/팀</th><th>승</th><th>패</th><th>무</th><th>승률</th></tr>
 ${rows.map((r,i)=>`<tr><td>${i+1}. ${esc(r.name)}</td><td>${r.w}</td><td>${r.l}</td><td>${r.d}</td><td>${r.w+r.l?(r.w/(r.w+r.l)).toFixed(3).slice(1):"-"}</td></tr>`).join("")}</table>
 <p><button class="ghost" onclick="if(confirm('시즌을 초기화할까요? 카드·재화는 유지돼요')){const t={};TEAMS.forEach(x=>t[x.id]={w:0,l:0,d:0});S.season={game:1,w:0,l:0,d:0,table:t};save();render()}">시즌 초기화</button></p></div>
 <div class="panel"><b>선수 누적 스탯</b>${statsTable()}</div>`}
const PRODUCTS=[["gems_60","보석 60개","₩1,100",60],["gems_330","보석 330개","₩5,500",330],["gems_760","보석 760개","₩11,000",760],["starter","스타터 패키지 (보석 600+코인 10000)","₩3,300",600]];
async function buy(pid){const p=PRODUCTS.find(x=>x[0]===pid);
 if(!confirm(`[테스트 결제] ${p[1]} ${p[2]}\n실제 결제는 연동 전입니다. 테스트로 지급할까요?`))return;
 try{if(token&&serverOk){const j=await api("/api/shop","POST",{product:pid});S=j.state}else throw 0}
 catch(e){if(token&&serverOk)return alert(e.message);S.gems+=p[3];if(pid==="starter")S.coins+=10000}
 save();render();alert("테스트 지급 완료")}
function watchAd(){let sec=5;modal(`<h3>📺 테스트 광고</h3><p class="muted">실제 광고 SDK 연동 전 테스트 광고입니다.</p><div class="big" id="adSec">${sec}초</div>`);
 const iv=setInterval(async()=>{sec--;const el=$("#adSec");if(el)el.textContent=sec+"초";
  if(sec<=0){clearInterval(iv);try{if(token&&serverOk){const j=await api("/api/ad","POST",{});S=j.state}else throw 0}
   catch(e){if(!(token&&serverOk))S.gems+=30}
   save();modal(`<h3>광고 보상 💎30</h3><button class="gold" onclick="closeModal();render()">받기</button>`)}},1000)}
function vShop(){$("#app").innerHTML=`<div class="panel"><div class="big">상점 (앱 내 과금)</div>
<p class="muted">⚠️ 테스트 결제입니다. 실제 스토어 결제(Google Play Billing) 연동 전 단계로, 돈이 빠져나가지 않아요.</p>
<div class="grid">${PRODUCTS.map(p=>`<div class="card" style="--c:#7c3aed"><b>${p[1]}</b><div class="big">${p[2]}</div><button class="gold" onclick="buy('${p[0]}')">구매(테스트)</button></div>`).join("")}</div></div>
<div class="panel"><div class="big">광고 보상</div><p class="muted">⚠️ 테스트 광고입니다. 실제 광고 SDK(AdMob 등) 연동 전 단계예요. 5초 시청 시 💎30.</p>
<button class="gold" onclick="watchAd()">광고 보고 💎30 받기</button></div>`}
function vAccount(){$("#app").innerHTML=`<div class="panel"><div class="big">계정</div>
${userName?`<p>로그인 중: <b>${esc(userName)}</b> ${serverOk?"(서버 저장)":""}</p><button onclick="logout()">로그아웃</button>`:
`<p class="muted">가입/로그인하면 카드·덱·재화·시즌 기록이 서버에 플레이어별로 따로 저장돼요. 비밀번호는 해시로 저장됩니다. ${serverOk?"":"(지금은 서버가 없어 로컬 모드예요)"}</p>
<div class="row"><input id="uid" placeholder="아이디"><input id="upw" type="password" placeholder="비밀번호">
<button class="gold" onclick="auth('login')">로그인</button><button onclick="auth('register')">가입</button></div>`}
<p class="muted">게스트로도 바로 플레이할 수 있어요(로컬 저장).</p></div>`}
async function auth(kind){const username=$("#uid").value.trim(),password=$("#upw").value;
 if(!serverOk)return alert("서버가 연결되지 않았어요. Render 배포 후 로그인할 수 있어요.");
 try{const j=await api("/api/"+kind,"POST",{username,password,state:kind==="register"?S:undefined});
  token=j.token;userName=j.username;S=j.state;localStorage.setItem("bb_token",token);localStorage.setItem("bb_user",userName);
  localStorage.setItem("bb_state",JSON.stringify(S));alert(kind==="register"?"가입 완료! 현재 덱이 계정에 저장됐어요":"로그인 완료!");go("home")}
 catch(e){alert(e.message)}}
function logout(){token="";userName="";localStorage.removeItem("bb_token");localStorage.removeItem("bb_user");render()}
if(typeof window!=="undefined"){window.BB={newMatch,simAll,TEAMS,PLAYERS,get match(){return match},get S(){return S}}}
if(document.getElementById("app")){if(!Object.keys(S.deck).length)autoDeck();render();checkServer()}
