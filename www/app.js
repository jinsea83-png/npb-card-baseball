"use strict";
/* ===== STADIUM NIGHT CARD BASEBALL — client app ===== */
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const API=(location.protocol.startsWith("http")?location.origin:"");
const PITY_MAX=30, AD_DAILY_LIMIT=5;
const SLOT_ORDER=["P","C","1B","2B","3B","SS","LF","CF","RF","DH"];
const SLOT_POS={LF:[130,78],CF:[420,22],RF:[710,78],SS:[282,218],"2B":[558,218],"3B":[96,320],"1B":[744,320],P:[420,330],C:[420,466],DH:[24,458]};
const PRODUCTS=[
  {id:"gems_60",name:"보석 60개",price:1100,gems:60,icon:"gem"},
  {id:"gems_330",name:"보석 330개",price:5500,gems:330,icon:"gem"},
  {id:"gems_760",name:"보석 760개",price:11000,gems:760,icon:"gem"},
  {id:"starter",name:"스타터 패키지",price:3300,gems:600,coins:10000,icon:"chest",limit:true}
];
const SCREEN_TITLE={gacha:"카드 뽑기",deck:"덱 / 라인업",game:"경기",hub:"시즌 · 상점",pvp:"대전 (PvP)",ranking:"랭킹"};

let token=localStorage.getItem("bb_token")||"", userName=localStorage.getItem("bb_user")||"";
let serverOk=false, tab="home", hubFocus="season", hubSeasonTab="rank", match=null, selSlot=null;
let fastSim=false, titleEntered=false, modalOpen=false, toastTimer=null, adRingTimer=null, revealTimer=null;
let resultReturn=null, resultState=null, settingsView="main", drawing=false;
let rankingTab="all", missionTab="d", mailView=null, pvpOpps=null, pvpExclude=[];
let bgmEl=null, bgmKey=null, bgmFade=null, bgmSwitchSeq=0, bgmUnlocked=false, bgmLifePaused=(typeof document!=="undefined"&&document.hidden);
/* v1.2.0: 구장·타격 실악기/어쿠스틱 SFX (HTMLAudioElement, 오실레이터 0건) + 한계돌파/합성/스킬칩/라인업 상수 */
let sfxLog=[], _sfxPool={}, fxTimer=null;
const SFX_BASE="sfx/";
const SFX_DEFS={
  bat_line:{file:"bat_line.mp3",vol:.85}, bat_extra:{file:"bat_extra.mp3",vol:.9}, bat_homerun:{file:"bat_homerun.mp3",vol:1},
  mitt:{file:"mitt.mp3",vol:.7}, strike:{file:"strike.mp3",vol:.8}, foul:{file:"foul.mp3",vol:.55},
  crowd_cheer:{file:"crowd_cheer.mp3",vol:.5}, crowd_big:{file:"crowd_big.mp3",vol:.62},
  homerun_jingle:{file:"homerun_jingle.mp3",vol:.72}, levelup_jingle:{file:"levelup_jingle.mp3",vol:.7}
};
const LB_MAX=5, LB_COSTS=[null,{dup:2,coins:800},{dup:3,coins:1500},{dup:4,coins:2500},{dup:5,coins:4000},{dup:6,coins:6000}];
const SYNTH_DUP=2, SYNTH_COINS=800, BULLPEN_MAX=5;
let lineupTab="bench";

/* ===== state ===== */
function todayKey(){return new Date(Date.now()+9*3600*1000).toISOString().slice(0,10)}
function weekKeyOf(){const t=new Date(Date.now()+9*3600*1000);const day=(t.getUTCDay()+6)%7;const thu=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth(),t.getUTCDate()-day+3));const yr=thu.getUTCFullYear();const wk=Math.floor((thu-Date.UTC(yr,0,4))/86400000/7)+1;return yr+"-W"+String(wk).padStart(2,"0")}
function defPvp(){return {rp:1000,w:0,l:0,d:0,streak:0,bestStreak:0,day:todayKey(),dailyCount:0,weekKey:weekKeyOf(),weekRp:1000,weekW:0,weekL:0,claimed:{}}}
function defAtt(){return {lastKey:"",day:0,total:0}}
function defMissions(){return {day:todayKey(),week:weekKeyOf(),d:{},w:{},cd:[],cw:[]}}
function defMailbox(){const d=todayKey();return [
  {id:"m_welcome",tag:"시스템",title:"v1.1 업데이트 기념 보상",body:"스타디움 나이트 카드 베이스볼 v1.1 업데이트를 기념해 보석 100개와 코인 3,000을 드려요.\n\n새로 열린 대전(PvP) 랭킹전과 주간/전체 랭킹, 7일 출석, 일일·주간 미션을 함께 즐겨 주세요!",coins:3000,gems:100,read:false,claimed:false,date:d},
  {id:"m_season",tag:"시즌",title:"시즌 1 개막 지원금",body:"새 시즌 개막을 축하해 코인 2,000을 지원해 드려요.",coins:2000,gems:0,read:false,claimed:false,date:d},
  {id:"m_pvp",tag:"안내",title:"대전(PvP) 랭킹전 오픈 안내",body:"가상의 매니저 32명과 겨루는 연습용 대전 랭킹전이 열렸어요.\n\n· 상대 매니저의 실제 라인업과 9이닝 경기를 치러요.\n· 승리하면 RP가 오르고, 패배하면 RP가 내려가요.\n· 주간 랭킹은 매주 월요일, 전체 랭킹은 누적 RP 기준이에요.\n· RP가 티어 기준에 도달하면 티어 보상을 받을 수 있어요.",coins:0,gems:0,read:false,claimed:false,date:d}
]}
function starter(){const ids=Object.keys(PLAYERS);const cards={};
  SLOT_ORDER.forEach(s=>{const pool=ids.filter(id=>PLAYERS[id].pos===s);const id=pool[Math.floor(Math.random()*pool.length)];cards[id]={n:1,lv:0}});
  ids.filter(id=>PLAYERS[id].pos==="P"&&!cards[id]).sort(()=>Math.random()-.5).slice(0,4).forEach(id=>cards[id]={n:1,lv:0});
  ids.filter(id=>PLAYERS[id].pos!=="P"&&!cards[id]).sort(()=>Math.random()-.5).slice(0,3).forEach(id=>cards[id]={n:1,lv:0});
  const table={};TEAMS.forEach(t=>table[t.id]={w:0,l:0,d:0});
  return {coins:5000,gems:600,cards,deck:{},season:{game:1,w:0,l:0,d:0,table},stats:{},pity:0,
    adDate:todayKey(),adCount:0,starterUsed:false,settings:{bgm:true,sfx:true,bgmSet:false,sfxSet:false,speed:"normal"},
    pvp:defPvp(),att:defAtt(),missions:defMissions(),mailbox:defMailbox(),
    chips:{contact:1,velocity:1},batting:SLOT_ORDER.slice(1),bullpen:[],schema:2}}
function normalize(st){
  if(!st||typeof st!=="object"||!st.season||!st.cards) st=starter();
  if(!st.stats)st.stats={}; if(!st.deck)st.deck={};
  st.coins=Number(st.coins)||0; st.gems=Number(st.gems)||0; st.pity=Number(st.pity)||0;
  if(typeof st.adCount!=="number")st.adCount=0;
  if(typeof st.starterUsed!=="boolean")st.starterUsed=false;
  if(!st.settings||typeof st.settings!=="object")st.settings={};
  if(typeof st.settings.sfx!=="boolean")st.settings.sfx=false;
  /* BGM은 기본 켜짐. 사용자가 설정에서 직접 끈 적(bgmSet)이 있을 때만 저장값을 따른다. */
  if(!st.settings.bgmSet){st.settings.bgm=true;st.settings.bgmSet=false}
  else if(typeof st.settings.bgm!=="boolean")st.settings.bgm=true;
  if(st.adDate!==todayKey()){st.adDate=todayKey();st.adCount=0}
  if(typeof st.settings.speed!=="string")st.settings.speed="normal";
  /* v1.1.0: PvP / 출석 / 미션 / 우편함 상태 마이그레이션 */
  if(!st.pvp||typeof st.pvp!=="object")st.pvp=defPvp();
  const pv=st.pvp;
  pv.rp=Number(pv.rp)||0;pv.w=Number(pv.w)||0;pv.l=Number(pv.l)||0;pv.d=Number(pv.d)||0;
  pv.streak=Number(pv.streak)||0;pv.bestStreak=Number(pv.bestStreak)||0;pv.dailyCount=Number(pv.dailyCount)||0;
  pv.weekRp=Number(pv.weekRp)||0;pv.weekW=Number(pv.weekW)||0;pv.weekL=Number(pv.weekL)||0;
  if(!pv.claimed||typeof pv.claimed!=="object")pv.claimed={};
  if(pv.day!==todayKey()){pv.day=todayKey();pv.dailyCount=0}
  if(pv.weekKey!==weekKeyOf()){pv.weekKey=weekKeyOf();pv.weekRp=1000;pv.weekW=0;pv.weekL=0}
  if(!st.att||typeof st.att!=="object")st.att=defAtt();
  st.att.day=Number(st.att.day)||0;st.att.total=Number(st.att.total)||0;if(typeof st.att.lastKey!=="string")st.att.lastKey="";
  if(!st.missions||typeof st.missions!=="object")st.missions=defMissions();
  const ms=st.missions;
  if(!ms.d||typeof ms.d!=="object")ms.d={};if(!ms.w||typeof ms.w!=="object")ms.w={};
  if(!Array.isArray(ms.cd))ms.cd=[];if(!Array.isArray(ms.cw))ms.cw=[];
  if(ms.day!==todayKey()){ms.day=todayKey();ms.d={};ms.cd=[]}
  if(ms.week!==weekKeyOf()){ms.week=weekKeyOf();ms.w={};ms.cw=[]}
  if(!Array.isArray(st.mailbox)||!st.mailbox.length)st.mailbox=defMailbox();
  st.mailbox=st.mailbox.filter(m=>m&&typeof m==="object").map(m=>({id:String(m.id||("m"+Math.random().toString(36).slice(2))),tag:m.tag||"시스템",title:m.title||"우편",body:m.body||"",coins:Number(m.coins)||0,gems:Number(m.gems)||0,read:!!m.read,claimed:!!m.claimed,date:m.date||todayKey()}));
  /* v1.2.0: 한계돌파(lb)·스킬칩(chips)·칩 보관함·타순·불펜·효과음 설정 — v1.1.1 기존 필드/값은 그대로 두고 신규 필드만 안전 기본값으로 채운다 */
  Object.keys(st.cards).forEach(id=>{const c=st.cards[id];if(!c||typeof c!=="object")return;
    if(typeof c.n!=="number")c.n=Number(c.n)||0;
    if(typeof c.lv!=="number")c.lv=Number(c.lv)||0;
    if(typeof c.lb!=="number"||!isFinite(c.lb))c.lb=0; c.lb=Math.max(0,Math.min(LB_MAX,Math.floor(c.lb)));
    if(!Array.isArray(c.chips))c.chips=[];
    c.chips=c.chips.filter(x=>typeof x==="string"&&!!CHIP_BY_ID[x]).slice(0,2);
  });
  if(!st.chips||typeof st.chips!=="object"||Array.isArray(st.chips))st.chips={};
  Object.keys(st.chips).forEach(k=>{if(!CHIP_BY_ID[k]){delete st.chips[k];return}st.chips[k]=Math.max(0,Math.floor(Number(st.chips[k])||0))});
  if(!Array.isArray(st.batting))st.batting=SLOT_ORDER.slice(1);
  else{st.batting=st.batting.filter((x,i,a)=>SLOT_ORDER.indexOf(x)>0&&a.indexOf(x)===i);SLOT_ORDER.slice(1).forEach(x=>{if(st.batting.indexOf(x)<0)st.batting.push(x)})}
  if(!Array.isArray(st.bullpen))st.bullpen=[];
  st.bullpen=st.bullpen.filter((x,i,a)=>typeof x==="string"&&st.cards[x]&&PLAYERS[x]&&PLAYERS[x].pos==="P"&&a.indexOf(x)===i).slice(0,BULLPEN_MAX);
  if(typeof st.settings.sfxSet!=="boolean")st.settings.sfxSet=false;
  if(typeof st.schema!=="number")st.schema=2;
  return st;
}
let S; try{S=normalize(JSON.parse(localStorage.getItem("bb_state"))||null)}catch(e){S=normalize(null)}

function owned(id){return S.cards[id]}
function lv(id){return S.cards[id]?S.cards[id].lv:0}
function lb(id){return (S.cards[id]&&S.cards[id].lb)||0}
function chipsOf(id){const c=S.cards[id];return c&&Array.isArray(c.chips)?c.chips:[]}
function skillSlots(id){return lb(id)>=1?2:1}
function sfxEnabled(){return !!(S&&S.settings&&(S.settings.sfxSet?!!S.settings.sfx:true))}
function platoonEdge(batterId,pitcherId){return handOf(batterId).h!==handOf(pitcherId).h?1:-1}
function chipFx(p){const f={clutch:false,closer:false,lefty:false,hr:0,k:0,fatigue:1,steal:0};
  ((p&&p.chips)||[]).forEach(cid=>{const k=CHIP_BY_ID[cid];if(!k)return;if(k.cond==="clutch")f.clutch=true;else if(k.cond==="closer")f.closer=true;else if(k.cond==="lefty")f.lefty=true;if(k.hr)f.hr+=k.hr;if(k.k)f.k+=k.k;if(k.fatigue)f.fatigue=k.fatigue;if(k.steal)f.steal+=k.steal});return f}
function teamOf(id){return TEAMS.find(t=>t.id===PLAYERS[id].team)}
/* 선수 144명 1:1 고유 얼굴: PLAYERS 순서 = 초상화 번호 1..144 (중복 0, 포지션별 전용 사진) */
const BUST_BY_ID={}; Object.keys(PLAYERS).forEach((id,i)=>{BUST_BY_ID[id]=i+1});
function bustRole(pos){return pos==="P"?"P":pos==="C"?"C":"F"}
function bustOf(id){return BUST_BY_ID[id]||1}
function icGen(name,cls){return `<span class="ic-gen ${name}${cls?" "+cls:""}"></span>`}
function ic(name,cls){return `<svg class="${cls||"ic"}" aria-hidden="true"><use href="#ic-${name}"/></svg>`}
function ic(name,cls){return `<svg class="${cls||"ic"}" aria-hidden="true"><use href="#ic-${name}"/></svg>`}
function emblem(tid){const t=TEAMS.find(x=>x.id===tid);return `<svg class="emblem" aria-hidden="true" style="color:${t?t.color:"#fff"}"><use href="#emblem-${tid}"/></svg>`}
function gradeColor(g){return {SSR:"#FFD34D",SR:"#C084FC",R:"#60A5FA",N:"#CBD5E1"}[g]||"#fff"}
function statsOf(p){return p.pos==="P"?[["구위",p.pit],["제구",p.ctl],["체력",p.sta]]:[["타격",p.bat],["파워",p.pow],["주력",p.spd],["수비",p.def]]}
/* v1.1.1: 프로스피A식 능력치 등급 문자 — S 90+ / A 80+ / B 70+ / C 70미만 */
function statRank(v){return v>=90?["s","S"]:v>=80?["a","A"]:v>=70?["b","B"]:["c","C"]}
function statRowsHTML(p){const stats=statsOf(p);return stats.map(s=>{const rk=statRank(s[1]);return `<div class="ds-stat t-${rk[0]}"><span>${s[0]}</span><div class="ds-bar"><i style="width:${Math.max(0,Math.min(100,s[1]))}%"></i></div><b>${s[1]}</b><em class="ds-tg">${rk[1]}</em></div>`}).join("")}
function save(){localStorage.setItem("bb_state",JSON.stringify(S));renderHead();if(token&&serverOk)api("/api/state","PUT",{state:S}).catch(()=>{})}
async function api(path,method,body){const r=await fetch(API+path,{method:method||"GET",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:body?JSON.stringify(body):undefined});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||("HTTP "+r.status));return j}

/* ===== toast / modal ===== */
function toast(msg){const el=$("#toast");if(!el)return;el.textContent=msg;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2400)}
function openModal(html,opts){opts=opts||{};const layer=$("#modalLayer"),box=$("#modalBox");
  layer.className="ds-modal"+(opts.sheet?" sheet":"")+(opts.cls?" "+opts.cls:"");
  box.className="ds-modal-box"+(opts.boxCls?" "+opts.boxCls:"");
  box.innerHTML=html;layer.hidden=false;modalOpen=true;layer.dataset.kind=opts.kind||"";
  box.scrollTop=0}
function openSheet(title,body){openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button><div class="sheet-title">${title}</div>${body}`,{sheet:true,kind:"sheet"})}
function closeModal(){if(adRingTimer){clearInterval(adRingTimer);adRingTimer=null}if(revealTimer){clearTimeout(revealTimer);revealTimer=null}
  resultReturn=null;const layer=$("#modalLayer");if(!layer)return;layer.hidden=true;layer.className="ds-modal";$("#modalBox").innerHTML="";modalOpen=false}
function closeModalKeepResult(){closeModal()}
$("#modalLayer").addEventListener("click",e=>{if(e.target.id==="modalLayer")closeModal()});

/* ===== card renderers ===== */
function fullCard(id,size,level){const p=(level===undefined)?eff(id):eff(id,level,0,[]),t=teamOf(id);
  const chipRow=(p.chips&&p.chips.length)?`<div class="ds-chiprow">${p.chips.map(cid=>{const k=CHIP_BY_ID[cid];return k?`<span class="ds-chip-mini">${k.name}</span>`:""}).join("")}</div>`:"";
  return `<div class="ds-card ${size||"full"} ${p.grade}" style="--tc:${t.color}">
    <div class="ds-stripe"></div>
    <div class="ds-body">
      <div class="ds-head"><span class="ds-grade">${p.grade}</span><div><div class="ds-ovr num">${p.ovr}</div><span class="ds-pos">${p.pos}</span></div></div>
      <div class="ds-art bust-${bustOf(id)}"></div>
      <div class="ds-name">${esc(p.name)}</div>
      <div class="ds-team">${emblem(t.id)}<span class="ds-team-name">${esc(t.name)}</span><span class="ds-lv">LV +${p.lv}${p.lb?` · LB +${p.lb}`:""}</span></div>
      ${chipRow}
      <div class="ds-stats">${statRowsHTML(p)}</div>
    </div>
  </div>`}
function tileCard(id){const p=eff(id,lv(id)),t=teamOf(id),c=S.cards[id]||{n:0,lv:0};
  return `<div class="ds-card tile ${p.grade}" style="--tc:${t.color}">
    <div class="tile-art bust-${bustOf(id)}"></div>
    <div class="tile-top"><span class="tile-grade">${p.grade}</span><span class="tile-ovr num">${p.ovr}</span></div>
    ${p.lb?`<span class="tile-lb">LB+${p.lb}</span>`:""}
    <div class="tile-pos">${p.pos}</div>
    <div class="tile-bottom"><div class="tile-name">${esc(p.name)}</div><div class="tile-sub">LV +${p.lv} · 보유 ${c.n}장</div></div>
  </div>`}
function slotCard(id){const p=eff(id,lv(id)),t=teamOf(id);
  return `<div class="ds-card slot ${p.grade}" style="--tc:${t.color}">
    <div class="slot-art bust-${bustOf(id)}"></div>
    <div class="slot-pos">${p.pos}</div><div class="slot-ovr num">${p.ovr}</div><div class="slot-grade">${p.grade}</div>
  </div>`}
function resultCard(id,isNew){const p=eff(id,lv(id)),t=teamOf(id);
  return `<div class="ds-card result ${p.grade}" style="--tc:${t.color}">
    <div class="res-art bust-${bustOf(id)}"></div>
    <div class="res-top"><span class="res-grade">${p.grade}</span><span class="res-ovr num">${p.ovr}</span></div>
    <div class="res-pos">${p.pos}</div>
    ${isNew?'<span class="res-new">NEW</span>':'<span class="res-dup">중복</span>'}
    <div class="res-name">${esc(p.name)}</div>
  </div>`}

/* ===== HUD / navigation ===== */
function directorLv(){return Math.max(1,1+Math.floor((S.season.game-1)/3)+Math.floor(Object.keys(S.cards).length/10))}
function profileHTML(){const name=userName?esc(userName):"게스트";
  return `<button class="ds-profile" onclick="openSettings()" aria-label="프로필 및 설정 열기">
    <span class="ds-profile-avatar">${ic("pitcher")}</span>
    <span class="ds-profile-text"><span class="ds-profile-lv" style="display:block">감독 Lv.${directorLv()}</span><span class="ds-profile-sub" style="display:block">${name} · ${serverOk?"서버 연결":"로컬 모드"}</span></span>
  </button>`}
function renderHead(){const gem=$("#hudGems"),coin=$("#hudCoins");if(gem)gem.textContent=Number(S.gems||0).toLocaleString();if(coin)coin.textContent=Number(S.coins||0).toLocaleString();
  const left=$("#hudLeft");if(!left)return;
  if(tab==="home"){left.innerHTML=profileHTML()}
  else{left.innerHTML=`<button class="ds-iconbtn" onclick="onBack()" aria-label="뒤로 가기">${ic("back")}</button><div class="ds-hud-title">${SCREEN_TITLE[tab]||""}</div>`}
  renderQuickDots()}
function pulseChip(kind){const el=document.querySelector(kind==="coin"?".ds-chip.coin":".ds-chip.gem");if(!el)return;el.classList.remove("pulse");void el.offsetWidth;el.classList.add("pulse");setTimeout(()=>el.classList.remove("pulse"),400)}
function go(t){
  if(t==="season"||t==="shop"||t==="ad"){hubFocus=t;tab="hub"}else{tab=t}
  if(t==="pvp"&&!pvpOpps)pvpOpps=PVP.opponents(S,pvpExclude);
  if(t==="game"&&(!match||match.over||match.isPvp))match=null;
  closeModal();render()}
function render(){rollTimers();renderHead();
  document.body.classList.toggle("speed-fast",!!(S.settings&&S.settings.speed==="fast"));
  const root=$("#appRoot");root.dataset.tab=tab;root.dataset.bg=(tab==="game")?"match":"lobby";
  const app=$("#app");
  if(tab==="home")vHome();else if(tab==="gacha")vGacha();else if(tab==="deck")vDeck();else if(tab==="game")vGame();else if(tab==="hub")vHub();else if(tab==="pvp")vPvp();else if(tab==="ranking")vRanking();
  app.scrollTop=0;
  syncBgm()}
function onBack(){
  if(modalOpen){closeModal();return}
  if(tab!=="home"){go("home");return}
  openExitConfirm()}
function openExitConfirm(){openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
  <div class="modal-title center">게임을 종료할까요?</div>
  <div class="info-text" style="text-align:center">타이틀 화면으로 돌아갑니다. 진행 상황은 이 기기에 자동 저장돼요.</div>
  <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeModal()">취소</button><button class="ds-btn ds-btn-gold" onclick="exitToTitle()">종료</button></div>`,{boxCls:"confirm-box"})}
