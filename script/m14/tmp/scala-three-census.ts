/**
 * SCALA — ONE CLASSIFIER FOR THE THREE UNCENSUSED BLOCKS: `instantiates`, `uses`, `extends`.
 *
 * ## Why one script and not three
 *
 * The three types fail for the same reason and are resolved by the same join, so a single classifier
 * keeps them comparable: every row lands in exactly one NAMED class, per type, and the classes sum
 * EXACTLY to that type's residual. The method is kotlin's (dump JOINED against a declared censuses over
 * the same repository), already proved on this lane's `references` and `calls` tables.
 *
 * ## The classes, and what each one PRICES
 *
 *   D1  declared, AMBIGUOUS (N>1 declarations of the name)   -> a collision; needs a receiver/owner channel
 *   D2  declared, SINGLE declaration, bind FAILED            -> AN ANALYZER DEFECT (the only fixable class)
 *   E1  undeclared, bare platform type name                  -> the SDJ-19 claim already covers the
 *                                                              references surface; a different type here
 *                                                              would need its own census
 *   E2  undeclared, dotted path under a root the project or   -> project-internal / shared-root; NOT
 *       another admitted corpus declares                        claimable (the `cats` shared-root finding)
 *   E3  undeclared, dotted path under a root declared         -> CLAIMABLE, priced by count
 *       NOWHERE in the admitted population
 *   E4  undeclared, bare name declared nowhere                -> third-party/stdlib member leaf: a floor
 *
 * ## Usage
 *
 *   npx tsx script/m14/tmp/scala-three-census.ts
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPO = "cats-effect"
const DIR = join(CR, REPO)

const { ASTEngine } = await import(resolve(ROOT, "src/ast/engine"))
const { RealScalaAnalyzer } = await import(resolve(ROOT, "src/ast/real-scala-analyzer"))

const DUMPS: Record<string, string> = {
  instantiates: resolve(ROOT, "validation/m14/measurements/scala-instant-census-2026-11-29.txt"),
  uses: resolve(ROOT, "validation/m14/measurements/scala-uses-census-2026-11-29.txt"),
  extends: resolve(ROOT, "validation/m14/measurements/scala-extends-census-2026-11-29.txt"),
}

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

/** The project's declared names (the analyzer's own view — members INCLUDED, which is how the gate counts). */
const declared = new Map<string, number>()
for (const f of walk(DIR)) {
  let content: string
  try { content = readFileSync(f, "utf8") } catch { continue }
  try {
    const { tree } = await ASTEngine.parseTree(f, content)
    const a: any = new RealScalaAnalyzer()
    for (const s of a.analyze(tree.rootNode, content, f).symbols ?? []) {
      const n = String(s?.name ?? "")
      if (n) declared.set(n, (declared.get(n) ?? 0) + 1)
    }
  } catch { continue }
}

/**
 * Package roots AND TYPE names declared by a corpus. TWO measures, because the `imports` census proved
 * one is not enough: `Unique.Token` and `WorkerThread.Metrics` are PROJECT COMPANIONS being named
 * (`X.Y` where X is a declared type), not namespaces, and a package-root-only test calls them
 * claimable. This is the C3b fix from the imports census, applied here rather than re-learned.
 */
