"use strict";
// 스타디움 나이트 카드 베이스볼 서버 — 의존성 없음(Node 내장만). Render 무료 배포 가능.
// 주의: Render 무료 파일시스템은 재배포/재시작 시 초기화될 수 있음 → 운영 시 DB_PATH를 영속 디스크나 외부 DB로 교체.
const http=require("http"),fs=require("fs"),path=require("path"),crypto=require("crypto");
const PORT=process.env.PORT||8080, DB_PATH=process.env.DB_PATH||path.join(__dirname,"data","db.json");
const html=fs.readFileSync(path.join(__dirname,"public","index.html"),"utf8");
const TEAMS=new Function("return "+html.match(/const TEAMS=(\[[\s\S]*?\]);\nconst SLOTS/)[1])();
const PLAYERS={};TEAMS.forEach(t=>t.players.forEach((p,i)=>{const ovr=p[2];
 PLAYERS[t.id+"-"+i]={id:t.id+"-"+i,name:p[0],pos:p[1],ovr,grade:ovr>=90?"SSR":ovr>=86?"SR":ovr>=84?"R":"N"}}));
const ODDS=[["SSR",5],["SR",20],["R",45],["N",30]];
const PITY_MAX=30, AD_DAILY_LIMIT=5;
const PRODUCTS={gems_60:{gems:60},gems_330:{gems:330},gems_760:{gems:760},starter:{gems:600,coins:10000}};
let db={users:{},tokens:{}};
try{db=JSON.parse(fs.readFileSync(DB_PATH,"utf8"))}catch(e){}
function persist(){fs.mkdirSync(path.dirname(DB_PATH),{recursive:true});fs.writeFileSync(DB_PATH,JSON.stringify(db))}
function hashPw(pw,salt){return crypto.scryptSync(pw,salt,64).toString("hex")}
function dayKey(){return new Date(Date.now()+9*3600*1000).toISOString().slice(0,10)}
function normalizeState(s){
 if(!s||typeof s!=="object"||!s.cards||!s.season)return starter();
 if(!s.deck)s.deck={}; if(!s.stats)s.stats={};
 s.coins=Number(s.coins)||0; s.gems=Number(s.gems)||0; s.pity=Number(s.pity)||0;
 if(typeof s.adCount!=="number")s.adCount=0;
 if(typeof s.starterUsed!=="boolean")s.starterUsed=false;
 if(!s.settings||typeof s.settings!=="object")s.settings={};
 if(typeof s.settings.sfx!=="boolean")s.settings.sfx=false;
 if(!s.settings.bgmSet){s.settings.bgm=true;s.settings.bgmSet=false}
 else if(typeof s.settings.bgm!=="boolean")s.settings.bgm=true;
 if(s.adDate!==dayKey()){s.adDate=dayKey();s.adCount=0}
 return s;
}
function starter(){const ids=Object.keys(PLAYERS),cards={};
 ["P","C","1B","2B","3B","SS","LF","CF","RF","DH"].forEach(s=>{const pool=ids.filter(id=>PLAYERS[id].pos===s);
  cards[pool[Math.floor(Math.random()*pool.length)]]={n:1,lv:0}});
 ids.filter(id=>PLAYERS[id].pos==="P"&&!cards[id]).slice(0,4).forEach(id=>cards[id]={n:1,lv:0});
 ids.filter(id=>PLAYERS[id].pos!=="P"&&!cards[id]).slice(0,3).forEach(id=>cards[id]={n:1,lv:0});
 const table={};TEAMS.forEach(t=>table[t.id]={w:0,l:0,d:0});
 const st={coins:5000,gems:600,cards,deck:{},season:{game:1,w:0,l:0,d:0,table},stats:{},pity:0,
  adDate:dayKey(),adCount:0,starterUsed:false,settings:{bgm:true,sfx:false,bgmSet:false}};
 return normalizeState(st);
}
function send(res,code,obj){res.writeHead(code,{"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"*",
 "Access-Control-Allow-Headers":"Content-Type,Authorization","Access-Control-Allow-Methods":"GET,POST,PUT,OPTIONS"});res.end(JSON.stringify(obj))}
function authUser(req){const t=(req.headers.authorization||"").replace("Bearer ","");if(!t)return null;
 const h=crypto.createHash("sha256").update(t).digest("hex");const name=db.tokens[h];return name?db.users[name]:null}
function issueToken(name){const t=crypto.randomBytes(32).toString("hex");
 db.tokens[crypto.createHash("sha256").update(t).digest("hex")]=name;return t}
