// Extracts every header claim the OBJECTIVE-C analyzer publishes, one per line, TSV:
//   <system|quoted>\t<specifier>\t<line>\t<relative file path>
// The oracle script adjudicates them with clang's view of the world.
//
// npx tsx validation/second-lanes/instrument/objc-header-claims.ts <corpusDir> [limit]
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const limit = Number(process.argv[3] ?? 60)
const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.(m|mm|h)$/.test(e.name)) files.push(p)
  }
}
walk(root)

console.log(`files ${files.length}`)
for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  const rel = path.relative(root, f)
  for (const r of out?.relationships ?? []) {
    const md = r.metadata ?? {}
    // ── ONE CLAIM PER HEADER, AND THE TWINS MUST NOT BOTH COUNT ────────────────────────────────
    //
    // The analyzer publishes each `#import` THREE times: an `imports` row (with `isSystem`), a
    // `references` twin (with a reasonCode but NO `isSystem`), and a `part_of` row whose target is the
    // FRAMEWORK NAME (`Foundation`), not a header path. The first version of this extractor took any
    // row flagged `isObjCImport`/`isImport`, so:
    //   - every system header counted TWICE, once correctly as `system` and once wrongly as `quoted`
    //     (because the references twin carries no isSystem, it fell to the `quoted` default), and
    //   - `part_of` targets like `Foundation` counted as header spokes that name no file.
    //
    // Both are the same defect: the extractor read a flag that identifies the CONSTRUCT rather than the
    // claim. A header-dependency CLAIM is the `imports` row and nothing else — it is the only one that
    // states a specifier AND its system/quoted nature.
    if (r.type !== "imports") continue
    if (md.isObjCImport !== true && md.isImport !== true) continue
    const t = String(r.target ?? "")
    if (!t) continue
    const kind = md.isSystem === true ? "system" : "quoted"
    console.log(`${kind}\t${t}\t${r.line_number ?? 0}\t${rel}`)
  }
}
