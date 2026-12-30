#!/usr/bin/env node
// ============================================================================
// 《스타디움 나이트 카드 베이스볼》 v1.3.0 — 로컬 Mock API 서버 (의존성 0, Node 18+)
//
//  실제 Supabase URL/키 없이 Edge Function `api` 계약(/v1/*)과 같은 요청·응답·오류 코드를
//  메모리에서 재현한다. `supabase/migrations/0003·0004`의 RPC와 같은 규칙(원장 2줄·멱등·레이트리밋·
//  rev 낙관적 동시성·90일 유예)을 JS로 옮긴 테스트용 서버다. 프로덕션 코드가 아니다.
//
//  실행: node mock-api/server.mjs --port 8791 [--db ./mock-db.json]
//  정적 파일: ../public (index.html·app.js·pvp-data.js·bgm/·sfx/) 를 같은 오리진에서 서빙 → 클라의 API_BASE = location.origin + "/v1"
//  테스트 전용 제어: /__mock__/* (reset · bump-rev · stats · last-otp)
// ============================================================================
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(HERE, "..", "public");
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const PORT = Number(arg("--port", process.env.PORT || 8791));
const DB_FILE = arg("--db", process.env.MOCK_DB || "");
const APP_VERSION = "1.3.1";

// ── 상수 (public/index.html · pvp-data.js의 서버 미러) ──────────────────────
const SLOT_ORDER = ["P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"];
const BATTING_SLOTS = SLOT_ORDER.slice(1);
const TEAM_IDS = ["G", "T", "DB", "C", "D", "S", "H", "F", "M", "E", "B", "L"];
const CHIPS_BAT = ["power", "contact", "speed", "defense", "clutch", "slugger"];
const CHIPS_PIT = ["velocity", "control", "stamina", "leftykiller", "closer", "strikeout"];
const ALL_CHIPS = [...CHIPS_BAT, ...CHIPS_PIT];
const LB_DUP = [2, 3, 4, 5, 6], LB_COINS = [800, 1500, 2500, 4000, 6000];
const MISSION_DEFS = [
  { id: "d_match", scope: "d", goal: 1, counter: "match", coins: 500, gems: 0 },
  { id: "d_pvp", scope: "d", goal: 1, counter: "pvp", coins: 800, gems: 0 },
  { id: "d_pvpwin", scope: "d", goal: 1, counter: "pvpWin", coins: 0, gems: 20 },
  { id: "d_gacha", scope: "d", goal: 1, counter: "gacha", coins: 600, gems: 0 },
  { id: "d_enh", scope: "d", goal: 1, counter: "enh", coins: 0, gems: 15 },
  { id: "w_match", scope: "w", goal: 5, counter: "match", coins: 0, gems: 60 },
  { id: "w_pvp", scope: "w", goal: 5, counter: "pvp", coins: 0, gems: 80 },
  { id: "w_pvpwin", scope: "w", goal: 3, counter: "pvpWin", coins: 1500, gems: 50 },
  { id: "w_gacha", scope: "w", goal: 10, counter: "gacha", coins: 3000, gems: 0 },
  { id: "w_enh", scope: "w", goal: 3, counter: "enh", coins: 2500, gems: 0 },
];
const ATT_REWARDS = [[500, 0], [800, 0], [0, 15], [1200, 0], [0, 25], [2000, 0], [3000, 60]];
const TIERS = [
  { id: "bronze", min: 0, coins: 1000, gems: 10 }, { id: "silver", min: 1100, coins: 2000, gems: 20 },
  { id: "gold", min: 1300, coins: 3000, gems: 40 }, { id: "platinum", min: 1550, coins: 5000, gems: 60 },
  { id: "diamond", min: 1850, coins: 8000, gems: 100 }, { id: "master", min: 2200, coins: 12000, gems: 200 },
];
const BOT_RP = [2640, 2510, 2385, 2240, 2170, 2095, 2020, 1950, 1905, 1865, 1825, 1790, 1750, 1710, 1675, 1640, 1600, 1560, 1520, 1475, 1430, 1395, 1360, 1320, 1285, 1250, 1215, 1180, 1145, 1080, 985, 880];
const GRADE_RATES = { SSR: 5, SR: 20, R: 45, N: 30 };
const LEGACY_GRACE_DAYS = 90;
const LEGACY_CLOSES_AT = Date.parse("2027-03-30T00:00:00Z");

// ── 선수 풀 144명 (public/index.html TEAMS와 동일) ──────────────────────────
const htmlSrc = fs.readFileSync(path.join(PUBLIC_DIR, "index.html"), "utf8");
const TEAMS = JSON.parse(htmlSrc.match(/const TEAMS=(\[[\s\S]*?\]);\nconst SLOTS=/)[1]);
const PLAYERS = {};
for (const t of TEAMS) t.players.forEach((p, i) => {
  const id = `${t.id}-${i}`, ovr = p[2];
  PLAYERS[id] = { id, name: p[0], pos: p[1], ovr, grade: ovr >= 90 ? "SSR" : ovr >= 86 ? "SR" : ovr >= 84 ? "R" : "N", team: t.id };
});
const PLAYER_IDS = Object.keys(PLAYERS);

// ── KST 날짜 ───────────────────────────────────────────────────────────────
const kstDate = (d = new Date()) => new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
function kstWeekKey(d = new Date()) {
  const t = new Date(d.getTime() + 9 * 3600 * 1000);
  const day = (t.getUTCDay() + 6) % 7;
  const thu = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - day + 3));
  const yr = thu.getUTCFullYear();
  const wk = Math.floor((thu - Date.UTC(yr, 0, 4)) / 86400000 / 7) + 1;
  return `${yr}-W${String(wk).padStart(2, "0")}`;
}
const todayKey = () => kstDate(), weekKeyOf = () => kstWeekKey();

// ── 오류 코드/HTTP 매핑 ─────────────────────────────────────────────────────
const ERR_STATUS = {
  AUTH_REQUIRED: 401, FORBIDDEN: 403, BANNED: 403, MAINTENANCE: 503, VERSION_UNSUPPORTED: 426, INVALID_INPUT: 400,
  INSUFFICIENT_FUNDS: 409, NOT_OWNED: 403, LIMIT_REACHED: 409, ALREADY_CLAIMED: 409, ALREADY_MIGRATED: 409,
  ALREADY_SETTLED: 409, ALREADY_IMPORTED: 409, CONFLICT_REV: 409, IDEMPOTENCY_CONFLICT: 409, IN_PROGRESS: 409,
  RATE_LIMITED: 429, RECEIPT_INVALID: 422, RECEIPT_PENDING: 202, RECEIPT_ALREADY_USED: 409, NOT_FOUND: 404,
  SHOP_NOT_READY: 409, AD_NOT_READY: 409, LEGACY_WINDOW_CLOSED: 410, MATCH_EXPIRED: 409, NO_SAVE: 409, INTERNAL: 500,
};
const ERR_MSG = {
  INSUFFICIENT_FUNDS: "보석이 부족해요", INVALID_INPUT: "입력이 올바르지 않아요", NOT_OWNED: "보유하지 않은 카드예요",
  LIMIT_REACHED: "이미 최대치예요", ALREADY_CLAIMED: "이미 받았어요", ALREADY_MIGRATED: "이미 이전된 세이브예요",
  ALREADY_SETTLED: "이미 정산된 경기예요", CONFLICT_REV: "다른 기기에서 먼저 진행됐어요", IDEMPOTENCY_CONFLICT: "같은 요청 키로 다른 내용이 왔어요",
  IN_PROGRESS: "같은 요청이 처리 중이에요", RATE_LIMITED: "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요",
  NOT_FOUND: "찾을 수 없어요", SHOP_NOT_READY: "상점은 정식 출시와 함께 열려요", AD_NOT_READY: "광고 보상은 아직 준비 중이에요",
  MATCH_EXPIRED: "경기 시간이 만료됐어요. 새 경기를 시작해 주세요", NO_SAVE: "세이브가 없어요", INTERNAL: "서버 오류가 났어요",
  AUTH_REQUIRED: "로그인이 필요해요", LEGACY_WINDOW_CLOSED: "이전 기간이 끝났어요", ALREADY_IMPORTED: "이미 이전된 계정이에요",
};
class ApiError extends Error {
  constructor(code, detail = "", retryAfter = null) { super(code + (detail ? ":" + detail : "")); this.code = code; this.detail = detail; this.retryAfter = retryAfter; }
}
const mapPgLike = (msg) => {           // SQL RPC 예외 문자열('CODE:detail') → ApiError
  const [code, ...rest] = String(msg).split(":");
  if (ERR_STATUS[code]) return new ApiError(code, rest.join(":"), code === "RATE_LIMITED" ? Number(rest[0]) || 1 : null);
  return new ApiError("INTERNAL", msg);
};

// ── DB (메모리 · 선택적 파일 저장) ──────────────────────────────────────────
let db;
function freshDb() {
  return { users: {}, tokens: {}, refresh: {}, otps: {}, saves: {}, wallets: {}, ledger: [], gachaLogs: [], mails: {},
    pvp: {}, tickets: {}, tierClaims: {}, attendance: {}, missionClaims: {}, identities: {}, idem: {}, rate: {},
    legacy: {}, ssv: {}, revCounter: 0 };
}
db = freshDb();
if (DB_FILE && fs.existsSync(DB_FILE)) { try { db = JSON.parse(fs.readFileSync(DB_FILE, "utf8")); } catch { db = freshDb(); } }
function persist() { if (DB_FILE) { try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch {} } }

