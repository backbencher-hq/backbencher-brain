/**
 * SCALA RESIDUAL CAUSE CENSUS — every one of the residual's edges, priced into a named cause.
 *
 * WHY A SEPARATE PROBE. The gate's marker table is capped at FIVE rows per type (`:4627`,
 * `.slice(0, 5)`), so it cannot be the partition for `exports` (5 signatures summing 47,833 of
 * 57,636) or `imports` — and a partition that silently drops a type's tail is exactly the defect
 * this programme keeps finding. The dump is the complete set (477,568 rows), so the census reads
 * the DUMP and nothing else.
 *
 * WHAT IT JOINS AGAINST. The residual's own outcome already encodes the declaration count:
 *   unresolved  => the target is declared NOWHERE in its project
 *   ambBoth/ambDeclOnly => the target is declared TWICE OR MORE in its project
 * but it does NOT say WHAT KIND the colliding declarations are, and that is the difference between
 * two causes with two different prices:
 *   companion pair  (class IO + object IO)  -> one name, two real declarations
 *   type parameter  (class A + method A)    -> a BINDING shadowing a declaration
 *   overload        (two `def map`)         -> one name, many bodies
 * So the probe parses the SAME population through the engine's own `parseFile` — the same call the
 * gate makes — and builds the project-scoped name -> kinds map the gate builds internally but never
 * prints per edge.
 *
 * THE CONTRACT THIS FILE KEEPS: the counts must PARTITION the residual exactly. If the classes sum
 * to anything other than the measured residual the probe exits 1 and prints the shortfall, because a
 * census whose counts do not close is not a census.
 */
