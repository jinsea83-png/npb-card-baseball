// ============================================================================
// Edge Function `api` — 인증 (Supabase Auth)
//   * 클라 JWT  : Authorization: Bearer <access JWT> → Supabase Auth /auth/v1/user 로 서명·만료 검증(sub만 사용)
//   * 익명(게스트) : signInAnonymously = POST /auth/v1/signup {} (Supabase anonymous sign-in)
//   * 이메일 OTP : POST /auth/v1/otp {email} → verifyOtp POST /auth/v1/verify {type:'email', email, token}
//   * Google     : 클라가 Google ID 토큰 → POST /auth/v1/token?grant_type=id_token {provider:'google', id_token}
//   계정 연동(게스트 → 이메일/Google)은 Auth 결과의 sub 로 public.rpc_account_link_npb 를 호출해 마무리한다.
//   ⚠ 실제 발송·OAuth 왕복은 이 환경에서 미검증(로컬 Mock 으로 계약만 검증).
// ============================================================================
import { ApiError } from "./http.ts";

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

export interface AuthUser { id: string; is_anonymous?: boolean; email?: string; provider?: string }

async function authFetch(env: Env, path: string, init: RequestInit & { token?: string } = {}) {
  const headers: Record<string, string> = {
    apikey: init.token ? env.SUPABASE_ANON_KEY : env.SUPABASE_SERVICE_ROLE_KEY,
    "Content-Type": "application/json",
  };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  if (!init.token) headers.Authorization = `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`;
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  const json = await res.json().catch(() => ({}));
  return { res, json };
}

/** Bearer JWT → 검증된 사용자(sub). 실패 시 AUTH_REQUIRED */
export async function verifyUser(req: Request, env: Env): Promise<AuthUser | null> {
  const h = req.headers.get("authorization") ?? "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (!token) return null;
  const { res, json } = await authFetch(env, "/user", { method: "GET", token });
  if (!res.ok || !json?.id) return null;
  return { id: json.id, is_anonymous: json.is_anonymous ?? false, email: json.email ?? undefined };
}

export async function signInAnonymously(env: Env) {
  return authFetch(env, "/signup", { method: "POST", body: "{}" });
}
export async function requestEmailOtp(env: Env, email: string) {
  return authFetch(env, "/otp", { method: "POST", body: JSON.stringify({ email, create_user: true }) });
}
export async function verifyEmailOtp(env: Env, email: string, token: string) {
  return authFetch(env, "/verify", { method: "POST", body: JSON.stringify({ type: "email", email, token }) });
}
export async function signInWithGoogleIdToken(env: Env, idToken: string) {
  return authFetch(env, "/token?grant_type=id_token", { method: "POST", body: JSON.stringify({ provider: "google", id_token: idToken }) });
}
export function sessionOf(json: Record<string, unknown>) {
  // Supabase 응답: { access_token, refresh_token, user:{ id, is_anonymous, email, ... } } 또는 { session:{...}, user:{...} }
  const s = (json.session as Record<string, unknown>) ?? json;
  const u = (json.user as Record<string, unknown>) ?? (s.user as Record<string, unknown>) ?? {};
  if (!s.access_token) throw new ApiError("AUTH_REQUIRED");
  return { access_token: s.access_token as string, refresh_token: (s.refresh_token as string) ?? "", user: { id: String(u.id), is_anonymous: !!u.is_anonymous, email: u.email as string | undefined } };
}
export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const maskEmail = (e: string) => { const [a, b] = e.split("@"); return `${a ? a[0] : ""}***@${b ?? ""}`; };
