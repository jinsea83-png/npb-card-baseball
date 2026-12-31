"use strict";
/* ===== STADIUM NIGHT CARD BASEBALL — client app ===== */
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
/* v1.3.0: API_BASE — 로컬 서버(origin+/v1) 또는 Edge Function `api`(https://<ref>.supabase.co/functions/v1/api/v1). window.__NPB_API_BASE 로 덮어쓴다 */
const API_BASE=(location.protocol.startsWith("http")?((window.__NPB_API_BASE)||(location.origin+"/v1")):"");
let PITY_MAX=50, AD_DAILY_LIMIT=5;
/* v1.3.5: AdMob SSV 409 AD_SSV_PENDING 재시도 통합 — 광고 보상 placement 리터럴은 이 상수 1곳뿐 (서버·콘솔과 동일 문자열) */
const AD_REWARD_PLACEMENT="rewarded_main";
/* v1.3.4: X-App-Version 1.3.4 · 가챠 우측 패널 넘침은 index.html CSS에서 수정 */
/* v1.3.3: 가챠 확률표 공개 페이지 · AdMob 광고 단위(진구니 스튜디오) · 대만 기회당첨 고정 문구 */
const RATES_URL="https://jinguni.com/rates/stadium-night/";
const AD_IDS={rewarded:"ca-app-pub-3736330351683946/6996036495",interstitial:"ca-app-pub-3736330351683946/5682954823",banner:"ca-app-pub-3736330351683946/2651119885"};
const TW_CHANCE_NOTICE="此為機會中獎商品，消費者購買或參與活動不代表即可獲得特定商品。";
function twFixedNotice(){const lang=(typeof NPB_LANG!=="undefined"&&NPB_LANG.lang)||"ko";return lang==="zh-TW"?'<div class="tw-fixed-notice">'+TW_CHANCE_NOTICE+'</div>':""}
/* v1.3.3: 확률표 공개 페이지 — @capacitor/browser(Chrome Custom Tab)로 열어 ✕ 닫기 시 게임 상태 그대로 인게임 복귀.
   광고/브라우저 표시 중 BGM 즉시 정지 → 복귀(포그라운드) 시 재개. 네이티브 플러그인이 없으면 새 탭으로 연다. */
let browserEvBound=false;
function openRatesPage(){
  const url=RATES_URL;
  const B=(window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.Browser)||null;
  if(B&&typeof B.open==="function"){
    try{ if(!browserEvBound&&typeof B.addListener==="function"){ browserEvBound=true; B.addListener("browserFinished",()=>{ try{resumeBgm()}catch(e){} }); } }catch(e){}
    try{ pauseBgm(); }catch(e){}
    try{
      const pr=B.open({url:url,toolbarColor:"#0b1e3a"});
      if(pr&&pr.catch)pr.catch(()=>{ try{resumeBgm()}catch(e){} });
      return;
    }catch(e){ try{resumeBgm()}catch(_){} }
  }
  try{ const w=window.open(url,"_blank","noopener"); if(!w)location.href=url; }catch(e){ try{location.href=url}catch(_){} }
}
/* v1.3.3: 서버 요청 X-Platform 값 — Android Capacitor 빌드는 "android", 웹(브라우저)은 "web" */
function clientPlatform(){try{if(window.Capacitor&&typeof window.Capacitor.getPlatform==="function"){const p=window.Capacitor.getPlatform();if(p==="android"||p==="ios"||p==="web")return p;}return "web"}catch(e){return "web"}}
const SLOT_ORDER=["P","C","1B","2B","3B","SS","LF","CF","RF","DH"];
const SLOT_POS={LF:[130,78],CF:[420,22],RF:[710,78],SS:[282,218],"2B":[558,218],"3B":[96,320],"1B":[744,320],P:[420,330],C:[420,466],DH:[24,458]};
const PRODUCTS=[
  {id:"gems_60",name:"보석 60개",price:1100,gems:60,icon:"gem"},
  {id:"gems_330",name:"보석 330개",price:5500,gems:330,icon:"gem"},
  {id:"gems_760",name:"보석 760개",price:11000,gems:760,icon:"gem"},
  {id:"starter",name:"스타터 패키지",price:3300,gems:600,coins:10000,icon:"chest",limit:true}
];
const SCREEN_TITLE={gacha:"카드 뽑기",deck:"덱 / 라인업",game:"경기",hub:"시즌 · 상점",pvp:"대전 (PvP)",ranking:"랭킹"};

let token="", userName="";
let networkState=(API_BASE?"connecting":"offline"); /* online | offline | connecting */
const HAD_LOCAL_SAVE_AT_BOOT=(function(){try{const r=JSON.parse(localStorage.getItem("bb_state")||"null");return !!(r&&typeof r==="object"&&r.season&&r.cards)}catch(e){return false}})();
let serverOk=false, tab="home", hubFocus="season", hubSeasonTab="rank", match=null, selSlot=null;
let fastSim=false, titleEntered=false, modalOpen=false, toastTimer=null, adRingTimer=null, revealTimer=null;
let resultReturn=null, resultState=null, settingsView="main", drawing=false;
let rankingTab="all", missionTab="d", mailView=null, pvpOpps=null, pvpExclude=[];
let bgmEl=null, bgmKey=null, bgmFade=null, bgmSwitchSeq=0, bgmUnlocked=false, bgmLifePaused=(typeof document!=="undefined"&&document.hidden);
/* v1.2.1: 구장·타격 실녹음(CC0, Freesound) SFX 8종 + 금관 팡파르 2종 (HTMLAudioElement, 오실레이터 0건) + 한계돌파/합성/스킬칩/라인업 상수 */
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

/* ===== v1.3.0: StateAdapter — 온라인(서버 권위) / 오프라인 연습(로컬) 분리 ===== */
const ADAPTER_KEYS={session:"bb_v130_session",migrated:"bb_v130_migrated",backup:"bb_state_pre_v130_backup",localSavedAt:"bb_v130_local_saved_at"};
class ApiErr extends Error{constructor(code,message,status,body){super(message||code);this.code=code;this.status=status;this.body=body||null;this.retryAfter=(body&&body.error&&body.error.retry_after)||0}}
const ERR_KO={INSUFFICIENT_GEMS_ON_PLATFORM:"이 기기에서 사용할 수 있는 보석이 부족해요. 다른 OS에서 구매한 유료 보석은 이 기기에서 사용할 수 없어요",INSUFFICIENT_FUNDS:"보석이 부족해요",INVALID_INPUT:"입력이 올바르지 않아요",NOT_OWNED:"보유하지 않은 카드예요",LIMIT_REACHED:"이미 최대치예요",ALREADY_CLAIMED:"이미 받았어요",CONFLICT_REV:"다른 기기에서 먼저 진행됐어요",RATE_LIMITED:"요청이 너무 잦아요. 잠시 후 다시 시도해 주세요",NOT_FOUND:"찾을 수 없어요",MATCH_EXPIRED:"경기 시간이 만료됐어요. 새 경기를 시작해 주세요",SHOP_NOT_READY:"지금은 상점을 이용할 수 없어요",AD_NOT_READY:"지금은 광고 보상을 이용할 수 없어요",AUTH_REQUIRED:"다시 연결해 주세요",NO_SAVE:"세이브를 불러오지 못했어요",INTERNAL:"서버가 잠시 응답하지 않아요. 잠시 후 다시 시도해 주세요",IDEMPOTENCY_CONFLICT:"요청이 겹쳤어요. 다시 시도해 주세요",IN_PROGRESS:"처리 중이에요. 잠시 후 다시 확인해 주세요",ALREADY_MIGRATED:"이미 서버 세이브로 이전됐어요",ALREADY_SETTLED:"이미 정산된 경기예요",NETWORK:"네트워크에 연결할 수 없어요"};
/* v1.3.3: 0006 지갑 응답(wallets) — gems_usable_here(이 기기 사용 가능) · gems_free · gems_paid_android · gems_paid_ios · locked_other_platform */
function walletFromWallets(w){
  if(!w||typeof w!=="object")return null;
  const bal=o=>o&&o.balance!==undefined?Number(o.balance)||0:null;
  const free=bal(w.gems_free),paidA=bal(w.gems_paid_android),paidI=bal(w.gems_paid_ios);
  let usable=(w.gems_usable_here!==undefined)?Number(w.gems_usable_here)||0:(w.gems?Number(w.gems.balance)||0:null);
  const locked=(w.locked_other_platform!==undefined)?Number(w.locked_other_platform)||0:(paidI!==null?paidI:0);
  const total=(w.gems_total_all_platforms!==undefined)?Number(w.gems_total_all_platforms)||0:null;
  if(free===null&&paidA===null&&usable===null)return null;
  return {usable:usable,free:free,paidAndroid:paidA,paidIos:paidI,lockedOther:locked,total:total,platform:w.platform||null,otherPlatform:w.other_platform||null}
}
function walletSummaryHTML(){
  const w=S&&S.wallet;if(!w||w.usable===null||w.usable===undefined)return "";
  const f=n=>Number(n||0).toLocaleString();
  let h='<div class="ws-title">'+T("k442",[f(w.usable)])+'</div>';
  h+='<div class="ws-split">'+T("k443",[f(w.free||0),f(w.paidAndroid||0)])+'</div>';
  if(w.lockedOther>0)h+='<div class="ws-lock">'+T("k444",[f(w.lockedOther)])+'</div>';
  return '<div class="wallet-sum">'+h+'</div>';
}
const Adapter={
  online:false, connecting:false, rev:0, session:null, saveTimer:null, lastRecovery:null, lastMigration:null, lastSavePut:null,
  newIdem(){try{if(window.crypto&&crypto.randomUUID)return crypto.randomUUID()}catch(e){}return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,c=>{const r=Math.random()*16|0;return (c==="x"?r:(r&0x3|0x8)).toString(16)})},
  loadSession(){try{const x=JSON.parse(localStorage.getItem(ADAPTER_KEYS.session)||"null");if(x&&x.access_token){this.session=x;token=x.access_token;return x}}catch(e){}return null},
  storeSession(x){this.session=x;if(x){try{localStorage.setItem(ADAPTER_KEYS.session,JSON.stringify(x))}catch(e){}token=x.access_token}else{try{localStorage.removeItem(ADAPTER_KEYS.session)}catch(e){}token=""}},
  headers(idem){const h={"Content-Type":"application/json","X-App-Version":"1.3.5","X-Platform":clientPlatform()};if(this.session&&this.session.access_token)h.Authorization="Bearer "+this.session.access_token;if(idem)h["X-Idempotency-Key"]=idem;return h},
  async raw(method,path,body,opt){opt=opt||{};let r;const ctl=new AbortController();const tid=setTimeout(()=>ctl.abort(),opt.timeout||9000);
    try{r=await fetch(API_BASE+path,{method:method,headers:this.headers(opt.noIdem?null:(opt.idem||this.newIdem())),body:body!==undefined?JSON.stringify(body):undefined,signal:ctl.signal})}
    catch(e){clearTimeout(tid);const err=new ApiErr("NETWORK",tr(ERR_KO.NETWORK));err.network=true;throw err}
    clearTimeout(tid);
    let j={};try{j=await r.json()}catch(e){}
    if(!r.ok||j.ok===false){const e=(j&&j.error)||{};const err=new ApiErr(e.code||("HTTP_"+r.status),tr(ERR_KO[e.code]||e.message)||(T("k040")+r.status+")"),r.status,j);if(e.code==="CONFLICT_REV")err.conflictRev=true;if(e.code==="RATE_LIMITED"&&e.retry_after)err.message=e.message+" ("+e.retry_after+T("k041");throw err}
    return j},
  isOnline(){return !!(this.online&&this.session&&this.session.access_token)},
  /* 서버 응답 {rev,schema_version,state,wallets,mail,pvp,prefs} → 기존 S 모양으로 합성 (화면 코드 무변경) */
  applySave(data){if(!data||!data.state)return S;this.rev=data.rev;const st=data.state,w=data.wallets||{};
    const wallet=walletFromWallets(w);
    const merged=Object.assign({},st,{coins:w.coins?w.coins.balance:(st.coins||0),gems:(wallet&&wallet.usable!==null)?wallet.usable:(w.gems?w.gems.balance:(st.gems||0)),wallet:wallet||st.wallet||null,pvp:data.pvp||st.pvp||defPvp(),mailbox:Array.isArray(data.mail)?data.mail:(st.mailbox||[]),settings:Object.assign({},st.settings||{},data.prefs||{})});
    S=normalize(merged);this.cacheLocal();return S},
  /* wallets/mail/pvp 만 담긴 응답(우편·PvP·출석 등) 합성 */
  applyPatch(data){if(!data)return S;const w=data.wallets;const merged=Object.assign({},S);
    if(w&&w.coins)merged.coins=w.coins.balance;const _wl=walletFromWallets(w);if(_wl){if(_wl.usable!==null)merged.gems=_wl.usable;merged.wallet=_wl}else if(w&&w.gems)merged.gems=w.gems.balance;
    if(data.mail)merged.mailbox=data.mail;if(data.pvp)merged.pvp=data.pvp;
    S=normalize(merged);if(data.rev!==undefined)this.rev=data.rev;this.cacheLocal();return S},
  cacheLocal(){try{localStorage.setItem("bb_state",JSON.stringify(S));localStorage.setItem(ADAPTER_KEYS.localSavedAt,new Date().toISOString())}catch(e){}},
  setNetState(state){networkState=state;serverOk=this.online;renderNetBadge()},
  setOffline(reason){this.online=false;serverOk=false;networkState=reason||"offline";renderNetBadge()},
  hasLocalLegacySave(){return !!(HAD_LOCAL_SAVE_AT_BOOT&&!localStorage.getItem(ADAPTER_KEYS.migrated))},
  /* 부팅·"온라인 연결": 세션 확보 → bootstrap → 미이관 로컬(v1.2.1) 세이브 1회 migrate */
  async connect(){if(this.connecting)return this.online;if(!API_BASE){this.setOffline("offline");return false}this.connecting=true;
    try{
      /* v1.3.0: bootstrap applySave 가 bb_state 캐시를 덮어쓰기 전에, 이 기기의 v1.2.1 원본을 먼저 확보·백업한다(무손실 이전) */
      if(HAD_LOCAL_SAVE_AT_BOOT&&!localStorage.getItem(ADAPTER_KEYS.migrated)&&!this.localLegacyState){try{const raw=JSON.parse(localStorage.getItem("bb_state")||"null");if(raw&&raw.cards&&raw.season){this.localLegacyState=raw;localStorage.setItem(ADAPTER_KEYS.backup,JSON.stringify(raw))}}catch(e){}}
      this.loadSession();let me=null;
      if(this.session&&this.session.access_token){try{me=await this.raw("GET","/me",undefined,{noIdem:true,timeout:4000})}catch(e){if(e.code==="AUTH_REQUIRED"){this.storeSession(null);me=null}else if(e.network){throw e}}}
      if(!me){const anon=await this.raw("POST","/auth/anonymous",{},{noIdem:true,timeout:4000});const u=(anon.data&&anon.data.user)||{};this.storeSession({access_token:anon.data.access_token,refresh_token:anon.data.refresh_token,user:{id:u.id||anon.data.user_id,is_guest:true},provider:"guest"})}
      const boot=await this.raw("POST","/accounts/bootstrap",{},{timeout:6000});
      this.online=true;this.applySave(boot.data);
      const uid=(boot.data.user&&boot.data.user.id)||(this.session&&this.session.user&&this.session.user.id)||null;
      if(this.session&&uid){this.session.user=Object.assign({},this.session.user,{id:uid});try{localStorage.setItem(ADAPTER_KEYS.session,JSON.stringify(this.session))}catch(e){}}
      if(boot.data.migrated_from){try{localStorage.setItem(ADAPTER_KEYS.migrated,"1")}catch(e){}}
      else if(this.hasLocalLegacySave()){await this.migrateLocal();}
      else{try{localStorage.setItem(ADAPTER_KEYS.migrated,"1")}catch(e){}}
      this.setNetState("online");
      try{await this.fetchConfig()}catch(e){}
      return true;
    }catch(e){if(e.code==="VERSION_UNSUPPORTED"){this.setOffline("error")}else{this.setOffline("offline")}return false}
    finally{this.connecting=false}},
  /* v1.2.1 로컬 세이브 → 서버 (1회). 원본은 bb_state_pre_v130_backup 에 보존(설계 6.2 A-6) */
  async migrateLocal(){try{const raw=this.localLegacyState||JSON.parse(localStorage.getItem("bb_state")||"null");if(!raw||!raw.cards||!raw.season)return false;
      try{localStorage.setItem(ADAPTER_KEYS.backup,JSON.stringify(raw))}catch(e){}
      const r=await this.raw("POST","/saves/npb/migrate",{local_state:raw,local_saved_at:localStorage.getItem(ADAPTER_KEYS.localSavedAt)||new Date().toISOString(),client_version:"1.3.5"});
      this.applySave(r.data);try{localStorage.setItem(ADAPTER_KEYS.migrated,"1")}catch(e){}
      this.lastMigration={migrated:true,from:r.data.migrated_from,rev:r.data.rev};return true;
    }catch(e){
      if(e.code==="ALREADY_MIGRATED"){await this.recoverFromConflict(T("k042"));try{localStorage.setItem(ADAPTER_KEYS.migrated,"1")}catch(e2){}return true}
      this.lastMigration={migrated:false,error:e.code||"ERROR"};return false}},
  /* CONFLICT_REV(409) → GET /saves/npb 우선 재조회 → 서버 상태로 복구 (보완 #2) */
  async recoverFromConflict(msg){const before=this.rev;
    try{const g=await this.raw("GET","/saves/npb",undefined,{noIdem:true});this.applySave(g.data);
      this.lastRecovery={at:new Date().toISOString(),fromRev:before,toRev:this.rev};
      this.setNetState("online");toast((msg||"다른 기기에서 먼저 진행됐어요")+T("k043"));
      try{if(typeof render==="function"&&document.getElementById("app")&&titleEntered)render()}catch(e){}
      return true;
    }catch(e){this.setOffline("offline");toast(T("k044"));return false}},
  /* 변경 요청 공통: 409 CONFLICT_REV → GET /saves/npb 로 복구하고, 변경 자체는 자동 재시도하지 않는다 */
  async mutate(path,body){
    try{const j=await this.raw("POST",path,body||{});
      if(j.data&&j.data.state)this.applySave(j.data);else if(j.data)this.applyPatch(j.data);
      this.setNetState("online");return j.data;
    }catch(e){if(e.conflictRev){await this.recoverFromConflict("다른 기기에서 먼저 진행됐어요");return null}
      if(e.network||e.code==="NETWORK"){this.setOffline("offline");toast(T("k045"));return null}
      throw e}},
  /* 클라 소유 필드(prefs·deck·batting·bullpen)만 PUT — save()에서 디바운스 호출 */
  scheduleSavePut(){if(!this.isOnline())return;clearTimeout(this.saveTimer);this.saveTimer=setTimeout(()=>{this.saveTimer=null;this.pushSavePut()},220)},
  async pushSavePut(){if(!this.isOnline())return;
    const patch={settings:{bgm:!!S.settings.bgm,sfx:!!S.settings.sfx,bgmSet:!!S.settings.bgmSet,sfxSet:!!S.settings.sfxSet,speed:S.settings.speed==="fast"?"fast":"normal"},deck:S.deck||{},batting:S.batting||SLOT_ORDER.slice(1),bullpen:S.bullpen||[]};
    try{const j=await this.raw("PUT","/saves/npb",{rev:this.rev,patch});if(j.data&&j.data.rev!==undefined)this.rev=j.data.rev;this.lastSavePut={ok:true,rev:this.rev,at:Date.now()};this.setNetState("online")}
    catch(e){if(e.conflictRev){const ok=await this.recoverFromConflict(T("k046"));this.lastSavePut={ok:false,recovered:ok}}
      else if(e.network||e.code==="NETWORK"){this.setOffline("offline");this.lastSavePut={ok:false,code:"NETWORK"}}
      else{this.lastSavePut={ok:false,code:e.code}}}},
  gacha(count){return this.mutate("/games/npb/gacha",{count})},
  grow(action,playerId,payload){const p={enhance:"enhance",limit_break:"limit-break",synthesize:"synthesize",equip_chips:"chips"}[action];return this.mutate("/games/npb/cards/"+encodeURIComponent(playerId)+"/"+p,payload||{})},
  matchStart(oppTeamId){return this.mutate("/games/npb/matches",{mode:"season",opp_team_id:oppTeamId||null})},
  matchResult(matchId,body){return this.mutate("/games/npb/matches/"+matchId+"/result",body)},
  pvpStart(oppId){return this.mutate("/games/npb/pvp/matches",{opp_id:oppId})},
  pvpResult(matchId,body){return this.mutate("/games/npb/pvp/matches/"+matchId+"/result",body)},
  claimMail(id){return this.mutate("/mail/"+encodeURIComponent(id)+"/claim",{})},
  claimAllMail(){return this.mutate("/mail/claim-all",{game:"npb"})},
  markMailRead(id){this.raw("POST","/mail/"+encodeURIComponent(id)+"/read",{}).catch(()=>{})},
  claimAttendance(){return this.mutate("/games/npb/attendance/claim",{})},
  claimMission(scope,id){return this.mutate("/games/npb/missions/"+encodeURIComponent(id)+"/claim",{period:scope})},
  claimAllMissions(scope){return this.mutate("/games/npb/missions/claim-all",{period:scope})},
  claimTier(id){return this.mutate("/games/npb/pvp/tiers/"+encodeURIComponent(id)+"/claim",{})},
  /* v1.3.5: 광고 보상 청구 — 409 AD_SSV_PENDING 재시도에서도 같은 X-Idempotency-Key(idemKey)를 쓴다 */
  claimAdReward(idemKey,body){return this.raw("POST","/games/npb/ad-reward/claim",body||{placement:AD_REWARD_PLACEMENT,ssv_trans_id:null},{idem:idemKey})},
  async fetchConfig(){try{const j=await this.raw("GET","/config",undefined,{noIdem:true,timeout:4000});const g=(j&&j.data&&j.data.gacha_rates)||null;if(g)applyGachaRates(g);return g||null}catch(e){return null}},
  /* 계정 연동: 이메일 OTP · Google (게스트 → 계정 전환) */
  async requestEmailOtp(email){const j=await this.raw("POST","/auth/email/otp",{email},{noIdem:true});return j.data},
  async verifyEmailOtp(email,code){const j=await this.raw("POST","/auth/email/verify",{email,code});return this.adoptAuthResult(j.data)},
  async googleLogin(idToken){const j=await this.raw("POST","/auth/google",{id_token:idToken});return this.adoptAuthResult(j.data)},
  adoptAuthResult(d){const switched=!!d.switched;const u=Object.assign({id:(d.user&&d.user.id)||d.user_id},d.user||{});
    this.storeSession({access_token:d.access_token,refresh_token:d.refresh_token,user:u,provider:(d.user&&d.user.linked_provider)||d.linked_provider||"email"});
    userName=u.nickname||u.identifier||userName||"";
    this.online=true;serverOk=true;
    if(d.save)this.applySave(d.save);else if(d.rev!==undefined)this.rev=d.rev;
    try{localStorage.setItem(ADAPTER_KEYS.migrated,"1")}catch(e){}
    this.setNetState("online");return {switched,merged:!!d.merged,provider:u.linked_provider||null,is_guest:!!u.is_guest}},
  async logout(){this.storeSession(null);this.online=false;serverOk=false;networkState="offline";try{localStorage.removeItem(ADAPTER_KEYS.migrated)}catch(e){}renderNetBadge()}
};
function accountShortLabel(){if(!Adapter.isOnline())return T("k047");const u=(Adapter.session&&Adapter.session.user)||{};return u.linked_provider?({email:T("k048"),google:T("k049")}[u.linked_provider]||T("k050")):T("k051")}
function netBadgeHTML(){const cls=Adapter.isOnline()?"online":(networkState==="connecting"?"connecting":"offline");const label=cls==="online"?T("k052"):cls==="connecting"?T("k053"):T("k054");
  return T("k055",[cls,cls==="online"?'<span class="net-dot"></span>':"",label])}
