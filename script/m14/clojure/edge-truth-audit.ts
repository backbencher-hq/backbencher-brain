/**
 * edge-truth-audit — EVERY ROW'S OWN CLAIM, CHECKED AGAINST THE FILE THAT PUBLISHED IT.
 *
 * The incoming gate asks "does the target name a declaration in the project". That is resolution. This
 * instrument asks the questions a resolved row can still fail, one per type, each mechanical:
 *
 *   exports      the target must be `<this file's namespace>/<a name this file declares>`.
 *                A row naming another namespace, or a name the file does not declare, is wrong even
 *                if some project file happens to declare that identity.
 *   contains     the target must be a symbol this file declares, and the SOURCE must be that symbol's
 *                owner (the namespace, or the type for a member). A contains row whose source is not
 *                the owner of its target is a wrong INCOMING edge for the owner.
 *   overrides    both ends must be member identities (`<owner>/<method>`) — a dot spelling is not a
 *                Clojure identity (`CLJ-D61`) — and the source's owner must be a type this file
 *                declares; the target's owner must be a protocol/interface this file declares and
 *                that REALLY declares the method.
 *   instantiates the target must be a class identity: dotted, or a bare name that the file imported
 *                (`CLJ-D70`) — a bare capitalised name that the file never imports is a written leaf
 *                the project cannot bind.
 *   extends /    same class-identity test as instantiates, plus: the target must not be `nil` (a type
 *   implements   for `extend-protocol`, never a class).
 *   calls/uses   ATTRIBUTION: the source must be the file's namespace, a symbol the file declares, or
 *                a generated lambda spelling (`lambda_<row>_<col>`) the file also declares. A source
 *                that is none of those is an edge attributed to nothing — invisible in every
 *                target-side metric.
 *   any type     DUPLICATES: two identical (type, source, target, line) rows carry one fact twice.
 *
 * Run: BB_CORPUS_ROOT=… bun run script/m14/clojure/edge-truth-audit.ts
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"
import { getParser } from "../../../src/ast/engine"
import { RealClojureAnalyzer } from "../../../src/ast/real-clojure-analyzer"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? join(ROOT, "bb_tests", "repositories")
const EXTS = [".clj", ".cljc", ".cljs", ".edn"]
const CAP = 1024 * 1024

const parser = await getParser("clojure" as any)
const analyzer = new RealClojureAnalyzer()

type Fail = { check: string; type: string; file: string; line: number; source: string; target: string; detail: string }
const fails: Fail[] = []
const counts: Record<string, number> = {}
const rowsByType: Record<string, number> = {}
const add = (check: string) => { counts[check] = (counts[check] ?? 0) + 1 }

const walk = (dir: string, out: string[]) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === ".git" || e.name === "node_modules") continue
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (EXTS.some((x) => e.name.toLowerCase().endsWith(x))) {
      try { if (statSync(p).size <= CAP) out.push(p) } catch { /* gone */ }
    }
  }
}

/** `java.lang`'s class names, as the analyzer's own closed list holds them (CLJ-D70). */
const JAVA_LANG = new Set(`
  Object String StringBuilder StringBuffer CharSequence Number Integer Long Short Byte Double Float
  Boolean Character Math System Thread Runnable Throwable Exception Error RuntimeException
  IllegalArgumentException IllegalStateException IndexOutOfBoundsException NullPointerException
  Class ClassLoader Iterable Comparable Enum Void Process ProcessBuilder ThreadLocal
  ArithmeticException ArrayIndexOutOfBoundsException ClassCastException CloneNotSupportedException
  InterruptedException NoSuchFieldException NoSuchMethodException ReflectiveOperationException
  SecurityException StackTraceElement UnsupportedOperationException Appendable AutoCloseable
  Readable Cloneable Deprecated Override FunctionalInterface SafeVarargs SuppressWarnings
  Package Runtime StrictMath StringIndexOutOfBoundsException TypeNotPresentException
  NegativeArraySizeException NumberFormatException InstantiationException
`.trim().split(/\s+/))

