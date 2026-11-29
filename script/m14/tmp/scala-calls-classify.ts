/**
 * THE CAUSE TABLE for scala `calls` — the lane's second-largest residual block.
 *
 * ## Why this exists
 *
 * `calls` carries 123,226 non-resolved rows of the lane's 249,556 residual edges
 * (`incoming-declaration.json`), and the lane had no cause table for it: `references` got one, `calls`
 * did not. A residual class called "unclassified" is a complaint, not a finding, so every row lands in
 * exactly one NAMED class here and the classes sum EXACTLY to the residual.
 *
 * ## The decisive split (kotlin's method, `kotlin-calls-classify.ts`, which came from swift's)
 *
 * Two populations are joined, so the split is a MEASUREMENT and not a guess:
 *
 *   THE GATE DUMP    the rows the gate classified non-resolved (its name model's answer)
 *   THE DECLARED SET every name this repository declares (a census over the SAME repository)
 *
 * A target that IS declared and still failed to bind is an ANALYZER defect — the only class that is
 * unambiguously a bug in this lane. A target declared NOWHERE is a coverage question: a claim the
 * project could verify, or an honest gap. Kotlin measured `B2 = 0` on Exposed and it changed that lane's
 * whole answer; the point of running this is to find out whether scala has the same shape instead of
 * assuming it either way.
 *
 * ## Why scala's sub-classes are not kotlin's
 *
 * Kotlin needed Gradle-DSL and `.kts` classes because 279 of its admitted files are build scripts. Scala
 * has `.sbt` files, and they carry the same shape (an sbt DSL with no project declaration anywhere), so
 * that class exists here for the same measured reason. The stdlib list is SCALA's vocabulary, not
 * kotlin's, and the test surface is scala's (munit / scalatest / scalacheck), derived where possible.
 *
 * The third-party half is DERIVED from the corpus's own non-project imports rather than listed, so it
 * cannot drift from the corpus the way a hand-written list does.
 *
 * USAGE
 *   BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
 *     npx tsx script/m14/tmp/scala-calls-classify.ts <repo> <dumpPath> [outPath]
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = process.argv[2] ?? "cats-effect"
const dumpPath = process.argv[3] ?? resolve(ROOT, "validation/m14/measurements/scala-calls-census-cats-effect-2026-11-29.txt")
const outPath = process.argv[4] ?? resolve(ROOT, `validation/m14/measurements/scala-calls-classes-${repo}-2026-11-29.json`)
const dir = join(CR, repo)

const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const { RealScalaAnalyzer } = await import(resolve(ROOT, "src/ast/real-scala-analyzer"))

const declared = new Set<string>()
/** name -> the non-project packages that NAME it (the corpus's third-party surface, measured) */
const externalImportedNames = new Map<string, Set<string>>()
/** every import path the corpus writes, with a count — the evidence for a library root */
const importedPaths = new Map<string, number>()

/**
 * THE STDLIB SURFACE — CLOSED AND NAMED, scala's own vocabulary.
 *
 * A call to one of these is a call into `scala.*`/`java.*` (or `cats.*`'s own prelude for the FP
 * vocabulary), which no project declaration can answer. Kept separate from the platform-TYPE list the
 * Q2 claim uses because the FACT is different: this is the CALL surface, that is the TYPE surface.
 */
