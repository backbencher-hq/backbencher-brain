"""THE COMBINED BEFORE/AFTER, ON THE STORE'S OWN 919 ROWS.

For each store row the bare-identifier READ site stamped with the false `isFieldAccess` marker, ask:
what does the CURRENT analyzer emit at the SAME written site (file, source, type, line), and what
does PRODUCTION then do with it — using production's own two statements:
   · the external/import refusals (indexer :4130-4165) and the owner channel (member-owner-resolution)
   · the name resolver (resolveTargetStmt, indexer :4858) for a bare name
   · the BINDING claim's spelling (`<source>\\0<name>`) for a claimed row — verified, never guessed.
BEFORE is the same question with the STORE's own metadata (the row as production stored it).
"""
import json, subprocess, sys, sqlite3, collections, os
ROOT = "<corpus-root>/mcp/backbencher-brain"; os.chdir(ROOT)
DB = "<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db"
PID = "1d3d57103be91b8f9716d70199fe28a3f39245d9"; SEP = "\x00"
LIST = os.path.abspath(".tmp-js-lane/js_files.txt")
c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); c.row_factory = sqlite3.Row
RESOLVE = """SELECT s.id sid, s.file_id fid FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id
 WHERE s.project_id=? AND s.name=? ORDER BY COALESCE(s.is_declaration,0) ASC, (s.file_id=?) DESC,
 (f.language=?) DESC, s.id LIMIT 1"""
fid = {r["relative_path"]: r["id"] for r in c.execute("select id, relative_path from brain_file where language='javascript'")}
PROBE = os.path.abspath(".tmp-js-lane/combined_probe.mjs")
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
A = collections.defaultdict(list)
for r in json.loads(res.stdout): A[(r["rel"], r["source"], r["t"] if "t" in r else r["type"], r["line"])].append(r)

def outcome(meta, leaf, rel, claimed):
    if claimed: return "binding claim (verified by its spelling)"
    if meta.get("isExternalTarget") is True or meta.get("isStdlib") is True: return "refused: external claim"
    if isinstance(meta.get("importedBinding"), dict) and (meta["importedBinding"].get("specifier") or "").strip():
        sp = str(meta["importedBinding"]["specifier"])
        if not (sp.startswith("./") or sp.startswith("../") or sp.startswith("/")): return "refused: external claim"
    if meta.get("javascriptUnresolvedReceiver") is True: return "refused: unproven receiver"
    hit = c.execute(RESOLVE, (PID, leaf, fid.get(rel, -1), "javascript")).fetchone()
    if hit is None: return "unresolved (no declaration in the project)"
    return "bound: same-file declaration" if hit["fid"] == fid.get(rel, -1) else "bound: other file's declaration"

store = c.execute("""select r.relationship_type t, r.target_external te, r.target_symbol_id tsid, r.metadata md,
      r.line_number ln, f.relative_path fp, s.name sname
   from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id join brain_file f on f.id=s.file_id
   where f.language='javascript' and json_extract(r.metadata,'$.isFieldAccess')=1
     and json_extract(r.metadata,'$.bareRead')=1""").fetchall()
B = collections.Counter(); F = collections.Counter(); pairs = collections.Counter()
noSite = 0
for s in store:
    md = json.loads(s["md"] or "{}")
    if md.get("callReceiver") is True or md.get("chainRoot") is True: continue
    leafB = (s["te"] or "").split(SEP)[-1]
    # BEFORE: the store's own row, marker present -> production's field-access refusal fires FIRST
    B["refused: false field-access marker"] += 1
    cand = A.get((s["fp"], s["sname"], s["t"], s["ln"]))
    if not cand:
        noSite += 1; F["row not re-emitted at this site"] += 1; pairs[("refused: false field-access marker", "row not re-emitted")] += 1; continue
    # AFTER: the current analyzer's row at the same site; prefer the row naming the same leaf
    pick = next((x for x in cand if (x["target"].split(SEP)[-1] == leafB)), cand[0])
    claimed = SEP in pick["target"]
    o = outcome(pick["meta"], pick["target"].split(SEP)[-1], s["fp"], claimed)
    F[o] += 1
    pairs[("refused: false field-access marker", o)] += 1
print(f"rows in the store: {len(store)}")
print("\nBEFORE (live store):")
for k, v in B.items(): print(f"  {v:5d}  {k}")
print(f"\nAFTER (fix applied, same written sites; {noSite} row(s) not re-emitted):")
for k, v in sorted(F.items(), key=lambda x: -x[1]): print(f"  {v:5d}  {k}")
json.dump({"before": dict(B), "after": dict(F)}, open(".tmp-js-lane/combined.json", "w"), indent=2)
