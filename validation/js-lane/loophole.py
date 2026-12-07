"""HOW MANY reads name a for-in/of LOOP-HEAD binding the scope model does not record?
A loop head binds lexically (`for (const e of xs)` — ECMA-262 ForIn/OfHeadEvaluation), so a read of
`e` inside the loop IS a local binding. The model records `variable_declarator` names but a
for_in_statement's `left` is a BARE identifier in this grammar, so those bindings are missing."""
import json, subprocess, os, collections, sys
ROOT = "<corpus-root>/mcp/backbencher-brain"; os.chdir(ROOT)
LIST = os.path.abspath(".tmp-js-lane/js_files.txt")
DRIVER = os.path.abspath(".tmp-js-lane/loophole_driver.mjs")
open(DRIVER, "w").write("""
import { readFileSync } from "node:fs"
import * as path from "node:path"
const ROOT = %s
const { getParser } = await import(path.join(ROOT, "src/ast/engine.ts"))
const files = readFileSync(%s, "utf8").split(/\\n/).filter(Boolean)
const parser = await getParser("javascript")
let loopHeads = 0, loopHeadFiles = 0
const perFile = {}
for (const rel of files) {
  let src; try { src = readFileSync(path.join(ROOT, rel), "utf8") } catch { continue }
  const tree = parser.parse(src)
  const walk = (n) => {
    if (n.type === "for_in_statement") {
      const left = n.childForFieldName("left")
      // the shape the model MISSES: a bare identifier, not a variable_declaration
      if (left && left.type === "identifier") {
        loopHeads++
        perFile[rel] = (perFile[rel] ?? 0) + 1
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i))
  }
  walk(tree.rootNode); tree.delete?.()
  if (perFile[rel]) loopHeadFiles++
}
console.log(JSON.stringify({ loopHeads, loopHeadFiles, perFile }))
""" % (json.dumps(ROOT), json.dumps(LIST)))
res = subprocess.run(["bun", "run", DRIVER], cwd=ROOT, capture_output=True, text=True)
if res.returncode != 0: print("DRIVER FAILED", res.stderr[-3000:]); sys.exit(1)
d = json.loads(res.stdout)
print("for-in/of loop heads written as a BARE identifier (the shape the model misses):", d["loopHeads"], "across", d["loopHeadFiles"], "files")
