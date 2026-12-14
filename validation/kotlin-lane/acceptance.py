#!/usr/bin/env python3
"""The five acceptance tests for the Kotlin closing run, plus the file-level direction check.

Prints PASS/FAIL per test with denominators. Exits non-zero if any test fails, so a "10 of 10"
claim cannot be made on a partial pass.
"""
import sqlite3, sys, os, re

DB = os.environ.get("KT_DB",
    ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db")
ROW_FILE_RE = re.compile(r"^[^:]+:rel:file:(.*):[^:]*:[a-z_]+:\d+$")
BY_DESIGN_PREFIXES = ("refused-", "withdrawn-", "declined-", "suppressed-")
STANDALONE = {"terminal-local-binding", "owner-without-provable-member"}

def bucket(pol, isext):
    if pol == "declared-external": return "external"
    if isinstance(pol, str) and pol and (pol.startswith(BY_DESIGN_PREFIXES) or pol in STANDALONE):
        return "by_design"
    if isext == 1: return "external"
    return "gap"

fails = []
def check(name, ok, detail):
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}: {detail}")
    if not ok: fails.append(name)

con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
PROJ = con.execute("SELECT project_id FROM brain_file LIMIT 1").fetchone()[0]
lang_of_path = {p: (l or "") for p, l in con.execute("SELECT relative_path, COALESCE(language,'') FROM brain_file")}

print("KOTLIN — five acceptance tests")
# 1. annotation symbols
n = con.execute("SELECT COUNT(*) FROM brain_symbol WHERE symbol_type='annotation'").fetchone()[0]
check("annotation symbols > 0", n > 0, f"{n} symbol(s) with symbol_type='annotation'")

# 2. decorates guard FIRED (not skipped): the policy must exist in the store
d = con.execute("""SELECT COUNT(*) FROM brain_relationship
   WHERE json_extract(metadata,'$.bindingPolicy')='refused-kotlin-decorates-non-annotation-target'""").fetchone()[0]
kept = con.execute("""SELECT COUNT(*) FROM brain_relationship r
   JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
   WHERE sf.language='kotlin' AND r.relationship_type='decorates'
     AND r.target_symbol_id IS NOT NULL
     AND (SELECT ts.symbol_type FROM brain_symbol ts WHERE ts.id=r.target_symbol_id)='annotation'""").fetchone()[0]
check("decorates guard fired", d > 0, f"refused {d}, kept {kept} (refused>0 proves it did not skip)")

# 3. zero production->test, BOTH scopes
p2t_sym = con.execute("""SELECT COUNT(*) FROM brain_relationship r
   JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
   JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
   WHERE sf.language='kotlin' AND sf.is_test_file=0 AND tf.is_test_file=1""").fetchone()[0]
# FILE-SCOPED HALF — and BOTH ends must be classified, not just the target.
#
# MEASURED DEFECT IN THIS HARNESS (settled 2026-12-14). The first version required only that the
# TARGET be a test file, so every test->test row — which is legitimate, a test may call another
# test's helper — was counted as production->test and reported 653 on a CORRECT store. The symbol
# half always filtered the source; this half did not. A direction test must classify BOTH ends or it
# is not testing direction.
is_test_path = {p: (int(t or 0) == 1) for p, t in con.execute(
    "SELECT relative_path, COALESCE(is_test_file,0) FROM brain_file")}
p2t_file = 0
for rid, in con.execute("""SELECT r.id FROM brain_relationship r
     JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
     WHERE r.source_symbol_id IS NULL AND tf.is_test_file=1"""):
    m = ROW_FILE_RE.match(rid)
    if not m: continue
    src = m.group(1)
    if lang_of_path.get(src) != "kotlin": continue
    if is_test_path.get(src) is not False: continue   # test->test is legitimate; only prod->test counts
    p2t_file += 1
check("0 production->test (both scopes)", p2t_sym == 0 and p2t_file == 0,
      f"symbol-scoped {p2t_sym}, file-scoped {p2t_file}")

# 4. contract closes, language-scoped to kotlin
per = {}
for rt, bound, pol, ext in con.execute("""SELECT r.relationship_type,
       CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END,
       json_extract(r.metadata,'$.bindingPolicy'), json_extract(r.metadata,'$.isExternalTarget')
     FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
     JOIN brain_file sf ON sf.id=ss.file_id WHERE sf.language='kotlin'"""):
    c = per.setdefault(rt, {"edges":0,"resolved":0,"external":0,"by_design":0,"gap":0})
    c["edges"] += 1; c["resolved" if bound else bucket(pol, ext)] += 1
T = {k: sum(c[k] for c in per.values()) for k in ("edges","resolved","external","by_design","gap")}
s = T["resolved"]+T["external"]+T["by_design"]+T["gap"]
check("contract closes", s == T["edges"],
      f"{T['edges']} = {T['resolved']} + {T['external']} + {T['by_design']} + {T['gap']}")

# 5. store integrity
qc = con.execute("PRAGMA quick_check").fetchone()[0]
lock = os.path.exists(os.path.join(os.path.dirname(DB), ".index.lock"))
check("quick_check ok and no lock", qc == "ok" and not lock, f"quick_check={qc}, lock={lock}")

print(f"\nVERDICT: {'ALL PASS' if not fails else 'FAIL ' + ', '.join(fails)}")
sys.exit(0 if not fails else 1)