function renderNetBadge(){const el=document.getElementById("netBadge");if(!el)return;const cls=Adapter.isOnline()?"online":(networkState==="connecting"?"connecting":"offline");el.className="net-badge "+cls;
  el.innerHTML=(cls==="online"?'<span class="net-dot"></span>':"")+`<span class="net-txt">${cls==="online"?T("k052"):cls==="connecting"?T("k053"):T("k054")}</span>`}
function josaEul(word){let s=String(word||"").replace(/[\s)\]}>.,!?~\-]+$/,"");if(!s)return "를";const ch=s[s.length-1];if(/[가-힣]/.test(ch)){const c=ch.charCodeAt(0);return ((c-0xAC00)%28)?"을":"를"}if(/[0-9]/.test(ch)){return "013678".indexOf(ch)>=0?"을":"를"}if(/[A-Za-z]/.test(ch)){return "FLMNRSXZ".indexOf(ch.toUpperCase())>=0?"을":"를"}return "를"}
function offlineNotice(feature){const f=(typeof NPB_LANG!=="undefined"&&NPB_LANG.lang==="ko")?String(feature)+josaEul(feature):String(feature);openModal(T("k056",[ic("close"),esc(f)]),{boxCls:"confirm-box",kind:"offlineNotice"})}
function openApiErrorModal(title,e){const msg=(e&&e.message)||String(e);openModal(T("k057",[ic("close"),esc(title),esc(msg)]),{boxCls:"confirm-box"})}
function openConnectionInfo(){const on=Adapter.isOnline();
  if(on){const u=(Adapter.session&&Adapter.session.user)||{};const rec=Adapter.lastRecovery;
    openModal(T("k058",[ic("close"),u.linked_provider?({email:T("k059"),google:T("k049")}[u.linked_provider]||T("k060")):T("k061"),Adapter.rev,rec?T("k062",[rec.fromRev,rec.toRev]):""]),{boxCls:"confirm-box",kind:"connInfo"});
  }else{openModal(T("k063",[ic("close")]),{boxCls:"confirm-box",kind:"connInfo"})}}
async function reconnectOnline(){if(!API_BASE){toast(T("k064"));return}if(Adapter.connecting)return;toast(T("k065"));
  const ok=await Adapter.connect();
  if(ok){if(!Object.keys(S.deck).length){autoDeck(true);save()}render();
    const mig=Adapter.lastMigration&&Adapter.lastMigration.migrated;
    openModal(T("k066",[ic("close"),mig?T("k067"):T("k068")]),{boxCls:"confirm-box",kind:"connDone"});
  }else{toast(T("k069"))}}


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
function statsOf(p){return p.pos==="P"?[[T("k070"),p.pit],[T("k071"),p.ctl],[T("k072"),p.sta]]:[[T("k073"),p.bat],[T("k074"),p.pow],[T("k075"),p.spd],[T("k076"),p.def]]}
/* v1.1.1: 프로스피A식 능력치 등급 문자 — S 90+ / A 80+ / B 70+ / C 70미만 */
function statRank(v){return v>=90?["s","S"]:v>=80?["a","A"]:v>=70?["b","B"]:["c","C"]}
function statRowsHTML(p){const stats=statsOf(p);return stats.map(s=>{const rk=statRank(s[1]);return `<div class="ds-stat t-${rk[0]}"><span>${s[0]}</span><div class="ds-bar"><i style="width:${Math.max(0,Math.min(100,s[1]))}%"></i></div><b>${s[1]}</b><em class="ds-tg">${rk[1]}</em></div>`}).join("")}
/* v1.3.0: save()는 "기기 캐시 갱신 + 서버 소유 필드(prefs·라인업)만 디바운스 PUT". 클라 전체 세이브를 덮어쓰던 구 엔드포인트는 제거됐다. */
function save(){try{localStorage.setItem("bb_state",JSON.stringify(S))}catch(e){toast(T("k077"))}renderHead();Adapter.scheduleSavePut()}

/* ===== toast / modal ===== */
function toast(msg){const el=$("#toast");if(!el)return;el.textContent=msg;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2400)}
function openModal(html,opts){opts=opts||{};const layer=$("#modalLayer"),box=$("#modalBox");
  layer.className="ds-modal"+(opts.sheet?" sheet":"")+(opts.cls?" "+opts.cls:"");
  box.className="ds-modal-box"+(opts.boxCls?" "+opts.boxCls:"");
  box.innerHTML=html;layer.hidden=false;modalOpen=true;layer.dataset.kind=opts.kind||"";
  box.scrollTop=0}
function openSheet(title,body){openModal(T("k078",[ic("close"),title,body]),{sheet:true,kind:"sheet"})}
function closeModal(){if(adRingTimer){clearInterval(adRingTimer);adRingTimer=null}if(revealTimer){clearTimeout(revealTimer);revealTimer=null}
  const _kind=($("#modalLayer")&&$("#modalLayer").dataset.kind)||"";
  resultReturn=null;const layer=$("#modalLayer");if(!layer)return;layer.hidden=true;layer.className="ds-modal";delete layer.dataset.kind;$("#modalBox").innerHTML="";modalOpen=false;
  /* v1.3.3: 경기 결과 모달을 닫으면 전면 광고 기회(쿨다운 2분 · 실패 시 조용히 넘어감) */
  if(_kind==="gameover")setTimeout(()=>{try{maybeShowInterstitial()}catch(e){}},350)}
function closeModalKeepResult(){closeModal()}
$("#modalLayer").addEventListener("click",e=>{if(e.target.id==="modalLayer")closeModal()});

