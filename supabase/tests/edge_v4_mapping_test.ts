// Deno unit test for Edge api v4 — 0007 AD_SSV_PENDING → HTTP 409 (+retryable/retry_after_ms) mapping.
// Run: /workspace/scratch/deno-bin/deno test supabase/tests/edge_v4_mapping_test.ts
import { ApiError, ERR_MESSAGE, ERR_STATUS, RETRYABLE_MS, fail } from "../functions/api/http.ts";

function assert(c: boolean, m: string) { if (!c) throw new Error("ASSERT: " + m); }

Deno.test("v4: ERR_STATUS/RETRYABLE_MS constants", () => {
  assert(ERR_STATUS.AD_SSV_PENDING === 409, "AD_SSV_PENDING status 409");
  assert(RETRYABLE_MS.AD_SSV_PENDING === 2000, "retry 2000");
  assert(typeof ERR_MESSAGE.AD_SSV_PENDING === "string" && ERR_MESSAGE.AD_SSV_PENDING.length > 0, "message set");
  assert(Object.keys(RETRYABLE_MS).length === 1, "only AD_SSV_PENDING retryable");
});

Deno.test("v4: fail(ApiError AD_SSV_PENDING) → 409 + retryable:true + retry_after_ms:2000", async () => {
  const r = fail(new ApiError("AD_SSV_PENDING"));
  assert(r.status === 409, "status 409 got " + r.status);
  const j = await r.json();
  assert(j.ok === false, "ok false");
  assert(j.error.code === "AD_SSV_PENDING", "code");
  assert(j.error.retryable === true, "retryable true");
  assert(j.error.retry_after_ms === 2000, "retry_after_ms 2000");
  assert(j.error.message === ERR_MESSAGE.AD_SSV_PENDING, "message");
  assert(j.error.retry_after === 0, "retry_after legacy field kept 0");
});

Deno.test("v4: fail(Error 'AD_SSV_PENDING') (PostgREST message path) → same 409 mapping", async () => {
  const r = fail(new Error("AD_SSV_PENDING"));
  assert(r.status === 409, "status 409 got " + r.status);
  const j = await r.json();
  assert(j.error.code === "AD_SSV_PENDING" && j.error.retryable === true && j.error.retry_after_ms === 2000, "mapped");
});

Deno.test("v4: other codes unchanged (no retryable field added)", async () => {
  const cases: Array<[unknown, number, string]> = [
    [new ApiError("AD_NOT_READY"), 409, "AD_NOT_READY"],
    [new ApiError("LIMIT_REACHED", "ad_daily"), 409, "LIMIT_REACHED"],
    [new ApiError("RECEIPT_INVALID", "ssv"), 422, "RECEIPT_INVALID"],
    [new ApiError("RATE_LIMITED", "60", 60), 429, "RATE_LIMITED"],
    [new ApiError("CONFLICT_REV"), 409, "CONFLICT_REV"],
  ];
  for (const [e, st, code] of cases) {
    const r = fail(e);
    assert(r.status === st, code + " status " + r.status);
    const j = await r.json();
    assert(j.error.code === code, code + " code");
    assert(!("retryable" in j.error), code + " no retryable");
    assert(!("retry_after_ms" in j.error), code + " no retry_after_ms");
  }
  const rl = fail(new ApiError("RATE_LIMITED", "60", 60));
  assert(rl.headers.get("Retry-After") === "60", "Retry-After header kept");
});

Deno.test("v4: 0006 fields / messageOverride preserved", async () => {
  const e = new ApiError("INSUFFICIENT_GEMS_ON_PLATFORM", "platform=android");
  e.fields = { available_on_platform: 0, locked_other_platform: 100 };
  e.messageOverride = "보석이 부족해요 (Android)";
  const r = fail(e);
  const j = await r.json();
  assert(r.status === 409, "status");
  assert(j.error.message === "보석이 부족해요 (Android)", "messageOverride");
  assert(j.error.fields.locked_other_platform === 100, "fields");
  assert(!("retryable" in j.error), "no retryable");
});
