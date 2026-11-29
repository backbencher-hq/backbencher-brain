/**
 * SCALA `imports` — THE CAUSE TABLE, with the DECISIVE measurement: does the corpus declare the root?
 *
 * ## Why the root test is the whole question
 *
 * `imports` is the lane's most suspicious type: 31,635 edges, **2,057 resolved** and 17,078 residual.
 * The tempting reading is that dotted module paths are claimable external — groovy proved that shape
 * works and certified 2,506 rows with both invariants held. But groovy's claim was ROOT-BY-ROOT and
 * limited to `java`/`javax`/`jakarta` **because it counted which roots the corpus itself declares**.
 *
 * That count is the decisive measurement and it is what this script performs. A root the project
 * declares in its OWN package headers cannot be certified external: `cats.syntax.all` imported from
 * cats-effect names a root (`cats`) that **423 of cats-effect's own files declare**, so a root-level
 * claim would relabel project-internal imports as external. That is the same falsifier that refused the
 * `scala` platform root (SDJ-16): scala3 declares `package scala.*` in 1,015 files.
 *
 * So the table is: every residual row, joined against (a) the roots the PROJECT declares and (b) the
 * roots the OTHER admitted corpora declare, so a root is called claimable only when NOTHING in the
 * admitted population can declare it.
 *
 * ## Usage
 *
 *   npx tsx script/m14/tmp/scala-imports-census.ts [dump] [repo]
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const argv = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const DUMP = argv[0] ?? resolve(ROOT, "validation/m14/measurements/scala-imports-census-cats-effect-2026-11-29.txt")
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPO = argv[1] ?? "cats-effect"
const DIR = join(CR, REPO)

function walk(d: string, out: string[] = []): string[] {
  let e: string[]
  try { e = readdirSync(d) } catch { return out }
  e.sort()
  for (const x of e) {
    if (x === ".git" || x === "target" || x === "node_modules") continue
    const p = join(d, x)
    let st
    try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out)
    else if (/\.(scala|sc|sbt)$/.test(x)) out.push(p)
  }
  return out
}

/**
 * Every root a corpus declares — TWO measures, because one is not enough:
 *
 *   PACKAGE ROOTS   the `package` header's first segment (`package cats.effect` -> `cats`), which is
 *                   what makes a dotted import a NAMESPACE. This was the original test and it is
 *                   right for `cats`, `scala`, `org`.
 *   TYPE NAMES      every top-level type/module name the corpus declares. THE FIX for a real defect
 *                   this script had: `MonadCancel.EitherTMonadCancel` is not a namespace import at
 *                   all — it is a PROJECT TYPE'S COMPANION being named — and a package-root-only test
 *                   called it "claimable" because no file writes `package MonadCancel`. Seven of the
 *                   C5 rows were that shape (`Resource.ExitCase`, `Queue.UnsafeBounded`,
 *                   `CallbackStack.Handle`, `MonadCancel.*`, `TestContext.*`, `WeakList.Node`).
 *                   A root that is a declared TYPE is a project declaration, and certifying it external
 *                   would hide it — the same falsifier, one level down.
 */
