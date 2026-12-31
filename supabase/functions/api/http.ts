// ============================================================================
// Edge Function `api` — 공통 HTTP 규약 (v1.3.0 선행 골격 · api v4: 0007 AD_SSV_PENDING 매핑)
//   * 성공: { ok:true, data, server_time, rev? }   오류: { ok:false, error:{ code, message, retry_after } }
//   * 상태 변경 POST/PUT 은 X-Idempotency-Key(UUID) 필수 → RPC(p_idem)로 전달
//   * 요청 본문 ≤ 16KB · JSON 깊이 ≤ 5 · 허용 키 외 400 (설계 3.1/4.4)
//   * v4(0007): AD_SSV_PENDING → HTTP 409 + error.retryable=true · error.retry_after_ms=2000
// ============================================================================

export const APP_VERSION = "1.3.1";

export const ERR_STATUS: Record<string, number> = {
  AUTH_REQUIRED: 401, FORBIDDEN: 403, BANNED: 403, MAINTENANCE: 503, VERSION_UNSUPPORTED: 426, INVALID_INPUT: 400,
  INSUFFICIENT_FUNDS: 409, NOT_OWNED: 403, LIMIT_REACHED: 409, ALREADY_CLAIMED: 409, ALREADY_MIGRATED: 409,
  ALREADY_SETTLED: 409, ALREADY_IMPORTED: 409, CONFLICT_REV: 409, IDEMPOTENCY_CONFLICT: 409, IN_PROGRESS: 409,
  RATE_LIMITED: 429, RECEIPT_INVALID: 422, RECEIPT_PENDING: 202, RECEIPT_ALREADY_USED: 409, NOT_FOUND: 404,
  SHOP_NOT_READY: 409, AD_NOT_READY: 409, AD_SSV_PENDING: 409, LEGACY_WINDOW_CLOSED: 410, MATCH_EXPIRED: 409, NO_SAVE: 409, INTERNAL: 500,
  // 0006 wallet OS split
  INSUFFICIENT_GEMS_ON_PLATFORM: 409, RECEIPT_ALREADY_REFUNDED: 409,
};

export const ERR_MESSAGE: Record<string, string> = {
  AUTH_REQUIRED: "로그인이 필요해요", FORBIDDEN: "권한이 없어요", INVALID_INPUT: "입력이 올바르지 않아요",
  INSUFFICIENT_FUNDS: "보석이 부족해요", NOT_OWNED: "보유하지 않은 카드예요", LIMIT_REACHED: "이미 최대치예요",
  ALREADY_CLAIMED: "이미 받았어요", ALREADY_MIGRATED: "이미 이전된 세이브예요", ALREADY_SETTLED: "이미 정산된 경기예요",
  CONFLICT_REV: "다른 기기에서 먼저 진행됐어요 · 서버 상태를 다시 불러와 주세요", IDEMPOTENCY_CONFLICT: "같은 요청 키로 다른 내용이 왔어요",
  IN_PROGRESS: "같은 요청이 처리 중이에요", RATE_LIMITED: "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요",
  NOT_FOUND: "찾을 수 없어요", SHOP_NOT_READY: "상점은 정식 출시와 함께 열려요", AD_NOT_READY: "광고 보상은 아직 준비 중이에요",
  AD_SSV_PENDING: "광고 보상을 확인하고 있어요. 잠시만 기다려 주세요",
  MATCH_EXPIRED: "경기 시간이 만료됐어요", NO_SAVE: "세이브가 없어요", LEGACY_WINDOW_CLOSED: "계정 이전 기간이 끝났어요",
  ALREADY_IMPORTED: "이미 이전된 계정이에요", MAINTENANCE: "점검 중이에요", VERSION_UNSUPPORTED: "앱을 업데이트해 주세요", INTERNAL: "서버 오류가 났어요",
  INSUFFICIENT_GEMS_ON_PLATFORM: "보석이 부족해요", RECEIPT_ALREADY_REFUNDED: "이미 환불된 결제예요",
};

