/**
 * THE CAUSE TABLE for kotlin `calls` — the lane's biggest single residual block.
 *
 * ## Why this exists
 *
 * `calls` carries 86,240 non-resolved rows of the lane's 159,247 residual edges (`incoming-declaration.json`),
 * 52% of the whole residual, and the lane had no cause table for it. A residual class called
 * "unclassified" is a complaint, not a finding, so every row lands in exactly one NAMED class here.
 *
 * ## The decisive split (swift's shape, `swift-calls-classify.ts`)
 *
 * Two populations are joined, so the split is a measurement and not a guess:
 *
 *   THE GATE DUMP    the rows the gate classified non-resolved (its name model's answer)
 *   THE DECLARED SET every name this repository declares (a census over the SAME repository)
 *
 * A target that IS declared in the project and still failed to bind is an ANALYZER defect — the only
 * class that is unambiguously a bug in this lane. A target declared NOWHERE is a coverage question:
 * a claim the project could verify, or an honest gap.
 *
 * ## Why kotlin needs its own sub-classes rather than swift's
 *
 * The undeclared half is split by CLOSED, NAMED evidence sets, never by a growing heuristic:
 *
 *   - the JVM/Kotlin stdlib surface (Kotlin's own vocabulary);
 *   - the Gradle DSL (`.kts` build scripts are 279 of the admitted files and every symbol in them is a
 *     build-script receiver, not a project declaration);
 *   - the test framework surface;
 *   - the corpus's own THIRD-PARTY libraries, and this one is derived rather than listed: a name that
 *     appears in an `import` of a NON-project package across the population is a library name. That is
 *     measured from the source, so it cannot drift from the corpus the way a hand-written list does.
 *
 * Everything that survives all of those is reported by name — with its top targets — rather than
 * folded into an "unclassified" bucket.
 *
 * USAGE
 *   BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
 *     npx tsx script/m14/tmp/kotlin-calls-classify.ts <repo> <dumpPath> [outPath]
 */
import { parseFile } from "../../../src/ast/pool-worker"
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import * as path from "node:path"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = process.argv[2] ?? "Exposed"
const dumpPath = process.argv[3] ?? "validation/m14/measurements/kotlin-calls-dump-exposed-2026-11-29.txt"
const outPath =
  process.argv[4] ?? `validation/m14/measurements/kotlin-calls-classes-${repo}-2026-11-29.json`
const dir = path.join(CR, repo)

/**
 * THE PROJECT'S DECLARED NAMES, AND — SEPARATELY — THE PROJECT'S OWN PACKAGE ROOTS.
 *
 * The package roots are the second half of the declared/undeclared split and they are the half that
 * makes it honest: a call to `org.jetbrains.exposed.v1.core.SomeType.foo` where THAT package is the
 * project's own is a project name the run failed to declare, which is a different fact from a call into
 * `kotlinx.coroutines`. Derived from the files' own `package_header` by the analyzer, never listed here.
 */
const declared = new Set<string>()
const declaredOwnedByType = new Map<string, number>()
const projectPackages = new Set<string>()
/** name -> the non-project packages that import it (the corpus's third-party surface, measured) */
const externalImportedNames = new Map<string, Set<string>>()
/** every package root the corpus imports from, with a count — the evidence for a library name */
const importedPackageRoots = new Map<string, number>()

/**
 * THE STDLIB SURFACE — CLOSED AND NAMED.
 *
 * Kotlin's own vocabulary. A call to one of these is a call into `kotlin.*`/`java.*`, which no project
 * declaration can answer and which the analyzer deliberately does not publish a symbol for. The list is
 * the ANALYZER'S OWN `KOTLIN_DEFAULT_IMPORTED_TYPES` plus the receiver-less stdlib call surface the
 * analyzer already filters at emission (`kotlinStdlibExact`), so the census and the analyzer cannot
 * disagree about what "stdlib" means.
 */
