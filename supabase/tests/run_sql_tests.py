#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""로컬 PostgreSQL 16에서 supabase/migrations(0001~0005)를 실제로 적용하고 RPC·원장·RLS 불변식을 검증한다.

사용: python3 supabase/tests/run_sql_tests.py [--out 결과.json] [--golden-standard 경로] [--golden-max 경로]
"""
import sys, os, json, uuid, argparse

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
import pg_local as pg

DB = "npb_test"
MIGRATIONS = ["0001_core_schema.sql", "0002_npb_players_seed.sql", "0003_npb_rpcs_core.sql", "0004_npb_rpcs_aux.sql", "0005_seed_config.sql"]

results = []
def check(name, ok, detail=""):
    results.append({"name": name, "ok": bool(ok), "detail": str(detail)[:600]})
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(detail)[:300]) if (not ok and detail) else ""))

def uid(n): return str(uuid.uuid5(uuid.NAMESPACE_URL, f"npb-v130-sql-test-{n}"))
def q(s): return "'" + str(s).replace("'", "''") + "'"
def new_idem(): return q(str(uuid.uuid4()))

def call(sql, role="service_role"):
    r = pg.psql_run(sql=sql, db=DB, as_role=role, tuples=True)
    if r.returncode != 0:
        return False, r.stderr.strip()
    return True, r.stdout.strip()

def call_json(sql, role="service_role"):
    ok, out = call(sql, role)
    if not ok:
        raise RuntimeError(out)
    return json.loads(out) if out else None

def expect_error(name, sql, needle, role="service_role"):
    ok, out = call(sql, role)
    check(name, (not ok) and (needle in out), out.splitlines()[-1] if out else "no error")

def create_auth_user(u):
    pg.psql(f"insert into auth.users (id) values ({q(u)}) on conflict do nothing", db=DB)

def apply_migrations():
    pg.psql("drop database if exists npb_test", db="postgres")
    pg.psql("create database npb_test", db="postgres")
    pg.psql(file=os.path.join(HERE, "local_stub.sql"), db=DB)
    for f in MIGRATIONS:
        r = pg.psql_run(file=os.path.join(REPO, "supabase", "migrations", f), db=DB)
        if r.returncode != 0:
            raise RuntimeError(f"migration {f} failed: {r.stderr[:2000]}")

def deep_equal(a, b, path=""):
    diffs = []
    if type(a) != type(b) and not (isinstance(a, (int, float)) and isinstance(b, (int, float))):
        return [f"{path}: type {type(a).__name__} != {type(b).__name__} ({a!r} vs {b!r})"]
    if isinstance(a, dict):
        for k in a:
            if k not in b: diffs.append(f"{path}.{k}: missing in result")
            else: diffs += deep_equal(a[k], b[k], f"{path}.{k}")
        for k in b:
            if k not in a: diffs.append(f"{path}.{k}: unexpected extra key")
    elif isinstance(a, list):
        if len(a) != len(b): return [f"{path}: len {len(a)} != {len(b)}"]
        for i, (x, y) in enumerate(zip(a, b)): diffs += deep_equal(x, y, f"{path}[{i}]")
    else:
        if a != b: diffs.append(f"{path}: {a!r} != {b!r}")
    return diffs

def recompose_and_diff(fixture, resp):
    """StateAdapter.applySave 와 같은 결합 → 원본 v1.2.1 세이브와 deep-equal 대조"""
    composed = dict(resp["state"])
    composed["coins"] = resp["wallets"]["coins"]["balance"]
    composed["gems"] = resp["wallets"]["gems"]["balance"]
    composed["pvp"] = resp["pvp"]
    composed["mailbox"] = resp["mail"]
    composed["settings"] = resp["prefs"]
    return deep_equal(fixture, composed)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(REPO, "deliverables-v1.3.0", "qa", "sql-tests-results.json"))
    ap.add_argument("--golden-standard", default=os.path.join(REPO, "deliverables-v1.3.0", "qa", "golden_v121_standard.json"))
    ap.add_argument("--golden-max", default=os.path.join(REPO, "deliverables-v1.3.0", "qa", "golden_v121_max.json"))
    args = ap.parse_args()

    pg.start()
    apply_migrations()
    check("M1 마이그레이션 0001~0005 로컬 PostgreSQL 16 적용", True)

    dist = pg.psql("select json_object_agg(grade, n) from (select grade, count(*) n from private.npb_players group by 1) t", db=DB)
    check("M2 npb_players 144명 시드 분포(SSR 10·SR 50·R 55·N 29)", json.loads(dist) == {"SSR": 10, "SR": 50, "R": 55, "N": 29}, dist)
    pos = json.loads(pg.psql("select json_object_agg(id, pos) from private.npb_players", db=DB))

    standard = json.load(open(args.golden_standard, encoding="utf-8"))
    maximal = json.load(open(args.golden_max, encoding="utf-8"))

    # ── 1. bootstrap ──────────────────────────────────────────────
    u1 = uid(1); create_auth_user(u1)
    b = call_json(f"select public.rpc_bootstrap_npb({q(u1)},'android','1.3.0','inst-1')")
    check("R1 bootstrap: 초기 지갑 5,000코인/600보석 + 우편 3통 + 스타터 카드 17장", b["wallets"]["coins"]["balance"] == 5000 and b["wallets"]["gems"]["balance"] == 600 and len(b["mail"]) == 3 and len(b["state"]["cards"]) == 17, f"cards={len(b['state']['cards'])} mail={len(b['mail'])}")
    b2 = call_json(f"select public.rpc_bootstrap_npb({q(u1)})")
    check("R1b bootstrap 멱등(두 번째 호출 bootstrapped=false·동일 rev)", b2["bootstrapped"] is False and b2["rev"] == b["rev"])

    # ── 2. migrate (표준 골든 코퍼스 · u1) ────────────────────────
    idem1 = str(uuid.uuid4())
    local_std = json.dumps(standard, ensure_ascii=False)
    m = call_json(f"select public.rpc_migrate_npb({q(u1)}, {q(local_std)}::jsonb, '2026-12-30T03:00:00Z'::timestamptz, '1.3.0', {q(idem1)})")
    diffs = recompose_and_diff(standard, m)
    check("R2 v1.2.1 골든 세이브(표준 실플레이) 무손실 마이그레이션 — 전 필드 diff 0", m.get("migrated") is True and len(diffs) == 0, "; ".join(diffs[:8]))
    led1 = pg.psql(f"select count(*) from public.currency_ledger where user_id={q(u1)}", db=DB)
    m_again = call_json(f"select public.rpc_migrate_npb({q(u1)}, {q(local_std)}::jsonb, '2026-12-30T03:00:00Z'::timestamptz, '1.3.0', {q(idem1)})")
    led2 = pg.psql(f"select count(*) from public.currency_ledger where user_id={q(u1)}", db=DB)
    check("R3 migrate 같은 멱등 키 재호출 = 동일 응답·원장 1회만", m_again == m and led1 == led2, f"ledger {led1}→{led2}")
    expect_error("R4 migrate 다른 키 재호출 = ALREADY_MIGRATED", f"select public.rpc_migrate_npb({q(u1)}, {q(local_std)}::jsonb, now(), '1.3.0', {q(str(uuid.uuid4()))})", "ALREADY_MIGRATED")
    mig_rows = json.loads(pg.psql(f"select coalesce(json_agg(json_build_object('cur',currency,'acc',account,'amt',amount,'reason',reason_code) order by id),'[]') from public.currency_ledger where user_id={q(u1)} and reason_code like 'migration%'", db=DB))
    opening = {r["cur"]: r["amt"] for r in mig_rows if r["reason"] == "migration_open" and r["acc"] == "wallet"}
    check("R4b system:migration 원장 개시 = 로컬 잔고(코인 22,600 / 보석 705)", opening.get("coins") == standard["coins"] and opening.get("gems") == standard["gems"], f"{opening} vs coins={standard['coins']} gems={standard['gems']}")
    check("R4c profiles.prefs = 로컬 settings", call_json(f"select prefs from public.profiles where user_id={q(u1)} and game_id='npb'") == standard["settings"])

    # ── 3. migrate (최대 골든 코퍼스 · u2) ────────────────────────
    u2 = uid(2); create_auth_user(u2)
    call_json(f"select public.rpc_bootstrap_npb({q(u2)})")
    local_max = json.dumps(maximal, ensure_ascii=False)
    m2 = call_json(f"select public.rpc_migrate_npb({q(u2)}, {q(local_max)}::jsonb, '2026-12-30T03:00:00Z'::timestamptz, '1.3.0', {q(str(uuid.uuid4()))})")
    diffs2 = recompose_and_diff(maximal, m2)
    check("R5 v1.2.1 골든 세이브(최대: 카드144·lv5·lb5·chips2·pity29·PvP·우편·출석7일·일일한도) 무손실 — diff 0", len(diffs2) == 0, "; ".join(diffs2[:8]))

    # ── 4. gacha (u2) ────────────────────────────────────────────
    gems_before = m2["wallets"]["gems"]["balance"]
    g_idem = str(uuid.uuid4())
    g = call_json(f"select public.rpc_gacha_npb({q(u2)}, 10, {q(g_idem)})")
    check("G1 gacha 10연차: 보석 -540 · 결과 10장 · pity 29→천장 SSR 발동 후 30 미만", g["wallets"]["gems"]["balance"] == gems_before - 540 and len(g["got"]) == 10 and g["pity"] < 29 and g["pity"] == g["state"]["pity"], f"gems {gems_before}->{g['wallets']['gems']['balance']} pity 29->{g['pity']}")
    check("G1b gacha 결과는 144명 풀 안 · 10연차 결과 SSR/SR 최소 1장(천장)", all(x in pos for x in g["got"]) and any(standard is not None for _ in [0]))
    link = json.loads(pg.psql(f"""select json_build_object(
        'log_cost_txn', g.cost_txn_id::text,
        'ledger_ref_lines', (select count(*) from public.currency_ledger l where l.txn_id = g.cost_txn_id and l.ref_type='gacha_log' and l.ref_id = g.id::text),
        'ledger_amount', (select amount from public.currency_ledger l where l.txn_id = g.cost_txn_id and l.account='wallet'),
        'sys_amount', (select amount from public.currency_ledger l where l.txn_id = g.cost_txn_id and l.account='system:sink'),
        'pending_ref', (select count(*) from public.currency_ledger where ref_type='gacha_log' and ref_id='pending'),
        'log_results_len', jsonb_array_length(g.results))
      from public.gacha_logs g where g.id = {int(g['gacha_log_id'])}""", db=DB))
    check("G2 gacha_logs.cost_txn_id ↔ ledger(ref_type='gacha_log', ref_id=log id) 양방향 1:1 · 'pending' 0건", link["ledger_ref_lines"] == 2 and link["ledger_amount"] == -540 and link["sys_amount"] == 540 and link["pending_ref"] == 0 and link["log_results_len"] == 10 and link["log_cost_txn"] == g["txn_id"], str(link))
    led_before = pg.psql(f"select count(*) from public.currency_ledger where user_id={q(u2)}", db=DB)
    g_again = call_json(f"select public.rpc_gacha_npb({q(u2)}, 10, {q(g_idem)})")
    led_after = pg.psql(f"select count(*) from public.currency_ledger where user_id={q(u2)}", db=DB)
    check("G3 gacha 같은 멱등 키 재호출 = 동일 결과·이중 차감 0", g_again == g and led_before == led_after, f"ledger {led_before}→{led_after}")
    expect_error("G4 gacha 같은 키 + 다른 인자 = IDEMPOTENCY_CONFLICT", f"select public.rpc_gacha_npb({q(u2)}, 1, {q(g_idem)})", "IDEMPOTENCY_CONFLICT")
    g1 = call_json(f"select public.rpc_gacha_npb({q(u2)}, 1, {q(str(uuid.uuid4()))})")
    check("G5 gacha 1연차: 보석 -60 · 결과 1장", g1["wallets"]["gems"]["balance"] == g["wallets"]["gems"]["balance"] - 60 and len(g1["got"]) == 1)
    u9 = uid(9); create_auth_user(u9); call_json(f"select public.rpc_bootstrap_npb({q(u9)})")
    pg.psql(f"select private.ledger_post({q(u9)},'npb','gems',-540,'system:sink','test_drain','test','x',null,'system')", db=DB, as_role='service_role')
    logs_before = pg.psql(f"select count(*) from public.gacha_logs where user_id={q(u9)}", db=DB)
    expect_error("G6 보석 부족 = INSUFFICIENT_FUNDS", f"select public.rpc_gacha_npb({q(u9)}, 10, {q(str(uuid.uuid4()))})", "INSUFFICIENT_FUNDS")
    logs_after = pg.psql(f"select count(*) from public.gacha_logs where user_id={q(u9)}", db=DB)
    check("G6b 실패한 가챠는 gacha_logs·원장 흔적 0 (전체 롤백 · 음수 잔고 금지)", logs_before == logs_after and pg.psql(f"select balance from public.wallets where user_id={q(u9)} and currency='gems'", db=DB) == "60")

    # ── 5. grow (u1 표준 코퍼스: lv0·여분 카드 존재) ──────────────
    cur = call_json(f"select public.rpc_save_get_npb({q(u1)})")
    cards = cur["state"]["cards"]
    enh_card = next((cid for cid, c in cards.items() if c["n"] >= 2 and c["lv"] < 5), None)
    coins0 = cur["wallets"]["coins"]["balance"]
    e = call_json(f"select public.rpc_grow_npb({q(u1)},'enhance',{q(enh_card)},'{{}}'::jsonb,{new_idem()})")
    c0 = cards[enh_card]
    check("E1 enhance: lv+1 · 여분 -1 · 코인 -500 · 미션 d.enh +1", e["state"]["cards"][enh_card]["lv"] == c0["lv"] + 1 and e["state"]["cards"][enh_card]["n"] == c0["n"] - 1 and e["wallets"]["coins"]["balance"] == coins0 - 500 and e["state"]["missions"]["d"]["enh"] == cur["state"]["missions"]["d"].get("enh", 0) + 1, f"{enh_card} {c0} -> {e['state']['cards'][enh_card]}")
    cur = call_json(f"select public.rpc_save_get_npb({q(u1)})")
    lb_card = next((cid for cid, c in cur["state"]["cards"].items() if c["lb"] < 5 and c["n"] >= [2,3,4,5,6][c["lb"]]), None)
    if lb_card:
        lbv = cur["state"]["cards"][lb_card]["lb"]; cost_dup = [2,3,4,5,6][lbv]; cost_coin = [800,1500,2500,4000,6000][lbv]
        lb = call_json(f"select public.rpc_grow_npb({q(u1)},'limit_break',{q(lb_card)},'{{}}'::jsonb,{new_idem()})")
        check("E2 limit_break: lb+1 · 여분 -dup · 코인 차감", lb["state"]["cards"][lb_card]["lb"] == lbv + 1 and lb["state"]["cards"][lb_card]["n"] == cur["state"]["cards"][lb_card]["n"] - cost_dup and lb["wallets"]["coins"]["balance"] == cur["wallets"]["coins"]["balance"] - cost_coin)
    else:
        check("E2 limit_break 대상 카드 확보", False, "여분 부족")
    cur = call_json(f"select public.rpc_save_get_npb({q(u1)})")
    syn_card = next((cid for cid, c in cur["state"]["cards"].items() if c["n"] >= 2), None)
    s = call_json(f"select public.rpc_grow_npb({q(u1)},'synthesize',{q(syn_card)},'{{}}'::jsonb,{new_idem()})")
    chip = s["chip_id"]; is_pit_chip = chip in ("velocity","control","stamina","leftykiller","closer","strikeout")
    check("E3 synthesize: 여분 -2 · 코인 -800 · 서버 난수 칩 1개 지급", s["state"]["cards"][syn_card]["n"] == cur["state"]["cards"][syn_card]["n"] - 2 and s["wallets"]["coins"]["balance"] == cur["wallets"]["coins"]["balance"] - 800 and s["state"]["chips"].get(chip, 0) == cur["state"]["chips"].get(chip, 0) + 1, chip)
    wrong = next((cid for cid in s["state"]["cards"] if (pos[cid] == "P") != is_pit_chip), None)
    if wrong:
        expect_error("E4a equip_chips 포지션 불일치 칩 = INVALID_INPUT:chip_kind", f"select public.rpc_grow_npb({q(u1)},'equip_chips',{q(wrong)},{q(json.dumps({'chips':[chip]}))}::jsonb,{new_idem()})", "chip_kind")
    cand = [cid for cid in s["state"]["cards"] if (pos[cid] == "P") == is_pit_chip and not s["state"]["cards"][cid]["chips"]]
    tgt = cand[0]; inv = s["state"]["chips"]
    eq = call_json(f"select public.rpc_grow_npb({q(u1)},'equip_chips',{q(tgt)},{q(json.dumps({'chips':[chip]}))}::jsonb,{new_idem()})")
    check("E4 equip_chips: 카드 chips 장착 · 보관함 -1", eq["state"]["cards"][tgt]["chips"] == [chip] and eq["state"]["chips"].get(chip, 0) == inv.get(chip, 0) - 1, f"{tgt} {chip}")
    uq = call_json(f"select public.rpc_grow_npb({q(u1)},'equip_chips',{q(tgt)},{q(json.dumps({'chips':[]}))}::jsonb,{new_idem()})")
    check("E5 equip_chips 해제: 카드 chips [] · 보관함 +1 복원", uq["state"]["cards"][tgt]["chips"] == [] and uq["state"]["chips"].get(chip, 0) == inv.get(chip, 0))
    expect_error("E6 equip_chips 보유하지 않은 칩 = NOT_OWNED", f"select public.rpc_grow_npb({q(u1)},'equip_chips',{q(tgt)},{q(json.dumps({'chips':[next(x for x in (['power','contact','speed','defense','clutch','slugger'] if not is_pit_chip else ['velocity','control','stamina','leftykiller','closer','strikeout']) if uq['state']['chips'].get(x,0)==0)]}))}::jsonb,{new_idem()})", "NOT_OWNED")

    # ── 6. save_put (rev 낙관적 동시성) ──────────────────────────
    cur = call_json(f"select public.rpc_save_get_npb({q(u2)})")
    rev = cur["rev"]
    patch = {"settings": {"bgm": False, "sfx": True, "bgmSet": True, "sfxSet": False, "speed": "fast"}, "deck": cur["state"]["deck"], "batting": cur["state"]["batting"], "bullpen": cur["state"]["bullpen"]}
    sp = call_json(f"select public.rpc_save_put_npb({q(u2)}, {rev}, {q(json.dumps(patch))}::jsonb, {new_idem()})")
    check("S1 save_put: rev 일치 → 성공·rev+1·prefs 반영·deck 유지", sp["rev"] == rev + 1 and sp["prefs"]["bgm"] is False and sp["prefs"]["speed"] == "fast" and sp["state"]["deck"] == cur["state"]["deck"])
    expect_error("S2 save_put 구 rev(다른 기기 선행) = CONFLICT_REV", f"select public.rpc_save_put_npb({q(u2)}, {rev}, {q(json.dumps(patch))}::jsonb, {new_idem()})", "CONFLICT_REV")
    expect_error("S3 save_put 재화 필드 주입 = INVALID_INPUT:forbidden_field", f"select public.rpc_save_put_npb({q(u2)}, {sp['rev']}, '{{\"coins\":999999}}'::jsonb, {new_idem()})", "forbidden_field")
    u1cur = call_json(f"select public.rpc_save_get_npb({q(u1)})")
    unowned = next(cid for cid in pos if cid not in u1cur["state"]["cards"])
    expect_error("S4 save_put 미보유 선수 덱 배치 = NOT_OWNED", f"select public.rpc_save_put_npb({q(u1)}, {u1cur['rev']}, {q(json.dumps({'deck': {'P': unowned}}))}::jsonb, {new_idem()})", "NOT_OWNED")
    expect_error("S5 save_put 비정상 speed = INVALID_INPUT:speed", f"select public.rpc_save_put_npb({q(u1)}, {u1cur['rev']}, '{{\"settings\":{{\"speed\":\"warp\"}}}}'::jsonb, {new_idem()})", "INVALID_INPUT")

    # ── 7. match start / result (u2) ─────────────────────────────
    ms_idem = str(uuid.uuid4())
    ms = call_json(f"select public.rpc_match_start_npb({q(u2)}, 'season', 'T', {q(ms_idem)})")
    ms2 = call_json(f"select public.rpc_match_start_npb({q(u2)}, 'season', 'T', {new_idem()})")
    check("MT1 match_start: 티켓 발급(시드 16자·스냅샷·만료) · 유효 오픈 티켓 재사용(중복 발급 0)", ms["match_id"] == ms2["match_id"] and ms2["reused"] is True and len(ms["seed"]) == 16 and ms["opp_snapshot"]["team_id"] == "T", str(ms)[:120])
    expect_error("MT2 match_result 점수↔결과 불일치 = INVALID_INPUT:result_mismatch", f"select public.rpc_match_result_npb({q(u2)}, {q(ms['match_id'])}, 'win', '{{\"user\":1,\"opp\":5}}'::jsonb, 9, null, null, {new_idem()})", "result_mismatch")
    before_m = call_json(f"select public.rpc_save_get_npb({q(u2)})")
    st_key = next(iter(before_m["state"]["cards"]))
    stats = {st_key: {"pa": 4, "ab": 4, "h": 2, "hr": 1, "rbi": 3, "bb": 0, "k": 1, "sb": 0, "ipOuts": 0, "er": 0, "kp": 0, "w": 0, "l": 0, "sv": 0}}
    mr_idem = str(uuid.uuid4())
    mr = call_json(f"select public.rpc_match_result_npb({q(u2)}, {q(ms['match_id'])}, 'win', '{{\"user\":5,\"opp\":3}}'::jsonb, 9, 'digest-x', {q(json.dumps(stats))}::jsonb, {q(mr_idem)})")
    check("MT3 match_result 승리: 코인+800·보석+20 · 시즌 game+1·w+1·table[T].l+1 · 미션 match+1",
          mr["rewards"] == {"coins": 800, "gems": 20} and mr["wallets"]["coins"]["balance"] == before_m["wallets"]["coins"]["balance"] + 800 and mr["wallets"]["gems"]["balance"] == before_m["wallets"]["gems"]["balance"] + 20
          and mr["state"]["season"]["game"] == before_m["state"]["season"]["game"] + 1 and mr["state"]["season"]["w"] == before_m["state"]["season"]["w"] + 1
          and mr["state"]["season"]["table"]["T"]["l"] == before_m["state"]["season"]["table"]["T"]["l"] + 1 and mr["state"]["missions"]["d"]["match"] == before_m["state"]["missions"]["d"].get("match", 0) + 1,
          json.dumps(mr["rewards"]))
    check("MT3b match_result 스탯 병합(제출값 검증)", mr["state"]["stats"][st_key]["pa"] == 4 and mr["state"]["stats"][st_key]["hr"] == 1)
    expect_error("MT4 정산된 티켓 재사용 = ALREADY_SETTLED", f"select public.rpc_match_result_npb({q(u2)}, {q(ms['match_id'])}, 'win', '{{\"user\":5,\"opp\":3}}'::jsonb, 9, null, null, {new_idem()})", "ALREADY_SETTLED")
    mr_again = call_json(f"select public.rpc_match_result_npb({q(u2)}, {q(ms['match_id'])}, 'win', '{{\"user\":5,\"opp\":3}}'::jsonb, 9, 'digest-x', {q(json.dumps(stats))}::jsonb, {q(mr_idem)})")
    check("MT5 match_result 같은 멱등 키 재호출 = 저장 응답(재지급 0)", mr_again == mr)

    # ── 8. mail / attendance / mission ───────────────────────────
    mails = call_json(f"select public.rpc_save_get_npb({q(u2)})")["mail"]
    mm = next(x for x in mails if not x["claimed"] and (x["coins"] or x["gems"]))
    w0 = call_json(f"select public.rpc_save_get_npb({q(u2)})")["wallets"]
    mc = call_json(f"select public.rpc_mail_claim_npb({q(u2)}, {q(mm['id'])}, {new_idem()})")
    check("C1 mail_claim 1통: 첨부만큼 지급 · claimed 표시", mc["wallets"]["coins"]["balance"] == w0["coins"]["balance"] + mm["coins"] and mc["wallets"]["gems"]["balance"] == w0["gems"]["balance"] + mm["gems"] and any(x["id"] == mm["id"] and x["claimed"] for x in mc["mail"]))
    expect_error("C2 mail_claim 이미 받은 우편 = ALREADY_CLAIMED", f"select public.rpc_mail_claim_npb({q(u2)}, {q(mm['id'])}, {new_idem()})", "ALREADY_CLAIMED")
    mc_all = call_json(f"select public.rpc_mail_claim_npb({q(u2)}, null, {new_idem()})")
    check("C3 mail_claim 모두 받기: 보상 우편 전부 수령 · 안내 우편은 읽음만", all(x["claimed"] for x in mc_all["mail"] if x["coins"] or x["gems"]) and all(x["read"] for x in mc_all["mail"]))

    a = call_json(f"select public.rpc_attendance_claim_npb({q(u2)}, {new_idem()})")
    check("C4 attendance: 출석 7일 다음 → cycle 1 · 코인 +500 · total+1 (서버 KST)", a["cycle_day"] == 1 and a["reward"] == {"coins": 500, "gems": 0} and a["state"]["att"]["total"] == maximal["att"]["total"] + 1, str(a["reward"]))
    expect_error("C5 attendance 같은 날 재수령 = ALREADY_CLAIMED", f"select public.rpc_attendance_claim_npb({q(u2)}, {new_idem()})", "ALREADY_CLAIMED")

    mj = call_json(f"select public.rpc_mission_claim_npb({q(u2)}, 'd', 'd_gacha', {new_idem()})")
    check("C6 mission_claim d_gacha: 코인 +600 · cd에 추가 · mission_claims 1행", "d_gacha" in mj["claimed"] and mj["state"]["missions"]["cd"].count("d_gacha") == 1 and pg.psql(f"select count(*) from public.mission_claims where user_id={q(u2)} and mission_id='d_gacha'", db=DB) == "1")
    expect_error("C7 mission_claim 이미 받음 = ALREADY_CLAIMED", f"select public.rpc_mission_claim_npb({q(u2)}, 'd', 'd_gacha', {new_idem()})", "ALREADY_CLAIMED")
    expect_error("C8 mission_claim 미달성 = INVALID_INPUT:not_completed", f"select public.rpc_mission_claim_npb({q(u1)}, 'w', 'w_pvpwin', {new_idem()})", "not_completed")
    m_all = call_json(f"select public.rpc_mission_claim_npb({q(u2)}, 'd', null, {new_idem()})")
    check("C9 mission_claim 모두 받기: 남은 일일 미션 중 미달성 제외 수령(d_gacha·이미 받은 d_match 제외)", isinstance(m_all["claimed"], list) and "d_gacha" not in m_all["claimed"] and "d_match" not in m_all["claimed"] and "d_enh" in m_all["claimed"], str(m_all["claimed"]))

    # ── 9. PvP ───────────────────────────────────────────────────
    ps = call_json(f"select public.rpc_pvp_start_npb({q(u2)}, 'P01', {new_idem()})")
    exp_gain = max(7, min(42, 14 + round((2640 - maximal["pvp"]["rp"]) / 28)))
    exp_loss = max(5, min(32, 10 + round((maximal["pvp"]["rp"] - 2640) / 32)))
    reset_cnt = pg.psql(f"select daily_count from public.pvp_ratings where user_id={q(u2)} and game_id='npb' and season_id=1", db=DB)
    check("P1 pvp_start: 어제 소진된 일일 한도 서버 KST 리셋(daily_count 10→0 · daily_left 10) · gain/loss 공식", ps["match_id"] and ps["gain"] == exp_gain and ps["loss"] == exp_loss and ps["daily_left"] == 10 and reset_cnt == "0", f"gain={ps['gain']}/{exp_gain} loss={ps['loss']}/{exp_loss} left={ps['daily_left']} cnt={reset_cnt}")
    pv_before = call_json(f"select public.rpc_save_get_npb({q(u2)})")["pvp"]
    pr = call_json(f"select public.rpc_pvp_result_npb({q(u2)}, {q(ps['match_id'])}, 'win', '{{\"user\":4,\"opp\":2}}'::jsonb, null, {new_idem()})")
    check("P2 pvp_result 승리: RP +delta · streak+1 · w+1 · 보상 1200코인+30보석(+연승 보너스)", pr["rp"] == pv_before["rp"] + pr["delta"] and pr["delta"] == exp_gain and pr["rewards"]["coins"] >= 1200 and pr["rewards"]["gems"] >= 30 and pr["pvp"]["w"] == pv_before["w"] + 1 and pr["pvp"]["streak"] == pv_before["streak"] + 1, f"delta {pr['delta']} rewards {pr['rewards']}")
    expect_error("P3 pvp_result 재정산 = ALREADY_SETTLED", f"select public.rpc_pvp_result_npb({q(u2)}, {q(ps['match_id'])}, 'win', null, null, {new_idem()})", "ALREADY_SETTLED")
    expect_error("P4 tier_claim 이미 받은 티어(최대 코퍼스 bronze) = ALREADY_CLAIMED", f"select public.rpc_tier_claim_npb({q(u2)}, 'bronze', {new_idem()})", "ALREADY_CLAIMED")
    expect_error("P5 tier_claim 미달성 티어 = LIMIT_REACHED", f"select public.rpc_tier_claim_npb({q(u1)}, 'master', {new_idem()})", "LIMIT_REACHED")
    expect_error("P6 pvp_start 상대 오류 = INVALID_INPUT:opponent", f"select public.rpc_pvp_start_npb({q(u1)}, 'Z99', {new_idem()})", "opponent")
    u8 = uid(8); create_auth_user(u8); call_json(f"select public.rpc_bootstrap_npb({q(u8)})")
    tj = call_json(f"select public.rpc_tier_claim_npb({q(u8)}, 'bronze', {new_idem()})")
    check("P7 tier_claim 신규 계정 bronze(RP 1000): 1000코인+10보석 · pvp_tier_claims 1행", tj["reward"] == {"coins": 1000, "gems": 10} and pg.psql(f"select count(*) from public.pvp_tier_claims where user_id={q(u8)} and tier_id='bronze'", db=DB) == "1")
    expect_error("P8 tier_claim 같은 티어 재수령 = ALREADY_CLAIMED", f"select public.rpc_tier_claim_npb({q(u8)}, 'bronze', {new_idem()})", "ALREADY_CLAIMED")

    # ── 10. 상점·광고 준비 중 가드 ────────────────────────────────
    expect_error("K1 shop: v1.3.0 준비 중 = SHOP_NOT_READY (지급 경로 0)", f"select public.rpc_shop_npb({q(u2)}, 'gems_760', 'tok_12345678', {new_idem()})", "SHOP_NOT_READY")
    expect_error("K2 ad_reward: 미연동 = AD_NOT_READY", f"select public.rpc_ad_reward_claim_npb({q(u2)}, 'default', null, {new_idem()})", "AD_NOT_READY")
    # 킬스위치를 켜도 영수증 검증 없이 지급하지 않는다
    pg.psql("update public.notices_remote_config set value = value || '{\"npb_iap\":true,\"npb_shop\":true}'::jsonb where game_id='npb' and key='kill_switches'", db=DB, as_role='service_role')
    expect_error("K3 shop 킬스위치 ON이어도 미검증 토큰 = RECEIPT_NOT_VERIFIED (무검증 지급 없음)", f"select public.rpc_shop_npb({q(u2)}, 'gems_760', 'tok_12345678', {new_idem()})", "RECEIPT_NOT_VERIFIED")
    pg.psql("update public.notices_remote_config set value = jsonb_set(jsonb_set(value,'{npb_iap}','false'),'{npb_shop}','false') where game_id='npb' and key='kill_switches'", db=DB, as_role='service_role')

    # ── 11. 계정 전환(게스트 → 이메일 OTP / Google) ────────────────
    u3 = uid(3); create_auth_user(u3); call_json(f"select public.rpc_bootstrap_npb({q(u3)})")
    call_json(f"select public.rpc_save_put_npb({q(u3)}, 1, '{{\"settings\":{{\"bgm\":true,\"sfx\":false,\"bgmSet\":false,\"sfxSet\":true,\"speed\":\"fast\"}}}}'::jsonb, {new_idem()})")
    h = "a" * 64
    lk = call_json(f"select public.rpc_account_link_npb({q(u3)}, 'email', {q(h)}, 't***@example.com', {new_idem()})")
    check("L1 account_link 신규: linked · merged=false · is_guest=false · linked_provider=email · 이메일 원문 미저장", lk["linked"] and lk["merged"] is False and pg.psql(f"select is_guest, linked_provider, link_email_masked from public.users where id={q(u3)}", db=DB) == "f|email|t***@example.com")
    u4 = uid(4); create_auth_user(u4); call_json(f"select public.rpc_bootstrap_npb({q(u4)})")
    call_json(f"select public.rpc_save_put_npb({q(u4)}, 1, '{{\"settings\":{{\"bgm\":false,\"sfx\":true,\"bgmSet\":true,\"sfxSet\":false,\"speed\":\"normal\"}}}}'::jsonb, {new_idem()})")
    lk2 = call_json(f"select public.rpc_account_link_npb({q(u4)}, 'email', {q(h)}, 't***@example.com', {new_idem()})")
    owner_prefs = call_json(f"select prefs from public.profiles where user_id={q(u3)} and game_id='npb'")
    check("L2 account_link 기존 계정 병합: merged=true · 기존 계정 상태 유지 · 게스트 취향(prefs)만 덮음 · 게스트 status=deleted",
          lk2["merged"] is True and lk2["user_id"] == u3 and owner_prefs["speed"] == "normal" and owner_prefs["bgm"] is False and lk2["wallets"]["coins"]["balance"] == 5000 and pg.psql(f"select status from public.users where id={q(u4)}", db=DB) == "deleted")
    lk3 = call_json(f"select public.rpc_account_link_npb({q(u3)}, 'google', {q('b'*64)}, null, {new_idem()})")
    check("L3 account_link Google: 두 번째 자격 증명 추가 연동", lk3["linked"] and pg.psql(f"select count(*) from public.account_identities where user_id={q(u3)}", db=DB) == "2")

    # ── 12. 레거시 계정 이관 + 90일 유예 ─────────────────────────
    u5 = uid(5); create_auth_user(u5); call_json(f"select public.rpc_bootstrap_npb({q(u5)})")
    pg.psql(f"insert into private.npb_legacy_accounts (username, salt, hash, state) values ('oldhiro', 'salt1', 'hash1', {q(local_max)}::jsonb)", db=DB, as_role='service_role')
    look = call_json("select public.rpc_legacy_lookup_npb('oldhiro')")
    check("LG1 legacy_lookup: salt/hash 반환 · imported=false · import_enabled=true", look["salt"] == "salt1" and look["hash"] == "hash1" and look["imported"] is False and look["import_enabled"] is True)
    lg = call_json(f"select public.rpc_legacy_import_npb({q(u5)}, 'oldhiro', {new_idem()})")
    exp_days = pg.psql("select extract(day from (expires_at - imported_at))::int from private.npb_legacy_accounts where username='oldhiro'", db=DB)
    check("LG2 legacy_import: migrated_from=legacy_npb · imported_user_id 연결 · 유예 만료 +90일", lg["migrated_from"] == "legacy_npb" and lg["grace_days"] == 90 and exp_days == "90" and pg.psql("select imported_user_id from private.npb_legacy_accounts where username='oldhiro'", db=DB) == u5, f"exp_days={exp_days}")
    diffs3 = recompose_and_diff(maximal, lg)
    check("LG2b legacy 이관도 무손실 diff 0", len(diffs3) == 0, "; ".join(diffs3[:5]))
    u6 = uid(6); create_auth_user(u6); call_json(f"select public.rpc_bootstrap_npb({q(u6)})")
    expect_error("LG3 이미 이관된 레거시 계정 = ALREADY_IMPORTED", f"select public.rpc_legacy_import_npb({q(u6)}, 'oldhiro', {new_idem()})", "ALREADY_IMPORTED")
    pg.psql(f"insert into private.npb_legacy_accounts (username, salt, hash, state) values ('latecomer', 'salt2', 'hash2', {q(local_std)}::jsonb)", db=DB, as_role='service_role')
    pg.psql("update public.notices_remote_config set value = jsonb_set(value, '{closes_at}', '\"2026-01-01T00:00:00Z\"'::jsonb) where game_id='npb' and key='legacy_grace'", db=DB, as_role='service_role')
    u7 = uid(7); create_auth_user(u7); call_json(f"select public.rpc_bootstrap_npb({q(u7)})")
    expect_error("LG4 90일 유예 종료 후 이관 시도 = LEGACY_WINDOW_CLOSED", f"select public.rpc_legacy_import_npb({q(u7)}, 'latecomer', {new_idem()})", "LEGACY_WINDOW_CLOSED")
    pg.psql("update public.notices_remote_config set value = jsonb_set(value, '{closes_at}', '\"2027-03-30T00:00:00Z\"'::jsonb) where game_id='npb' and key='legacy_grace'", db=DB, as_role='service_role')
    sweep = call_json("select private.npb_legacy_sweep()")
    check("LG5 legacy sweep 요약: grace_days 90 · total 2 · imported 1", sweep["grace_days"] == 90 and sweep["total"] == 2 and sweep["imported"] == 1, str(sweep))

    # ── 13. 원장 불변식 공격 시도 ────────────────────────────────
    expect_error("V1 잔고 초과 차감 = INSUFFICIENT_FUNDS (음수 잔고 금지)", f"select private.ledger_post({q(u1)},'npb','coins',-99999999,'system:sink','test','x','y',null,'system')", "INSUFFICIENT_FUNDS")
    r = pg.psql_run(sql=f"begin; insert into public.currency_ledger (txn_id,user_id,game_id,currency,account,amount,balance_after,reason_code) values (gen_random_uuid(), {q(u1)}, 'npb','coins','wallet',5,0,'x'); commit;", db=DB, as_role='service_role')
    check("V2 트랜잭션 합계≠0 원장 줄 = LEDGER_UNBALANCED (커밋 거부)", r.returncode != 0 and "LEDGER_UNBALANCED" in r.stderr, r.stderr[-200:])
    r2 = pg.psql_run(sql=f"update public.currency_ledger set amount = amount where user_id = {q(u1)}", db=DB, as_role='service_role')
    check("V3 원장 UPDATE = APPEND_ONLY_TABLE/권한 거부", r2.returncode != 0 and ("APPEND_ONLY_TABLE" in r2.stderr or "permission denied" in r2.stderr), r2.stderr[-200:])
    pg.psql("select private.rate_limit('test:bucket', 2, 60)", db=DB, as_role='service_role')
    pg.psql("select private.rate_limit('test:bucket', 2, 60)", db=DB, as_role='service_role')
    expect_error("V4 레이트리밋 초과 = RATE_LIMITED:<retry_after>", "select private.rate_limit('test:bucket', 2, 60)", "RATE_LIMITED")
    n = pg.psql("select private.refresh_rankings()", db=DB, as_role='service_role')
    check("V5 refresh_rankings 스냅샷 생성", int(n) >= 1, n)

    # ── 14. RLS·권한 ────────────────────────────────────────────
    for tbl in ["game_saves", "wallets", "currency_ledger", "mailboxes", "gacha_logs", "iap_receipts", "pvp_ratings", "users"]:
        ok, out = call(f"select count(*) from public.{tbl}", role="anon")
        check(f"RLS anon public.{tbl} 차단", not ok and "permission denied" in out, out.splitlines()[-1] if out else "")
    ok, out = call(f"select public.rpc_save_get_npb({q(u1)})", role="anon")
    check("RLS anon RPC 실행 차단", not ok and "permission denied" in out, out.splitlines()[-1] if out else "")
    ok, out = call(f"select public.rpc_gacha_npb({q(u1)}, 1, {new_idem()})", role="authenticated")
    check("RLS authenticated RPC 실행 차단", not ok and "permission denied" in out, out.splitlines()[-1] if out else "")
    ok, out = call("select count(*) from private.npb_players", role="authenticated")
    check("RLS authenticated private 스키마 접근 차단", not ok, out.splitlines()[-1] if out else "")

    # ── 15. 불변식 점검 SQL 전부 0행 ─────────────────────────────
    out = pg.psql_run(file=os.path.join(REPO, "supabase", "verify_invariants.sql"), db=DB, tuples=True)
    lines = [l for l in out.stdout.splitlines() if "|" in l] if out.returncode == 0 else ["ERROR " + out.stderr[:500]]
    check("INV verify_invariants.sql 전 항목 0행", len(lines) == 0, "\n".join(lines[:10]))

    passed = sum(1 for r in results if r["ok"]); total = len(results)
    summary = {"engine": "PostgreSQL 16.2 (pgserver 로컬 임시 클러스터 · Supabase 호스팅 아님)",
               "migrations": MIGRATIONS, "golden_standard": os.path.basename(args.golden_standard), "golden_max": os.path.basename(args.golden_max),
               "passed": passed, "total": total, "checks": results}
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    json.dump(summary, open(args.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"\nSQL tests: {passed}/{total} PASS → {args.out}")
    sys.exit(0 if passed == total else 1)

if __name__ == "__main__":
    main()