// ── 유틸 ───────────────────────────────────────────────────────────────────
const nowIso = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const envelope = (data, rev) => ({ ok: true, data, server_time: nowIso(), ...(rev !== undefined ? { rev } : {}) });
const isInt = (v) => Number.isInteger(v);
const deep = (o) => JSON.parse(JSON.stringify(o));
const clone = deep;

function ensureUser(id, patch = {}) {
  if (!db.users[id]) db.users[id] = { id, status: "active", is_guest: true, linked_provider: null, link_email_masked: null, created_at: nowIso(), ...patch };
  else Object.assign(db.users[id], patch);
  return db.users[id];
}
function walletsOf(uidv) {
  if (!db.wallets[uidv]) db.wallets[uidv] = { coins: 0, gems: 0 };
  return db.wallets[uidv];
}
// 원장 2줄 기록(모의 서버 자체 점검용 · SQL private.ledger_post 와 같은 규칙)
function ledgerPost(uidv, currency, delta, sysAccount, reason, refType, refId, idemKey, actor = "user", txnId = uid()) {
  const w = walletsOf(uidv);
  if (w[currency] + delta < 0) throw new ApiError("INSUFFICIENT_FUNDS", currency);
  w[currency] += delta;
  db.ledger.push({ txn_id: txnId, user_id: uidv, currency, account: "wallet", amount: delta, balance_after: w[currency], reason_code: reason, ref_type: refType, ref_id: refId, idempotency_key: idemKey, actor, at: nowIso() });
  db.ledger.push({ txn_id: txnId, user_id: null, currency, account: sysAccount, amount: -delta, balance_after: null, reason_code: reason, ref_type: refType, ref_id: refId, idempotency_key: idemKey, actor, at: nowIso() });
  return txnId;
}
function checkRate(bucket, limit, windowSec) {
  const b = db.rate[bucket];
  const now = Date.now();
  if (!b || now - b.start >= windowSec * 1000) { db.rate[bucket] = { start: now, count: 1 }; return; }
  b.count += 1;
  if (b.count > limit) throw new ApiError("RATE_LIMITED", "", Math.max(1, Math.ceil((b.start + windowSec * 1000 - now) / 1000)));
}
function idemBegin(uidv, endpoint, key, hash) {
  if (!key) throw new ApiError("INVALID_INPUT", "missing_idempotency_key");
  const k = `${uidv}|${endpoint}|${key}`;
  const row = db.idem[k];
  if (row) {
    if (row.hash !== hash) throw new ApiError("IDEMPOTENCY_CONFLICT");
    if (row.status === "done") return { cached: row.response };
    throw new ApiError("IN_PROGRESS");
  }
  db.idem[k] = { hash, status: "in_progress", response: null, at: Date.now() };
  return {};
}
function idemCommit(uidv, endpoint, key, response) {
  const k = `${uidv}|${endpoint}|${key}`;
  db.idem[k] = { ...db.idem[k], status: "done", response };
  return response;
}

// ── 세이브 합성 ─────────────────────────────────────────────────────────────
function defaultState() {
  const table = {}; TEAM_IDS.forEach((t) => (table[t] = { w: 0, l: 0, d: 0 }));
  return { schema: 2, cards: {}, deck: {}, batting: BATTING_SLOTS.slice(), bullpen: [], chips: { contact: 1, velocity: 1 }, pity: 0,
    starterUsed: false, adDate: todayKey(), adCount: 0, season: { game: 1, w: 0, l: 0, d: 0, table }, stats: {},
    att: { lastKey: "", day: 0, total: 0 }, missions: { day: todayKey(), week: weekKeyOf(), d: {}, w: {}, cd: [], cw: [] } };
}
function mailJson(uidv) {
  return (db.mails[uidv] || []).map((m) => ({ id: m.mail_key || m.id, tag: m.tag, title: m.title, body: m.body,
    coins: m.coins || 0, gems: m.gems || 0, read: !!m.read, claimed: !!m.claimed, date: m.date,
    attachments: [...(m.coins ? [{ currency: "coins", amount: m.coins }] : []), ...(m.gems ? [{ currency: "gems", amount: m.gems }] : [])] }));
}
function pvpJson(uidv) {
  const p = db.pvp[uidv];
  if (!p) return { rp: 1000, w: 0, l: 0, d: 0, streak: 0, bestStreak: 0, day: todayKey(), dailyCount: 0, weekKey: weekKeyOf(), weekRp: 1000, weekW: 0, weekL: 0, claimed: {} };
  return { rp: p.rp, w: p.w, l: p.l, d: p.d, streak: p.streak, bestStreak: p.bestStreak, day: p.day, dailyCount: p.dailyCount,
    weekKey: p.weekKey, weekRp: p.weekRp, weekW: p.weekW, weekL: p.weekL, claimed: { ...(db.tierClaims[uidv] || {}) } };
}
function save(uidv) { return db.saves[uidv]; }
function composeSave(uidv) {
  const s = save(uidv);
  if (!s) throw new ApiError("NO_SAVE");
  const w = walletsOf(uidv);
  return { rev: s.rev, schema_version: s.schema_version, state: clone(s.state),
    wallets: { coins: { balance: w.coins, is_premium: false }, gems: { balance: w.gems, is_premium: true } },
    mail: mailJson(uidv), pvp: pvpJson(uidv), prefs: clone(s.prefs || {}), migrated_from: s.migrated_from || null, migrated_at: s.migrated_at || null };
}
function rollPeriods(state) {
  state.missions = state.missions || { day: "", week: "", d: {}, w: {}, cd: [], cw: [] };
  const m = state.missions;
  if (m.day !== todayKey()) { m.day = todayKey(); m.d = {}; m.cd = []; }
  if (m.week !== weekKeyOf()) { m.week = weekKeyOf(); m.w = {}; m.cw = []; }
  m.d = m.d || {}; m.w = m.w || {}; m.cd = m.cd || []; m.cw = m.cw || [];
}
function bumpMission(state, counter, n = 1) {
  rollPeriods(state); const m = state.missions;
  m.d[counter] = (m.d[counter] || 0) + n; m.w[counter] = (m.w[counter] || 0) + n;
}

// ── 계정 부트스트랩 ─────────────────────────────────────────────────────────
const WELCOME_MAILS = [
  { mail_key: "m_welcome", tag: "시스템", title: "v1.1 업데이트 기념 보상", body: "스타디움 나이트 카드 베이스볼 v1.1 업데이트를 기념해 보석 100개와 코인 3,000을 드려요.\n\n새로 열린 대전(PvP) 랭킹전과 주간/전체 랭킹, 7일 출석, 일일·주간 미션을 함께 즐겨 주세요!", coins: 3000, gems: 100, read: false, claimed: false, date: todayKey() },
  { mail_key: "m_season", tag: "시즌", title: "시즌 1 개막 지원금", body: "새 시즌 개막을 축하해 코인 2,000을 지원해 드려요.", coins: 2000, gems: 0, read: false, claimed: false, date: todayKey() },
  { mail_key: "m_pvp", tag: "안내", title: "대전(PvP) 랭킹전 오픈 안내", body: "가상의 매니저 32명과 겨루는 연습용 대전 랭킹전이 열렸어요.\n\n· 상대 매니저의 실제 라인업과 9이닝 경기를 치러요.\n· 승리하면 RP가 오르고, 패배하면 RP가 내려가요.\n· 주간 랭킹은 매주 월요일, 전체 랭킹은 누적 RP 기준이에요.\n· RP가 티어 기준에 도달하면 티어 보상을 받을 수 있어요.", coins: 0, gems: 0, read: false, claimed: false, date: todayKey() },
];
function bootstrap(uidv) {
  ensureUser(uidv);
  if (db.saves[uidv]) return { ...composeSave(uidv), bootstrapped: false };
  const st = defaultState();
  const used = new Set();
  for (const s of SLOT_ORDER) {
    const pool = PLAYER_IDS.filter((id) => PLAYERS[id].pos === s);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    st.cards[pick] = { n: 1, lv: 0, lb: 0, chips: [] }; used.add(pick);
  }
  let added = 0;
  for (const id of PLAYER_IDS.filter((x) => PLAYERS[x].pos === "P" && !used.has(x)).sort(() => Math.random() - 0.5)) { if (added >= 4) break; st.cards[id] = { n: 1, lv: 0, lb: 0, chips: [] }; used.add(id); added++; }
  added = 0;
  for (const id of PLAYER_IDS.filter((x) => PLAYERS[x].pos !== "P" && !used.has(x)).sort(() => Math.random() - 0.5)) { if (added >= 3) break; st.cards[id] = { n: 1, lv: 0, lb: 0, chips: [] }; used.add(id); added++; }
  db.saves[uidv] = { rev: 1, schema_version: 3, state: st, prefs: { bgm: true, sfx: true, bgmSet: false, sfxSet: false, speed: "normal" }, migrated_from: null };
  walletsOf(uidv);
  ledgerPost(uidv, "coins", 5000, "system:issuance", "starter_grant", "bootstrap", uidv, uidv + ":bootstrap:coins", "system");
  ledgerPost(uidv, "gems", 600, "system:issuance", "starter_grant", "bootstrap", uidv, uidv + ":bootstrap:gems", "system");
  db.mails[uidv] = clone(WELCOME_MAILS);
  db.pvp[uidv] = { rp: 1000, w: 0, l: 0, d: 0, streak: 0, bestStreak: 0, day: todayKey(), dailyCount: 0, weekKey: weekKeyOf(), weekRp: 1000, weekW: 0, weekL: 0 };
  db.tierClaims[uidv] = {};
  persist();
  return { ...composeSave(uidv), bootstrapped: true };
}

