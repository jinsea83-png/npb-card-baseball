// ============================================================================
// Edge Function `api` — AdMob 보상형 SSV(Server-Side Verification) 콜백 검증
//   GET /v1/admob/ssv  (Google AdMob 서버가 JWT 없이 호출 · 공개 라우트)
//
//   Google 공식 규칙 (https://developers.google.com/admob/android/ssv)
//     · 공개키 JSON: https://www.gstatic.com/admob/reward/verifier-keys.json
//       { keys: [{ keyId: number, pem: "-----BEGIN PUBLIC KEY-----…", base64: <SPKI DER base64> }] }
//       → 키는 수시로 교체되므로 캐시는 24시간을 넘기지 않는다(여기서는 12시간 + 모르는 key_id면 1회 강제 갱신).
//     · 서명 대상 메시지: 원본 URL 쿼리스트링에서 "&signature=" 이전 부분 **그대로**(디코딩·재인코딩 금지).
//     · signature: base64url(패딩 없음 가능) → DER 인코딩 ECDSA P-256 / SHA-256 서명.
//       Web Crypto(crypto.subtle.verify)는 IEEE P1363(raw r||s, 64B)만 받으므로 DER → raw 로 변환해 검증한다.
//     · key_id: 공개키 JSON의 keys[].keyId (10진 정수)
//     · 성공은 HTTP 200 OK.
//
//   응답 코드
//     400  필수 파라미터 누락·형식 오류 (ad_unit, transaction_id, user_id, signature, key_id, reward_amount, reward_item, timestamp)
//     403  서명 불일치 · 모르는 key_id · 서명 DER/인코딩 오류 · 화이트리스트 외 ad_unit
//     200  검증 통과 → public.rpc_admob_ssv_record 로 ad_ssv_events 에 verified=true 멱등 INSERT
//          (transaction_id 중복이면 recorded=false, duplicate=true 로 200)
//     500  기록 실패(Google이 재시도하도록 5xx)
// ============================================================================
import { isUuid } from "./http.ts";
import { rpc } from "./db.ts";
import type { Env } from "./auth.ts";

export const VERIFIER_KEYS_URL = "https://www.gstatic.com/admob/reward/verifier-keys.json";
export const KEY_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // ≤ 24h (Google 권고)
export const KEY_REFRESH_MIN_MS = 60 * 1000; // 모르는 key_id 강제 갱신 최소 간격

/** 허용된 보상형 광고 단위(AdMob ID 끝자리) → 게임·배치. downloads/ADMOB_IDS.md 기준 */
export const ALLOWED_REWARDED_UNITS: Record<string, { gameId: string; placement: string; label: string }> = {
  "6996036495": { gameId: "npb", placement: "rewarded_main", label: "npb_rewarded_main" }, // 《스타디움 나이트》 Gems
  "5619375646": { gameId: "db", placement: "rewarded_stamina", label: "db_rewarded_stamina" }, // 《던전 블레이즈》 Stamina
};

export const REQUIRED_SSV_PARAMS = [
  "ad_unit",
  "transaction_id",
  "user_id",
  "signature",
  "key_id",
  "reward_amount",
  "reward_item",
  "timestamp",
] as const;

export interface SsvUnit { gameId: string; placement: string; label: string }
export interface SsvParams {
  adUnit: string;
  unit: SsvUnit;
  transactionId: string;
  userId: string;
  keyId: number;
  rewardAmount: string;
  rewardItem: string;
  timestamp: string;
  customData?: string;
  adNetwork?: string;
}
export type SsvVerifyResult =
  | { ok: true; message: string; params: SsvParams }
  | { ok: false; status: 400 | 403; detail: string };

export interface SsvDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** 테스트 주입용 — 기본은 PostgREST rpc_admob_ssv_record */
  record?: (ev: SsvEventRecord) => Promise<{ recorded?: boolean }>;
}

export interface SsvEventRecord {
  trans_id: string;
  user_id: string;
  game_id: string;
  placement: string;
  verified: boolean;
  payload: Record<string, unknown>;
}

