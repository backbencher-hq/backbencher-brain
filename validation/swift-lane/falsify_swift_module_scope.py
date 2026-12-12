#!/usr/bin/env python3
"""
FALSIFICATION — `applySwiftModuleScopeRestore` must refuse three classes and bind one.

The pass re-binds rows that `applyR1ScopingRefusal` withdrew on a JS/Python reachability premise
that is FALSE for Swift (a Swift module is one flat namespace; measured: 0 of the 102 corpus files
import a sibling file, and 9,193 of 9,193 withdrawn rows name a project declaration).

Its safety argument is four clauses, and a pass that only reports "restored N" is unfalsifiable —
it cannot distinguish "the guards work" from "the guards are constants". This script plants one
row per clause against a COPY of the store and asserts the verdict.

  A  a name with SEVERAL logical members   -> MUST stay withdrawn (a choice would be a guess)
  B  a name declared NOWHERE              -> MUST stay withdrawn (cannot bind what does not exist)
  C  a `decorates` row                    -> MUST stay withdrawn BY KIND (an attribute is not a
                                             declaration: the project declares a real `available`
                                             property, so a name test would bind `@available` to it)
  D  a name with EXACTLY ONE logical member -> MUST bind (the positive case; without it the three
                                             refusals above would be satisfied by a pass that does
                                             nothing at all)

Usage:
  python3 validation/swift-lane/falsify_swift_module_scope.py --store PATH
"""
from __future__ import annotations

import argparse
import collections
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def run_pass(db_path: Path) -> dict:
    script = f'''
import Database from "better-sqlite3"
import {{ applySwiftModuleScopeRestore }} from "./src/ast/swift-module-scope"
const raw: any = new Database({json.dumps(str(db_path))})
const db: any = Object.assign(raw, {{ run: (s: string, ...p: any[]) => raw.prepare(s).run(...p) }})
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
console.log(JSON.stringify(applySwiftModuleScopeRestore(db as any, pid)))
db.close()
'''
    proc = subprocess.run(["npx", "tsx", "--eval", script], cwd=REPO,
                          capture_output=True, text=True, timeout=600)
    if proc.returncode != 0:
        print("FATAL: pass failed to run", file=sys.stderr)
        print(proc.stdout[-3000:], file=sys.stderr)
        print(proc.stderr[-3000:], file=sys.stderr)
        raise SystemExit(2)
    line = [ln for ln in proc.stdout.strip().splitlines() if ln.strip().startswith("{")]
    if not line:
        print("FATAL: no JSON outcome", file=sys.stderr)
        print(proc.stdout[-3000:], file=sys.stderr)
        raise SystemExit(2)
    return json.loads(line[-1])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--store", required=True)
    args = ap.parse_args()
    src = Path(args.store)
    if not src.exists():
        print(f"FATAL: store absent: {src}", file=sys.stderr)
        return 2

    work = Path(tempfile.mkdtemp(prefix="bb-swift-scope-falsify-"))
    db_path = work / "brain.db"
    shutil.copy2(src, db_path)
    for sfx in ("-wal", "-shm"):
        p = Path(str(src) + sfx)
        if p.exists():
            shutil.copy2(p, Path(str(db_path) + sfx))

    db = sqlite3.connect(str(db_path))
    pid = db.execute("SELECT project_id FROM brain_file LIMIT 1").fetchone()[0]

    src_sym = db.execute(
        "SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id"
        " WHERE s.project_id=? AND lower(f.language)='swift' AND s.symbol_type='method' LIMIT 1",
        (pid,),
    ).fetchone()
    if not src_sym:
        print("FATAL: no swift method to source planted rows", file=sys.stderr)
        return 2
    source_id = src_sym[0]

    # logical members per name: (owner, symbol_type) — the pass's own definition.
    logical: dict[str, set[tuple[str, str]]] = collections.defaultdict(set)
    for name, owner, st in db.execute(
        "SELECT s.name, COALESCE(s.owner_symbol_id,''), s.symbol_type FROM brain_symbol s"
        " JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=?"
        " AND lower(f.language)='swift' AND s.symbol_type<>'extension'",
        (pid,),
    ):
        logical[name].add((owner, st))

    ambiguous = sorted(
        (n for n, v in logical.items() if len(v) > 1 and len(n) > 3),
        key=lambda n: -len(logical[n]),
    )
    unique = sorted(n for n, v in logical.items() if len(v) == 1 and len(n) > 3)
    if not ambiguous or not unique:
        print("FATAL: could not find both an ambiguous and a unique name", file=sys.stderr)
        return 2

    ABSENT = "ZZFalsifyNotDeclaredInTheModule"

    def plant(rid: str, name: str, rel_type: str) -> None:
        db.execute(
            "INSERT OR REPLACE INTO brain_relationship"
            " (id, project_id, source_symbol_id, target_symbol_id, target_external,"
            "  relationship_type, confidence, line_number, is_cross_file, metadata,"
            "  time_created, time_updated)"
            " VALUES (?,?,?,NULL,?,?,0.9,1,1,?,1,1)",
            (rid, pid, source_id, name, rel_type,
             json.dumps({"bindingPolicy": "refused-r1-bare-leaf-unscoped", "falsify": True})),
        )

    cases: list[tuple[str, str, bool]] = []
    rid_amb = f"{pid}:falsify:ambiguous"
    plant(rid_amb, ambiguous[0], "calls")
    cases.append(("A_ambiguous_name_must_stay_withdrawn", rid_amb, False))

    rid_absent = f"{pid}:falsify:absent"
    plant(rid_absent, ABSENT, "calls")
    cases.append(("B_undeclared_name_must_stay_withdrawn", rid_absent, False))

    rid_dec = f"{pid}:falsify:decorates"
    plant(rid_dec, unique[0], "decorates")
    cases.append(("C_decorates_must_be_refused_by_kind", rid_dec, False))

    rid_uni = f"{pid}:falsify:unique"
    plant(rid_uni, unique[0], "calls")
    cases.append(("D_unique_name_must_bind", rid_uni, True))

    db.commit()
    db.close()

    outcome = run_pass(db_path)

    db = sqlite3.connect(str(db_path))
    db.row_factory = sqlite3.Row
    failures = 0
    print("FALSIFICATION — applySwiftModuleScopeRestore")
    print(f"  pass outcome: {json.dumps(outcome)}")
    print(f"  ambiguous name planted : {ambiguous[0]!r} ({len(logical[ambiguous[0]])} logical members)")
    print(f"  unique name planted    : {unique[0]!r}")
    print("")
    print(f"  {'case':46s} {'bound':6s} {'want':6s} result")
    print("  " + "-" * 74)
    for label, rid, want_bound in cases:
        row = db.execute(
            "SELECT target_symbol_id, json_extract(COALESCE(metadata,'{}'),'$.bindingBasis') AS b"
            " FROM brain_relationship WHERE id=?", (rid,),
        ).fetchone()
        bound = row is not None and row["target_symbol_id"] is not None
        ok = bound == want_bound
        if not ok:
            failures += 1
        print(f"  {label:46s} {str(bound):6s} {str(want_bound):6s} {'PASS' if ok else 'FAIL'}")
    db.close()
    shutil.rmtree(work, ignore_errors=True)

    print("")
    if failures == 0:
        print(f"  CONTROL PASSES — {len(cases)} planted case(s), 0 wrong.")
        print("  D is the load-bearing positive: without it the three refusals would be")
        print("  satisfied by a pass that binds nothing at all.")
        return 0
    print(f"  CONTROL FAILS — {failures} of {len(cases)} case(s) wrong.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