/** the cljs core protocols a `.cljs` file uses by bare name — `cljs.core` refers them implicitly. */
const CLJS_CORE_PROTOCOLS = new Set(`
  IPending IPrintWithWriter ISeqable IIndexed ICollection ICounted ILookup IAssociative IMap
  IVector ISet IStack IList IFn IReduce IKVReduce IEquiv IHash IMeta IWithMeta INamed IAtom
  IDeref IWatchable IWriter IReader IUUID IEncodeClojure IMultiFn IVolatile ICached
  IDrop ISequential ISorted IReversible INext ICloneable IRecord
`.trim().split(/\s+/))

/**
 * A check whose name ends in one of these is REPORTED and never CHARGED: the row is a statement the
 * auditor cannot decide per file (`-candidate`: another file of the same namespace may declare it),
 * or one the language makes legitimately (`-foreign`: a class from outside the project; `-nil-type`:
 * `nil` as a type in `extend-protocol`). Keeping them in the output is the point — a class that is
 * not charged is still a class someone may want to read.
 */
const INFO_SUFFIXES = ["-candidate", "-foreign", "-nil-type"]

const classShape = (t: string): boolean => {
  const last = t.slice(t.lastIndexOf(".") + 1)
  const c = last.charCodeAt(0)
  return last.length > 0 && c >= 65 && c <= 90
}

const files: string[] = []
for (const repo of readdirSync(CORPUS).sort()) {
  const dir = join(CORPUS, repo)
  let ok = false
  try { ok = statSync(dir).isDirectory() } catch { ok = false }
  if (ok) walk(dir, files)
}