const server=http.createServer((req,res)=>{
 if(req.method==="OPTIONS")return send(res,200,{});
 const url=new URL(req.url,"http://x");
 if(!url.pathname.startsWith("/api/")){ // 정적 파일 (public/ 하위 폴더 포함: bgm/*.mp3 등)
  const pubRoot=path.join(__dirname,"public");
  let rel="";try{rel=decodeURIComponent(url.pathname==="/"?"index.html":url.pathname.slice(1))}catch(e){}
  const fp=path.normalize(path.join(pubRoot,rel));
  if(fp.startsWith(pubRoot+path.sep)&&fs.existsSync(fp)&&fs.statSync(fp).isFile()){
   const ext=path.extname(fp).toLowerCase();
   const mime={".js":"text/javascript; charset=utf-8",".html":"text/html; charset=utf-8",".webmanifest":"application/manifest+json; charset=utf-8",".png":"image/png",".mp3":"audio/mpeg",".webp":"image/webp"}[ext]||"application/octet-stream";
   res.writeHead(200,{"Content-Type":mime,"Cache-Control":"public, max-age=3600"});
   return res.end(fs.readFileSync(fp))}
  res.writeHead(404);return res.end("not found")}
 let body="";req.on("data",c=>body+=c);req.on("end",()=>{
  let j={};try{j=JSON.parse(body||"{}")}catch(e){}
  try{
   if(url.pathname==="/api/health")return send(res,200,{ok:true,teams:TEAMS.length,players:Object.keys(PLAYERS).length,
     odds:ODDS,pityMax:PITY_MAX,limits:{adDaily:AD_DAILY_LIMIT,starterPerAccount:1}});
   if(url.pathname==="/api/register"||url.pathname==="/api/login"){
    const name=String(j.username||"").trim(),pw=String(j.password||"");
    if(name.length<2||pw.length<4)return send(res,400,{error:"아이디 2자 이상, 비밀번호 4자 이상으로 해주세요"});
    if(url.pathname==="/api/register"){if(db.users[name])return send(res,409,{error:"이미 있는 아이디예요"});
     const salt=crypto.randomBytes(16).toString("hex");
     db.users[name]={username:name,salt,hash:hashPw(pw,salt),state:(j.state&&j.state.cards)?normalizeState(j.state):starter()}}
    else{const u=db.users[name];if(!u||hashPw(pw,u.salt)!==u.hash)return send(res,401,{error:"아이디 또는 비밀번호가 틀렸어요"});
     db.users[name].state=normalizeState(db.users[name].state)}
    const token=issueToken(name);persist();
    return send(res,200,{token,username:name,state:db.users[name].state});
   }
   const u=authUser(req);if(!u)return send(res,401,{error:"로그인이 필요해요"});
   u.state=normalizeState(u.state);
   if(url.pathname==="/api/me")return send(res,200,{username:u.username,state:u.state});
   if(url.pathname==="/api/state"&&req.method==="PUT"){ // 덱/시즌/스탯 등 클라이언트 진행 저장 (재화·한도는 서버 권위 유지)
    if(j.state&&j.state.cards){
      const old=u.state, gems=old.gems, starterUsed=!!old.starterUsed, today=dayKey();
      const oldAd=(old.adDate===today)?(old.adCount||0):0;
      const ns=normalizeState(j.state);
      const newAd=(ns.adDate===today)?(ns.adCount||0):0;
      u.state=ns; u.state.gems=gems; u.state.starterUsed=starterUsed;
      u.state.adDate=today; u.state.adCount=Math.min(AD_DAILY_LIMIT,Math.max(oldAd,newAd));
      persist();
    }
    return send(res,200,{ok:true,state:u.state});
   }
   if(url.pathname==="/api/gacha"){const n=j.count===10?10:1,cost=n===1?60:540;
    if(u.state.gems<cost)return send(res,400,{error:"보석이 부족해요"});
    u.state.gems-=cost;const got=[];
    for(let i=0;i<n;i++){
      let r=Math.random()*100,g="N";for(const [nm,p] of ODDS){if(r<p){g=nm;break}r-=p}
      if(u.state.pity>=PITY_MAX-1)g="SSR";
      if(n===10&&i===9&&!got.some(id=>["SSR","SR"].includes(PLAYERS[id].grade))&&g!=="SSR")g="SR";
      const pool=Object.values(PLAYERS).filter(p=>p.grade===g);
      const pick=pool[Math.floor(Math.random()*pool.length)];got.push(pick.id);
      u.state.cards[pick.id]=u.state.cards[pick.id]||{n:0,lv:0};u.state.cards[pick.id].n++;
      u.state.pity=g==="SSR"?0:(u.state.pity||0)+1;
    }
    persist();return send(res,200,{got,state:u.state});
   }
   if(url.pathname==="/api/shop"){const pid=j.product,p=PRODUCTS[pid];if(!p)return send(res,400,{error:"없는 상품"});
    if(pid==="starter"&&u.state.starterUsed)return send(res,400,{error:"스타터 패키지는 계정당 1회만 구매할 수 있어요"});
    u.state.gems+=p.gems||0;u.state.coins+=p.coins||0;if(pid==="starter")u.state.starterUsed=true;persist();
    return send(res,200,{test:true,note:"테스트 결제 지급(실결제 연동 전)",state:u.state});
   }
   if(url.pathname==="/api/ad"){const today=dayKey();
    if(u.state.adDate!==today){u.state.adDate=today;u.state.adCount=0}
    if(u.state.adCount>=AD_DAILY_LIMIT)return send(res,400,{error:`오늘 광고 보상 한도를 모두 사용했어요 (${u.state.adCount}/${AD_DAILY_LIMIT})`});
    u.state.adCount++;u.state.gems+=30;persist();
    return send(res,200,{test:true,note:"테스트 광고 보상(실 SDK 연동 전)",state:u.state});
   }
   if(url.pathname==="/api/reward")return send(res,200,{ok:true});
   return send(res,404,{error:"없는 API"});
  }catch(e){return send(res,500,{error:String(e.message||e)})}})});
server.listen(PORT,()=>console.log("스타디움 나이트 카드 베이스볼 서버 http://localhost:"+PORT));
