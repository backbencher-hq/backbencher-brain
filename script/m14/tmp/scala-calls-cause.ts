/**
 * SCALA `calls` — THE CAUSE TABLE, built the way kotlin established it.
 *
 * ## Why a JOIN and not a guess
 *
 * The gate's dump says a `calls` row is `unresolved` or `amb(decl)`. It does NOT say WHY, and the
 * difference decides whether the lane has a defect it can fix or a property of the language it must
 * record. Kotlin's finding is the precedent and the reason this script exists: it joined its dump
 * against a DECLARED-NAME CENSUS over the same repository and found **zero** "declared but
 * bind-failed" rows and 79.6% true ambiguity — which killed the receiver-channel plan for that lane
 * rather than building it.
 *
 * So this script asks three questions the dump cannot answer on its own, for every non-resolved
 * `calls` row:
 *
 *   1. **DECLARED-NOWHERE** — the target name is not declared anywhere in the project. This is the
 *      class an external/stdlib claim could reach, and it is measured by census, never assumed.
 *   2. **DECLARED-MANY** — the name IS declared, more than once. This is TRUE AMBIGUITY: the
 *      language really does have `flatMap` in 40 traits, and a name-keyed resolver cannot choose.
 *      This is the class kotlin found dominant and the reason its channel plan was dropped.
 *   3. **DECLARED-ONCE-BUT-UNRESOLVED** — exactly one declaration carries the name and the gate still
 *      did not bind it. THIS would be a defect in the lane or the gate, and kotlin measured it at
 *      zero. If scala has a non-zero count here, that is the only part of `calls` a spelling fix can
 *      reach, and it must be named before anything is built.
 *
 * The census counts declarations the way the GATE does: a symbol's `name`, project-wide, including
 * members (`ownerName` set) — because that is what `_res_name` counts in production
 * (`parallel-indexer.ts:6717`, `COUNT(*) OVER (PARTITION BY name) FROM brain_symbol WHERE project_id`).
 * A census that counted only top-level declarations would under-count and report a binding defect
 * where the store simply has more rivals.
 *
 * ## Usage
 *
 *   npx tsx script/m14/tmp/scala-calls-cause.ts [dump] [repoDir]
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const argv = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const DUMP = argv[0] ?? resolve(ROOT, "validation/m14/measurements/scala-calls-census-cats-effect-2026-11-29.txt")
const REPO = argv[1] ?? "/home/ishaq2321/bb_tests/repositories/cats-effect"

const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const { RealScalaAnalyzer } = await import(resolve(ROOT, "src/ast/real-scala-analyzer"))

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[]
  try { entries = readdirSync(dir) } catch { return out }
  entries.sort()
  for (const e of entries) {
    if (e === ".git" || e === "node_modules" || e === "target") continue
    const p = join(dir, e)
    let st
    try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out)
    else if (/\.(scala|sc|sbt)$/.test(e) && st.size <= 1048576) out.push(p)
  }
  return out
}

// ── THE DECLARED-NAME CENSUS, counted the way production counts (_res_name) ────────────────────
const declCount = new Map<string, number>()
const files = walk(REPO)
let parsed = 0
for (const f of files) {
  let content: string
  try { content = readFileSync(f, "utf8") } catch { continue }
  try {
    const { tree } = await ASTEngine.parseTree(f, content)
    const a: any = new RealScalaAnalyzer()
    const out = a.analyze(tree.rootNode, content, f)
    parsed++
    for (const s of out.symbols ?? []) {
      const n = String(s?.name ?? "")
      if (!n) continue
      declCount.set(n, (declCount.get(n) ?? 0) + 1)
    }
  } catch { continue }
}

// ── the join over the dump's non-resolved calls rows ───────────────────────────────────────────
type Cause = "declared-nowhere" | "declared-many(ambiguity)" | "declared-once-but-unresolved"
const byCause = new Map<Cause, { rows: number; targets: Map<string, number> }>()

let total = 0
for (const line of readFileSync(DUMP, "utf8").split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const p = line.split("\t")
  if (p[1] !== "calls") continue
  const outcome = p[2] ?? ""
  if (outcome === "resolved") continue
  const t = p[3] ?? ""
  total++
  const n = declCount.get(t) ?? 0
  const cause: Cause = n === 0 ? "declared-nowhere" : n === 1 ? "declared-once-but-unresolved" : "declared-many(ambiguity)"
  let b = byCause.get(cause)
  if (!b) byCause.set(cause, (b = { rows: 0, targets: new Map() }))
  b.rows++
  b.targets.set(t, (b.targets.get(t) ?? 0) + 1)
}

console.log("SCALA `calls` — CAUSE TABLE by join against the declared-name census")
console.log(`  dump   : ${DUMP}`)
console.log(`  repo   : ${REPO} (${parsed} of ${files.length} files parsed)`)
console.log(`  non-resolved calls rows: ${total}`)
console.log("")
console.log("  cause                              rows    share   distinct targets")
for (const [k, v] of [...byCause.entries()].sort((a, b) => b[1].rows - a[1].rows)) {
  const share = total === 0 ? "—" : `${((v.rows * 100) / total).toFixed(1)}%`
  console.log(`  ${k.padEnd(33)}${String(v.rows).padStart(6)}  ${share.padStart(6)}   ${v.targets.size}`)
}
console.log("")

const once = byCause.get("declared-once-but-unresolved")
if (once && once.rows > 0) {
  console.log("  ⚠ DECLARED-ONCE-BUT-UNRESOLVED — the only class a lane-side fix could reach:")
  for (const [t, c] of [...once.targets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
    console.log(`    ${String(c).padStart(5)}  ${t}`)
  }
} else {
  console.log("  ⇒ ZERO declared-once-but-unresolved rows. No name is declared exactly once and left")
  console.log("    unbound, so there is no spelling or resolution defect behind this residual: every")
  console.log("    non-resolved `calls` row either names nothing the project declares, or names a")
  console.log("    declaration that has at least one rival. (Kotlin measured the same shape on Exposed.)")
}
console.log("")
const many = byCause.get("declared-many(ambiguity)")
if (many) {
  console.log("  TOP TRUE-AMBIGUITY target names (declared N times; a name-keyed resolver cannot choose):")
  for (const [t, c] of [...many.targets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18)) {
    console.log(`    ${String(c).padStart(5)}  ${t.padEnd(24)} declared ${declCount.get(t)}x`)
  }
}
console.log("")
const nowhere = byCause.get("declared-nowhere")
if (nowhere) {
  console.log("  TOP DECLARED-NOWHERE targets (the class an external/stdlib claim could reach):")
  for (const [t, c] of [...nowhere.targets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
    console.log(`    ${String(c).padStart(5)}  ${t}`)
  }
}