function declaredRoots(dir: string): { roots: Map<string, number>; types: Map<string, number> } {
  const roots = new Map<string, number>()
  const types = new Map<string, number>()
  const re = /^\s*package\s+([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*)/gm
  const typeRe = /^\s*(?:(?:private|protected|final|sealed|abstract|implicit|inline|transparent|case|erased)\s+)*(?:class|trait|object|enum|type)\s+`?([A-Za-z_][A-Za-z0-9_]*)`?/gm
  for (const f of walk(dir)) {
    let content: string
    try { content = readFileSync(f, "utf8") } catch { continue }
    let m: RegExpExecArray | null
    re.lastIndex = 0
    while ((m = re.exec(content)) !== null) {
      const root = (m[1] ?? "").split(".")[0]!
      if (root) roots.set(root, (roots.get(root) ?? 0) + 1)
    }
    typeRe.lastIndex = 0
    while ((m = typeRe.exec(content)) !== null) {
      const t = m[1]!
      if (t) types.set(t, (types.get(t) ?? 0) + 1)
    }
  }
  return { roots, types }
}

const projectRoots = declaredRoots(DIR)
// the OTHER admitted corpora — a root claimable in cats-effect must also be unclaimable everywhere
const otherRepos = ["scala3", "gql-sangria"]
const otherRoots = new Map<string, { roots: Map<string, number>; types: Map<string, number> }>()
for (const r of otherRepos) {
  const d = join(CR, r)
  try { statSync(d) } catch { continue }
  otherRoots.set(r, declaredRoots(d))
}

const PLATFORM_ROOTS = new Set(["java", "javax", "sun"])

const rows: Array<{ outcome: string; target: string; claim: string }> = []
for (const line of readFileSync(DUMP, "utf8").split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const p = line.split("\t")
  if (p[1] !== "imports") continue
  rows.push({ outcome: p[2] ?? "", target: p[3] ?? "", claim: p[5] ?? "-" })
}
const residual = rows.filter((r) => r.outcome !== "resolved" && !r.outcome.startsWith("external"))
const total = residual.length

type Class = string
const classes = new Map<Class, { rows: number; targets: Map<string, number> }>()
const bump = (k: Class, t: string) => {
  let b = classes.get(k)
  if (!b) classes.set(k, (b = { rows: 0, targets: new Map() }))
  b.rows++
  b.targets.set(t, (b.targets.get(t) ?? 0) + 1)
}

for (const r of residual) {
  const t = r.target
  const dot = t.indexOf(".")
  const root = dot > 0 ? t.slice(0, dot) : t
  const bare = dot <= 0

  // BARE: a single-segment import (`import cats`) — no namespace to claim, and the target is a package
  // name rather than a declaration this lane can bind to a symbol.
  if (bare) { bump("C1. bare single-segment module path (no namespace to claim, names a PACKAGE not a symbol)", t); continue }

  // ALREADY CLAIMED and the claim did not verify.
  if (r.claim !== "-" && r.outcome === "externalUnverified") { bump("C4. claim present but REFUTED (externalUnverified)", t); continue }

  if (PLATFORM_ROOTS.has(root)) { bump("C2. platform root (java/javax/sun) — already in SCALA_JVM_PLATFORM_ROOTS", t); continue }

  // THE DECISIVE TEST, run on BOTH measures: a root is claimable only when NOTHING in the admitted
  // population declares it — as a package namespace OR as a type name.
  const inProjectPkg = projectRoots.roots.get(root) ?? 0
  if (inProjectPkg > 0) { bump(`C3. root '${root}' IS A PACKAGE ROOT THIS PROJECT DECLARES (${inProjectPkg} package headers) — project-internal, NOT claimable`, t); continue }
  const inProjectType = projectRoots.types.get(root) ?? 0
  if (inProjectType > 0) { bump(`C3b. root '${root}' IS A TYPE THIS PROJECT DECLARES (${inProjectType} declarations) — a companion being named, NOT a namespace; certifying it would HIDE a project declaration`, t); continue }

  let elsewhere = 0
  const where: string[] = []
  for (const [repo, d] of otherRoots) {
    const n = (d.roots.get(root) ?? 0) + (d.types.get(root) ?? 0)
    if (n > 0) { elsewhere += n; where.push(`${repo}:${n}`) }
  }
  if (elsewhere > 0) { bump(`C3. root '${root}' IS DECLARED BY ANOTHER ADMITTED CORPUS (${where.join(", ")}) — NOT claimable, the scala-root falsifier`, t); continue }

  bump(`C5. root '${root}' declared NOWHERE in the admitted population (no package, no type) — CLAIMABLE`, t)
}

console.log(`SCALA imports — CAUSE TABLE (populated from ${DUMP})`)
console.log(`  repo: ${REPO} · other corpora: ${[...otherRoots.keys()].join(", ")}`)
console.log(`  project-declared roots: ${[...projectRoots.roots.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}(${v})`).join(" ")}`)
console.log(`  project-declared types: ${projectRoots.types.size} distinct names`)
console.log(`  residual rows: ${total} of ${rows.length} total (the rest are resolved or external)`)
console.log("")
let sum = 0
for (const [k, v] of [...classes.entries()].sort((a, b) => b[1].rows - a[1].rows)) {
  sum += v.rows
  console.log(`${String(v.rows).padStart(5)}  ${((v.rows / total) * 100).toFixed(1).padStart(5)}%  ${k}`)
  console.log(`            ${[...v.targets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, c]) => `${n}(${c})`).join(" ")}`)
}
console.log("")
console.log(`CLOSURE: ${sum} of ${total} -> ${sum === total ? "EXACT" : "MISMATCH"}`)