// ── 검증 헬퍼 ───────────────────────────────────────────────────────────────
function validateCards(cards) {
  if (!cards || typeof cards !== "object" || Array.isArray(cards)) throw new ApiError("INVALID_INPUT", "cards");
  const out = {};
  for (const [k, c] of Object.entries(cards)) {
    if (!PLAYERS[k]) throw new ApiError("INVALID_INPUT", "unknown_player:" + k);
    if (!c || typeof c !== "object") throw new ApiError("INVALID_INPUT", "card_shape:" + k);
    const lv = c.lv ?? 0, lb = c.lb ?? 0, n = c.n ?? 0;
    if (!isInt(lv) || lv < 0 || lv > 5) throw new ApiError("INVALID_INPUT", "lv_range:" + k);
    if (!isInt(lb) || lb < 0 || lb > 5) throw new ApiError("INVALID_INPUT", "lb_range:" + k);
    if (!isInt(n) || n < 0 || n > 100000) throw new ApiError("INVALID_INPUT", "n_range:" + k);
    const chips = Array.isArray(c.chips) ? c.chips : [];
    if (chips.length > 2) throw new ApiError("INVALID_INPUT", "chips_len:" + k);
    const kind = PLAYERS[k].pos === "P" ? "pit" : "bat";
    for (const ch of chips) { if (!ALL_CHIPS.includes(ch)) throw new ApiError("INVALID_INPUT", "unknown_chip:" + ch); if ((CHIPS_PIT.includes(ch) ? "pit" : "bat") !== kind) throw new ApiError("INVALID_INPUT", "chip_kind:" + k); }
    if (chips.length === 2 && lb < 1) throw new ApiError("INVALID_INPUT", "slot2_locked:" + k);
    out[k] = { ...c, n, lv, lb, chips: chips.slice() };
  }
  return out;
}
function validateChipInv(chips) {
  if (chips == null) return {};
  if (typeof chips !== "object" || Array.isArray(chips)) throw new ApiError("INVALID_INPUT", "chips_inventory");
  const out = {};
  for (const [k, v] of Object.entries(chips)) {
    if (!ALL_CHIPS.includes(k)) throw new ApiError("INVALID_INPUT", "unknown_chip:" + k);
    if (!isInt(v) || v < 0) throw new ApiError("INVALID_INPUT", "chip_count:" + k);
    if (v > 0) out[k] = v;
  }
  return out;
}
function validateDeck(deck, cards) {
  if (deck == null) return {};
  if (typeof deck !== "object" || Array.isArray(deck)) throw new ApiError("INVALID_INPUT", "deck");
  const out = {}; const seen = new Set();
  for (const [k, v] of Object.entries(deck)) {
    if (!SLOT_ORDER.includes(k)) throw new ApiError("INVALID_INPUT", "deck_slot:" + k);
    if (v == null) continue;
    if (!cards[v]) throw new ApiError("NOT_OWNED", v);
    if (seen.has(v)) throw new ApiError("INVALID_INPUT", "deck_duplicate:" + v);
    seen.add(v); out[k] = v;
  }
  return out;
}
function validateBatting(batting) {
  if (batting == null) return BATTING_SLOTS.slice();
  if (!Array.isArray(batting)) throw new ApiError("INVALID_INPUT", "batting");
  const seen = new Set();
  for (const s of batting) { if (!BATTING_SLOTS.includes(s)) throw new ApiError("INVALID_INPUT", "batting_slot:" + s); if (seen.has(s)) throw new ApiError("INVALID_INPUT", "batting_duplicate:" + s); seen.add(s); }
  return batting.slice();
}
function validateBullpen(bp, cards, starter) {
  if (bp == null) return [];
  if (!Array.isArray(bp)) throw new ApiError("INVALID_INPUT", "bullpen");
  if (bp.length > 5) throw new ApiError("LIMIT_REACHED", "bullpen_max");
  const seen = new Set();
  for (const id of bp) {
    if (!cards[id]) throw new ApiError("NOT_OWNED", id);
    if (PLAYERS[id].pos !== "P") throw new ApiError("INVALID_INPUT", "bullpen_not_pitcher:" + id);
    if (seen.has(id)) throw new ApiError("INVALID_INPUT", "bullpen_duplicate:" + id);
    if (starter && id === starter) throw new ApiError("INVALID_INPUT", "bullpen_starter:" + id);
    seen.add(id);
  }
  return bp.slice();
}

// ── 마이그레이션(무손실) ─────────────────────────────────────────────────────
function migrateApply(uidv, local, from, idemKeyText) {
  const s = save(uidv);
  if (!s) throw new ApiError("NO_SAVE");
  if (s.migrated_from) throw new ApiError("ALREADY_MIGRATED");
  if (!local || typeof local !== "object") throw new ApiError("INVALID_INPUT", "local_state");
  const coins = local.coins, gems = local.gems;
  if (!isInt(coins) || !isInt(gems) || coins < 0 || gems < 0) throw new ApiError("INVALID_INPUT", "currency");
  const cards = validateCards(local.cards);
  const chipInv = validateChipInv(local.chips);
  const deck = validateDeck(local.deck || {}, cards);
  const batting = validateBatting(local.batting ?? null);
  const bullpen = validateBullpen(local.bullpen || [], cards, deck.P);
  const pity = local.pity ?? 0, adCount = local.adCount ?? 0;
  if (!isInt(pity) || pity < 0 || pity > 29) throw new ApiError("INVALID_INPUT", "pity");
  if (!isInt(adCount) || adCount < 0 || adCount > 5) throw new ApiError("INVALID_INPUT", "adCount");

  const state = { ...local };
  for (const k of ["coins", "gems", "settings", "pvp", "mailbox"]) delete state[k];
  Object.assign(state, { schema: local.schema ?? 2, cards, deck, batting, bullpen, chips: chipInv, pity, starterUsed: !!local.starterUsed,
    adDate: local.adDate ?? todayKey(), adCount, att: local.att ?? { lastKey: "", day: 0, total: 0 }, missions: local.missions ?? defaultState().missions });

  // 지갑: 부트스트랩 지급분 상계(migration_replace) 후 로컬 잔고를 migration_open으로 개시
  const w = walletsOf(uidv);
  for (const [cur, amt] of [["coins", coins], ["gems", gems]]) {
    if (w[cur] !== 0) ledgerPost(uidv, cur, -w[cur], "system:migration", "migration_replace", "game_save", "npb", idemKeyText + ":replace:" + cur, "system");
    if (amt > 0) ledgerPost(uidv, cur, amt, "system:migration", "migration_open", "game_save", "npb", idemKeyText + ":open:" + cur, "system");
  }
  // 설정 → prefs
  s.prefs = (local.settings && typeof local.settings === "object") ? clone(local.settings) : {};
  // 우편 → 원래 순서·내용 그대로
  db.mails[uidv] = Array.isArray(local.mailbox) ? local.mailbox.map((m, i) => ({ id: "m" + i, mail_key: m.id != null ? String(m.id) : "m" + i, tag: m.tag || "시스템", title: m.title || "우편", body: m.body || "", coins: Number(m.coins) || 0, gems: Number(m.gems) || 0, read: !!m.read, claimed: !!m.claimed, date: m.date || todayKey() })) : [];
  // PvP → pvp_ratings + tier claims
  const p = local.pvp || {};
  db.pvp[uidv] = { rp: Number(p.rp) || 1000, w: Number(p.w) || 0, l: Number(p.l) || 0, d: Number(p.d) || 0, streak: Number(p.streak) || 0, bestStreak: Number(p.bestStreak) || 0, day: p.day || todayKey(), dailyCount: Number(p.dailyCount) || 0, weekKey: p.weekKey || weekKeyOf(), weekRp: Number(p.weekRp) || 1000, weekW: Number(p.weekW) || 0, weekL: Number(p.weekL) || 0 };
  db.tierClaims[uidv] = {};
  for (const [t, v] of Object.entries(p.claimed || {})) if (v && TIERS.some((x) => x.id === t)) db.tierClaims[uidv][t] = true;

  s.state = state; s.rev += 1; s.schema_version = 3; s.migrated_from = from; s.migrated_at = nowIso();
  persist();
  return { ...composeSave(uidv), migrated: true, migrated_from: from };
}