/* ===== card renderers ===== */
function nameSize(text,base,min){const n=String(text||"").length;let sz=base;if(n>9)sz=base-(n-9)*0.75;if(min&&sz<min)sz=min;if(sz<8)sz=8;return "font-size:"+(Math.round(sz*10)/10)+"px"}
function fullCard(id,size,level){const p=(level===undefined)?eff(id):eff(id,level,0,[]),t=teamOf(id);
  const chipRow=(p.chips&&p.chips.length)?`<div class="ds-chiprow">${p.chips.map(cid=>{const k=CHIP_BY_ID[cid];return k?`<span class="ds-chip-mini">${k.name}</span>`:""}).join("")}</div>`:"";
  return `<div class="ds-card ${size||"full"} ${p.grade}" style="--tc:${t.color}">
    <div class="ds-stripe"></div>
    <div class="ds-body">
      <div class="ds-head"><span class="ds-grade">${p.grade}</span><div><div class="ds-ovr num">${p.ovr}</div><span class="ds-pos">${p.pos}</span></div></div>
      <div class="ds-art bust-${bustOf(id)}"></div>
      <div class="ds-name" style="${nameSize(displayName(id),size==="md"?16.5:24,size==="md"?11:15)}">${esc(displayName(id))}</div>
      <div class="ds-team">${emblem(t.id)}<span class="ds-team-name">${esc(t.name)}</span><span class="ds-lv">LV +${p.lv}${p.lb?` · LB +${p.lb}`:""}</span></div>
      ${chipRow}
      <div class="ds-stats">${statRowsHTML(p)}</div>
    </div>
  </div>`}
