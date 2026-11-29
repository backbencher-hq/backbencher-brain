/**
 * SCALA — THE OVERRIDES SELF-BINDING SPLIT (kotlin's sign-off condition, applied to scala).
 *
 * ## Why this exists
 *
 * SDJ-14 fixed the `overrides` target spelling (`Owner.member` -> the bare member NAME), and the gate
 * went from **0 resolved** to **1,415/1,415 resolved** on the cats-effect + gql-sangria arm. Kotlin
 * measured what that number actually MEANS on its own lane and it is the shape of the remedy, not a
 * kotlin quirk: of the rows the gate reads resolved, only 15.3% bound to the DECLARING ANCESTOR and
 * 84.7% bound to the OVERRIDING member itself.
 *
 * The reason is structural and follows from the fix: the gate resolves a target against DECLARATIONS
 * keyed by NAME. With the target now the bare leaf, the row resolves to *whatever declaration of that
 * name exists* — and the overriding member is always one of them. So "resolved" is true and is NOT
 * ancestor-correctness. Presenting 1,415/1,415 as correctness would be exactly the claim-without-
 * measurement this repo rejects.
 *
 * ## What this measures, and what it cannot
 *
 * For every `overrides` row the analyzer publishes, it asks whether the DECLARING TYPE the analyzer
 * itself recorded (`metadata.declaringType`, which is real identity and travels in the payload)
 * declares a member of that name in the SAME FILE — i.e. whether the ancestor is VERIFIED.
 *
 *   SELF-BOUND  the ancestor is not verified here; the only declaration the name can bind is the
 *               overriding member's own. The edge is honest about the method existing and says
 *               nothing verifiable about the ancestor.
 *   ANCESTOR    the ancestor's declaration is present and named, so the row is ancestor-verified.
 *
 * The limit is stated rather than hidden: **this is a PER-FILE measurement.** The analyzer has no
 * project index (`PROJECT_INDEX_EXTENSIONS`, parallel-indexer.ts:1754, carries no `.scala`; there are
 * zero `context.projectIndex` reads in this analyzer), so an ancestor declared in ANOTHER file is
 * indistinguishable here from one that is merely guessed. That residue is a measured limit, not a
 * defect this script can close, and it is why the numbers are labelled `in-file`.
 *
 * ## Usage (light: no arm token, no whole-corpus walk)
 *
 *   npx tsx script/m14/tmp/scala-overrides-split.ts [repoDir]
 *
 * Default repoDir is the pinned cats-effect checkout. Prints the split and the per-reason breakdown.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const { RealScalaAnalyzer } = await import(resolve(ROOT, "src/ast/real-scala-analyzer"))

const repoArg = process.argv.slice(2).find((a) => !a.startsWith("--"))
const REPO = repoArg ?? "/home/ishaq2321/bb_tests/repositories/cats-effect"

/** Every `.scala`/`.sc`/`.sbt` file under the repo, deterministically ordered. */
function walk(dir: string, out: string[] = []): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  entries.sort()
  for (const e of entries) {
    if (e === ".git" || e === "node_modules" || e === "target") continue
    const p = join(dir, e)
    let st
    try {
      st = statSync(p)
    } catch {
      continue
    }
    if (st.isDirectory()) walk(p, out)
    else if (/\.(scala|sc|sbt)$/.test(e) && st.size <= 1048576) out.push(p)
  }
  return out
}

const files = walk(REPO)

// ── pass 1: the project's member declarations, by (file, owner, name) ───────────────────────────
// The analyzer is run per file (that is production's per-file population), so the "project" here is
// the union of every file's own declarations — the strongest thing a per-file lane can know.
type Decl = { owner: string; name: string; kind: string; file: string }
const decls: Decl[] = []
const rowCache: Array<{ file: string; rel: string }> = []
let parsed = 0
let failed = 0