import { readFileSync, existsSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { parseFile } from "../../../src/ast/pool-worker"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..", "..")
const CR = process.env.BB_CORPUS_ROOT
if (!CR) { console.error("BB_CORPUS_ROOT is not set — refusing to guess a corpus"); process.exit(2) }
const DUMP = process.argv[2]
const OUT = process.argv[3]
if (!DUMP || !OUT) { console.error("usage: scala-cause-census.ts <dumpFile> <outFile>"); process.exit(2) }
const EXTS = ["scala", "sbt", "sc"]

// ── THE CERTIFIED PLATFORM NAMES, read from the ANALYZER rather than restated ────────────────────
// SDJ-19 certifies a CLOSED list of bare primitive spellings. A census that hardcoded its own copy
// would drift from the analyzer the moment the list changed, so the list is lifted from the source
// and the lift is CHECKED (a failed lift refuses the run rather than classifying nothing).
const ANALYZER_SRC = readFileSync(path.join(ROOT, "src/ast/real-scala-analyzer.ts"), "utf8")
const PLATFORM_MATCH = ANALYZER_SRC.match(/const SCALA_PLATFORM_BARE_TYPES: readonly string\[\] = \[([\s\S]*?)\]/)
const PLATFORM_NAMES = new Set(
  (PLATFORM_MATCH ? PLATFORM_MATCH[1] : "").match(/"([A-Za-z][A-Za-z0-9_]*)"/g)?.map((s) => s.replace(/"/g, "")) ?? [],
)
if (PLATFORM_NAMES.size === 0) { console.error("REFUSED — could not lift the platform name list from the analyzer"); process.exit(3) }

// ── THE PROJECT SCOPED DECLARATION MAP, built the way the gate builds it ─────────────────────────
const repos = []
for (const name of execFileSync("ls", [CR], { encoding: "utf8" }).split("\n").filter(Boolean).sort()) {
  const dir = path.join(CR, name)
  if (!existsSync(path.join(dir, ".git"))) continue
  let files = []
  try {
    files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
  } catch { continue }
  const mine = files.filter((f) => EXTS.some((e) => f.toLowerCase().endsWith("." + e)))
  if (mine.length > 0) repos.push({ name, dir, files: mine })
}

type Decl = { kinds: Set<string>; files: Set<string> }
const decls = new Map<string, Map<string, Decl>>()   // repo -> name -> Decl
const repoOf = new Map<string, string>()             // absolute file -> repo
let parsedFiles = 0
for (const r of repos) {
  const m = new Map<string, Decl>()
  decls.set(r.name, m)
  for (const rel of r.files) {
    const abs = path.join(r.dir, rel)
    repoOf.set(abs, r.name)
    let res: any
    try { res = await parseFile(abs, detectLanguageFromPath(abs) as any) } catch { continue }
    parsedFiles++
    for (const s of res?.symbols ?? []) {
      const n = String(s?.name ?? "")
      if (!n) continue
      let d = m.get(n)
      if (!d) { d = { kinds: new Set(), files: new Set() }; m.set(n, d) }
      d.kinds.add(String(s?.kind ?? "unknown"))
      d.files.add(abs)
    }
  }
}

// ── THE DUMP ROWS, classified ────────────────────────────────────────────────────────────────────
const lines = readFileSync(DUMP, "utf8").split("\n")
const cls: Record<string, Record<string, number>> = {}
const bump = (type: string, cause: string, n = 1) => {
  ;(cls[type] ??= {})[cause] = (cls[type][cause] ?? 0) + n
}
const detail: Array<[string, string, string]> = []
let rows = 0
for (const line of lines) {
  if (!line.startsWith("DUMP\t")) continue
  const f = line.split("\t")
  if (f.length < 5) continue
  const [, type, outcome, tgt, where] = f
  if (outcome !== "ambBoth" && outcome !== "ambDeclOnly" && outcome !== "unresolved") continue
  rows++
  const abs = where.slice(0, where.lastIndexOf(":"))
  const repo = repoOf.get(abs) ?? null
  const d = repo ? decls.get(repo)?.get(tgt) : undefined
  const kindList = d ? [...d.kinds].sort() : []
  const hasClass = kindList.some((k) => /^(class|interface|enum|type)$/i.test(k))
  const hasModule = kindList.some((k) => /^(module|object)$/i.test(k))
  const hasType = kindList.some((k) => /^type$/i.test(k))
  const nFiles = d ? d.files.size : 0

  let cause: string
  // ★ A PLATFORM NAME IS ONLY A PLATFORM NAME WHERE THE PROJECT DECLARES NOTHING UNDER IT.
  // MEASURED AND CAUGHT IN THIS FILE'S OWN FIRST RUN: `scala3` is the Scala compiler AND its
  // standard library, so `library/src/scala/Unit.scala` DECLARES `Unit` — and a census keyed on the
  // spelling alone labelled 82,802 `references` rows "platform name" when every one of them names a
  // real project declaration (63,300 of them `ambBoth`, i.e. the project declares it MORE THAN ONCE,
  // which a name that is "not in the project" cannot be). This is the lane's own recorded lesson —
  // "a grep on a name is not evidence" — applied to a closed list instead of a grep. The list is
  // still the right test; the DECLARATION COUNT is what decides whether the claim applies.
  if (tgt === "*") cause = "kindProjectorPlaceholder"
  else if (PLATFORM_NAMES.has(tgt) && !d) cause = "platformName"
  else if (type === "decorates") cause = "externalAnnotation"
  else if (outcome === "unresolved") {
    // DECLARED NOWHERE IN ITS PROJECT. Split by what the SPELLING can be: a dotted spelling cannot
    // be a project declaration's own name (declarations are keyed bare), so it is import-shaped.
    if (tgt.includes(".")) cause = "dottedNotDeclared"
    else if (/^[a-z]/.test(tgt)) cause = "memberLeafOrLocal"
    else cause = "bareTypeNotDeclared"
  } else {
    // DECLARED 2+ TIMES. The KIND of the colliding set is the cause.
    if (hasClass && hasModule) cause = "companionObjectPair"
    else if (hasType) cause = "typeParameterShadow"
    else if (nFiles === 1) cause = "overloadInOneFile"
    else cause = "nameCollisionAcrossFiles"
  }
  bump(type, cause)
  if (detail.length < 400000) detail.push([type, cause, tgt])
}

const sum = Object.values(cls).reduce((a, m) => a + Object.values(m).reduce((x, y) => x + y, 0), 0)
const result = {
  instrument: "script/m14/tmp/scala-cause-census.ts",
  dump: path.basename(DUMP),
  parsedFiles,
  platformNamesLifted: [...PLATFORM_NAMES].sort(),
  rowsRead: rows,
  closedSum: sum,
  closes: sum === rows,
  byType: cls,
}
writeFileSync(OUT, JSON.stringify(result, null, 2))
console.log(`parsed ${parsedFiles} file(s); platform names lifted (${PLATFORM_NAMES.size}): ${[...PLATFORM_NAMES].sort().join(",")}`)
console.log(`residual rows read ${rows}; classified ${sum}; ${sum === rows ? "PARTITION CLOSES" : `*** SHORT BY ${rows - sum} ***`}`)
for (const t of Object.keys(cls).sort((a, b) => Object.values(cls[b]).reduce((x, y) => x + y, 0) - Object.values(cls[a]).reduce((x, y) => x + y, 0))) {
  const total = Object.values(cls[t]).reduce((x, y) => x + y, 0)
  console.log(`\n${t}  (${total})`)
  for (const [c, n] of Object.entries(cls[t]).sort((a, b) => b[1] - a[1])) console.log(`   ${String(n).padStart(7)}  ${c}`)
}
process.exit(sum === rows ? 0 : 1)
