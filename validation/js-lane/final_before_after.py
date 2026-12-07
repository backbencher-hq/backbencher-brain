"""THE LANE'S BEFORE/AFTER, MEASURED ON THE STORE'S OWN POPULATION (read-only).

BEFORE  = the live store's 3,754 javascript rows (the rows the fix is about).
AFTER   = the same 117 files re-analyzed through the production path (parseFile) at HEAD-with-fix.

Two facts are reported, and both are about the ROWS THE STORE HOLDS:
  1. the ROW SHAPE the fix moves: a bare-identifier READ (stamped isFieldAccess, which production
     refuses by name at parallel-indexer.ts:4171) that now carries a VERIFIED local-binding claim
     (`<source>\\0<name>`), which production declares instead of guessing;
  2. the STORE OUTCOME of the rows the marker falsely refused, computed with production's OWN two
     statements (`resolveTargetStmt`, the field-access refusal) over the store's own key space, so
     the "bound" column is a DETERMINISTIC re-statement of what production does, not an estimate.
"""
import json, subprocess, sys, sqlite3, collections, os
ROOT = "<corpus-root>/mcp/backbencher-brain"; os.chdir(ROOT)
DB = "<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db"
PID = "1d3d57103be91b8f9716d70199fe28a3f39245d9"
LIST = os.path.abspath(".tmp-js-lane/js_files.txt"); SEP = "\x00"
c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); c.row_factory = sqlite3.Row
RESOLVE = """SELECT s.id sid, s.file_id fid FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id
 WHERE s.project_id=? AND s.name=? ORDER BY COALESCE(s.is_declaration,0) ASC, (s.file_id=?) DESC,
 (f.language=?) DESC, s.id LIMIT 1"""
fid = {r["relative_path"]: r["id"] for r in c.execute("select id, relative_path from brain_file where language='javascript'")}
store = c.execute("""select r.relationship_type t, r.target_external te, r.target_symbol_id tsid, r.metadata md,
      r.line_number ln, f.relative_path fp, s.name sname, json_extract(r.metadata,'$.bindingPolicy') pol
   from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id join brain_file f on f.id=s.file_id
   where f.language='javascript'""").fetchall()
PROBE = os.path.abspath(".tmp-js-lane/final_probe.mjs")
open(PROBE, "w").write("""
import { readFileSync } from "node:fs"
import * as path from "node:path"
const ROOT = %s
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const files = readFileSync(%s, "utf8").split(/\\n/).filter(Boolean)
const out = []
for (const rel of files) {
  const abs = path.join(ROOT, rel); const root = path.dirname(abs)
  let r = null
  try { r = await parseFile(abs, root, { projectRoot: root, admittedExtensions: ["js","jsx","mjs","cjs"] }) } catch { continue }
  for (const x of r?.relationships ?? []) out.push({ rel, source: String(x.source ?? ""), target: String(x.target ?? ""),
      type: String(x.type ?? ""), line: x.line_number ?? null, meta: x.metadata ?? {} })
}
console.log(JSON.stringify(out))
""" % (json.dumps(ROOT), json.dumps(LIST)))
res = subprocess.run(["bun", "run", PROBE], cwd=ROOT, capture_output=True, text=True)
if res.returncode != 0: print("PROBE FAILED", res.stderr[-3000:]); sys.exit(1)
after = {}
for r in json.loads(res.stdout):
    after.setdefault((r["rel"], r["source"], r["type"], r["line"]), []).append(r)

# 1) ROW SHAPE — the store's rows vs the analyzer's rows at the same written site
shape = collections.Counter()
for s in store:
    a = after.get((s["fp"], s["sname"], s["t"], s["ln"]))
    if not a: shape[("gone", "")] += 1; continue
    sep_before = SEP in (s["te"] or "")
    sep_after = any(SEP in x["target"] for x in a)
    if sep_before == sep_after: shape[("unchanged", "binding claim" if sep_before else "bare name")] += 1
    else: shape[("moved", f"{'bare' if not sep_before else 'claim'} -> {'claim' if sep_after else 'bare'}")] += 1
print("1) TARGET CLAIM SHAPE, store row -> same site at HEAD-with-fix:")
for k, v in sorted(shape.items(), key=lambda x: -x[1]): print(f"   {v:5d}  {k[0]:10s} {k[1]}")

# 2) STORE OUTCOME for the rows the FALSE MARKER refused
false_rows = [s for s in store if json.loads(s["md"] or "{}").get("bareRead") is True
              and json.loads(s["md"] or "{}").get("callReceiver") is not True
              and json.loads(s["md"] or "{}").get("chainRoot") is not True]
print(f"\n2) rows the bare-identifier READ site stamped isFieldAccess (marker false by construction): {len(false_rows)}")
before = collections.Counter("bound" if s["tsid"] is not None else "unresolved" for s in false_rows)
aft = collections.Counter()
for s in false_rows:
    md = json.loads(s["md"] or "{}")
    if md.get("isExternalTarget") is True or md.get("isStdlib") is True:
        aft["refused: external claim"] += 1; continue
    if isinstance(md.get("importedBinding"), dict) and md["importedBinding"].get("specifier"):
        spec = str(md["importedBinding"]["specifier"])
        if not (spec.startswith("./") or spec.startswith("../") or spec.startswith("/")):
            aft["refused: external claim"] += 1; continue
    leaf = (s["te"] or "").split(SEP)[-1]
    hit = c.execute(RESOLVE, (PID, leaf, fid.get(s["fp"], -1), "javascript")).fetchone()
    if hit is None: aft["unresolved (no declaration in the project)"] += 1
    elif hit["fid"] == fid.get(s["fp"], -1): aft["bound: SAME-FILE declaration"] += 1
    else: aft["bound: other file's declaration"] += 1
print("   BEFORE (live store):")
for k, v in before.items(): print(f"     {v:5d}  {k}")
print("   AFTER (marker removed, production's own two statements re-applied):")
for k, v in sorted(aft.items(), key=lambda x: -x[1]): print(f"     {v:5d}  {k}")
json.dump({"shape": {f"{k[0]}|{k[1]}": v for k, v in shape.items()},
           "false_marker_rows": len(false_rows), "before": dict(before), "after": dict(aft)},
          open(".tmp-js-lane/final_before_after.json", "w"), indent=2)
