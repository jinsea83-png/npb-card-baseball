#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""로컬 PostgreSQL(pgserver 바이너리) 헬퍼 — supabase/tests 전용.

pgserver(pip)에 들어 있는 PostgreSQL 16 바이너리로 임시 클러스터를 띄우고 psql을 실행한다.
이 환경에서는 셸 호출마다 백그라운드 프로세스가 정리될 수 있어, start()는 이미 떠 있으면 재사용한다.
"""
import os, subprocess, shutil, time

PG_BIN = "/workspace/.local/lib/python3.12/site-packages/pgserver/pginstall/bin"
TOOLS = "/workspace/work/_v130_tools"
PGDATA = f"{TOOLS}/pgdata"
PORT = 55432
HOST = "127.0.0.1"
USER = "postgres"

ENV = dict(os.environ,
           LD_PRELOAD=f"{TOOLS}/nssw/x/usr/lib/x86_64-linux-gnu/libnss_wrapper.so",
           NSS_WRAPPER_PASSWD=f"{TOOLS}/passwd",
           NSS_WRAPPER_GROUP=f"{TOOLS}/group")


def _run(cmd, **kw):
    return subprocess.run(cmd, env=ENV, capture_output=True, text=True, **kw)


def is_up():
    r = _run([f"{PG_BIN}/pg_isready", "-h", HOST, "-p", str(PORT)])
    return r.returncode == 0


def start():
    if is_up():
        return
    if not os.path.exists(f"{PGDATA}/PG_VERSION"):
        os.makedirs(PGDATA, exist_ok=True)
        r = _run([f"{PG_BIN}/initdb", "-D", PGDATA, "--auth=trust", "--auth-local=trust", "--encoding=utf8", "-U", USER])
        assert r.returncode == 0, r.stderr
    r = _run([f"{PG_BIN}/pg_ctl", "-D", PGDATA, "-o", f"-p {PORT} -k {TOOLS} -c listen_addresses={HOST}", "-l", f"{TOOLS}/pg.log", "start"])
    for _ in range(50):
        if is_up():
            return
        time.sleep(0.2)
    raise RuntimeError("postgres did not start: " + r.stderr)


def psql_run(sql=None, file=None, db="postgres", as_role=None, tuples=False, extra=None):
    cmd = [f"{PG_BIN}/psql", "-h", HOST, "-p", str(PORT), "-U", USER, "-d", db, "-v", "ON_ERROR_STOP=1", "-X", "-q"]
    if tuples:
        cmd += ["-t", "-A"]
    if extra:
        cmd += extra
    if as_role:
        sql = f"set role {as_role}; " + (sql or "")
    if file:
        cmd += ["-f", file]
    if sql is not None:
        cmd += ["-c", sql]
    return _run(cmd)


def psql(sql=None, file=None, db="postgres", check=True, as_role=None, tuples=True):
    r = psql_run(sql=sql, file=file, db=db, as_role=as_role, tuples=tuples)
    if check and r.returncode != 0:
        raise RuntimeError(f"psql failed: {r.stderr}\nSQL: {(sql or file)[:400]}")
    return r.stdout.strip()


def psql_json(sql, db="postgres"):
    """query returning one jsonb/text cell → parsed json"""
    import json
    out = psql(sql, db=db).strip()
    return json.loads(out) if out else None