for (const f of files) {
  const rel = f.slice(REPO.length + 1)
  rowCache.push({ file: f, rel })
  let out: any
  try {
    const { tree } = await ASTEngine.parseTree(f, readFileSync(f, "utf8"))
    const a: any = new RealScalaAnalyzer()
    out = a.analyze(tree.rootNode, readFileSync(f, "utf8"), f)
    parsed++
  } catch {
    failed++
    continue
  }
  for (const s of out.symbols ?? []) {
    if (s?.ownerName && s?.name) decls.push({ owner: String(s.ownerName), name: String(s.name), kind: String(s.kind), file: rel })
  }
}

// A member is VERIFIABLE for (ancestor, member) when some declaration records that pair.
const ownerDeclares = new Set<string>()
const nameOwners = new Map<string, Set<string>>()
for (const d of decls) {
  ownerDeclares.add(`${d.owner}\u0000${d.name}`)
  let s = nameOwners.get(d.name)
  if (!s) nameOwners.set(d.name, (s = new Set()))
  s.add(d.owner)
}

// ── pass 2: walk the overrides rows and classify ────────────────────────────────────────────────
let total = 0
let ancestor = 0
let selfBound = 0
const reasons = new Map<string, number>()
const examples = { ancestor: [] as string[], self: [] as string[] }

for (const { file, rel } of rowCache) {
  let out: any
  try {
    const content = readFileSync(file, "utf8")
    const { tree } = await ASTEngine.parseTree(file, content)
    const a: any = new RealScalaAnalyzer()
    out = a.analyze(tree.rootNode, content, file)
  } catch {
    continue
  }
  for (const r of out.relationships ?? []) {
    if (r?.type !== "overrides") continue
    const src = String(r.source ?? "")
    const owner = src.includes(".") ? src.slice(0, src.lastIndexOf(".")) : src
    const member = String(r.target ?? "")
    const declaring = r.metadata?.declaringType ? String(r.metadata.declaringType) : ""
    const reason = r.metadata?.reasonCode ? String(r.metadata.reasonCode) : "none"
    total++
    const rc = reasons.get(reason) ?? 0
    reasons.set(reason, rc + 1)
    // ANCESTOR-VERIFIED only when the analyzer recorded a declaring type AND that type's declaration
    // of this member is present in the project view. A self-edge (`Owner.m -> Owner.m`) is never
    // ancestor evidence — it names no inheritance.
    const verified = declaring.length > 0 && declaring !== owner && ownerDeclares.has(`${declaring}\u0000${member}`)
    if (verified) {
      ancestor++
      if (examples.ancestor.length < 5) examples.ancestor.push(`${rel}: ${src} -> ${member} (declaringType ${declaring})`)
    } else {
      selfBound++
      if (examples.self.length < 5) examples.self.push(`${rel}: ${src} -> ${member} (declaringType ${declaring || "none"}, ${reason})`)
    }
  }
}

const pct = (n: number): string => (total === 0 ? "—" : `${((n * 100) / total).toFixed(1)}%`)
console.log("SCALA overrides — SELF-BINDING SPLIT (in-file, no project index)")
console.log(`  repo            : ${REPO}`)
console.log(`  files parsed    : ${parsed} of ${files.length} (${failed} failed)`)
console.log(`  overrides rows  : ${total}`)
console.log("")
console.log(`  ANCESTOR-verified : ${ancestor}  (${pct(ancestor)})`)
console.log(`  SELF-BOUND        : ${selfBound}  (${pct(selfBound)})`)
console.log("")
console.log("  by reasonCode:")
for (const [k, v] of [...reasons.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${k.padEnd(24)} ${v}`)
console.log("")
console.log("  ancestor examples:")
for (const e of examples.ancestor) console.log(`    ${e}`)
console.log("  self-bound examples:")
for (const e of examples.self) console.log(`    ${e}`)
console.log("")
console.log("  WHAT THIS NUMBER IS NOT: per-file only. The analyzer has no project index, so an")
console.log("  ancestor declared in ANOTHER file reads as self-bound here. That residue is a measured")
console.log("  limit of the lane, not something this probe can close.")