const STDLIB = new Set([
  // scala primitives and core types
  "Any", "AnyRef", "AnyVal", "Nothing", "Null", "Unit", "Boolean", "Byte", "Char", "Double",
  "Float", "Int", "Long", "Short", "String", "Array", "ArrayBuffer",
  // scala collections + the methods they carry
  "List", "Vector", "Seq", "IndexedSeq", "Set", "Map", "Option", "Some", "None", "Either", "Left",
  "Right", "Try", "Success", "Failure", "Tuple2", "Unit", "Iterable", "Iterator", "LazyList",
  "Stream", "Queue", "Stack", "Range", "StringBuilder", "BigDecimal", "BigInt",
  // scala's own call surface (Predef / scala.util)
  "println", "print", "printf", "require", "assert", "assertThrows", "identity", "implicitly",
  "summon", "locally", "todo", "???", "arrowAssoc", "augmentString", "ensuring", "tap",
  "map", "flatMap", "foreach", "filter", "filterNot", "collect", "foldLeft", "foldRight",
  "fold", "reduce", "reduceLeft", "reduceRight", "exists", "forall", "find", "count",
  "head", "headOption", "tail", "last", "lastOption", "init", "take", "takeWhile", "drop",
  "dropWhile", "span", "splitAt", "partition", "groupBy", "sortBy", "sortWith", "sorted",
  "reverse", "distinct", "distinctBy", "zip", "zipWithIndex", "unzip", "mkString", "mkString",
  "isEmpty", "nonEmpty", "size", "length", "contains", "startsWith", "endsWith", "indexOf",
  "appended", "prepended", "concat", "flatten", "toList", "toSeq", "toSet", "toMap", "toVector",
  "toArray", "toOption", "toEither", "getOrElse", "orElse", "fold", "swap", "mapN",
  "copy", "apply", "unapply", "update", "withName", "toString", "hashCode", "equals", "compare",
  // exceptions a project never declares
  "Throwable", "Exception", "RuntimeException", "IllegalArgumentException",
  "IllegalStateException", "UnsupportedOperationException", "IndexOutOfBoundsException",
  "ArithmeticException", "ClassCastException", "NullPointerException", "NoSuchElementException",
  "NumberFormatException", "InterruptedException", "NoSuchMethodException", "CloneNotSupportedException",
  // java.lang / java.util call surface that appears receiver-less
  "Thread", "System", "Math", "Integer", "Long", "Double", "Boolean", "Character", "Object",
  "Class", "Runtime", "ProcessBuilder", "Objects", "Collections", "Arrays", "Comparator",
])

/**
 * THE sbt DSL SURFACE — CLOSED AND NAMED. `.sbt` files are build definitions; every call in one is an
 * sbt receiver, and no project declaration answers it. Kotlin has the identical class for `.kts` and for
 * the identical measured reason (build scripts are admitted files whose calls are a DSL).
 */
const SBT_DSL = new Set([
  "libraryDependencies", "scalacOptions", "scalaVersion", "crossScalaVersions", "Test", "Compile",
  "settingKey", "taskKey", "inputKey", "project", "rootProject", "LocalProject", "file", "baseDirectory",
  "ThisBuild", "Global", "Defaults", "enablePlugins", "aggregate", "dependsOn", "settings", "in",
  "value", "valueOf", "sbtPlugin", "publishTo", "organization", "version", "name", "licenses",
  "developers", "homepage", "scmInfo", "startYear", "javacOptions", "Test", "test", "compile", "run",
  "update", "packagedArtifact", "scalaSource", "sourceDirectory", "resourceDirectory",
  "mimaPreviousArtifacts", "Test", "console", "testOnly", "resolvers", "sonatypeSnapshots",
  "sonatypeReleases", "addCompilerPlugin", "ifScalaVersionIs", "tlVersionIntroduced", "githubWorkflowUseSecret",
  // measured on cats-effect's build.sbt, verified per-target rather than pattern-matched:
  "exclude", "excludeDependencies", "excludeAll", "withSources", "withJavadoc", "withPomMetadata",
  "headerLicense", "headerLicenseStyle", "startYear", "mimaBinaryIssueFilters", "mimaPreviousArtifacts",
  "Test", "IntegrationTest", "Compile", "Provided", "Optional", "Provided",
])

/**
 * THE TEST-FRAMEWORK SURFACE (munit / scalatest / scalacheck / utest / specs2), named because a call
 * into a test framework is a vocabulary fact no project declaration answers.
 */
const TEST_FRAMEWORK = new Set([
  "assertEquals", "assertNotEquals", "assertTrue", "assertFalse", "assertNull", "assertNotNull",
  "assertSame", "assertNotSame", "assertThrows", "intercept", "assertNoDiff", "assertIO",
  "clue", "fail", "succeed", "cancel", "ignore", "test", "testF", "testAsync", "suite",
  "beforeAll", "afterAll", "beforeEach", "afterEach", "before", "after", "around",
  "it", "should", "must", "in", "when", "given", "forAll", "forEvery", "check", "property",
  "prop", "Gen", "Arbitrary", "Shrink", "Reflectively", "taggedAs", "expect", "eventually",
  "sync", "snapshot", "assertResult", "assertTypeError", "assertCompiles", "assume", "assumeTrue",
])

