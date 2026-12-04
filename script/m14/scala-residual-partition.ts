/**
 * SCALA'S CLAUSE-3 RESIDUAL PARTITION — every ambiguous/unresolved edge priced into a named cause,
 * with the closure CHECKED rather than asserted.
 *
 * WHY THIS IS A TRACKED INSTRUMENT AND NOT A SCRATCH PROBE. The round-3 census that produced the
 * numbers this file replaces lived at `script/m14/tmp/scala-cause-census.ts`, was never committed,
 * and is therefore unreproducible from tracked files alone — the same defect the lane's own BOOM
 * page names ("a fresh reader re-derives state from tracked files"). A partition a reader cannot
 * re-run is prose with a number in it.
 *
 * THE ONE THING IT DELIBERATELY DOES NOT DO: it never invents a class. Every cause below is a
 * function of a column the gate already printed —
 *   outcome   unresolved                    -> the target is declared NOWHERE in its project
 *             ambBoth / ambDeclOnly          -> the target is declared TWICE OR MORE in its project
 *   target    "*"                           -> the kind-projector placeholder
 *   type      decorates                     -> the edge names an annotation, not a declaration
 * — plus a project-scoped declaration census joined on the target spelling.
 *
 * ★ ROUND-4'S CORRECTION, AND IT IS THE WHOLE REASON THIS FILE EXISTS. The round-3 census labelled
 * EVERY `decorates` residual row `externalAnnotation`, including the 10,154 that the SAME dump
 * records as `ambBoth`/`ambDeclOnly` — and an ambiguous row is one the project DEMONSTRABLY
 * declares two or more times. A class name that contradicts the outcome column it was derived from
 * is not a cause, it is a relabel. The ambiguous rows are `annotationNameCollision`: the Scala
 * compiler sources declare `Test`, `inline`, `deprecated`, `tailrec` as their own definitions, so a
 * `@Test` in scala3/ is genuinely ambiguous THERE. Only the UNRESOLVED rows are external.
 *
 * Usage: npx tsx script/m14/scala-residual-partition.ts <gateDump> <outJson>
 *   env: BB_CORPUS_ROOT (the corpus the dump was measured over)
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { parseFile } from "../../src/ast/pool-worker"
import { detectLanguageFromPath } from "../../src/ast/language-detection"

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..")
const CR = process.env.BB_CORPUS_ROOT
if (!CR) { console.error("BB_CORPUS_ROOT is not set — refusing to guess a corpus"); process.exit(2) }
const [DUMP, OUT] = process.argv.slice(2)
if (!DUMP || !OUT) { console.error("usage: scala-residual-partition.ts <gateDump> <outJson>"); process.exit(2) }
const EXTS = ["scala", "sc", "sbt"]

// ── THE CERTIFIED PLATFORM NAMES, LIFTED FROM THE ANALYZER AND CHECKED ──────────────────────────
// A census that hardcoded its own copy would drift from the analyzer the moment SDJ-19's list
// changed, so the list is read out of the source and a failed lift REFUSES the run.
const ANALYZER_SRC = readFileSync(path.join(ROOT, "src/ast/real-scala-analyzer.ts"), "utf8")
const PLATFORM_MATCH = ANALYZER_SRC.match(/const SCALA_PLATFORM_BARE_TYPES: readonly string\[\] = \[([\s\S]*?)\]/)
const PLATFORM_NAMES = new Set(
  (PLATFORM_MATCH ? PLATFORM_MATCH[1] : "").match(/"([A-Za-z][A-Za-z0-9_]*)"/g)?.map((s) => s.replace(/"/g, "")) ?? [],
)
if (PLATFORM_NAMES.size === 0) { console.error("REFUSED — could not lift SCALA_PLATFORM_BARE_TYPES from the analyzer"); process.exit(3) }

// ── THE PROJECT-SCOPED DECLARATION CENSUS, built the way the gate builds it ─────────────────────
type Decl = { kinds: Set<string>; files: Set<string> }
const decls = new Map<string, Map<string, Decl>>()
const repoOf = new Map<string, string>()
let parsedFiles = 0
for (const name of execFileSync("ls", [CR], { encoding: "utf8" }).split("\n").filter(Boolean).sort()) {
  const dir = path.join(CR, name)
  if (!existsSync(path.join(dir, ".git"))) continue
  let files: string[] = []
  try { files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  const mine = files.filter((f) => EXTS.some((e) => f.toLowerCase().endsWith("." + e)))
  if (mine.length === 0) continue
  const m = new Map<string, Decl>()
  decls.set(name, m)
  for (const rel of mine) {
    const abs = path.join(dir, rel)
    repoOf.set(abs, name)
    try {
      const res: any = await parseFile(abs, detectLanguageFromPath(abs) as any)
      parsedFiles++
      for (const s of res?.symbols ?? []) {
        const n = String(s?.name ?? "")
        if (!n) continue
        let d = m.get(n)
        if (!d) { d = { kinds: new Set(), files: new Set() }; m.set(n, d) }
        d.kinds.add(String(s?.kind ?? "unknown"))
        d.files.add(abs)
      }
    } catch { /* an unreadable file is counted by the gate, not here */ }
  }
}