function tileCard(id){const p=eff(id,lv(id)),t=teamOf(id),c=S.cards[id]||{n:0,lv:0};
  return T("k079",[p.grade,t.color,bustOf(id),p.grade,p.ovr,p.lb?`<span class="tile-lb">LB+${p.lb}</span>`:"",p.pos,esc(displayName(id)),p.lv,c.n])}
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
    ${isNew?'<span class="res-new">NEW</span>':T("k080")}
    <div class="res-name" style="${nameSize(displayName(id),11.5,9.5)}">${esc(displayName(id))}</div>
  </div>`}

/* ===== HUD / navigation ===== */
function directorLv(){return Math.max(1,1+Math.floor((S.season.game-1)/3)+Math.floor(Object.keys(S.cards).length/10))}
function profileHTML(){const name=userName?esc(userName)+" · ":"";
  return T("k082",[ic("pitcher"),directorLv(),name,accountShortLabel()])}
function renderHead(){const gem=$("#hudGems"),coin=$("#hudCoins");if(gem)gem.textContent=Number(S.gems||0).toLocaleString();if(coin)coin.textContent=Number(S.coins||0).toLocaleString();
  const left=$("#hudLeft");if(!left)return;
  if(tab==="home"){left.innerHTML=profileHTML()+netBadgeHTML()}
  else{left.innerHTML=T("k083",[ic("back"),tr(SCREEN_TITLE[tab]||"")])+netBadgeHTML()}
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
function openExitConfirm(){openModal(T("k084",[ic("close")]),{boxCls:"confirm-box"})}
function exitToTitle(){closeModal();titleEntered=false;$("#titleScreen").classList.remove("hidden");stopSfx();syncBgm();toast(T("k085"))}
function enterGame(){bgmUnlocked=true;if(typeof document!=="undefined"&&!document.hidden)bgmLifePaused=false;titleEntered=true;$("#titleScreen").classList.add("hidden");tab="home";render()}

/* ===== title / loading ===== */
let loadPct=0, loadDone=false;
function setLoad(p){if(p>loadPct)loadPct=p;const bar=$("#loadBar"),txt=$("#loadTxt");if(!bar||!txt)return;
  bar.style.width=loadPct+"%";txt.textContent=loadPct>=100?T("k086"):T("k087")+loadPct+"%";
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
  toast(S.settings.sfx?T("k088"):T("k089"));renderSettings();}

/* ===== v1.2.0 연출: 9회말 찬스 · 홈런 ===== */
function clutchInfo(){if(!match||match.over)return null;const d=match.user.score-match.opp.score;
  if(match.inning===9&&match.half==="bottom"&&d>=0&&d<=2)return {title:T("k090"),sub:d===0?T("k091"):T("k092",[d]),diff:d};
  if(match.inning>9&&match.half==="bottom"&&d>=0&&d<=1)return {title:T("k093"),sub:d===0?T("k094"):T("k095",[d>0?"+":"",d]),diff:d};
  return null}
function fxClear(onlyClass){const L=document.getElementById("fxLayer");if(!L)return;if(onlyClass&&L.firstChild&&!L.firstChild.classList.contains(onlyClass))return;L.innerHTML="";L.className=""}
function playHrFx(b,runs){const L=document.getElementById("fxLayer");if(!L)return;
  const isUser=batSide().isUser;const raw=parseInt(String(b.id||"").replace(/\D/g,"")||"0",10)||0;
  const dist=118+((raw*7+String(b.name||"").length*3)%27);
  L.innerHTML=T("k096",[isUser?"us":"them",isUser?"HOME RUN!":T("k097"),esc(b.name),runs,runs===4?T("k098"):"",dist]);
  clearTimeout(fxTimer);fxTimer=setTimeout(()=>fxClear("fx-hr"),2100);
  const st=document.getElementById("stage");if(st){st.classList.add("fx-shake");setTimeout(()=>st.classList.remove("fx-shake"),540)}
}
function playClutchFx(ci){const L=document.getElementById("fxLayer");if(!L||!match)return;
  L.innerHTML=T("k099",[ci.title,esc(ci.sub),match.user.score,match.opp.score,esc(match.opp.name)]);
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
function bootFail(e){
  const txt=$("#loadTxt"),bar=$("#loadBar");
  if(txt)txt.textContent=T("k100");
  if(bar)bar.style.width="100%";
  const b=$("#btnStart");if(b){b.disabled=false;b.textContent=T("k101");b.onclick=()=>location.reload()}
  const tl=$("#titleLoad");if(tl)tl.classList.remove("done");
  if(typeof console!=="undefined"&&console.error)console.error("boot failed",e);
}
async function boot(){
  try{
    setLoad(12);
    await new Promise(r=>setTimeout(r,70));
    setLoad(30);
    await new Promise(r=>setTimeout(r,30));
    setLoad(48);
    if(!Object.keys(S.deck).length)autoDeck(true);
    try{localStorage.setItem("bb_state",JSON.stringify(S))}catch(e){toast(T("k077"))}
    render();
    setLoad(60);
    /* v1.3.0: 익명 세션 → bootstrap → (필요 시) v1.2.1 로컬 세이브 1회 이전. 실패하면 오프라인 연습 모드로 부팅 */
    Adapter.loadSession();
    if(API_BASE){networkState="connecting";serverOk=false;renderNetBadge();await Adapter.connect()}
    if(Adapter.isOnline()&&!Object.keys(S.deck).length){autoDeck(true);save()}
    setLoad(88);renderHead();renderNetBadge();
    await new Promise(r=>setTimeout(r,140));
    setLoad(100);
  }catch(e){bootFail(e)}
}
if(typeof window!=="undefined"){
  window.addEventListener("unhandledrejection",()=>{try{if(typeof toast==="function"&&document.getElementById("toast"))toast(T("k102"))}catch(e){}});
}

/* ===== HOME ===== */
function bestOwned(){const ids=Object.keys(S.cards);if(!ids.length)return null;return ids.slice().sort((a,b)=>eff(b,lv(b)).ovr-eff(a,lv(a)).ovr)[0]}
function vHome(){
  const next=TEAMS[(S.season.game-1)%12],best=bestOwned();
  $("#app").innerHTML=T("k103",[S.season.game,best?fullCard(best,"full"):"",esc(next.name),next.league,S.season.game,emblem(next.id)])}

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
      <span class="ad-rw">${r.coins&&r.gems?T("k104",[r.coins.toLocaleString(),r.gems]):(r.gems?T("k105",[r.gems]):T("k106",[r.coins.toLocaleString()]))}</span>
    </div>`}).join("");
  openModal(T("k107",[ic("close"),S.att.total||0,cells,claim?T("k108",[nd]):T("k109"),claim?T("k110",[nd]):T("k111")]),{boxCls:"att-box",kind:"attendance"});
}
async function claimAttendance(){
  if(!attClaimable()){toast(T("k112"));return}
  if(!Adapter.isOnline()){offlineNotice(T("k113"));return}
  try{
    const d=await Adapter.claimAttendance();
    const rw=d.reward||{coins:0,gems:0};
    toast(T("k114",[d.cycle_day,rw.coins?T("k115",[rw.coins.toLocaleString()]):"",rw.coins&&rw.gems?" + ":"",rw.gems?T("k116",[rw.gems]):""]));
    renderAttendanceModal();
  }catch(e){toast(e.message||String(e))}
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
      <div class="ms-info"><div class="ms-title">${esc(tr(d.title))}</div>
        <div class="ms-prog"><div class="ds-progress"><i style="width:${Math.round(p/d.goal*100)}%"></i></div><span>${p}/${d.goal}</span></div></div>
      <div class="ms-rw">${rewardChipsHTML(d.coins,d.gems)}</div>
      ${isClaimed?T("k127"):ok?T("k128",[scope,d.id]):T("k129")}
    </div>`}).join("");
  openModal(T("k130",[ic("close"),scope==="d"?"on":"",dc?` <b style="color:#EF4444">●</b>`:"",scope==="w"?"on":"",wc?` <b style="color:#EF4444">●</b>`:"",scope==="d"?T("k131"):T("k132"),done,defs.length,scope==="d"?T("k133"):T("k134"),Math.round(done/defs.length*100),claimable?"ds-btn-gold":"ds-btn-ghost",scope,claimable?"":"disabled",claimable?` (${claimable})`:"",rows]),{boxCls:"mission-box",kind:"missions"});
}
async function claimMission(scope,id){
  const def=missionDefs(scope).find(x=>x.id===id);if(!def)return;
  if(!missionClaimable(scope,def)){toast(T("k135"));return}
  if(!Adapter.isOnline()){offlineNotice(T("k136"));return}
  try{await Adapter.claimMission(scope,id);toast(T("k137"));renderMissionsModal();}catch(e){toast(e.message||String(e))}
}
async function claimAllMissions(scope){
  const list=missionDefs(scope).filter(d=>missionClaimable(scope,d));
  if(!list.length){toast(T("k138"));return}
  if(!Adapter.isOnline()){offlineNotice(T("k136"));return}
  try{const d=await Adapter.claimAllMissions(scope);toast(T("k139",[(d.claimed||[]).length]));renderMissionsModal();}catch(e){toast(e.message||String(e))}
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
    const state=m.claimed?T("k140"):(hasRw?T("k141"):'<span class="mail-state">'+(m.read?T("k142"):T("k143"))+'</span>');
    return `<button class="mail-row ${m.read?"":"unread"}" data-mail="${m.id}" onclick="openMail('${m.id}')">
      <span class="mail-ic">${ic("mail")}</span>
      <span class="mail-info"><span class="mail-title">${esc(tr(m.title))}</span>
        <span class="mail-meta"><span class="mail-tag">${esc(tr(m.tag||"시스템"))}</span><span>${esc(m.date||"")}</span></span></span>
      ${state}</button>`}).join("");
  openModal(T("k144",[ic("close"),S.mailbox.length,un?"ds-btn-gold":"ds-btn-ghost",un?"":"disabled",un?` (${un})`:"",list||T("k145")]),{boxCls:"mail-box",kind:"mailbox"});
}
function openMail(id){const m=S.mailbox.find(x=>x.id===id);if(!m)return;if(!m.read){m.read=true;if(Adapter.isOnline())Adapter.markMailRead(id);save()}mailView=id;renderMailModal()}
function renderMailDetail(m){
  const hasRw=!!(m.coins||m.gems);
  openModal(T("k146",[ic("close"),ic("back"),esc(tr(m.title)),esc(tr(m.tag||"시스템")),esc(m.date||""),esc(tr(m.body||"")),hasRw?`<div style="display:flex;gap:8px;margin-top:12px;align-items:center">${m.claimed?T("k147"):rewardChipsHTML(m.coins,m.gems)}</div>`:"",hasRw&&!m.claimed?T("k148",[m.id]):""]),{boxCls:"mail-box",kind:"mailbox"});
}
async function claimMail(id){
  const m=S.mailbox.find(x=>x.id===id);if(!m)return;
  if(!(m.coins||m.gems)){m.read=true;save();renderMailModal();return}
  if(m.claimed){toast(T("k149"));return}
  if(!Adapter.isOnline()){offlineNotice(T("k150"));return}
  try{
    await Adapter.claimMail(id);
    const mm=S.mailbox.find(x=>x.id===id)||m;
    toast(T("k151",[mm.coins?T("k115",[Number(mm.coins).toLocaleString()]):"",mm.coins&&mm.gems?" · ":"",mm.gems?T("k116",[mm.gems]):""]));
    renderMailDetail(mm);
  }catch(e){toast(e.message||String(e))}
}
async function claimAllMail(){
  const list=mailUnclaimed();if(!list.length){toast(T("k152"));return}
  if(!Adapter.isOnline()){offlineNotice(T("k150"));return}
  try{
    const d=await Adapter.claimAllMail();
    toast(T("k153",[(d.claimed||[]).length]));
    mailView=null;renderMailModal();
  }catch(e){toast(e.message||String(e))}
}

/* ===== v1.1.0 TIER REWARDS ===== */
function openTierRewards(){renderTierRewards()}
function renderTierRewards(){
  const rp=S.pvp.rp, cur=PVP.tierOf(rp);
  const rows=PVP.TIERS.map(t=>{
    const reached=rp>=t.min, claimed=!!(S.pvp.claimed&&S.pvp.claimed[t.id]);
    return `<div class="tw-row ${t.id===cur.id?"cur":""} ${claimed?"claimed":""}" data-tier="${t.id}">
      <div class="tw-info"><span class="tier-badge" style="color:${t.color}"><span class="tb-dot"></span>${t.name}</span>
        <span class="tw-req">${t.min===0?T("k154"):T("k155",[t.min.toLocaleString()])} · ${reached?T("k156"):T("k157")}</span></div>
      <div class="tw-rw">${rewardChipsHTML(t.coins,t.gems)}</div>
      ${claimed?T("k158"):reached?T("k159",[t.id]):T("k160")}
    </div>`}).join("");
  openModal(T("k161",[ic("close"),rp.toLocaleString(),cur.name,rows]),{boxCls:"tier-reward-box",kind:"tierRewards"});
}
async function claimTier(id){
  const t=PVP.tierById(id);if(!t)return;
  if(S.pvp.rp<t.min){toast(T("k162"));return}
  S.pvp.claimed=S.pvp.claimed||{};
  if(S.pvp.claimed[id]){toast(T("k163"));return}
  if(!Adapter.isOnline()){offlineNotice(T("k164"));return}
  try{await Adapter.claimTier(id);toast(T("k165",[t.name,t.coins.toLocaleString(),t.gems]));renderTierRewards();}catch(e){toast(e.message||String(e))}
}

/* ===== v1.1.0 PvP (대전 · 비동기 유저덱 배틀) ===== */
function tierBadgeHTML(tierId,cls){const t=PVP.tierById(tierId);return `<span class="tier-badge ${cls||""}" style="color:${t.color}"><span class="tb-dot"></span>${t.name}</span>`}
function refreshOpps(showToast){
  pvpOpps=PVP.opponents(S,pvpExclude);
  pvpExclude=pvpExclude.concat(pvpOpps.map(e=>e.opp.id)).slice(-10);
  if(showToast)toast(T("k166"));
  if(tab==="pvp")render();
}
function vPvp(){
  if(!pvpOpps)pvpOpps=PVP.opponents(S,pvpExclude);
  const pv=S.pvp, tier=PVP.tierOf(pv.rp), nt=PVP.nextTier(pv.rp);
  const lb=PVP.leaderboard("all",S), rk=lb.me;
  const pct=nt?Math.max(2,Math.min(100,Math.round((pv.rp-tier.min)/(nt.min-tier.min)*100))):100;
  const name=userName?esc(userName):T("k167");
  const claimableTiers=PVP.TIERS.filter(t=>pv.rp>=t.min&&!(pv.claimed&&pv.claimed[t.id])).length;
  const full=pv.dailyCount>=PVP.DAILY_LIMIT;
  const cards=(pvpOpps||[]).map(e=>oppCardHTML(e)).join("");
  $("#app").innerHTML=T("k168",[name,tierBadgeHTML(tier.id,"lg"),Adapter.isOnline()?T("k169"):T("k170"),pv.rp.toLocaleString(),tier.name,nt?T("k171",[nt.name,(nt.min-pv.rp).toLocaleString()]):T("k172"),pct,rk.rank,lb.rows.length,pv.w,pv.l,pv.streak>=2?"var(--ds-gold)":"var(--ds-text-hi)",pv.streak,pv.dailyCount,PVP.DAILY_LIMIT,nt?T("k173",[nt.name]):T("k174"),nt?`RP ${nt.min.toLocaleString()}`:T("k175",[pv.rp.toLocaleString()]),nt?rewardChipsHTML(nt.coins,nt.gems):T("k176"),claimableTiers?T("k177",[claimableTiers]):T("k178"),ic("trophy"),ic("star"),ic("refresh"),cards]);
}
function oppCardHTML(e){
  const o=e.opp, t=PVP.tierById(o.tier);
  const full=S.pvp.dailyCount>=PVP.DAILY_LIMIT;
  const ace=PLAYERS[o.ace]||{id:"-",name:"-",ovr:0};
  const bats=Object.keys(o.deck).filter(k=>k!=="P").map(k=>PLAYERS[o.deck[k]]).sort((a,b)=>b.ovr-a.ovr).slice(0,2).map(p=>shortName(p.id)).join(", ");
  return T("k179",[o.id,bustOf(o.ace),t.color,tierBadgeHTML(o.tier,"sm"),o.streak>0?T("k180",[o.streak]):T("k181"),esc(o.handle),esc(o.teamName),o.w,o.l,t.color,t.name,o.ovr,esc(shortName(o.ace)||ace.name),o.rp.toLocaleString(),e.gain,e.loss,esc(bats),o.id,full?"disabled":"",full?T("k182"):T("k183")]);
}
async function startPvp(oppId){
  if(S.pvp.dailyCount>=PVP.DAILY_LIMIT){toast(T("k184",[S.pvp.dailyCount,PVP.DAILY_LIMIT]));return}
  const opp=PVP.getOpp(oppId);if(!opp)return;
  if(!Adapter.isOnline()){offlineNotice(T("k185"));return}
  if(!Object.keys(S.deck).length)autoDeck(true);
  closeModal();
  let t=null;try{t=await Adapter.pvpStart(oppId)}catch(e){toast(e.message||String(e));return}
  if(!t)return;
  newMatchPvp(opp,t);tab="game";render();
}
function newMatchPvp(opp,ticket){
  if(!Object.keys(S.deck).length)autoDeck(true);
  match={inning:1,half:"top",outs:0,bases:[null,null,null],balls:0,strikes:0,log:[],over:false,bunt:false,
    user:mkSide(T("k186"),{...S.deck},true),
    opp:mkSide(opp.handle+T("k187"),{...opp.deck},false,opp.roster),
    oppId:null,pvpOppId:opp.id,isPvp:true,ticket:ticket||null,touchedStats:new Set(),
    line:{user:[],opp:[]},cur:{user:0,opp:0}};
  log(T("k188",[opp.handle,opp.teamName]));return match;
}
/* v1.3.0: PvP 정산은 서버 RPC(POST /v1/games/npb/pvp/matches/{id}/result). RP·연승·보상은 서버 계산값 사용 */
async function finishPvp(u,o,res){
  const pvpOpp=PVP.getOpp(match.pvpOppId)||{id:match.pvpOppId,handle:T("k189"),teamName:"",rp:1000,ovr:0,tier:"bronze"};
  const result=u>o?"win":u<o?"lose":"draw";
  let d=null;
  try{d=await Adapter.pvpResult(match.ticket&&match.ticket.match_id,{result,score:{user:u,opp:o},digest:JSON.stringify({score:[u,o],innings:match.inning})});}catch(e){toast(e.message||String(e));}
  if(!d){if(tab==="game")vGame();return;}
  const beforeRp=Math.max(0,d.rp-d.delta);
  const curLb=PVP.leaderboard("all",S);
  const tmp=Object.assign({},S,{pvp:Object.assign({},S.pvp,{rp:beforeRp})});
  const beforeLb=PVP.leaderboard("all",tmp);
  const out={opp:pvpOpp,delta:d.delta,beforeRp:beforeRp,afterRp:d.rp,rankBefore:beforeLb.me?beforeLb.me.rank:0,rankAfter:curLb.me?curLb.me.rank:0,streak:d.streak,bestStreak:d.best_streak,
    coins:d.rewards.coins-d.rewards.bonus_coins,gems:d.rewards.gems-d.rewards.bonus_gems,bonusCoins:d.rewards.bonus_coins,bonusGems:d.rewards.bonus_gems,
    tierBefore:PVP.tierOf(beforeRp).id,tierAfter:PVP.tierOf(d.rp).id};
  log(T("k190",[d.delta>=0?"+":"",d.delta,d.rewards.coins.toLocaleString(),d.rewards.gems?T("k191",[d.rewards.gems]):""]));
  if(tab==="game")vGame();
  showGameOverPvp(u,o,res,out);
}
function showGameOverPvp(u,o,res,out){
  const cls=u>o?"win":u<o?"lose":"draw";
  const tierUp=PVP.tierIndex(out.tierAfter)>PVP.tierIndex(out.tierBefore);
  const nt=PVP.tierById(out.tierAfter);
  const totCoins=out.coins+out.bonusCoins, totGems=out.gems+out.bonusGems;
  openModal(T("k192",[cls,res,u,o,esc(out.opp.name),esc(out.opp.teamName),out.beforeRp.toLocaleString(),out.afterRp.toLocaleString(),out.delta>=0?"up":"down",out.delta>=0?"+":"",out.delta,out.rankBefore,out.rankAfter,out.rankAfter<=out.rankBefore?"up":"down",out.rankAfter<out.rankBefore?T("k193",[out.rankBefore-out.rankAfter]):out.rankAfter>out.rankBefore?T("k194",[out.rankAfter-out.rankBefore]):T("k195"),out.streak,out.streak>=2?"up":"",out.streak>=2?T("k196",[out.bonusCoins.toLocaleString()]):T("k197",[out.bestStreak||out.streak]),tierUp?T("k198",[tierBadgeHTML(out.tierAfter,"lg"),nt.name]):"",icGen("g-coin"),totCoins.toLocaleString(),totGems?`<span class="reward-chip gem">${icGen("g-gem")} +${totGems}</span>`:"",out.bonusCoins||out.bonusGems?T("k199",[out.coins.toLocaleString(),out.gems?T("k200",[out.gems]):""]):""]),{boxCls:"over-box",kind:"gameover"});
}

/* ===== v1.1.0 RANKING (주간 / 전체 + 내 순위 고정 행) ===== */
function setRankTab(t){rankingTab=t;render()}
function vRanking(){
  const lb=PVP.leaderboard(rankingTab,S), me=lb.me, pv=S.pvp, tier=PVP.tierOf(pv.rp), nt=PVP.nextTier(pv.rp);
  const pct=nt?Math.max(2,Math.min(100,Math.round((pv.rp-tier.min)/(nt.min-tier.min)*100))):100;
  const wkMe=PVP.leaderboard("weekly",S).me;
  const rows=lb.rows.map(r=>{
    const pos=r.rank<=3?`rk-pos p${r.rank}`:"rk-pos";
    return T("k201",[r.isMe?"me":"",r.rank<=3?"r"+r.rank:"",r.rank,pos,r.rank,r.isMe?ic("star","emblem"):emblem(r.teamId),esc(tr(r.name)),r.isMe?T("k202"):"",esc(tr(r.teamName)),tierBadgeHTML(r.tier,"sm"),r.ovr,r.w,r.l,r.rp.toLocaleString()])}).join("");
  const tl=PVP.TIERS.map(t=>`<div class="tier-row ${t.id===tier.id?"cur":""}"><span class="tier-badge sm" style="color:${t.color}"><span class="tb-dot"></span>${t.name}</span><span>${t.min===0?T("k203"):t.min.toLocaleString()+" RP+"} ${pv.rp>=t.min?'<b style="color:#86EFAC">✓</b>':""}</span></div>`).join("");
  $("#app").innerHTML=T("k204",[rankingTab==="all"?"on":"",rankingTab==="weekly"?"on":"",ic("trophy"),rankingTab==="weekly"?T("k205"):T("k206"),rows,me.rank,esc(tr(me.name)),esc(tr(me.teamName)),me.w,me.l,me.ovr,rankingTab==="weekly"?T("k207"):T("k208"),me.rp.toLocaleString(),userName?esc(userName):T("k167"),tierBadgeHTML(tier.id,"lg"),pv.rp.toLocaleString(),tier.name,nt?T("k171",[nt.name,(nt.min-pv.rp).toLocaleString()]):T("k172"),pct,wkMe.rank,me.rank,lb.rows.length,pv.w,pv.l,pv.streak,pv.bestStreak||0,tl,ic("trophy")]);
}

/* ===== GACHA ===== */
/* v1.3.3: 온라인 /v1/config.gacha_rates 실시간 반영(공시 확률표 단일 소스) — 기본값 SSR 3 · SR 12 · R 35 · N 50 · 천장 50 */
function applyGachaRates(g){
  if(!g||typeof g!=="object")return false;
  const num=k=>{const v=Number(g[k]);return isFinite(v)&&v>0?v:null};
  const ssr=num("SSR"),sr=num("SR"),r=num("R"),n=num("N"),pity=num("pity");
  if(ssr!==null&&sr!==null&&r!==null&&n!==null){ODDS.length=0;ODDS.push(["SSR",ssr],["SR",sr],["R",r],["N",n]);}
  if(pity!==null)PITY_MAX=Math.floor(pity);
  try{if(typeof titleEntered!=="undefined"&&titleEntered&&tab==="gacha"&&!modalOpen)render()}catch(e){}
  return true
}
function poolOf(g){return Object.values(PLAYERS).filter(p=>p.grade===g)}
function oddsRows(){return ODDS.map(([g,pct])=>{const n=poolOf(g).length;return {g,pct,n,per:n?(pct/n):0}})}
function sampleOf(g){return poolOf(g).slice().sort((a,b)=>b.ovr-a.ovr)[0].id}
function modeText(){return Adapter.isOnline()?T("k209"):T("k210")}
function vGacha(){
  const owned=Object.keys(S.cards).sort((a,b)=>eff(b,lv(b)).ovr-eff(a,lv(a)).ovr);
  const samples=["SSR","SR","R","N"].map(g=>sampleOf(g));
  $("#app").innerHTML=T("k211",[samples.map((id,i)=>`<div class="compare-cell">${fullCard(id,"md",0)}<div class="comp-cap ${["SSR","SR","R","N"][i]}">${["SSR","SR","R","N"][i]} ${ODDS[i][1]}%</div></div>`).join(""),owned.length,owned.map(id=>{const c=S.cards[id];return T("k212",[id,esc(displayName(id)),tileCard(id),id,c.lv>=5?T("k213"):T("k214")+c.lv])}).join(""),S.pity,Math.min(100,S.pity/PITY_MAX*100),ODDS.map(([g,p])=>`<span class="rate-chip ${g}">${g} ${p}%</span>`).join(""),icGen("g-gem"),icGen("g-gem"),ic("info"),modeText(),ic("card"),ic("shield"),ic("plus"),owned.length,S.pity,T("k431"),twFixedNotice()])}
function openShortage(cost){openModal(T("k215",[ic("close"),cost.toLocaleString(),S.gems.toLocaleString()]),{boxCls:"confirm-box"})}
function rollLocal(){let g="N";
  if(S.pity>=PITY_MAX-1){g="SSR"}
  else{let r=Math.random()*100;for(const [nm,p] of ODDS){if(r<p){g=nm;break}r-=p}}
  return g}
async function draw(n){
  if(drawing)return;
  const cost=n===1?60:540;
  if(S.gems<cost){openShortage(cost);return}
  if(!Adapter.isOnline()){offlineNotice(tr("카드 뽑기"));return}
  drawing=true;
  const before={};Object.keys(S.cards).forEach(id=>before[id]=S.cards[id].n);
  let got=[];
  try{
    const d=await Adapter.gacha(n);
    if(!d){drawing=false;return}
    got=d.got||[];
  }catch(e){
    drawing=false;
    openApiErrorModal(T("k216"),e);
    return;
  }
  drawing=false;
  render();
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
  openModal(T("k217",[(!still&&hasSSR)?`<div class="result-ray" style="animation-delay:${Math.max(0,Math.round(ssrIdx*75*spd))}ms"></div><div class="ssr-flash" style="animation-delay:${Math.max(0,Math.round(ssrIdx*75*spd)+80)}ms"></div>`:"",isTen?T("k218"):T("k219"),isTen?"":"one",isTen?got.map((id,i)=>`<div class="result-cell ${PLAYERS[id].grade}" style="--d:${still?0:delays[i]}ms">${resultCard(id,isNew[i])}</div>`).join(""):`<div class="result-cell ${PLAYERS[got[0]].grade}" style="--d:0ms"><div class="result-single">${!isNew[0]?T("k220"):'<span class="res-new">NEW</span>'}${fullCard(got[0],"full")}</div></div>`,newCount,got.length-newCount,ODDS.map(([g,p])=>`<span>${g} ${p}%</span>`).join("·"),S.pity,still?"hide":""]),{cls:"result-modal"+(still?" skip":""),boxCls:"result-box"+(isTen?"":" one"),kind:"result"});
  if(!still){revealTimer=setTimeout(()=>{const sk=$("#resultSkip");if(sk)sk.classList.add("hide");revealTimer=null},totalMs)}
  document.getElementById("modalLayer").dataset.revealMs=String(totalMs);
}
function skipReveal(){const layer=$("#modalLayer");layer.classList.add("skip");const sk=$("#resultSkip");if(sk)sk.classList.add("hide");if(revealTimer){clearTimeout(revealTimer);revealTimer=null}}
function openOdds(){
  if(modalOpen&&$("#modalLayer").dataset.kind==="result"&&resultState){resultReturn={got:resultState.got.slice(),isNew:resultState.isNew.slice()}}
  const rows=oddsRows();
  openModal(T("k221",[ic("close"),rows.map(r=>T("k222",[r.g,r.g,r.pct,r.n,r.per.toFixed(2)])).join(""),rows.map(r=>r.g+" "+r.n+T("k223")).join(" · "),S.pity,T("k431"),twFixedNotice(),ODDS.map(([g,p])=>g+" "+p+"%").join(" · ")]),{kind:"odds"});
}
function closeOdds(){if(resultReturn){const r=resultReturn;resultReturn=null;showResultModal(r.got,r.isNew,true)}else closeModal()}
async function enhance(id,fromDetail){
  const c=S.cards[id];if(!c)return;
  if(c.lv>=5){toast(T("k224"));return}
  if(c.n<2){toast(T("k225"));return}
  if(S.coins<500){toast(T("k226"));return}
  if(!Adapter.isOnline()){offlineNotice(T("k227"));return}
  try{
    const d=await Adapter.grow("enhance",id,{});
    if(!d)return;
    if(fromDetail){openCardDetail(id)}else{render()}
    toast(T("k228",[PLAYERS[id].name,d.lv]));
    pulseChip("coin");
  }catch(e){toast(e.message||String(e))}
}
function lbStars(n){return "★".repeat(Math.max(0,n))+"☆".repeat(Math.max(0,LB_MAX-n))}
function broadKind(id){return PLAYERS[id].pos==="P"?"pit":"bat"}
function chipInventory(kind){return CHIPS.filter(c=>c.kind===kind&&((S.chips&&S.chips[c.id])||0)>0)}
function openCardDetail(id){
  const p=eff(id),t=teamOf(id),c=S.cards[id]||{n:0,lv:0,lb:0,chips:[]};
  const lbv=lb(id), nxt=lbv<LB_MAX?LB_COSTS[lbv+1]:null, chs=chipsOf(id), kind=broadKind(id);
  const slots=[0,1].map(i=>{
    if(i>=skillSlots(id))return T("k229",[ic("lock"),i+1]);
    const cid=chs[i];
    if(!cid)return T("k230",[ic("plus"),i+1,id,i]);
    const k=CHIP_BY_ID[cid];
    return T("k231",[ic("star"),k.name,k.desc,id,i]);
  }).join("");
  const inv=chipInventory(kind).reduce((a,k)=>a+(S.chips[k.id]||0),0);
  const lbLine=nxt?T("k232",[lbv+1,nxt.dup,nxt.coins.toLocaleString()]):T("k233");
  openModal(T("k234",[ic("close"),fullCard(id,"full"),esc(displayName(id)),emblem(t.id),esc(t.name),t.league,handOf(id).h,handOf(id).label,gradeColor(p.grade),p.grade,p.pos,p.ovr,p.lv,lbStars(lbv),lbv,c.n,kind==="pit"?T("k235"):T("k236"),inv,slots,id,ic("plus"),lbv<LB_MAX?"ds-btn-gold":"ds-btn-ghost",id,lbv>=LB_MAX?"disabled":"",ic("star"),id,ic("refresh"),lbLine,SYNTH_DUP,SYNTH_COINS,kind==="pit"?T("k235"):T("k236")]),{boxCls:"detail-modal",kind:"detail"});
}
function openChipPicker(cardId,slotIdx){
  if(slotIdx>=skillSlots(cardId)){toast(T("k237"));return}
  if(slotIdx===1&&chipsOf(cardId).length<1){toast(T("k238"));return}
  const kind=broadKind(cardId),have=chipInventory(kind).filter(k=>chipsOf(cardId).indexOf(k.id)<0);
  const rows=have.map(k=>T("k239",[k.id,cardId,slotIdx,k.id,ic("star"),k.name,k.desc,S.chips[k.id]||0])).join("");
  openSheet(T("k240",[esc(PLAYERS[cardId].name),slotIdx+1]),rows?T("k241",[kind==="pit"?T("k242"):T("k243"),rows]):T("k244"));
}
async function equipChip(cardId,slotIdx,cid){const c=S.cards[cardId],k=CHIP_BY_ID[cid];if(!c||!k)return;
  if(k.kind!==broadKind(cardId)){toast(T("k245"));return}
  if(slotIdx>=skillSlots(cardId)){toast(T("k246"));return}
  if((S.chips[cid]||0)<1){toast(T("k247"));return}
  if(slotIdx===1&&chipsOf(cardId).length<1){toast(T("k238"));return}
  if(!Adapter.isOnline()){offlineNotice(T("k248"));return}
  const arr=(c.chips||[]).slice();arr[slotIdx]=cid;const req=arr.filter(Boolean);
  try{const d=await Adapter.grow("equip_chips",cardId,{chips:req});if(!d)return;
    save();closeModal();openCardDetail(cardId);toast(T("k249",[k.name]));sfxPlay("mitt",{vol:.4});
  }catch(e){toast(e.message||String(e))}
}
async function unequipChip(cardId,slotIdx){const c=S.cards[cardId];if(!c||!Array.isArray(c.chips))return;const cid=c.chips[slotIdx];if(!cid)return;
  if(!Adapter.isOnline()){offlineNotice(T("k250"));return}
  const req=c.chips.slice();req.splice(slotIdx,1);
  try{const d=await Adapter.grow("equip_chips",cardId,{chips:req});if(!d)return;
    openCardDetail(cardId);toast(T("k251"));
  }catch(e){toast(e.message||String(e))}
}
function askLimitBreak(id){const c=S.cards[id];if(!c)return;const cur=lb(id);if(cur>=LB_MAX){toast(T("k252"));return}
  const cost=LB_COSTS[cur+1],p=eff(id),np=eff(id,lv(id),cur+1,chipsOf(id)),gain=np.ovr-p.ovr;
  const okDup=c.n>=cost.dup, okCoin=S.coins>=cost.coins;
  openModal(T("k253",[ic("close"),cur+1,esc(PLAYERS[id].name),lbStars(cur),lbStars(cur+1),p.ovr,np.ovr,gain,gain,p.grade,okDup?"var(--ds-text-hi)":"#FCA5A5",cost.dup,c.n,okCoin?"var(--ds-text-hi)":"#FCA5A5",cost.coins.toLocaleString(),S.coins.toLocaleString(),cur+1===1?T("k254"):"",cur+1===LB_MAX?T("k255"):"",id,okDup&&okCoin?"":"disabled"]),{boxCls:"confirm-box",kind:"limitbreak"});
}
async function doLimitBreak(id){const c=S.cards[id];if(!c)return;const cur=lb(id);if(cur>=LB_MAX){toast(T("k252"));return}
  const cost=LB_COSTS[cur+1];if(c.n<cost.dup){toast(T("k256"));return}if(S.coins<cost.coins){toast(T("k257"));return}
  if(!Adapter.isOnline()){offlineNotice(T("k258"));return}
  const before=eff(id).ovr;
  try{const d=await Adapter.grow("limit_break",id,{});if(!d)return;
    const gain=eff(id).ovr-before;bumpMission("enh",0);pulseChip("coin");
    sfxPlay("levelup_jingle");openCardDetail(id);toast(T("k259",[d.lb||lb(id),gain,gain]));
  }catch(e){toast(e.message||String(e))}
}
function askSynth(id){const c=S.cards[id];if(!c)return;const kind=broadKind(id),okDup=c.n>=SYNTH_DUP,okCoin=S.coins>=SYNTH_COINS;
  openModal(T("k260",[ic("close"),esc(PLAYERS[id].name),c.n,kind==="pit"?T("k235"):T("k236"),okDup?"var(--ds-text-hi)":"#FCA5A5",SYNTH_DUP,c.n,okCoin?"var(--ds-text-hi)":"#FCA5A5",SYNTH_COINS.toLocaleString(),S.coins.toLocaleString(),kind==="pit"?T("k242"):T("k243"),id,okDup&&okCoin?"":"disabled"]),{boxCls:"confirm-box",kind:"synth"});
}
async function doSynth(id){const c=S.cards[id];if(!c)return;if(c.n<SYNTH_DUP){toast(T("k256"));return}if(S.coins<SYNTH_COINS){toast(T("k257"));return}
  const kind=broadKind(id);
  if(!Adapter.isOnline()){offlineNotice(T("k261"));return}
  try{
    const d=await Adapter.grow("synthesize",id,{});if(!d)return;
    const k=CHIP_BY_ID[d.chip_id];if(!k)return;
    pulseChip("coin");sfxPlay("levelup_jingle",{vol:.6});
    openModal(T("k262",[ic("close"),ic("star"),k.name,k.desc,(S.chips[k.id]||0),esc(PLAYERS[id].name),kind==="pit"?T("k235"):T("k236"),id]),{boxCls:"confirm-box",kind:"synthResult"});
  }catch(e){toast(e.message||String(e))}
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
  if(!selSlot){toast(T("k263"));return}
  const pos=selSlot;for(const s of SLOT_ORDER)if(S.deck[s]===id)delete S.deck[s];
  S.deck[pos]=id;selSlot=null;save();render();toast(T("k264",[pos,PLAYERS[id].name]));
}
function benchRow(id,inDeck){
  const p=eff(id,lv(id)),t=teamOf(id);
  const matchCls=(selSlot&&PLAYERS[id].pos===selSlot)?"match":"";
  return `<button class="bench-row ${matchCls} ${inDeck?"indeck":""}" onclick="pickCard('${id}')">
    <span class="bench-bust bust-${bustOf(id)}" style="--tc:${t.color}"></span>
    <span class="bench-pos">${p.pos}</span>
    <span class="hand-tag ${handOf(id).h}">${handOf(id).label}</span>
    <span class="bench-name" style="${nameSize(shortName(id),(selSlot&&PlayersMismatch(id))?12:13.5,10)}">${esc(shortName(id))}</span>
    ${selSlot&&PlayersMismatch(id)?T("k265"):""}
    <span class="bench-grade ${p.grade}">${p.grade}</span>
    <span class="bench-ovr num">${p.ovr}</span>
  </button>`;
}
function PlayersMismatch(id){return selSlot&&PLAYERS[id].pos!==selSlot}
function setLineupTab(t){lineupTab=t;selSlot=null;render()}
function moveBatting(i,d){const j=i+d;if(j<0||j>=S.batting.length)return;const a=S.batting.slice();const t=a[i];a[i]=a[j];a[j]=t;S.batting=a;save();render();toast(T("k266",[j+1]))}
function vOrderPanel(){
  const rows=S.batting.map((sl,i)=>{
    const id=S.deck[sl];
    if(!id||!S.cards[id])return T("k267",[i+1,sl]);
    const p=eff(id),h=handOf(id);
    return T("k268",[i+1,sl,i+1,bustOf(id),teamOf(id).color,esc(displayName(id)),p.pos,esc(shortName(id)),h.h,h.label,p.ovr,i,i===0?"disabled":"",i+1,i,i===S.batting.length-1?"disabled":"",i+1,nameSize(shortName(id),13.5,10)])}).join("");
  return T("k269",[rows]);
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
      <div class="staff-top"><span class="staff-name" title="${esc(displayName(id))}" style="${nameSize(shortName(id),13.5,10)}">${esc(shortName(id))}</span><span class="hand-tag ${h.h}">${h.label}</span><b class="staff-ovr num">${p.ovr}</b></div>
      <div class="staff-actions">${actions||""}</div>
    </div></div>`};
  const starterRow=(st&&S.cards[st])?mk(st,T("k270"),"starter",T("k271")):T("k272");
  const bp=(S.bullpen||[]).filter(id=>S.cards[id]&&PLAYERS[id].pos==="P"&&id!==st);
  const bpRows=bp.map((id,i)=>mk(id,T("k273")+(i+1),"bull",
    T("k274",[i,i===0?"disabled":"",i,i===bp.length-1?"disabled":"",id]))).join("");
  const others=Object.keys(S.cards).filter(id=>PLAYERS[id].pos==="P"&&id!==st&&bp.indexOf(id)<0).sort((a,b)=>eff(b).ovr-eff(a).ovr);
  const otherRows=others.map(id=>mk(id,T("k275"),"wait",T("k276",[id,id]))).join("");
  return T("k277",[starterRow,bp.length,BULLPEN_MAX,bpRows||T("k278"),otherRows||T("k279")]);
}
function setStarter(id){if(!S.cards[id]||PLAYERS[id].pos!=="P")return;const old=S.deck.P;if(old===id)return;
  S.deck.P=id;S.bullpen=(S.bullpen||[]).filter(x=>x!==id);
  if(old&&S.cards[old]&&S.bullpen.indexOf(old)<0&&S.bullpen.length<BULLPEN_MAX)S.bullpen.unshift(old);
  save();render();toast(T("k280",[PLAYERS[id].name]))}
