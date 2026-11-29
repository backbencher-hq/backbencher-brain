/**
 * SCALA CLASS C — CAN A COMPANION PAIR BE ONE IDENTITY FOR A MEMBER REFERENCE?
 *
 * ## The question, and why it is a decision rather than a patch
 *
 * `references` on cats-effect reads 2,345 `ambBoth` rows against 8,051 `unresolved`. The single
 * largest ambiguous target is `IO` at 634 rows, and `IO` is declared at
 * `core/shared/src/main/scala/cats/effect/IO.scala` — IN THE PROJECT — as BOTH a `class IO` and its
 * `object IO` companion. The gate counts two declarations, so the name model calls a reference
 * ambiguous. That is exactly the SDJ-12/SDJ-18 shape the lane doc records.
 *
 * The Lead's framing (and the gate's own shipped precedent): `implementsClassLike` narrows an
 * `implements` row's candidates to class-like declarations because "a member of the same name is not
 * a rival for an `implements` row". The companion analogue would be: **a class and its companion
 * object are not rivals for a MEMBER reference** — one singleton plus one class of the SAME NAME is
 * ONE identity, not two.
 *
 * ## What this script measures — the number that decides it
 *
 * For every `ambBoth` `references` row in a gate dump, it reads the PROJECT's declaration table and
 * classifies the RIVAL SET by the kinds of the declarations carrying that name:
 *
 *   COMPANION-PAIR    exactly 2 declarations, kinds {class, module} (or {object, ...}), same bare name
 *   OTHER-PAIR        a rival set that is NOT a companion pair (two methods, two classes, …)
 *   MANY              three or more declarations
 *
 * Then, for the companion-pair rows ONLY, it asks the second question the Lead named and the one
 * that actually decides the rule: **would narrowing to the class-like/companion identity give a
 * DIFFERENT wrong answer?** A member reference `IO.map` names a MEMBER — but so does a type reference
 * `IO`. The two are not separable by spelling, so the honest report is the split of what those 634
 * rows are actually referring to.
 *
 * It reads the dump (no arm) and enumerates the project's files directly (cheap file reads, no gate
 * walk), so it is bounded and re-runnable.
 *
 * ## Usage
 *
 *   npx tsx script/m14/tmp/scala-class-c-companion.ts <dump-file> <repo-dir>
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const argv = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const DUMP = argv[0] ?? resolve(ROOT, "validation/m14/measurements/scala-refs-classC-cats-effect-2026-11-29.txt")
const REPO = argv[1] ?? "/home/ishaq2321/bb_tests/repositories/cats-effect"

const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const { RealScalaAnalyzer } = await import(resolve(ROOT, "src/ast/real-scala-analyzer"))

// ── the project's declaration table: name -> [{kind, file, owner}] ─────────────────────────────
type Decl = { kind: string; file: string; owner: string }
const byName = new Map<string, Decl[]>()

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

const files = walk(REPO)
for (const f of files) {
  const rel = f.slice(REPO.length + 1)
  let content: string
  try { content = readFileSync(f, "utf8") } catch { continue }
  let symbols: any[]
  try {
    const { tree } = await ASTEngine.parseTree(f, content)
    const a: any = new RealScalaAnalyzer()
    symbols = a.analyze(tree.rootNode, content, f).symbols ?? []
  } catch { continue }
  for (const s of symbols) {
    // TOP-LEVEL declarations are the ones a bare name can name. A member of a class is not a rival
    // for a bare reference — the gate's key space counts qualified names separately.
    if (s?.ownerName) continue
    const n = String(s.name)
    let arr = byName.get(n)
    if (!arr) byName.set(n, (arr = []))
    arr.push({ kind: String(s.kind), file: rel, owner: String(s.ownerName ?? "") })
  }
}

// ── classify the dump's ambBoth rows ────────────────────────────────────────────────────────────
const amb = new Map<string, number>()
for (const line of readFileSync(DUMP, "utf8").split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const p = line.split("\t")
  if (p[1] !== "references" || p[2] !== "ambBoth") continue
  const t = p[3] ?? ""
  amb.set(t, (amb.get(t) ?? 0) + 1)
}

const COMPANION_KINDS = new Set(["class", "interface", "module", "enum", "type"])
type Bucket = "companion-pair" | "companion-plus-derived" | "platform-variant" | "class-like-pair" | "other-pair" | "many" | "not-declared-here"
const buckets = new Map<Bucket, { rows: number; targets: number }>()
const perTarget: Array<{ t: string; rows: number; kinds: string; bucket: Bucket }> = []

for (const [t, rows] of amb) {
  const decls = byName.get(t) ?? []
  const kinds = decls.map((d) => d.kind).sort()
  // A COMPANION IDENTITY is: exactly ONE class-like declaration (class/interface/enum) plus exactly
  // ONE module (object), where the class-like and the module live in the SAME FILE. Anything else
  // carrying a `type` alias or a `constant` (a `val`/`case object` alias of the companion) is
  // DERIVED from that pair and is not a rival for a type reference.
  //
  // THE DANGEROUS SHAPE IS THE OPPOSITE ONE and it is why this is measured rather than assumed:
  // `Console [interface|interface|module|module]` and `WorkerThread [class|class|module]` are TWO
  // class-like declarations in DIFFERENT FILES — the JVM and JS platform variants of one name. That
  // is a GENUINE ambiguity, and a rule that "prefers the class" would silently pick one platform's
  // declaration for the other's reference. Those must NOT narrow.
  const classLike = decls.filter((d) => d.kind === "class" || d.kind === "interface" || d.kind === "enum")
  const modules = decls.filter((d) => d.kind === "module")
  const classLikeFiles = new Set(classLike.map((d) => d.file))
  const moduleFiles = new Set(modules.map((d) => d.file))
  let bucket: Bucket
  if (decls.length === 0) bucket = "not-declared-here"
  else if (classLike.length === 1 && modules.length === 1 && classLikeFiles.size === 1 && moduleFiles.size === 1 && classLike[0]!.file === modules[0]!.file) {
    // ONE class-like + ONE module in ONE file = a real companion pair, whether or not a derived
    // `type`/`constant` alias also carries the name.
    bucket = decls.length === 2 ? "companion-pair" : "companion-plus-derived"
  }
  else if (classLike.length >= 2) bucket = "platform-variant"
  else if (decls.length >= 3) bucket = "many"
  else if (decls.length === 2) {
    const allClassLike = kinds.every((k) => COMPANION_KINDS.has(k))
    bucket = allClassLike ? "class-like-pair" : "other-pair"
  } else bucket = "other-pair"
  const b = buckets.get(bucket) ?? { rows: 0, targets: 0 }
  b.rows += rows
  b.targets++
  buckets.set(bucket, b)
  perTarget.push({ t, rows, kinds: kinds.join("|") || "-", bucket })
}

const totalRows = [...amb.values()].reduce((a, b) => a + b, 0)
console.log("SCALA CLASS C — companion-object ambiguity, by the RIVAL SET's declaration kinds")
console.log(`  dump    : ${DUMP}`)
console.log(`  repo    : ${REPO} (${files.length} files)`)
console.log(`  ambBoth : ${totalRows} rows over ${amb.size} distinct targets`)
console.log("")
console.log("  bucket            rows    share   targets")
for (const [k, v] of [...buckets.entries()].sort((a, b) => b[1].rows - a[1].rows)) {
  const share = totalRows === 0 ? "—" : `${((v.rows * 100) / totalRows).toFixed(1)}%`
  console.log(`  ${k.padEnd(18)}${String(v.rows).padStart(5)}   ${share.padStart(6)}   ${v.targets}`)
}
console.log("")
console.log("  TOP COMPANION-PAIR TARGETS (the class that a narrowing rule would move):")
for (const r of perTarget.filter((x) => x.bucket === "companion-pair").sort((a, b) => b.rows - a.rows).slice(0, 20)) {
  console.log(`    ${String(r.rows).padStart(5)}  ${r.t.padEnd(28)} [${r.kinds}]`)
}
console.log("")
console.log("  PLATFORM-VARIANT TARGETS (TWO class-like declarations in DIFFERENT files — a narrowing rule WOULD MOVE THESE WRONGLY):")
for (const r of perTarget.filter((x) => x.bucket === "platform-variant").sort((a, b) => b.rows - a.rows).slice(0, 15)) {
  console.log(`    ${String(r.rows).padStart(5)}  ${r.t.padEnd(28)} [${r.kinds}]  files=${(byName.get(r.t) ?? []).map((d) => d.file).join(" , ")}`)
}
console.log("")
console.log("  TOP OTHER-PAIR / MANY TARGETS (a narrowing rule would NOT touch these):")
for (const r of perTarget.filter((x) => x.bucket === "other-pair" || x.bucket === "many").sort((a, b) => b.rows - a.rows).slice(0, 15)) {
  console.log(`    ${String(r.rows).padStart(5)}  ${r.t.padEnd(28)} [${r.kinds}]  ${r.bucket}`)
}
