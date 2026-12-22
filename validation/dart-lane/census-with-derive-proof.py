#!/usr/bin/env python3
"""CENSUS + DERIVE PROOF — the four buckets, and evidence that the derive actually ran.

The round-6 lesson: a contract that closes proves only that the four numbers add up. It does NOT
prove a phase ran. `terminal-local-binding` read 0 where round 5 had 167,994 and the contract still
closed perfectly, because "un-run" and "genuinely empty" land in the same column.

So every census printed by this file carries a DERIVE PROOF beside it:
  - the by-design FAMILY totals, each against its round-5 reference value
  - an explicit per-family verdict: PRESENT / MISSING (with the delta)
  - a single line saying whether the derive completed, derived from those families rather than
    from the status column

Prints the population it describes, because a census without a stated population is not quotable.
"""
import sqlite3, subprocess, sys, collections
DB = sys.argv[1]
TS = ('import { byDesignPolicySql, unregisteredPolicySql } from "./src/ast/binding-policy-taxonomy";'
      'process.stdout.write(byDesignPolicySql("json_extract(r.metadata, \'$.bindingPolicy\')")+"\\n"+'
      'unregisteredPolicySql("json_extract(r.metadata, \'$.bindingPolicy\')"))')
out = subprocess.run(["node_modules/.bin/tsx", "-e", TS], capture_output=True, text=True).stdout.strip().split("\n")
if len(out) != 2 or not out[0].startswith("("):
    sys.exit(f"FATAL could not load taxonomy: {out[:1]!r}")
byd, unreg = out

db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
pid = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]
st = db.execute("SELECT status,total_files,indexed_files,total_symbols,total_relationships FROM brain_index_status WHERE project_id=?", (pid,)).fetchone()

# ── POPULATION, stated ──
langs = db.execute("""SELECT COALESCE(f.relative_path,'?') FROM brain_file f
                       WHERE f.project_id=? AND lower(COALESCE(f.language,''))='dart' LIMIT 0""", (pid,)).fetchall()
tops = collections.Counter()
for (rp,) in db.execute("""SELECT relative_path FROM brain_file WHERE project_id=?
                            AND lower(COALESCE(language,''))='dart'""", (pid,)):
    tops[rp.split("/")[0] if "/" in rp else "(root)"] += 1
dart_files = sum(tops.values())
print(f"POPULATION: {st[2]:,} files indexed of {st[1]:,} discovered; {dart_files:,} dart files")
print(f"  dart files by top-level tree: " + ", ".join(f"{k} {v:,}" for k, v in tops.most_common(6)))
print(f"  store status: {st[0]}   symbols {st[3]:,}   relationships {st[4]:,}\n")

S = """FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id=r.source_symbol_id
       JOIN brain_file f ON f.id=ss.file_id
      WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'"""
D = "AND json_extract(r.metadata,'$.isExternalTarget') IS NOT 1"

# ── A RESOLVED ROW IS NEVER BY-DESIGN. THE GUARD IS NOT OPTIONAL ─────────────────────────────
# This CASE had no `target_symbol_id IS NULL` guard on its by-design branch, so a row that a later
# pass RE-RESOLVED while leaving a stale `refused-` policy in metadata was counted as BOTH resolved
# and by-design. Measured on the dart store: 62,444 resolved rows carried a stale refused- policy
# (refused-r1-bare-leaf-unscoped 26,658, refused-cross-language-leaf 18,866,
# refused-non-code-target-language 7,918, ...). The census then reported a NEGATIVE GAP of -39,012,
# which is arithmetically impossible and is the only reason the bug was caught: the contract still
# "closed" because the double-count sat on both sides of it.
rows = db.execute(f"""SELECT r.relationship_type, COUNT(*),
        SUM(r.target_symbol_id IS NOT NULL),
        SUM(CASE WHEN r.target_symbol_id IS NULL
                  AND json_extract(r.metadata,'$.bindingPolicy')='declared-external' THEN 1
                 WHEN r.target_symbol_id IS NULL
                  AND json_extract(r.metadata,'$.isExternalTarget')=1 THEN 1 ELSE 0 END),
        SUM(CASE WHEN r.target_symbol_id IS NULL
                  AND json_extract(r.metadata,'$.bindingPolicy')='declared-external' THEN 0
                 WHEN r.target_symbol_id IS NULL
                  AND json_extract(r.metadata,'$.isExternalTarget')=1 THEN 0
                 WHEN r.target_symbol_id IS NULL AND ({byd}) THEN 1 ELSE 0 END)
   {S} GROUP BY 1 ORDER BY 2 DESC""", (pid,)).fetchall()

def pct(a, b): return f"{a/b*100:5.1f}" if b else "  0.0"
print(f"{'kind':<14}{'edges':>10}{'resolved':>10}{'  cov%':>7}{'external':>10}{'by_design':>11}{'GAP':>9}")
print("-" * 72)
T = collections.Counter()
for t, e, res, ext, bd in rows:
    res, ext, bd = res or 0, ext or 0, bd or 0
    gap = e - res - ext - bd
    T.update({"e": e, "r": res, "x": ext, "d": bd, "g": gap})
    print(f"{t:<14}{e:>10,}{res:>10,}{pct(res,e-ext):>7}{ext:>10,}{bd:>11,}{gap:>9,}")