function toggleBullpen(id){if(id===S.deck.P){toast(T("k281"));return}
  if(!S.cards[id]||PLAYERS[id].pos!=="P")return;
  if(!Array.isArray(S.bullpen))S.bullpen=[];
  const i=S.bullpen.indexOf(id);
  if(i>=0)S.bullpen.splice(i,1);
  else{if(S.bullpen.length>=BULLPEN_MAX){toast(T("k282",[BULLPEN_MAX]));return}S.bullpen.push(id)}
  save();render();toast(i>=0?T("k283",[PLAYERS[id].name]):T("k284",[PLAYERS[id].name]))}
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
    body=T("k285",[selSlot,list.length,list.map(id=>benchRow(id,inDeck.has(id))).join("")]);
  }else{
    const bench=allOwned.filter(id=>PLAYERS[id].pos!=="P"&&!inDeck.has(id)).sort((a,b)=>eff(b).ovr-eff(a).ovr);
    const pitchers=allOwned.filter(id=>PLAYERS[id].pos==="P").sort((a,b)=>(inDeck.has(b)?1:0)-(inDeck.has(a)?1:0)||eff(b).ovr-eff(a).ovr);
    body=T("k286",[bench.length?bench.map(id=>benchRow(id,false)).join(""):T("k287"),pitchers.map(id=>benchRow(id,inDeck.has(id))).join("")]);
  }
  const slots=SLOT_ORDER.map(s=>{const id=S.deck[s],pos=SLOT_POS[s]||[0,0];
    return T("k288",[selSlot===s?"sel":"",pos[0],pos[1],s,s,id&&S.cards[id]?slotCard(id):T("k289",[s])])}).join("");
  const hint=lineupTab==="order"?T("k290"):lineupTab==="staff"?T("k291"):(selSlot?T("k292",[selSlot]):T("k293"));
  $("#app").innerHTML=T("k294",[lineupCount(),teamPower().toLocaleString(),hint,slots,lineupTab==="bench"?"on":"",lineupTab==="order"?"on":"",lineupTab==="staff"?"on":"",body,lineupTab==="bench"?T("k295"):""])}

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
    user:mkSide(T("k186"),{...S.deck},true),opp:mkSide(opp.name,aiLineup(opp),false),oppId:opp.id,line:{user:[],opp:[]},cur:{user:0,opp:0},
    ticket:null,ticketP:null,touchedStats:new Set()};
  /* v1.3.0: 온라인이면 경기 시작 시 서버 매치 티켓을 받아 둔다(정산 RPC가 티켓으로 결과를 검증). 오프라인이면 연습 경기 */
  if(Adapter.isOnline()){const m=match;try{m.ticketP=Adapter.matchStart(opp.id).then(d=>{if(d)m.ticket=d;return d}).catch(()=>null)}catch(e){}
  }else{try{match.practiceSnapshot={stats:JSON.stringify(S.stats)}}catch(e){}}
  log(T("k296",[opp.name]));return match}