function exitToTitle(){closeModal();titleEntered=false;$("#titleScreen").classList.remove("hidden");stopSfx();syncBgm();toast("타이틀로 돌아왔어요")}
function enterGame(){bgmUnlocked=true;if(typeof document!=="undefined"&&!document.hidden)bgmLifePaused=false;titleEntered=true;$("#titleScreen").classList.add("hidden");tab="home";render()}

/* ===== title / loading ===== */
let loadPct=0, loadDone=false;
function setLoad(p){if(p>loadPct)loadPct=p;const bar=$("#loadBar"),txt=$("#loadTxt");if(!bar||!txt)return;
  bar.style.width=loadPct+"%";txt.textContent=loadPct>=100?"로딩 완료":"로딩 중 "+loadPct+"%";
  if(loadPct>=100&&!loadDone){loadDone=true;const b=$("#btnStart");if(b)b.disabled=false;$("#titleLoad").classList.add("done")}}
/* ===== BGM: 실제 악기 연주 트랙 3곡 (HTMLAudioElement 재생, 합성음·비프음 없음) ===== */
const BGM_BASE="bgm/";
const BGM_TRACKS={home:{file:"home.mp3",vol:0.62},match:{file:"match.mp3",vol:0.60},gacha:{file:"gacha.mp3",vol:0.62}};
function bgmEnabled(){return !!(S&&S.settings&&S.settings.bgm)}
function bgmTrackForScreen(){
  if(!titleEntered)return null;
  if(tab==="game")return "match";
  if(tab==="gacha")return "gacha";
  if(tab==="hub")return (hubFocus==="shop"||hubFocus==="ad")?"home":"gacha";
  return "home"; /* home · deck */
}
function bgmEnsureEl(){if(bgmEl)return bgmEl;
  try{bgmEl=new Audio();bgmEl.loop=true;bgmEl.preload="auto";bgmEl.volume=0;bgmEl.addEventListener("error",()=>{});}catch(e){bgmEl=null}
  return bgmEl}
function bgmFadeTo(target,ms){const el=bgmEl;if(!el)return;if(bgmFade){clearInterval(bgmFade);bgmFade=null}
  const from=el.volume||0,t0=Date.now();
  if(ms<=0){try{el.volume=target}catch(e){}return}
  bgmFade=setInterval(()=>{if(bgmEl!==el){clearInterval(bgmFade);bgmFade=null;return}
    const p=Math.min(1,(Date.now()-t0)/ms);try{el.volume=Math.max(0,Math.min(1,from+(target-from)*p))}catch(e){}
    if(p>=1){clearInterval(bgmFade);bgmFade=null}},30)}
function bgmPlayKey(key){const el=bgmEnsureEl();if(!el||!BGM_TRACKS[key])return;
  bgmSwitchSeq++;bgmKey=key;
  try{el.src=BGM_BASE+BGM_TRACKS[key].file;el.volume=0;const pr=el.play();if(pr&&pr.catch)pr.catch(()=>{});}catch(e){}
  bgmFadeTo(BGM_TRACKS[key].vol,650)}
function bgmSwitchTo(key){const el=bgmEnsureEl();if(!el||!BGM_TRACKS[key])return;
  const seq=++bgmSwitchSeq;
  if(bgmKey&&!el.paused&&el.volume>0.02){
    bgmFadeTo(0,200);
    setTimeout(()=>{if(seq===bgmSwitchSeq)bgmPlayKey(key)},215);
  }else bgmPlayKey(key)}
function syncBgm(){
  if(typeof document==="undefined")return;
  const want=bgmTrackForScreen();
  if(!bgmEnabled()||bgmLifePaused||document.hidden||!want){
    bgmSwitchSeq++;
    if(bgmFade){clearInterval(bgmFade);bgmFade=null}
    if(bgmEl&&!bgmEl.paused){try{bgmEl.pause()}catch(e){}}
    if(!want)bgmKey=null;
    return;
  }
  if(!bgmUnlocked)return;
  const el=bgmEnsureEl();if(!el)return;
  if(bgmKey!==want){bgmSwitchTo(want);return}
  if(el.paused){
    try{const pr=el.play();if(pr&&pr.catch)pr.catch(()=>{});}catch(e){}
    if(el.volume<BGM_TRACKS[want].vol-0.01)bgmFadeTo(BGM_TRACKS[want].vol,500);else{try{el.volume=BGM_TRACKS[want].vol}catch(e){}}
  }
}
function pauseBgm(){ /* 백그라운드·포커스 이탈·하드웨어 백: 즉시 정지 (BGM + SFX) */
  bgmLifePaused=true;bgmSwitchSeq++;
  if(bgmFade){clearInterval(bgmFade);bgmFade=null}
  if(bgmEl){try{if(!bgmEl.paused)bgmEl.pause()}catch(e){}}
  stopSfx();
}
function resumeBgm(){ /* 포그라운드로 돌아왔을 때만, BGM이 켜져 있을 때만 재개 */
  if(typeof document!=="undefined"&&document.hidden)return;
  if(!bgmEnabled())return;
  bgmLifePaused=false;
  syncBgm();
}
document.addEventListener("visibilitychange",()=>{if(document.hidden)pauseBgm();else resumeBgm()});
window.addEventListener("pagehide",pauseBgm);
window.addEventListener("pageshow",resumeBgm);
window.addEventListener("beforeunload",pauseBgm);
window.addEventListener("blur",pauseBgm);
window.addEventListener("focus",resumeBgm);
window.addEventListener("stadium-pause-audio",pauseBgm);
window.addEventListener("stadium-resume-audio",resumeBgm);
function bgmUnlock(){bgmUnlocked=true;if(bgmLifePaused&&typeof document!=="undefined"&&!document.hidden)bgmLifePaused=false;syncBgm()}

/* ===== v1.2.0 SFX: MP3(HTMLAudioElement) 풀 재생 · 볼륨 · 백그라운드/뒤로가기 즉시 정지 ===== */
function sfxEnsure(name){const def=SFX_DEFS[name];if(!def)return null;
  let arr=_sfxPool[name];if(!arr){arr=[];_sfxPool[name]=arr}
  let a=arr.find(x=>x.paused||x.ended);
  if(!a&&arr.length<3){try{a=new Audio(SFX_BASE+def.file);a.preload="auto";arr.push(a)}catch(e){a=null}}
  return a||arr[0]||null}
function stopSfx(){Object.keys(_sfxPool).forEach(k=>_sfxPool[k].forEach(a=>{try{if(!a.paused)a.pause()}catch(e){}}))}
function sfxPlay(name,opt){opt=opt||{};
  if(typeof fastSim!=="undefined"&&fastSim&&!opt.force)return false;
  if(!sfxEnabled())return false;
  if(typeof document!=="undefined"&&document.hidden)return false;
  if(bgmLifePaused&&!opt.force)return false;
  const def=SFX_DEFS[name];if(!def)return false;
  const a=sfxEnsure(name);if(!a)return false;
  try{a.currentTime=0;a.volume=Math.max(0,Math.min(1,(opt.vol!==undefined?opt.vol:def.vol)*(S.settings.sfxVol!==undefined?Number(S.settings.sfxVol):1)));
    const pr=a.play();if(pr&&pr.catch)pr.catch(()=>{});
    const rec={name:name,file:SFX_BASE+def.file,t:Math.round((typeof performance!=="undefined"?performance.now():Date.now())),vol:Math.round(a.volume*100)/100};
    sfxLog.push(rec);if(sfxLog.length>60)sfxLog.shift();return true}catch(e){return false}}
function sfxState(){let playing=0;Object.keys(_sfxPool).forEach(k=>_sfxPool[k].forEach(a=>{try{if(!a.paused&&!a.ended)playing++}catch(e){}}));
  return {enabled:sfxEnabled(),playing:playing,loaded:Object.keys(_sfxPool),last:sfxLog.length?sfxLog[sfxLog.length-1]:null}}
function toggleSfx(){const on=sfxEnabled();S.settings.sfxSet=true;S.settings.sfx=!on;save();
  if(!on)sfxPlay("mitt",{vol:.5,force:true});
  toast(S.settings.sfx?"효과음을 켰어요":"효과음을 껐어요");renderSettings();}

/* ===== v1.2.0 연출: 9회말 찬스 · 홈런 ===== */
function clutchInfo(){if(!match||match.over)return null;const d=match.user.score-match.opp.score;
  if(match.inning===9&&match.half==="bottom"&&d>=0&&d<=2)return {title:"9회말 찬스",sub:d===0?"동점 · 끝내기 승부":`${d}점 리드 · 마무리 승부`,diff:d};
  if(match.inning>9&&match.half==="bottom"&&d>=0&&d<=1)return {title:"연장 클러치",sub:d===0?"동점 · 승부 계속":`${d>0?"+":""}${d}점 · 한 점 승부`,diff:d};
  return null}
function fxClear(onlyClass){const L=document.getElementById("fxLayer");if(!L)return;if(onlyClass&&L.firstChild&&!L.firstChild.classList.contains(onlyClass))return;L.innerHTML="";L.className=""}
function playHrFx(b,runs){const L=document.getElementById("fxLayer");if(!L)return;
  const isUser=batSide().isUser;const raw=parseInt(String(b.id||"").replace(/\D/g,"")||"0",10)||0;
  const dist=118+((raw*7+String(b.name||"").length*3)%27);
  L.innerHTML=`<div class="fx-hr ${isUser?"us":"them"}"><div class="fx-hr-rays"></div><div class="fx-hr-inner"><div class="fx-hr-top">${isUser?"HOME RUN!":"상대 홈런"}</div><div class="fx-hr-main">홈런!</div><div class="fx-hr-sub">${esc(b.name)} · ${runs}점 홈런${runs===4?" (만루!)":""} · 비거리 ${dist}m</div></div></div>`;
  clearTimeout(fxTimer);fxTimer=setTimeout(()=>fxClear("fx-hr"),2100);
  const st=document.getElementById("stage");if(st){st.classList.add("fx-shake");setTimeout(()=>st.classList.remove("fx-shake"),540)}
}
function playClutchFx(ci){const L=document.getElementById("fxLayer");if(!L||!match)return;
  L.innerHTML=`<div class="fx-clutch"><div class="fx-clutch-band">${ci.title}</div><div class="fx-clutch-sub">${esc(ci.sub)} · 내 팀 ${match.user.score} - ${match.opp.score} ${esc(match.opp.name)}</div></div>`;
  clearTimeout(fxTimer);fxTimer=setTimeout(()=>fxClear("fx-clutch"),1900)}
function maybeClutchFx(){if(fastSim||!match||match.over)return;const ci=clutchInfo();if(!ci)return;
  const key=match.inning+match.half;if(match.clutchShownFor===key)return;match.clutchShownFor=key;
  playClutchFx(ci);sfxPlay("crowd_cheer");sfxPlay("levelup_jingle",{vol:.42})}
["pointerdown","touchstart","mousedown","keydown"].forEach(ev=>window.addEventListener(ev,bgmUnlock,{capture:true,passive:true}));
document.addEventListener("gesturestart",e=>e.preventDefault());
document.addEventListener("gesturechange",e=>e.preventDefault());
document.addEventListener("dblclick",e=>e.preventDefault());
document.addEventListener("keydown",e=>{if(e.key==="Escape")onBack()});
window.addEventListener("popstate",()=>{onBack()});
try{if(window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.App){
  Capacitor.Plugins.App.addListener("backButton",()=>onBack());
  Capacitor.Plugins.App.addListener("pause",()=>pauseBgm());
  Capacitor.Plugins.App.addListener("resume",()=>resumeBgm());
}}catch(e){}
async function checkServer(){
  if(!API){serverOk=false;return}
  try{
    const ctl=new AbortController(),tid=setTimeout(()=>ctl.abort(),2200);
    const r=await fetch(API+"/api/health",{signal:ctl.signal});clearTimeout(tid);
    if(!r.ok)throw 0;const j=await r.json();if(!j.ok)throw 0;
    serverOk=true;
    if(token){try{const me=await api("/api/me");S=normalize(me.state);userName=me.username;localStorage.setItem("bb_state",JSON.stringify(S))}catch(e){token="";userName="";localStorage.removeItem("bb_token");localStorage.removeItem("bb_user")}}
  }catch(e){serverOk=false}
}
async function boot(){
  setLoad(12);
  await new Promise(r=>setTimeout(r,70));
  setLoad(30);
  await new Promise(r=>setTimeout(r,30));
  setLoad(48);
  if(!Object.keys(S.deck).length)autoDeck(true);
  localStorage.setItem("bb_state",JSON.stringify(S));
  render();
  setLoad(60);
  await checkServer();
  setLoad(88);renderHead();
  await new Promise(r=>setTimeout(r,140));
  setLoad(100);
}

/* ===== HOME ===== */
function bestOwned(){const ids=Object.keys(S.cards);if(!ids.length)return null;return ids.slice().sort((a,b)=>eff(b,lv(b)).ovr-eff(a,lv(a)).ovr)[0]}
function vHome(){
  const next=TEAMS[(S.season.game-1)%12],best=bestOwned();
  $("#app").innerHTML=`<div class="view home-view">
    <div class="home-left">
      <div class="ds-panel home-banner">
        <span class="banner-tag">EVENT</span>
        <div class="banner-title">신규 시즌 개막</div>
        <div class="banner-sub">10연차 뽑기 SR 이상 1장 보장</div>
        <div class="banner-date">기간 12.29 ~ 1.11 · 시즌 ${S.season.game}경기째</div>
        <button class="ds-btn ds-btn-gold ds-btn-sm banner-more" onclick="go('gacha')">자세히 보기</button>
        <div class="banner-art"><i></i><i></i><i></i></div>
        <div class="banner-dots"><i class="on"></i><i></i><i></i></div>
      </div>
      <div class="home-tiles">
        <button class="ds-menu-tile primary" aria-label="경기" onclick="go('game')"><span class="tile-art t-game" aria-hidden="true"></span></button>
        <button class="ds-menu-tile" aria-label="대전" onclick="go('pvp')"><span class="tile-art t-pvp" aria-hidden="true"></span></button>
        <button class="ds-menu-tile" aria-label="랭킹" onclick="go('ranking')"><span class="tile-art t-ranking" aria-hidden="true"></span></button>
        <button class="ds-menu-tile" aria-label="덱" onclick="go('deck')"><span class="tile-art t-deck" aria-hidden="true"></span></button>
        <button class="ds-menu-tile" aria-label="뽑기" onclick="go('gacha')"><span class="tile-art t-gacha" aria-hidden="true"></span></button>
        <button class="ds-menu-tile" aria-label="시즌" onclick="go('season')"><span class="tile-art t-season" aria-hidden="true"></span></button>
        <button class="ds-menu-tile" aria-label="상점" onclick="go('shop')"><span class="tile-art t-shop" aria-hidden="true"></span></button>
        <button class="ds-menu-tile" aria-label="광고보상" onclick="go('ad')"><span class="tile-art t-ad" aria-hidden="true"></span></button>
      </div>
    </div>
    <div class="home-right">
      <div class="home-right-head"><div class="h2">추천 선수</div><button class="link-btn" onclick="go('gacha')">전체 보기</button></div>
      <div class="home-feature">${best?fullCard(best,"full"):""}</div>
      <div class="ds-panel home-next">
        <div class="next-info"><span class="next-tag">다음 상대</span><div class="next-name">${esc(next.name)}</div><div class="next-meta">${next.league} 리그 · 시즌 ${S.season.game}경기째</div></div>
        ${emblem(next.id)}
      </div>
    </div>
  </div>`}

/* ===== v1.1.0 TIMERS / QUICK MENU DOTS / REWARD HELPERS ===== */
function rollTimers(){const t=todayKey(),w=weekKeyOf();
  if(S.pvp.day!==t){S.pvp.day=t;S.pvp.dailyCount=0}
  if(S.pvp.weekKey!==w){S.pvp.weekKey=w;S.pvp.weekRp=1000;S.pvp.weekW=0;S.pvp.weekL=0}
  if(S.missions.day!==t){S.missions.day=t;S.missions.d={};S.missions.cd=[]}
  if(S.missions.week!==w){S.missions.week=w;S.missions.w={};S.missions.cw=[]}
  if(S.adDate!==t){S.adDate=t;S.adCount=0}
}
function renderQuickDots(){
  const set=(id,on)=>{const el=document.getElementById(id);if(el)el.classList.toggle("on",!!on)};
  set("dotAtt",attClaimable());
  set("dotMission",anyMissionClaimable());
  set("dotMail",mailBadgeCount()>0);
}
function grantReward(coins,gems){if(coins)S.coins+=coins;if(gems)S.gems+=gems}
function rewardChipsHTML(coins,gems){let h="";if(coins)h+=`<span class="reward-chip">${icGen("g-coin")} +${Number(coins).toLocaleString()}</span>`;if(gems)h+=`<span class="reward-chip gem">${icGen("g-gem")} +${Number(gems).toLocaleString()}</span>`;return h}

