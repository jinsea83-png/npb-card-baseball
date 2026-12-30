// ============================================================================
// Edge Function `api` — Postgres RPC 호출 (PostgREST · service_role)
//   * Edge 는 상태를 직접 쓰지 않는다. 모든 변경은 public.rpc_* (SECURITY DEFINER) 한 함수 안에서.
//   * p_uid 는 JWT sub 만 넣는다.
// ============================================================================
import { ApiError } from "./http.ts";
import type { Env } from "./auth.ts";

export async function rpc<T = Record<string, unknown>>(env: Env, fn: string, args: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* text */ }
  if (!res.ok) {
    const msg = (json as { message?: string })?.message ?? text ?? `HTTP ${res.status}`;
    const [code, ...rest] = String(msg).split(":");
    if (code && /^[A-Z_]+$/.test(code)) throw new ApiError(code, rest.join(":"), code === "RATE_LIMITED" ? Number(rest[0]) || 1 : 0);
    throw new ApiError("INTERNAL", String(msg));
  }
  return json as T;
}

/** notices_remote_config 읽기 (config·kill switch·maintenance) */
export async function readConfig(env: Env, game = "npb"): Promise<Record<string, unknown>> {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/notices_remote_config?select=key,value,is_active,version&or=(game_id.eq.${game},game_id.eq.common)&is_active=eq.true`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
  });
  const rows = (await res.json().catch(() => [])) as Array<{ key: string; value: unknown; version: number }>;
  const cfg: Record<string, unknown> = {};
  for (const r of rows) cfg[r.key] = r.value;
  return cfg;
}
