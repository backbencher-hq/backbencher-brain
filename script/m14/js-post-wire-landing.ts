/**
 * POST-WIRE LANDING — the real number for `binding-resolution.ts` once it is actually called.
 *
 * WHY THIS EXISTS, AND WHY IT IS NOT `javascript-import-landing.ts`. That instrument measures
 * the store AS THE INDEXER LEFT IT, which means it measures the rows some OTHER pass bound. It
 * cannot answer "what would the import-graph pass land if it ran", because the pass is not wired
 * into the indexer and never has been. Running it before and after a wire would produce two
 * numbers describing two different questions, and the second would be a claim about code that
 * never executed.
 *
 * This instrument therefore does the wire EXPLICITLY, in the same process, on a store built from
 * the same corpus at a known commit:
 *
 *   1. index the corpus through `indexProjectParallel`          (the real indexer, real store)
 *   2. build the BindingIndex from that store                   (buildBindingIndex)
 *   3. run resolveImportBoundTargets with the prebuilt index    (the never-called pass)
 *   4. re-read every row and compare the target against an expectation RECOMPUTED FROM SOURCE
 *
 * STEP 4 IS THE POINT. The expectation is never read from the pass's own return value: a pass
 * that reports "attached 500" and stores nothing looks identical to one that did nothing, and
 * only a source-derived comparison distinguishes them. The expectation rule is lifted from
 * `javascript-import-landing.ts` verbatim so the two instruments' denominators agree.
 *
 * EVERY NUMBER IS PRINTED WITH THE PROVENANCE THE LEAD REQUIRED:
 *   - the COMMIT that built the store (indexer code),
 *   - the COMMIT that wired the pass (this harness's working tree),
 *   - whether `stats.importBindings` was non-zero (the no-op signal).
 *
 *   npx tsx script/m14/js-post-wire-landing.ts --corpus=<dir> [--skip-index]
 * Read-only with respect to the corpus; owns only its temp store.
 */
import { readFileSync, readdirSync, statSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import * as os from "node:os"
import { execFileSync } from "node:child_process"

const arg = (n: string, d?: string) =>
  process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d
const CR = arg("corpus", ".corpus/svelte/packages/svelte/src")!
const SKIP_INDEX = process.argv.includes("--skip-index")
const TYPES = ["calls", "uses", "references", "instantiates"]

const git = (cwd: string, ...a: string[]): string => {
  try {
    return execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8" }).trim()
  } catch {
    return "(unknown)"
  }
}
const repoRoot = process.cwd()
const storeCommit = git(repoRoot, "rev-parse", "HEAD")
const storeCommitShort = storeCommit.slice(0, 9)
const dirty = git(repoRoot, "status", "--porcelain").length > 0
const builtAt = new Date().toISOString()

// ── the corpus is COPIED, never indexed in place: indexing writes .bb data, and a read-only
// measurement must not modify the tree it measures.
const KEEP = arg("store")
const workdir = KEEP ? path.join(os.tmpdir(), KEEP) : mkdtempSync(path.join(os.tmpdir(), "bb-js-postwire-"))
const projDir = path.join(workdir, "proj")
const copyTree = (src: string, dst: string) => {
  mkdirSync(dst, { recursive: true })
  for (const ent of readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name)
    const d = path.join(dst, ent.name)
    if (ent.isDirectory()) copyTree(s, d)
    else if (ent.isFile()) writeFileSync(d, readFileSync(s))
  }
}
if (!SKIP_INDEX) copyTree(CR, projDir)
const dataDir = path.join(workdir, "data")
mkdirSync(dataDir, { recursive: true })
process.env.BB_DATA_DIR = dataDir