// ── base64 / base64url ───────────────────────────────────────────────────────
export function b64ToBytes(s: string): Uint8Array | null {
  let t = s.trim().replace(/ /g, "+").replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
  const rem = t.length % 4;
  if (rem === 1) return null;
  if (rem) t += "=".repeat(4 - rem);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(t)) return null;
  try {
    const bin = atob(t);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function pemToBase64(pem: unknown): string | null {
  if (typeof pem !== "string") return null;
  const m = pem.match(/-----BEGIN PUBLIC KEY-----([\s\S]*?)-----END PUBLIC KEY-----/);
  return m ? m[1].replace(/\s+/g, "") : null;
}

/** AdMob 공개키 JSON → keyId → SPKI DER 바이트 */
export function parseVerifierKeysJson(json: unknown): Map<number, Uint8Array> {
  const out = new Map<number, Uint8Array>();
  const keys = (json as { keys?: unknown })?.keys;
  if (!Array.isArray(keys)) return out;
  for (const k of keys) {
    if (!k || typeof k !== "object") continue;
    const keyId = Number((k as { keyId?: unknown }).keyId);
    if (!Number.isFinite(keyId)) continue;
    const b64 = typeof (k as { base64?: unknown }).base64 === "string" && (k as { base64: string }).base64.trim()
      ? (k as { base64: string }).base64
      : pemToBase64((k as { pem?: unknown }).pem);
    if (!b64) continue;
    const der = b64ToBytes(b64);
    if (der && der.length > 0) out.set(keyId, der);
  }
  return out;
}

// ── DER ECDSA 서명 → IEEE P1363 raw r||s (64B) ───────────────────────────────
export function derEcdsaToRawP1363(der: Uint8Array): Uint8Array | null {
  let off = 0;
  const need = (n: number) => {
    if (off + n > der.length) throw new Error("short");
  };
  const readLen = (): number => {
    need(1);
    let len = der[off++];
    if (len & 0x80) {
      const n = len & 0x7f;
      if (n === 0 || n > 2) throw new Error("len");
      len = 0;
      for (let i = 0; i < n; i++) {
        need(1);
        len = (len << 8) | der[off++];
      }
    }
    return len;
  };
  try {
    need(2);
    if (der[off++] !== 0x30) return null;
    const seqLen = readLen();
    if (off + seqLen !== der.length) return null;
    const ints: Uint8Array[] = [];
    for (let k = 0; k < 2; k++) {
      need(1);
      if (der[off++] !== 0x02) return null;
      const len = readLen();
      if (len === 0) return null;
      need(len);
      ints.push(der.slice(off, off + len));
      off += len;
    }
    if (off !== der.length) return null;
    const out = new Uint8Array(64);
    for (let k = 0; k < 2; k++) {
      const v = ints[k];
      if (v[0] & 0x80) return null; // 음수 INTEGER — 유효한 ECDSA r/s 가 아님
      let i = 0;
      while (i < v.length - 1 && v[i] === 0) i++;
      const mag = v.subarray(i);
      if (mag.length > 32) return null;
      out.set(mag, k * 32 + (32 - mag.length));
    }
    return out;
  } catch {
    return null;
  }
}

// ── 공개키 캐시 ──────────────────────────────────────────────────────────────
let keyCache: { fetchedAt: number; keys: Map<number, CryptoKey> } | null = null;
let lastAttemptAt = 0;
let inflight: Promise<Map<number, CryptoKey>> | null = null;

export function __resetKeyCacheForTest() {
  keyCache = null;
  lastAttemptAt = 0;
  inflight = null;
}

async function fetchVerifierKeys(fetchImpl: typeof fetch): Promise<Map<number, CryptoKey>> {
  const res = await fetchImpl(VERIFIER_KEYS_URL, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error("keys_http_" + res.status);
  const json = await res.json();
  const imported = new Map<number, CryptoKey>();
  for (const [id, der] of parseVerifierKeysJson(json)) {
    try {
      const key = await crypto.subtle.importKey("spki", der as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      imported.set(id, key);
    } catch { /* 잘못된 키 항목은 건너뛴다 */ }
  }
  if (imported.size === 0) throw new Error("keys_empty");
  return imported;
}

export async function getVerifierKeys(deps: SsvDeps = {}, opts: { refresh?: boolean } = {}): Promise<Map<number, CryptoKey>> {
  const nowMs = (deps.now ?? Date.now)();
  const fetchImpl = deps.fetchImpl ?? fetch;
  if (keyCache && !opts.refresh && nowMs - keyCache.fetchedAt < KEY_CACHE_TTL_MS) return keyCache.keys;
  if (inflight) return inflight;
  if (opts.refresh && keyCache && nowMs - lastAttemptAt < KEY_REFRESH_MIN_MS) return keyCache.keys;
  lastAttemptAt = nowMs;
  inflight = (async () => {
    try {
      const keys = await fetchVerifierKeys(fetchImpl);
      keyCache = { fetchedAt: nowMs, keys };
      return keys;
    } catch (e) {
      if (keyCache) return keyCache.keys; // 만료 캐시라도 있으면 계속 사용
      throw e;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

// ── 검증 ─────────────────────────────────────────────────────────────────────
/** 원본 쿼리스트링에서 "&signature=" 이전 부분을 그대로 잘라낸다(디코딩·재인코딩 금지). */
export function splitRawQuery(rawQuery: string): { message: string; sp: URLSearchParams } | null {
  const idx = rawQuery.indexOf("&signature=");
  if (idx < 0) return null;
  const message = rawQuery.slice(0, idx);
  let sp: URLSearchParams;
  try {
    sp = new URLSearchParams(rawQuery);
  } catch {
    return null;
  }
  if (!(sp.get("signature") ?? "").trim()) return null;
  return { message, sp };
}

/** ad_unit 은 보통 숫자(ID 끝자리)지만, "ca-app-pub-…/1234567890" 전체 형식도 받아 숫자만 남긴다. */
export function normalizeAdUnit(s: string): string {
  const t = s.trim();
  const m = t.match(/^(?:ca-app-pub-[^/]+\/)?(\d+)$/);
  return m ? m[1] : t;
}

export async function verifySsvCallback(rawQuery: string, deps: SsvDeps = {}): Promise<SsvVerifyResult> {
  const parsed = splitRawQuery(rawQuery);
  if (!parsed) return { ok: false, status: 400, detail: "missing_signature" };
  const { message, sp } = parsed;
  const get = (k: string) => (sp.get(k) ?? "").trim();

  const missing = REQUIRED_SSV_PARAMS.filter((k) => !get(k));
  if (missing.length) return { ok: false, status: 400, detail: "missing_" + missing.join(",") };

  const keyIdStr = get("key_id");
  if (!/^\d{1,12}$/.test(keyIdStr)) return { ok: false, status: 400, detail: "key_id" };
  if (!/^\d{1,20}$/.test(get("timestamp"))) return { ok: false, status: 400, detail: "timestamp" };
  if (!/^\d{1,9}$/.test(get("reward_amount"))) return { ok: false, status: 400, detail: "reward_amount" };
  const transactionId = get("transaction_id");
  if (!/^[A-Za-z0-9_.:-]{8,128}$/.test(transactionId)) return { ok: false, status: 400, detail: "transaction_id" };
  const userId = get("user_id");
  if (!isUuid(userId)) return { ok: false, status: 400, detail: "user_id" };
  const keyId = Number(keyIdStr);

  // 서명 디코딩(DER → raw)
  const sigBytes = b64ToBytes(get("signature"));
  if (!sigBytes) return { ok: false, status: 403, detail: "signature_encoding" };
  const rawSig = derEcdsaToRawP1363(sigBytes);
  if (!rawSig) return { ok: false, status: 403, detail: "signature_der" };

  // 공개키 조회(key_id)
  let keys: Map<number, CryptoKey>;
  try {
    keys = await getVerifierKeys(deps);
  } catch {
    return { ok: false, status: 403, detail: "verifier_keys_unavailable" };
  }
  let key = keys.get(keyId);
  if (!key) {
    try {
      keys = await getVerifierKeys(deps, { refresh: true });
    } catch { /* ignore */ }
    key = keys.get(keyId);
  }
  if (!key) return { ok: false, status: 403, detail: "unknown_key_id" };

  // SHA-256 + ECDSA P-256 검증 (메시지 = 원본 쿼리스트링의 서명 이전 부분 그대로)
  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      rawSig as BufferSource,
      new TextEncoder().encode(message),
    );
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, status: 403, detail: "signature_mismatch" };

  // 허용된 보상형 광고 단위 화이트리스트
  const adUnit = normalizeAdUnit(get("ad_unit"));
  const unit = ALLOWED_REWARDED_UNITS[adUnit];
  if (!unit) return { ok: false, status: 403, detail: "ad_unit_not_allowed" };

  return {
    ok: true,
    message,
    params: {
      adUnit,
      unit,
      transactionId,
      userId: userId.toLowerCase(),
      keyId,
      rewardAmount: get("reward_amount"),
      rewardItem: get("reward_item"),
      timestamp: get("timestamp"),
      customData: sp.get("custom_data") ?? undefined,
      adNetwork: sp.get("ad_network") ?? undefined,
    },
  };
}

// ── HTTP 핸들러 (GET /v1/admob/ssv) ──────────────────────────────────────────
function ssvResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function handleAdMobSsv(req: Request, env: Env, deps: SsvDeps = {}): Promise<Response> {
  const qIdx = req.url.indexOf("?");
  const rawQuery = qIdx >= 0 ? req.url.slice(qIdx + 1) : "";
  const v = await verifySsvCallback(rawQuery, deps);
  if (!v.ok) return ssvResponse(v.status, { ok: false, error: v.detail });

  const p = v.params;
  const ev: SsvEventRecord = {
    trans_id: p.transactionId,
    user_id: p.userId,
    game_id: p.unit.gameId,
    placement: p.unit.placement,
    verified: true,
    payload: {
      source: "admob_ssv",
      ad_network: p.adNetwork ?? null,
      ad_unit: p.adUnit,
      reward_amount: p.rewardAmount,
      reward_item: p.rewardItem,
      timestamp: p.timestamp,
      transaction_id: p.transactionId,
      user_id: p.userId,
      custom_data: p.customData ?? null,
      key_id: String(p.keyId),
    },
  };

  try {
    const rec = deps.record
      ? await deps.record(ev)
      : await rpc<{ recorded?: boolean }>(env, "rpc_admob_ssv_record", {
        p_trans_id: ev.trans_id,
        p_user_id: ev.user_id,
        p_game: ev.game_id,
        p_placement: ev.placement,
        p_verified: true,
        p_payload: ev.payload,
      });
    const recorded = !!rec?.recorded;
    // 신규 기록이든 transaction_id 중복(멱등)이든 200 OK — Google 은 200 을 성공으로 본다.
    return ssvResponse(200, {
      ok: true,
      recorded,
      duplicate: !recorded,
      transaction_id: p.transactionId,
      game_id: p.unit.gameId,
    });
  } catch {
    return ssvResponse(500, { ok: false, error: "record_failed" });
  }
}