/* ===== v1.1.0 ATTENDANCE (7일 출석 체크) ===== */
const ATT_REWARDS=[{day:1,coins:500,gems:0},{day:2,coins:800,gems:0},{day:3,coins:0,gems:15},{day:4,coins:1200,gems:0},{day:5,coins:0,gems:25},{day:6,coins:2000,gems:0},{day:7,coins:3000,gems:60}];
function attClaimable(){return S.att.lastKey!==todayKey()}
function attNextDay(){return S.att.day>=7?1:S.att.day+1}
function openAttendance(){renderAttendanceModal()}
function renderAttendanceModal(){
  const claim=attClaimable(), nd=attNextDay();
  const cells=ATT_REWARDS.map(r=>{
    const claimed=r.day<=S.att.day;
    const isToday=claim?r.day===nd:r.day===S.att.day;
    const cls=("att-day "+(claimed&&!isToday?"claimed ":"")+(isToday?"today":"")).trim();
    return `<div class="${cls}" data-day="${r.day}">
      <span class="ad-n">${r.day===7?"BIG DAY":"DAY "+r.day}</span>
      <span class="ad-ic">${r.gems?`<span class="ic-gen g-gem"></span>`:`<span class="ic-gen g-coin"></span>`}</span>
      <span class="ad-rw">${r.coins&&r.gems?`+${r.coins.toLocaleString()} / 보석 ${r.gems}`:(r.gems?`보석 +${r.gems}`:`코인 +${r.coins.toLocaleString()}`)}</span>
    </div>`}).join("");
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="modal-title">출석 체크 <span class="sub" style="margin-left:8px;font-weight:700">누적 ${S.att.total||0}일</span></div>
    <div class="sub">매일 한 번 출석하고 7일 연속 보상을 받아요. 7일째에는 큰 보상이 준비되어 있어요.</div>
    <div class="att-cal">${cells}</div>
    <div class="att-foot"><div class="att-note">${claim?`오늘은 <b style="color:var(--ds-gold-hi)">DAY ${nd}</b> 보상을 받을 수 있어요.`:"오늘 출석 완료! 내일 다시 만나요."}</div>
      ${claim?`<button class="ds-btn ds-btn-gold" id="attClaimBtn" onclick="claimAttendance()">오늘 출석하기 · DAY ${nd}</button>`:`<button class="ds-btn ds-btn-glass" disabled>오늘 출석 완료</button>`}</div>`,{boxCls:"att-box",kind:"attendance"});
}
function claimAttendance(){
  if(!attClaimable()){toast("오늘은 이미 출석했어요");return}
  const d=attNextDay(), rw=ATT_REWARDS[d-1];
  S.att.day=d;S.att.lastKey=todayKey();S.att.total=(S.att.total||0)+1;
  grantReward(rw.coins,rw.gems);save();
  toast(`출석 DAY ${d} 보상: ${rw.coins?`코인 ${rw.coins.toLocaleString()}`:""}${rw.coins&&rw.gems?" + ":""}${rw.gems?`보석 ${rw.gems}`:""}`);
  renderAttendanceModal();
}

/* ===== v1.1.0 MISSIONS (일일/주간 · 실제 플레이 카운트 연동) ===== */
const DAILY_MISSIONS=[
  {id:"d_match",title:"리그 경기 1회 진행",goal:1,counter:"match",coins:500,gems:0},
  {id:"d_pvp",title:"대전(PvP) 1회 도전",goal:1,counter:"pvp",coins:800,gems:0},
  {id:"d_pvpwin",title:"대전(PvP) 1승",goal:1,counter:"pvpWin",coins:0,gems:20},
  {id:"d_gacha",title:"카드 뽑기 1회",goal:1,counter:"gacha",coins:600,gems:0},
  {id:"d_enh",title:"선수 강화 1회",goal:1,counter:"enh",coins:0,gems:15}
];
const WEEKLY_MISSIONS=[
  {id:"w_match",title:"리그 경기 5회 진행",goal:5,counter:"match",coins:0,gems:60},
  {id:"w_pvp",title:"대전(PvP) 5회 도전",goal:5,counter:"pvp",coins:0,gems:80},
  {id:"w_pvpwin",title:"대전(PvP) 3승",goal:3,counter:"pvpWin",coins:1500,gems:50},
  {id:"w_gacha",title:"카드 뽑기 10회",goal:10,counter:"gacha",coins:3000,gems:0},
  {id:"w_enh",title:"선수 강화 3회",goal:3,counter:"enh",coins:2500,gems:0}
];
function missionDefs(scope){return scope==="w"?WEEKLY_MISSIONS:DAILY_MISSIONS}
function missionStore(scope){return scope==="w"?S.missions.w:S.missions.d}
function missionClaimed(scope){return scope==="w"?S.missions.cw:S.missions.cd}
function missionProgress(scope,def){return Math.min(def.goal,missionStore(scope)[def.counter]||0)}
function missionClaimable(scope,def){return missionProgress(scope,def)>=def.goal&&missionClaimed(scope).indexOf(def.id)<0}
function anyMissionClaimable(){return DAILY_MISSIONS.some(d=>missionClaimable("d",d))||WEEKLY_MISSIONS.some(d=>missionClaimable("w",d))}
function missionCountClaimable(scope){return missionDefs(scope).filter(d=>missionClaimable(scope,d)).length}
function bumpMission(kind,n){const v=n||1;S.missions.d[kind]=(S.missions.d[kind]||0)+v;S.missions.w[kind]=(S.missions.w[kind]||0)+v;renderQuickDots()}
function openMissions(tab){if(tab)missionTab=tab;renderMissionsModal()}
function renderMissionsModal(){
  const scope=missionTab, defs=missionDefs(scope), claimed=missionClaimed(scope);
  const done=defs.filter(d=>missionProgress(scope,d)>=d.goal).length;
  const claimable=missionCountClaimable(scope), dc=missionCountClaimable("d"), wc=missionCountClaimable("w");
  const rows=defs.map(d=>{
    const p=missionProgress(scope,d), ok=p>=d.goal, isClaimed=claimed.indexOf(d.id)>=0;
    return `<div class="ms-row ${ok?"done":""} ${isClaimed?"claimed":""}" data-mid="${d.id}">
      <div class="ms-info"><div class="ms-title">${esc(d.title)}</div>
        <div class="ms-prog"><div class="ds-progress"><i style="width:${Math.round(p/d.goal*100)}%"></i></div><span>${p}/${d.goal}</span></div></div>
      <div class="ms-rw">${rewardChipsHTML(d.coins,d.gems)}</div>
      ${isClaimed?'<button class="ds-btn ds-btn-ghost ms-claim" disabled>완료</button>':ok?`<button class="ds-btn ds-btn-gold ms-claim" onclick="claimMission('${scope}','${d.id}')">받기</button>`:'<button class="ds-btn ds-btn-ghost ms-claim" disabled>진행 중</button>'}
    </div>`}).join("");
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="modal-title">미션</div>
    <div class="ms-tabs">
      <button class="ms-tab ${scope==="d"?"on":""}" onclick="openMissions('d')">일일 미션${dc?` <b style="color:#EF4444">●</b>`:""}</button>
      <button class="ms-tab ${scope==="w"?"on":""}" onclick="openMissions('w')">주간 미션${wc?` <b style="color:#EF4444">●</b>`:""}</button>
    </div>
    <div class="ms-top"><div class="ms-gauge"><div class="sub">${scope==="d"?"오늘 미션 달성도":"이번 주 미션 달성도"} · ${done}/${defs.length} 완료 · ${scope==="d"?"매일 0시":"매주 월요일"} 초기화</div><div class="ds-progress"><i style="width:${Math.round(done/defs.length*100)}%"></i></div></div>
      <button class="ds-btn ${claimable?"ds-btn-gold":"ds-btn-ghost"}" id="msClaimAll" style="height:44px;font-size:15px" onclick="claimAllMissions('${scope}')" ${claimable?"":"disabled"}>모두 받기${claimable?` (${claimable})`:""}</button></div>
    <div class="ms-list">${rows}</div>`,{boxCls:"mission-box",kind:"missions"});
}
function claimMission(scope,id){
  const def=missionDefs(scope).find(x=>x.id===id);if(!def)return;
  if(!missionClaimable(scope,def)){toast("아직 받을 수 없어요");return}
  missionClaimed(scope).push(id);grantReward(def.coins,def.gems);save();
  toast("미션 보상 수령 완료");renderMissionsModal();
}
function claimAllMissions(scope){
  const list=missionDefs(scope).filter(d=>missionClaimable(scope,d));
  if(!list.length){toast("받을 미션이 없어요");return}
  let c=0,g=0;list.forEach(d=>{missionClaimed(scope).push(d.id);c+=d.coins;g+=d.gems});
  grantReward(c,g);save();toast(`미션 ${list.length}개 보상 수령: 코인 ${c.toLocaleString()} · 보석 ${g}`);renderMissionsModal();
}

/* ===== v1.1.0 MAILBOX (시스템/시즌/티어 보상 · 일괄 수령 · 읽음 처리) ===== */
function mailUnclaimed(){return S.mailbox.filter(m=>!m.claimed&&(m.coins||m.gems))}
function mailUnread(){return S.mailbox.filter(m=>!m.read)}
function mailBadgeCount(){return mailUnclaimed().length+mailUnread().length}
function addMail(m){S.mailbox.unshift(Object.assign({id:"m"+Date.now()+Math.floor(Math.random()*999),tag:"시스템",title:"우편",body:"",coins:0,gems:0,read:false,claimed:false,date:todayKey()},m))}
function openMailbox(){mailView=null;renderMailModal()}
function renderMailModal(){
  if(mailView){const mm=S.mailbox.find(x=>x.id===mailView);if(!mm)mailView=null;else return renderMailDetail(mm)}
  const un=mailUnclaimed().length;
  const list=S.mailbox.slice().sort((a,b)=>String(b.date||"").localeCompare(String(a.date||""))).map(m=>{
    const hasRw=!!(m.coins||m.gems);
    const state=m.claimed?'<span class="mail-state ok">수령 완료</span>':(hasRw?'<span class="mail-state" style="color:var(--ds-gold-hi)">보상 있음</span>':'<span class="mail-state">'+(m.read?"읽음":"안 읽음")+'</span>');
    return `<button class="mail-row ${m.read?"":"unread"}" data-mail="${m.id}" onclick="openMail('${m.id}')">
      <span class="mail-ic">${ic("mail")}</span>
      <span class="mail-info"><span class="mail-title">${esc(m.title)}</span>
        <span class="mail-meta"><span class="mail-tag">${esc(m.tag||"시스템")}</span><span>${esc(m.date||"")}</span></span></span>
      ${state}</button>`}).join("");
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="mail-head"><div class="modal-title" style="margin:0;padding:0;border:none">우편함 <span class="sub" style="margin-left:8px;font-weight:700">${S.mailbox.length}통</span></div>
      <button class="ds-btn ${un?"ds-btn-gold":"ds-btn-ghost"}" id="mailClaimAll" style="height:42px;font-size:15px" onclick="claimAllMail()" ${un?"":"disabled"}>모두 받기${un?` (${un})`:""}</button></div>
    <div class="sub" style="margin-bottom:8px">시스템·시즌·티어 보상과 안내 우편입니다. 보상이 있는 우편은 모두 받기로 한 번에 수령할 수 있어요.</div>
    <div class="mail-list">${list||'<div class="sheet-empty">우편함이 비어 있어요</div>'}</div>`,{boxCls:"mail-box",kind:"mailbox"});
}
function openMail(id){const m=S.mailbox.find(x=>x.id===id);if(!m)return;if(!m.read){m.read=true;save()}mailView=id;renderMailModal()}
function renderMailDetail(m){
  const hasRw=!!(m.coins||m.gems);
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <button class="link-btn" style="margin-bottom:6px" onclick="mailView=null;renderMailModal()">${ic("back")} 우편함으로</button>
    <div class="mail-detail">
      <div class="modal-title" style="margin-bottom:4px;padding-right:48px">${esc(m.title)}</div>
      <div class="mail-meta" style="font-size:12px;color:var(--ds-text-mid);font-weight:700;display:flex;gap:8px;align-items:center"><span class="mail-tag">${esc(m.tag||"시스템")}</span><span>${esc(m.date||"")}</span></div>
      <div class="mail-detail-body">${esc(m.body||"")}</div>
      ${hasRw?`<div style="display:flex;gap:8px;margin-top:12px;align-items:center">${m.claimed?'<span class="mail-state ok" style="font-size:14px">✓ 보상 수령 완료</span>':rewardChipsHTML(m.coins,m.gems)}</div>`:""}
      <div class="modal-foot">${hasRw&&!m.claimed?`<button class="ds-btn ds-btn-gold" id="mailClaimOne" onclick="claimMail('${m.id}')">보상 받기</button>`:""}<button class="ds-btn ds-btn-glass" onclick="closeModal()">닫기</button></div>
    </div>`,{boxCls:"mail-box",kind:"mailbox"});
}
function claimMail(id){
  const m=S.mailbox.find(x=>x.id===id);if(!m)return;
  if(!(m.coins||m.gems)){m.read=true;save();renderMailModal();return}
  if(m.claimed){toast("이미 받은 보상이에요");return}
  m.claimed=true;m.read=true;grantReward(m.coins,m.gems);save();
  toast(`우편 보상 수령: ${m.coins?`코인 ${m.coins.toLocaleString()}`:""}${m.coins&&m.gems?" · ":""}${m.gems?`보석 ${m.gems}`:""}`);
  renderMailDetail(m);
}
function claimAllMail(){
  const list=mailUnclaimed();if(!list.length){toast("받을 우편 보상이 없어요");return}
  let c=0,g=0;list.forEach(m=>{m.claimed=true;m.read=true;c+=m.coins||0;g+=m.gems||0});
  S.mailbox.forEach(m=>m.read=true);
  grantReward(c,g);save();
  toast(`우편 ${list.length}통 보상 수령: 코인 ${c.toLocaleString()} · 보석 ${g}`);
  mailView=null;renderMailModal();
}

/* ===== v1.1.0 TIER REWARDS ===== */
function openTierRewards(){renderTierRewards()}
function renderTierRewards(){
  const rp=S.pvp.rp, cur=PVP.tierOf(rp);
  const rows=PVP.TIERS.map(t=>{
    const reached=rp>=t.min, claimed=!!(S.pvp.claimed&&S.pvp.claimed[t.id]);
    return `<div class="tw-row ${t.id===cur.id?"cur":""} ${claimed?"claimed":""}" data-tier="${t.id}">
      <div class="tw-info"><span class="tier-badge" style="color:${t.color}"><span class="tb-dot"></span>${t.name}</span>
        <span class="tw-req">${t.min===0?"기본 티어":`RP ${t.min.toLocaleString()} 이상`} · ${reached?"달성":"미달성"}</span></div>
      <div class="tw-rw">${rewardChipsHTML(t.coins,t.gems)}</div>
      ${claimed?'<button class="ds-btn ds-btn-ghost tw-btn" disabled>수령 완료</button>':reached?`<button class="ds-btn ds-btn-gold tw-btn" onclick="claimTier('${t.id}')">받기</button>`:'<button class="ds-btn ds-btn-ghost tw-btn" disabled>미달성</button>'}
    </div>`}).join("");
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="modal-title">티어 보상</div>
    <div class="sub">대전(PvP) RP가 티어 기준에 도달하면 각 티어 보상을 한 번만 받을 수 있어요. 현재 RP <b style="color:var(--ds-gold-hi)">${rp.toLocaleString()}</b> · ${cur.name}</div>
    <div class="tw-list">${rows}</div>`,{boxCls:"tier-reward-box",kind:"tierRewards"});
}
function claimTier(id){
  const t=PVP.tierById(id);if(!t)return;
  if(S.pvp.rp<t.min){toast("아직 도달하지 않은 티어예요");return}
  S.pvp.claimed=S.pvp.claimed||{};
  if(S.pvp.claimed[id]){toast("이미 받은 티어 보상이에요");return}
  S.pvp.claimed[id]=true;grantReward(t.coins,t.gems);save();
  toast(`${t.name} 티어 보상 수령: 코인 ${t.coins.toLocaleString()} · 보석 ${t.gems}`);
  renderTierRewards();
}

/* ===== v1.1.0 PvP (대전 · 비동기 유저덱 배틀) ===== */
function tierBadgeHTML(tierId,cls){const t=PVP.tierById(tierId);return `<span class="tier-badge ${cls||""}" style="color:${t.color}"><span class="tb-dot"></span>${t.name}</span>`}
function refreshOpps(showToast){
  pvpOpps=PVP.opponents(S,pvpExclude);
  pvpExclude=pvpExclude.concat(pvpOpps.map(e=>e.opp.id)).slice(-10);
  if(showToast)toast("새로운 상대 4명을 찾았어요");
  if(tab==="pvp")render();
}
function vPvp(){
  if(!pvpOpps)pvpOpps=PVP.opponents(S,pvpExclude);
  const pv=S.pvp, tier=PVP.tierOf(pv.rp), nt=PVP.nextTier(pv.rp);
  const lb=PVP.leaderboard("all",S), rk=lb.me;
  const pct=nt?Math.max(2,Math.min(100,Math.round((pv.rp-tier.min)/(nt.min-tier.min)*100))):100;
  const name=userName?esc(userName):"게스트 감독";
  const claimableTiers=PVP.TIERS.filter(t=>pv.rp>=t.min&&!(pv.claimed&&pv.claimed[t.id])).length;
  const full=pv.dailyCount>=PVP.DAILY_LIMIT;
  const cards=(pvpOpps||[]).map(e=>oppCardHTML(e)).join("");
  $("#app").innerHTML=`<div class="view pvp-view">
    <div class="ds-panel pvp-left">
      <div class="pv-me-head"><div class="pv-me-name">${name}</div>${tierBadgeHTML(tier.id,"lg")}</div>
      <span class="pv-demo-badge" style="align-self:flex-start">연습 · 가상 유저 데이터 (서버 연동 준비됨)</span>
      <div class="pv-rp-box">
        <div class="pv-rp-top"><span class="pv-rp-label">내 RP</span><span class="pv-rp-num num">${pv.rp.toLocaleString()}</span></div>
        <div class="tier-prog"><div class="tier-prog-top"><span>${tier.name}</span><span>${nt?`다음 ${nt.name}까지 ${(nt.min-pv.rp).toLocaleString()} RP`:"최고 티어"}</span></div>
          <div class="ds-progress"><i style="width:${pct}%"></i></div></div>
        <div class="pv-rank-line"><span>전체 랭킹</span><b>#${rk.rank} <span style="font-size:12px;color:var(--ds-text-mid);font-weight:700">/ ${lb.rows.length}명</span></b></div>
      </div>
      <div class="pv-stat-grid">
        <div class="pv-stat"><span>전적</span><b>${pv.w}승 ${pv.l}패</b></div>
        <div class="pv-stat"><span>연승</span><b style="color:${pv.streak>=2?"var(--ds-gold)":"var(--ds-text-hi)"}">${pv.streak}연승</b></div>
        <div class="pv-stat"><span>오늘 대전</span><b>${pv.dailyCount}/${PVP.DAILY_LIMIT}</b></div>
      </div>
      <div class="sub" style="line-height:1.5">상대 매니저의 실제 라인업과 9이닝 경기를 치러요. 승리하면 RP와 랭킹이 오르고, 연승 보너스와 티어 보상이 기다려요.</div>
      <div class="pv-next-rw">
        <div class="pv-next-rw-top"><span>${nt?`다음 티어 보상 · ${nt.name}`:"최고 티어 달성"}</span><span>${nt?`RP ${nt.min.toLocaleString()}`:`현재 RP ${pv.rp.toLocaleString()}`}</span></div>
        <div class="pv-next-rw-body">${nt?rewardChipsHTML(nt.coins,nt.gems):'<span class="sub">모든 티어에 도달했어요!</span>'}</div>
        <div class="pv-next-rw-note">${claimableTiers?`받을 수 있는 티어 보상 ${claimableTiers}개 · [티어 보상]에서 수령`:"티어 보상은 티어별 1회 수령할 수 있어요"}</div>
      </div>
      <div class="pv-bonus-note"><b>연승 보너스</b> · 2연승부터 코인 보너스, 3연승마다 보석 +20</div>
      <div class="pv-actions">
        <button class="ds-btn ds-btn-gold" onclick="openTierRewards()">${ic("trophy")} 티어 보상</button>
        <button class="ds-btn ds-btn-glass" onclick="go('ranking')">${ic("star")} 랭킹 보기</button>
      </div>
    </div>
    <div class="pvp-right">
      <div class="pv-right-head">
        <div><span class="pv-right-title">상대 선택</span><span class="pv-right-sub">내 RP ±350 근처 매니저 4명 · 무료 새로고침</span></div>
        <button class="pv-refresh" id="pvpRefresh" onclick="refreshOpps(true)">${ic("refresh")} 새로고침</button>
      </div>
      <div class="pv-grid" id="pvpGrid">${cards}</div>
    </div>
  </div>`;
}
function oppCardHTML(e){
  const o=e.opp, t=PVP.tierById(o.tier);
  const full=S.pvp.dailyCount>=PVP.DAILY_LIMIT;
  const ace=PLAYERS[o.ace]||{name:"-",ovr:0};
  const bats=Object.keys(o.deck).filter(k=>k!=="P").map(k=>PLAYERS[o.deck[k]]).sort((a,b)=>b.ovr-a.ovr).slice(0,2).map(p=>p.name).join(", ");
  return `<div class="opp-card" data-opp="${o.id}">
    <div class="opp-top">
      <div class="opp-ace bust-${bustOf(o.ace)}" style="--tc:${t.color}" aria-hidden="true"></div>
      <div class="opp-id">
        <div class="opp-band-top">${tierBadgeHTML(o.tier,"sm")}<span class="sub" style="font-weight:800">${o.streak>0?`${o.streak}연승 중`:"연승 없음"}</span></div>
        <div class="opp-name">${esc(o.handle)}</div>
        <div class="opp-team">${esc(o.teamName)} · ${o.w}승 ${o.l}패</div>
      </div>
    </div>
    <div class="opp-body">
      <div class="opp-stats"><span style="color:${t.color};font-weight:900">${t.name}</span><span>OVR <b>${o.ovr}</b></span><span style="margin-left:auto">에이스 <b>${esc(ace.name)}</b></span></div>
      <div class="opp-rp-row"><span class="opp-rp">RP<b class="num">${o.rp.toLocaleString()}</b></span><span class="opp-exp"><span class="exp-chip win">승 +${e.gain} RP</span><span class="exp-chip lose">패 -${e.loss} RP</span></span></div>
      <div class="opp-note">주포 ${esc(bats)}</div>
      <button class="ds-btn ds-btn-gold opp-fight" onclick="startPvp('${o.id}')" ${full?"disabled":""}>${full?"오늘 대전 횟수 소진":"대전 시작"}</button>
    </div>
  </div>`;
}
function startPvp(oppId){
  if(S.pvp.dailyCount>=PVP.DAILY_LIMIT){toast(`오늘 대전 횟수를 모두 사용했어요 (${S.pvp.dailyCount}/${PVP.DAILY_LIMIT})`);return}
  const opp=PVP.getOpp(oppId);if(!opp)return;
  if(!Object.keys(S.deck).length)autoDeck(true);
  closeModal();newMatchPvp(opp);tab="game";render();
}
function newMatchPvp(opp){
  if(!Object.keys(S.deck).length)autoDeck(true);
  match={inning:1,half:"top",outs:0,bases:[null,null,null],balls:0,strikes:0,log:[],over:false,bunt:false,
    user:mkSide("내 팀",{...S.deck},true),
    opp:mkSide(opp.handle+" 감독",{...opp.deck},false,opp.roster),
    oppId:null,pvpOppId:opp.id,isPvp:true,
    line:{user:[],opp:[]},cur:{user:0,opp:0}};
  log(`대전 시작! 내 팀(선공) vs ${opp.handle} 감독 (${opp.teamName})`);return match;
}
function finishPvp(u,o,res){
  const out=PVP.settle(S,match.pvpOppId,u>o?"win":u<o?"lose":"draw");
  bumpMission("pvp",1);if(u>o)bumpMission("pvpWin",1);
  const totC=out.coins+out.bonusCoins, totG=out.gems+out.bonusGems;
  S.coins+=totC;S.gems+=totG;
  if(PVP.tierIndex(out.tierAfter)>PVP.tierIndex(out.tierBefore)){
    const nt=PVP.tierById(out.tierAfter);
    addMail({tag:"티어",title:`${nt.name} 티어 달성!`,body:`대전(PvP) RP가 ${nt.min.toLocaleString()}를 넘어 ${nt.name} 티어에 도달했어요.\n\n랭킹 화면의 [티어 보상]에서 ${nt.name} 티어 보상(코인 ${nt.coins.toLocaleString()} · 보석 ${nt.gems})을 받아 가세요.`,coins:0,gems:0,read:false,claimed:true});
  }
  log(`대전 보상: RP ${out.delta>=0?"+":""}${out.delta} · 코인 ${totC.toLocaleString()}${totG?` · 보석 ${totG}`:""}`);
  save();
  if(tab==="game")vGame();
  showGameOverPvp(u,o,res,out);
}
function showGameOverPvp(u,o,res,out){
  const cls=u>o?"win":u<o?"lose":"draw";
  const tierUp=PVP.tierIndex(out.tierAfter)>PVP.tierIndex(out.tierBefore);
  const nt=PVP.tierById(out.tierAfter);
  const totCoins=out.coins+out.bonusCoins, totGems=out.gems+out.bonusGems;
  openModal(`<div class="over-badge ${cls}">${res}</div>
    <div class="over-score num">${u} <span style="font-size:30px;color:var(--ds-text-mid)">-</span> ${o}</div>
    <div class="over-vs">내 팀 vs ${esc(out.opp.name)} 감독 (${esc(out.opp.teamName)}) · 대전(PvP)</div>
    <div class="pv-result-row">
      <div class="pv-result-box"><span>RP</span><b class="num">${out.beforeRp.toLocaleString()} → ${out.afterRp.toLocaleString()}</b><em class="${out.delta>=0?"up":"down"}">${out.delta>=0?"+":""}${out.delta} RP</em></div>
      <div class="pv-result-box"><span>전체 랭킹</span><b class="num">#${out.rankBefore} → #${out.rankAfter}</b><em class="${out.rankAfter<=out.rankBefore?"up":"down"}">${out.rankAfter<out.rankBefore?`▲ ${out.rankBefore-out.rankAfter}위`:out.rankAfter>out.rankBefore?`▼ ${out.rankAfter-out.rankBefore}위`:"변동 없음"}</em></div>
      <div class="pv-result-box"><span>연승</span><b class="num">${out.streak}연승</b><em class="${out.streak>=2?"up":""}">${out.streak>=2?`연승 보너스 +${out.bonusCoins.toLocaleString()} 코인`:`최고 ${out.bestStreak||out.streak}연승`}</em></div>
    </div>
    ${tierUp?`<div class="pv-tierup">티어 승급! ${tierBadgeHTML(out.tierAfter,"lg")} ${nt.name} 달성</div>`:""}
    <div class="over-rewards"><span class="reward-chip">${icGen("g-coin")} +${totCoins.toLocaleString()}</span>${totGems?`<span class="reward-chip gem">${icGen("g-gem")} +${totGems}</span>`:""}</div>
    ${out.bonusCoins||out.bonusGems?`<div class="sub" style="margin-top:4px">연승 보너스 포함 · 기본 보상 코인 ${out.coins.toLocaleString()}${out.gems?`, 보석 ${out.gems}`:""}</div>`:""}
    <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeModal();go('ranking')">랭킹 보기</button><button class="ds-btn ds-btn-gold" onclick="closeModal();go('pvp');refreshOpps(false)">다음 대전</button></div>`,{boxCls:"over-box",kind:"gameover"});
}

