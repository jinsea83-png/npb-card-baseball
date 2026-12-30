// Edge Function `api` — Deno entry (Supabase: supabase functions deploy api)
//   SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY 는 Supabase Edge 시크릿으로만 주입한다(저장소·APK 금지).
import { handle } from "./routes.ts";
import type { Env } from "./auth.ts";

const env: Env = {
  SUPABASE_URL: Deno.env.get("SUPABASE_URL") ?? "",
  SUPABASE_ANON_KEY: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
};

Deno.serve((req) => {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return new Response(JSON.stringify({ ok: false, error: { code: "INTERNAL", message: "환경변수 미설정", retry_after: 0 } }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
  return handle(req, env);
});