let analysed = 0
for (const f of files.sort()) {
  let content = ""
  try { content = readFileSync(f, "utf8") } catch { continue }
  const tree = parser.parse(content)
  if (!tree) continue
  let res: any
  try { res = analyzer.analyze(tree.rootNode as any, content, f) } catch { tree.delete?.(); continue }
  tree.delete?.()
  analysed++
  const rel = relative(CORPUS, f)
  const symbols: any[] = res.symbols ?? []
  const ns = String(symbols.find((s) => s.kind === "module")?.name ?? "")
  /**
   * name -> EVERY declaration of it in this file (owner, kind, qualified name).
   *
   * THE FIRST VERSION OF THIS AUDIT STORED ONE ENTRY PER NAME, and that alone produced four classes
   * of false positive it then reported as defects: `(def n …)` under two `ns` forms, a method
   * declared on a protocol AND implemented on a record, a protocol's `handle` beside a record's
   * `handle`, and an export from the file's second namespace. A name is not a declaration — the same
   * lesson the fleet keeps paying for — so the map is a LIST and every check asks "does ANY
   * declaration answering to this name satisfy the claim".
   */
  const decls = new Map<string, Array<{ owner: string; kind: string; qname: string }>>()
  for (const s of symbols) {
    const n = String(s.name)
    const arr = decls.get(n) ?? []
    arr.push({ owner: String(s.ownerName ?? ""), kind: String(s.kind), qname: String(s.qualifiedName ?? "") })
    decls.set(n, arr)
  }
  const declares = (n: string): boolean => (decls.get(n)?.length ?? 0) > 0
  /** does any declaration of `n` have this owner? */
  const declaresUnder = (n: string, owner: string): boolean => (decls.get(n) ?? []).some((d) => d.owner === owner)
  /** the file's EVERY namespace (`(ns a)` then `(in-ns 'b)` means two, and both may export) */
  const namespaces = new Set<string>()
  for (const s of symbols) if (String(s.kind) === "module") namespaces.add(String(s.name))
  const typeOwners = new Set<string>()
  for (const s of symbols) {
    const k = String(s.kind)
    if (k === "class" || k === "interface") {
      const q = String(s.qualifiedName ?? "")
      typeOwners.add(q)
      typeOwners.add(q.replace("/", "."))
      typeOwners.add(String(s.name))
      if (s.ownerName) { typeOwners.add(String(s.ownerName)) }
    }
  }
  // protocol/type members: owner -> set of method names
  const membersOf = new Map<string, Set<string>>()
  for (const s of symbols) {
    const o = String(s.ownerName ?? "")
    if (!o) continue
    const set = membersOf.get(o) ?? new Set<string>()
    set.add(String(s.name))
    membersOf.set(o, set)
    membersOf.set(o.replace(/\./g, "/"), set)
  }
  /** the names this file's libspecs bring into scope (`:refer`/`:only`/`:rename`, prefix lists too) */
  const referredNames = new Set<string>()
  for (const im of res.imports ?? []) {
    for (const it of im?.items ?? []) {
      const n = String(it)
      if (n && n !== "*") referredNames.add(n)
    }
  }
  const importedClasses = new Set<string>()
  for (const s of symbols) void s
  // classes the file imported: read from the `imports` items plus the class-shaped symbols
  for (const im of res.imports ?? []) {
    const mod = String(im?.module ?? "")
    for (const it of im?.items ?? []) {
      const n = String(it)
      if (n && classShape(n)) importedClasses.add(`${mod}.${n}`)
    }
    if (classShape(mod.slice(mod.lastIndexOf(".") + 1)) && mod.includes(".")) importedClasses.add(mod)
  }

  const seen = new Set<string>()
  for (const r of res.relationships ?? []) {
    const type = String(r.type)
    const src = String(r.source ?? "")
    const tgt = String(r.target ?? "")
    const line = Number(r.line_number ?? 0)
    rowsByType[type] = (rowsByType[type] ?? 0) + 1
    const key = `${type}|${src}|${tgt}|${line}`
    if (seen.has(key)) { add(`${type}.duplicate`); fails.push({ check: `${type}.duplicate`, type, file: rel, line, source: src, target: tgt, detail: "" }) }
    else seen.add(key)

    if (type === "exports") {
      if (namespaces.size === 0) { add("exports.no-namespace"); continue }
      // `clojure.core//` is the DIVISION var: its owner is everything before the FIRST slash, and
      // `lastIndexOf` would hand back `clojure.core/`.
      const ownerNs = tgt.endsWith("//") ? tgt.slice(0, tgt.indexOf("/")) : tgt.slice(0, tgt.lastIndexOf("/"))
      if (!namespaces.has(ownerNs)) {
        add("exports.foreign-namespace"); fails.push({ check: "exports.foreign-namespace", type, file: rel, line, source: src, target: tgt, detail: `file declares ${[...namespaces].join(",")}` })
      } else {
        // `ns//` is the division var: `lastIndexOf` hands back an empty leaf
        const leaf = tgt.endsWith("//") ? "/" : tgt.slice(tgt.lastIndexOf("/") + 1)
        if (!declares(leaf)) {
          add("exports.undeclared-name"); fails.push({ check: "exports.undeclared-name", type, file: rel, line, source: src, target: tgt, detail: "" })
        }
      }
    }

    if (type === "contains") {
      if (!declares(tgt)) {
        add("contains.undeclared-target"); fails.push({ check: "contains.undeclared-target", type, file: rel, line, source: src, target: tgt, detail: "" })
      } else if (src === "nil") {
        // `(extend-protocol P nil (m …))`: the type is `nil`, which names no symbol. The edge is a
        // modelling decision, not a lookup error, and it is counted as its own class.
        add("contains.nil-type-owner"); fails.push({ check: "contains.nil-type-owner", type, file: rel, line, source: src, target: tgt, detail: "" })
      } else if (!declaresUnder(tgt, src)) {
        const owners = (decls.get(tgt) ?? []).map((d) => d.owner || "(ns-level)").join(" | ")
        add("contains.wrong-owner"); fails.push({ check: "contains.wrong-owner", type, file: rel, line, source: src, target: tgt, detail: `owners are ${owners}` })
      }
    }

    if (type === "overrides") {
      // CLJ-D59's OTHER half: a second definition of a NAME is a var redefinition
      // (`metadata.redefinition`), and both of its ends are BARE VAR NAMES — not member identities.
      // Judging that half by the protocol rule is a category error, so it is counted apart.
      if (r.metadata?.redefinition === true) {
        if (src.includes("/") || tgt.includes("/")) {
          add("overrides.redefinition-with-member-identity"); fails.push({ check: "overrides.redefinition-with-member-identity", type, file: rel, line, source: src, target: tgt, detail: "" })
        } else if (!declares(tgt)) {
          add("overrides.redefinition-target-undeclared"); fails.push({ check: "overrides.redefinition-target-undeclared", type, file: rel, line, source: src, target: tgt, detail: "" })
        }
        continue
      }
      // CLJ-D93: `nil` IS a type in `extend-protocol`, and it supplies the protocol's method
      // genuinely — the row is truthful and the source names no SYMBOL, which is a separate,
      // already-decided class. It is reported here and never charged.
      if (src.startsWith("nil/")) { add("overrides.source-owner-nil-type"); continue }
      if (!src.includes("/") || !tgt.includes("/")) {
        add("overrides.not-member-identity"); fails.push({ check: "overrides.not-member-identity", type, file: rel, line, source: src, target: tgt, detail: "" })
      } else {
        const tOwner = tgt.slice(0, tgt.lastIndexOf("/"))
        const tMethod = tgt.slice(tgt.lastIndexOf("/") + 1)
        // the analyzer publishes a protocol's methods under its `ownerName`, which is the BARE type
        // name; the edge names the identity (`ns.Proto/m`). Try both spellings plus the leaf, or the
        // audit reports a key-space mismatch as a defect (it did, 107 rows).
        const tLeaf = tOwner.slice(tOwner.lastIndexOf(".") + 1)
        const declared = membersOf.get(tOwner) ?? membersOf.get(tOwner.replace(/\./g, "/")) ?? membersOf.get(tLeaf)
        if (!declared) { add("overrides.target-owner-not-in-file"); fails.push({ check: "overrides.target-owner-not-in-file", type, file: rel, line, source: src, target: tgt, detail: "" }) }
        else if (!declared.has(tMethod)) { add("overrides.target-does-not-declare-method"); fails.push({ check: "overrides.target-does-not-declare-method", type, file: rel, line, source: src, target: tgt, detail: "" }) }
        const sOwner = src.slice(0, src.lastIndexOf("/"))
        const sLeaf = sOwner.slice(sOwner.lastIndexOf(".") + 1)
        const sOwnerKnown = typeOwners.has(sOwner) || typeOwners.has(sOwner.replace(/\//g, ".")) || declares(sLeaf)
        // CLJ-D62/D95: a FOREIGN type is a legitimate override source (`java.lang.String/close`,
        // `clojure.lang.Symbol/close`), and a class-shaped owner is that. The check charges only an
        // owner that is neither declared here NOR class-shaped — a name that can be nothing.
        if (!sOwnerKnown) {
          if (classShape(sOwner) || sOwner.startsWith("java.") || sOwner.startsWith("clojure.") || sOwner.startsWith("cljs.") || sOwner.startsWith("js.")) {
            add("overrides.source-owner-foreign")
          } else {
            add("overrides.source-owner-not-in-file"); fails.push({ check: "overrides.source-owner-not-in-file", type, file: rel, line, source: src, target: tgt, detail: "" })
          }
        }
      }
    }

    if (type === "instantiates" || type === "extends" || type === "implements") {
      // `extend-protocol P nil …` makes `nil` a TYPE (CLJ-D59) — a legal source/target, not a class.
      if (tgt === "nil") { add(`${type}.nil-target`); fails.push({ check: `${type}.nil-target`, type, file: rel, line, source: src, target: tgt, detail: "" }) }
      else if (!tgt.includes(".") && !tgt.includes("/")) {
        // ── A BARE PROTOCOL NAME IN A FILE THAT HAS A NAMESPACE IS THE NAMESPACE'S OWN. ─────────
        // `(extend-protocol TypeReference …)` in `clojure/reflect/java.clj`, whose ns is
        // `clojure.reflect`, means `clojure.reflect/TypeReference` — declared in `reflect.clj`, the
        // same namespace's other file. Production's qualified join (`<fileNs>/<target>`, measured at
        // 703 rows) resolves exactly that, so it is NOT a defect; this audit cannot see another
        // file, so it reports the class separately and does not charge it. What it DOES charge is a
        // bare target in a file with no namespace at all, and a bare target that is a project var
        // where a type is required — neither of which the join can rescue.
        if (namespaces.size > 0 && classShape(tgt)) { add(`${type}.heritage-same-namespace-candidate`); continue }
        // A bare class target is legal in exactly three ways, and the check must know all three or it
        // reports the language's own conventions as defects:
        //   · the file imports it (`(:import (java.io File))` -> the class table, CLJ-D70);
        //   · it is a `java.lang` class (the closed list the analyzer applies);
        //   · it is a cljs.protocols name the cljs core refers implicitly (`IPending`,
        //     `IPrintWithWriter`) — a language namespace, not a project one.
        // a REFERRED name is in scope by construction (`:refer [Proto]`, prefix lists included);
        // `imports[].items` is the analyzer's own record of what the file's libspecs brought in.
        if (!importedClasses.has(tgt) && !declares(tgt) && !typeOwners.has(tgt) && !JAVA_LANG.has(tgt) && !CLJS_CORE_PROTOCOLS.has(tgt) && !referredNames.has(tgt)) {
          add(`${type}.bare-class-not-imported`); fails.push({ check: `${type}.bare-class-not-imported`, type, file: rel, line, source: src, target: tgt, detail: "" })
        }
      } else if (tgt.includes("/") && !tgt.includes(".")) {
        // `ns/Name`: the cluster's own identity — the name must be declared here
        const leaf = tgt.slice(tgt.lastIndexOf("/") + 1)
        const root = tgt.slice(0, tgt.indexOf("/"))
        const languageRoot = ["js", "cljs", "goog", "java", "javax", "clojure"].some((r) => root === r || root.startsWith(r + "."))
        if (!languageRoot && !declares(leaf) && !typeOwners.has(tgt)) { add(`${type}.qualified-name-undeclared`); fails.push({ check: `${type}.qualified-name-undeclared`, type, file: rel, line, source: src, target: tgt, detail: "" }) }
      }
    }

    if (type === "calls" || type === "uses") {
      const isLambda = /^lambda_\d+_\d+$/.test(src)
      const attributed = src === ns || src === "" || isLambda || declares(src) || membersOf.has(src) || namespaces.has(src)
      if (!attributed) { add(`${type}.unattributed-source`); fails.push({ check: `${type}.unattributed-source`, type, file: rel, line, source: src, target: tgt, detail: "" }) }
      if (isLambda && !declares(src)) { add(`${type}.lambda-source-not-published`); fails.push({ check: `${type}.lambda-source-not-published`, type, file: rel, line, source: src, target: tgt, detail: "" }) }
    }
  }
}

const digest = createHash("sha256").update(readFileSync(join(ROOT, "src/ast/real-clojure-analyzer.ts"))).digest("hex")
const byCheck = Object.entries(counts).filter(([k]) => !k.startsWith("internal.")).sort((a, b) => b[1] - a[1])
const out = {
  generatedFrom: { analyzerSha256: digest, corpusRoot: CORPUS, extensions: EXTS },
  population: { files: analysed },
  rowsByType,
  violations: Object.fromEntries(byCheck),
  // a `-candidate` class is a row the audit CANNOT decide per file (another file may declare it);
  // it is reported beside the violations and never added to them.
  totalViolations: byCheck.filter(([k]) => !INFO_SUFFIXES.some((sfx) => k.endsWith(sfx))).reduce((a, [, n]) => a + n, 0),
  notViolations: byCheck.filter(([k]) => INFO_SUFFIXES.some((sfx) => k.endsWith(sfx))).reduce((a, [, n]) => a + n, 0),
  samples: fails.slice(0, 200).map((f) => `${f.file}:${f.line} ${f.type} ${f.source} -> ${f.target} [${f.check}]${f.detail ? " " + f.detail : ""}`),
}
const outPath = join(ROOT, "validation/m14/measurements/clojure-edge-truth-audit.json")
writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n")

console.log(`edge truth audit · ${analysed} files · analyzer ${digest.slice(0, 12)}`)
console.log("rows:", JSON.stringify(rowsByType))
console.log("")
for (const [k, n] of byCheck) console.log(`  ${String(n).padStart(6)}  ${k}`)
console.log(`\nTOTAL VIOLATIONS: ${out.totalViolations}${out.notViolations > 0 ? `  (+${out.notViolations} undecidable per file, reported as -candidate)` : ""}`)
console.log(`JSON: ${relative(ROOT, outPath)}`)