/* ===== v1.1.0 RANKING (주간 / 전체 + 내 순위 고정 행) ===== */
function setRankTab(t){rankingTab=t;render()}
function vRanking(){
  const lb=PVP.leaderboard(rankingTab,S), me=lb.me, pv=S.pvp, tier=PVP.tierOf(pv.rp), nt=PVP.nextTier(pv.rp);
  const pct=nt?Math.max(2,Math.min(100,Math.round((pv.rp-tier.min)/(nt.min-tier.min)*100))):100;
  const wkMe=PVP.leaderboard("weekly",S).me;
  const rows=lb.rows.map(r=>{
    const pos=r.rank<=3?`rk-pos p${r.rank}`:"rk-pos";
    return `<tr class="${r.isMe?"me":""} ${r.rank<=3?"r"+r.rank:""}" data-rank="${r.rank}">
      <td><span class="${pos}">${r.rank}</span></td>
      <td><div class="rk-name">${r.isMe?ic("star","emblem"):emblem(r.teamId)}<div style="min-width:0"><div class="rk-name-text">${esc(r.name)}${r.isMe?' <span class="rk-me-tag">내 순위</span>':""}</div><div class="rk-team">${esc(r.teamName)}</div></div></div></td>
      <td>${tierBadgeHTML(r.tier,"sm")}</td>
      <td class="num">${r.ovr}</td>
      <td class="rk-wl">${r.w}승 ${r.l}패</td>
      <td class="rk-rp num">${r.rp.toLocaleString()}</td>
    </tr>`}).join("");
  const tl=PVP.TIERS.map(t=>`<div class="tier-row ${t.id===tier.id?"cur":""}"><span class="tier-badge sm" style="color:${t.color}"><span class="tb-dot"></span>${t.name}</span><span>${t.min===0?"기본":t.min.toLocaleString()+" RP+"} ${pv.rp>=t.min?'<b style="color:#86EFAC">✓</b>':""}</span></div>`).join("");
  $("#app").innerHTML=`<div class="view ranking-view">
    <div class="ds-panel rank-main">
      <div class="rank-head">
        <div class="rank-tabs">
          <button class="rank-tab ${rankingTab==="all"?"on":""}" id="tabRankAll" onclick="setRankTab('all')">전체 랭킹</button>
          <button class="rank-tab ${rankingTab==="weekly"?"on":""}" id="tabRankWeekly" onclick="setRankTab('weekly')">주간 랭킹</button>
        </div>
        <div class="rank-head-right"><span class="pv-demo-badge">연습 · 가상 유저 데이터 (서버 연동 준비됨)</span>
        <button class="ds-btn ds-btn-gold ds-btn-sm" onclick="openTierRewards()">${ic("trophy")} 티어 보상</button></div>
      </div>
      <div class="rank-cap">${rankingTab==="weekly"?"주간 랭킹 · 이번 주 획득 RP 기준 (매주 월요일 초기화)":"전체 랭킹 · 누적 RP 기준 · 대전(PvP) 결과가 즉시 반영돼요"}</div>
      <div class="rank-scroll" id="rankScroll"><table class="rank-table">
        <tr><th style="width:60px">순위</th><th>매니저</th><th style="width:98px">티어</th><th style="width:56px">OVR</th><th style="width:104px">승-패</th><th style="width:84px">RP</th></tr>
        ${rows}</table></div>
      <div class="rank-sticky" id="rankSticky">
        <span class="rs-rank">#${me.rank}</span>
        <span class="rs-name">${esc(me.name)} · ${esc(me.teamName)}</span>
        <span class="rs-val">전적 <b>${me.w}승 ${me.l}패</b></span>
        <span class="rs-val">OVR <b>${me.ovr}</b></span>
        <span class="rs-val rs-rp">${rankingTab==="weekly"?"주간":"전체"} RP <b class="num">${me.rp.toLocaleString()}</b></span>
      </div>
    </div>
    <div class="ds-panel rank-side">
      <div class="pv-me-head"><div class="pv-me-name">${userName?esc(userName):"게스트 감독"}</div>${tierBadgeHTML(tier.id,"lg")}</div>
      <div class="pv-rp-box">
        <div class="pv-rp-top"><span class="pv-rp-label">전체 RP</span><span class="pv-rp-num num">${pv.rp.toLocaleString()}</span></div>
        <div class="tier-prog"><div class="tier-prog-top"><span>${tier.name}</span><span>${nt?`다음 ${nt.name}까지 ${(nt.min-pv.rp).toLocaleString()} RP`:"최고 티어"}</span></div><div class="ds-progress"><i style="width:${pct}%"></i></div></div>
        <div class="pv-rank-line"><span>주간 랭킹</span><b>#${wkMe.rank}</b></div>
        <div class="pv-rank-line"><span>전체 랭킹</span><b>#${me.rank} <span style="font-size:12px;color:var(--ds-text-mid)">/ ${lb.rows.length}명</span></b></div>
      </div>
      <div class="pv-stat-grid">
        <div class="pv-stat"><span>전적</span><b>${pv.w}승 ${pv.l}패</b></div>
        <div class="pv-stat"><span>연승</span><b>${pv.streak}연승</b></div>
        <div class="pv-stat"><span>최고 연승</span><b>${pv.bestStreak||0}</b></div>
      </div>
      <div class="sub" style="font-weight:800;color:var(--ds-cyan-hi);margin-top:2px">티어 현황</div>
      <div class="tier-list">${tl}</div>
      <div class="pv-actions"><button class="ds-btn ds-btn-gold" onclick="openTierRewards()">${ic("trophy")} 티어 보상 안내 · 수령</button></div>
    </div>
  </div>`;
}

/* ===== GACHA ===== */
function poolOf(g){return Object.values(PLAYERS).filter(p=>p.grade===g)}
function oddsRows(){return ODDS.map(([g,pct])=>{const n=poolOf(g).length;return {g,pct,n,per:n?(pct/n):0}})}
function sampleOf(g){return poolOf(g).slice().sort((a,b)=>b.ovr-a.ovr)[0].id}
function modeText(){return (token&&serverOk)?"서버가 확률·재화·천장을 관리합니다.":"로컬 모드: 이 기기에서 같은 규칙으로 추첨합니다."}
function vGacha(){
  const owned=Object.keys(S.cards).sort((a,b)=>eff(b,lv(b)).ovr-eff(a,lv(a)).ovr);
  const samples=["SSR","SR","R","N"].map(g=>sampleOf(g));
  $("#app").innerHTML=`<div class="view gacha-view">
    <div class="gacha-left">
      <div class="ds-panel gacha-compare">
        <div class="compare-head"><div class="h2">카드 등급 비교</div><div class="sub">구단 컬러 · 포지션 · 능력치</div></div>
        <div class="compare-row">${samples.map((id,i)=>`<div class="compare-cell">${fullCard(id,"md",0)}<div class="comp-cap ${["SSR","SR","R","N"][i]}">${["SSR","SR","R","N"][i]} ${ODDS[i][1]}%</div></div>`).join("")}</div>
      </div>
      <div class="ds-panel gacha-owned">
        <div class="owned-head"><div class="h2">보유 카드 <span class="count">${owned.length}종</span></div><div class="sub">타일을 눌러 상세 보기 · 강화는 중복 1장 + 코인 500</div></div>
        <div class="owned-scroll"><div class="owned-grid">${owned.map(id=>{const c=S.cards[id];return `<div class="own-cell">
          <button onclick="openCardDetail('${id}')" aria-label="${esc(PLAYERS[id].name)} 카드 상세" style="display:block;border-radius:12px">${tileCard(id)}</button>
          <button class="own-enh" onclick="enhance('${id}')">${c.lv>=5?"최대 강화":"강화 Lv."+c.lv}</button>
        </div>`}).join("")}</div></div>
      </div>
    </div>
    <div class="ds-panel gacha-side">
      <div class="side-title">카드 뽑기</div>
      <div class="side-sub">10연차 SR 이상 1장 보장</div>
      <div class="pity-box">
        <div class="pity-top"><span>천장 진행</span><b>${S.pity}/30</b></div>
        <div class="ds-progress"><i style="width:${Math.min(100,S.pity/PITY_MAX*100)}%"></i></div>
        <div class="pity-note">30회 이내 SSR 1장 보장 · SSR 획득 시 0으로 초기화</div>
      </div>
      <div class="rate-chips">${ODDS.map(([g,p])=>`<span class="rate-chip ${g}">${g} ${p}%</span>`).join("")}</div>
      <button class="ds-btn ds-btn-gold draw-btn" onclick="draw(10)"><span>10회 뽑기</span><span class="cost">${icGen("g-gem")}540</span><span class="off">10% 할인</span></button>
      <button class="ds-btn ds-btn-glass draw-btn" onclick="draw(1)"><span>1회 뽑기</span><span class="cost">${icGen("g-gem")}60</span></button>
      <button class="ds-btn ds-btn-ghost" style="height:48px;font-size:17px" onclick="openOdds()">${ic("info")} 확률 보기</button>
      <div class="side-note">${modeText()}</div>
      <div class="side-guide">
        <div class="g-row">${ic("card")}<span><b>10연차 10% 할인</b> — 1회 60개, 10회 540개 (정가 600개)</span></div>
        <div class="g-row">${ic("shield")}<span><b>30회 천장</b> — 30회 이내 SSR 1장 보장, 뽑기 결과·확률 보기에서 항상 확인 가능</span></div>
        <div class="g-row">${ic("plus")}<span><b>중복 카드 활용</b> — 중복 1장 + 코인 500으로 LV을 +5까지 강화</span></div>
      </div>
      <div class="spacer"></div>
      <div class="side-foot"><span>보유 카드</span><b>${owned.length}종</b></div>
      <div class="side-foot" style="border-top:none;padding-top:0"><span>현재 천장</span><b>${S.pity}/30</b></div>
    </div>
  </div>`}