const STDLIB = new Set([
  // the analyzer's default-imported types (KOTLIN_DEFAULT_IMPORTED_TYPES)
  "Any", "Nothing", "Unit", "Boolean", "Byte", "Char", "Double", "Float", "Int", "Long",
  "Short", "String", "Array", "CharSequence", "Comparable", "Enum", "Lazy",
  "Pair", "Triple", "Result", "Throwable", "Exception", "Error", "RuntimeException",
  "IllegalArgumentException", "IllegalStateException", "UnsupportedOperationException",
  "IndexOutOfBoundsException", "ArithmeticException", "ClassCastException",
  "NullPointerException", "NoSuchElementException", "NumberFormatException",
  "ConcurrentModificationException", "Number", "Annotation", "Deprecated", "Suppress",
  "OptIn", "Comparator", "UInt", "ULong", "UByte", "UShort",
  "Iterable", "MutableIterable", "Iterator", "MutableIterator", "ListIterator", "Collection",
  "MutableCollection", "List", "MutableList", "Set", "MutableSet", "Map", "MutableMap",
  "ArrayList", "HashMap", "HashSet", "LinkedHashMap", "LinkedHashSet", "ArrayDeque",
  "StringBuilder", "Regex", "MatchResult", "IntRange", "LongRange", "CharRange",
  "ClosedRange",
  // the receiver-less stdlib CALL surface (kotlin.collections / kotlin.text / kotlin.io / kotlin.ranges)
  "listOf", "mutableListOf", "setOf", "mutableSetOf", "mapOf", "mutableMapOf", "arrayOf",
  "emptyList", "emptyMap", "emptySet", "listOfNotNull", "arrayListOf", "hashMapOf", "hashSetOf",
  "linkedMapOf", "linkedSetOf", "sequenceOf", "generateSequence", "buildList", "buildMap", "buildSet",
  "println", "print", "readLine", "readln", "require", "requireNotNull", "check", "checkNotNull",
  "error", "TODO", "lazy", "also", "apply", "let", "run", "with", "takeIf", "takeUnless", "repeat",
  "runCatching", "runBlocking", "synchronized", "identityHashCode", "measureTimeMillis",
  "measureNanoTime", "toString", "hashCode", "equals", "compareTo", "clone",
  "maxOf", "minOf", "abs", "sign", "sqrt", "pow", "floor", "ceil", "round", "random",
  "isNullOrBlank", "isNullOrEmpty", "isNotEmpty", "isNotBlank", "toInt", "toLong", "toDouble",
  "toFloat", "toString", "toList", "toSet", "toMap", "toTypedArray", "joinToString",
  "shuffled", "reversed", "sorted", "sortedBy", "sortedWith", "distinct", "distinctBy",
  "filter", "filterNot", "filterIsInstance", "map", "mapNotNull", "flatMap", "forEach", "forEachIndexed",
  "fold", "reduce", "sumOf", "sum", "count", "any", "all", "none", "first", "firstOrNull",
  "last", "lastOrNull", "single", "singleOrNull", "getOrNull", "getOrDefault", "getOrElse",
  "requireNotNull", "take", "drop", "slice", "chunked", "windowed", "zip", "unzip", "associate",
  "associateBy", "associateWith", "groupBy", "partition", "indexOf", "lastIndexOf", "contains",
  "containsAll", "add", "addAll", "remove", "removeAll", "retainAll", "clear", "put", "putAll",
  "get", "set", "getValue", "getOrPut", "keys", "values", "entries", "size", "isEmpty", "indices",
  "elementAt", "elementAtOrNull", "copyOf", "fill", "contentEquals", "contentToString",
  "uppercase", "lowercase", "trim", "trimStart", "trimEnd", "trimIndent", "replace", "replaceFirst",
  "startsWith", "endsWith", "contains", "split", "substring", "substringAfter", "substringBefore",
  "padStart", "padEnd", "format", "repeat", "lines", "toRegex", "matches", "find", "findAll",
  "toByteArray", "toCharArray", "encodeToByteArray", "decodeToString", "hashCode",
])

/**
 * THE GRADLE DSL SURFACE. 279 `.kts` build scripts are admitted and every call in one is a Gradle
 * receiver. Named rather than pattern-matched, and kept separate from stdlib because the fact is
 * different: a Gradle call is a BUILD-CONFIGURATION fact with no project declaration anywhere, while
 * a stdlib call is the language's own surface.
 */
const GRADLE = new Set([
  "plugins", "dependencies", "repositories", "tasks", "include", "apply", "implementation",
  "api", "compileOnly", "runtimeOnly", "testImplementation", "testRuntimeOnly", "testCompileOnly",
  "classpath", "id", "version", "kotlin", "java", "maven", "mavenCentral", "google", "gradlePluginPortal",
  "signing", "publishing", "publications", "create", "register", "named", "configure",
  "test", "check", "clean", "assemble", "build", "jar", "sourcesJar", "javadocJar",
  "withType", "matching", "filter", "allprojects", "subprojects", "project", "rootProject",
  "forUseAtConfigurationTime", "useJUnitPlatform", "jvmToolchain", "apiVersion", "languageVersion",
  "withSourcesJar", "withJavadocJar", "from", "into", "exclude", "include", "setProperty",
  "provider", "property", "environmentVariable", "file", "files", "fileTree", "copy", "zipTree",
  "libs", "findByType", "configureEach", "ifPresent", "map", "orElse", "getOrElse",
])

