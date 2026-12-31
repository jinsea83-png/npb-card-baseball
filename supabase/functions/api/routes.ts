// ============================================================================
// Edge Function `api` — 라우트 표 (v1.3.0 선행 골격)
//   경로는 Supabase 배포 시 https://<ref>.supabase.co/functions/v1/api/v1/* 로 노출된다.
//   (함수는 /v1/* 만 받도록 정규화한다 — 로컬 Mock 은 origin + /v1/*)
//   모든 변경 라우트: X-Idempotency-Key 필수 → RPC p_idem. p_uid 는 JWT sub 만.
// ============================================================================
import { ApiError, ERR_MESSAGE, fail, isUuid, jsonHeaders, ok, readJson, requireIdem } from "./http.ts";
import { type Env, maskEmail, sessionOf, sha256Hex, signInAnonymously, signInWithGoogleIdToken, requestEmailOtp, verifyEmailOtp, verifyUser } from "./auth.ts";
import { rpc, readConfig } from "./db.ts";
import { scryptSync, timingSafeEqual } from "node:crypto";
// 0006 wallet OS split: X-Platform 정규화 · 보석 부족 오류(INSUFFICIENT_GEMS_ON_PLATFORM) 매핑
import { platformFromRequest, parseInsufficientGemsDetail, insufficientGemsFields, insufficientGemsMessage, mapInsufficientGemsCode, isLegacyErrorClient, type ClientPlatform } from "./wallet_platform.ts";
// SSV: AdMob 보상형 서버 콜백 검증(JWT 없음 · 공개 GET)
import { handleAdMobSsv } from "./admob_ssv.ts";

type Ctx = { req: Request; url: URL; env: Env; uid: string | null; params: Record<string, string>; idem: string | null; platform: ClientPlatform };

const enc = (s: string) => encodeURIComponent(s);

/** RPC 예외 중 "최신 상태를 함께 돌려주는 409" (클라는 GET /v1/saves/npb 로 우선 복구한다) */
async function conflictWithSave(env: Env, uid: string, e: ApiError, platform: ClientPlatform = "web"): Promise<Response> {
  let save: unknown = null;
  try { save = await rpc(env, "rpc_save_get_npb", { p_uid: uid, p_platform: platform }); } catch { /* no save */ }
  return new Response(JSON.stringify({ ok: false, error: { code: e.code, message: ERR_MESSAGE[e.code] ?? e.code, detail: e.detail || undefined }, data: save, rev: (save as { rev?: number })?.rev }), { status: 409, headers: jsonHeaders() });
}

// 0006: 보석 부족(INSUFFICIENT_GEMS_ON_PLATFORM) → 구조화 fields + 구버전 앱 호환 코드 매핑
function mapGemsError(e: unknown, req: Request): unknown {
  if (!(e instanceof ApiError)) return e;
  const d = parseInsufficientGemsDetail(e.detail, e.code);
  if (!d) return e;
  const legacy = isLegacyErrorClient(req.headers.get("x-app-version")) || req.headers.get("x-legacy-error-codes") === "1";
  const mapped = mapInsufficientGemsCode(d, legacy);
  const err = new ApiError(mapped.code, mapped.detail, 0);
  err.fields = insufficientGemsFields(d);
  err.messageOverride = insufficientGemsMessage(d);
  return err;
}

async function call(ctx: Ctx, fn: string, args: Record<string, unknown>): Promise<Response> {
  try {
    const data = await rpc(ctx.env, fn, args);
    return ok(data, (data as { rev?: number })?.rev);
  } catch (e) {
    const mapped = mapGemsError(e, ctx.req);
    if (mapped instanceof ApiError && (mapped.code === "CONFLICT_REV" || mapped.code === "ALREADY_MIGRATED" || mapped.code === "MATCH_EXPIRED") && ctx.uid) return conflictWithSave(ctx.env, ctx.uid, mapped, ctx.platform);
    throw mapped;
  }
}

const need = (ctx: Ctx): string => { if (!ctx.uid) throw new ApiError("AUTH_REQUIRED"); return ctx.uid; };
const needIdem = (ctx: Ctx): string => { if (!ctx.idem) throw new ApiError("INVALID_INPUT", "missing_idempotency_key"); return ctx.idem; };