function openShortage(cost){openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
  <div class="modal-title center">보석이 부족해요</div>
  <div class="info-text" style="text-align:center">필요한 보석: ${cost.toLocaleString()}개 · 보유: ${S.gems.toLocaleString()}개<br>상점 또는 광고 보상에서 보석을 모아 보세요.</div>
  <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeModal()">닫기</button><button class="ds-btn ds-btn-gold" onclick="closeModal();go('shop')">상점 가기</button></div>`,{boxCls:"confirm-box"})}
function rollLocal(){let g="N";
  if(S.pity>=PITY_MAX-1){g="SSR"}
  else{let r=Math.random()*100;for(const [nm,p] of ODDS){if(r<p){g=nm;break}r-=p}}
  return g}
async function draw(n){
  if(drawing)return;
  const cost=n===1?60:540;
  if(S.gems<cost){openShortage(cost);return}
  drawing=true;
  const before={};Object.keys(S.cards).forEach(id=>before[id]=S.cards[id].n);
  let got=[];
  try{
    if(token&&serverOk){
      const j=await api("/api/gacha","POST",{count:n});S=normalize(j.state);got=j.got;
    }else{
      S.gems-=cost;let hasRare=false;
      for(let i=0;i<n;i++){
        let g=rollLocal();
        if(n===10&&i===9&&!hasRare&&g!=="SSR")g="SR";
        if(g==="SSR"||g==="SR")hasRare=true;
        const pool=poolOf(g),pk=pool[Math.floor(Math.random()*pool.length)];
        got.push(pk.id);S.cards[pk.id]=S.cards[pk.id]||{n:0,lv:0,lb:0,chips:[]};S.cards[pk.id].n++;
        S.pity=g==="SSR"?0:(S.pity+1);
      }
    }
  }catch(e){
    drawing=false;
    openModal(`<div class="modal-title center">뽑기를 진행할 수 없어요</div><div class="info-text" style="text-align:center">${esc(e.message||String(e))}</div><div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal();render()">확인</button></div>`,{boxCls:"confirm-box"});
    return;
  }
  drawing=false;
  bumpMission("gacha",n);
  save();render();
  const isNew=got.map(id=>!(before[id]>0));
  showResultModal(got,isNew,false);
}
function showResultModal(got,isNew,instant){
  const isTen=got.length===10;
  const reduce=(typeof matchMedia==="function")&&matchMedia("(prefers-reduced-motion: reduce)").matches;
  const still=!!instant||reduce;
  const spd=(S.settings&&S.settings.speed==="fast")?0.3:1;
  const delays=got.map((id,i)=>isTen?Math.round(i*75*spd):0);
  const hasSSR=got.some(id=>PLAYERS[id].grade==="SSR");
  const ssrIdx=got.findIndex(id=>PLAYERS[id].grade==="SSR");
  const totalMs=still?0:(isTen?Math.round((got.length*75+520)*spd):Math.round(560*spd));
  const newCount=isNew.filter(Boolean).length;
  resultState={got:got,isNew:isNew};
  openModal(`<div class="result-inner">
    ${(!still&&hasSSR)?`<div class="result-ray" style="animation-delay:${Math.max(0,Math.round(ssrIdx*75*spd))}ms"></div><div class="ssr-flash" style="animation-delay:${Math.max(0,Math.round(ssrIdx*75*spd)+80)}ms"></div>`:""}
    <div class="result-title">${isTen?"10연차 뽑기 결과":"뽑기 결과"}</div>
    <div class="result-grid ${isTen?"":"one"}">${isTen?got.map((id,i)=>`<div class="result-cell ${PLAYERS[id].grade}" style="--d:${still?0:delays[i]}ms">${resultCard(id,isNew[i])}</div>`).join(""):`<div class="result-cell ${PLAYERS[got[0]].grade}" style="--d:0ms"><div class="result-single">${!isNew[0]?'<span class="res-new" style="background:rgba(0,0,0,.75);border:1px solid rgba(255,255,255,.3)">중복</span>':'<span class="res-new">NEW</span>'}${fullCard(got[0],"full")}</div></div>`}</div>
    <div class="result-summary"><span>신규<b>${newCount}</b></span><span>중복<b>${got.length-newCount}</b></span></div>
    <div class="result-btns"><button class="ds-btn ds-btn-ghost" onclick="openOdds()">확률 보기</button><button class="ds-btn ds-btn-gold" onclick="closeModal();render()">확인</button></div>
    <div class="result-rates">${ODDS.map(([g,p])=>`<span>${g} ${p}%</span>`).join("·")}</div>
    <div class="result-pity">30회 천장 SSR 보장 · 10연차 SR 이상 1장 보장 · 현재 천장 ${S.pity}/30</div>
    <button class="result-skip ${still?"hide":""}" id="resultSkip" onclick="skipReveal()">스킵</button>
  </div>`,{cls:"result-modal"+(still?" skip":""),boxCls:"result-box"+(isTen?"":" one"),kind:"result"});
  if(!still){revealTimer=setTimeout(()=>{const sk=$("#resultSkip");if(sk)sk.classList.add("hide");revealTimer=null},totalMs)}
  document.getElementById("modalLayer").dataset.revealMs=String(totalMs);
}
function skipReveal(){const layer=$("#modalLayer");layer.classList.add("skip");const sk=$("#resultSkip");if(sk)sk.classList.add("hide");if(revealTimer){clearTimeout(revealTimer);revealTimer=null}}
function openOdds(){
  if(modalOpen&&$("#modalLayer").dataset.kind==="result"&&resultState){resultReturn={got:resultState.got.slice(),isNew:resultState.isNew.slice()}}
  const rows=oddsRows();
  openModal(`<button class="modal-close" onclick="closeOdds()" aria-label="닫기">${ic("close")}</button>
    <div class="modal-title">확률 보기</div>
    <table class="odds-table">
      <tr><th>등급</th><th>등급 확률</th><th>풀 인원</th><th>카드 1장당 확률</th></tr>
      ${rows.map(r=>`<tr><td><span class="odds-grade ${r.g}">${r.g}</span></td><td><b>${r.pct}%</b></td><td>${r.n}명</td><td><b>${r.per.toFixed(2)}%</b></td></tr>`).join("")}
    </table>
    <div class="odds-notes">
      <div><b>추첨 방식</b> — 먼저 등급 확률(SSR 5% · SR 20% · R 45% · N 30%)로 등급을 정한 뒤, 해당 등급 풀(${rows.map(r=>r.g+" "+r.n+"명").join(" · ")})에서 균등하게 1장을 뽑습니다. 총 144명.</div>
      <div><b>30회 천장</b> — 30회 연속 SSR이 나오지 않으면 30번째 추첨은 SSR로 확정됩니다. SSR을 얻으면 천장 카운트가 0으로 초기화됩니다. (현재 ${S.pity}/30)</div>
      <div><b>10연차 보장</b> — 10연차 뽑기에서는 앞 9장에 SSR·SR이 없으면 10번째 카드가 SR 이상으로 확정됩니다. 10번째 카드가 천장(SSR 확정) 조건이면 SSR이 우선합니다.</div>
      <div><b>적용 범위</b> — 로컬 모드와 서버 뽑기(/api/gacha)가 같은 확률·천장·10연차 보장 규칙을 사용합니다.</div>
    </div>
    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeOdds()">닫기</button></div>`,{kind:"odds"});
}
function closeOdds(){if(resultReturn){const r=resultReturn;resultReturn=null;showResultModal(r.got,r.isNew,true)}else closeModal()}
function enhance(id,fromDetail){
  const c=S.cards[id];if(!c)return;
  if(c.lv>=5){toast("이미 최대 강화(+5)예요");return}
  if(c.n<2){toast("중복 카드가 1장 더 필요해요");return}
  if(S.coins<500){toast("코인이 부족해요 (필요: 500)");return}
  c.n--;c.lv++;S.coins-=500;bumpMission("enh",1);save();
  if(fromDetail){openCardDetail(id)}else{render()}
  toast(`${PLAYERS[id].name} +${c.lv} 강화! 능력치 +2`);
  pulseChip("coin");
}
function lbStars(n){return "★".repeat(Math.max(0,n))+"☆".repeat(Math.max(0,LB_MAX-n))}
function broadKind(id){return PLAYERS[id].pos==="P"?"pit":"bat"}
function chipInventory(kind){return CHIPS.filter(c=>c.kind===kind&&((S.chips&&S.chips[c.id])||0)>0)}
function openCardDetail(id){
  const p=eff(id),t=teamOf(id),c=S.cards[id]||{n:0,lv:0,lb:0,chips:[]};
  const lbv=lb(id), nxt=lbv<LB_MAX?LB_COSTS[lbv+1]:null, chs=chipsOf(id), kind=broadKind(id);
  const slots=[0,1].map(i=>{
    if(i>=skillSlots(id))return `<div class="chip-slot locked"><span class="chip-ico">${ic("lock")}</span><div class="chip-meta"><b>스킬 슬롯 ${i+1}</b><span>한계돌파 1단계에서 개방</span></div></div>`;
    const cid=chs[i];
    if(!cid)return `<div class="chip-slot empty"><span class="chip-ico">${ic("plus")}</span><div class="chip-meta"><b>스킬 슬롯 ${i+1}</b><span>비어 있음 · 스킬 칩을 장착하세요</span></div><button class="ds-btn ds-btn-glass ds-btn-sm" onclick="openChipPicker('${id}',${i})">장착</button></div>`;
    const k=CHIP_BY_ID[cid];
    return `<div class="chip-slot on"><span class="chip-ico">${ic("star")}</span><div class="chip-meta"><b>${k.name}</b><span>${k.desc}</span></div><button class="ds-btn ds-btn-ghost ds-btn-sm" onclick="unequipChip('${id}',${i})">해제</button></div>`;
  }).join("");
  const inv=chipInventory(kind).reduce((a,k)=>a+(S.chips[k.id]||0),0);
  const lbLine=nxt?`다음 한계돌파 +${lbv+1} 필요: 중복 ${nxt.dup}장 + 코인 ${nxt.coins.toLocaleString()}`:"최대 한계돌파(LB +5) 달성";
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="detail-box">
      ${fullCard(id,"full")}
      <div class="detail-info">
        <div class="detail-name">${esc(p.name)}</div>
        <div class="detail-team">${emblem(t.id)}<span>${esc(t.name)} · ${t.league} 리그</span><span class="hand-tag ${handOf(id).h}">${handOf(id).label}</span></div>
        <div class="detail-rows">
          <div class="detail-row"><span>등급 · 포지션</span><b style="color:${gradeColor(p.grade)}">${p.grade} · ${p.pos}</b></div>
          <div class="detail-row"><span>OVR</span><b class="num">${p.ovr}</b></div>
          <div class="detail-row"><span>강화</span><b>LV +${p.lv} / +5</b></div>
          <div class="detail-row"><span>한계돌파</span><b class="detail-lb">${lbStars(lbv)} <span style="font-size:12px;color:var(--ds-text-mid)">${lbv}/5</span></b></div>
          <div class="detail-row"><span>여분 중복</span><b>${c.n}장</b></div>
          <div class="detail-row"><span>보유 ${kind==="pit"?"투수":"타자"} 칩</span><b>${inv}개</b></div>
        </div>
        <div class="chip-slots">${slots}</div>
        <div class="detail-actions">
          <button class="ds-btn ds-btn-gold" onclick="enhance('${id}',true)">${ic("plus")} 강화</button>
          <button class="ds-btn ${lbv<LB_MAX?"ds-btn-gold":"ds-btn-ghost"}" onclick="askLimitBreak('${id}')" ${lbv>=LB_MAX?"disabled":""}>${ic("star")} 한계돌파</button>
          <button class="ds-btn ds-btn-glass" onclick="askSynth('${id}')">${ic("refresh")} 합성</button>
        </div>
        <div class="sub" style="font-size:12px;line-height:1.45">${lbLine}<br>강화: 중복 1장 + 코인 500 → LV +1(최대 +5) · 합성: 중복 ${SYNTH_DUP}장 + 코인 ${SYNTH_COINS} → ${kind==="pit"?"투수":"타자"} 스킬 칩 1개</div>
      </div>
    </div>`,{boxCls:"detail-modal",kind:"detail"});
}
function openChipPicker(cardId,slotIdx){
  if(slotIdx>=skillSlots(cardId)){toast("한계돌파 1단계에서 개방되는 슬롯이에요");return}
  if(slotIdx===1&&chipsOf(cardId).length<1){toast("1번 슬롯에 먼저 장착해 주세요");return}
  const kind=broadKind(cardId),have=chipInventory(kind).filter(k=>chipsOf(cardId).indexOf(k.id)<0);
  const rows=have.map(k=>`<button class="chip-row" data-chip="${k.id}" onclick="equipChip('${cardId}',${slotIdx},'${k.id}')">
    <span class="chip-ico">${ic("star")}</span>
    <span class="chip-meta"><b>${k.name}</b><span>${k.desc}</span></span>
    <span class="chip-count">보유 ${S.chips[k.id]||0}개</span></button>`).join("");
  openSheet(`${esc(PLAYERS[cardId].name)} · 스킬 슬롯 ${slotIdx+1} 장착`,rows?`<div class="sub" style="margin-bottom:8px">${kind==="pit"?"투수 전용":"타자 전용"} 스킬 칩 · 장착 효과는 경기 계산에 바로 반영돼요.</div><div class="chip-list">${rows}</div>`:`<div class="sheet-empty">장착할 수 있는 스킬 칩이 없어요. 카드 상세의 [합성]으로 중복 카드를 스킬 칩으로 바꿀 수 있어요.</div>`);
}
function equipChip(cardId,slotIdx,cid){const c=S.cards[cardId],k=CHIP_BY_ID[cid];if(!c||!k)return;
  if(k.kind!==broadKind(cardId)){toast("포지션에 맞지 않는 스킬 칩이에요");return}
  if(slotIdx>=skillSlots(cardId)){toast("잠긴 슬롯이에요");return}
  if((S.chips[cid]||0)<1){toast("보유한 스킬 칩이 없어요");return}
  if(slotIdx===1&&chipsOf(cardId).length<1){toast("1번 슬롯에 먼저 장착해 주세요");return}
  S.chips[cid]--;if(S.chips[cid]<=0)delete S.chips[cid];
  if(!Array.isArray(c.chips))c.chips=[];
  c.chips[slotIdx]=cid;c.chips=c.chips.filter(Boolean);
  save();closeModal();openCardDetail(cardId);toast(`${k.name} 장착 완료`);sfxPlay("mitt",{vol:.4});
}
function unequipChip(cardId,slotIdx){const c=S.cards[cardId];if(!c||!Array.isArray(c.chips))return;const cid=c.chips[slotIdx];if(!cid)return;
  c.chips.splice(slotIdx,1);S.chips[cid]=(S.chips[cid]||0)+1;save();openCardDetail(cardId);toast("스킬 칩을 해제했어요")}
function askLimitBreak(id){const c=S.cards[id];if(!c)return;const cur=lb(id);if(cur>=LB_MAX){toast("이미 최대 한계돌파예요");return}
  const cost=LB_COSTS[cur+1],p=eff(id),np=eff(id,lv(id),cur+1,chipsOf(id)),gain=np.ovr-p.ovr;
  const okDup=c.n>=cost.dup, okCoin=S.coins>=cost.coins;
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="modal-title center">한계돌파 +${cur+1}</div>
    <div class="sub" style="text-align:center;margin-bottom:10px">${esc(PLAYERS[id].name)} · ${lbStars(cur)} → ${lbStars(cur+1)}</div>
    <div class="confirm-line"><span>OVR</span><b>${p.ovr} → <span style="color:var(--ds-gold-hi)">${np.ovr}</span> (+${gain})</b></div>
    <div class="confirm-line"><span>능력치</span><b>전 능력치 +${gain} (${p.grade} 등급 상승폭)</b></div>
    <div class="confirm-line"><span>필요 중복 카드</span><b style="color:${okDup?"var(--ds-text-hi)":"#FCA5A5"}">${cost.dup}장 (보유 여분 ${c.n}장)</b></div>
    <div class="confirm-line"><span>필요 코인</span><b style="color:${okCoin?"var(--ds-text-hi)":"#FCA5A5"}">${cost.coins.toLocaleString()} (보유 ${S.coins.toLocaleString()})</b></div>
    ${cur+1===1?'<div class="confirm-warn" style="color:var(--ds-gold-hi);font-weight:800">한계돌파 1단계 달성 시 스킬 칩 슬롯 2번이 개방됩니다!</div>':""}
    ${cur+1===LB_MAX?'<div class="confirm-warn" style="color:var(--ds-gold-hi);font-weight:800">최대 한계돌파(★5) 달성!</div>':""}
    <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeModal()">취소</button><button class="ds-btn ds-btn-gold" id="lbConfirmBtn" onclick="doLimitBreak('${id}')" ${okDup&&okCoin?"":"disabled"}>한계돌파 실행</button></div>`,{boxCls:"confirm-box",kind:"limitbreak"});
}
function doLimitBreak(id){const c=S.cards[id];if(!c)return;const cur=lb(id);if(cur>=LB_MAX){toast("이미 최대 한계돌파예요");return}
  const cost=LB_COSTS[cur+1];if(c.n<cost.dup){toast("중복 카드가 부족해요");return}if(S.coins<cost.coins){toast("코인이 부족해요");return}
  const before=eff(id).ovr;c.n-=cost.dup;S.coins-=cost.coins;c.lb=cur+1;const gain=eff(id).ovr-before;bumpMission("enh",1);save();pulseChip("coin");
  sfxPlay("levelup_jingle");openCardDetail(id);toast(`한계돌파 +${c.lb} 달성! OVR +${gain} · 전 능력치 +${gain}`);
}
function askSynth(id){const c=S.cards[id];if(!c)return;const kind=broadKind(id),okDup=c.n>=SYNTH_DUP,okCoin=S.coins>=SYNTH_COINS;
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="modal-title center">중복 카드 합성</div>
    <div class="sub" style="text-align:center;margin-bottom:10px">${esc(PLAYERS[id].name)} · 여분 중복 ${c.n}장 → ${kind==="pit"?"투수":"타자"} 스킬 칩 1개</div>
    <div class="confirm-line"><span>소비 중복 카드</span><b style="color:${okDup?"var(--ds-text-hi)":"#FCA5A5"}">${SYNTH_DUP}장 (보유 여분 ${c.n}장)</b></div>
    <div class="confirm-line"><span>소비 코인</span><b style="color:${okCoin?"var(--ds-text-hi)":"#FCA5A5"}">${SYNTH_COINS.toLocaleString()} (보유 ${S.coins.toLocaleString()})</b></div>
    <div class="confirm-line"><span>합성 결과</span><b>${kind==="pit"?"투수 전용":"타자 전용"} 스킬 칩 1개 (무작위)</b></div>
    <div class="confirm-warn">스킬 칩은 카드 상세의 스킬 슬롯(최대 2개)에 장착해 경기 계산에 반영할 수 있어요.</div>
    <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeModal()">취소</button><button class="ds-btn ds-btn-gold" id="synthConfirmBtn" onclick="doSynth('${id}')" ${okDup&&okCoin?"":"disabled"}>합성하기</button></div>`,{boxCls:"confirm-box",kind:"synth"});
}
function doSynth(id){const c=S.cards[id];if(!c)return;if(c.n<SYNTH_DUP){toast("중복 카드가 부족해요");return}if(S.coins<SYNTH_COINS){toast("코인이 부족해요");return}
  const kind=broadKind(id);c.n-=SYNTH_DUP;S.coins-=SYNTH_COINS;bumpMission("enh",1);
  const pool=chipsOfKind(kind),k=pool[Math.floor(Math.random()*pool.length)];
  S.chips=S.chips||{};S.chips[k.id]=(S.chips[k.id]||0)+1;save();pulseChip("coin");sfxPlay("levelup_jingle",{vol:.6});
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="modal-title center">합성 성공!</div>
    <div class="chip-row" style="margin:6px 0 12px"><span class="chip-ico">${ic("star")}</span><span class="chip-meta"><b>${k.name}</b><span>${k.desc}</span></span><span class="chip-count">보유 ${S.chips[k.id]}개</span></div>
    <div class="info-text" style="text-align:center">${esc(PLAYERS[id].name)}의 중복 카드로 <b>${kind==="pit"?"투수":"타자"} 스킬 칩</b>을 만들었어요.<br>카드 상세의 스킬 슬롯에서 장착할 수 있어요.</div>
    <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeModal();render();openCardDetail('${id}')">카드로 돌아가기</button><button class="ds-btn ds-btn-gold" onclick="closeModal();render()">확인</button></div>`,{boxCls:"confirm-box",kind:"synthResult"});
}

/* ===== DECK ===== */
function autoDeck(silent){
  const used=new Set();
  SLOT_ORDER.forEach(s=>{
    const pool=Object.keys(S.cards).filter(id=>!used.has(id)&&(PLAYERS[id].pos===s||(s!=="P"&&PLAYERS[id].pos!=="P")))
      .sort((a,b)=>(PLAYERS[b].pos===s)-(PLAYERS[a].pos===s)||eff(b,lv(b)).ovr-eff(a,lv(a)).ovr);
    if(pool[0]){S.deck[s]=pool[0];used.add(pool[0])}
  });
  if(!silent)save();
}
function teamPower(){let t=0;SLOT_ORDER.forEach(s=>{if(S.deck[s]&&S.cards[S.deck[s]])t+=eff(S.deck[s],lv(S.deck[s])).ovr});return t}
function lineupCount(){return SLOT_ORDER.filter(s=>S.deck[s]&&S.cards[S.deck[s]]).length}
function selectSlot(s){selSlot=selSlot===s?null:s;render()}
function pickCard(id){
  if(!selSlot){toast("먼저 필드의 슬롯을 선택하세요");return}
  const pos=selSlot;for(const s of SLOT_ORDER)if(S.deck[s]===id)delete S.deck[s];
  S.deck[pos]=id;selSlot=null;save();render();toast(`${pos} 슬롯에 ${PLAYERS[id].name} 배치`);
}
function benchRow(id,inDeck){
  const p=eff(id,lv(id)),t=teamOf(id);
  const matchCls=(selSlot&&PLAYERS[id].pos===selSlot)?"match":"";
  return `<button class="bench-row ${matchCls} ${inDeck?"indeck":""}" onclick="pickCard('${id}')">
    <span class="bench-bust bust-${bustOf(id)}" style="--tc:${t.color}"></span>
    <span class="bench-pos">${p.pos}</span>
    <span class="hand-tag ${handOf(id).h}">${handOf(id).label}</span>
    <span class="bench-name">${esc(p.name)}</span>
    ${selSlot&&PlayersMismatch(id)?'<span class="bench-mismatch">포지션 외</span>':""}
    <span class="bench-grade ${p.grade}">${p.grade}</span>
    <span class="bench-ovr num">${p.ovr}</span>
  </button>`;
}
function PlayersMismatch(id){return selSlot&&PLAYERS[id].pos!==selSlot}
function setLineupTab(t){lineupTab=t;selSlot=null;render()}
function moveBatting(i,d){const j=i+d;if(j<0||j>=S.batting.length)return;const a=S.batting.slice();const t=a[i];a[i]=a[j];a[j]=t;S.batting=a;save();render();toast(`타순 ${j+1}번으로 이동`)}
function vOrderPanel(){
  const rows=S.batting.map((sl,i)=>{
    const id=S.deck[sl];
    if(!id||!S.cards[id])return `<div class="ord-row"><span class="ord-no">${i+1}번</span><span class="bench-name" style="opacity:.5">${sl} 슬롯 비어 있음</span></div>`;
    const p=eff(id),h=handOf(id);
    return `<div class="ord-row" data-order="${i+1}" data-slot="${sl}">
      <span class="ord-no">${i+1}번</span>
      <span class="bench-bust bust-${bustOf(id)}" style="--tc:${teamOf(id).color}"></span>
      <span class="bench-name" title="${esc(p.name)} · ${p.pos}">${esc(p.name)}</span>
      <span class="hand-tag ${h.h}">${h.label}</span>
      <b class="bench-ovr num">${p.ovr}</b>
      <button class="ord-btn" onclick="moveBatting(${i},-1)" ${i===0?"disabled":""} aria-label="${i+1}번 타자를 위로">▲</button>
      <button class="ord-btn" onclick="moveBatting(${i},1)" ${i===S.batting.length-1?"disabled":""} aria-label="${i+1}번 타자를 아래로">▼</button>
    </div>`}).join("");
  return `<div class="bench-sec">타순 편집 · 1번(선두) → 9번</div>${rows}<div class="order-note">▲▼ 버튼으로 1~9번 타순을 조정합니다. 변경한 타순은 다음 경기 공격 순서에 바로 적용됩니다.</div>`;
}
function bullpenList(){const st=S.deck.P;const owned=Object.keys(S.cards).filter(id=>PLAYERS[id].pos==="P"&&id!==st);
  const bp=(S.bullpen||[]).filter(id=>S.cards[id]&&PLAYERS[id].pos==="P"&&id!==st);
  const rest=owned.filter(id=>bp.indexOf(id)<0).sort((a,b)=>eff(b).ovr-eff(a).ovr);
  return bp.concat(rest)}
