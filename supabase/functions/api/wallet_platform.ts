// =============================================================================
// edge/wallet_platform.ts — X-Platform 헤더 검증·정규화 · 보석 버킷/오류 유틸
//   대상: Supabase Edge Function(`api`) · Deno / Node(TypeScript strip-types) 호환.
//   SQL 측 대응: private.normalize_platform / private.ledger_platform /
//                private.gems_paid_bucket / private.gems_insufficient_detail (0006 PART A)
//
//   규약
//     · X-Platform 헤더 값: 'android' | 'ios' (대소문자·공백 무시)
//     · 누락 · 'web' · 'unknown' · 그 외 값 → 'web' (무료 보석만 사용하는 안전 기본값)
//     · 'server' 는 원장 감사 컬럼 전용(요청 문맥 없음). 클라이언트 헤더로는 절대 만들지 않는다.
//
//   ── 보석 소비 순서 (유료 먼저 소비 · 최종 확정) ──────────────────────────────
//     1순위  현재 접속 OS(X-Platform) 의 유료 보석 (android → gems_paid_android, ios → gems_paid_ios)
//     2순위  부족분만 무료 공용 보석 (gems_free)
//     절대 원칙  반대 OS 유료 보석은 절대 차감하지 않는다(잔액 유지 · 안내만)
//     X-Platform 미지정/web/unknown → 유료 버킷을 건드리지 않고 gems_free 만 차감
//   이 파일은 헤더 정규화와 오류 문구만 담당하고, 실제 차감 순서는 SQL
//   private.ledger_post(0006)가 단일 관문으로 강제한다.
// =============================================================================

export type ClientPlatform = 'android' | 'ios' | 'web';
export type LedgerPlatform = ClientPlatform | 'server';
export type PaidBucket = 'gems_paid_android' | 'gems_paid_ios';
export type PurchaseProvider = 'google_play' | 'app_store';

export const PLATFORM_HEADER = 'x-platform';
export const GEMS_FREE = 'gems_free';
export const GEMS_PAID_ANDROID = 'gems_paid_android';
export const GEMS_PAID_IOS = 'gems_paid_ios';

/** 보석 부족 오류 코드(0006 최종). 상세는 detail = 'platform=...,required=...,...' */
export const INSUFFICIENT_GEMS_ON_PLATFORM = 'INSUFFICIENT_GEMS_ON_PLATFORM';
/** 구 코드(호환 참조용) */
export const LEGACY_INSUFFICIENT_FUNDS = 'INSUFFICIENT_FUNDS';
export const LEGACY_INSUFFICIENT_GEMS = 'INSUFFICIENT_GEMS';

/** X-Platform 값을 클라이언트 플랫폼으로 정규화한다. 알 수 없는 값·누락은 'web'. */
export function normalizePlatform(raw: unknown): ClientPlatform {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'android' || v === 'ios') return v;
  return 'web';
}

/** 원장 platform 컬럼 값. 요청 문맥이 없으면 'server' (SQL private.ledger_platform 과 동일). */
export function ledgerPlatform(raw: unknown): LedgerPlatform {
  const v = String(raw ?? '').trim();
  if (v === '') return 'server';
  return normalizePlatform(v);
}

/** 요청 헤더에서 클라이언트 플랫폼을 읽는다. (Request / Headers 어느 쪽도 받는다) */
export function platformFromRequest(req: { headers: { get(name: string): string | null } } | { get(name: string): string | null }): ClientPlatform {
  const h = 'headers' in req ? req.headers : req;
  return normalizePlatform(h.get(PLATFORM_HEADER));
}

/** 플랫폼(정규화 전 값 가능) 기준으로 사용할 수 있는 유료 버킷. web 이면 null(유료 사용 불가). */
export function paidBucketFor(raw: unknown): PaidBucket | null {
  const p = normalizePlatform(raw);
  if (p === 'android') return GEMS_PAID_ANDROID;
  if (p === 'ios') return GEMS_PAID_IOS;
  return null;
}

/** 반대 OS 이름 (안내 문구용). web 이면 null. */
export function otherPlatform(raw: unknown): 'ios' | 'android' | null {
  const p = normalizePlatform(raw);
  if (p === 'android') return 'ios';
  if (p === 'ios') return 'android';
  return null;
}

/** provider → 클라이언트 플랫폼(유료 버킷 OS) */
export function providerPlatform(provider: unknown): 'android' | 'ios' | null {
  const v = String(provider ?? '').trim().toLowerCase();
  if (v === 'google_play') return 'android';
  if (v === 'app_store') return 'ios';
  return null;
}

export function providerBucket(provider: unknown): PaidBucket | null {
  const p = providerPlatform(provider);
  return p === null ? null : paidBucketFor(p);
}

// ── 부족 오류 상세 ───────────────────────────────────────────────────────────
// SQL(0006)은 다음 예외 메시지를 던진다:
//   INSUFFICIENT_GEMS_ON_PLATFORM:platform=android,required=540,available_on_platform=380,paid_current=300,free=80,locked_other_platform=760
// Edge errors.mapPgError 는 첫 ':' 앞을 code, 나머지를 detail 로 자른다 →
//   code   = 'INSUFFICIENT_GEMS_ON_PLATFORM'
//   detail = 'platform=android,required=540,...'
// (초기 초안의 'INSUFFICIENT_FUNDS:gems:...' 형태도 파서가 함께 받아 준다 — 하위 호환)
export interface InsufficientGemsDetail {
  platform: ClientPlatform;
  required: number;
  available_on_platform: number;
  paid_current: number;
  free: number;
  locked_other_platform: number;
}