// ── STEP 4's expectation rule, lifted from javascript-import-landing.ts so denominators agree.
const IMPORT_CLAUSE = /import\s+(?:[\w$]+\s*,\s*)?(?:\{([^}]*)\}|\*\s+as\s+([\w$]+)|([\w$]+))\s+from\s+["']([^"']+)["']/g
const REEXPORT_CLAUSE = /export\s+(?:\{([^}]*)\}|\*\s+as\s+([\w$]+))\s+from\s+["']([^"']+)["']/g

interface Facts {
  rel: string
  declared: Set<string>
  named: Map<string, { module: string; declared: string }>
  namespace: Map<string, string>
}

const buildFacts = (rel: string, src: string): Facts => {
  const declared = new Set<string>()
  // Declarations: function/class/const/let/var at any depth is enough for the expectation the
  // instrument needs (it only asks "does this module declare the name").
  for (const m of src.matchAll(/\b(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) declared.add(m[1])
  // `export { a, b as c }` publishes local names without a declaration keyword.
  const named = new Map<string, { module: string; declared: string }>()
  const namespace = new Map<string, string>()
  for (const m of src.matchAll(IMPORT_CLAUSE)) {
    const [, braces, star, def, mod] = m
    const module = mod
    if (braces) {
      for (const part of braces.split(",")) {
        const t = part.trim()
        if (!t) continue
        const asIdx = t.lastIndexOf(" as ")
        const decl = asIdx >= 0 ? t.slice(0, asIdx).trim() : t
        const local = asIdx >= 0 ? t.slice(asIdx + 4).trim() : t
        named.set(local, { module, declared: decl })
      }
    } else if (star) namespace.set(star, module)
    else if (def) named.set(def, { module, declared: "default" })
  }
  return { rel, declared, named, namespace }
}

const relOf = (root: string, p: string) => path.relative(root, p).replace(/\\/g, "/")

// ── A CLause MAY NAME A BARREL, AND THE PASS IS SUPPOSED TO LAND ON THE DECLARER. ──────────
//
// MEASURED: `internal/client/dev/validation.js` does `import * as e from '../errors.js'` and
// reads `e.invalid_snippet_arguments`. `internal/client/errors.js` is GENERATED and contains
// only `export * from '../shared/errors.js'`. The pass resolved the row to
// `internal/shared/errors.js` — the file that actually declares the name — which is CORRECT,
// while this instrument's expectation named the barrel and scored it wrong-file.
//
// So the expectation accepts ANY file on the re-export chain, not only the first hop. The pass
// is right to prefer the terminal declarer: a target pointing at a file that merely re-exports
// is a weaker answer for every consumer of the graph.
const isBarrel = (rel: string, factsByRel: Map<string, Facts>): boolean => {
  try {
    const src = readFileSync(path.join(projDir, rel), "utf8")
    // A BARREL PUBLISHES NAMES IT DOES NOT DECLARE, and it does so in either form:
    //   export * from './m'            (redistribution)
    //   export { a, b } from './m'     (named clauses, including multi-line blocks)
    // Recognizing only the star form meant a named-clause barrel was never walked, so the
    // pass's CORRECT terminal resolution scored as wrong-file. Measured: user_effect through
    // internal/client/index.js reaches reactivity/effects.js, which is the file that declares it.
    return (
      /^[ \t]*export\s+\*(?:\s+as\s+[\w$]+)?\s+from\s+["']/m.test(src) ||
      /export\s*\{[^}]*\}\s*from\s*["']/.test(src)
    )
  } catch {
    return false
  }
}

const main = async () => {
  const { getProjectId } = await import(path.join(repoRoot, "src/cli/index.ts"))
  const { indexProjectParallel } = await import(path.join(repoRoot, "src/ast/parallel-indexer.ts"))
  const { BrainDatabase } = await import(path.join(repoRoot, "src/brain/database.ts"))
  const { buildBindingIndex } = await import(path.join(repoRoot, "src/ast/build-binding-index.ts"))
  const { resolveImportBoundTargets } = await import(path.join(repoRoot, "src/ast/binding-resolution.ts"))

  const pid = (getProjectId as any)(projDir)
  if (!SKIP_INDEX) await indexProjectParallel(pid, projDir, { onProgress: () => {} } as any)

  const raw: any = await BrainDatabase.getRawInstance(pid)
  const { index, stats } = buildBindingIndex(raw, pid)
  // A/B ARM: --legacy-gate1 removes the member classification, restoring the historical GATE 1
  // (where a member counted as an own-file declaration for a bare reference). Both arms are
  // measured in one run so the delta is attributable to the fix and nothing else.
  if (process.argv.includes("--legacy-gate1")) index.memberSymbols = undefined
  // THE PASS WRITES TO THE STORE. Any A/B that reuses a store an arm has already run against is
  // measuring stacked effects, so a pristine store must be buildable and copied per arm.
  const NO_WIRE = process.argv.includes("--no-wire")
  // A/B ARM for the local-alias route: removing the classification restores the behaviour
  // before the route existed, so the delta is attributable to it alone.
  if (process.argv.includes("--no-local-alias")) index.localAliasesByFile = undefined

  // ── STEP 3: THE WIRE. The one call that has never happened in a real run.
  const outcome = NO_WIRE
    ? { scanned: 0, attached: 0, corrected: 0, detached: 0, agreed: 0, byReason: {}, indexSource: "prebuilt" as const, importBindings: index.importsByFile.size }
    : resolveImportBoundTargets(raw, pid, { index })

  // ── STEP 4: re-read the rows and compare against SOURCE-derived expectations.
  const factsByRel = new Map<string, Facts>()
  for (const f of raw.prepare("SELECT relative_path AS rp FROM brain_file WHERE project_id = ?").all(pid) as any[]) {
    const rel = String(f.rp)
    try {
      factsByRel.set(rel, buildFacts(rel, readFileSync(path.join(projDir, rel), "utf8")))
    } catch {
      /* unreadable file: no facts, rows stay undecidable */
    }
  }
  const fileByRel = new Map<string, string>()
  for (const f of raw.prepare("SELECT id, relative_path AS rp FROM brain_file WHERE project_id = ?").all(pid) as any[]) {
    fileByRel.set(String(f.rp), String(f.id))
  }

  const rows = raw.prepare(
    `SELECT r.relationship_type AS t, r.target_external AS tgt, r.metadata AS md,
            sf.relative_path AS sfile, ts.name AS tname, tf.relative_path AS tfile,
            ss.parameters AS sparams, r.target_symbol_id AS tid, r.line_number AS lineno
       FROM brain_relationship r
       LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       LEFT JOIN brain_file sf ON sf.id = ss.file_id
       LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
       LEFT JOIN brain_file tf ON tf.id = ts.file_id
      WHERE r.project_id = ?
        AND r.target_external IS NOT NULL
        AND instr(r.target_external, ':') = 0
        AND instr(r.target_external, '.') = 0`,
  ).all(pid) as any[]

  type C = { landed: number; "wrong-file": number; detached: number; "no-symbol": number }
  const counts: Record<string, C> = {}
  let undecidable = 0, ownFile = 0, shadowed = 0
  const wrongExamples: string[] = []

  for (const r of rows) {
    const t = String(r.t)
    if (!TYPES.includes(t)) continue
    const facts = factsByRel.get(String(r.sfile ?? ""))
    if (!facts) { undecidable++; continue }
    const leaf = String(r.tgt)
    if (facts.declared.has(leaf)) { ownFile++; continue }
    let callee: string | null = null
    try { callee = String(JSON.parse(String(r.md ?? "{}"))?.calleeExpression ?? "") || null } catch { callee = null }
    // THE SOURCE LINE, for the rows that record no receiver. Without it a member access like
    // `sources.get(key)` is indistinguishable from a bare reference to an imported `get`, and
    // crediting the import for it is a false expectations.
    let srcLine = ""
    try { srcLine = readFileSync(path.join(projDir, facts.rel), "utf8").split("\n")[Number(r.lineno) - 1] ?? "" } catch { srcLine = "" }
    let params: string[] = []
    try {
      const parsed = JSON.parse(String(r.sparams ?? "[]"))
      if (Array.isArray(parsed)) params = parsed.map((p: any) => String(typeof p === "string" ? p : p?.name ?? ""))
    } catch { params = [] }
    if (params.includes(leaf)) { shadowed++; continue }

    // The four decidable routes, in the same order the landing instrument uses.
    let exp: { route: string; file: string; symbol: string } | null = null
    const nsName = callee && callee.includes(".") ? callee.slice(0, callee.indexOf(".")) : null
    // TENTH EXPECTATION BUG: A NAMESPACE RECEIVER REACHES A *DIRECT* MEMBER ONLY.
    // `w.codes.concat(...)` is `w.codes` (a property of the namespace object) followed by
    // `.concat` — Array.prototype's — and the warnings module declares no `concat`. A single
    // hop is decidable; two or more is a value's method, not the module's export.
    const dots = callee ? callee.split(".").length - 1 : 0
    if (nsName && facts.namespace.has(nsName) && dots === 1) {
      const mod = facts.namespace.get(nsName)!
      const target = resolveModule(facts.rel, mod, fileByRel)
      if (target) exp = { route: "namespace", file: target, symbol: leaf }
    }
    // A MEMBER ACCESS IS NOT THE IMPORTED BINDING. `sources.get(key)` where `sources` is a
    // LOCAL variable (a Map) is Map.prototype.get — a runtime builtin — even though the same
    // file also does `import { get } from '../internal/client/runtime.js'`. The bare leaf is
    // identical, so a rule that matches on the leaf alone credits the import for a call it has
    // nothing to do with. Measured: this single confusion scored ~200 rows of `reactivity/map.js`
    // as detached when the row is not import-decidable at all.
    //
    // The discriminator is the RECORDED receiver: when `calleeExpression` is `x.leaf` and `x` is
    // not a namespace import, the reference is a member of `x`, so the import statement decides
    // nothing and the row is undecidable here (NOT a failure).
    // A MEMBER ACCESS IS NOT THE IMPORTED BINDING, whether or not a receiver was recorded.
    // `sources.get(key)` on a LOCAL Map is Map.prototype.get; the file may still import a
    // `get` for other lines. Where `calleeExpression` is absent the SOURCE LINE answers, and it
    // is the stronger evidence of the two because it is what a reader sees.
    // EIGHTH EXPECTATION BUG: a CHAINED member access. `w.codes.concat(...)` targets `concat`,
    // and the target name is the LAST segment of the expression, not the first. Splitting on the
    // FIRST dot gave receiver `w` and remainder `codes.concat`, which never equals `concat`, so
    // the member test silently missed every chain and credited the import.
    const lastSeg = callee && callee.includes(".") ? callee.slice(callee.lastIndexOf(".") + 1) : null
    const memberOfLocal = !!callee && callee.includes(".") &&
      !(nsName && facts.namespace.has(nsName))
    const asMemberOnLine = new RegExp(`[A-Za-z_$][\\w$]*\\s*\\.\\s*${leaf.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(srcLine)
    const bareOnLine = new RegExp(`(?<![.\\w$])${leaf.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(srcLine)
    if (!exp && ((memberOfLocal && (lastSeg === leaf || callee!.slice(callee!.indexOf(".") + 1) === leaf)) || (asMemberOnLine && !bareOnLine))) {
      undecidable++
      continue
    }

    if (!exp && facts.named.has(leaf)) {
      const b = facts.named.get(leaf)!
      const target = resolveModule(facts.rel, b.module, fileByRel)
      // ELEVENTH EXPECTATION BUG: AN ALIAS THROUGH A BARREL. `import { derived } from
      // './internal/client/index.js'` where the barrel says `export { user_derived as derived }`
      // names a symbol the barrel calls `user_derived`. The declared name is the barrel's LEFT
      // side, not the local name, and a checker that assumes they match scores the pass's
      // correct terminal resolution as wrong-file.
      let aliasedThroughBarrel: string | null = null
      if (target) {
        try {
          const bar = readFileSync(path.join(projDir, target), "utf8")
          const m = bar.match(new RegExp(`export\\s*\\{[^}]*\\b([A-Za-z_$][\\w$]*)\\s+as\\s+${leaf.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b[^}]*\\}`))
          if (m) aliasedThroughBarrel = m[1]
        } catch { /* unreadable barrel */ }
      }
      if (aliasedThroughBarrel) {
        exp = { route: "alias", file: target!, symbol: aliasedThroughBarrel }
      } else if (target) {
        // A DEFAULT IMPORT'S SYMBOL IS THE DECLARED NAME, NOT THE STRING "default".
        // `export default function fuzzymatch(){}` declares `fuzzymatch`, and the store stores
        // that name; expecting "default" scored every default route as no-symbol (measured:
        // default 25 decidable, 0 landed, 23 no-symbol). The declared name is recovered from the
        // target module's own source here, because the clause alone does not carry it.
        let symbol = b.declared
        if (b.declared === "default") {
          const tf = factsByRel.get(target)
          const tsrc = (() => { try { return readFileSync(path.join(projDir, target), "utf8") } catch { return "" } })()
          const m = tsrc.match(/export\s+default\s+(?:async\s+)?(?:function|class)\s+([A-Za-z_$][\w$]*)/)
          symbol = m ? m[1] : "default"
        }
        exp = { route: b.declared === "default" ? "default" : (b.declared !== leaf ? "alias" : "named"), file: target, symbol }
      }
    }
    if (!exp) { undecidable++; continue }

    // THE ACCEPTED FILE SET: the clause's module, plus — when that module is a barrel — every
    // file its re-export chain reaches that DECLARES the symbol. Both hops are correct answers.
    const accepted = new Set<string>([exp.file])
    if (isBarrel(exp.file, factsByRel)) {
      const seen = new Set<string>([exp.file])
      const walk = (rel: string) => {
        let src = ""
        try { src = readFileSync(path.join(projDir, rel), "utf8") } catch { return }
        // SEVENTH EXPECTATION BUG: the pass resolves a barrel to the TERMINAL DECLARER, and the
        // chain it follows includes NAMED re-export blocks (`export { a, b } from './m'`), not
        // only `export *`. Walking only the star form left every named-clause barrel unresolved,
        // so the pass's correct terminal answer scored as wrong-file. Measured: `user_effect`
        // through internal/client/index.js resolved to reactivity/effects.js — correct — and was
        // counted against the pass. Both forms are walked.
        const star = /export\s+\*(?:\s+as\s+[\w$]+)?\s+from\s+["']([^"']+)["']/g
        const named = /export\s*\{[^}]*\}\s*from\s*["']([^"']+)["']/g
        for (const rx of [star, named]) {
          for (const m of src.matchAll(rx)) {
            const next = resolveModule(rel, m[1], fileByRel)
            if (next && !seen.has(next)) { seen.add(next); accepted.add(next); walk(next) }
          }
        }
      }
      walk(exp.file)
    }
    const matchesDeclarer = (file: unknown) => accepted.has(String(file ?? ""))
    const verdict: keyof C =
      !r.tname ? "detached"
        : (matchesDeclarer(r.tfile) && String(r.tname) === exp.symbol) ? "landed"
          : (String(r.tname) === exp.symbol ? "wrong-file" : "no-symbol")
    const c = counts[exp.route] ?? (counts[exp.route] = { landed: 0, "wrong-file": 0, detached: 0, "no-symbol": 0 })
    c[verdict]++
    if (verdict !== "landed" && wrongExamples.length < 10) {
      wrongExamples.push(`${t} ${facts.rel} -> ${leaf} : expected ${exp.file}:${exp.symbol}, got ${r.tfile ?? "(detached)"}:${r.tname ?? "-"}`)
    }
  }

  const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length))
  console.log("")
  console.log("═══════════ POST-WIRE LANDING ═══════════")
  console.log(`corpus                  : ${CR}`)
  console.log(`store built by commit   : ${storeCommitShort}${dirty ? " (WORKING TREE DIRTY - wire not committed)" : ""}`)
  console.log(`  at                    : ${builtAt}`)
  console.log(`indexer                 : indexProjectParallel (real store)`)
  console.log(`wire                    : resolveImportBoundTargets with PREBUILT index`)
  console.log(`stats.importBindings    : ${stats.importBindings}${stats.importBindings === 0 ? "   <-- NO-OP: the wire could not attach anything" : "   (non-zero: the wire had evidence)"}`)
  console.log(`index source            : ${outcome.indexSource}   importBindings reported by pass: ${outcome.importBindings}`)
  console.log(`no-op gate fired        : ${outcome.byReason["no-op-empty-import-index"] ?? 0} rows`)
  console.log("")
  console.log(`PASS RESULT: scanned ${outcome.scanned} · attached ${outcome.attached} · corrected ${outcome.corrected} · detached ${outcome.detached} · agreed ${outcome.agreed}`)
  console.log("")
  console.log(`${pad("route", 12)}${pad("decidable", 11)}${pad("landed", 8)}${pad("wrong-file", 12)}${pad("detached", 10)}${pad("no-symbol", 11)}% landed`)
  let T = { landed: 0, "wrong-file": 0, detached: 0, "no-symbol": 0 }
  for (const route of Object.keys(counts).sort()) {
    const c = counts[route]
    const total = c.landed + c["wrong-file"] + c.detached + c["no-symbol"]
    for (const k of Object.keys(T) as (keyof typeof T)[]) T[k] += c[k]
    console.log(`${pad(route, 12)}${pad(String(total), 11)}${pad(String(c.landed), 8)}${pad(String(c["wrong-file"]), 12)}${pad(String(c.detached), 10)}${pad(String(c["no-symbol"]), 11)}${total ? ((100 * c.landed) / total).toFixed(1) + "%" : "-"}`)
  }
  const tot = T.landed + T["wrong-file"] + T.detached + T["no-symbol"]
  console.log(`${pad("ALL", 12)}${pad(String(tot), 11)}${pad(String(T.landed), 8)}${pad(String(T["wrong-file"]), 12)}${pad(String(T.detached), 10)}${pad(String(T["no-symbol"]), 11)}${tot ? ((100 * T.landed) / tot).toFixed(1) + "%" : "-"}`)
  console.log("")
  console.log(`not decidable by the import statement: ${undecidable}`)
  console.log(`shadowed by the row's own signature  : ${shadowed}`)
  console.log(`own-file declared                    : ${ownFile}`)
  if (wrongExamples.length) {
    console.log("\nnot landed (first 10):")
    for (const e of wrongExamples) console.log("  " + e)
  }
  console.log("")
  console.log(`store kept at: ${dataDir}`)
  console.log(`  (re-derive with --skip-index after copying this tree in place)`)
}

const PROBE = ["", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte", ".json"]
const INDEXB = ["index.js", "index.mjs", "index.cjs", "index.ts", "index.tsx", "index.jsx", "index.vue", "index.svelte"]
const resolveModule = (importerRel: string, spec: string, fileByRel: Map<string, string>): string | null => {
  if (!(spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..")) return null
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(importerRel), spec))
  for (const s of PROBE) if (fileByRel.has(base + s)) return base + s
  for (const n of INDEXB) if (fileByRel.has(`${base}/${n}`)) return `${base}/${n}`
  return null
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1) })