function vStaffPanel(){
  const st=S.deck.P;
  const mk=(id,badge,badgeCls,actions)=>{const p=eff(id),h=handOf(id);return `<div class="staff-row" data-pitcher="${id}">
    <span class="staff-badge ${badgeCls}">${badge}</span>
    <span class="bench-bust bust-${bustOf(id)}" style="--tc:${teamOf(id).color}"></span>
    <div class="staff-main">
      <div class="staff-top"><span class="staff-name" title="${esc(p.name)}">${esc(p.name)}</span><span class="hand-tag ${h.h}">${h.label}</span><b class="staff-ovr num">${p.ovr}</b></div>
      <div class="staff-actions">${actions||""}</div>
    </div></div>`};
  const starterRow=(st&&S.cards[st])?mk(st,"선발","starter",'<span class="staff-pin">현재 선발 투수 · 경기 시작 시 자동 등판</span>'):'<div class="bench-empty">선발 투수가 없어요. P 슬롯에 투수를 배치하세요.</div>';
  const bp=(S.bullpen||[]).filter(id=>S.cards[id]&&PLAYERS[id].pos==="P"&&id!==st);
  const bpRows=bp.map((id,i)=>mk(id,"불펜 "+(i+1),"bull",
    `<button class="ord-btn" onclick="moveBullpen(${i},-1)" ${i===0?"disabled":""} aria-label="불펜 위로">▲</button><button class="ord-btn" onclick="moveBullpen(${i},1)" ${i===bp.length-1?"disabled":""} aria-label="불펜 아래로">▼</button><button class="staff-btn off" onclick="toggleBullpen('${id}')">불펜 제외</button>`)).join("");
  const others=Object.keys(S.cards).filter(id=>PLAYERS[id].pos==="P"&&id!==st&&bp.indexOf(id)<0).sort((a,b)=>eff(b).ovr-eff(a).ovr);
  const otherRows=others.map(id=>mk(id,"대기","wait",`<button class="staff-btn" onclick="toggleBullpen('${id}')">불펜 등록</button><button class="staff-btn off" onclick="setStarter('${id}')">선발로</button>`)).join("");
  return `<div class="bench-sec">선발 투수</div>${starterRow}
    <div class="bench-sec" style="margin-top:8px">불펜진 ${bp.length}/${BULLPEN_MAX}</div>${bpRows||'<div class="bench-empty">등록된 불펜 투수가 없어요</div>'}
    <div class="bench-sec" style="margin-top:8px">대기 투수</div>${otherRows||'<div class="bench-empty">대기 중인 투수가 없어요</div>'}
    <div class="order-note">불펜은 최대 5명. 경기 수비 중 [투수교체]에서 불펜 등록 순서대로 등판하고, 미등록 시 보유 투수 OVR 순으로 자동 등판합니다.</div>`;
}
function setStarter(id){if(!S.cards[id]||PLAYERS[id].pos!=="P")return;const old=S.deck.P;if(old===id)return;
  S.deck.P=id;S.bullpen=(S.bullpen||[]).filter(x=>x!==id);
  if(old&&S.cards[old]&&S.bullpen.indexOf(old)<0&&S.bullpen.length<BULLPEN_MAX)S.bullpen.unshift(old);
  save();render();toast(`${PLAYERS[id].name} 선발 등판`)}
function toggleBullpen(id){if(id===S.deck.P){toast("선발 투수는 불펜으로 옮길 수 없어요");return}
  if(!S.cards[id]||PLAYERS[id].pos!=="P")return;
  if(!Array.isArray(S.bullpen))S.bullpen=[];
  const i=S.bullpen.indexOf(id);
  if(i>=0)S.bullpen.splice(i,1);
  else{if(S.bullpen.length>=BULLPEN_MAX){toast(`불펜은 최대 ${BULLPEN_MAX}명까지 등록할 수 있어요`);return}S.bullpen.push(id)}
  save();render();toast(i>=0?`${PLAYERS[id].name} 불펜 제외`:`${PLAYERS[id].name} 불펜 등록`)}
function moveBullpen(i,d){const j=i+d;if(j<0||j>=S.bullpen.length)return;const a=S.bullpen.slice();const t=a[i];a[i]=a[j];a[j]=t;S.bullpen=a;save();render()}
function vDeck(){
  if(!Object.keys(S.deck).length)autoDeck(true);
  const inDeck=new Set(SLOT_ORDER.map(s=>S.deck[s]).filter(Boolean));
  const allOwned=Object.keys(S.cards);
  let body="";
  if(lineupTab==="order"){ body=vOrderPanel(); }
  else if(lineupTab==="staff"){ body=vStaffPanel(); }
  else if(selSlot){
    const list=allOwned.slice().sort((a,b)=>(PLAYERS[b].pos===selSlot)-(PLAYERS[a].pos===selSlot)||eff(b).ovr-eff(a).ovr);
    body=`<div class="bench-sec">${selSlot} 슬롯 · 전체 보유 카드 ${list.length}장</div>${list.map(id=>benchRow(id,inDeck.has(id))).join("")}`;
  }else{
    const bench=allOwned.filter(id=>PLAYERS[id].pos!=="P"&&!inDeck.has(id)).sort((a,b)=>eff(b).ovr-eff(a).ovr);
    const pitchers=allOwned.filter(id=>PLAYERS[id].pos==="P").sort((a,b)=>(inDeck.has(b)?1:0)-(inDeck.has(a)?1:0)||eff(b).ovr-eff(a).ovr);
    body=`<div class="bench-sec">벤치</div>${bench.length?bench.map(id=>benchRow(id,false)).join(""):'<div class="bench-empty">벤치에 대기 중인 타자가 없어요</div>'}
      <div class="bench-sec" style="margin-top:8px">투수진</div>${pitchers.map(id=>benchRow(id,inDeck.has(id))).join("")}`;
  }
  const slots=SLOT_ORDER.map(s=>{const id=S.deck[s],pos=SLOT_POS[s]||[0,0];
    return `<button class="deck-slot ${selSlot===s?"sel":""}" style="left:${pos[0]}px;top:${pos[1]}px" onclick="selectSlot('${s}')" aria-label="${s} 슬롯 선택">
      ${id&&S.cards[id]?slotCard(id):`<div class="ds-slot-empty"><b>${s}</b><span>비어 있음</span></div>`}
    </button>`}).join("");
  const hint=lineupTab==="order"?"▲▼ 버튼으로 1~9번 타순을 조정하세요":lineupTab==="staff"?"선발 투수와 불펜진(최대 5명)을 정하세요":(selSlot?`${selSlot} 슬롯에 넣을 선수를 선택하세요`:"슬롯을 누른 뒤 오른쪽 선수를 선택하세요");
  $("#app").innerHTML=`<div class="view deck-view">
    <div class="deck-top">
      <div class="deck-count">라인업 <b>${lineupCount()}/10</b></div>
      <div class="deck-power"><span>팀 전투력</span><b class="num">${teamPower().toLocaleString()}</b></div>
      <div class="deck-hint">${hint}</div>
    </div>
    <div class="deck-main">
      <div class="deck-field bg-field">${slots}</div>
      <div class="ds-panel deck-bench">
        <div class="bench-tabs">
          <button class="bench-tab ${lineupTab==="bench"?"on":""}" id="tabLineupBench" onclick="setLineupTab('bench')">선수</button>
          <button class="bench-tab ${lineupTab==="order"?"on":""}" id="tabLineupOrder" onclick="setLineupTab('order')">타순</button>
          <button class="bench-tab ${lineupTab==="staff"?"on":""}" id="tabLineupStaff" onclick="setLineupTab('staff')">투수진</button>
        </div>
        <div class="bench-scroll">${body}</div>
        ${lineupTab==="bench"?`<button class="ds-btn ds-btn-gold bench-auto" onclick="autoDeck();selSlot=null;render()">자동 편성</button>`:""}
      </div>
    </div>
  </div>`}

/* ===== MATCH ENGINE ===== */
function aiLineup(team){const ids=Object.keys(PLAYERS).filter(id=>PLAYERS[id].team===team.id);const deck={},used=new Set();
  SLOT_ORDER.forEach(s=>{const p=ids.filter(id=>!used.has(id)&&PLAYERS[id].pos===s).sort((a,b)=>PLAYERS[b].ovr-PLAYERS[a].ovr)[0]||ids.find(id=>!used.has(id));deck[s]=p;used.add(p)});
  return deck}
function battingOrder(slots,deck){const src=(Array.isArray(slots)&&slots.length)?slots:SLOT_ORDER.slice(1);const seen=new Set(),out=[];
  src.forEach(x=>{if(x!=="P"&&deck[x]&&!seen.has(x)){seen.add(x);out.push(deck[x])}});
  SLOT_ORDER.slice(1).forEach(x=>{if(deck[x]&&!seen.has(x)){seen.add(x);out.push(deck[x])}});
  return out}
function mkSide(name,deck,isUser,pool){const order=battingOrder(isUser?S.batting:null,deck);return {name,deck,order,idx:0,score:0,hits:0,err:0,
  pitcher:deck.P,pitchCount:0,usedPitchers:new Set([deck.P]),isUser,ipOuts:0,reliefOuts:{},starter:deck.P,reliefPool:pool||null}}
function newMatch(oppId){if(!Object.keys(S.deck).length)autoDeck(true);const opp=TEAMS.find(t=>t.id===oppId)||TEAMS[(S.season.game-1)%12];
  match={inning:1,half:"top",outs:0,bases:[null,null,null],balls:0,strikes:0,log:[],over:false,bunt:false,
    user:mkSide("내 팀",{...S.deck},true),opp:mkSide(opp.name,aiLineup(opp),false),oppId:opp.id,line:{user:[],opp:[]},cur:{user:0,opp:0}};
  log(`경기 시작! 내 팀(선공) vs ${opp.name}`);return match}
function batSide(){return match.half==="top"?match.user:match.opp}
function defSide(){return match.half==="top"?match.opp:match.user}
function curBatter(){const s=batSide();return s.order[s.idx%9]}
function curPitcher(){return defSide().pitcher}
function sideEff(id,side){return side.isUser?eff(id):eff(id,0,0,[])}
function pEff(id){return sideEff(id,defSide())}
function bEff(id){return sideEff(id,batSide())}
function log(t){match.log.unshift(t);if(!fastSim)updateLogBox()}
function updateLogBox(){const el=$("#logLines");if(el)el.innerHTML=match.log.slice(0,2).map(l=>`<div class="log-line">${esc(l)}</div>`).join("")}
function stat(id){S.stats[id]=S.stats[id]||{pa:0,ab:0,h:0,hr:0,rbi:0,bb:0,k:0,sb:0,ipOuts:0,er:0,kp:0,w:0,l:0,sv:0};return S.stats[id]}
function fatigue(){const p=pEff(curPitcher());return Math.max(0,(defSide().pitchCount-(60+p.sta))/100)}
function pitch(){if(!match||match.over)return;const b=bEff(curBatter()),p=pEff(curPitcher());defSide().pitchCount++;
  if(match.bunt){match.bunt=false;return buntPlay(b,p)}
  /* v1.2.0: 좌/우 상성(platoon) + 스킬 칩 조건 효과를 실제 타석 계산에 반영 */
  const bf=chipFx(b),pf=chipFx(p),edge=platoonEdge(b.id,p.id);
  let batV=b.bat,powV=b.pow,pitV=p.pit,ctlV=p.ctl;
  if(bf.clutch&&(match.inning>=7||match.bases[2])){batV+=8;powV+=8}
  if(pf.closer&&match.inning>=8){pitV+=8;ctlV+=8}
  if(pf.lefty&&handOf(b.id).h==="L"){pitV+=8}
  const fat=Math.max(0,(defSide().pitchCount-(60+p.sta))/100)*pf.fatigue;
  const diff=(batV-pitV)/100+fat*.5+edge*.04;let r=Math.random();
  const pBall=.34-ctlV/500, pStrike=.42+(pitV-batV)/400-edge*.012+pf.k*1.2;
  if(r<pBall){match.balls++;log(`볼 (${match.balls}-${match.strikes}) ${b.name}`);if(match.balls>=4)return endPA("bb")}
  else if(r<pBall+pStrike){const foul=Math.random()<.38;if(foul&&match.strikes<2){match.strikes++;log(`파울 (${match.balls}-${match.strikes})`);sfxPlay("foul")}
    else if(foul){log(`파울 (카운트 유지 ${match.balls}-${match.strikes})`);sfxPlay("foul")}
    else{match.strikes++;log(`${Math.random()<.5?"헛스윙":"루킹"} 스트라이크 (${match.balls}-${match.strikes})`);
      if(match.strikes>=3)return endPA("k");sfxPlay("strike",{vol:.55})}}
  else return inPlay(b,p,diff,(bf.hr||0)+edge*.006);
  renderGame()}
function buntPlay(b,p){const r=Math.random();if(r<.62&&match.bases.some(Boolean)){log(`번트 성공! ${b.name} 희생번트`);
    advance(1,true);match.outs++;recordPA("out");nextBatter()}else if(r<.8){log(`번트 안타! ${b.name}`);hitAdvance(1,b);recordPA("h",1);nextBatter()}
  else{log(`번트 실패, 아웃`);match.outs++;recordPA("out");nextBatter()}afterOuts()}
function inPlay(b,p,diff,hrBonus){let r=Math.random();const hr=Math.max(.006,.035+b.pow/2500+diff*.12+(hrBonus||0)), hit=.24+diff*.35;
  if(r<hr)return endPA("hr");r-=hr;if(r<hit*.18)return endPA("2b");r-=hit*.18;if(r<hit*.04)return endPA("3b");r-=hit*.04;
  if(r<hit*.78)return endPA("1b");if(r<hit*.84)return endPA("err");
  if(match.bases[0]&&match.outs<2&&Math.random()<.28)return endPA("dp");
  if(match.bases[2]&&match.outs<2&&Math.random()<.45)return endPA("sf");
  return endPA("out")}
function scoreRuns(n){if(n<=0)return;const s=batSide();s.score+=n;match.cur[s.isUser?"user":"opp"]+=n;
  if(s.isUser)stat(curBatter()).rbi+=n;log(`${n}득점! ${match.user.score} - ${match.opp.score}`)}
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
  else if(kind==="k"){log(`삼진 아웃 ${b.name}`);match.outs++;sfxPlay("strike")}
  else if(kind==="hr"){const hrRuns=match.bases.filter(Boolean).length+1;log(`홈런! ${b.name} (${hrRuns}점)`);hitAdvance(4,b);
    sfxPlay("bat_homerun");sfxPlay("crowd_big");sfxPlay("homerun_jingle");if(!fastSim)playHrFx(b,hrRuns)}
  else if(kind==="3b"){log(`3루타! ${b.name}`);hitAdvance(3,b);sfxPlay("bat_extra");sfxPlay("crowd_cheer")}
  else if(kind==="2b"){log(`2루타! ${b.name}`);hitAdvance(2,b);sfxPlay("bat_extra");sfxPlay("crowd_cheer")}
  else if(kind==="1b"){log(`안타 ${b.name}`);hitAdvance(1,b);sfxPlay("bat_line");sfxPlay("crowd_cheer",{vol:.3})}
  else if(kind==="err"){log(`수비 실책으로 출루 ${b.name}`);defSide().err++;hitAdvance(1,b);batSide().hits--;sfxPlay("mitt")}
  else if(kind==="dp"){log(`병살타! ${b.name}`);match.bases[0]=null;match.outs+=2;sfxPlay("mitt")}
  else if(kind==="sf"){log(`희생플라이 ${b.name}`);match.bases[2]=null;scoreRuns(1);match.outs++;sfxPlay("mitt")}
  else{log(`${["땅볼","뜬공","라인드라이브"][Math.floor(Math.random()*3)]} 아웃 ${b.name}`);match.outs++;sfxPlay("mitt")}
  nextBatter();afterOuts()}
function nextBatter(){batSide().idx++;match.balls=0;match.strikes=0}
function afterOuts(){if(checkEnd())return renderGame();
  if(match.outs>=3){const s=batSide();match.line[s.isUser?"user":"opp"].push(match.cur[s.isUser?"user":"opp"]);
    match.cur={user:0,opp:0};log(`--- ${match.inning}회${match.half==="top"?"초":"말"} 종료 (${match.user.score}-${match.opp.score}) ---`);
    const d=defSide();d.ipOuts+=3;if(d.isUser){stat(d.pitcher).ipOuts+=3;d.reliefOuts[d.pitcher]=(d.reliefOuts[d.pitcher]||0)+3}
    match.outs=0;match.bases=[null,null,null];match.balls=match.strikes=0;
    if(match.half==="top")match.half="bottom";else{match.half="top";match.inning++}
    aiPitchChange();maybeClutchFx()}
  renderGame()}
function checkEnd(){const u=match.user.score,o=match.opp.score;
  if(match.inning>=9&&match.half==="bottom"&&u<o){finish();return true}
  if(match.inning>9&&match.half==="top"&&u!==o){finish();return true}
  if(match.inning>=12&&match.half==="bottom"){finish();return true}
  return false}
function aiPitchChange(){const d=defSide();if(d.isUser)return;if(d.pitchCount>95||(match.inning>=8&&d.pitcher===d.starter)){
  const pool=d.reliefPool?d.reliefPool.filter(id=>PLAYERS[id].pos==="P"&&!d.usedPitchers.has(id)):Object.keys(PLAYERS).filter(id=>PLAYERS[id].team===match.oppId&&PLAYERS[id].pos==="P"&&!d.usedPitchers.has(id));
  if(pool.length){d.pitcher=pool[0];d.usedPitchers.add(pool[0]);d.pitchCount=0;log(`상대 투수 교체: ${PLAYERS[pool[0]].name}`)}}}
function canSteal(){if(!match||match.over||!batSide().isUser)return false;const B=match.bases;
  if(B[0]&&!B[1])return true;if(B[1]&&!B[2])return true;return false}
function steal(){
  const i=match.bases[0]?0:match.bases[1]?1:-1;
  if(i<0||match.bases[i+1]){toast("도루할 주자가 없어요");return}
  const isU=batSide().isUser;const runner=match.bases[i],sp=(isU?eff(runner):eff(runner,0,0,[])).spd,cs=isU?chipFx(eff(runner)).steal:0;
  if(Math.random()<.55+sp/250+cs){match.bases[i+1]=runner;match.bases[i]=null;log(`도루 성공! ${PLAYERS[runner].name}`);if(batSide().isUser)stat(runner).sb++}
  else{match.bases[i]=null;match.outs++;log(`도루 실패! ${PLAYERS[runner].name} 아웃`);afterOuts();return}
  renderGame()}
function changePitcher(id){const d=defSide();if(!d.isUser){toast("수비 이닝에만 투수를 교체할 수 있어요");return}
  if(d.usedPitchers.has(id)){toast("이미 등판한 투수예요");return}
  d.pitcher=id;d.usedPitchers.add(id);d.pitchCount=0;log(`투수 교체: ${PLAYERS[id].name}`);renderGame()}