const isInsufficientGemsError = (code: unknown): boolean => {
  const c = String(code ?? '').trim();
  return c === INSUFFICIENT_GEMS_ON_PLATFORM || c === LEGACY_INSUFFICIENT_GEMS;
};

/** detail 문자열이 보석 부족 상세인지 판별하고 파싱한다. 아니면 null. */
export function parseInsufficientGemsDetail(detail: unknown, code?: unknown): InsufficientGemsDetail | null {
  if (typeof detail !== 'string') return null;
  let d = detail.trim();
  if (d.startsWith('gems:')) d = d.slice('gems:'.length);
  else if (!/^platform=/.test(d)) {
    // detail 이 'gems' 뿐이면(구 예외) 수치 없음 → null. 코드가 구 코드면 호출측이 rpc_wallet_get 등으로 보충.
    if (!(code !== undefined && isInsufficientGemsError(code))) return null;
    if (!d.includes('=')) return null;
  }
  const fields: Record<string, string> = {};
  for (const part of d.split(',')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    fields[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  if (!('required' in fields) && !('available_on_platform' in fields)) return null;
  const num = (k: string) => {
    const n = Number(fields[k]);
    return Number.isFinite(n) ? n : 0;
  };
  return {
    platform: normalizePlatform(fields['platform']),
    required: num('required'),
    available_on_platform: num('available_on_platform'),
    paid_current: num('paid_current'),
    free: num('free'),
    locked_other_platform: num('locked_other_platform'),
  };
}

/** 반대 OS 유료 보석 안내 문구 (한국어) */
export function otherPlatformNotice(platform: unknown, lockedCount: number): string | null {
  const other = otherPlatform(platform);
  if (!other || !(lockedCount > 0)) return null;
  const label = other === 'ios' ? 'iOS' : 'Android';
  return `${label}에서 구매한 유료 보석 ${lockedCount}개는 ${label}에서만 사용할 수 있어요.`;
}

/** 보석 부족 오류의 사용자용 메시지 (기본 한국어 · 유료 먼저 소비 기준 안내) */
export function insufficientGemsMessage(d: InsufficientGemsDetail): string {
  const base = `보석이 부족해요. 이 기기에서 사용할 수 있는 보석은 ${d.available_on_platform}개(유료 ${d.paid_current} + 무료 ${d.free})이고, 필요한 보석은 ${d.required}개예요.`;
  const notice = otherPlatformNotice(d.platform, d.locked_other_platform);
  return notice ? `${base} ${notice}` : base;
}

/** API 오류 응답에 실어 보낼 구조화 필드 (available_on_platform / locked_other_platform 등) */
export function insufficientGemsFields(d: InsufficientGemsDetail): Record<string, unknown> {
  return {
    reason: 'gems',
    platform: d.platform,
    required: d.required,
    available_on_platform: d.available_on_platform,
    paid_current: d.paid_current,
    free: d.free,
    locked_other_platform: d.locked_other_platform,
    notice: otherPlatformNotice(d.platform, d.locked_other_platform),
  };
}

/**
 * 기존 호출부 호환: 구버전 클라이언트/어댑터(v1.3.2 이하, 구 S2 apiClient)는
 * INSUFFICIENT_FUNDS:gems 코드만 알고 있다 → 그런 클라이언트에는 구 코드로 내려주고
 * 같은 필드(available_on_platform 등)를 본문에 함께 싣는다. 신버전은 새 코드 그대로.
 *   legacy === true  (앱 버전 < 1.3.3 또는 헤더 X-Legacy-Error-Codes: 1) → { code:'INSUFFICIENT_FUNDS', detail:'gems' }
 *   legacy === false → { code:'INSUFFICIENT_GEMS_ON_PLATFORM', detail:'platform=...' }
 */
export function mapInsufficientGemsCode(detail: InsufficientGemsDetail, legacy: boolean): { code: string; detail: string } {
  if (legacy) return { code: LEGACY_INSUFFICIENT_FUNDS, detail: 'gems' };
  return {
    code: INSUFFICIENT_GEMS_ON_PLATFORM,
    detail: `platform=${detail.platform},required=${detail.required},available_on_platform=${detail.available_on_platform},paid_current=${detail.paid_current},free=${detail.free},locked_other_platform=${detail.locked_other_platform}`,
  };
}

/** 앱 버전 문자열 비교(예: '1.3.2' < '1.3.3') — legacy 오류 코드 대상 판별에 사용 */
export function isLegacyErrorClient(appVersion: unknown, minNew = '1.3.3'): boolean {
  const parse = (s: unknown) => String(s ?? '').split('.').map((x) => parseInt(x, 10) || 0);
  const a = parse(appVersion);
  const b = parse(minNew);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y;
  }
  return false;
}
