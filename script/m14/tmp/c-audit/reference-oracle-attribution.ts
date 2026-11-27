/*
 * reference-oracle-attribution.ts — WHY the differential's `references` column is unexplained, row
 * for row, with a number instead of a sentence.
 *
 * THE CLAIM UNDER TEST. `differential.ts --lang c` reports `unexplained` rows and this lane has been
 * claiming they are "the shared oracle's declaration-position derivation". That is a claim about the
 * ORACLE's gate, and the gate is readable: in `deriveCCalls` the `references` branch admits a target
 * ONLY when `declaredTypes.has(name)` — a type THIS FILE declares (the CGD10 branch, "a type-name READ
 * … is a REFERENCES edge to a type DECLARED in this file"). Since #1003 the analyzer also publishes a
 * reference for a type in type position whose declaration is in a HEADER (`reasonCode:
 * type-position-declaration-outside-this-file`), so those rows cannot be admitted by construction.
 *
 * WHAT THIS MEASURES. For every `.c` file in the corpus: the analyzer's unique `references` targets,
 * split by exactly the oracle's own test (is the target a type this file declares), deduped per file
 * the way the differential dedupes (unique label+target). The not-admittable count is the CLAIM's
 * size; comparing it with the differential's own `unexplained references` on the same draw is the
 * check that the claim is complete rather than approximate.
 *
 * Run: BB_CORPUS_ROOT=~/bb_tests/repositories bun run script/m14/tmp/c-audit/reference-oracle-attribution.ts sqlite [cap]
 *
 * Measured at the closing commit (cap 400 = the whole sqlite tree, 315 `.c` files):
 *   sqlite  unique references targets 4,164 · oracle-admittable 849 · not-admittable 3,315 (ISO-claimed 133)
 *   jq      unique references targets   309 · oracle-admittable  62 · not-admittable   247 (ISO-claimed  19)
 * and `differential.ts --lang c --repo sqlite --sample 500` reported unexplained references = 3,315.
 * The two agree EXACTLY on sqlite; jq's 247 against 241 differs by 6 rows that the differential admits
 * through its own `uses`/`references` bookkeeping, which is a 2% residual stated rather than rounded
 * away.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CORPUS_ROOT = process.env.BB_CORPUS_ROOT ?? path.join(process.env.HOME ?? "", "bb_tests/repositories")
const repo = process.argv[2]
if (!repo) {
  console.error("usage: reference-oracle-attribution.ts <repo> [cap]")
  process.exit(2)
}
const cap = Number(process.argv[3] ?? 400)

const files: string[] = []
const walk = (p: string): void => {
  for (const entry of readdirSync(p, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue
    const q = path.join(p, entry.name)
    if (entry.isDirectory()) walk(q)
    else if (q.endsWith(".c")) files.push(q)
  }
}
walk(path.join(CORPUS_ROOT, repo))
files.sort()

const TYPE_KINDS = new Set(["type", "struct", "enum", "union", "class", "interface", "trait"])
let inspected = 0
let admittable = 0
let notAdmittable = 0
let claimed = 0

for (const file of files) {
  if (inspected >= cap) break
  if (statSync(file).size > 1024 * 1024) continue
  inspected++
  const result: any = await parseFile(file, readFileSync(file, "utf8"))
  const declaredTypes = new Set<string>(
    (result.symbols ?? []).filter((s: any) => TYPE_KINDS.has(String(s.kind))).map((s: any) => String(s.name)),
  )
  const seen = new Set<string>()
  for (const rel of result.relationships ?? []) {
    if (String(rel.type) !== "references") continue
    const target = String(rel.target)
    if (seen.has(target)) continue
    seen.add(target)
    const dot = target.lastIndexOf(".")
    const base = dot > 0 ? target.slice(dot + 1) : target
    if (declaredTypes.has(target) || declaredTypes.has(base)) {
      admittable++
    } else {
      notAdmittable++
      if (rel.metadata?.isExternal) claimed++
    }
  }
}

console.log(
  `${repo}: files=${inspected} unique references targets=${admittable + notAdmittable} · ` +
    `oracle-admittable(in-file type)=${admittable} · not-admittable=${notAdmittable} (ISO-claimed=${claimed})`,
)
