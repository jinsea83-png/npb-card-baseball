// ============================================================================
// AdMob SSV 검증 단위 테스트 (Deno 2 · 외부 의존성 없음)
//   실행:  deno test --allow-net --allow-env --allow-read supabase/tests/admob_ssv_test.ts
//
//   임시 P-256 키쌍으로 실제 AdMob 형식(DER ECDSA · base64url · key_id)의 서명 쿼리를 만들어
//   실제 검증 함수(verifySsvCallback / handleAdMobSsv / routes.handle)를 통과시킨다.
// ============================================================================
import {
  ALLOWED_REWARDED_UNITS,
  derEcdsaToRawP1363,
  getVerifierKeys,
  handleAdMobSsv,
  KEY_CACHE_TTL_MS,
  parseVerifierKeysJson,
  verifySsvCallback,
  __resetKeyCacheForTest,
  type SsvEventRecord,
} from "../functions/api/admob_ssv.ts";
import { handle } from "../functions/api/routes.ts";
import type { Env } from "../functions/api/auth.ts";

const enc = new TextEncoder();

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error("ASSERT FAILED: " + msg);
}
function eq<T>(a: T, b: T, msg: string) {
  if (a !== b) throw new Error(`ASSERT FAILED: ${msg} — got ${JSON.stringify(a)} expected ${JSON.stringify(b)}`);
}

function concat(...arrs: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrs) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}

/** raw r||s(64B) → DER SEQUENCE{INTEGER r, INTEGER s} */
function rawToDer(raw: Uint8Array): Uint8Array {
  const int = (v: Uint8Array) => {
    let i = 0;
    while (i < v.length - 1 && v[i] === 0) i++;
    let t = v.subarray(i);
    if (t[0] & 0x80) t = concat(new Uint8Array([0]), t);
    const body = concat(new Uint8Array([0x02, t.length]), t);
    return body;
  };
  const body = concat(int(raw.subarray(0, 32)), int(raw.subarray(32)));
  assert(body.length < 128, "DER length < 128");
  return concat(new Uint8Array([0x30, body.length]), body);
}

function b64std(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function b64url(bytes: Uint8Array): string {
  return b64std(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function makeKeyPair(keyId: number) {
  const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey));
  const b64 = b64std(spki);
  const pem = `-----BEGIN PUBLIC KEY-----\n${b64.match(/.{1,64}/g)!.join("\n")}\n-----END PUBLIC KEY-----`;
  return { keyId, kp, spki, b64, pem, entry: { keyId, pem, base64: b64 } };
}

type Signed = { query: string; message: string; params: Record<string, string> };

async function signQuery(kp: CryptoKeyPair, keyId: number, params: Record<string, string>): Promise<Signed> {
  const ordered = Object.keys(params).sort(); // Google 은 알파벳 순으로 보낸다
  const message = ordered.map((k) => `${k}=${encodeURIComponent(params[k])}`).join("&");
  const sigRaw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, kp.privateKey, enc.encode(message)));
  const sig = b64url(rawToDer(sigRaw));
  return { query: `${message}&signature=${sig}&key_id=${keyId}`, message, params };
}

const NPB_UNIT = "6996036495"; // 《스타디움 나이트》 npb_rewarded_main
const DB_UNIT = "5619375646"; // 《던전 블레이즈》 db_rewarded_stamina
const TEST_UID = "3f1c9a52-7c1e-4a0e-9f6d-2b8e1c4d5a60";
const TEST_UID_2 = "a1b2c3d4-e5f6-4789-8abc-def012345678";

function baseParams(over: Record<string, string> = {}): Record<string, string> {
  return {
    ad_network: "5450213213286189855",
    ad_unit: NPB_UNIT,
    reward_amount: "1",
    reward_item: "Gems",
    timestamp: "1767150000000",
    transaction_id: "18fa792de1bca816048293fc71035638",
    user_id: TEST_UID,
    ...over,
  };
}