function pinchHit(id){const s=batSide();if(!s.isUser)return;const i=s.idx%9;
  if(!s.order.includes(id)&&!S.cards[id])return;
  log(`대타 ${PLAYERS[id].name} (교체: ${PLAYERS[s.order[i]].name})`);s.order[i]=id;match.balls=match.strikes=0;renderGame()}
function simPA(){let guard=0;const idx=batSide().idx,half=match.half,inn=match.inning;
  while(!match.over&&guard++<30){pitch();if(batSide().idx!==idx||match.half!==half||match.inning!==inn)break}}
function simHalf(){const half=match.half,inn=match.inning;let g=0;
  while(!match.over&&match.half===half&&match.inning===inn&&g++<60)simPA()}
function simAll(){let g=0;while(match&&!match.over&&g++<200)simHalf()}
function finish(){if(match.over)return;match.over=true;const u=match.user.score,o=match.opp.score;
  const res=u>o?"승리":u<o?"패배":"무승부";log(`경기 종료 ${u}-${o} ${res}`);
  const up=match.user.pitcher,starterId=match.user.starter;
  if(u>o){stat(match.user.ipOuts>=15?starterId:up).w++;if(up!==starterId&&o>=u-3)stat(up).sv++}
  if(u<o)stat(starterId).l++;
  if(match.isPvp){finishPvp(u,o,res);return}
  bumpMission("match",1);
  S.season.game++;if(u>o)S.season.w++;else if(u<o)S.season.l++;else S.season.d++;
  const T=S.season.table;T[match.oppId]=T[match.oppId]||{w:0,l:0,d:0};
  if(u>o)T[match.oppId].l++;else if(u<o)T[match.oppId].w++;else T[match.oppId].d++;
  const others=TEAMS.filter(t=>t.id!==match.oppId).sort(()=>Math.random()-.5);
  for(let i=0;i+1<others.length;i+=2){const a=others[i],b=others[i+1];
    const win=Math.random()<.5?a:b,lose=win===a?b:a;T[win.id].w++;T[lose.id].l++}
  const reward=u>o?800:u<o?300:500;S.coins+=reward;if(u>o)S.gems+=20;
  log(`보상: 코인 ${reward}${u>o?", 보석 20":""}`);
  save();
  if(token&&serverOk)api("/api/reward","POST",{coins:0,gems:0}).catch(()=>{});
  if(tab==="game")vGame();
  showGameOver(u,o,res,reward)}
function showGameOver(u,o,res,reward){
  const cls=u>o?"win":u<o?"lose":"draw";
  openModal(`<div class="over-badge ${cls}">${res}</div>
    <div class="over-score num">${u} <span style="font-size:30px;color:var(--ds-text-mid)">-</span> ${o}</div>
    <div class="over-vs">내 팀 vs ${esc(match?match.opp.name:"")}</div>
    <div class="over-rewards"><span class="reward-chip">${icGen("g-coin")} +${reward.toLocaleString()}</span>${u>o?`<span class="reward-chip gem">${icGen("g-gem")} +20</span>`:""}</div>
    <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeModal();if(tab==='game')render()">확인</button><button class="ds-btn ds-btn-gold" onclick="closeModal();go('season')">시즌 순위 보기</button></div>`,{boxCls:"over-box",kind:"gameover"})}
/* ===== GAME VIEW ===== */
function miniDiamond(){const B=match.bases;
  return `<div class="mini-diamond"><svg viewBox="0 0 84 66" aria-hidden="true"><path d="M42 12 66 33 42 54 18 33Z" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1.5"/></svg>
    <span class="md-base b2 ${B[1]?"occ":""}"></span><span class="md-base b3 ${B[2]?"occ":""}"></span><span class="md-base b1 ${B[0]?"occ":""}"></span><span class="md-base hm"></span></div>`}
function lineScoreTable(){const n=Math.max(9,match.line.user.length,match.line.opp.length);
  const row=(label,arr,side)=>`<tr><td>${label}</td>${Array.from({length:n},(_,i)=>`<td>${arr[i]!==undefined?arr[i]:(match.inning===i+1&&!match.over?match.cur[side]:"-")}</td>`).join("")}<td><b style="color:var(--ds-gold)">${side==="user"?match.user.score:match.opp.score}</b></td><td>${side==="user"?match.user.hits:match.opp.hits}</td><td>${side==="user"?match.user.err:match.opp.err}</td></tr>`;
  return `<table class="ds-table line-table"><tr><th>팀</th>${Array.from({length:n},(_,i)=>`<th>${i+1}</th>`).join("")}<th>R</th><th>H</th><th>E</th></tr>${row("내 팀",match.line.user,"user")}${row(esc(match.opp.name),match.line.opp,"opp")}</table>`}
function vGame(){
  if(!match)newMatch();
  const b=curBatter(),p=curPitcher(),bat=batSide(),def=defSide(),B=match.bases;
  const bh=handOf(b),ph=handOf(p),edge=platoonEdge(b,p),role=def.pitcher===def.starter?"선발":"불펜",ci=clutchInfo();
  const defPos=Object.entries(def.deck).filter(([s])=>s!=="DH").map(([s,id])=>`${s} ${PLAYERS[id].name}`).join(" · ");
  const canBunt=bat.isUser&&!match.over, canPinch=bat.isUser&&!match.over, canChangeP=def.isUser&&!match.over, cs=canSteal();
  $("#app").innerHTML=`<div class="view game-view${ci?" clutch-on":""}">
    <div class="game-vignette"></div>
    <button class="score-bar" onclick="openLineScore()" aria-label="스코어보드 확대">
      <div class="sb-side">내 팀</div>
      <div class="sb-mid"><div class="sb-score num">${match.user.score}</div><div class="sb-inning">${match.inning}회 ${match.half==="top"?"초":"말"}</div><div class="sb-score num">${match.opp.score}</div></div>
      <div class="sb-side away">${esc(match.opp.name)}</div>
    </button>
    ${ci?`<div class="clutch-ribbon" id="clutchRibbon"><b>${ci.title}</b><span>${esc(ci.sub)}</span></div>`:""}
    <div class="game-hud">
      <div class="g-widget g-players">
        <div class="g-prow"><span class="g-tag bat">타자</span><span class="ell">${esc(PLAYERS[b].name)} · ${PLAYERS[b].pos}</span><span class="hand-tag ${bh.h}">${bh.label}</span><span class="plat-badge ${edge>0?"up":"down"}">상성 ${edge>0?"우세 ▲":"불리 ▼"}</span></div>
        <div class="g-prow"><span class="g-tag pit">투수</span><span class="ell">${esc(PLAYERS[p].name)}<span class="pitch-c"> · ${def.pitchCount}구</span></span><span class="hand-tag ${ph.h}">${ph.label}</span><span class="role-chip">${def.isUser?role:"상대 "+(def.pitcher===def.starter?"선발":"불펜")}</span></div>
      </div>
      <div class="g-widget g-count">
        <div class="cnt-group"><span class="cnt-letter b">B</span><div class="cnt-dots">${[0,1,2].map(i=>`<i class="cnt-dot ${i<Math.min(match.balls,3)?"on b":""}"></i>`).join("")}</div><span class="cnt-val num">${match.balls}</span></div>
        <div class="cnt-group"><span class="cnt-letter s">S</span><div class="cnt-dots">${[0,1,2].map(i=>`<i class="cnt-dot ${i<Math.min(match.strikes,3)?"on s":""}"></i>`).join("")}</div><span class="cnt-val num">${match.strikes}</span></div>
        <div class="cnt-group"><span class="cnt-letter o">O</span><div class="cnt-dots">${[0,1,2].map(i=>`<i class="cnt-dot ${i<Math.min(match.outs,3)?"on o":""}"></i>`).join("")}</div><span class="cnt-val num">${match.outs}</span></div>
      </div>
      <div class="g-widget g-bases">${miniDiamond()}<div class="md-labels"><span class="${B[1]?"on":""}">2루</span><span class="${B[2]?"on":""}">3루</span><span class="${B[0]?"on":""}">1루</span></div></div>
    </div>
    <button class="game-log" onclick="openFullLog()" aria-label="전체 경기 로그 보기">
      <span class="log-tag">중계</span>
      <div class="log-lines" id="logLines">${match.log.slice(0,2).map(l=>`<div class="log-line">${esc(l)}</div>`).join("")}</div>
      <span class="log-more">전체 기록</span>
    </button>
    ${match.over?(match.isPvp?`<div class="game-over-bar"><button class="ds-btn ds-btn-gold" onclick="closeModal();go('pvp');refreshOpps(false)">다음 대전</button><button class="ds-btn ds-btn-glass" onclick="go('ranking')">랭킹 보기</button></div>`:`<div class="game-over-bar"><button class="ds-btn ds-btn-gold" onclick="match=null;render()">다음 경기</button><button class="ds-btn ds-btn-glass" onclick="go('season')">시즌 순위 보기</button></div>`):
    `<div class="action-bar">
      <button class="act-btn gold" onclick="pitch()">${ic("ball")}<span>투구</span></button>
      <button class="act-btn ${cs?"":"off"}" onclick="onSteal()">${ic("steal")}<span>도루</span></button>
      <button class="act-btn ${canBunt?"":"off"}" onclick="onBunt()">${ic("bunt")}<span>번트</span></button>
      <button class="act-btn ${canPinch?"":"off"}" onclick="onPinch()">${ic("pinch")}<span>대타</span></button>
      <button class="act-btn ${canChangeP?"":"off"}" onclick="onChangePitcher()">${ic("pitcher")}<span>투수교체</span></button>
      <button class="act-btn" onclick="openSkipSheet()">${ic("skip")}<span>스킵</span></button>
    </div>`}
    <div class="game-foot"><span class="def">수비: ${esc(defPos)}</span><span>내 팀 선공 · ${match.inning}회 ${match.half==="top"?"초":"말"} · 상대 ${esc(match.opp.name)}</span></div>
  </div>`}
function renderGame(){if(fastSim)return;if(tab==="game")vGame();renderHead()}
function onSteal(){if(!match||match.over)return;if(!batSide().isUser){toast("공격 시에만 도루를 시도할 수 있어요");return}if(!canSteal()){toast("도루할 주자가 없어요");return}steal()}
function onBunt(){if(!match||match.over)return;if(!batSide().isUser){toast("공격 시에만 번트를 지시할 수 있어요");return}match.bunt=true;pitch()}
function onPinch(){if(!match||match.over)return;if(!batSide().isUser){toast("공격 시에만 대타를 투입할 수 있어요");return}
  const bench=Object.keys(S.cards).filter(id=>PLAYERS[id].pos!=="P"&&!match.user.order.includes(id)).sort((a,b)=>eff(b,lv(b)).ovr-eff(a,lv(a)).ovr);
  openSheet("대타 투입",bench.length?`<div class="sub" style="margin-bottom:8px">현재 타자: ${esc(PLAYERS[curBatter()].name)} → 교체할 선수를 선택하세요.</div><div class="sheet-list">${bench.map(id=>{const p=eff(id,lv(id));return `<button class="sheet-row" onclick="doPinch('${id}')"><span class="bench-bust bust-${bustOf(id)}" style="--tc:${teamOf(id).color}"></span><span class="bench-pos">${p.pos}</span><span class="bench-name">${esc(p.name)}</span><span class="bench-grade ${p.grade}">${p.grade}</span><span class="bench-ovr num">${p.ovr}</span></button>`}).join("")}</div>`:`<div class="sheet-empty">투입할 수 있는 벤치 타자가 없어요.</div>`)}
function doPinch(id){closeModal();pinchHit(id)}
function onChangePitcher(){if(!match||match.over)return;if(!defSide().isUser){toast("수비 이닝에만 투수를 교체할 수 있어요");return}
  const used=match.user.usedPitchers,cur=curPitcher();
  const bpCount=(S.bullpen||[]).filter(id=>S.cards[id]&&PLAYERS[id].pos==="P"&&id!==S.deck.P).length;
  const rp=bullpenList().filter(id=>S.cards[id]&&!used.has(id));
  openSheet("투수 교체 · 선발 / 불펜",rp.length?`<div class="sub" style="margin-bottom:8px">현재 투수: ${esc(PLAYERS[cur].name)} · ${defSide().pitchCount}구 · ${cur===match.user.starter?"선발":"불펜"} · 불펜 등록 ${bpCount}명</div><div class="sheet-list">${rp.map((id,i)=>{const p=eff(id),h=handOf(id);const role=i<bpCount?"불펜":"대기";return `<button class="sheet-row" onclick="doChangePitcher('${id}')"><span class="bench-bust bust-${bustOf(id)}" style="--tc:${teamOf(id).color}"></span><span class="bench-pos">P</span><span class="bench-name">${esc(p.name)}</span><span class="hand-tag ${h.h}">${h.label}</span><span class="staff-badge ${role==="불펜"?"bull":"wait"}">${role}</span><span class="bench-grade ${p.grade}">${p.grade}</span><span class="bench-ovr num">${p.ovr}</span></button>`}).join("")}</div>`:`<div class="sheet-empty">등판할 수 있는 불펜 투수가 없어요.</div>`)}
function doChangePitcher(id){closeModal();changePitcher(id)}
function openSkipSheet(){if(!match||match.over)return;
  openSheet("스킵",`<div class="sub" style="margin-bottom:10px">하고 싶은 만큼 진행하고 멈출 수 있어요.</div>
  <div class="sheet-grid">
    <button class="ds-btn ds-btn-glass sheet-big" onclick="doSkip('pa')">타석 끝까지</button>
    <button class="ds-btn ds-btn-glass sheet-big" onclick="doSkip('half')">이닝 진행</button>
    <button class="ds-btn ds-btn-glass sheet-big" onclick="doSkip('all')">경기 끝까지</button>
    <button class="ds-btn ds-btn-ghost sheet-big" onclick="closeModal()">닫기</button>
  </div>`)}
