// ─────────────────────────────────────────────────────────────────────────────────────────────
// SYMBOL SHAPE GATE — "a published symbol NAME must be an identifier", over the ANALYZERS, no store.
//
// The companion to target-shape.ts, and it exists because of how the solidity defect actually
// appeared: `const getterName = \`${name}()\`` wrote a DISPLAY spelling into `brain_symbol.name`, which
// surfaced as 18 malformed EDGE targets and 84 malformed SYMBOLS. Fixing the edge gate would have been
// fixing the symptom; the symbol was the thing that was wrong.
//
// WHAT IT CATCHES, per language, from the grammar's own identifier rule:
//   - a name ending in `()`            -> a call shape, not an identifier (the solidity find)
//   - a name containing whitespace     -> a form/expression leaked into a name
//   - a name containing brackets/braces-> collection or reader syntax
//   - a name that is ONLY punctuation  -> not a name
//   - a name with a path separator in a DECLARATION kind -> a path leaked in
//
// WHAT IT DELIBERATELY ALLOWS. Operator names are real: clojure's `/`, `+`, `->`, haskell's `>>=`,
// scala's `::`. Erlang quotes atoms. PHP has `$` sigils in source but a published name must not keep
// one. So the rules are per-language and each one states what it allows.
//
// USAGE
//   npx tsx validation/second-lanes/instrument/symbol-shape.ts <language> <corpusDir> [limit]
//   npx tsx validation/second-lanes/instrument/symbol-shape.ts --all
// ─────────────────────────────────────────────────────────────────────────────────────────────
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

/** A name that is only punctuation is legitimate in clojure/scala family (`/`, `+`, `::`). */
const OPERATOR_LANGS = new Set(["clojure", "scala", "haskell", "julia", "erlang"])

type Check = { why: string } | null

function checkName(lang: string, name: string, kind: string): Check {
  if (!name || name.trim().length === 0) return { why: "empty/whitespace name" }
  // a call shape baked into the identifier — the solidity find
  if (/\(\)\s*$/.test(name)) return { why: "call shape `()` in the identifier" }
  if (/[\s[\]{}]/.test(name)) return { why: "whitespace/bracket/form syntax in the identifier" }
  // a quoted string or atom
  if (/^".*"$/.test(name)) return { why: "quoted string as a name" }
  if (/^'.*'$/.test(name) && lang !== "erlang") return { why: "quoted literal as a name" }
  // php sigil must not survive into the published name
  if (lang === "php" && name.startsWith("$")) return { why: "php `$` sigil left on the name" }
  // a name that is only punctuation, in a language where operators are not identifiers
  if (/^[^A-Za-z0-9_]+$/.test(name) && !OPERATOR_LANGS.has(lang)) return { why: "punctuation-only name" }
  // a path in a declaration name
  if (kind !== "module" && kind !== "namespace" && /^\.{1,2}\//.test(name)) return { why: "path in a declaration name" }
  return null
}

const EXT_BY_LANG: Record<string, RegExp> = {
  clojure: /\.(clj|cljs|cljc)$/,
  solidity: /\.sol$/,
  php: /\.php$/,
  erlang: /\.(erl|hrl)$/,
  lua: /\.lua$/,
  julia: /\.jl$/,
  graphql: /\.(graphql|gql)$/,
  protobuf: /\.proto$/,
  "objective-c": /\.(m|mm|h)$/,
  scala: /\.scala$/,
}

const DEFAULT_CORPUS: Record<string, string> = {
  clojure: "<corpus-root>/bb_tests/repositories/clojure",
  solidity: "<corpus-root>/bb_tests/repositories/solidity",
  php: "<corpus-root>/bb_tests/repositories/phpmyadmin",
  erlang: "<corpus-root>/bb_tests/repositories/rebar3",
  lua: "<corpus-root>/bb_tests/repositories/plenary.nvim",
  julia: "<corpus-root>/bb_tests/repositories/julia",
  graphql: "<corpus-root>/bb_tests/repositories/gql-genqlient",
  protobuf: "<corpus-root>/bb_tests/repositories/pb-googleapis",
  "objective-c": "<corpus-root>/bb_tests/repositories/afnetworking",
  scala: "<corpus-root>/bb_tests/repositories/scala3",
}

function walk(dir: string, out: string[], cap: number, exts: RegExp) {
  if (out.length >= cap) return
  let ents: fs.Dirent[]
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of ents) {
    if (out.length >= cap) return
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out, cap, exts)
    else if (exts.test(e.name)) out.push(p)
  }
}

export async function checkSymbolShapes(language: string, corpusDir: string, limit: number) {
  const exts = EXT_BY_LANG[language]
  if (!exts) throw new Error(`no extension rule for ${language}`)
  const files: string[] = []
  walk(corpusDir, files, limit, exts)
  const res = { language, files: files.length, parsed: 0, symbols: 0, malformed: 0, samples: [] as string[], byReason: new Map<string, number>() }
  for (const f of files) {
    let content: string
    try { content = fs.readFileSync(f, "utf8") } catch { continue }
    let out: any
    try { out = await ASTEngine.parseFile(f, content) } catch { continue }
    res.parsed++
    for (const s of out?.symbols ?? []) {
      res.symbols++
      const bad = checkName(language, String(s.name ?? ""), String(s.kind ?? ""))
      if (bad) {
        res.malformed++
        res.byReason.set(bad.why, (res.byReason.get(bad.why) ?? 0) + 1)
        if (res.samples.length < 8) res.samples.push(`${path.basename(f)}:${s.startLine ?? s.line ?? "?"} ${s.kind} ${JSON.stringify(s.name)} (${bad.why})`)
      }
    }
  }
  return res
}

const argv = process.argv.slice(2)
if (argv.length > 0) {
  const all = argv.includes("--all")
  const limit = Number(argv.find((a) => /^\d+$/.test(a)) ?? 60)
  const jobs: Array<[string, string]> = all
    ? Object.keys(DEFAULT_CORPUS).map((l) => [l, DEFAULT_CORPUS[l]!] as [string, string])
    : [[argv[0]!, argv[1] ?? DEFAULT_CORPUS[argv[0]!] ?? ""] as [string, string]]
  let bad = 0
  for (const [lang, corpus] of jobs) {
    if (!corpus) { console.log(`== ${lang}: no corpus`); bad++; continue }
    const r = await checkSymbolShapes(lang, corpus, limit)
    console.log(`== ${r.language}  files ${r.files} parsed ${r.parsed}  symbols ${r.symbols}  MALFORMED ${r.malformed}`)
    for (const [why, n] of [...r.byReason.entries()].sort((a, b) => b[1] - a[1])) console.log(`    reason ${n}x ${why}`)
    for (const s of r.samples) console.log(`      ${s}`)
    if (r.files === 0) { console.log(`    NO INPUT: UNMEASURED, not clean`); bad++ }
    else if (r.malformed > 0) bad++
  }
  console.log(bad === 0 ? "\nPASS: every published symbol name is an identifier" : `\nFAIL: ${bad} lane(s) publish a malformed symbol name`)
  process.exit(bad === 0 ? 0 : 1)
}