function keysFetcher(keysJson: unknown) {
  const counter = { n: 0 };
  const fetchImpl = (async () => {
    counter.n++;
    return new Response(JSON.stringify(keysJson), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fetchImpl, counter };
}

// ── 1. DER 변환 ──────────────────────────────────────────────────────────────
Deno.test("DER ECDSA → raw P1363 왕복 변환 (leading zero 포함)", () => {
  // r 첫 바이트가 0x80 이상 → DER INTEGER 에 0x00 패딩이 붙는 경우
  const raw = new Uint8Array(64);
  raw[0] = 0x80;
  raw[31] = 0x7f;
  raw[32] = 0xff; // s 도 high bit
  raw[63] = 0x01;
  const der = rawToDer(raw);
  eq(der[0], 0x30, "SEQUENCE");
  eq(der[1], der.length - 2, "length");
  const back = derEcdsaToRawP1363(der);
  assert(back, "convert ok");
  eq(Array.from(back!).join(","), Array.from(raw).join(","), "roundtrip");
  // 잘못된 DER → null
  eq(derEcdsaToRawP1363(new Uint8Array([0x31, 0x00])), null, "not SEQUENCE");
  eq(derEcdsaToRawP1363(new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x01])), null, "single INTEGER");
  eq(derEcdsaToRawP1363(der.slice(0, der.length - 1)), null, "truncated");
});