type Handler = (ctx: Ctx) => Promise<Response>;
const ROUTES: Array<{ method: string; re: RegExp; pub?: boolean; h: Handler }> = [];
const route = (method: string, pattern: string, h: Handler, pub = false) =>
  ROUTES.push({ method, re: new RegExp("^" + pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$"), h, pub });

// ── 공개(인증 선택) ──────────────────────────────────────────────────────────
route("GET", "/v1/health", async () => ok({ status: "ok", version: "1.3.1", time: new Date().toISOString() }), true);
// AdMob SSV 콜백 — Google 서버가 JWT 없이 호출한다. 서명 검증 후 ad_ssv_events 에 verified=true 멱등 기록.
route("GET", "/v1/admob/ssv", (ctx) => handleAdMobSsv(ctx.req, ctx.env), true);
route("GET", "/v1/config", async (ctx) => {
  const cfg = await readConfig(ctx.env, "npb");
  return ok({ config_version: 1, game: "npb", gacha_rates: cfg.gacha_rates, kill_switches: cfg.kill_switches, feature_flags: cfg.feature_flags,
    maintenance: cfg.maintenance, min_supported_version: cfg.min_supported_version, legacy_grace: cfg.legacy_grace });
}, true);
route("POST", "/v1/auth/anonymous", async (ctx) => {
  const { res, json } = await signInAnonymously(ctx.env);
  if (!res.ok) throw new ApiError("INTERNAL", "auth_anonymous");
  return ok(sessionOf(json));
}, true);
route("POST", "/v1/auth/email/otp", async (ctx) => {
  const b = await readJson(ctx.req, ["email"]);
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ApiError("INVALID_INPUT", "email");
  const { res } = await requestEmailOtp(ctx.env, email);
  if (!res.ok) throw new ApiError("RATE_LIMITED", "", 60);
  return ok({ sent: true, expires_in: 600, masked: maskEmail(email) });
}, true);
route("POST", "/v1/auth/email/verify", async (ctx) => {
  const b = await readJson(ctx.req, ["email", "code"]);
  const email = String(b.email ?? "").trim().toLowerCase(); const code = String(b.code ?? "").trim();
  if (!/^\d{6}$/.test(code)) throw new ApiError("INVALID_INPUT", "otp");
  const { res, json } = await verifyEmailOtp(ctx.env, email, code);
  if (!res.ok) throw new ApiError("INVALID_INPUT", "otp");
  const s = sessionOf(json);
  const idem = requireIdem(ctx.req);
  // 게스트(익명) 세션이 함께 오면 게스트 → 이메일 계정 전환(rpc_account_link_npb)
  if (ctx.uid && ctx.uid !== s.user.id) {
    const guest = await rpc<Record<string, unknown>>(ctx.env, "rpc_account_link_npb", { p_uid: ctx.uid, p_provider: "email", p_external_hash: await sha256Hex("email:" + email), p_email_masked: maskEmail(email), p_idem: idem, p_platform: ctx.platform });
    return ok({ ...s, switched: true, merged: !!guest.merged, save: guest });
  }
  const link = await rpc<Record<string, unknown>>(ctx.env, "rpc_account_link_npb", { p_uid: s.user.id, p_provider: "email", p_external_hash: await sha256Hex("email:" + email), p_email_masked: maskEmail(email), p_idem: idem, p_platform: ctx.platform });
  return ok({ ...s, switched: false, merged: !!link.merged, save: link });
}, true);
route("POST", "/v1/auth/google", async (ctx) => {
  const b = await readJson(ctx.req, ["id_token"]);
  const idToken = String(b.id_token ?? "");
  if (!idToken) throw new ApiError("INVALID_INPUT", "id_token");
  const { res, json } = await signInWithGoogleIdToken(ctx.env, idToken);
  if (!res.ok) throw new ApiError("INVALID_INPUT", "google_token");
  const s = sessionOf(json);
  const idem = requireIdem(ctx.req);
  const ext = await sha256Hex("google:" + s.user.id);
  const guestId = ctx.uid && ctx.uid !== s.user.id ? ctx.uid : s.user.id;
  const link = await rpc<Record<string, unknown>>(ctx.env, "rpc_account_link_npb", { p_uid: guestId, p_provider: "google", p_external_hash: ext, p_email_masked: s.user.email ? maskEmail(s.user.email) : null, p_idem: idem, p_platform: ctx.platform });
  return ok({ ...s, switched: guestId !== s.user.id, merged: !!link.merged, save: link });
}, true);

// ── 계정·세이브 ──────────────────────────────────────────────────────────────
route("POST", "/v1/accounts/bootstrap", async (ctx) => {
  const uid = need(ctx); const idem = needIdem(ctx);
  void idem; // 부트스트랩은 자체 멱등(이미 있으면 그대로 반환)
  const data = await call(ctx, "rpc_bootstrap_npb", { p_uid: uid, p_platform: ctx.platform, p_app_version: ctx.req.headers.get("x-app-version") ?? "1.3.0", p_install_id: ctx.req.headers.get("x-install-id") });
  return ok({ ...(data as object), user: { id: uid, is_guest: true }, server_time: new Date().toISOString() }, (data as { rev?: number })?.rev);
});
route("GET", "/v1/me", async (ctx) => {
  const uid = need(ctx);
  const s = await rpc<{ rev: number; schema_version: number }>(ctx.env, "rpc_save_get_npb", { p_uid: uid, p_platform: ctx.platform });
  return ok({ user: { id: uid, status: "active" }, bans: [], config_version: 1, games: [{ game_id: "npb", rev: s.rev, schema_version: s.schema_version }] });
});
route("GET", "/v1/saves/npb", async (ctx) => call(ctx, "rpc_save_get_npb", { p_uid: need(ctx), p_platform: ctx.platform }));
route("GET", "/v1/wallet", async (ctx) => call(ctx, "rpc_wallet_get", { p_uid: need(ctx), p_game: "npb", p_platform: ctx.platform }));
route("PUT", "/v1/saves/npb", async (ctx) => {
  const b = await readJson(ctx.req, ["rev", "patch"]);
  return call(ctx, "rpc_save_put_npb", { p_uid: need(ctx), p_rev: b.rev, p_patch: b.patch ?? {}, p_idem: needIdem(ctx), p_platform: ctx.platform });
});
route("POST", "/v1/saves/npb/migrate", async (ctx) => {
  const b = await readJson(ctx.req, ["local_state", "local_saved_at", "client_version"]);
  return call(ctx, "rpc_migrate_npb", { p_uid: need(ctx), p_local_state: b.local_state, p_local_saved_at: b.local_saved_at ?? null, p_client_version: b.client_version ?? null, p_idem: needIdem(ctx), p_platform: ctx.platform });
});
route("POST", "/v1/accounts/delete", async (ctx) => {
  const b = await readJson(ctx.req, ["confirm", "reason"]);
  return call(ctx, "rpc_account_delete_npb", { p_uid: need(ctx), p_confirm: b.confirm ?? null, p_idem: needIdem(ctx) });
});

// ── 가챠 · 상점 · 광고 ───────────────────────────────────────────────────────
route("POST", "/v1/games/npb/gacha", async (ctx) => {
  const b = await readJson(ctx.req, ["count"]);
  return call(ctx, "rpc_gacha_npb", { p_uid: need(ctx), p_count: b.count, p_idem: needIdem(ctx), p_platform: ctx.platform });
});
route("POST", "/v1/games/npb/shop", async (ctx) => {
  const b = await readJson(ctx.req, ["product_id", "purchase_token"]);
  return call(ctx, "rpc_shop_npb", { p_uid: need(ctx), p_product_id: b.product_id ?? null, p_purchase_token: b.purchase_token ?? null, p_idem: needIdem(ctx) });
});
route("POST", "/v1/games/npb/ad-reward/claim", async (ctx) => {
  const b = await readJson(ctx.req, ["placement", "ssv_trans_id"]);
  // 0007 SSV 자동 매칭: ssv_trans_id 누락/빈 문자열 → null (RPC 의 p_ssv_trans_id NULL = 자동 매칭 경로).
  // 문자열이면 trim 해서 명시 경로(하위 호환)로 보낸다.
  const ssv = typeof b.ssv_trans_id === "string" && b.ssv_trans_id.trim() !== "" ? b.ssv_trans_id.trim() : null;
  return call(ctx, "rpc_ad_reward_claim_npb", { p_uid: need(ctx), p_placement: b.placement ?? "default", p_ssv_trans_id: ssv, p_idem: needIdem(ctx), p_platform: ctx.platform });
});

// ── 육성/강화 (설계 3.3 의 4개 엔드포인트 → rpc_grow_npb action) ─────────────
route("POST", "/v1/games/npb/cards/:id/enhance", async (ctx) => call(ctx, "rpc_grow_npb", { p_uid: need(ctx), p_action: "enhance", p_player_id: ctx.params.id, p_payload: {}, p_idem: needIdem(ctx), p_platform: ctx.platform }));
route("POST", "/v1/games/npb/cards/:id/limit-break", async (ctx) => call(ctx, "rpc_grow_npb", { p_uid: need(ctx), p_action: "limit_break", p_player_id: ctx.params.id, p_payload: {}, p_idem: needIdem(ctx), p_platform: ctx.platform }));
route("POST", "/v1/games/npb/cards/:id/synthesize", async (ctx) => call(ctx, "rpc_grow_npb", { p_uid: need(ctx), p_action: "synthesize", p_player_id: ctx.params.id, p_payload: {}, p_idem: needIdem(ctx), p_platform: ctx.platform }));
route("POST", "/v1/games/npb/cards/:id/chips", async (ctx) => {
  const b = await readJson(ctx.req, ["chips"]);
  return call(ctx, "rpc_grow_npb", { p_uid: need(ctx), p_action: "equip_chips", p_player_id: ctx.params.id, p_payload: { chips: b.chips }, p_idem: needIdem(ctx), p_platform: ctx.platform });
});

// ── 경기 · PvP ───────────────────────────────────────────────────────────────
route("POST", "/v1/games/npb/matches", async (ctx) => {
  const b = await readJson(ctx.req, ["mode", "opp_team_id"]);
  return call(ctx, "rpc_match_start_npb", { p_uid: need(ctx), p_mode: b.mode ?? "season", p_opp_team_id: b.opp_team_id ?? null, p_idem: needIdem(ctx) });
});
route("POST", "/v1/games/npb/matches/:id/result", async (ctx) => {
  if (!isUuid(ctx.params.id)) throw new ApiError("INVALID_INPUT", "match_id");
  const b = await readJson(ctx.req, ["result", "score", "innings", "digest", "stats"]);
  return call(ctx, "rpc_match_result_npb", { p_uid: need(ctx), p_match_id: ctx.params.id, p_result: b.result, p_score: b.score, p_innings: b.innings ?? null, p_digest: b.digest ?? null, p_stats: b.stats ?? null, p_idem: needIdem(ctx), p_platform: ctx.platform });
});
route("POST", "/v1/games/npb/pvp/matches", async (ctx) => {
  const b = await readJson(ctx.req, ["opp_id"]);
  return call(ctx, "rpc_pvp_start_npb", { p_uid: need(ctx), p_opp_id: b.opp_id, p_idem: needIdem(ctx) });
});
route("POST", "/v1/games/npb/pvp/matches/:id/result", async (ctx) => {
  if (!isUuid(ctx.params.id)) throw new ApiError("INVALID_INPUT", "match_id");
  const b = await readJson(ctx.req, ["result", "score", "digest"]);
  return call(ctx, "rpc_pvp_result_npb", { p_uid: need(ctx), p_match_id: ctx.params.id, p_result: b.result, p_score: b.score ?? null, p_digest: b.digest ?? null, p_idem: needIdem(ctx), p_platform: ctx.platform });
});
route("POST", "/v1/games/npb/pvp/tiers/:tier/claim", async (ctx) => call(ctx, "rpc_tier_claim_npb", { p_uid: need(ctx), p_tier_id: ctx.params.tier, p_idem: needIdem(ctx), p_platform: ctx.platform }));

// ── 우편 · 출석 · 미션 ───────────────────────────────────────────────────────
route("GET", "/v1/mail", async (ctx) => { const s = await rpc<{ mail: unknown }>(ctx.env, "rpc_save_get_npb", { p_uid: need(ctx), p_platform: ctx.platform }); return ok({ mails: s.mail }); });
route("POST", "/v1/mail/claim-all", async (ctx) => call(ctx, "rpc_mail_claim_npb", { p_uid: need(ctx), p_mail_id: null, p_idem: needIdem(ctx), p_platform: ctx.platform }));
route("POST", "/v1/mail/:id/claim", async (ctx) => call(ctx, "rpc_mail_claim_npb", { p_uid: need(ctx), p_mail_id: ctx.params.id, p_idem: needIdem(ctx), p_platform: ctx.platform }));
route("POST", "/v1/mail/:id/read", async (ctx) => call(ctx, "rpc_mail_read_npb", { p_uid: need(ctx), p_mail_id: ctx.params.id }));
route("POST", "/v1/games/npb/attendance/claim", async (ctx) => call(ctx, "rpc_attendance_claim_npb", { p_uid: need(ctx), p_idem: needIdem(ctx), p_platform: ctx.platform }));
route("POST", "/v1/games/npb/missions/claim-all", async (ctx) => {
  const b = await readJson(ctx.req, ["period"]);
  return call(ctx, "rpc_mission_claim_npb", { p_uid: need(ctx), p_scope: b.period ?? "d", p_mission_id: null, p_idem: needIdem(ctx), p_platform: ctx.platform });
});
route("POST", "/v1/games/npb/missions/:id/claim", async (ctx) => {
  const b = await readJson(ctx.req, ["period"]);
  return call(ctx, "rpc_mission_claim_npb", { p_uid: need(ctx), p_scope: b.period ?? "d", p_mission_id: ctx.params.id, p_idem: needIdem(ctx), p_platform: ctx.platform });
});

// ── 구 server.js 계정 이관 (scrypt 검증은 Edge · Deno node:crypto) ────────────
route("POST", "/v1/legacy/npb/import", async (ctx) => {
  const uid = need(ctx); const idem = needIdem(ctx);
  const b = await readJson(ctx.req, ["username", "password"]);
  const username = String(b.username ?? "").trim(); const password = String(b.password ?? "");
  if (username.length < 2 || password.length < 4) throw new ApiError("INVALID_INPUT", "credentials");
  const look = await rpc<{ salt: string; hash: string; imported: boolean; import_enabled: boolean }>(ctx.env, "rpc_legacy_lookup_npb", { p_username: username });
  if (look.imported) throw new ApiError("ALREADY_IMPORTED");
  const calc = scryptSync(password, look.salt, 64);
  const stored = Uint8Array.from(look.hash.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
  if (calc.length !== stored.length || !timingSafeEqual(calc, stored)) throw new ApiError("INVALID_INPUT", "credentials");
  return call(ctx, "rpc_legacy_import_npb", { p_uid: uid, p_username: username, p_idem: idem, p_platform: ctx.platform });
});

// ── 디스패치 ─────────────────────────────────────────────────────────────────
export async function handle(req: Request, env: Env): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: jsonHeaders() });
  const url = new URL(req.url);
  // /functions/v1/api/v1/... 또는 /v1/... 어디로 와도 /v1/... 로 정규화
  //   (게이트웨이가 경로를 바꿔 넘기기도 하므로 /functions/v1/<slug> 접두사는 먼저 떼어 낸다)
  const fnPrefix = url.pathname.match(/^\/functions\/v1\/[^/]+(\/.*)?$/);
  const pn = fnPrefix ? (fnPrefix[1] ?? "/") : url.pathname;
  const m = pn.match(/\/v1(\/.*)?$/);
  const path = m ? "/v1" + (m[1] ?? "") : pn;
  const p = path.replace(/\/+$/, "") || "/v1";
  try {
    for (const r of ROUTES) {
      if (r.method !== req.method) continue;
      const mm = p.match(r.re);
      if (!mm) continue;
      const user = await verifyUser(req, env).catch(() => null);
      const isMut = req.method !== "GET";
      const ctx: Ctx = { req, url, env, uid: user?.id ?? null, params: mm.groups ?? {}, idem: isMut ? (req.headers.get("x-idempotency-key") ?? null) : null, platform: platformFromRequest(req) };
      if (isMut && !r.pub && !ctx.uid) throw new ApiError("AUTH_REQUIRED");
      return await r.h(ctx);
    }
    throw new ApiError("NOT_FOUND");
  } catch (e) {
    return fail(e);
  }
}
export { enc };
