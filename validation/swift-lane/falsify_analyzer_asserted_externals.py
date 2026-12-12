#!/usr/bin/env python3
"""
FALSIFICATION — `declareAnalyzerAssertedExternals` must REFUSE a row the project declares.

The pass moves an unbound row to DECLARED EXTERNAL when the analyzer asserted
`isExternal` on the relationship object. Its entire safety argument is one clause:

    AND NOT EXISTS (SELECT 1 FROM brain_symbol bs
                     WHERE bs.project_id = brain_relationship.project_id
                       AND bs.name = brain_relationship.target_external)

Without that clause the pass would launder a NAME COINCIDENCE into a claimed external
dependency — the L-1 defect class this campaign exists to remove, wearing a new label. A pass
that only ever reports "declared N" is unfalsifiable: it cannot distinguish "the guard works"
from "the guard is a constant TRUE".

This script plants rows in three groups against a COPY of the store and asserts the verdict
for each. It fails (exit 1) if ANY group's verdict is wrong.

  GROUP A  the target spelling IS declared by this project      -> MUST stay unbound+undeclared
  GROUP B  the target spelling is declared NOWHERE              -> SHOULD be declared external
  GROUP C  the row is ALREADY bound to a project symbol         -> MUST NOT be touched

Usage:
  python3 validation/swift-lane/falsify_analyzer_asserted_externals.py --store PATH
"""
from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def apply_pass(db_path: Path) -> dict:
    """Run the real pass through tsx so the test exercises the shipped code, not a replica."""
    script = f'''
import Database from "better-sqlite3"
import {{ declareAnalyzerAssertedExternals }} from "./src/ast/parallel-indexer"
const raw: any = new Database({json.dumps(str(db_path))})
const db: any = Object.assign(raw, {{
  run: (s: string, ...p: any[]) => raw.prepare(s).run(...p),
}})
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const out = declareAnalyzerAssertedExternals(db as any, pid)
console.log(JSON.stringify(out))
db.close()
'''
    proc = subprocess.run(
        ["npx", "tsx", "--eval", script],
        cwd=REPO, capture_output=True, text=True, timeout=600,
    )
    if proc.returncode != 0:
        print("FATAL: pass failed to run", file=sys.stderr)
        print(proc.stdout[-3000:], file=sys.stderr)
        print(proc.stderr[-3000:], file=sys.stderr)
        raise SystemExit(2)
    line = [ln for ln in proc.stdout.strip().splitlines() if ln.strip().startswith("{")]
    if not line:
        print("FATAL: no JSON outcome from the pass", file=sys.stderr)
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

    work = Path(tempfile.mkdtemp(prefix="bb-asserted-falsify-"))
    db_path = work / "brain.db"
    shutil.copy2(src, db_path)
    for suffix in ("-wal", "-shm"):
        p = Path(str(src) + suffix)
        if p.exists():
            shutil.copy2(p, Path(str(db_path) + suffix))

    db = sqlite3.connect(str(db_path))
    pid = db.execute("SELECT project_id FROM brain_file LIMIT 1").fetchone()[0]

    # A source symbol to hang the planted rows off of, and a real project-declared name.
    src_row = db.execute(
        "SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id"
        " WHERE s.project_id=? AND lower(f.language)='swift' AND s.symbol_type='method' LIMIT 1",
        (pid,),
    ).fetchone()
    if not src_row:
        print("FATAL: no swift method symbol to source planted rows", file=sys.stderr)
        return 2
    source_id = src_row[0]

    declared = db.execute(
        "SELECT s.name FROM brain_symbol s WHERE s.project_id=? AND length(s.name)>2 LIMIT 1",
        (pid,),
    ).fetchone()
    if not declared:
        print("FATAL: no declared symbol name to test the guard against", file=sys.stderr)
        return 2
    declared_name = declared[0]

    # Names this project declares NOWHERE (measured, not invented).
    absent_names = []
    for cand in ("ZZFalsifyPlatformOnly", "ZZFalsifyFrameworkOnly", "ZZFalsifyStdlibOnly"):
        n = db.execute(
            "SELECT count(*) FROM brain_symbol WHERE project_id=? AND name=?", (pid, cand)
        ).fetchone()[0]
        if n == 0:
            absent_names.append(cand)
    if not absent_names:
        print("FATAL: could not find a name the project does not declare", file=sys.stderr)
        return 2

    # A real bound row, for GROUP C.
    bound = db.execute(
        "SELECT r.id FROM brain_relationship r"
        " JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file f ON f.id=ss.file_id"
        " WHERE r.project_id=? AND r.target_symbol_id IS NOT NULL"
        "   AND lower(f.language)='swift' LIMIT 1",
        (pid,),
    ).fetchone()

    planted: list[tuple[str, str, str]] = []  # (group, rel_id, expected)
    now = 1

    def plant(rel_id: str, src_id: str, target: str) -> None:
        db.execute(
            "INSERT OR REPLACE INTO brain_relationship"
            " (id, project_id, source_symbol_id, target_symbol_id, target_external,"
            "  relationship_type, confidence, line_number, is_cross_file, metadata,"
            "  time_created, time_updated)"
            " VALUES (?,?,?,NULL,?,'uses',0.9,?,0,?,?,?)",
            (rel_id, pid, src_id, target, now,
             json.dumps({"analyzerAssertedExternal": 1, "falsify": True}), now, now),
        )

    # GROUP A — declared name must be REFUSED.
    rid_a = f"{pid}:falsify:A"
    plant(rid_a, source_id, declared_name)
    planted.append(("A_declared_name_must_be_refused", rid_a, "refused"))

    # GROUP B — absent name should be DECLARED.
    rid_b = f"{pid}:falsify:B"
    plant(rid_b, source_id, absent_names[0])
    planted.append(("B_absent_name_should_declare", rid_b, "declared"))

    # GROUP C — already bound must be untouched.
    if bound:
        rid_c = bound[0]
        db.execute(
            "UPDATE brain_relationship SET metadata=json_set(COALESCE(metadata,'{}'),"
            " '$.analyzerAssertedExternal', 1, '$.falsify', 1) WHERE id=?", (rid_c,)
        )
        planted.append(("C_already_bound_must_be_untouched", rid_c, "untouched"))

    db.commit()
    db.close()

    outcome = apply_pass(db_path)

    db = sqlite3.connect(str(db_path))
    db.row_factory = sqlite3.Row
    failures = 0
    print("FALSIFICATION — declareAnalyzerAssertedExternals")
    print(f"  pass outcome: {json.dumps(outcome)}")
    print("")
    print(f"  {'group':44s} {'verdict':12s} {'expected':12s} result")
    print("  " + "-" * 88)
    for label, rel_id, expected in planted:
        row = db.execute(
            "SELECT target_symbol_id,"
            " json_extract(COALESCE(metadata,'{}'),'$.isExternalTarget') AS ext,"
            " json_extract(COALESCE(metadata,'{}'),'$.bindingPolicy') AS pol"
            " FROM brain_relationship WHERE id=?", (rel_id,)
        ).fetchone()
        if row is None:
            verdict = "missing"
        elif expected == "declared":
            verdict = "declared" if (row["target_symbol_id"] is None and row["ext"] == 1) else "NOT-declared"
        elif expected == "refused":
            verdict = "refused" if (row["target_symbol_id"] is None and (row["ext"] is None or row["ext"] != 1)) else "WRONGLY-declared"
        else:  # untouched
            verdict = "untouched" if (row["target_symbol_id"] is not None and (row["ext"] is None or row["ext"] != 1)) else "WRONGLY-touched"
        ok = verdict in ("declared", "refused", "untouched") and not verdict.startswith(("WRONGLY", "NOT-"))
        if not ok:
            failures += 1
        print(f"  {label:44s} {verdict:12s} {expected:12s} {'PASS' if ok else 'FAIL'}")
    db.close()
    shutil.rmtree(work, ignore_errors=True)

    print("")
    if failures == 0:
        print(f"  CONTROL PASSES — {len(planted)} planted group(s), 0 wrong.")
        print("  GROUP A is the load-bearing one: an unfalsifiable guard would declare it.")
        return 0
    print(f"  CONTROL FAILS — {failures} of {len(planted)} group(s) wrong.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