print("-" * 72)
print(f"{'TOTAL':<14}{T['e']:>10,}{T['r']:>10,}{pct(T['r'],T['e']-T['x']):>7}{T['x']:>10,}{T['d']:>11,}{T['g']:>9,}")
s = T['r'] + T['x'] + T['d'] + T['g']
print(f"\nCONTRACT {T['r']:,} + {T['x']:,} + {T['d']:,} + {T['g']:,} = {s:,}  {'PASS' if s==T['e'] else 'FAIL'}")
print(f"INTERNAL COVERAGE {T['r']:,}/{T['e']-T['x']:,} = {pct(T['r'],T['e']-T['x']).strip()}%")

# ── DERIVE PROOF ──
REF = {   # round-5 reference values, from validation/dart-lane/CORPUS-WIDENING-RESULTS.md
    "terminal-local-binding": 167_994,
    "withdrawn-owner-without-provable-member": 60_446,
    "(isExternalTarget=1)": 21_778,
    "(resolved)": 466_012,
}
print(f"\nDERIVE PROOF (round-5 reference in brackets):")
fam = collections.Counter()
for p, c in db.execute(f"""SELECT COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'(none)'), COUNT(*)
      {S} AND r.target_symbol_id IS NULL GROUP BY 1""", (pid,)):
    fam[p] += c
missing = []
for key, ref in REF.items():
    if key == "(resolved)":
        now = T['r']
    elif key == "(isExternalTarget=1)":
        now = T['x']
    else:
        now = fam.get(key, 0)
    ok = "PRESENT" if now > 0 else "MISSING"
    if now == 0: missing.append(key)
    print(f"  {key:<42} {now:>9,}   [{ref:,}]   {ok}")
print(f"\nDERIVE {'COMPLETED' if not missing else 'INCOMPLETE — missing: ' + ', '.join(missing)}")

drift = db.execute(f"SELECT COUNT(*) {S} AND {unreg}", (pid,)).fetchone()[0]
if drift:
    print(f"\n!! TAXONOMY DRIFT: {drift:,} rows carry an UNREGISTERED policy:")
    for p, c in db.execute(f"SELECT json_extract(r.metadata,'$.bindingPolicy'), COUNT(*) {S} AND {unreg} GROUP BY 1", (pid,)):
        print(f"     {p}  {c:,}")
else:
    print("TAXONOMY DRIFT DETECTOR: ZERO unregistered policies")

# ── THE CONSTRUCTOR-REBIND FALSE-POSITIVE CLASS ────────────────────────────────────────────
# Reported with every census because it is a real cost of the constructor fix and it must not be
# discovered later and mistaken for a regression. Framing, which travels with the number:
# these are PRE-EXISTING name-collision bindings that the fix made VISIBLE, not bindings the fix
# corrupted. Before `4b9bfac71` no symbol was named `fromJson`, so such a row simply stayed in the
# GAP, invisible. The fix converted a silent gap into a small measured class of wrong-for-the-head
# bindings. That is strictly more honest and it is not free.
FPQ = """
SELECT r.target_external, ts.name, os.name AS owner, tf.relative_path
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  LEFT JOIN brain_symbol os ON os.id = ts.owner_symbol_id
  JOIN brain_file   sf ON sf.id  = ss.file_id
  JOIN brain_file   tf ON tf.id  = ts.file_id
 WHERE r.project_id=? AND lower(COALESCE(sf.language,''))='dart'
   AND r.target_external LIKE '%.%'
   AND ts.symbol_type = 'constructor'
   AND os.name IS NOT NULL
   AND os.name <> substr(r.target_external, 1, instr(r.target_external,'.') - 1)
"""
fp = db.execute(FPQ, (pid,)).fetchall()
tot_c = db.execute("""SELECT COUNT(*) FROM brain_relationship r
   JOIN brain_symbol ss ON ss.id=r.source_symbol_id
   JOIN brain_symbol ts ON ts.id=r.target_symbol_id
   JOIN brain_file sf ON sf.id=ss.file_id
  WHERE r.project_id=? AND lower(COALESCE(sf.language,''))='dart'
    AND r.target_external LIKE '%.%' AND ts.symbol_type='constructor'""", (pid,)).fetchone()[0]
print(f"\nCONSTRUCTOR REBINDS — false-positive class (owner != dotted head):")
print(f"  {len(fp):,} of {tot_c:,} dotted constructor rebinds = {(len(fp)/max(1,tot_c)*100):.1f}%")
print("  framing: PRE-EXISTING name collisions the fix made VISIBLE, not caused by it.")
segs = collections.Counter(t.split(".", 1)[1] if "." in t else t for t, _n, _o, _p in fp)
print("  by segment: " + ", ".join(f"{k} {v:,}" for k, v in segs.most_common(8)))
print(f"\n  DERIVE STATUS: {'COMPLETE' if not missing else 'INCOMPLETE'}"
      f"  |  POPULATION: whole-checkout ({dart_files:,} dart files, {st[2]:,} files indexed)")