function pkgRoots(dir: string): { roots: Set<string>; types: Set<string> } {
  const roots = new Set<string>()
  const types = new Set<string>()
  const re = /^\s*package\s+([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*)/gm
  const typeRe = /^\s*(?:(?:private|protected|final|sealed|abstract|implicit|inline|transparent|case|erased)\s+)*(?:class|trait|object|enum|type)\s+`?([A-Za-z_][A-Za-z0-9_]*)`?/gm
  for (const f of walk(dir)) {
    let c: string
    try { c = readFileSync(f, "utf8") } catch { continue }
    let m: RegExpExecArray | null
    re.lastIndex = 0
    while ((m = re.exec(c)) !== null) roots.add((m[1] ?? "").split(".")[0]!)
    typeRe.lastIndex = 0
    while ((m = typeRe.exec(c)) !== null) { const t = m[1]!; if (t) types.add(t) }
  }
  return { roots, types }
}
const projectDecl = pkgRoots(DIR)
const others = ["scala3", "gql-sangria"]
  .map((r) => ({ r, d: (() => { try { statSync(join(CR, r)); return pkgRoots(join(CR, r)) } catch { return { roots: new Set<string>(), types: new Set<string>() } } })() }))

/**
 * SCALA STDLIB — CLOSED AND NAMED. A `new Some(...)`/`List(...)` names a stdlib type, which is the
 * language's own vocabulary and appears in full-qualified `scala.*` form in the admission corpus. This
 * is NOT the SDJ-19 platform-primitive list (that is the 16 primitive spellings the references claim
 * already certifies); conflating the two would put collection types under a claim whose census never
 * covered them.
 */
const SCALA_STDLIB = new Set([
  "Some", "None", "Option", "Right", "Left", "Either", "Try", "Success", "Failure",
  "List", "Nil", "Vector", "Seq", "IndexedSeq", "Set", "Map", "HashMap", "HashSet",
  "Array", "ArrayBuffer", "StringBuilder", "BigDecimal", "BigInt", "Range", "LazyList",
  "Iterator", "Iterable", "Queue", "Stack", "Tuple2", "Tuple3", "Throwable", "Exception",
  "RuntimeException", "IllegalArgumentException", "IllegalStateException", "Serializable",
  "Product", "AtomicReference", "CountDownLatch", "TimeUnit", "Thread", "UUID",
])

const PLATFORM_BARE = new Set([
  "Unit", "Int", "Long", "Throwable", "Boolean", "String", "Any", "Nothing",
  "Byte", "AnyRef", "Double", "Short", "Float", "Char", "AnyVal", "Null",
])

for (const [type, dumpPath] of Object.entries(DUMPS)) {
  let content: string
  try { content = readFileSync(dumpPath, "utf8") } catch { console.log(`\n### ${type}: DUMP MISSING (${dumpPath})`); continue }
  const rows: Array<{ outcome: string; target: string }> = []
  for (const line of content.split("\n")) {
    if (!line.startsWith("DUMP\t")) continue
    const p = line.split("\t")
    if (p[1] !== type) continue
    const outcome = p[2] ?? ""
    if (outcome === "resolved" || outcome.startsWith("external")) continue
    rows.push({ outcome, target: p[3] ?? "" })
  }
  const classes = new Map<string, { rows: number; top: Map<string, number> }>()
  const bump = (k: string, t: string) => {
    let b = classes.get(k)
    if (!b) classes.set(k, (b = { rows: 0, top: new Map() }))
    b.rows++
    b.top.set(t, (b.top.get(t) ?? 0) + 1)
  }
  for (const r of rows) {
    const t = r.target
    const isAmb = r.outcome !== "unresolved"
    const n = declared.get(t) ?? 0
    if (n > 0) {
      bump(isAmb ? "D1. declared, AMBIGUOUS (N>1 declarations — a collision)" : "D2. declared, SINGLE declaration, bind FAILED — ANALYZER DEFECT", t)
      continue
    }
    const dot = t.indexOf(".")
    if (dot <= 0) {
      bump(PLATFORM_BARE.has(t) ? "E1. undeclared, bare PLATFORM primitive (the SDJ-19 closed list)" : SCALA_STDLIB.has(t) ? "E1b. undeclared, bare SCALA STDLIB type/method (the language's own vocabulary)" : "E4. undeclared, bare name declared nowhere — third-party member leaf, FLOOR", t)
      continue
    }
    const root = t.slice(0, dot)
    if (projectDecl.roots.has(root)) { bump(`E2. undeclared, dotted under PROJECT root '${root}' — project-internal, not claimable`, t); continue }
    if (projectDecl.types.has(root)) { bump(`E2b. undeclared, root '${root}' IS A TYPE THIS PROJECT DECLARES — a COMPANION being named, not a namespace`, t); continue }
    const other = others.find((o) => o.d.roots.has(root) || o.d.types.has(root))
    if (other) { bump(`E2. undeclared, dotted under root '${root}' which corpus '${other.r}' DECLARES — shared-root, not claimable`, t); continue }
    bump(`E3. undeclared, dotted under root '${root}' declared NOWHERE in the admitted population — CLAIMABLE`, t)
  }
  const total = rows.length
  let sum = 0
  console.log(`\n### ${type.toUpperCase()} — ${total} residual rows`)
  for (const [k, v] of [...classes.entries()].sort((a, b) => b[1].rows - a[1].rows)) {
    sum += v.rows
    console.log(`  ${String(v.rows).padStart(5)}  ${((v.rows / total) * 100).toFixed(1).padStart(5)}%  ${k}`)
    console.log(`              ${[...v.top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([x, c]) => `${x}(${c})`).join(" ")}`)
  }
  console.log(`  CLOSURE: ${sum} of ${total} -> ${sum === total ? "EXACT" : "MISMATCH"}`)
}