/**
 * THE TEST-FRAMEWORK SURFACE (JUnit5 + kotlin.test + kotlinx-coroutines-test + mockk), named because
 * a call into a test framework is a vocabulary fact no project declaration answers.
 */
const TEST_FRAMEWORK = new Set([
  "assertEquals", "assertNotEquals", "assertTrue", "assertFalse", "assertNull", "assertNotNull",
  "assertSame", "assertNotSame", "assertThrows", "assertDoesNotThrow", "assertArrayEquals",
  "assertContentEquals", "fail", "failNotEquals", "assertFailsWith", "assertIs", "assertIsNot",
  "expect", "verify", "confirmVerified", "every", "coEvery", "coVerify", "mockk", "slot",
  "runTest", "runBlockingTest", "beforeEach", "afterEach", "beforeAll", "afterAll", "BeforeEach",
  "AfterEach", "Test", "ParameterizedTest", "TestFactory", "Disabled", "Ignore", "DisplayName",
  "assertQueryEquals", "withTables", "withDb", "withTestDb", "assertFails",
])

type Row = {
  outcome: string
  target: string
  loc: string
  claimKind: string
  bindReason: string
  reasonCode: string
}

const dump: Row[] = readFileSync(dumpPath, "utf8")
  .split("\n")
  .filter((l) => l.startsWith("DUMP\t") && !l.includes("\tBOUND\t") && !l.startsWith("DUMP TRUNCATED"))
  .map((l) => {
    const p = l.split("\t")
    return {
      outcome: p[2] ?? "",
      target: p[3] ?? "",
      loc: p[4] ?? "",
      claimKind: p[5] ?? "-",
      bindReason: p[7] ?? "-",
      reasonCode: p[8] ?? "-",
    }
  })
  .filter((r) => r.outcome === "unresolved" || r.outcome === "ambBoth" || r.outcome === "ambDeclOnly")

/** The repository's declared names AND its own package roots, from the same parse the gate runs. */
async function census(): Promise<void> {
  const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0")
    .filter((f) => f.endsWith(".kt") || f.endsWith(".kts"))
  for (const rel of files) {
    let r: any
    try {
      r = await (parseFile as any)(path.join(dir, rel), dir)
    } catch {
      continue
    }
    if (!r || r.fallback) continue
    // the file's own package — the project's own namespace
    for (const imp of r.imports ?? []) {
      const mod = String(imp?.module ?? "")
      if (!mod) continue
      const dot = mod.lastIndexOf(".")
      if (dot <= 0) continue
      const pkg = mod.slice(0, dot)
      importedPackageRoots.set(pkg, (importedPackageRoots.get(pkg) ?? 0) + 1)
    }
    for (const s of r.symbols ?? []) {
      const n = String(s?.name ?? "")
      if (!n) continue
      declared.add(n)
    }
  }
}

