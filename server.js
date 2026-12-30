"use strict";
/* ============================================================================
 * 《스타디움 나이트 카드 베이스볼》 구 server.js — v1.3.0부터 **읽기 전용 레거시** (설계 6.6 폐기 순서 2단계)
 *
 *  · v1.3.0 클라이언트는 이 서버를 호출하지 않는다. 세이브·재화·가챠·라인업·PvP 는 전부
 *    Supabase Edge Function `api` + Postgres(supabase/migrations) 로 이전했다.
 *  · 남긴 것: health · login · me (구 계정 확인·이전 안내용 읽기 경로) + 정적 파일.
 *  · 폐쇄한 것: 신규 가입 · 세이브 덮어쓰기 · 뽑기 · 상점 · 광고 보상 · 보상 지급 등 모든 쓰기·지급 경로
 *    → 코드에서 제거했고, 그 밖의 API 호출은 일괄 410 LEGACY_READ_ONLY 로 거절한다. 거래·지급·세이브 덮어쓰기 경로가 남아 있지 않다.
 *  · DB_PATH 주의: Render 무료 파일시스템의 /tmp/db.json 은 재배포·재시작·슬립 시 사라진다(계정 전체 소실).
 *    레거시를 굳이 유지해야 하면 DB_PATH 를 영속 디스크 또는 외부 DB로 둔다. 90일 유예(2027-03-30) 후 서비스·테이블 삭제.
 *  · 구 계정 이전: 앱 설정 > 고객지원 안내 또는 Edge Function POST /v1/legacy/npb/import (scrypt 검증은 Edge) —
 *    private.npb_legacy_accounts 로 이관된 계정만 대상.
 * ========================================================================== */
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = process.env.PORT || 8080, DB_PATH = process.env.DB_PATH || path.join(__dirname, "data", "db.json");
const READ_ONLY = true; // v1.3.0: 값과 무관하게 쓰기 경로는 폐쇄돼 있다.

let db = { users: {}, tokens: {} };
try { db = JSON.parse(fs.readFileSync(DB_PATH, "utf8")); } catch (e) { /* 없으면 빈 DB */ }
function hashPw(pw, salt) { return crypto.scryptSync(pw, salt, 64).toString("hex"); }
function send(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization", "Access-Control-Allow-Methods": "GET,POST,OPTIONS" });
  res.end(JSON.stringify(obj));
}
function legacyReadOnly(res, what) {
  const josa = (/[가-힣]$/.test(what) && ((what.charCodeAt(what.length - 1) - 0xAC00) % 28)) ? "은" : "는";
  return send(res, 410, { error: `${what}${josa} v1.3.0부터 닫혔어요 · 새 앱에서 계정 이전을 진행해 주세요`, code: "LEGACY_READ_ONLY" });
}
function authUser(req) {
  const t = (req.headers.authorization || "").replace("Bearer ", ""); if (!t) return null;
  const h = crypto.createHash("sha256").update(t).digest("hex"); const name = db.tokens[h]; return name ? db.users[name] : null;
}

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") return send(res, 200, {});
  const url = new URL(req.url, "http://x");
  if (!url.pathname.startsWith("/api/")) { // 정적 파일(public/ 하위 포함)
    const pubRoot = path.join(__dirname, "public");
    let rel = ""; try { rel = decodeURIComponent(url.pathname === "/" ? "index.html" : url.pathname.slice(1)); } catch (e) {}
    const fp = path.normalize(path.join(pubRoot, rel));
    if (fp.startsWith(pubRoot + path.sep) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      const ext = path.extname(fp).toLowerCase();
      const mime = { ".js": "text/javascript; charset=utf-8", ".html": "text/html; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8", ".png": "image/png", ".mp3": "audio/mpeg", ".webp": "image/webp" }[ext] || "application/octet-stream";
      res.writeHead(200, { "Content-Type": mime, "Cache-Control": "public, max-age=3600" });
      return res.end(fs.readFileSync(fp));
    }
    res.writeHead(404); return res.end("not found");
  }
  let body = ""; req.on("data", c => { body += c; }); req.on("end", () => {
    let j = {}; try { j = JSON.parse(body || "{}"); } catch (e) {}
    try {
      if (url.pathname === "/api/health") return send(res, 200, { ok: true, mode: "legacy_read_only", readOnly: READ_ONLY,
        note: "v1.3.0: 읽기 전용 레거시 · 세이브/재화/가챠는 Supabase Edge Function api 로 이전" });
      if (url.pathname === "/api/login") { // 기존 계정 확인용(읽기)
        const name = String(j.username || "").trim(), pw = String(j.password || "");
        const u = db.users[name];
        if (!u || hashPw(pw, u.salt) !== u.hash) return send(res, 401, { error: "아이디 또는 비밀번호가 틀렸어요" });
        const token = crypto.randomBytes(32).toString("hex");
        db.tokens[crypto.createHash("sha256").update(token).digest("hex")] = name;
        return send(res, 200, { token, username: name, state: u.state, readOnly: true,
          notice: "구버전 서버는 읽기 전용이에요 · v1.3.0 앱에서 계정 이전(90일 유예)을 진행해 주세요" });
      }
      const u = authUser(req); if (!u) return send(res, 401, { error: "로그인이 필요해요" });
      if (url.pathname === "/api/me" && req.method === "GET") return send(res, 200, { username: u.username, state: u.state, readOnly: true });
      // 그 외 모든 구 쓰기·지급 경로(가입·세이브 덮어쓰기·뽑기·상점·광고·보상)는 코드에서 제거됐다 — 일괄 읽기 전용 거절
      return legacyReadOnly(res, "이 요청");
    } catch (e) { return send(res, 500, { error: String(e.message || e) }); }
  });
});
server.listen(PORT, () => console.log("스타디움 나이트 카드 베이스볼 [레거시 읽기 전용] http://localhost:" + PORT));
