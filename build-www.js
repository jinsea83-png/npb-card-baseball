// public/ -> www/ 복사(하위 폴더 포함: bgm/*.mp3, sfx/*.mp3, fonts/*.woff2) + 단일 실행파일 생성(api-config.js·i18n.js·pvp-data.js·app.js 인라인)
const fs=require("fs"),path=require("path");
function copyDir(src,dst){
  fs.mkdirSync(dst,{recursive:true});
  for(const f of fs.readdirSync(src)){
    const s=path.join(src,f),d=path.join(dst,f);
    if(fs.statSync(s).isDirectory()) copyDir(s,d);
    else if(fs.statSync(s).isFile()) fs.copyFileSync(s,d);
  }
}
copyDir("public","www");
let html=fs.readFileSync("public/index.html","utf8");
const app=fs.readFileSync("public/app.js","utf8");
const apiCfg=fs.readFileSync("public/api-config.js","utf8");
const i18n=fs.readFileSync("public/i18n.js","utf8");
const pvpData=fs.readFileSync("public/pvp-data.js","utf8");
// 단일 실행파일은 저장소 루트에 있으므로 BGM·SFX·폰트 상대경로만 public/... 로 바꿔 인라인한다.
// MP3는 base64로 넣지 않고 상대 링크(public/bgm/*.mp3, public/sfx/*.mp3, public/fonts/*.woff2)로 두어 실행파일 용량을 키우지 않는다.
const appSingle=app.replace('const BGM_BASE="bgm/";','const BGM_BASE="public/bgm/";').replace('const SFX_BASE="sfx/";','const SFX_BASE="public/sfx/";');
const htmlSingle=html.replace(/url\("fonts\//g,'url("public/fonts/');
const single=htmlSingle.replace('<script src="api-config.js"></script>\n<script src="i18n.js"></script>\n<script src="pvp-data.js"></script>\n<script src="app.js"></script>',()=>"<script>\n"+apiCfg+"\n</script>\n<script>\n"+i18n+"\n</script>\n<script>\n"+pvpData+"\n</script>\n<script>\n"+appSingle+"\n</script>");
if(single.indexOf('src="api-config.js"')>=0||single.indexOf('src="i18n.js"')>=0||single.indexOf('src="app.js"')>=0) throw new Error("single html still references external scripts");
fs.writeFileSync("야구카드-실행파일.html",single);
console.log("www + 단일 실행파일 생성",single.length,"bytes");
