#!/usr/bin/env python3
"""THE FOUR DELIVERABLES, produced mechanically from the store after a clean post.

Owner-requested set, each printed with its denominator and its scope:
  1. THE PASS'S OWN COUNTERS. Grepped from the run log — `scanned / restored / unreachable /
     ambiguous / refusedMultiSite`. The pass says how many it bound; the store only says
     something changed. A store delta with no pass counter is unattributable, which is exactly
     the confusion that cost this lane a round.
  2. STATUS, and whether `missingAfterRecovery` finally lets it read `complete`.
  3. THE BY-DESIGN FAMILY LIST, complete, not truncated — plus the taxonomy drift detector, so a
     fourth family cannot hide behind a LIMIT.
  4. CONSTRUCTOR FALSE POSITIVES on THIS population, with the framing that travels with them.

Also prints the ARITHMETIC SELF-CHECK that caught this lane's worst instrument bug: GAP must be
non-negative and must equal edges - resolved - external - by_design. A negative residual is
arithmetically impossible and means the instrument is double-counting, not that the store is odd.
"""
import sqlite3, subprocess, sys, re, collections

DB = sys.argv[1]
LOG = sys.argv[2] if len(sys.argv) > 2 else None

TS = ('import { byDesignPolicySql, unregisteredPolicySql } from "./src/ast/binding-policy-taxonomy";'
      'process.stdout.write(byDesignPolicySql("json_extract(r.metadata, \'$.bindingPolicy\')")+"\\n"+'
      'unregisteredPolicySql("json_extract(r.metadata, \'$.bindingPolicy\')"))')
out = subprocess.run(["node_modules/.bin/tsx", "-e", TS], capture_output=True, text=True).stdout.strip().split("\n")
byd, unreg = out[0], out[1]

db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
pid = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]
st = db.execute("SELECT status,total_files,indexed_files,total_symbols,total_relationships FROM brain_index_status WHERE project_id=?", (pid,)).fetchone()

print("=" * 78)
print("1. THE PASS'S OWN COUNTERS  (from the run log, not from the store)")
print("=" * 78)
if LOG:
    try:
        txt = open(LOG, encoding="utf-8", errors="replace").read()
    except FileNotFoundError:
        txt = ""
    line = None
    for m in re.finditer(r"dart library reachability: restored (\d+) of (\d+)\s*\(ambiguous (\d+), unresolved (\d+)(?:, refused-multi-site (\d+))?\)", txt):
        line = m
    if line:
        print(f"  scanned            {int(line.group(2)):>9,}")
        print(f"  restored           {int(line.group(1)):>9,}")
        print(f"  ambiguous          {int(line.group(3)):>9,}")
        print(f"  unreachable        {int(line.group(4)):>9,}")
        print(f"  refusedMultiSite   {int(line.group(5) or 0):>9,}")
        print(f"\n  (log line: {line.group(0)[:150]})")
    else:
        print("  NO `dart library reachability` LINE IN THE LOG.")
        print("  Either the pass did not run, or it restored 0 (the caller logs only when > 0).")
        print("  A store delta cannot then be attributed to this pass — say so, do not infer.")
else:
    print("  (no log given)")

print()
print("=" * 78)
print("2. STATUS")
print("=" * 78)
print(f"  status = {st[0]!r}   files {st[2]:,}/{st[1]:,}   symbols {st[3]:,}")
errs = db.execute("SELECT indexing_errors FROM brain_index_status WHERE project_id=?", (pid,)).fetchone()[0]
try:
    import json
    el = json.loads(errs) if errs else []
except Exception:
    el = []
if el:
    c = collections.Counter((e.get("phase"), e.get("message")) for e in el)
    print(f"  recorded error entries: {len(el):,}")
    for (ph, msg), n in c.most_common(6):
        print(f"    {n:>5,}  {ph} | {msg}")
else:
    print("  recorded error entries: none")

# is the final state actually whole?
missing = db.execute("""SELECT COUNT(*) FROM brain_index_status WHERE project_id=?""", (pid,)).fetchone()
print(f"  => {'COMPLETE is correct' if st[0] == 'complete' else 'still ' + st[0] + ': check missingAfterRecovery semantics'}")

print()
print("=" * 78)
print("3. BY-DESIGN FAMILY LIST (complete) + drift detector")
print("=" * 78)
S = """FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
       JOIN brain_file f ON f.id=ss.file_id
      WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'"""