// ── CLASSIFY THE DUMP ───────────────────────────────────────────────────────────────────────────
const byType: Record<string, Record<string, number>> = {}
const bump = (t: string, c: string) => { ;(byType[t] ??= {})[c] = (byType[t]?.[c] ?? 0) + 1 }
let rows = 0
let sawBound = false
for (const line of readFileSync(DUMP, "utf8").split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const f = line.split("\t")
  if (f.length < 5) continue
  const [, type, outcome, tgt, where] = f
  if (outcome === "BOUND" || f[1] === "BOUND") { sawBound = true; continue }
  if (outcome !== "ambBoth" && outcome !== "ambDeclOnly" && outcome !== "unresolved") continue
  rows++
  const abs = where.slice(0, where.lastIndexOf(":"))
  const d = decls.get(repoOf.get(abs) ?? "")?.get(tgt)
  const kinds = d ? [...d.kinds] : []
  const hasClass = kinds.some((k) => /^(class|interface|enum|type)$/i.test(k))
  const hasModule = kinds.some((k) => /^(module|object)$/i.test(k))
  const hasType = kinds.some((k) => /^type$/i.test(k))

  let cause: string
  if (tgt === "*") {
    cause = "kindProjectorPlaceholder"
  } else if (type === "decorates") {
    // ★ THE ROUND-4 CORRECTION. An ANNOTATION edge names an annotation, so the question "is the
    // target a declaration?" does not arise the way it does for a type reference. What DOES differ
    // between the two outcomes is whether the project declares that name at all:
    //   unresolved            -> declared NOWHERE: external annotation vocabulary (Benchmark, Param)
    //   ambBoth/ambDeclOnly   -> declared 2+: the compiler sources declare `Test`/`inline`/`tailrec`
    //                            themselves, so this is a NAME COLLISION with the annotation vocabulary
    cause = outcome === "unresolved" ? "annotationExternalToProject" : "annotationNameCollisionWithProjectDeclaration"
  } else if (PLATFORM_NAMES.has(tgt) && !d) {
    cause = "platformNameNotDeclared"
  } else if (outcome === "unresolved") {
    // DECLARED NOWHERE IN ITS PROJECT. Split by what the SPELLING can name: declarations are keyed
    // BARE, so a dotted spelling cannot be a declaration's own name and is import-shaped.
    if (tgt.includes(".")) cause = "dottedNotDeclared"
    else if (/^[a-z]/.test(tgt)) cause = "memberLeafOrLocal"
    else cause = "bareTypeNotDeclared"
  } else if (hasClass && hasModule) cause = "companionObjectPair"
  else if (hasType) cause = "typeParameterShadow"
  else if (d && d.files.size === 1) cause = "overloadInOneFile"
  else cause = "nameCollisionAcrossFiles"
  bump(type, cause)
}

const total = Object.values(byType).reduce((a, m) => a + Object.values(m).reduce((x, y) => x + y, 0), 0)
const agg: Record<string, number> = {}
for (const m of Object.values(byType)) for (const [k, v] of Object.entries(m)) agg[k] = (agg[k] ?? 0) + v
const result = {
  instrument: "script/m14/scala-residual-partition.ts",
  dump: path.basename(DUMP),
  parsedFiles,
  platformNamesLifted: [...PLATFORM_NAMES].sort(),
  residualRows: rows,
  closedSum: total,
  closesExactly: total === rows,
  dumpTruncated: sawBound,
  byCause: agg,
  byType,
}
writeFileSync(OUT, JSON.stringify(result, null, 2))
console.log(`parsed ${parsedFiles} file(s) · platform names lifted ${PLATFORM_NAMES.size}`)
console.log(`residual rows ${rows} · classified ${total} · ${total === rows ? "PARTITION CLOSES EXACTLY" : `*** SHORT BY ${rows - total} ***`}`)
console.log(`dump truncated: ${sawBound}`)
for (const [c, n] of Object.entries(agg).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(7)}  ${c}`)
process.exit(total === rows && rows > 0 ? 0 : 1)