Deno.test("공개키 JSON 파싱 (base64 필드 · pem 필드)", async () => {
  const k = await makeKeyPair(3335741209);
  const fromBase64 = parseVerifierKeysJson({ keys: [k.entry] });
  assert(fromBase64.get(3335741209), "base64 field");
  const fromPem = parseVerifierKeysJson({ keys: [{ keyId: 3335741209, pem: k.pem }] });
  const der = fromPem.get(3335741209);
  assert(der, "pem field");
  eq(der!.length, k.spki.length, "pem der length");
  const imported = await crypto.subtle.importKey("spki", der as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert(imported, "import spki");
});

// ── 2. 정상 검증 ─────────────────────────────────────────────────────────────
Deno.test("서명 검증 통과 — npb 보상형 광고 단위", async () => {
  __resetKeyCacheForTest();
  const k = await makeKeyPair(3335741209);
  const { fetchImpl, counter } = keysFetcher({ keys: [k.entry] });
  const s = await signQuery(k.kp, k.keyId, baseParams());
  const r = await verifySsvCallback(s.query, { fetchImpl });
  assert(r.ok, "verify ok: " + JSON.stringify(r));
  eq(r.params.adUnit, NPB_UNIT, "ad_unit");
  eq(r.params.unit.gameId, "npb", "game_id");
  eq(r.params.unit.placement, "rewarded_main", "placement");
  eq(r.params.userId, TEST_UID, "user_id");
  eq(r.params.transactionId, "18fa792de1bca816048293fc71035638", "transaction_id");
  eq(r.message, s.message, "message = raw before &signature=");
  eq(counter.n, 1, "keys fetched once");
  // 캐시: 두 번째 검증은 공개키를 다시 받지 않는다
  const r2 = await verifySsvCallback(s.query, { fetchImpl });
  assert(r2.ok, "second verify ok");
  eq(counter.n, 1, "keys served from cache");
});

Deno.test("서명 검증 통과 — 던전 블레이즈 보상형 · ad_unit 전체 형식 · custom_data 포함", async () => {
  __resetKeyCacheForTest();
  const k = await makeKeyPair(3335741209);
  const { fetchImpl } = keysFetcher({ keys: [k.entry] });
  const p = baseParams({
    ad_unit: "ca-app-pub-3736330351683946/" + DB_UNIT,
    reward_amount: "1",
    reward_item: "Stamina",
    transaction_id: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
    custom_data: "placement=rewarded_stamina",
    user_id: TEST_UID_2,
  });
  const s = await signQuery(k.kp, k.keyId, p);
  const r = await verifySsvCallback(s.query, { fetchImpl });
  assert(r.ok, "verify ok: " + JSON.stringify(r));
  eq(r.params.adUnit, DB_UNIT, "ad_unit normalized");
  eq(r.params.unit.gameId, "db", "game_id");
  eq(r.params.customData, "placement=rewarded_stamina", "custom_data decoded");
});

// ── 3. 변조 · 오류 ───────────────────────────────────────────────────────────
Deno.test("변조 → 403 signature_mismatch", async () => {
  __resetKeyCacheForTest();
  const k = await makeKeyPair(3335741209);
  const { fetchImpl } = keysFetcher({ keys: [k.entry] });
  const s = await signQuery(k.kp, k.keyId, baseParams());
  // 서명 후 reward_amount 를 바꿔치기
  const tampered1 = s.query.replace("reward_amount=1", "reward_amount=999");
  const r1 = await verifySsvCallback(tampered1, { fetchImpl });
  assert(!r1.ok, "tampered reward_amount rejected");
  eq(r1.status, 403, "status 403");
  eq(r1.detail, "signature_mismatch", "detail");
  // 서명 후 user_id 를 다른 사용자로 바꿔치기
  const tampered2 = s.query.replace(TEST_UID, TEST_UID_2);
  const r2 = await verifySsvCallback(tampered2, { fetchImpl });
  assert(!r2.ok, "tampered user_id rejected");
  eq(r2.status, 403, "status 403");
  eq(r2.detail, "signature_mismatch", "detail");
  // 서명을 다른 키쌍의 서명으로 교체
  const other = await makeKeyPair(3335741209);
  const sOther = await signQuery(other.kp, other.keyId, baseParams());
  const r3 = await verifySsvCallback(sOther.query, { fetchImpl });
  assert(!r3.ok, "wrong key rejected");
  eq(r3.status, 403, "status 403");
  eq(r3.detail, "signature_mismatch", "detail");
});

Deno.test("가짜 서명(임의 문자열) → 403", async () => {
  __resetKeyCacheForTest();
  const k = await makeKeyPair(3335741209);
  const { fetchImpl } = keysFetcher({ keys: [k.entry] });
  const s = await signQuery(k.kp, k.keyId, baseParams());
  const fake = s.query.replace(/signature=[^&]+/, "signature=MEUCIQDfakefakefakefakefakefakefakefakefakefakefakefake");
  const r = await verifySsvCallback(fake, { fetchImpl });
  assert(!r.ok, "fake signature rejected");
  eq(r.status, 403, "status 403");
  assert(["signature_encoding", "signature_der", "signature_mismatch"].includes(r.detail), "detail " + r.detail);
});

Deno.test("모르는 key_id → 403 unknown_key_id", async () => {
  __resetKeyCacheForTest();
  const k = await makeKeyPair(3335741209);
  const other = await makeKeyPair(999999999);
  const { fetchImpl } = keysFetcher({ keys: [k.entry] });
  const s = await signQuery(other.kp, 999999999, baseParams());
  const r = await verifySsvCallback(s.query, { fetchImpl });
  assert(!r.ok, "unknown key_id rejected");
  eq(r.status, 403, "status 403");
  eq(r.detail, "unknown_key_id", "detail");
});

Deno.test("키 교체(rotation) — 모르는 key_id 면 캐시를 1회 갱신해 새 키로 통과", async () => {
  __resetKeyCacheForTest();
  let now = 1_000_000_000_000;
  const kOld = await makeKeyPair(1111111111);
  const kNew = await makeKeyPair(2222222222);
  let phase = 0;
  const fetchImpl = (async () => {
    phase++;
    const keys = phase === 1 ? [kOld.entry] : [kOld.entry, kNew.entry];
    return new Response(JSON.stringify({ keys }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  // 1) 옛 키로 검증 → 캐시 적재
  const sOld = await signQuery(kOld.kp, kOld.keyId, baseParams());
  const r1 = await verifySsvCallback(sOld.query, { fetchImpl, now: () => now });
  assert(r1.ok, "old key ok");
  eq(phase, 1, "first fetch");
  // 2) 새 키로 서명된 콜백 — 캐시에 없는 key_id → 강제 갱신
  now += 61_000; // 최소 갱신 간격 경과
  const sNew = await signQuery(kNew.kp, kNew.keyId, baseParams({ transaction_id: "ffffffffffffffffffffffffffffffff" }));
  const r2 = await verifySsvCallback(sNew.query, { fetchImpl, now: () => now });
  assert(r2.ok, "rotated key ok: " + JSON.stringify(r2));
  eq(phase, 2, "refresh fetched");
  // 3) TTL(12h) 경과 → 만료 후 재조회
  now += KEY_CACHE_TTL_MS + 1;
  await getVerifierKeys({ fetchImpl, now: () => now });
  eq(phase, 3, "ttl refresh");
});

Deno.test("필수 파라미터 누락 → 400", async () => {
  __resetKeyCacheForTest();
  const k = await makeKeyPair(3335741209);
  const { fetchImpl } = keysFetcher({ keys: [k.entry] });
  for (const drop of ["ad_unit", "transaction_id", "user_id", "reward_amount", "reward_item", "timestamp"]) {
    const p = baseParams();
    delete p[drop];
    const s = await signQuery(k.kp, k.keyId, p);
    const r = await verifySsvCallback(s.query, { fetchImpl });
    assert(!r.ok, "missing " + drop);
    eq(r.status, 400, "status 400 for missing " + drop);
    eq(r.detail, "missing_" + drop, "detail " + drop);
  }
  // signature 자체가 없음
  const s = await signQuery(k.kp, k.keyId, baseParams());
  const noSig = s.query.split("&signature=")[0];
  const r = await verifySsvCallback(noSig, { fetchImpl });
  assert(!r.ok, "no signature");
  eq(r.status, 400, "status 400");
  // user_id 가 uuid 가 아님
  const s2 = await signQuery(k.kp, k.keyId, baseParams({ user_id: "not-a-uuid" }));
  const r2 = await verifySsvCallback(s2.query, { fetchImpl });
  assert(!r2.ok, "bad user_id");
  eq(r2.status, 400, "status 400");
  eq(r2.detail, "user_id", "detail");
});

Deno.test("허용 외 ad_unit → 서명은 유효하지만 403 ad_unit_not_allowed", async () => {
  __resetKeyCacheForTest();
  const k = await makeKeyPair(3335741209);
  const { fetchImpl } = keysFetcher({ keys: [k.entry] });
  // 전면 광고 단위(보상형 아님) · 임의 단위
  for (const unit of ["5682954823", "2651119885", "1234567890"]) {
    const s = await signQuery(k.kp, k.keyId, baseParams({ ad_unit: unit }));
    const r = await verifySsvCallback(s.query, { fetchImpl });
    assert(!r.ok, "unit " + unit + " rejected");
    eq(r.status, 403, "status 403");
    eq(r.detail, "ad_unit_not_allowed", "detail");
  }
  eq(Object.keys(ALLOWED_REWARDED_UNITS).sort().join(","), [DB_UNIT, NPB_UNIT].sort().join(","), "whitelist = 야구·던블 보상형 2개");
});

// ── 4. 핸들러(기록 · 멱등) ───────────────────────────────────────────────────
const ENV: Env = {
  SUPABASE_URL: "https://inushkensrckkxowubqw.supabase.co",
  SUPABASE_ANON_KEY: "anon-key-not-used",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-not-used",
};

Deno.test("handleAdMobSsv — 검증 통과 → verified=true INSERT, 중복 transaction_id 는 200 멱등", async () => {
  __resetKeyCacheForTest();
  const k = await makeKeyPair(3335741209);
  const { fetchImpl } = keysFetcher({ keys: [k.entry] });
  const s = await signQuery(k.kp, k.keyId, baseParams());
  const stored = new Map<string, unknown>();
  const record = async (ev: SsvEventRecord) => {
    if (stored.has(ev.trans_id)) return { recorded: false };
    stored.set(ev.trans_id, ev);
    return { recorded: true };
  };
  const req = () => new Request("https://inushkensrckkxowubqw.supabase.co/functions/v1/api/v1/admob/ssv?" + s.query, { method: "GET" });
  const r1 = await handleAdMobSsv(req(), ENV, { fetchImpl, record });
  eq(r1.status, 200, "first status");
  const j1 = await r1.json();
  eq(j1.recorded, true, "recorded true");
  eq(j1.duplicate, false, "not duplicate");
  eq(stored.size, 1, "one row");
  const ev = [...stored.values()][0] as Record<string, unknown>;
  eq(ev.trans_id, "18fa792de1bca816048293fc71035638", "trans_id");
  eq(ev.user_id, TEST_UID, "user_id");
  eq(ev.game_id, "npb", "game_id");
  eq(ev.placement, "rewarded_main", "placement");
  eq(ev.verified, true, "verified true");
  eq((ev.payload as Record<string, unknown>).source, "admob_ssv", "payload.source");
  // 같은 transaction_id 재전송 → 멱등 200
  const r2 = await handleAdMobSsv(req(), ENV, { fetchImpl, record });
  eq(r2.status, 200, "duplicate status");
  const j2 = await r2.json();
  eq(j2.recorded, false, "recorded false");
  eq(j2.duplicate, true, "duplicate true");
  eq(stored.size, 1, "still one row");
});

Deno.test("handleAdMobSsv — 파라미터 없음 400 · 가짜 서명 403 · 기록 실패 500", async () => {
  __resetKeyCacheForTest();
  const k = await makeKeyPair(3335741209);
  const { fetchImpl } = keysFetcher({ keys: [k.entry] });
  const base = "https://inushkensrckkxowubqw.supabase.co/functions/v1/api/v1/admob/ssv";
  // 파라미터 없음
  const r0 = await handleAdMobSsv(new Request(base, { method: "GET" }), ENV, { fetchImpl, record: async () => ({ recorded: true }) });
  eq(r0.status, 400, "empty → 400");
  // 가짜 서명
  const s = await signQuery(k.kp, k.keyId, baseParams());
  const fake = s.query.replace(/signature=[^&]+/, "signature=ZmFrZQ");
  const r1 = await handleAdMobSsv(new Request(base + "?" + fake, { method: "GET" }), ENV, { fetchImpl, record: async () => ({ recorded: true }) });
  eq(r1.status, 403, "fake sig → 403");
  // 기록 실패 → 500 (Google 재시도 유도)
  const r2 = await handleAdMobSsv(new Request(base + "?" + s.query, { method: "GET" }), ENV, {
    fetchImpl,
    record: async () => {
      throw new Error("db down");
    },
  });
  eq(r2.status, 500, "record fail → 500");
});

// ── 5. 실제 라우터(routes.handle) 경유 ───────────────────────────────────────
Deno.test("routes.handle — /v1/admob/ssv 공개 GET · /v1/health 회귀 없음 · PostgREST 기록 호출", async () => {
  __resetKeyCacheForTest();
  const k = await makeKeyPair(3335741209);
  const s = await signQuery(k.kp, k.keyId, baseParams());
  const recordedIds = new Set<string>();
  const calls: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    if (url.includes("/admob/reward/verifier-keys.json")) {
      return new Response(JSON.stringify({ keys: [k.entry] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/rest/v1/rpc/rpc_admob_ssv_record")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (recordedIds.has(body.p_trans_id)) return new Response(JSON.stringify({ recorded: false }), { status: 200 });
      recordedIds.add(body.p_trans_id);
      // 실제 RPC 인자 이름 확인
      eq(body.p_verified, true, "p_verified");
      eq(body.p_game, "npb", "p_game");
      eq(body.p_user_id, TEST_UID, "p_user_id");
      return new Response(JSON.stringify({ recorded: true }), { status: 200 });
    }
    throw new Error("unexpected fetch " + url);
  }) as typeof fetch;
  try {
    // 1) 정상 콜백 (JWT 없음)
    const r1 = await handle(new Request("https://inushkensrckkxowubqw.supabase.co/functions/v1/api/v1/admob/ssv?" + s.query, { method: "GET" }), ENV);
    eq(r1.status, 200, "route 200");
    const j1 = await r1.json();
    eq(j1.ok, true, "ok true");
    eq(j1.recorded, true, "recorded true");
    eq(recordedIds.size, 1, "recorded one");
    // 2) 중복
    const r2 = await handle(new Request("https://inushkensrckkxowubqw.supabase.co/functions/v1/api/v1/admob/ssv?" + s.query, { method: "GET" }), ENV);
    eq(r2.status, 200, "dup 200");
    eq((await r2.json()).duplicate, true, "dup flag");
    // 3) 파라미터 없음 400
    const r3 = await handle(new Request("https://inushkensrckkxowubqw.supabase.co/functions/v1/api/v1/admob/ssv", { method: "GET" }), ENV);
    eq(r3.status, 400, "empty 400");
    // 4) 기존 공개 라우트 회귀 없음
    const r4 = await handle(new Request("https://inushkensrckkxowubqw.supabase.co/functions/v1/api/v1/health", { method: "GET" }), ENV);
    eq(r4.status, 200, "health 200");
    const j4 = await r4.json();
    eq(j4.ok, true, "health ok");
    eq(j4.data.status, "ok", "health status");
    // 5) 없는 라우트 404
    const r5 = await handle(new Request("https://inushkensrckkxowubqw.supabase.co/functions/v1/api/v1/admob/ssv/extra", { method: "GET" }), ENV);
    eq(r5.status, 404, "not found 404");
  } finally {
    globalThis.fetch = origFetch;
  }
});