type Row = { outcome: string; target: string; loc: string }

const dump: Row[] = readFileSync(dumpPath, "utf8")
  .split("\n")
  .filter((l) => l.startsWith("DUMP\t") && !l.startsWith("DUMP TRUNCATED"))
  .map((l) => {
    const p = l.split("\t")
    return { outcome: p[2] ?? "", target: p[3] ?? "", loc: p[4] ?? "" }
  })
  .filter((r) => r.outcome === "unresolved" || r.outcome === "ambBoth" || r.outcome === "ambDeclOnly")

function walk(d: string, out: string[] = []): string[] {
  let entries: string[]
  try { entries = readdirSync(d) } catch { return out }
  entries.sort()
  for (const e of entries) {
    if (e === ".git" || e === "target" || e === "node_modules") continue
    const p = join(d, e)
    let st
    try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out)
    else if (/\.(scala|sc|sbt)$/.test(e) && st.size <= 1048576) out.push(p)
  }
  return out
}

/** The repository's declared names AND its import surface, from the same analyzer the gate runs. */
const files = walk(dir)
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
      if (n) declared.add(n)
    }
    for (const imp of out.imports ?? []) {
      const mod = String(imp?.module ?? imp?.path ?? "")
      if (!mod) continue
      importedPaths.set(mod, (importedPaths.get(mod) ?? 0) + 1)
    }
  } catch { continue }
}

/**
 * THE PROJECT'S OWN PACKAGE ROOTS, derived from the files' own `package` declarations — measured, never
 * listed. A call to `<ownRoot>.<Type>.foo` is the project's OWN name, so it must never be classified as
 * third-party; that is the conservative direction for the analyzer-defect class, because calling a name
 * "declared" when it is not would inflate it.
 */
const ownRoots = new Set<string>()
const SOURCE_ROOT = /\/(src|test|it)\/(main|test)\//i
for (const f of files) {
  const rel = f.slice(dir.length + 1)
  const dirPart = rel.slice(0, Math.max(rel.lastIndexOf("/"), 0))
  const m = rel.match(SOURCE_ROOT)
  if (m) {
    // `<module>/src/main/scala/com/acme/foo/Bar.scala` -> `com.acme.foo`
    const after = dirPart.slice(dirPart.indexOf(m[0]) + m[0].length)
    const segs = after.split("/").filter((s) => s && s !== "scala" && s !== "java" && s !== "scala-2" && s !== "scala-3")
    if (segs.length) ownRoots.add(segs[0]!)
  }
}
// BUG FOUND AND FIXED (2026-11-29): a second loop here added `src/main/<X>`'s X as an "own root",
// which for every scala module is the literal SOURCE DIRECTORY `scala` — so `scala` was recorded as
// the project's own package namespace. It happened not to change a count here (A2 checks the stdlib
// list BEFORE the external test, so `scala.*` names were already claimed), but it is exactly the
// kind of derived-evidence defect that silently swallows a class later. The first loop is correct:
//   core/shared/src/main/scala/cats/effect/IO.scala -> after src/main/ = scala/cats/effect
//   drop the source-dir segment `scala`             -> own root `cats`
// and there must be no second rule that disagrees with it.

/** A package path is third-party when its ROOT segment is not the project's own. */
function externalsFor(name: string): string[] {
  const out: string[] = []
  for (const [p] of importedPaths) {
    const segs = p.split(".")
    if (!segs.includes(name)) continue
    const rootSeg = segs[0] ?? ""
    if (!rootSeg || ownRoots.has(rootSeg)) continue
    out.push(p)
  }
  return out
}

const classes: Record<string, { rows: number; distinct: Set<string>; examples: Map<string, number> }> = {}
const bump = (k: string, t: string) => {
  const c = classes[k] ?? (classes[k] = { rows: 0, distinct: new Set(), examples: new Map() })
  c.rows++
  c.distinct.add(t)
  c.examples.set(t, (c.examples.get(t) ?? 0) + 1)
}