function doSkip(kind){closeModal();if(!match||match.over)return;fastSim=true;try{if(kind==="pa")simPA();else if(kind==="half")simHalf();else simAll()}finally{fastSim=false}renderGame()}
function openLineScore(){if(!match)return;
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="modal-title">스코어보드</div>
    <div style="overflow-x:auto">${lineScoreTable()}</div>
    ${match.isPvp?`<div class="line-actions"><span class="pv-demo-badge">대전(PvP) 경기 중 · 상대: ${esc(match.opp.name)}</span></div>`:`<div class="line-actions"><select id="oppSel" aria-label="상대 구단 선택">${TEAMS.map(t=>`<option value="${t.id}" ${t.id===match.oppId?"selected":""}>${esc(t.name)} (${t.league} 리그)</option>`).join("")}</select>
      <button class="ds-btn ds-btn-glass ds-btn-md" onclick="changeOpp()">상대 바꿔 새 경기</button></div>`}
    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal()">닫기</button></div>`,{boxCls:"line-box"})}
function changeOpp(){const sel=$("#oppSel");const id=sel?sel.value:null;closeModal();newMatch(id);render()}
function openFullLog(){if(!match)return;
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="modal-title">경기 로그 · ${match.inning}회 ${match.half==="top"?"초":"말"} · ${match.user.score}-${match.opp.score}</div>
    <div class="full-log">${match.log.map((l,i)=>`<div>${i===0?"<b>":"<span>"}${esc(l)}${i===0?"</b>":"</span>"}</div>`).join("")}</div>
    <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal()">닫기</button></div>`,{boxCls:"line-box"})}

/* ===== HUB: season / shop / ads ===== */
function standingsRows(){
  const rows=[{id:"ME",name:"내 팀",short:"내 팀",isMe:true,w:S.season.w,l:S.season.l,d:S.season.d},
    ...TEAMS.map(t=>({id:t.id,name:t.name,short:t.short,isMe:false,...(S.season.table[t.id]||{w:0,l:0,d:0})}))];
  const pct=r=>(r.w+r.l)?r.w/(r.w+r.l):0;
  return rows.sort((a,b)=>pct(b)-pct(a)||b.w-a.w||a.l-b.l||a.name.localeCompare(b.name));
}
function rateText(num,den){if(!den)return "-";const s=(num/den).toFixed(3);return s.startsWith("0.")?s.slice(1):s}
function pctText(r){return rateText(r.w,r.w+r.l)}
function rankHTML(rows){
  return `<table class="ds-table"><tr><th>순위</th><th>팀</th><th>승</th><th>패</th><th>무</th><th>승률</th></tr>
  ${rows.map((r,i)=>`<tr class="${r.isMe?"me":""} ${i===0?"top":""}"><td>${i+1}${r.isMe?" ★":""}</td><td><div class="rank-team">${r.isMe?ic("star","emblem"):emblem(r.id)}<span>${esc(r.short)}</span></div></td><td>${r.w}</td><td>${r.l}</td><td>${r.d}</td><td>${pctText(r)}</td></tr>`).join("")}</table>`}
function statsEntries(){return Object.entries(S.stats).filter(([,s])=>s.pa||s.ipOuts||s.w||s.l||s.sv)}
function statsPreview(){const rows=statsEntries().filter(([,s])=>s.pa).sort((a,b)=>b[1].pa-a[1].pa).slice(0,3);
  if(!rows.length)return `<div class="sub" style="padding:6px 2px">아직 기록이 없어요. 경기를 진행하면 선수 스탯이 쌓여요.</div>`;
  return `<table class="ds-table"><tr><th>선수</th><th>타율</th><th>홈런</th><th>타점</th></tr>${rows.map(([id,s])=>`<tr><td>${esc(PLAYERS[id].name)}</td><td>${rateText(s.h,s.ab)}</td><td>${s.hr}</td><td>${s.rbi}</td></tr>`).join("")}</table>`}
function statsTable(){
  const rows=statsEntries().sort((a,b)=>(b[1].pa-a[1].pa)||(b[1].ipOuts-a[1].ipOuts)).slice(0,30);
  if(!rows.length)return `<div class="sub" style="padding:16px 2px;text-align:center">아직 기록이 없어요. 경기를 진행하면 선수 스탯이 쌓여요.</div>`;
  return `<table class="ds-table stats-table"><tr><th>선수</th><th>타율</th><th>안타</th><th>홈런</th><th>타점</th><th>도루</th><th>이닝</th><th>탈삼진</th><th>승</th><th>패</th><th>세이브</th></tr>
  ${rows.map(([id,s])=>`<tr><td>${esc(PLAYERS[id].name)}</td><td>${rateText(s.h,s.ab)}</td><td>${s.h}</td><td>${s.hr}</td><td>${s.rbi}</td><td>${s.sb}</td><td>${Math.floor(s.ipOuts/3)}.${s.ipOuts%3}</td><td>${s.kp}</td><td>${s.w}</td><td>${s.l}</td><td>${s.sv}</td></tr>`).join("")}</table>`}
function bonusOf(p){if(!p.gems||!p.price)return 0;const base=1100/60,per=p.price/p.gems;return Math.max(0,Math.round((base/per-1)*100))}
function vHub(){
  const rows=standingsRows();
  const shop=PRODUCTS.map(p=>{const bonus=bonusOf(p),used=p.id==="starter"&&S.starterUsed,isStarter=p.id==="starter";
    return `<div class="product-card ${isStarter?"featured gold":""}">
      ${isStarter?'<span class="prod-limit">계정당 1회</span>':(bonus>0?`<span class="prod-bonus ${bonus>=20?"gold":""}">+${bonus}% 보너스</span>`:"")}
      <div class="prod-ic ic-badge">${icGen("g-"+p.id.replace(/_/g,"-"))}</div>
      <div class="prod-name">${p.name}</div>
      <div class="prod-effect">보석 ${p.gems.toLocaleString()}${p.coins?` + 코인 ${p.coins.toLocaleString()}`:""}</div>
      <div class="prod-price">₩${p.price.toLocaleString()}</div>
      <button class="ds-btn ds-btn-gold prod-buy" onclick="buy('${p.id}')" ${used?"disabled":""}>${used?"구매 완료":"구매"}</button>
    </div>`}).join("");
  const adFull=S.adCount>=AD_DAILY_LIMIT;
  $("#app").innerHTML=`<div class="view hub-view">
    <div class="ds-panel hub-panel hub-season" ${hubFocus==="season"?'style="box-shadow:0 0 0 1px rgba(255,201,74,.35),0 10px 30px rgba(0,0,0,.45)"':""}>
      <div class="hub-tabs">
        <button class="hub-tab ${hubSeasonTab==="rank"?"on":""}" onclick="hubSeasonTab='rank';render()">시즌 순위</button>
        <button class="hub-tab ${hubSeasonTab==="stats"?"on":""}" onclick="hubSeasonTab='stats';render()">선수 스탯</button>
      </div>
      <div class="hub-cap">시즌 ${S.season.game}경기째 · 내 경기 후 다른 구단 경기도 시뮬레이션돼요.</div>
      <div class="hub-scroll">${hubSeasonTab==="rank"?rankHTML(rows):`<div class="stats-wrap">${statsTable()}</div>`}</div>
      ${hubSeasonTab==="rank"?`<div class="hub-preview"><div class="hub-subhead">선수 스탯 미리보기 <span class="sub">타석 많은 순 상위 3명</span></div>${statsPreview()}</div>`:""}
      <div class="hub-footer"><button class="ds-btn ds-btn-danger season-reset" onclick="askResetSeason()">시즌 초기화</button></div>
    </div>
    <div class="ds-panel hub-panel hub-shop" ${hubFocus==="shop"?'style="box-shadow:0 0 0 1px rgba(255,201,74,.35),0 10px 30px rgba(0,0,0,.45)"':""}>
      <div class="panel-title">상점</div>
      <div class="shop-grid">${shop}</div>
      <div class="shop-note">※ 테스트 결제 · Google Play Billing 연동 전<br>돈이 빠져나가지 않는 테스트 지급 단계예요.</div>
    </div>
    <div class="ds-panel hub-panel hub-ad" ${hubFocus==="ad"?'style="box-shadow:0 0 0 1px rgba(255,201,74,.35),0 10px 30px rgba(0,0,0,.45)"':""}>
      <div class="panel-title">광고 보상</div>
      <div class="ad-body">
        <div class="ad-tv ic-badge">${icGen("g-ad-reward")}</div>
        <div class="ad-headline">광고 보고 보석 30개 받기</div>
        <div class="ad-sub">5초 시청 후 즉시 지급</div>
        <div class="ad-limit">오늘 <b>${S.adCount}/${AD_DAILY_LIMIT}회</b> 사용</div>
        <button class="ds-btn ds-btn-gold ad-btn" onclick="watchAd()" ${adFull?"disabled":""}>${adFull?"오늘 한도 완료":"광고 보기"}</button>
        <div class="ad-reset">매일 자정(한국 시간) 한도가 초기화돼요</div>
      </div>
      <div class="ad-note">※ 테스트 광고 · AdMob 연동 전</div>
    </div>
  </div>`}
function askResetSeason(){openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
  <div class="modal-title center">시즌을 초기화할까요?</div>
  <div class="info-text" style="text-align:center">순위표와 시즌 전적, 누적 스탯이 초기화됩니다.<br><b>보유 카드·덱·코인·보석은 그대로 유지돼요.</b></div>
  <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeModal()">취소</button><button class="ds-btn ds-btn-danger" onclick="doResetSeason()">초기화</button></div>`,{boxCls:"confirm-box"})}
function doResetSeason(){const t={};TEAMS.forEach(x=>t[x.id]={w:0,l:0,d:0});S.season={game:1,w:0,l:0,d:0,table:t};S.stats={};
  closeModal();save();render();toast("시즌을 초기화했어요")}
function buy(pid){
  const p=PRODUCTS.find(x=>x.id===pid);if(!p)return;
  if(p.id==="starter"&&S.starterUsed){toast("스타터 패키지는 계정당 1회만 구매할 수 있어요");return}
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
    <div class="modal-title">테스트 결제</div>
    <div class="confirm-line"><span>${p.name}</span><b>₩${p.price.toLocaleString()}</b></div>
    <div class="confirm-line"><span>지급 효과</span><b>보석 ${p.gems.toLocaleString()}${p.coins?` + 코인 ${p.coins.toLocaleString()}`:""}</b></div>
    ${p.id==="starter"?'<div class="confirm-line"><span>구매 한도</span><b>계정당 1회</b></div>':""}
    <div class="confirm-warn">※ 테스트 결제입니다. 실제 스토어 결제(Google Play Billing) 연동 전 단계로, 돈이 빠져나가지 않아요.</div>
    <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeModal()">취소</button><button class="ds-btn ds-btn-gold" onclick="confirmBuy('${p.id}')">테스트 지급</button></div>`,{boxCls:"confirm-box",kind:"buy"})}
async function confirmBuy(pid){
  const p=PRODUCTS.find(x=>x.id===pid);if(!p)return;
  try{
    if(token&&serverOk){const j=await api("/api/shop","POST",{product:pid});S=normalize(j.state)}
    else{
      if(p.id==="starter"&&S.starterUsed)throw new Error("스타터 패키지는 계정당 1회만 구매할 수 있어요");
      S.gems+=p.gems||0;S.coins+=p.coins||0;if(p.id==="starter")S.starterUsed=true;
    }
    closeModal();save();render();pulseChip("gem");pulseChip("coin");toast("테스트 지급 완료");
  }catch(e){
    closeModal();save();render();
    openModal(`<div class="modal-title center">구매할 수 없어요</div><div class="info-text" style="text-align:center">${esc(e.message||String(e))}</div><div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal();render()">확인</button></div>`,{boxCls:"confirm-box"});
  }
}
function normalizeAdDay(){if(S.adDate!==todayKey()){S.adDate=todayKey();S.adCount=0}}
function watchAd(){
  if(adRingTimer)return;
  normalizeAdDay();
  if(S.adCount>=AD_DAILY_LIMIT){toast(`오늘 광고 보상 한도를 모두 사용했어요 (${S.adCount}/${AD_DAILY_LIMIT})`);return}
  const C=471.2;
  openModal(`<div class="modal-title center">테스트 광고</div>
    <div class="sub" style="text-align:center">실제 광고 SDK 연동 전 테스트 광고입니다. 5초가 지나면 보상이 지급돼요.</div>
    <div class="ad-ring"><svg viewBox="0 0 170 170" aria-hidden="true"><circle class="ring-bg" cx="85" cy="85" r="75"/><circle class="ring-fg" id="adRingFg" cx="85" cy="85" r="75" style="stroke-dashoffset:0"/></svg><div class="ring-num" id="adSec">5</div></div>
    <div class="sub" style="text-align:center">광고를 끝까지 보면 보석 30개를 드려요.</div>`,{kind:"ad"});
  const start=Date.now();
  adRingTimer=setInterval(()=>{
    const el=$("#adSec"),ring=$("#adRingFg");
    if(!el){clearInterval(adRingTimer);adRingTimer=null;return}
    const elapsed=Date.now()-start,frac=Math.min(1,elapsed/5000),remain=Math.max(0,Math.ceil(5-elapsed/1000));
    if(el.textContent!==String(remain))el.textContent=String(remain);
    if(ring)ring.style.strokeDashoffset=String(C*frac);
    if(elapsed>=5000){clearInterval(adRingTimer);adRingTimer=null;grantAd()}
  },100);
}
async function grantAd(){
  try{
    if(token&&serverOk){const j=await api("/api/ad","POST",{});S=normalize(j.state)}
    else{
      normalizeAdDay();
      if(S.adCount>=AD_DAILY_LIMIT)throw new Error(`오늘 광고 보상 한도를 모두 사용했어요 (${S.adCount}/${AD_DAILY_LIMIT})`);
      S.adCount++;S.adDate=todayKey();S.gems+=30;
    }
    save();render();pulseChip("gem");
    openModal(`<div class="modal-title center">광고 보상</div>
      <div style="display:flex;justify-content:center;margin:12px 0 4px"><span class="reward-chip gem" style="height:60px;font-size:24px;padding:0 26px">${icGen("g-gem")} 보석 +30</span></div>
      <div class="sub" style="text-align:center">테스트 광고 보상이 지급됐어요. 오늘 ${S.adCount}/${AD_DAILY_LIMIT}회 사용</div>
      <div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal();render()">받기</button></div>`,{boxCls:"confirm-box",kind:"adReward"});
  }catch(e){
    openModal(`<div class="modal-title center">광고 보상</div><div class="info-text" style="text-align:center">${esc(e.message||String(e))}</div><div class="modal-foot"><button class="ds-btn ds-btn-gold" onclick="closeModal();render()">확인</button></div>`,{boxCls:"confirm-box"});
  }
}

/* ===== SETTINGS / ACCOUNT ===== */
function openSettings(){settingsView="main";renderSettings()}
function soundNotice(kind){toast(`${kind}은 아직 준비 중이에요 (미탑재)`)}
function toggleBgm(){
  if(!S.settings)S.settings={bgm:true,sfx:false,bgmSet:false};
  S.settings.bgmSet=true;S.settings.bgm=!S.settings.bgm;
  save();
  if(S.settings.bgm){bgmUnlocked=true;if(typeof document!=="undefined"&&!document.hidden)bgmLifePaused=false;syncBgm();toast("BGM을 켰어요")}
  else{syncBgm();toast("BGM을 껐어요")}
  renderSettings();
}
function toggleSpeed(){
  S.settings.speed=S.settings.speed==="fast"?"normal":"fast";
  save();document.body.classList.toggle("speed-fast",S.settings.speed==="fast");renderSettings();
  toast(S.settings.speed==="fast"?"게임 속도를 빠름으로 바꿨어요":"게임 속도를 보통으로 바꿨어요");
}
function askResetAll(){
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button>
  <div class="modal-title center">모든 데이터를 초기화할까요?</div>
  <div class="info-text" style="text-align:center">보유 카드·덱·코인·보석·시즌 기록·PvP(RP·티어)·출석·미션·우편함이 모두 사라지고<br><b>처음 시작 상태</b>로 돌아갑니다. 되돌릴 수 없어요.</div>
  <div class="modal-foot"><button class="ds-btn ds-btn-glass" onclick="closeModal()">취소</button><button class="ds-btn ds-btn-danger" onclick="doResetAll()">초기화</button></div>`,{boxCls:"confirm-box",kind:"resetAll"});
}
function doResetAll(){
  const keepSpeed=(S.settings&&S.settings.speed)||"normal";
  localStorage.removeItem("bb_state");
  S=normalize(starter());S.settings.speed=keepSpeed;
  if(!Object.keys(S.deck).length)autoDeck(true);
  localStorage.setItem("bb_state",JSON.stringify(S));
  pvpOpps=null;pvpExclude=[];match=null;rankingTab="all";mailView=null;
  closeModal();tab="home";render();toast("데이터를 초기화했어요");
  if(token&&serverOk)api("/api/state","PUT",{state:S}).catch(()=>{});
}
function renderSettings(){
  let body="";
  if(settingsView==="main"){
    body=`<div class="set-section">
      <div class="set-sec-title">사운드</div>
      <div class="set-row"><div><div class="set-label">${ic("music")} BGM</div><div class="set-sub">${S.settings.bgm?"켜짐 · 화면별 실제 악기 연주곡":"꺼짐 · 직접 꺼 둠"}</div></div><button class="ds-switch${S.settings.bgm?" on":""}" role="switch" aria-checked="${S.settings.bgm?"true":"false"}" aria-label="BGM" onclick="toggleBgm()"></button></div>
      <div class="set-row"><div><div class="set-label">${ic("sound")} 효과음</div><div class="set-sub">${sfxEnabled()?"켜짐 · 실악기·구장 효과음 (배트·미트·환호·홈런 징글)":"꺼짐 · 직접 꺼 둠"}</div></div><button class="ds-switch${sfxEnabled()?" on":""}" id="sfxSwitch" role="switch" aria-checked="${sfxEnabled()?"true":"false"}" aria-label="효과음" onclick="toggleSfx()"></button></div>
    </div>
    <div class="set-section">
      <div class="set-sec-title">게임</div>
      <div class="set-row"><div><div class="set-label">${ic("skip")} 게임 속도</div><div class="set-sub">${S.settings.speed==="fast"?"빠름 · 뽑기 연출과 화면 전환을 짧게":"보통 · 기본 연출 속도"}</div></div><button class="ds-btn ds-btn-glass set-btn" id="speedBtn" onclick="toggleSpeed()">${S.settings.speed==="fast"?"빠름":"보통"}</button></div>
      <div class="set-row"><div><div class="set-label">${ic("refresh")} 데이터 초기화</div><div class="set-sub">카드·덱·재화·시즌·PvP·출석·미션·우편함 모두 초기화</div></div><button class="ds-btn ds-btn-danger set-btn" onclick="askResetAll()">초기화</button></div>
    </div>
    <div class="set-section">
      <div class="set-sec-title">계정</div>
      <div class="set-row"><div><div class="set-label">${ic("user")} ${userName?esc(userName):"게스트 (로컬 저장)"}</div><div class="set-sub">${serverOk?"서버 연결됨 · 아이디별 저장":"로컬 모드 · 이 기기에만 저장"}</div></div><button class="ds-btn ds-btn-ghost set-btn" onclick="settingsView='account';renderSettings()">${userName?"계정 관리":"로그인 / 가입"}</button></div>
    </div>
    <div class="set-section">
      <div class="set-row"><button class="ds-btn ds-btn-ghost set-btn" style="flex:1" onclick="settingsView='support';renderSettings()">${ic("info")} 고객지원</button><button class="ds-btn ds-btn-ghost set-btn" style="flex:1" onclick="settingsView='terms';renderSettings()">${ic("shield")} 약관·개인정보</button></div>
    </div>
    <div class="ver-line">스타디움 나이트 카드 베이스볼 v1.2.0</div>`;
  }else if(settingsView==="account"){
    body=`<button class="link-btn" style="margin-bottom:8px" onclick="settingsView='main';renderSettings()">${ic("back")} 설정으로</button>
      ${userName?`<div class="acct-logged"><div><div class="acct-name">${esc(userName)}</div><div class="sub">${serverOk?"서버에 저장 중":"서버 연결 안 됨"}</div></div><button class="ds-btn ds-btn-danger set-btn" onclick="logout()">${ic("logout")} 로그아웃</button></div>`:
      `<div class="acct-note" style="margin-bottom:8px">아이디와 비밀번호를 만들면 카드·덱·재화·시즌 기록이 서버에 플레이어별로 저장돼요. 비밀번호는 해시로 저장됩니다.${serverOk?"":"<br><b>지금은 서버가 없어 로컬 모드예요.</b>"}</div>
      <div class="acct-form">
        <div class="acct-inputs"><input class="ds-input" id="uid" placeholder="아이디 (2자 이상)" autocomplete="username"><input class="ds-input" id="upw" type="password" placeholder="비밀번호 (4자 이상)" autocomplete="current-password"></div>
        <div class="acct-btns"><button class="ds-btn ds-btn-gold" onclick="auth('login')">로그인</button><button class="ds-btn ds-btn-glass" onclick="auth('register')">가입</button></div>
      </div>
      <div class="acct-note" style="margin-top:8px">게스트로도 바로 플레이할 수 있어요(이 기기 로컬 저장).</div>`}`;
  }else if(settingsView==="support"){
    body=`<button class="link-btn" style="margin-bottom:8px" onclick="settingsView='main';renderSettings()">${ic("back")} 설정으로</button>
      <div class="info-text"><b>고객지원</b>
게임을 이용하다 불편한 점이나 버그가 있으면 앱 스토어 등록 정보의 지원 연락처로 알려주세요.
될 수 있으면 <b>기기 종류, 화면 크기, 어떤 상황에서 문제가 생겼는지</b>를 함께 적어 주시면 빠르게 확인할 수 있어요.

현재 이 버전은 <b>테스트 결제·테스트 광고</b> 단계입니다. 실제 요금은 청구되지 않아요.</div>`;
  }else if(settingsView==="terms"){
    body=`<button class="link-btn" style="margin-bottom:8px" onclick="settingsView='main';renderSettings()">${ic("back")} 설정으로</button>
      <div class="info-text"><b>약관 · 개인정보 요약</b>
· 수집 항목: 아이디, 비밀번호(단방향 해시 저장). 게스트는 기기 로컬에만 저장됩니다.
· 이용 목적: 플레이어별 카드·덱·재화·시즌 기록 저장 및 서버 동기화.
· 보관: 서버 계정 데이터는 탈퇴 요청 전까지 보관됩니다. 게스트 데이터는 기기 저장소를 지우면 삭제됩니다.
· 제3자 제공: 없음. 결제·광고는 현재 테스트 지급 단계로 실제 결제 정보나 광고 식별자를 수집하지 않습니다.

정식 출시 전 최종 이용약관과 개인정보 처리방침 링크가 연결됩니다.</div>`;
  }
  openModal(`<button class="modal-close" onclick="closeModal()" aria-label="닫기">${ic("close")}</button><div class="modal-title">설정</div>${body}`,{boxCls:"settings-box",kind:"settings"});
}
async function auth(kind){
  const username=($("#uid")?$("#uid").value:"").trim(),password=($("#upw")?$("#upw").value:"");
  if(!serverOk){toast("서버가 연결되지 않았어요 (로컬 모드)");return}
  if(username.length<2||password.length<4){toast("아이디 2자 이상, 비밀번호 4자 이상으로 해주세요");return}
  try{
    const j=await api("/api/"+kind,"POST",{username,password,state:kind==="register"?S:undefined});
    token=j.token;userName=j.username;S=normalize(j.state);
    localStorage.setItem("bb_token",token);localStorage.setItem("bb_user",userName);localStorage.setItem("bb_state",JSON.stringify(S));
    settingsView="main";render();renderSettings();
    toast(kind==="register"?"가입 완료! 현재 덱이 계정에 저장됐어요":"로그인 완료!");
  }catch(e){toast(e.message||String(e))}
}
function logout(){token="";userName="";localStorage.removeItem("bb_token");localStorage.removeItem("bb_user");save();render();settingsView="main";renderSettings();toast("로그아웃했어요. 게스트로 계속할 수 있어요.")}

/* ===== expose for QA ===== */
if(typeof window!=="undefined"){window.BB={get S(){return S},get token(){return token},get serverOk(){return serverOk},get tab(){return tab},get match(){return match},get selSlot(){return selSlot},
  get bgmStatus(){return {enabled:bgmEnabled(),track:bgmKey,want:bgmTrackForScreen(),paused:bgmEl?bgmEl.paused:true,volume:bgmEl?bgmEl.volume:0,time:bgmEl?bgmEl.currentTime:0,unlocked:bgmUnlocked,lifePaused:bgmLifePaused}},
  pauseBgm,resumeBgm,syncBgm,toggleBgm,
  newMatch,simAll,go,render,draw,showResultModal,openOdds,openSettings,openLineScore,watchAd,autoDeck,TEAMS,PLAYERS,ODDS,enterGame,onBack,setState:function(x){S=normalize(x);save();render()},
  PVP,get pvpOpps(){return pvpOpps},get rankingTab(){return rankingTab},get missionTab(){return missionTab},get mailView(){return mailView},
  startPvp,newMatchPvp,refreshOpps,setRankTab,tierBadgeHTML,
  openAttendance,claimAttendance,attClaimable,attNextDay,
  openMissions,claimMission,claimAllMissions,bumpMission,missionClaimable,
  openMailbox,openMail,claimMail,claimAllMail,mailBadgeCount,renderQuickDots,
  openTierRewards,claimTier,toggleSpeed,askResetAll,doResetAll,
  get dots(){const g=id=>{const e=document.getElementById(id);return !!(e&&e.classList.contains("on"))};return {att:g("dotAtt"),mission:g("dotMission"),mail:g("dotMail")}},
  get lineupTab(){return lineupTab},get sfxStatus(){return sfxState()},get sfxLog(){return sfxLog.slice(-20)},
  CHIPS,CHIP_BY_ID,LB_BONUS,lbCost:function(n){return LB_COSTS[n]||null},LB_MAX,SYNTH_DUP,SYNTH_COINS,BULLPEN_MAX,
  lb,cardChips:chipsOf,skillSlots,chipFx,handOf,platoonEdge,sfxPlay,stopSfx,toggleSfx,sfxEnabled,
  setLineupTab,moveBatting,setStarter,toggleBullpen,moveBullpen,bullpenList,
  openCardDetail,askLimitBreak,doLimitBreak,askSynth,doSynth,openChipPicker,equipChip,unequipChip,enhance,
  clutchInfo,maybeClutchFx,playHrFx,endPA,pitch,inPlay,changePitcher,playerEff:function(id){return eff(id)},
  get fxHtml(){const L=document.getElementById("fxLayer");return L?L.innerHTML:""}}}
if(document.getElementById("app")){boot()}
