// public/ -> www/ 복사 + 단일 실행파일 생성(app.js 인라인)
const fs=require("fs"),path=require("path");
fs.mkdirSync("www",{recursive:true});
for(const f of fs.readdirSync("public")){
  const src=path.join("public",f);
  if(fs.statSync(src).isFile()) fs.copyFileSync(src,path.join("www",f));
}
let html=fs.readFileSync("public/index.html","utf8");
const app=fs.readFileSync("public/app.js","utf8");
const single=html.replace('<script src="app.js"></script>',()=>"<script>\n"+app+"\n</script>");
fs.writeFileSync("야구카드-실행파일.html",single);
console.log("www + 단일 실행파일 생성",single.length,"bytes");