for (const r of dump) {
  const t = r.target
  const isAmbiguous = r.outcome !== "unresolved"
  // THE LOC CARRIES A `:line` SUFFIX (`.../build.sbt:460`), so a bare `endsWith(".sbt")` on it
  // NEVER MATCHES. Found by verifying the top A6 target (`exclude`, 252 rows) by hand: it is an
  // sbt DSL call in build.sbt, not a member of an external type. Stripping the suffix is the fix,
  // and the class it recovers is NAMED rather than left in a catch-all.
  const isSbt = /\.[a-z]*sbt:\d+$/.test(r.loc) || r.loc.replace(/:\d+$/, "").endsWith(".sbt")

  // ── THE DECLARED HALF: it IS declared and still did not bind. An ANALYZER-side fact. ──────────
  if (declared.has(t)) {
    bump(isAmbiguous ? "B1. declared, AMBIGUOUS (the project has N>1 declarations of this name)" : "B2. declared, SINGLE declaration, but the bind FAILED — an analyzer defect", t)
    continue
  }

  // ── THE UNDECLARED HALF: a named class, or reported by name rather than bucketed as unknown. ──
  if (isSbt) {
    bump(SBT_DSL.has(t) ? "A1. undeclared: sbt build-definition DSL (`.sbt`, no project declaration exists)" : "A7. undeclared: `.sbt` script other (named below, not bucketed as unknown)", t)
    continue
  }
  if (SBT_DSL.has(t)) { bump("A1. undeclared: sbt build-definition DSL (`.sbt`, no project declaration exists)", t); continue }
  if (STDLIB.has(t)) { bump("A2. undeclared: scala/JVM stdlib (the language's own vocabulary)", t); continue }
  if (TEST_FRAMEWORK.has(t)) { bump("A4. undeclared: test framework surface (munit/scalatest/scalacheck)", t); continue }
  const ext = externalsFor(t)
  if (ext.length > 0 && ext.length <= 3) { bump(`A5. undeclared: third-party library member (imported from ${ext[0]})`, t); continue }
  // THE MEMBER-ON-EXTERNAL-TYPE shape: a member leaf of a type the corpus imports. The leaf is not in
  // any import (only the TYPE is), so this class is named by the fact it cannot be reached from a
  // per-file model, not by a guess about which library it belongs to.
  bump("A6. undeclared: member of an external type (leaf names no declaration; no import binds it)", t)
}

const total = dump.length
const out = {
  at: new Date().toISOString(),
  repo,
  dumpPath,
  instrument: "script/m14/tmp/scala-calls-classify.ts",
  dumpTruncated: /DUMP TRUNCATED/.test(readFileSync(dumpPath, "utf8")),
  population: { filesParsed: parsed, filesOnDisk: files.length },
  declaredNames: declared.size,
  ownPackageRoots: [...ownRoots].sort(),
  residualRows: total,
  outcomeSplit: {
    unresolved: dump.filter((r) => r.outcome === "unresolved").length,
    ambDeclOnly: dump.filter((r) => r.outcome === "ambDeclOnly").length,
    ambBoth: dump.filter((r) => r.outcome === "ambBoth").length,
  },
  sumCheck: Object.values(classes).reduce((a, c) => a + c.rows, 0) === total ? "EXACT" : "MISMATCH",
  causes: Object.fromEntries(
    Object.entries(classes)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, v]) => [k, {
        rows: v.rows,
        distinct: v.distinct.size,
        share: +((v.rows / total) * 100).toFixed(2),
        top: [...v.examples.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([n, c]) => `${n}(${c})`),
      }]),
  ),
}
writeFileSync(outPath, JSON.stringify(out, null, 2))
console.log(`repo ${repo} · residual calls rows ${total} · declared names ${declared.size} · files ${parsed}/${files.length}`)
console.log(`dump truncated: ${out.dumpTruncated} · outcome split: ${JSON.stringify(out.outcomeSplit)}`)
console.log(`CLOSURE: sum(classes)=${Object.values(classes).reduce((a, c) => a + c.rows, 0)} vs rows=${total} -> ${out.sumCheck}`)
console.log("")
for (const [k, v] of Object.entries(out.causes)) {
  console.log(`${String(v.rows).padStart(6)}  ${String(v.share).padStart(5)}%  ${k}  — ${v.distinct} distinct`)
  console.log(`              ${v.top.join(" ")}`)
}