// ── 티켓/경기 ───────────────────────────────────────────────────────────────
const TICKET_TTL_MS = 30 * 60 * 1000;
function expireOldTickets(uidv, mode) {
  for (const t of Object.values(db.tickets)) if (t.attacker === uidv && t.mode === mode && t.status === "open") t.status = "expired";
}
function findOpenTicket(uidv, mode) {
  return Object.values(db.tickets).find((t) => t.attacker === uidv && t.mode === mode && t.status === "open" && t.expires_at > Date.now());
}
function seed16() { return crypto.randomBytes(8).toString("hex"); }
function rateLimitOf(rp, opp) { return { gain: Math.max(7, Math.min(42, 14 + Math.round((opp - rp) / 28))), loss: Math.max(5, Math.min(32, 10 + Math.round((rp - opp) / 32))) }; }
const STAT_FIELDS = ["pa", "ab", "h", "hr", "rbi", "bb", "k", "sb", "ipOuts", "er", "kp", "w", "l", "sv"];
function mergeStats(state, submitted) {
  if (!submitted || typeof submitted !== "object") return;
  state.stats = state.stats || {};
  for (const [k, st] of Object.entries(submitted)) {
    if (!PLAYERS[k] || !st || typeof st !== "object") continue;
    const clean = {};
    for (const f of STAT_FIELDS) clean[f] = Math.max(0, Math.min(99999, Number.isInteger(st[f]) ? st[f] : 0));
    state.stats[k] = clean;
  }
}