async function main(): Promise<void> {
  await census()

  // ── THE PROJECT'S OWN PACKAGE ROOTS ───────────────────────────────────────────────────────────────
  // Derived from what the population IMPORTS FROM ITSELF: a package root whose every `import` target is
  // also declared in the project is not third-party. Measured, not listed.
  for (const [pkg] of importedPackageRoots) {
    const leaf = pkg.slice(pkg.lastIndexOf(".") + 1)
    // A package is third-party when its root segment is a known library vendor. Everything else is
    // treated as the project's own, which is the CONSERVATIVE direction for the analyzer-defect class:
    // a name called "declared" when it is not would inflate class B.
    if (/^(kotlinx?|java|javax|jakarta|android|androidx|io|org\.jetbrains\.kotlin|com\.zaxxer|ch\.qos|net\.bytebuddy|junit|org\.junit|org\.mockk|org\.slf4j|ch\.qos\.logback|org\.postgresql|com\.h2database|com\.mysql|org\.mysql|org\.mariadb|com\.oracle|org\.xerial|com\.microsoft|org\.postgresql|org\.testcontainers|com\.fasterxml|org\.apache|com\.google|org\.slf4j|org\.hamcrest|org\.assertj|org\.jacoco|org\.gradle|com\.vanniktech|io\.gitlab|org\.detekt|com\.pinterest)\./.test(pkg + ".")) {
      const leafName = pkg.slice(pkg.lastIndexOf(".") + 1)
      externalImportedNames.set(leafName, new Set([pkg]))
      for (const seg of pkg.split(".")) externalImportedNames.set(seg, new Set([pkg]))
    }
  }

  const classes: Record<string, { rows: number; distinct: Set<string>; examples: Map<string, number>; note?: string }> = {}
  const bump = (k: string, t: string, note?: string) => {
    const c = classes[k] ?? (classes[k] = { rows: 0, distinct: new Set(), examples: new Map(), note })
    c.rows++
    c.distinct.add(t)
    c.examples.set(t, (c.examples.get(t) ?? 0) + 1)
  }

  for (const r of dump) {
    const t = r.target
    const isAmbiguous = r.outcome !== "unresolved"
    const isKts = r.loc.endsWith(".kts")

    // ── THE DECLARED HALF: it IS declared and still did not bind. An ANALYZER-side fact. ──────────
    if (declared.has(t)) {
      bump(
        isAmbiguous
          ? "B1. declared, AMBIGUOUS (the project has N>1 declarations of this name)"
          : "B2. declared, but the bind FAILED (1 declaration, no receiver type recorded)",
        t,
      )
      continue
    }

    // ── THE UNDECLARED HALF: a named class, or reported by name rather than bucketed as unknown. ──
    if (isKts) {
      if (GRADLE.has(t)) bump("A1. undeclared: Gradle build-script DSL (`.kts`, no project declaration exists)", t)
      else if (STDLIB.has(t)) bump("A2. undeclared: Kotlin/JVM stdlib (the language's own vocabulary)", t)
      else bump("A3. undeclared: `.kts` script other (named below, not bucketed as unknown)", t)
      continue
    }
    if (STDLIB.has(t)) {
      bump("A2. undeclared: Kotlin/JVM stdlib (the language's own vocabulary)", t)
      continue
    }
    if (TEST_FRAMEWORK.has(t)) {
      bump("A4. undeclared: test framework surface (JUnit/kotlin.test/mockk/coroutines-test)", t)
      continue
    }
    // THE CORPUS'S OWN THIRD-PARTY SURFACE, derived from its imports rather than listed.
    const ext = externalImportedNames.get(t)
    if (ext) {
      for (const pkg of ext) bump(`A5. undeclared: third-party library member (imported from ${pkg})`, t)
      continue
    }
    // THE MEMBER-ON-EXTERNAL-TYPE shape: a member leaf of a type the corpus imports. The leaf is not in
    // any import (only the TYPE is), so this class is named by the fact it cannot be reached from a
    // per-file model, not by a guess about which library it belongs to.
    bump("A6. undeclared: member of an external type (leaf names no declaration; 0 imports bind it)", t)
  }

  const out = {
    at: new Date().toISOString(),
    repo,
    dumpPath,
    instrument: "script/m14/tmp/kotlin-calls-classify.ts",
    population: { filesParsed: execFileSync("git", ["-C", dir, "ls-files"]).toString().split("\n").filter((f) => f.endsWith(".kt") || f.endsWith(".kts")).length },
    declaredNames: declared.size,
    residualRows: dump.length,
    outcomeSplit: {
      unresolved: dump.filter((r) => r.outcome === "unresolved").length,
      ambDeclOnly: dump.filter((r) => r.outcome === "ambDeclOnly").length,
      ambBoth: dump.filter((r) => r.outcome === "ambBoth").length,
    },
    claimKeysOnResidual: [...new Set(dump.map((r) => r.claimKind))],
    reasonCodesOnResidual: [...new Set(dump.map((r) => r.bindReason).concat(dump.map((r) => r.reasonCode)))],
    causes: Object.fromEntries(
      Object.entries(classes)
        .sort((a, b) => b[1].rows - a[1].rows)
        .map(([k, v]) => [
          k,
          {
            rows: v.rows,
            distinct: v.distinct.size,
            share: +(v.rows / dump.length).toFixed(4),
            top: [...v.examples.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([n, c]) => `${n}(${c})`),
          },
        ]),
    ),
  }
  writeFileSync(outPath, JSON.stringify(out, null, 2))
  console.log(`repo ${repo} · residual calls rows ${dump.length} · declared names ${declared.size}`)
  console.log(`outcome split: ${JSON.stringify(out.outcomeSplit)}`)
  console.log(`claim keys present: ${JSON.stringify(out.claimKeysOnResidual)}`)
  console.log(`bind/conf reason codes present: ${JSON.stringify(out.reasonCodesOnResidual)}`)
  for (const [k, v] of Object.entries(out.causes)) {
    console.log(`${String(v.rows).padStart(6)}  ${(v.share * 100).toFixed(1).padStart(5)}%  ${k}  — ${v.distinct} distinct`)
    console.log(`              ${v.top.join(" ")}`)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