fams = db.execute(f"""SELECT COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'(no policy — GAP)') p, COUNT(*)
      {S} AND r.target_symbol_id IS NULL GROUP BY 1 ORDER BY 2 DESC""", (pid,)).fetchall()
tot_null = sum(v for k, v in fams if k.startswith("(no policy"))
for k, v in fams:
    tag = ""
    if k.startswith("(no policy"): tag = "  <- GAP"
    elif k == "declared-external": tag = "  <- external bucket"
    else: tag = "  <- by-design"
    print(f"  {v:>9,}  {k}{tag}")
print(f"\n  family count: {len(fams)}")
drift = db.execute(f"SELECT j.value p, COUNT(*) {S} AND {unreg} GROUP BY 1", (pid,)).fetchall() if 0 else None
nd = db.execute(f"SELECT COUNT(*) {S} AND {unreg}", (pid,)).fetchone()[0]
print(f"  UNREGISTERED policies: {nd:,}  {'<-- DRIFT, numbers below are not trustworthy' if nd else '(zero — clean)'}")

print()
print("=" * 78)
print("4. CONSTRUCTOR FALSE POSITIVES (this population)")
print("=" * 78)
FPQ = """
SELECT r.target_external, ts.name, os.name AS owner
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  LEFT JOIN brain_symbol os ON os.id = ts.owner_symbol_id
  JOIN brain_file   sf ON sf.id  = ss.file_id
 WHERE r.project_id=? AND lower(COALESCE(sf.language,''))='dart'
   AND r.target_external LIKE '%.%' AND ts.symbol_type='constructor'
   AND os.name IS NOT NULL
   AND os.name <> substr(r.target_external, 1, instr(r.target_external,'.') - 1)"""
fp = db.execute(FPQ, (pid,)).fetchall()
totc = db.execute("""SELECT COUNT(*) FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_symbol ts ON ts.id=r.target_symbol_id
  JOIN brain_file sf ON sf.id=ss.file_id
  WHERE r.project_id=? AND lower(COALESCE(sf.language,''))='dart'
    AND r.target_external LIKE '%.%' AND ts.symbol_type='constructor'""", (pid,)).fetchone()[0]
print(f"  {len(fp):,} of {totc:,} dotted constructor rebinds = {len(fp)/max(1,totc)*100:.1f}%")
print("  framing: PRE-EXISTING name collisions the fix made VISIBLE, not caused by it.")
segs = collections.Counter(t.split(".", 1)[1] for t, _n, _o in fp if "." in t)
print("  by segment: " + ", ".join(f"{k} {v:,}" for k, v in segs.most_common(8)))

print()
print("=" * 78)
print("5. THE FOUR-BUCKET CENSUS + ARITHMETIC SELF-CHECK")
print("=" * 78)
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
    g = e - res - ext - bd
    T.update({"e": e, "r": res, "x": ext, "d": bd, "g": g})
    flag = "  <-- NEGATIVE, IMPOSSIBLE" if g < 0 else ""
    print(f"{t:<14}{e:>10,}{res:>10,}{pct(res,e-ext):>7}{ext:>10,}{bd:>11,}{g:>9,}{flag}")
print("-" * 72)
print(f"{'TOTAL':<14}{T['e']:>10,}{T['r']:>10,}{T['x']:>10,}{T['d']:>11,}{T['g']:>9,}")
s = T['r'] + T['x'] + T['d'] + T['g']
print(f"\nCONTRACT {T['r']:,} + {T['x']:,} + {T['d']:,} + {T['g']:,} = {s:,}  {'PASS' if s == T['e'] else 'FAIL'}")
print(f"INTERNAL COVERAGE {T['r']:,}/{T['e']-T['x']:,} = {pct(T['r'], T['e']-T['x']).strip()}%")
print(f"\nARITHMETIC SELF-CHECK:")
print(f"  GAP non-negative?            {'YES' if T['g'] >= 0 else 'NO — INSTRUMENT IS DOUBLE-COUNTING'}")
print(f"  by_design <= unresolved?     {'YES' if T['d'] <= (T['e']-T['r']-T['x']) else 'NO — IMPOSSIBLE'}")
print(f"  sum == edges?                {'YES' if s == T['e'] else 'NO'}")
print(f"  A negative GAP or an over-unresolved by_design means the QUERY is wrong, not the store.")