// ── 라우트 ──────────────────────────────────────────────────────────────────
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp("^" + pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$"), fn });

// config / health (인증 선택)
route("GET", "/v1/health", () => ({ status: "ok", version: APP_VERSION, players: PLAYER_IDS.length, teams: TEAMS.length, time: nowIso() }));
route("GET", "/v1/config", (ctx) => ({
  config_version: 1, game: "npb",
  gacha_rates: { ...GRADE_RATES, pity: 30, ten_pull_guarantee: "SR", pool: 144 },
  kill_switches: { npb_gacha: true, npb_pvp: true, npb_iap: false, npb_shop: false, ads: false },
  feature_flags: { server_authority: true, legacy_import: true, account_link_email: true, account_link_google: true },
  maintenance: { enabled: false, message: "", ends_at: null },
  min_supported_version: APP_VERSION,
  legacy_grace: { days: LEGACY_GRACE_DAYS, import_enabled: true, closes_at: new Date(LEGACY_CLOSES_AT).toISOString() },
}));

// auth
route("POST", "/v1/auth/anonymous", (ctx) => {
  const id = uid(); ensureUser(id, { is_guest: true });
  const at = "at_" + uid(), rt = "rt_" + uid();
  db.tokens[at] = id; db.refresh[rt] = id;
  persist();
  return { access_token: at, refresh_token: rt, token_type: "bearer", user: { id, is_anonymous: true, is_guest: true } };
});
route("POST", "/v1/auth/refresh", (ctx) => {
  const rt = ctx.body.refresh_token; const id = db.refresh[rt];
  if (!id) throw new ApiError("AUTH_REQUIRED");
  const at = "at_" + uid(); db.tokens[at] = id;
  return { access_token: at, refresh_token: rt, token_type: "bearer", user: { id, is_guest: !!db.users[id]?.is_guest } };
});
function maskEmail(e) { const [a, b] = String(e).split("@"); return (a ? a[0] : "") + "***@" + (b || ""); }
function issueSession(id) { const at = "at_" + uid(), rt = "rt_" + uid(); db.tokens[at] = id; db.refresh[rt] = id; persist(); return { access_token: at, refresh_token: rt, token_type: "bearer", user: { id, is_guest: !!db.users[id].is_guest, linked_provider: db.users[id].linked_provider || null } }; }
function linkOrSwitch(currentUid, provider, externalHash, emailMasked) {
  // account_identities(provider, external_hash) → owner
  const key = provider + ":" + externalHash;
  const owner = db.identities[key];
  if (owner && owner === currentUid) { ensureUser(currentUid, { is_guest: false, linked_provider: provider, link_email_masked: emailMasked || db.users[currentUid].link_email_masked }); return { user: currentUid, merged: false, switched: false }; }
  if (owner && owner !== currentUid) {
    // 기존 계정 우선 + 게스트 취향(prefs)만 덮기 + 게스트 status=deleted
    if (currentUid && db.saves[currentUid] && db.saves[owner]) db.saves[owner].prefs = { ...(db.saves[owner].prefs || {}), ...(db.saves[currentUid].prefs || {}) };
    if (currentUid) ensureUser(currentUid, { status: "deleted" });
    return { user: owner, merged: true, switched: true };
  }
  // 신규 연동
  if (!currentUid) { currentUid = uid(); ensureUser(currentUid); bootstrap(currentUid); }
  db.identities[key] = currentUid;
  ensureUser(currentUid, { is_guest: false, linked_provider: provider, link_email_masked: emailMasked || null });
  // 계정 전환 RPC와 같은 부가 기록
  return { user: currentUid, merged: false, switched: false };
}
route("POST", "/v1/auth/email/otp", (ctx) => {
  const email = String(ctx.body.email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ApiError("INVALID_INPUT", "email");
  checkRate("auth:otp:" + ctx.ip, 10, 3600);
  const code = String(Math.floor(100000 + Math.random() * 900000));
  db.otps[email] = { code, exp: Date.now() + 10 * 60 * 1000 };
  persist();
  // 실제 Supabase는 메일로만 보낸다. Mock은 테스트 편의를 위해 dev_code를 함께 반환(프로덕션 코드 아님).
  return { sent: true, expires_in: 600, dev_code: code, masked: maskEmail(email) };
});
route("POST", "/v1/auth/email/verify", (ctx) => {
  const email = String(ctx.body.email || "").trim().toLowerCase(); const code = String(ctx.body.code || "").trim();
  const row = db.otps[email];
  if (!row || row.exp < Date.now() || row.code !== code) throw new ApiError("INVALID_INPUT", "otp");
  delete db.otps[email];
  const r = linkOrSwitch(ctx.userId, "email", sha("email:" + email), maskEmail(email));
  const sess = issueSession(r.user);
  persist();
  return { ...sess, switched: r.switched, merged: r.merged, save: composeSave(r.user) };
});
route("POST", "/v1/auth/google", (ctx) => {
  const idToken = String(ctx.body.id_token || "");
  if (!/^mock-google-.+/.test(idToken)) throw new ApiError("INVALID_INPUT", "id_token");
  const sub = idToken.slice("mock-google-".length).trim().toLowerCase();
  const r = linkOrSwitch(ctx.userId, "google", sha("google:" + sub), maskEmail(sub.includes("@") ? sub : sub + "@google.mock"));
  const sess = issueSession(r.user);
  persist();
  return { ...sess, switched: r.switched, merged: r.merged, save: composeSave(r.user) };
});
route("POST", "/v1/accounts/link", (ctx) => {
  const { provider, external_hash, email_masked } = ctx.body;
  if (!["email", "google"].includes(provider) || !external_hash || external_hash.length < 32) throw new ApiError("INVALID_INPUT", "link");
  const r = db.identities[provider + ":" + external_hash];
  if (r && r !== ctx.userId) throw new ApiError("ALREADY_CLAIMED", "identity_in_use");
  db.identities[provider + ":" + external_hash] = ctx.userId;
  ensureUser(ctx.userId, { is_guest: false, linked_provider: provider, link_email_masked: email_masked || null });
  persist();
  return { linked: true, user_id: ctx.userId, provider, ...composeSave(ctx.userId) };
});

// 공통 인증 필요 라우트
route("GET", "/v1/me", (ctx) => {
  bootstrapIfMissing(ctx.userId);
  const u = db.users[ctx.userId];
  return { user: { id: u.id, status: u.status, is_guest: u.is_guest, linked_provider: u.linked_provider, email_masked: u.link_email_masked },
    bans: [], config_version: 1, games: [{ game_id: "npb", rev: save(ctx.userId).rev, schema_version: save(ctx.userId).schema_version }] };
});
function bootstrapIfMissing(uidv) { if (!db.saves[uidv]) bootstrap(uidv); ensureUser(uidv); }
route("POST", "/v1/accounts/bootstrap", (ctx) => { ensureUser(ctx.userId); return bootstrap(ctx.userId); });
route("POST", "/v1/accounts/delete", (ctx) => {
  if (ctx.body.confirm !== "DELETE") throw new ApiError("INVALID_INPUT", "confirm");
  ensureUser(ctx.userId, { status: "deleted", deleted_at: nowIso() });
  persist();
  return { deleted_at: new Date().toISOString() };
});
route("GET", "/v1/saves/npb", (ctx) => { checkRate("save:get:" + ctx.userId, 60, 60); return composeSave(ctx.userId); });
route("PUT", "/v1/saves/npb", (ctx) => {
  return withIdem(ctx, "save_put_npb", `${ctx.body.rev}:${sha(JSON.stringify(ctx.body.patch || {}))}`, () => {
    checkRate("grow:saveput:" + ctx.userId, 60, 60);
    const s = save(ctx.userId); if (!s) throw new ApiError("NO_SAVE");
    const patch = ctx.body.patch;
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new ApiError("INVALID_INPUT", "patch");
    for (const k of Object.keys(patch)) if (!["settings", "deck", "batting", "bullpen"].includes(k)) throw new ApiError("INVALID_INPUT", "forbidden_field");
    if (ctx.body.rev !== s.rev) throw new ApiError("CONFLICT_REV", String(s.rev));
    const st = s.state;
    if (patch.settings !== undefined) {
      const p = patch.settings;
      if (!p || typeof p !== "object" || Array.isArray(p)) throw new ApiError("INVALID_INPUT", "settings");
      for (const k of Object.keys(p)) if (!["bgm", "sfx", "bgmSet", "sfxSet", "speed"].includes(k)) throw new ApiError("INVALID_INPUT", "settings_key");
      if (p.speed !== undefined && !["normal", "fast"].includes(p.speed)) throw new ApiError("INVALID_INPUT", "speed");
      for (const k of ["bgm", "sfx", "bgmSet", "sfxSet"]) if (p[k] !== undefined && typeof p[k] !== "boolean") throw new ApiError("INVALID_INPUT", "settings_type");
      s.prefs = { ...(s.prefs || {}), ...p };
    }
    if (patch.deck !== undefined) st.deck = validateDeck(patch.deck, st.cards);
    if (patch.batting !== undefined) st.batting = validateBatting(patch.batting);
    if (patch.bullpen !== undefined) st.bullpen = validateBullpen(patch.bullpen, st.cards, st.deck.P);
    s.rev += 1; persist();
    return composeSave(ctx.userId);
  });
});
route("POST", "/v1/saves/npb/migrate", (ctx) => {
  const b = ctx.body;
  return withIdem(ctx, "migrate_npb", `${b.client_version || ""}:${b.local_saved_at || ""}:${sha(JSON.stringify(b.local_state || null))}`, () => {
    checkRate("migrate:" + ctx.userId, 5, 60);
    return migrateApply(ctx.userId, b.local_state, "local_v1.2.1", ctx.idemKey);
  });
});

// 가챠
route("POST", "/v1/games/npb/gacha", (ctx) => {
  const b = ctx.body;
  return withIdem(ctx, "gacha_npb", String(b.count), () => {
    checkRate("gacha:" + ctx.userId, 30, 60);
    if (![1, 10].includes(b.count)) throw new ApiError("INVALID_INPUT", "count");
    const s = save(ctx.userId); if (!s) throw new ApiError("NO_SAVE");
    const st = s.state; rollPeriods(st);
    const cost = b.count === 1 ? 60 : 540;
    if (walletsOf(ctx.userId).gems < cost) throw new ApiError("INSUFFICIENT_FUNDS", "gems");
    let pity = st.pity || 0; const pityBefore = pity; const got = []; let rare = false;
    const txn = uid();
    for (let i = 0; i < b.count; i++) {
      pity += 1;
      const r = Math.random() * 100;
      let g = r < GRADE_RATES.SSR ? "SSR" : r < GRADE_RATES.SSR + GRADE_RATES.SR ? "SR" : r < GRADE_RATES.SSR + GRADE_RATES.SR + GRADE_RATES.R ? "R" : "N";
      if (pity >= 30) g = "SSR";
      if (b.count === 10 && i === 9 && !rare && g !== "SSR") g = "SR";
      if (g === "SSR" || g === "SR") rare = true;
      const pool = PLAYER_IDS.filter((id) => PLAYERS[id].grade === g);
      const pick = pool[Math.floor(Math.random() * pool.length)];
      got.push(pick);
      const c = st.cards[pick] || { n: 0, lv: 0, lb: 0, chips: [] };
      st.cards[pick] = { ...c, n: (c.n || 0) + 1, lv: c.lv || 0, lb: c.lb || 0, chips: c.chips || [] };
      pity = g === "SSR" ? 0 : pity;
      st.pity = pity;
    }
    // gacha_logs insert(cost_txn_id = txn) → ledger_post(ref_id = log id, 같은 txn) — 상호 연결 원자화
    const logId = db.gachaLogs.length + 1;
    db.gachaLogs.push({ id: logId, user_id: ctx.userId, banner: "standard_npb", count: b.count, cost_txn_id: txn, results: got.slice(), pity_before: pityBefore, pity_after: pity, rates_snapshot: { ...GRADE_RATES, pity: 30 }, at: nowIso() });
    ledgerPost(ctx.userId, "gems", -cost, "system:sink", "gacha_npb", "gacha_log", String(logId), ctx.idemKey, "user", txn);
    bumpMission(st, "gacha", b.count);
    s.rev += 1; persist();
    return { got, state: clone(st), wallets: { coins: { balance: walletsOf(ctx.userId).coins, is_premium: false }, gems: { balance: walletsOf(ctx.userId).gems, is_premium: true } }, rev: s.rev, txn_id: txn, gacha_log_id: logId, pity, cost };
  });
});

// 육성/강화
function grow(ctx, action, playerId, payload) {
  return withIdem(ctx, "grow_npb", `${action}:${playerId}:${sha(JSON.stringify(payload || {}))}`, () => {
    checkRate("grow:" + ctx.userId, 60, 60);
    const s = save(ctx.userId); if (!s) throw new ApiError("NO_SAVE");
    const st = s.state; rollPeriods(st);
    const c = st.cards[playerId];
    if (!c) throw new ApiError("NOT_OWNED");
    const kind = PLAYERS[playerId].pos === "P" ? "pit" : "bat";
    let extra = {};
    if (action === "enhance") {
      if ((c.lv || 0) >= 5) throw new ApiError("LIMIT_REACHED", "lv_max");
      if ((c.n || 0) < 2) throw new ApiError("INVALID_INPUT", "duplicate_required");
      ledgerPost(ctx.userId, "coins", -500, "system:sink", "enhance_npb", "card", playerId, ctx.idemKey, "user");
      c.lv = (c.lv || 0) + 1; c.n -= 1; bumpMission(st, "enh", 1); extra = { lv: c.lv, coins_cost: 500 };
    } else if (action === "limit_break") {
      const lb = c.lb || 0;
      if (lb >= 5) throw new ApiError("LIMIT_REACHED", "lb_max");
      if ((c.n || 0) < LB_DUP[lb]) throw new ApiError("INVALID_INPUT", "duplicate_required");
      ledgerPost(ctx.userId, "coins", -LB_COINS[lb], "system:sink", "limit_break_npb", "card", playerId, ctx.idemKey, "user");
      c.lb = lb + 1; c.n -= LB_DUP[lb]; bumpMission(st, "enh", 1); extra = { lb: c.lb, coins_cost: LB_COINS[lb] };
    } else if (action === "synthesize") {
      if ((c.n || 0) < 2) throw new ApiError("INVALID_INPUT", "duplicate_required");
      ledgerPost(ctx.userId, "coins", -800, "system:sink", "synth_npb", "card", playerId, ctx.idemKey, "user");
      const pool = kind === "pit" ? CHIPS_PIT : CHIPS_BAT; const chip = pool[Math.floor(Math.random() * pool.length)];
      c.n -= 2; st.chips = st.chips || {}; st.chips[chip] = (st.chips[chip] || 0) + 1; bumpMission(st, "enh", 1); extra = { chip_id: chip, coins_cost: 800 };
    } else if (action === "equip_chips") {
      if (!Array.isArray(payload.chips) || payload.chips.length > 2) throw new ApiError("INVALID_INPUT", "chips");
      const next = [];
      for (const x of payload.chips) { if (x == null || x === "") continue; if (!(kind === "pit" ? CHIPS_PIT : CHIPS_BAT).includes(x)) throw new ApiError("INVALID_INPUT", "chip_kind:" + x); if (next.includes(x)) throw new ApiError("INVALID_INPUT", "chip_duplicate:" + x); next.push(x); }
      if (next.length === 2 && (c.lb || 0) < 1) throw new ApiError("INVALID_INPUT", "slot2_locked");
      const old = Array.isArray(c.chips) ? c.chips : [];
      st.chips = st.chips || {};
      for (const ch of next) if (!old.includes(ch)) { if ((st.chips[ch] || 0) < 1) throw new ApiError("NOT_OWNED", "chip:" + ch); st.chips[ch] -= 1; if (st.chips[ch] <= 0) delete st.chips[ch]; }
      for (const ch of old) if (!next.includes(ch)) st.chips[ch] = (st.chips[ch] || 0) + 1;
      c.chips = next;
    } else throw new ApiError("INVALID_INPUT", "action");
    s.rev += 1; persist();
    return { action, player_id: playerId, rev: s.rev, state: clone(st), wallets: { coins: { balance: walletsOf(ctx.userId).coins, is_premium: false }, gems: { balance: walletsOf(ctx.userId).gems, is_premium: true } }, ...extra };
  });
}
route("POST", "/v1/games/npb/cards/:id/enhance", (ctx) => grow(ctx, "enhance", ctx.params.id, {}));
route("POST", "/v1/games/npb/cards/:id/limit-break", (ctx) => grow(ctx, "limit_break", ctx.params.id, {}));
route("POST", "/v1/games/npb/cards/:id/synthesize", (ctx) => grow(ctx, "synthesize", ctx.params.id, {}));
route("POST", "/v1/games/npb/cards/:id/chips", (ctx) => grow(ctx, "equip_chips", ctx.params.id, { chips: ctx.body.chips }));

// 상점(준비 중 가드)
route("POST", "/v1/games/npb/shop", (ctx) => withIdem(ctx, "shop_npb", sha(JSON.stringify(ctx.body || {})), () => { throw new ApiError("SHOP_NOT_READY"); }));
route("POST", "/v1/games/npb/ad-reward/claim", (ctx) => withIdem(ctx, "ad_claim", sha(JSON.stringify(ctx.body || {})), () => { throw new ApiError("AD_NOT_READY"); }));

// 매치
route("POST", "/v1/games/npb/matches", (ctx) => {
  const b = ctx.body;
  return withIdem(ctx, "match_start_npb", `${b.mode || "season"}:${b.opp_team_id || ""}`, () => {
    checkRate("match:start:" + ctx.userId, 30, 60);
    if ((b.mode || "season") !== "season") throw new ApiError("INVALID_INPUT", "mode");
    const s = save(ctx.userId); if (!s) throw new ApiError("NO_SAVE");
    const game = (s.state.season && s.state.season.game) || 1;
    const open = findOpenTicket(ctx.userId, "season");
    if (open) return { match_id: open.id, seed: open.seed, opp_snapshot: open.opp_snapshot, expires_at: new Date(open.expires_at).toISOString(), mode: "season", reused: true };
    expireOldTickets(ctx.userId, "season");
    const opp = TEAM_IDS.includes(b.opp_team_id) ? b.opp_team_id : TEAM_IDS[(game - 1) % TEAM_IDS.length];
    const t = { id: uid(), mode: "season", attacker: ctx.userId, opp_id: opp, opp_snapshot: { team_id: opp, season_game: game }, seed: seed16(), status: "open", expires_at: Date.now() + TICKET_TTL_MS, created_at: nowIso() };
    db.tickets[t.id] = t; persist();
    return { match_id: t.id, seed: t.seed, opp_snapshot: t.opp_snapshot, expires_at: new Date(t.expires_at).toISOString(), mode: "season", reused: false };
  });
});
route("POST", "/v1/games/npb/matches/:id/result", (ctx) => {
  const b = ctx.body;
  return withIdem(ctx, "match_result_npb", `${ctx.params.id}:${b.result}:${sha(JSON.stringify(b.score || {}))}`, () => {
    checkRate("match:result:" + ctx.userId, 60, 60);
    const t = db.tickets[ctx.params.id];
    if (!t || t.attacker !== ctx.userId) throw new ApiError("NOT_FOUND");
    if (t.mode !== "season") throw new ApiError("INVALID_INPUT", "mode");
    if (t.status === "settled") throw new ApiError("ALREADY_SETTLED");
    if (t.status !== "open" || t.expires_at < Date.now()) throw new ApiError("MATCH_EXPIRED");
    if (!["win", "lose", "draw"].includes(b.result)) throw new ApiError("INVALID_INPUT", "result");
    const u = b.score?.user, o = b.score?.opp;
    if (!isInt(u) || !isInt(o) || u < 0 || o < 0 || u > 99 || o > 99) throw new ApiError("INVALID_INPUT", "score");
    const expect = u > o ? "win" : u < o ? "lose" : "draw";
    if (expect !== b.result) throw new ApiError("INVALID_INPUT", "result_mismatch");
    const s = save(ctx.userId); if (!s) throw new ApiError("NO_SAVE");
    const st = s.state; rollPeriods(st);
    const coins = b.result === "win" ? 800 : b.result === "draw" ? 500 : 300;
    const gems = b.result === "win" ? 20 : 0;
    const txnCoins = ledgerPost(ctx.userId, "coins", coins, "system:issuance", "match_reward_npb", "pvp_match", t.id, ctx.idemKey + ":coins", "user");
    const txnGems = gems > 0 ? ledgerPost(ctx.userId, "gems", gems, "system:issuance", "match_reward_npb", "pvp_match", t.id, ctx.idemKey + ":gems", "user") : null;
    // 시즌표 + 다른 구단 경기 시뮬레이션
    const season = st.season || { game: 1, w: 0, l: 0, d: 0, table: {} };
    const table = season.table || {};
    TEAM_IDS.forEach((x) => { if (!table[x]) table[x] = { w: 0, l: 0, d: 0 }; });
    const opp = t.opp_id;
    if (b.result === "win") table[opp].l++; else if (b.result === "lose") table[opp].w++; else table[opp].d++;
    const rest = TEAM_IDS.filter((x) => x !== opp).sort(() => Math.random() - 0.5);
    for (let i = 0; i + 1 < rest.length; i += 2) { const win = Math.random() < 0.5 ? rest[i] : rest[i + 1], lose = win === rest[i] ? rest[i + 1] : rest[i]; table[win].w++; table[lose].l++; }
    season.game = (season.game || 1) + 1;
    season.w = (season.w || 0) + (b.result === "win" ? 1 : 0); season.l = (season.l || 0) + (b.result === "lose" ? 1 : 0); season.d = (season.d || 0) + (b.result === "draw" ? 1 : 0);
    season.table = table; st.season = season;
    mergeStats(st, b.stats);
    bumpMission(st, "match", 1);
    t.status = "settled"; t.result = b.result; t.settled_at = nowIso(); t.digest = b.digest || null;
    s.rev += 1; persist();
    return { match_id: t.id, result: b.result, score: { user: u, opp: o }, rewards: { coins, gems }, state: clone(st),
      wallets: { coins: { balance: walletsOf(ctx.userId).coins, is_premium: false }, gems: { balance: walletsOf(ctx.userId).gems, is_premium: true } }, rev: s.rev, txn_coins: txnCoins, txn_gems: txnGems };
  });
});

// PvP
route("POST", "/v1/games/npb/pvp/matches", (ctx) => {
  const b = ctx.body;
  return withIdem(ctx, "pvp_start_npb", String(b.opp_id || ""), () => {
    checkRate("pvp:match:" + ctx.userId, 12, 60);
    const idx = /^P(\d{2})$/.exec(String(b.opp_id || ""));
    if (!idx || Number(idx[1]) < 1 || Number(idx[1]) > 32) throw new ApiError("INVALID_INPUT", "opponent");
    const oppRp = BOT_RP[Number(idx[1]) - 1];
    let p = db.pvp[ctx.userId]; if (!p) p = db.pvp[ctx.userId] = { rp: 1000, w: 0, l: 0, d: 0, streak: 0, bestStreak: 0, day: todayKey(), dailyCount: 0, weekKey: weekKeyOf(), weekRp: 1000, weekW: 0, weekL: 0 };
    if (p.day !== todayKey()) { p.day = todayKey(); p.dailyCount = 0; }
    if (p.weekKey !== weekKeyOf()) { p.weekKey = weekKeyOf(); p.weekRp = 1000; p.weekW = 0; p.weekL = 0; }
    if (p.dailyCount >= 10) throw new ApiError("LIMIT_REACHED", "daily_pvp");
    const open = findOpenTicket(ctx.userId, "pvp");
    if (open) return { match_id: open.id, seed: open.seed, opp_snapshot: open.opp_snapshot, gain: open.opp_snapshot.gain, loss: open.opp_snapshot.loss, daily_left: 10 - p.dailyCount, rp: p.rp, expires_at: new Date(open.expires_at).toISOString(), reused: true };
    expireOldTickets(ctx.userId, "pvp");
    const gl = rateLimitOf(p.rp, oppRp);
    const t = { id: uid(), mode: "pvp", attacker: ctx.userId, opp_id: b.opp_id, opp_snapshot: { opp_id: b.opp_id, rp: oppRp, gain: gl.gain, loss: gl.loss }, seed: seed16(), status: "open", expires_at: Date.now() + TICKET_TTL_MS, created_at: nowIso() };
    db.tickets[t.id] = t; persist();
    return { match_id: t.id, seed: t.seed, opp_snapshot: t.opp_snapshot, gain: gl.gain, loss: gl.loss, daily_left: 10 - p.dailyCount, rp: p.rp, expires_at: new Date(t.expires_at).toISOString(), reused: false };
  });
});
route("POST", "/v1/games/npb/pvp/matches/:id/result", (ctx) => {
  const b = ctx.body;
  return withIdem(ctx, "pvp_result_npb", `${ctx.params.id}:${b.result}:${sha(JSON.stringify(b.score || {}))}`, () => {
    checkRate("pvp:result:" + ctx.userId, 60, 60);
    const t = db.tickets[ctx.params.id];
    if (!t || t.attacker !== ctx.userId) throw new ApiError("NOT_FOUND");
    if (t.mode !== "pvp") throw new ApiError("INVALID_INPUT", "mode");
    if (t.status === "settled") throw new ApiError("ALREADY_SETTLED");
    if (t.status !== "open" || t.expires_at < Date.now()) throw new ApiError("MATCH_EXPIRED");
    if (!["win", "lose", "draw"].includes(b.result)) throw new ApiError("INVALID_INPUT", "result");
    if (b.score && isInt(b.score.user) && isInt(b.score.opp)) {
      const expect = b.score.user > b.score.opp ? "win" : b.score.user < b.score.opp ? "lose" : "draw";
      if (expect !== b.result) throw new ApiError("INVALID_INPUT", "result_mismatch");
    }
    const p = db.pvp[ctx.userId]; const s = save(ctx.userId);
    const gl = rateLimitOf(p.rp, t.opp_snapshot.rp);
    const delta = b.result === "win" ? gl.gain : b.result === "lose" ? -gl.loss : 1;
    if (b.result === "win") { p.streak += 1; p.bestStreak = Math.max(p.bestStreak, p.streak); p.w += 1; p.weekW += 1; }
    else if (b.result === "lose") { p.streak = 0; p.l += 1; p.weekL += 1; } else p.d += 1;
    p.rp = Math.max(0, p.rp + delta); p.weekRp = Math.max(0, p.weekRp + delta); p.dailyCount += 1;
    const baseCoins = b.result === "win" ? 1200 : b.result === "lose" ? 400 : 600;
    const baseGems = b.result === "win" ? 30 : 0;
    const bonusCoins = b.result === "win" && p.streak >= 2 ? Math.min(2000, p.streak * 200) : 0;
    const bonusGems = b.result === "win" && p.streak > 0 && p.streak % 3 === 0 ? 20 : 0;
    ledgerPost(ctx.userId, "coins", baseCoins + bonusCoins, "system:issuance", "pvp_reward_npb", "pvp_match", t.id, ctx.idemKey + ":coins", "user");
    if (baseGems + bonusGems > 0) ledgerPost(ctx.userId, "gems", baseGems + bonusGems, "system:issuance", "pvp_reward_npb", "pvp_match", t.id, ctx.idemKey + ":gems", "user");
    const st = s.state; rollPeriods(st); bumpMission(st, "pvp", 1); if (b.result === "win") bumpMission(st, "pvpWin", 1);
    t.status = "settled"; t.result = b.result; t.settled_at = nowIso(); t.rp_delta = delta;
    s.rev += 1; persist();
    return { match_id: t.id, result: b.result, delta, rp: p.rp, week_rp: p.weekRp, streak: p.streak, best_streak: p.bestStreak,
      rewards: { coins: baseCoins + bonusCoins, gems: baseGems + bonusGems, bonus_coins: bonusCoins, bonus_gems: bonusGems },
      state: clone(st), wallets: { coins: { balance: walletsOf(ctx.userId).coins, is_premium: false }, gems: { balance: walletsOf(ctx.userId).gems, is_premium: true } }, pvp: pvpJson(ctx.userId), rev: s.rev };
  });
});
route("POST", "/v1/games/npb/pvp/tiers/:tier/claim", (ctx) => {
  return withIdem(ctx, "tier_claim_npb", ctx.params.tier, () => {
    checkRate("tier:claim:" + ctx.userId, 30, 60);
    const tier = TIERS.find((t) => t.id === ctx.params.tier); if (!tier) throw new ApiError("INVALID_INPUT", "tier");
    const p = db.pvp[ctx.userId]; if (!p || p.rp < tier.min) throw new ApiError("LIMIT_REACHED", "tier_not_reached");
    db.tierClaims[ctx.userId] = db.tierClaims[ctx.userId] || {};
    if (db.tierClaims[ctx.userId][tier.id]) throw new ApiError("ALREADY_CLAIMED");
    db.tierClaims[ctx.userId][tier.id] = true;
    ledgerPost(ctx.userId, "coins", tier.coins, "system:issuance", "tier_claim", "pvp_tier", tier.id, ctx.idemKey + ":coins", "user");
    ledgerPost(ctx.userId, "gems", tier.gems, "system:issuance", "tier_claim", "pvp_tier", tier.id, ctx.idemKey + ":gems", "user");
    const s = save(ctx.userId); s.rev += 1; persist();
    return { tier_id: tier.id, reward: { coins: tier.coins, gems: tier.gems }, wallets: { coins: { balance: walletsOf(ctx.userId).coins, is_premium: false }, gems: { balance: walletsOf(ctx.userId).gems, is_premium: true } }, pvp: pvpJson(ctx.userId), rev: s.rev };
  });
});

// 우편
route("GET", "/v1/mail", (ctx) => ({ mails: mailJson(ctx.userId) }));
route("POST", "/v1/mail/claim-all", (ctx) => {
  return withIdem(ctx, "mail_claim_npb", "ALL", () => {
    checkRate("mail:claim:" + ctx.userId, 30, 60);
    const s = save(ctx.userId); const claimed = [];
    for (const m of db.mails[ctx.userId] || []) {
      if (m.claimed) continue;
      if ((m.coins || 0) > 0 || (m.gems || 0) > 0) {
        if (m.coins > 0) ledgerPost(ctx.userId, "coins", m.coins, "system:issuance", "mail_claim", "mail", m.id, `${ctx.idemKey}:${m.mail_key}:coins`, "user");
        if (m.gems > 0) ledgerPost(ctx.userId, "gems", m.gems, "system:issuance", "mail_claim", "mail", m.id, `${ctx.idemKey}:${m.mail_key}:gems`, "user");
        m.claimed = true; claimed.push(m.mail_key || m.id);
      }
      m.read = true;
    }
    s.rev += 1; persist();
    return { claimed, wallets: { coins: { balance: walletsOf(ctx.userId).coins, is_premium: false }, gems: { balance: walletsOf(ctx.userId).gems, is_premium: true } }, mail: mailJson(ctx.userId), rev: s.rev };
  });
});
route("POST", "/v1/mail/:id/claim", (ctx) => {
  return withIdem(ctx, "mail_claim_npb", ctx.params.id, () => {
    checkRate("mail:claim:" + ctx.userId, 30, 60);
    const s = save(ctx.userId);
    const m = (db.mails[ctx.userId] || []).find((x) => x.mail_key === ctx.params.id || x.id === ctx.params.id);
    if (!m) throw new ApiError("NOT_FOUND");
    if (m.claimed) throw new ApiError("ALREADY_CLAIMED");
    if (m.coins > 0) ledgerPost(ctx.userId, "coins", m.coins, "system:issuance", "mail_claim", "mail", m.id, `${ctx.idemKey}:${m.mail_key}:coins`, "user");
    if (m.gems > 0) ledgerPost(ctx.userId, "gems", m.gems, "system:issuance", "mail_claim", "mail", m.id, `${ctx.idemKey}:${m.mail_key}:gems`, "user");
    m.claimed = true; m.read = true;
    s.rev += 1; persist();
    return { claimed: [m.mail_key], wallets: { coins: { balance: walletsOf(ctx.userId).coins, is_premium: false }, gems: { balance: walletsOf(ctx.userId).gems, is_premium: true } }, mail: mailJson(ctx.userId), rev: s.rev };
  });
});
route("POST", "/v1/mail/:id/read", (ctx) => {
  const m = (db.mails[ctx.userId] || []).find((x) => x.mail_key === ctx.params.id || x.id === ctx.params.id);
  if (!m) throw new ApiError("NOT_FOUND");
  m.read = true; persist(); return { read: true };
});

// 출석
route("POST", "/v1/games/npb/attendance/claim", (ctx) => {
  return withIdem(ctx, "attendance_claim_npb", "attendance", () => {
    checkRate("att:claim:" + ctx.userId, 30, 60);
    const s = save(ctx.userId); const st = s.state; rollPeriods(st);
    st.att = st.att || { lastKey: "", day: 0, total: 0 };
    if (st.att.lastKey === todayKey() || db.attendance[ctx.userId + ":" + todayKey()]) throw new ApiError("ALREADY_CLAIMED");
    const cyc = st.att.day >= 7 ? 1 : (st.att.day || 0) + 1;
    const [coins, gems] = ATT_REWARDS[cyc - 1];
    db.attendance[ctx.userId + ":" + todayKey()] = cyc;
    if (coins > 0) ledgerPost(ctx.userId, "coins", coins, "system:issuance", "attendance", "attendance_claim", `${todayKey()}:${cyc}`, ctx.idemKey + ":coins", "user");
    if (gems > 0) ledgerPost(ctx.userId, "gems", gems, "system:issuance", "attendance", "attendance_claim", `${todayKey()}:${cyc}`, ctx.idemKey + ":gems", "user");
    st.att = { lastKey: todayKey(), day: cyc, total: (st.att.total || 0) + 1 };
    s.rev += 1; persist();
    return { cycle_day: cyc, reward: { coins, gems }, state: clone(st), wallets: { coins: { balance: walletsOf(ctx.userId).coins, is_premium: false }, gems: { balance: walletsOf(ctx.userId).gems, is_premium: true } }, rev: s.rev };
  });
});
// 미션
function claimMissions(ctx, scope, missionId) {
  return withIdem(ctx, "mission_claim_npb", `${scope}:${missionId || "ALL"}`, () => {
    checkRate("mission:claim:" + ctx.userId, 30, 60);
    if (!["d", "w"].includes(scope)) throw new ApiError("INVALID_INPUT", "scope");
    const s = save(ctx.userId); const st = s.state; rollPeriods(st);
    const m = st.missions; const counters = scope === "d" ? m.d : m.w; const list = scope === "d" ? m.cd : m.cw;
    const period = scope === "d" ? todayKey() : weekKeyOf();
    const got = []; let found = false;
    for (const def of MISSION_DEFS.filter((x) => x.scope === scope)) {
      if (missionId && def.id !== missionId) continue;
      found = true;
      if (list.includes(def.id)) { if (missionId) throw new ApiError("ALREADY_CLAIMED"); continue; }
      if ((counters[def.counter] || 0) < def.goal) { if (missionId) throw new ApiError("INVALID_INPUT", "not_completed"); continue; }
      const key = ctx.userId + ":" + period + ":" + def.id;
      if (db.missionClaims[key]) { if (missionId) throw new ApiError("ALREADY_CLAIMED"); continue; }
      db.missionClaims[key] = true;
      if (def.coins > 0) ledgerPost(ctx.userId, "coins", def.coins, "system:issuance", "mission_reward", "mission", `${period}:${def.id}`, `${ctx.idemKey}:${def.id}:coins`, "user");
      if (def.gems > 0) ledgerPost(ctx.userId, "gems", def.gems, "system:issuance", "mission_reward", "mission", `${period}:${def.id}`, `${ctx.idemKey}:${def.id}:gems`, "user");
      list.push(def.id); got.push(def.id);
    }
    if (!found) throw new ApiError("NOT_FOUND");
    s.rev += 1; persist();
    return { claimed: got, wallets: { coins: { balance: walletsOf(ctx.userId).coins, is_premium: false }, gems: { balance: walletsOf(ctx.userId).gems, is_premium: true } }, state: clone(st), rev: s.rev };
  });
}
route("POST", "/v1/games/npb/missions/claim-all", (ctx) => claimMissions(ctx, ctx.body.period || "d", null));
route("POST", "/v1/games/npb/missions/:id/claim", (ctx) => claimMissions(ctx, (ctx.body && ctx.body.period) || "d", ctx.params.id));

// 레거시 이관 (v1.2.1 구 server.js 계정) — Mock: scrypt 검증을 실제로 수행한다
const MOCK_LEGACY = { username: "oldhiro", password: "test1234" };
function ensureLegacySeed() {
  if (db.legacy[MOCK_LEGACY.username]) return;
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(MOCK_LEGACY.password, salt, 64).toString("hex");
  // 이관 대상 state: v1.3.0 QA가 생성한 v1.2.1 최대 코퍼스와 같은 모양의 표본(v1.2.1 앱 normalize와 동일 키)
  const cards = {}; PLAYER_IDS.slice(0, 24).forEach((id, i) => { cards[id] = { n: 1 + (i % 3), lv: i % 3, lb: 0, chips: [] }; });
  const table = {}; TEAM_IDS.forEach((t, i) => (table[t] = { w: i, l: i % 3, d: 0 }));
  db.legacy[MOCK_LEGACY.username] = { username: MOCK_LEGACY.username, salt, hash, state: { coins: 15400, gems: 480, cards, deck: { P: PLAYER_IDS[0] }, batting: BATTING_SLOTS.slice(), bullpen: [], chips: { contact: 1 }, pity: 4, starterUsed: true, adDate: todayKey(), adCount: 2, season: { game: 7, w: 4, l: 3, d: 0, table }, stats: {}, settings: { bgm: true, sfx: true, bgmSet: false, sfxSet: false, speed: "normal" }, pvp: { rp: 1040, w: 2, l: 1, d: 0, streak: 0, bestStreak: 2, day: todayKey(), dailyCount: 3, weekKey: weekKeyOf(), weekRp: 1040, weekW: 2, weekL: 1, claimed: {} }, att: { lastKey: "", day: 0, total: 0 }, missions: defaultState().missions, mailbox: clone(WELCOME_MAILS), schema: 2 }, imported: null, expires_at: null };
  persist();
}
route("POST", "/v1/legacy/npb/import", (ctx) => {
  const b = ctx.body;
  return withIdem(ctx, "legacy_import_npb", String(b.username || ""), () => {
    checkRate("legacy:import:" + ctx.userId, 10, 60);
    if (Date.now() > LEGACY_CLOSES_AT) throw new ApiError("LEGACY_WINDOW_CLOSED");
    ensureLegacySeed();
    const row = db.legacy[String(b.username || "")];
    if (!row) throw new ApiError("NOT_FOUND");
    if (row.imported) throw new ApiError("ALREADY_IMPORTED");
    const calc = crypto.scryptSync(String(b.password || ""), row.salt, 64).toString("hex");
    if (!crypto.timingSafeEqual(Buffer.from(calc, "hex"), Buffer.from(row.hash, "hex"))) throw new ApiError("INVALID_INPUT", "credentials");
    const out = migrateApply(ctx.userId, row.state, "legacy_npb", ctx.idemKey);
    row.imported = ctx.userId; row.imported_at = nowIso(); row.expires_at = new Date(Date.now() + LEGACY_GRACE_DAYS * 86400000).toISOString();
    persist();
    return { ...out, legacy_username: row.username, grace_days: LEGACY_GRACE_DAYS, grace_expires_at: row.expires_at };
  });
});

// ── withIdem 래퍼 ───────────────────────────────────────────────────────────
function withIdem(ctx, endpoint, hash, fn) {
  const begin = idemBegin(ctx.userId, endpoint, ctx.idemKey, hash);
  if (begin.cached) return begin.cached;
  const res = fn();
  return idemCommit(ctx.userId, endpoint, ctx.idemKey, res);
}

// ── HTTP 서버 ───────────────────────────────────────────────────────────────
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mp3": "audio/mpeg", ".png": "image/png", ".webp": "image/webp", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8", ".css": "text/css; charset=utf-8" };
function sendJson(res, status, obj, extraHeaders = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Idempotency-Key,X-App-Version,X-Platform", "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS", ...extraHeaders });
  res.end(JSON.stringify(obj));
}
function readBody(req) { return new Promise((resolve) => { let b = ""; req.on("data", (c) => { b += c; if (b.length > 16 * 1024) req.destroy(); }); req.on("end", () => { try { resolve(b ? JSON.parse(b) : {}); } catch { resolve({}); } }); }); }

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return sendJson(res, 200, {});
  const url = new URL(req.url, "http://local");
  const p = url.pathname;
  try {
    // ── 테스트 제어(/__mock__/*) ──
    if (p.startsWith("/__mock__/")) {
      const body = await readBody(req);
      if (p === "/__mock__/reset") { db = freshDb(); persist(); return sendJson(res, 200, { ok: true }); }
      if (p === "/__mock__/stats") return sendJson(res, 200, { ok: true, users: Object.keys(db.users).length, saves: Object.keys(db.saves).length, ledger: db.ledger.length, gachaLogs: db.gachaLogs.length, tickets: Object.keys(db.tickets).length, idem: Object.keys(db.idem).length });
      if (p === "/__mock__/bump-rev") {
        const token = (req.headers.authorization || "").replace("Bearer ", "");
        const id = body.user_id || db.tokens[token];
        if (!id || !db.saves[id]) return sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "no save" } });
        db.saves[id].rev += 1; persist();
        return sendJson(res, 200, { ok: true, rev: db.saves[id].rev });
      }
      if (p === "/__mock__/last-otp") { const e = String(url.searchParams.get("email") || "").toLowerCase(); return sendJson(res, 200, { ok: true, code: db.otps[e]?.code || null }); }
      if (p === "/__mock__/ledger") return sendJson(res, 200, { ok: true, ledger: db.ledger, gachaLogs: db.gachaLogs, wallets: db.wallets });
      return sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "unknown mock endpoint" } });
    }

    // ── /v1 API ──
    if (p.startsWith("/v1/")) {
      const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await readBody(req) : {};
      const token = (req.headers.authorization || "").replace("Bearer ", "");
      const userId = db.tokens[token] || null;
      // 인증 선택 경로
      const isPublic = /^\/v1\/(health|config|auth\/|legacy\/lookup)/.test(p);
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = p.match(r.re);
        if (!m) continue;
        if (!isPublic && !userId) throw new ApiError("AUTH_REQUIRED");
        if (userId && db.users[userId] && db.users[userId].status === "banned") throw new ApiError("BANNED");
        const ctx = { userId, body, params: m.groups || {}, idemKey: req.headers["x-idempotency-key"] || null, ip: req.headers["x-forwarded-for"] || "local", method: req.method, path: p };
        const data = await r.fn(ctx);
        return sendJson(res, 200, envelope(data, data && typeof data === "object" && "rev" in data ? data.rev : undefined));
      }
      throw new ApiError("NOT_FOUND", "route");
    }

    // ── 정적 파일(public/) ──
    let rel = p === "/" ? "index.html" : decodeURIComponent(p.slice(1));
    const fp = path.normalize(path.join(PUBLIC_DIR, rel));
    if (fp.startsWith(PUBLIC_DIR + path.sep) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      res.writeHead(200, { "Content-Type": MIME[path.extname(fp).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      return res.end(fs.readFileSync(fp));
    }
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); res.end("not found");
  } catch (e) {
    const err = e instanceof ApiError ? e : mapPgLike(e && e.message ? e.message : String(e));
    const status = ERR_STATUS[err.code] || 500;
    const hdr = err.code === "RATE_LIMITED" && err.retryAfter ? { "Retry-After": String(err.retryAfter) } : {};
    sendJson(res, status, { ok: false, error: { code: err.code, message: ERR_MSG[err.code] || "요청을 처리하지 못했어요", detail: err.detail || undefined, retry_after: err.retryAfter || 0 } }, hdr);
  }
});
server.listen(PORT, "127.0.0.1", () => console.log(`[mock-api] http://127.0.0.1:${PORT} — static=public/ · api=/v1/* (players ${PLAYER_IDS.length})`));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
