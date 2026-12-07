"""JOIN the analyzer's isFieldAccess rows to the written identifier's AST parent.
The question: for each identifier-site row the analyzer stamps `isFieldAccess`, is the written
identifier actually inside a member_expression — or is it a parameter / loop head / bare read?"""
import json, subprocess, os, collections, sys
ROOT = "<corpus-root>/mcp/backbencher-brain"; os.chdir(ROOT)
LIST = os.path.abspath(".tmp-js-lane/js_files.txt")
DRIVER = os.path.abspath(".tmp-js-lane/positions_driver.mjs")
open(DRIVER, "w").write("""
import { readFileSync } from "node:fs"
import * as path from "node:path"
const ROOT = %s
const { getParser } = await import(path.join(ROOT, "src/ast/engine.ts"))
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const files = readFileSync(%s, "utf8").split(/\\n/).filter(Boolean)
const parser = await getParser("javascript")
const out = []
for (const rel of files) {
  let src; try { src = readFileSync(path.join(ROOT, rel), "utf8") } catch { continue }
  const tree = parser.parse(src)
  // identifier facts keyed by (line, text): the parent chain, so a driver can ask WHERE it is written
  const facts = new Map()
  const walk = (n) => {
    if (n.type === "identifier") {
      const chain = []
      let p = n.parent
      for (let i = 0; p && i < 4; i++) { chain.push(p.type); p = p.parent }
      const k = (n.startPosition.row + 1) + "\\u0000" + n.text
      if (!facts.has(k)) facts.set(k, [])
      facts.get(k).push(chain)
    }
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i))
  }
  walk(tree.rootNode); tree.delete?.()
  const r = await parseFile(path.join(ROOT, rel), path.dirname(path.join(ROOT, rel)),
    { projectRoot: path.dirname(path.join(ROOT, rel)), admittedExtensions: ["js","jsx","mjs","cjs"] })
  for (const x of r?.relationships ?? []) {
    const md = x.metadata ?? {}
    if (md.isFieldAccess !== true) continue
    const leaf = String(x.target ?? "").split("\\u0000").pop()
    const isIdentifierSite = md.bareRead === true || md.chainRoot === true || md.callReceiver === true
    if (!isIdentifierSite) continue
    out.push({ rel, line: x.line_number, leaf, site: md.chainRoot ? "chainRoot" : (md.callReceiver ? "callReceiver" : "bareRead"),
               chains: facts.get((x.line_number ?? 0) + "\\u0000" + leaf) ?? [] })
  }
}
console.log(JSON.stringify(out))
""" % (json.dumps(ROOT), json.dumps(LIST)))
res = subprocess.run(["bun", "run", DRIVER], cwd=ROOT, capture_output=True, text=True)
if res.returncode != 0: print("DRIVER FAILED", res.stderr[-3000:]); sys.exit(1)
rows = json.loads(res.stdout)
def is_member_site(chains):
    # the identifier is written INSIDE a member_expression: as its `property` (chain, second segment)
    # or as its `object` (the receiver/chain root). Anything else is not a member read.
    return any("member_expression" in ch[:2] for ch in chains)
tally = collections.Counter(); examples = collections.defaultdict(list)
for r in rows:
    inside = is_member_site(r["chains"])
    k = (r["site"], "inside-member_expression" if inside else "NOT-in-a-member_expression")
    tally[k] += 1
    if len(examples[k]) < 6: examples[k].append((r["rel"], r["line"], r["leaf"], r["chains"][:2]))
print("identifier-site rows the analyzer stamps isFieldAccess, by their WRITTEN AST position:")
for k, v in sorted(tally.items()):
    print(f"  {v:5d}  {k[0]:12s} {k[1]}")
print()
for k, v in examples.items():
    print(k)
    for e in v: print("    ", e)