function batSide(){return match.half==="top"?match.user:match.opp}
function defSide(){return match.half==="top"?match.opp:match.user}
function curBatter(){const s=batSide();return s.order[s.idx%9]}
function curPitcher(){return defSide().pitcher}
function sideEff(id,side){return side.isUser?eff(id):eff(id,0,0,[])}
function pEff(id){return sideEff(id,defSide())}
function bEff(id){return sideEff(id,batSide())}
function log(t){match.log.unshift(t);if(!fastSim)updateLogBox()}
function updateLogBox(){const el=$("#logLines");if(el)el.innerHTML=match.log.slice(0,2).map(l=>`<div class="log-line">${esc(l)}</div>`).join("")}
function stat(id){if(match&&match.touchedStats)match.touchedStats.add(id);S.stats[id]=S.stats[id]||{pa:0,ab:0,h:0,hr:0,rbi:0,bb:0,k:0,sb:0,ipOuts:0,er:0,kp:0,w:0,l:0,sv:0};return S.stats[id]}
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
  if(r<pBall){match.balls++;log(T("k297",[match.balls,match.strikes,b.name]));if(match.balls>=4)return endPA("bb")}
  else if(r<pBall+pStrike){const foul=Math.random()<.38;if(foul&&match.strikes<2){match.strikes++;log(T("k298",[match.balls,match.strikes]));sfxPlay("foul")}
    else if(foul){log(T("k299",[match.balls,match.strikes]));sfxPlay("foul")}
    else{match.strikes++;log(T("k300",[Math.random()<.5?T("k301"):T("k302"),match.balls,match.strikes]));
      if(match.strikes>=3)return endPA("k");sfxPlay("strike",{vol:.55})}}
  else return inPlay(b,p,diff,(bf.hr||0)+edge*.006);
  renderGame()}
function buntPlay(b,p){const r=Math.random();if(r<.62&&match.bases.some(Boolean)){log(T("k303",[b.name]));
    advance(1,true);match.outs++;recordPA("out");nextBatter()}else if(r<.8){log(T("k304",[b.name]));hitAdvance(1,b);recordPA("h",1);nextBatter()}
  else{log(T("k305"));match.outs++;recordPA("out");nextBatter()}afterOuts()}
function inPlay(b,p,diff,hrBonus){let r=Math.random();const hr=Math.max(.006,.035+b.pow/2500+diff*.12+(hrBonus||0)), hit=.24+diff*.35;
  if(r<hr)return endPA("hr");r-=hr;if(r<hit*.18)return endPA("2b");r-=hit*.18;if(r<hit*.04)return endPA("3b");r-=hit*.04;
  if(r<hit*.78)return endPA("1b");if(r<hit*.84)return endPA("err");
  if(match.bases[0]&&match.outs<2&&Math.random()<.28)return endPA("dp");
  if(match.bases[2]&&match.outs<2&&Math.random()<.45)return endPA("sf");
  return endPA("out")}
function scoreRuns(n){if(n<=0)return;const s=batSide();s.score+=n;match.cur[s.isUser?"user":"opp"]+=n;
  if(s.isUser)stat(curBatter()).rbi+=n;log(T("k306",[n,match.user.score,match.opp.score]))}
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
  if(kind==="bb"){log(T("k307",[b.name]));let runs=0;if(match.bases[0]&&match.bases[1]&&match.bases[2])runs=1;
    if(match.bases[0]&&match.bases[1])match.bases[2]=match.bases[1];if(match.bases[0])match.bases[1]=match.bases[0];match.bases[0]=curBatter();scoreRuns(runs)}
  else if(kind==="k"){log(T("k308",[b.name]));match.outs++;sfxPlay("strike")}
  else if(kind==="hr"){const hrRuns=match.bases.filter(Boolean).length+1;log(T("k309",[b.name,hrRuns]));hitAdvance(4,b);
    sfxPlay("bat_homerun");sfxPlay("crowd_big");sfxPlay("homerun_jingle");if(!fastSim)playHrFx(b,hrRuns)}
  else if(kind==="3b"){log(T("k310",[b.name]));hitAdvance(3,b);sfxPlay("bat_extra");sfxPlay("crowd_cheer")}
  else if(kind==="2b"){log(T("k311",[b.name]));hitAdvance(2,b);sfxPlay("bat_extra");sfxPlay("crowd_cheer")}
  else if(kind==="1b"){log(T("k312",[b.name]));hitAdvance(1,b);sfxPlay("bat_line");sfxPlay("crowd_cheer",{vol:.3})}
  else if(kind==="err"){log(T("k313",[b.name]));defSide().err++;hitAdvance(1,b);batSide().hits--;sfxPlay("mitt")}
  else if(kind==="dp"){log(T("k314",[b.name]));match.bases[0]=null;match.outs+=2;sfxPlay("mitt")}
  else if(kind==="sf"){log(T("k315",[b.name]));match.bases[2]=null;scoreRuns(1);match.outs++;sfxPlay("mitt")}
  else{log(T("k316",[[T("k317"),T("k318"),T("k319")][Math.floor(Math.random()*3)],b.name]));match.outs++;sfxPlay("mitt")}
  nextBatter();afterOuts()}
function nextBatter(){batSide().idx++;match.balls=0;match.strikes=0}
function afterOuts(){if(checkEnd())return renderGame();
  if(match.outs>=3){const s=batSide();match.line[s.isUser?"user":"opp"].push(match.cur[s.isUser?"user":"opp"]);
    match.cur={user:0,opp:0};log(T("k320",[match.inning,match.half==="top"?T("k321"):T("k322"),match.user.score,match.opp.score]));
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
  if(pool.length){d.pitcher=pool[0];d.usedPitchers.add(pool[0]);d.pitchCount=0;log(T("k323",[PLAYERS[pool[0]].name]))}}}
function canSteal(){if(!match||match.over||!batSide().isUser)return false;const B=match.bases;
  if(B[0]&&!B[1])return true;if(B[1]&&!B[2])return true;return false}
function steal(){
  const i=match.bases[0]?0:match.bases[1]?1:-1;
  if(i<0||match.bases[i+1]){toast(T("k324"));return}
  const isU=batSide().isUser;const runner=match.bases[i],sp=(isU?eff(runner):eff(runner,0,0,[])).spd,cs=isU?chipFx(eff(runner)).steal:0;
  if(Math.random()<.55+sp/250+cs){match.bases[i+1]=runner;match.bases[i]=null;log(T("k325",[PLAYERS[runner].name]));if(batSide().isUser)stat(runner).sb++}
  else{match.bases[i]=null;match.outs++;log(T("k326",[PLAYERS[runner].name]));afterOuts();return}
  renderGame()}
function changePitcher(id){const d=defSide();if(!d.isUser){toast(T("k327"));return}
  if(d.usedPitchers.has(id)){toast(T("k328"));return}
  d.pitcher=id;d.usedPitchers.add(id);d.pitchCount=0;log(T("k329",[PLAYERS[id].name]));renderGame()}
function pinchHit(id){const s=batSide();if(!s.isUser)return;const i=s.idx%9;
  if(!s.order.includes(id)&&!S.cards[id])return;
  log(T("k330",[PLAYERS[id].name,PLAYERS[s.order[i]].name]));s.order[i]=id;match.balls=match.strikes=0;renderGame()}
function simPA(){let guard=0;const idx=batSide().idx,half=match.half,inn=match.inning;
  while(!match.over&&guard++<30){pitch();if(batSide().idx!==idx||match.half!==half||match.inning!==inn)break}}
function simHalf(){const half=match.half,inn=match.inning;let g=0;
  while(!match.over&&match.half===half&&match.inning===inn&&g++<60)simPA()}
function simAll(){let g=0;while(match&&!match.over&&g++<200)simHalf()}
function finish(){if(match.over)return;match.over=true;const u=match.user.score,o=match.opp.score;
  const res=u>o?T("k331"):u<o?T("k332"):T("k333");log(T("k334",[u,o,res]));
  const up=match.user.pitcher,starterId=match.user.starter;
  if(u>o){stat(match.user.ipOuts>=15?starterId:up).w++;if(up!==starterId&&o>=u-3)stat(up).sv++}
  if(u<o)stat(starterId).l++;
  if(match.isPvp){finishPvp(u,o,res);return}
  if(!Adapter.isOnline()){ /* 오프라인 연습: 보상 없음 · 결과(시즌·스탯·재화) 저장 안 함 — 경기 중 누적한 스탯도 경기 시작 시점으로 되돌린다 */
    if(match.practiceSnapshot){try{S.stats=JSON.parse(match.practiceSnapshot.stats)}catch(e){}}
    if(tab==="game")vGame();
    showGameOver(u,o,res,0,{practice:true});
    return;
  }
  settleLeagueMatch(u,o,res);
}
/* v1.3.0: 리그 경기 정산은 서버 RPC(POST /v1/games/npb/matches/{id}/result). 시즌표·보상·미션은 서버가 갱신 */
async function settleLeagueMatch(u,o,res){
  let t=match.ticket;
  if(!t&&match.ticketP){try{t=await match.ticketP}catch(e){}}
  if(!t||!t.match_id){if(tab==="game")vGame();showGameOver(u,o,res,0,{note:T("k335")});return}
  const result=u>o?"win":u<o?"lose":"draw";
  const stats={};(match.touchedStats||new Set()).forEach(id=>{if(S.stats[id])stats[id]=S.stats[id]});
  try{
    const d=await Adapter.matchResult(t.match_id,{result,score:{user:u,opp:o},innings:match.inning,digest:JSON.stringify({score:[u,o],innings:match.inning}),stats});
    if(tab==="game")vGame();
    if(!d){showGameOver(u,o,res,0,{note:T("k336")});return}
    showGameOver(u,o,res,d.rewards.coins,{gems:d.rewards.gems});
  }catch(e){if(tab==="game")vGame();showGameOver(u,o,res,0,{note:(e&&e.message)||T("k337")});}
}
function showGameOver(u,o,res,reward,opt){opt=opt||{};
  const cls=u>o?"win":u<o?"lose":"draw";
  const practice=!!opt.practice;
  const gems=(opt.gems!==undefined)?opt.gems:(u>o?20:0);
  openModal(T("k338",[cls,res,u,o,esc(match?match.opp.name:""),practice?T("k339"):"",opt.note?`<div class="sub" style="text-align:center;margin-top:6px">${esc(opt.note)}</div>`:"",practice?T("k340"):`<span class="reward-chip">${icGen("g-coin")} +${Number(reward||0).toLocaleString()}</span>${gems?`<span class="reward-chip gem">${icGen("g-gem")} +${gems}</span>`:""}`]),{boxCls:"over-box",kind:"gameover"})}
/* ===== GAME VIEW ===== */
function miniDiamond(){const B=match.bases;
  return `<div class="mini-diamond"><svg viewBox="0 0 84 66" aria-hidden="true"><path d="M42 12 66 33 42 54 18 33Z" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1.5"/></svg>
    <span class="md-base b2 ${B[1]?"occ":""}"></span><span class="md-base b3 ${B[2]?"occ":""}"></span><span class="md-base b1 ${B[0]?"occ":""}"></span><span class="md-base hm"></span></div>`}
function lineScoreTable(){const n=Math.max(9,match.line.user.length,match.line.opp.length);
  const row=(label,arr,side)=>`<tr><td>${label}</td>${Array.from({length:n},(_,i)=>`<td>${arr[i]!==undefined?arr[i]:(match.inning===i+1&&!match.over?match.cur[side]:"-")}</td>`).join("")}<td><b style="color:var(--ds-gold)">${side==="user"?match.user.score:match.opp.score}</b></td><td>${side==="user"?match.user.hits:match.opp.hits}</td><td>${side==="user"?match.user.err:match.opp.err}</td></tr>`;
  return T("k341",[Array.from({length:n},(_,i)=>`<th>${i+1}</th>`).join(""),row(T("k186"),match.line.user,"user"),row(esc(match.opp.name),match.line.opp,"opp")])}
function vGame(){
  if(!match)newMatch();
  const b=curBatter(),p=curPitcher(),bat=batSide(),def=defSide(),B=match.bases;
  const bh=handOf(b),ph=handOf(p),edge=platoonEdge(b,p),role=def.pitcher===def.starter?T("k270"):T("k342"),ci=clutchInfo();
  const defPos=Object.entries(def.deck).filter(([s])=>s!=="DH").map(([s,id])=>`${s} ${shortName(id)}`).join(" · ");
  const canBunt=bat.isUser&&!match.over, canPinch=bat.isUser&&!match.over, canChangeP=def.isUser&&!match.over, cs=canSteal();
  $("#app").innerHTML=T("k343",[ci?" clutch-on":"",match.user.score,match.inning,match.half==="top"?T("k321"):T("k322"),match.opp.score,esc(match.opp.name),ci?`<div class="clutch-ribbon" id="clutchRibbon"><b>${ci.title}</b><span>${esc(ci.sub)}</span></div>`:"",esc(shortName(b)),PLAYERS[b].pos,bh.h,bh.label,edge>0?"up":"down",edge>0?T("k344"):T("k345"),esc(shortName(p)),def.pitchCount,ph.h,ph.label,def.isUser?role:T("k346")+(def.pitcher===def.starter?T("k270"):T("k342")),[0,1,2].map(i=>`<i class="cnt-dot ${i<Math.min(match.balls,3)?"on b":""}"></i>`).join(""),match.balls,[0,1,2].map(i=>`<i class="cnt-dot ${i<Math.min(match.strikes,3)?"on s":""}"></i>`).join(""),match.strikes,[0,1,2].map(i=>`<i class="cnt-dot ${i<Math.min(match.outs,3)?"on o":""}"></i>`).join(""),match.outs,miniDiamond(),B[1]?"on":"",B[2]?"on":"",B[0]?"on":"",match.log.slice(0,2).map(l=>`<div class="log-line">${esc(l)}</div>`).join(""),match.over?(match.isPvp?T("k347"):T("k348")):
    T("k349",[ic("ball"),cs?"":"off",ic("steal"),canBunt?"":"off",ic("bunt"),canPinch?"":"off",ic("pinch"),canChangeP?"":"off",ic("pitcher"),ic("skip")]),esc(defPos),match.inning,match.half==="top"?T("k321"):T("k322"),esc(match.opp.name)])}