/** 0007: 재시도 가능한 409 — 응답 error 에 retryable:true · retry_after_ms 를 함께 싣는다 */
export const RETRYABLE_MS: Record<string, number> = { AD_SSV_PENDING: 2000 };

export class ApiError extends Error {
  code: string; detail: string; retryAfter: number;
  /** 0006: 보석 부족 오류의 구조화 필드(available_on_platform · locked_other_platform · notice …) */
  fields?: Record<string, unknown>;
  /** 0006: ERR_MESSAGE 보다 우선하는 사용자용 메시지 */
  messageOverride?: string;
  constructor(code: string, detail = "", retryAfter = 0) { super(code + (detail ? ":" + detail : "")); this.code = code; this.detail = detail; this.retryAfter = retryAfter; }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID_RE.test(s);

export const jsonHeaders = (extra: Record<string, string> = {}) => ({
  "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Idempotency-Key,X-App-Version,X-Platform",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS", ...extra,
});

export function ok(data: unknown, rev?: number): Response {
  const body: Record<string, unknown> = { ok: true, data, server_time: new Date().toISOString() };
  if (rev !== undefined) body.rev = rev;
  return new Response(JSON.stringify(body), { status: 200, headers: jsonHeaders() });
}

export function fail(e: unknown): Response {
  let err: ApiError;
  if (e instanceof ApiError) err = e;
  else {
    const msg = (e as Error)?.message ?? String(e);
    const [code, ...rest] = msg.split(":");
    err = ERR_STATUS[code] ? new ApiError(code, rest.join(":"), code === "RATE_LIMITED" ? Number(rest[0]) || 1 : 0) : new ApiError("INTERNAL", msg);
  }
  const status = ERR_STATUS[err.code] ?? 500;
  const headers = jsonHeaders(err.code === "RATE_LIMITED" && err.retryAfter ? { "Retry-After": String(err.retryAfter) } : {});
  const fields = err.fields ? { fields: err.fields } : {};
  const retryableMs = RETRYABLE_MS[err.code] ?? 0;
  const retryFields = retryableMs > 0 ? { retryable: true, retry_after_ms: retryableMs } : {};
  return new Response(JSON.stringify({ ok: false, error: { code: err.code, message: err.messageOverride ?? ERR_MESSAGE[err.code] ?? "요청을 처리하지 못했어요", detail: err.detail || undefined, retry_after: err.retryAfter || 0, ...retryFields, ...fields } }), { status, headers });
}

/** 본문 크기(≤16KB)·깊이(≤5) 검사 후 JSON 파싱. 허용 키 화이트리스트는 각 라우트에서. */
export async function readJson(req: Request, allowedKeys: string[] | null = null): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 16 * 1024) throw new ApiError("INVALID_INPUT", "body_too_large");
  let body: unknown = {};
  if (text) { try { body = JSON.parse(text); } catch { throw new ApiError("INVALID_INPUT", "json"); } }
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new ApiError("INVALID_INPUT", "body");
  const depth = (v: unknown, d = 0): number => d > 5 ? d : (v && typeof v === "object" ? Math.max(0, ...Object.values(v as object).map((x) => depth(x, d + 1))) : d);
  if (depth(body) > 5) throw new ApiError("INVALID_INPUT", "too_deep");
  if (allowedKeys) for (const k of Object.keys(body as object)) if (!allowedKeys.includes(k)) throw new ApiError("INVALID_INPUT", "unknown_field:" + k);
  // 요청 본문의 user_id 는 받지 않는다(설계 3.1) — JWT sub 만 신뢰
  if ("user_id" in (body as object) || "uid" in (body as object)) throw new ApiError("INVALID_INPUT", "user_id_forbidden");
  return body as Record<string, unknown>;
}

/** 상태 변경 요청의 X-Idempotency-Key(UUID) 필수 검사 */
export function requireIdem(req: Request): string {
  const k = req.headers.get("x-idempotency-key");
  if (!isUuid(k)) throw new ApiError("INVALID_INPUT", "missing_idempotency_key");
  return k;
}