function renderGame(){if(fastSim)return;if(tab==="game")vGame();renderHead()}
function onSteal(){if(!match||match.over)return;if(!batSide().isUser){toast(T("k350"));return}if(!canSteal()){toast(T("k324"));return}steal()}
function onBunt(){if(!match||match.over)return;if(!batSide().isUser){toast(T("k351"));return}match.bunt=true;pitch()}
function onPinch(){if(!match||match.over)return;if(!batSide().isUser){toast(T("k352"));return}
  const bench=Object.keys(S.cards).filter(id=>PLAYERS[id].pos!=="P"&&!match.user.order.includes(id)).sort((a,b)=>eff(b,lv(b)).ovr-eff(a,lv(a)).ovr);
  openSheet(T("k353"),bench.length?T("k354",[esc(displayName(curBatter())),bench.map(id=>{const p=eff(id,lv(id));return `<button class="sheet-row" onclick="doPinch('${id}')"><span class="bench-bust bust-${bustOf(id)}" style="--tc:${teamOf(id).color}"></span><span class="bench-pos">${p.pos}</span><span class="bench-name" style="${nameSize(shortName(id),13.5,10)}">${esc(shortName(id))}</span><span class="bench-grade ${p.grade}">${p.grade}</span><span class="bench-ovr num">${p.ovr}</span></button>`}).join("")]):T("k355"))}
function doPinch(id){closeModal();pinchHit(id)}
function onChangePitcher(){if(!match||match.over)return;if(!defSide().isUser){toast(T("k327"));return}
  const used=match.user.usedPitchers,cur=curPitcher();
  const bpCount=(S.bullpen||[]).filter(id=>S.cards[id]&&PLAYERS[id].pos==="P"&&id!==S.deck.P).length;
  const rp=bullpenList().filter(id=>S.cards[id]&&!used.has(id));
  openSheet(T("k356"),rp.length?T("k357",[esc(displayName(cur)),defSide().pitchCount,cur===match.user.starter?T("k270"):T("k342"),bpCount,rp.map((id,i)=>{const p=eff(id),h=handOf(id);const role=i<bpCount?T("k342"):T("k275");return `<button class="sheet-row" onclick="doChangePitcher('${id}')"><span class="bench-bust bust-${bustOf(id)}" style="--tc:${teamOf(id).color}"></span><span class="bench-pos">P</span><span class="bench-name" style="${nameSize(shortName(id),13.5,10)}">${esc(shortName(id))}</span><span class="hand-tag ${h.h}">${h.label}</span><span class="staff-badge ${role===T("k342")?"bull":"wait"}">${role}</span><span class="bench-grade ${p.grade}">${p.grade}</span><span class="bench-ovr num">${p.ovr}</span></button>`}).join("")]):T("k358"))}
function doChangePitcher(id){closeModal();changePitcher(id)}
function openSkipSheet(){if(!match||match.over)return;
  openSheet(T("k359"),T("k360"))}
function doSkip(kind){closeModal();if(!match||match.over)return;fastSim=true;try{if(kind==="pa")simPA();else if(kind==="half")simHalf();else simAll()}finally{fastSim=false}renderGame()}
function openLineScore(){if(!match)return;
  openModal(T("k361",[ic("close"),lineScoreTable(),match.isPvp?T("k362",[esc(match.opp.name)]):T("k363",[TEAMS.map(t=>T("k364",[t.id,t.id===match.oppId?"selected":"",esc(t.name),t.league])).join("")])]),{boxCls:"line-box"})}
function changeOpp(){const sel=$("#oppSel");const id=sel?sel.value:null;closeModal();newMatch(id);render()}
function openFullLog(){if(!match)return;
  openModal(T("k365",[ic("close"),match.inning,match.half==="top"?T("k321"):T("k322"),match.user.score,match.opp.score,match.log.map((l,i)=>`<div>${i===0?"<b>":"<span>"}${esc(l)}${i===0?"</b>":"</span>"}</div>`).join("")]),{boxCls:"line-box"})}

/* ===== HUB: season / shop / ads ===== */
function standingsRows(){
  const rows=[{id:"ME",name:T("k186"),short:T("k186"),isMe:true,w:S.season.w,l:S.season.l,d:S.season.d},
    ...TEAMS.map(t=>({id:t.id,name:t.name,short:t.short,isMe:false,...(S.season.table[t.id]||{w:0,l:0,d:0})}))];
  const pct=r=>(r.w+r.l)?r.w/(r.w+r.l):0;
  return rows.sort((a,b)=>pct(b)-pct(a)||b.w-a.w||a.l-b.l||a.name.localeCompare(b.name));
}
function rateText(num,den){if(!den)return "-";const s=(num/den).toFixed(3);return s.startsWith("0.")?s.slice(1):s}
function pctText(r){return rateText(r.w,r.w+r.l)}
function rankHTML(rows){
  return T("k366",[rows.map((r,i)=>`<tr class="${r.isMe?"me":""} ${i===0?"top":""}"><td>${i+1}${r.isMe?" ★":""}</td><td><div class="rank-team">${r.isMe?ic("star","emblem"):emblem(r.id)}<span>${esc(r.short)}</span></div></td><td>${r.w}</td><td>${r.l}</td><td>${r.d}</td><td>${pctText(r)}</td></tr>`).join("")])}
function statsEntries(){return Object.entries(S.stats).filter(([,s])=>s.pa||s.ipOuts||s.w||s.l||s.sv)}
function statsPreview(){const rows=statsEntries().filter(([,s])=>s.pa).sort((a,b)=>b[1].pa-a[1].pa).slice(0,3);
  if(!rows.length)return T("k367");
  return T("k368",[rows.map(([id,s])=>`<tr><td>${esc(PLAYERS[id].name)}</td><td>${rateText(s.h,s.ab)}</td><td>${s.hr}</td><td>${s.rbi}</td></tr>`).join("")])}
function statsTable(){
  const rows=statsEntries().sort((a,b)=>(b[1].pa-a[1].pa)||(b[1].ipOuts-a[1].ipOuts)).slice(0,30);
  if(!rows.length)return T("k369");
  return T("k370",[rows.map(([id,s])=>`<tr><td>${esc(PLAYERS[id].name)}</td><td>${rateText(s.h,s.ab)}</td><td>${s.h}</td><td>${s.hr}</td><td>${s.rbi}</td><td>${s.sb}</td><td>${Math.floor(s.ipOuts/3)}.${s.ipOuts%3}</td><td>${s.kp}</td><td>${s.w}</td><td>${s.l}</td><td>${s.sv}</td></tr>`).join("")])}
function bonusOf(p){if(!p.gems||!p.price)return 0;const base=1100/60,per=p.price/p.gems;return Math.max(0,Math.round((base/per-1)*100))}
function vHub(){
  const rows=standingsRows();
  const shop=PRODUCTS.map(p=>{const bonus=bonusOf(p),isStarter=p.id==="starter";
    return T("k371",[isStarter?"featured gold":"",isStarter?T("k372"):(bonus>0?T("k373",[bonus>=20?"gold":"",bonus]):""),icGen("g-"+p.id.replace(/_/g,"-")),tr(p.name),p.gems.toLocaleString(),p.coins?T("k374",[p.coins.toLocaleString()]):"",p.price.toLocaleString(),p.id])}).join("");
  $("#app").innerHTML=T("k375",[hubFocus==="season"?'style="box-shadow:0 0 0 1px rgba(255,201,74,.35),0 10px 30px rgba(0,0,0,.45)"':"",hubSeasonTab==="rank"?"on":"",hubSeasonTab==="stats"?"on":"",S.season.game,hubSeasonTab==="rank"?rankHTML(rows):`<div class="stats-wrap">${statsTable()}</div>`,hubSeasonTab==="rank"?T("k376",[statsPreview()]):"",hubFocus==="shop"?'style="box-shadow:0 0 0 1px rgba(255,201,74,.35),0 10px 30px rgba(0,0,0,.45)"':"",shop,hubFocus==="ad"?'style="box-shadow:0 0 0 1px rgba(255,201,74,.35),0 10px 30px rgba(0,0,0,.45)"':"",icGen("g-ad-reward"),AD_DAILY_LIMIT]);
  const _shopEl=$("#app .hub-shop");if(_shopEl){const _sn=_shopEl.querySelector(".shop-note");if(_sn)_sn.insertAdjacentHTML("beforebegin",walletSummaryHTML())}}
function askResetSeason(){if(Adapter.isOnline()){openModal(T("k377",[ic("close")]),{boxCls:"confirm-box",kind:"onlineBlocked"});return}
  openModal(T("k378",[ic("close")]),{boxCls:"confirm-box"})}
function doResetSeason(){if(Adapter.isOnline()){closeModal();toast(T("k379"));return}
  const t={};TEAMS.forEach(x=>t[x.id]={w:0,l:0,d:0});S.season={game:1,w:0,l:0,d:0,table:t};S.stats={};
  closeModal();save();render();toast(T("k380"))}
/* 상점·광고 보상 UI — 이 버전에서는 결제/광고 미제공: 결제·지급 없이 '이용 안내' 모달만 제공(허위 결제 문구 0) */
function openShopNotice(pid){
  const p=PRODUCTS.find(x=>x.id===pid);
  openModal(T("k381",[ic("close"),p?T("k382",[tr(p.name),p.price.toLocaleString(),p.gems.toLocaleString(),p.coins?T("k374",[p.coins.toLocaleString()]):""]):""]),{boxCls:"confirm-box",kind:"shopNotice"})}
function buy(pid){openShopNotice(pid)}
/* ===== v1.3.3 AdMob (보상형 · 전면) — 네이티브 SDK는 Capacitor.Plugins.AdMob ===== */
const AD_INTERSTITIAL_COOLDOWN_MS=120000;
let adInitP=null, adBound=false, adFlow=null, adClaimP=null, adRewardSeen=false, adInterBusy=false, lastInterstitialAt=0;
function admobPlugin(){try{return (window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.AdMob)||null}catch(e){return null}}
function bindAdMobEvents(A){
  if(adBound)return; adBound=true;
  try{
    A.addListener("onRewardedVideoAdShowed",()=>{ pauseBgm(); });
    A.addListener("onRewardedVideoAdReward",()=>{ onRewardAdReward(); });
    A.addListener("onRewardedVideoAdDismissed",()=>{ onRewardAdDismissed(); });
    A.addListener("onRewardedVideoAdFailedToShow",()=>{ if(adFlow){ adFlow=null; adRewardSeen=false; resumeBgm(); toast(T("k436")); } });
    A.addListener("interstitialAdShowed",()=>{ pauseBgm(); });
    A.addListener("interstitialAdDismissed",()=>{ resumeBgm(); });
    A.addListener("interstitialAdFailedToShow",()=>{ resumeBgm(); });
  }catch(e){}
}
function admobInit(){
  const A=admobPlugin(); if(!A)return Promise.reject(new Error("ADMOB_UNAVAILABLE"));
  if(!adInitP){ adInitP=Promise.resolve().then(()=>A.initialize({initializeForTesting:false})).catch(e=>{adInitP=null;throw e}); }
  return adInitP.then(()=>{ bindAdMobEvents(A); return A; });
}
/* 보상 지급은 네이티브 onRewardedVideoAdReward(끝까지 시청 완료) 콜백에서만 시작한다. 실패·중도 종료 시 지급 없음. */
function onRewardAdReward(){
  if(!adFlow||adRewardSeen)return;
  adRewardSeen=true;
  adClaimP=claimAdRewardOnline();
}
/* v1.3.5: 광고 시청 완료(OnUserEarnedReward) 콜백에서만 청구한다 → 409 AD_SSV_PENDING 은 같은 idemKey 로 최대 3회 재시도 */
async function claimAdRewardOnline(){
  let msg=null;
  await claimAdRewardWithRetry({
    placement:AD_REWARD_PLACEMENT,
    onReward:function(data){ msg=applyAdReward(data,function(){}); },
    onError:function(e){
      const code=(e&&e.code)||"";
      if(code==="AD_NOT_READY")msg=T("k031");
      else if(code==="LIMIT_REACHED"||code==="ALREADY_CLAIMED")msg=T("k438",[AD_DAILY_LIMIT]);
      else msg=T("k439");
    }
  });
  return msg;
}
function onRewardAdDismissed(){
  const flow=adFlow, seen=adRewardSeen, cp=adClaimP;
  adFlow=null; adRewardSeen=false; adClaimP=null;
  resumeBgm();
  if(!flow)return;
  if(!seen){ toast(T("k440")); return; }
  if(cp)cp.then(msg=>{ if(msg)toast(msg) });
}
async function watchAd(){
  if(adRewardClaimInFlight)return adRewardClaimInFlight;
  if(adFlow)return;
  if(S.adCount>=AD_DAILY_LIMIT){ toast(T("k438",[AD_DAILY_LIMIT])); return; }
  const A=admobPlugin();
  if(!A){ openAdNotice(); return; }
  if(!Adapter.isOnline()){ offlineNotice(tr("광고 보상")); return; }
  adFlow="rewarded"; adRewardSeen=false; adClaimP=null;
  try{
    await admobInit();
    const uid=(Adapter.session&&Adapter.session.user&&Adapter.session.user.id)||"";
    const opt={adId:AD_IDS.rewarded,isTesting:false};
    if(uid)opt.ssv={userId:String(uid)};
    await A.prepareRewardVideoAd(opt);
    const pr=A.showRewardVideoAd();
    if(pr&&pr.then)pr.then(()=>{ if(adFlow&&!adRewardSeen)onRewardAdReward(); }).catch(()=>{ if(adFlow){ adFlow=null; adRewardSeen=false; resumeBgm(); toast(T("k436")); } });
  }catch(e){
    if(adFlow){ adFlow=null; adRewardSeen=false; resumeBgm(); toast(T("k436")); }
  }
}
async function maybeShowInterstitial(){
  if(adFlow||adInterBusy)return;
  if(Date.now()-lastInterstitialAt<AD_INTERSTITIAL_COOLDOWN_MS)return;
  const A=admobPlugin(); if(!A)return;
  if(!Adapter.isOnline())return;
  adInterBusy=true;
  try{
    await admobInit();
    await A.prepareInterstitial({adId:AD_IDS.interstitial,isTesting:false});
    lastInterstitialAt=Date.now();
    await A.showInterstitial();
  }catch(e){ /* 광고 없음·미준비: 조용히 넘어감 */ }
  finally{ adInterBusy=false; }
}
function openAdNotice(){
  openModal(T("k383",[ic("close"),AD_DAILY_LIMIT]),{boxCls:"confirm-box",kind:"adNotice"})}

/* ===== v1.3.5: AdMob SSV 보상 청구 — 409 AD_SSV_PENDING 재시도 드롭인 (BEGIN) =====
 * POST /v1/games/npb/ad-reward/claim  { placement: AD_REWARD_PLACEMENT, ssv_trans_id: null }
 * - 409 AD_SSV_PENDING 만 "같은 X-Idempotency-Key" 로 max(기본 백오프 2s→4s→6s, retry_after_ms) 대기 후 최대 3회 재시도
 * - 그 외 오류(401/429 LIMIT_REACHED/422/네트워크)는 재시도 없이 기존 오류 토스트 계약(onError) 유지
 * - 중복 클릭 잠금: 진행 중이면 같은 약속 반환 + 버튼 disabled/aria-busy, finally 에서 반드시 해제
 * - 4개 국어 토스트: k445(확인 대기 중) · k446(재시도 초과 미수신) · k447(정상 지급 완료)
 *   (v1.3.3 이 k431~k444 를 이미 사용해 v1.3.5 토스트 토큰은 다음 빈 번호 k445~k447 로 옮겼다) */
const AD_SSV_PENDING_CODE="AD_SSV_PENDING";
const AD_SSV_RETRY_DELAYS_MS=Object.freeze([2000,4000,6000]);
const AD_SSV_TOAST_KEYS=Object.freeze({pending:"k445",pendingTimeout:"k446",rewarded:"k447"});
let adRewardClaimInFlight=null;

function isAdRewardClaimInFlight(){return adRewardClaimInFlight!==null}

function setAdRewardLock(locked){
  try{
    if(typeof document==="undefined")return;
    document.querySelectorAll("[data-ad-claim-btn], .ad-btn").forEach(function(btn){
      btn.disabled=!!locked;
      if(btn.classList)btn.classList.toggle("is-busy",!!locked);
      if(btn.setAttribute)btn.setAttribute("aria-busy",locked?"true":"false");
    });
  }catch(e){}
}

function normalizeAdClaimError(err,fallbackStatus){
  if(err&&typeof err==="object"){
    const be=(err.body&&err.body.error)||{};
    const code=err.code||be.code||"INTERNAL";
    const out={code:code,message:err.message||be.message||code,status:err.status||fallbackStatus||0};
    if(be.retry_after_ms!==undefined)out.retry_after_ms=be.retry_after_ms;
    if(err.retry_after_ms!==undefined)out.retry_after_ms=err.retry_after_ms;
    if(be.retryable!==undefined)out.retryable=be.retryable;
    if(err.network)out.network=true;
    return out;
  }
  return {code:"INTERNAL",message:String(err||"INTERNAL"),status:fallbackStatus||0};
}

/* 성공 응답 반영: 서버 wallets·state·rev 반영 후 광고 보상 지급 토스트(k447). 지급 문구를 돌려준다 */
function applyAdReward(data,notify){
  let gain=30;
  try{
    if(data){
      if(data.state)Adapter.applySave(data);else Adapter.applyPatch(data);
      try{Adapter.setNetState("online")}catch(e){}
      const g=Number(data.reward_gems!==undefined?data.reward_gems:(data.reward&&data.reward.gems));
      if(Number.isFinite(g)&&g>0)gain=g;
    }
    if(typeof renderHead==="function")renderHead();
  }catch(e){}
  const text=T(AD_SSV_TOAST_KEYS.rewarded,[gain]);
  (typeof notify==="function"?notify:toast)(text);
  return text;
}

/* 같은 광고 1회 시청 = 같은 idemKey(최초 요청 + 최대 3회 재시도), 새 광고 시청은 호출 1번당 새 키 자동 생성 */
async function claimAdRewardWithRetry(opts){
  opts=opts||{};
  if(adRewardClaimInFlight)return adRewardClaimInFlight;
  const transport=opts.transport||function(body,idemKey){return Adapter.claimAdReward(idemKey,body).then(function(j){return {ok:true,status:200,data:(j&&j.data!==undefined)?j.data:j}},function(err){return {ok:false,status:(err&&err.status)||0,error:err}})};
  const delaysMs=opts.delaysMs||AD_SSV_RETRY_DELAYS_MS;
  const sleep=opts.sleep||function(ms){return new Promise(function(resolve){setTimeout(resolve,ms)})};
  const showToast=opts.showToast||toast;
  const onReward=opts.onReward||function(data){return applyAdReward(data,showToast)};
  const onError=opts.onError||function(e){showToast((e&&e.message)||String(e))};
  const onPendingGaveUp=opts.onPendingGaveUp||function(){};
  const idemKey=opts.idemKey||Adapter.newIdem();
  const body={placement:opts.placement||AD_REWARD_PLACEMENT,ssv_trans_id:null};
  adRewardClaimInFlight=(async function(){
    let attempt=0;
    setAdRewardLock(true);
    try{
      for(;;){
        let res;
        try{res=await transport(body,idemKey,attempt)}
        catch(err){const error=normalizeAdClaimError(err);onError(error);return {status:"error",error,attempts:attempt+1,idemKey}}
        if(res&&res.ok===true){await onReward(res.data,res);return {status:"rewarded",data:res.data,attempts:attempt+1,idemKey}}
        const error=normalizeAdClaimError((res&&res.error)||{code:"INTERNAL"},res&&res.status);
        if(error.code===AD_SSV_PENDING_CODE){
          if(attempt<delaysMs.length){
            const serverMs=Number(error.retry_after_ms);
            const floorMs=Number.isFinite(serverMs)&&serverMs>0?serverMs:0;
            const waitMs=Math.max(delaysMs[attempt],floorMs);
            showToast(T(AD_SSV_TOAST_KEYS.pending));
            await sleep(waitMs);
            attempt+=1;
            continue;
          }
          showToast(T(AD_SSV_TOAST_KEYS.pendingTimeout));
          onPendingGaveUp();
          return {status:"pending_timeout",attempts:attempt+1,idemKey};
        }
        onError(error);
        return {status:"error",error,attempts:attempt+1,idemKey};
      }
    }finally{
      adRewardClaimInFlight=null;
      setAdRewardLock(false);
    }
  })();
  return adRewardClaimInFlight;
}
/* ===== v1.3.5: AdMob SSV 보상 청구 — 409 AD_SSV_PENDING 재시도 드롭인 (END) ===== */

/* ===== SETTINGS / ACCOUNT ===== */
function openSettings(){settingsView="main";renderSettings()}
function toggleBgm(){
  if(!S.settings)S.settings={bgm:true,sfx:false,bgmSet:false};
  S.settings.bgmSet=true;S.settings.bgm=!S.settings.bgm;
  save();
  if(S.settings.bgm){bgmUnlocked=true;if(typeof document!=="undefined"&&!document.hidden)bgmLifePaused=false;syncBgm();toast(T("k384"))}
  else{syncBgm();toast(T("k385"))}
  renderSettings();
}
function toggleSpeed(){
  S.settings.speed=S.settings.speed==="fast"?"normal":"fast";
  save();document.body.classList.toggle("speed-fast",S.settings.speed==="fast");renderSettings();
  toast(S.settings.speed==="fast"?T("k386"):T("k387"));
}
function askResetAll(){
  if(Adapter.isOnline()){openModal(T("k388",[ic("close")]),{boxCls:"confirm-box",kind:"onlineBlocked"});return}
  openModal(T("k389",[ic("close")]),{boxCls:"confirm-box",kind:"resetAll"});
}
function doResetAll(){
  const keepSpeed=(S.settings&&S.settings.speed)||"normal";
  localStorage.removeItem("bb_state");
  S=normalize(starter());S.settings.speed=keepSpeed;
  if(!Object.keys(S.deck).length)autoDeck(true);
  localStorage.setItem("bb_state",JSON.stringify(S));
  pvpOpps=null;pvpExclude=[];match=null;rankingTab="all";mailView=null;
  closeModal();tab="home";render();toast(T("k390"));
}
function renderSettings(){
  let body="";
  if(settingsView==="main"){
    body=T("k391",[ic("music"),S.settings.bgm?T("k392"):T("k393"),S.settings.bgm?" on":"",S.settings.bgm?"true":"false",ic("sound"),sfxEnabled()?T("k394"):T("k393"),sfxEnabled()?" on":"",sfxEnabled()?"true":"false",ic("skip"),S.settings.speed==="fast"?T("k395"):T("k396"),S.settings.speed==="fast"?T("k397"):T("k398"),ic("refresh"),ic("user"),Adapter.isOnline()?((Adapter.session&&Adapter.session.user&&Adapter.session.user.linked_provider)?({email:T("k399"),google:T("k400")}[Adapter.session.user.linked_provider]||T("k401")):T("k402")):T("k403"),Adapter.isOnline()?T("k404")+(accountShortLabel()):T("k405"),ic("info"),ic("shield")]);
  }else if(settingsView==="account"){
    const on=Adapter.isOnline();const u=(Adapter.session&&Adapter.session.user)||{};const prov=u.linked_provider||null;
    body=T("k406",[ic("back"),prov?({email:T("k399"),google:T("k400")}[prov]||T("k401")):(on?T("k407"):T("k408")),on?T("k409",[prov?T("k410"):T("k411")]):T("k412"),on?T("k413",[ic("logout")]):"",on?T("k414"):T("k415")]);
  }else if(settingsView==="support"){
    body=T("k416",[ic("back")]);
  }else if(settingsView==="terms"){
    body=T("k417",[ic("back")]);
  }
  if(settingsView==="main")body+='<div class="set-section"><div class="set-sec-title">'+tr("언어")+'</div>'+langRowHTML()+disclaimerHTML()+'</div>';
  openModal(T("k418",[ic("close"),body]),{boxCls:"settings-box",kind:"settings"});
}
function saveLocalOnly(){try{localStorage.setItem("bb_state",JSON.stringify(S))}catch(e){}}
async function sendEmailOtp(){
  const em=($("#otpEmail")?$("#otpEmail").value:"").trim();
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){toast(T("k419"));return}
  if(!Adapter.isOnline()){toast(T("k420"));return}
  try{await Adapter.requestEmailOtp(em);const hint=$("#otpHint");if(hint)hint.innerHTML=T("k421",[""]);toast(T("k423"));}
  catch(e){toast(e.message||String(e))}
}
async function verifyEmailOtp(){
  const em=($("#otpEmail")?$("#otpEmail").value:"").trim();const code=($("#otpCode")?$("#otpCode").value:"").trim();
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){toast(T("k419"));return}
  if(!/^\d{6}$/.test(code)){toast(T("k424"));return}
  try{const r=await Adapter.verifyEmailOtp(em,code);afterAccountLink(r,T("k425"));}catch(e){toast(e.message||String(e))}
}
let googleBusy=false;
function googleNative(){try{return (window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.GoogleAuth)||null}catch(e){return null}}
async function finishGoogleLink(tok){
  if(!Adapter.isOnline()){toast(T("k420"));return}
  try{const r=await Adapter.googleLogin(tok);afterAccountLink(r,"Google");}
  catch(e){
    const code=(e&&e.code)||"";
    if(code==="NETWORK"||(e&&e.network))toast(T("k435"));
    else if(code==="INVALID_INPUT"||code==="AUTH_REQUIRED")toast(T("k434"));
    else toast((e&&e.message)||T("k434"));
  }
}
/* v1.3.3: Android Credential Manager(GoogleAuth 네이티브 플러그인)에서 id_token을 받아
   window.__NPB_GOOGLE_ID_TOKEN → Adapter.googleLogin → POST /v1/auth/google 로 연결한다. */
async function googleAccountLink(){
  if(googleBusy)return;
  let tok=window.__NPB_GOOGLE_ID_TOKEN||"";
  const ga=googleNative();
  if(!tok&&(!ga||typeof ga.signIn!=="function")){
    openModal(T("k426",[ic("close")]),{boxCls:"confirm-box",kind:"googleInfo"});return;
  }
  if(!tok){
    if(!Adapter.isOnline()){toast(T("k420"));return}
    googleBusy=true;
    try{
      const res=await ga.signIn({});
      tok=(res&&(res.idToken||res.id_token))||"";
    }catch(e){
      const code=String((e&&(e.code||e.message))||"");
      if(/CANCEL/i.test(code))toast(T("k432"));
      else if(/NO_CREDENTIAL/i.test(code))toast(T("k433"));
      else if(/NETWORK|TIMEOUT|UNAVAILABLE/i.test(code))toast(T("k435"));
      else toast(T("k434"));
      return;
    }finally{googleBusy=false}
    if(!tok){toast(T("k434"));return}
    try{window.__NPB_GOOGLE_ID_TOKEN=tok}catch(e){}
  }
  try{await finishGoogleLink(tok);}
  finally{try{window.__NPB_GOOGLE_ID_TOKEN=""}catch(e){}}
}
function afterAccountLink(r,label){
  settingsView="main";render();renderSettings();
  if(r&&r.switched){toast(T("k427"));
    openModal(T("k428",[ic("close"),esc(label)]),{boxCls:"confirm-box",kind:"accountSwitched"});
  }else{toast(T("k429",[label]))}
}
async function logout(){await Adapter.logout();userName="";try{localStorage.removeItem("bb_state");localStorage.removeItem(ADAPTER_KEYS.backup)}catch(e){}S=normalize(starter());if(!Object.keys(S.deck).length)autoDeck(true);saveLocalOnly();settingsView="main";render();renderSettings();toast(T("k430"))}

/* ===== expose runtime hooks ===== */
if(typeof window!=="undefined"){window.BB={get S(){return S},get token(){return token},get serverOk(){return serverOk},get tab(){return tab},get match(){return match},get selSlot(){return selSlot},
  Adapter,get adapter(){return Adapter},get online(){return Adapter.isOnline()},get networkState(){return networkState},get rev(){return Adapter.rev},get lastRecovery(){return Adapter.lastRecovery},get lastMigration(){return Adapter.lastMigration},get lastSavePut(){return Adapter.lastSavePut},
  openConnectionInfo,reconnectOnline,offlineNotice,openApiErrorModal,sendEmailOtp,verifyEmailOtp,googleAccountLink,afterAccountLink,saveLocalOnly,accountShortLabel,netBadgeHTML,
  get bgmStatus(){return {enabled:bgmEnabled(),track:bgmKey,want:bgmTrackForScreen(),paused:bgmEl?bgmEl.paused:true,volume:bgmEl?bgmEl.volume:0,time:bgmEl?bgmEl.currentTime:0,unlocked:bgmUnlocked,lifePaused:bgmLifePaused}},
  pauseBgm,resumeBgm,syncBgm,toggleBgm,
  newMatch,simAll,go,render,draw,showResultModal,openOdds,openSettings,openLineScore,watchAd,openAdNotice,openShopNotice,isAdRewardClaimInFlight,claimAdRewardWithRetry,applyAdReward,setAdRewardLock,normalizeAdClaimError,AD_SSV_PENDING_CODE,AD_SSV_RETRY_DELAYS_MS,AD_SSV_TOAST_KEYS,AD_REWARD_PLACEMENT,autoDeck,TEAMS,PLAYERS,ODDS,enterGame,onBack,applyGachaRates,get PITY_MAX(){return PITY_MAX},get AD_IDS(){return AD_IDS},maybeShowInterstitial,openRatesPage,setState:function(x){S=normalize(x);save();render()},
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
window.addEventListener("npb-lang-change",function(){try{applyI18nStatic();if(typeof render==="function"&&titleEntered)render();if(typeof renderNetBadge==="function")renderNetBadge();if(typeof modalOpen!=="undefined"&&modalOpen){const l=$("#modalLayer");if(l&&l.dataset.kind==="settings")renderSettings();}}catch(e){}});
if(document.getElementById("app")){try{applyI18nStatic()}catch(e){}boot()}
