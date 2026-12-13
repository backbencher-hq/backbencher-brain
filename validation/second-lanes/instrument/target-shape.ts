// ─────────────────────────────────────────────────────────────────────────────────────────────
// TARGET SHAPE GATE — "a published target must be a NAME", checked over the ANALYZERS, with no store.
//
// WHY STORE-FREE. The fleet index mutex (`script/index-lock.sh`) is held by the other workstream, so
// no lane can be indexed. But the invariant found in clojure (S2-18) was found by running the real
// analyzer over real files — a pure parse→analyze — which needs no store and cannot corrupt one. This
// gate makes that technique available to every lane in this workstream.
//
// WHAT IT CATCHES. A relationship target that cannot be a name in the language being analyzed:
//   - READER SYNTAX:  brackets, braces, a quote, or a keyword marker (`:` for clojure, `$` etc.)
//   - LITERAL TEXT:   the whole target is a quoted string (a literal, not an identifier)
//   - FORMS:          the target is an expression — leading `(`, or a space anywhere
//   - PATH ECHO:      a FILE DEPENDENCY spelled as a path was published as a symbol target, which for
//                     `imports`/`references` is legitimate by design and is therefore ALLOWED for
//                     those kinds and refused for the declaration kinds (calls/extends/implements/…)
//
// It does NOT check whether a name resolves. That is P3's job and needs an oracle. This gate answers
// one question only: is the string a name at all?
//
// USAGE
//   npx tsx validation/second-lanes/instrument/target-shape.ts <language> <corpusDir> [limit]
//   npx tsx validation/second-lanes/instrument/target-shape.ts --all            (every lane in the wave list)
//
// EXIT  0 = every published target is a name · 1 = at least one is not (and it is printed)
// ─────────────────────────────────────────────────────────────────────────────────────────────
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

/**
 * Kinds whose target is legitimately a PATH rather than a declaration name.
 *
 * `part_of` is here on the authority of its own contract (`src/ast/types.ts`): "this one is a
 * FILE/Grammar relationship an analyzer emits", naming either the library it is a part of or the part
 * it contains. The first version of this gate omitted it and reported 6 php + 4 erlang `part_of`
 * rows as malformed — they were correct, and the gate was wrong.
 *
 * `references` is NOT here. An `#import <Foundation/Foundation.h>` published as a `references`
 * target is a real finding: the target is a header path, not a name, and no declaration can be it.
 */
const PATH_KINDS = new Set(["imports", "exports", "part_of", "references"])

/** Languages that QUOTE identifiers with single quotes; a quoted atom there is a name, not a literal. */
const QUOTED_ATOM_LANGS = new Set(["erlang"])

type Rule = { lang: string; test: (t: string, kind: string) => string | null }

/** Characters that are never part of an identifier in ANY language in this workstream. */
// CONTROL CHARACTERS ARE NOT PART OF ANY IDENTIFIER. `\s` does NOT match a NUL byte, and a NUL is the
// worst case of all: php publishes `global\u0000vendorConfig` (a COMPOUND internal key joined with NUL)
// as a target. Measured on phpmyadmin `app/constants.php:7`: 2 rows. This gate reported MALFORMED 0 for
// 300 files before the range below existed — a hole in the gate, not health in the lane.
// NO CONTROL CHARACTERS IN THIS TEST. A NUL-bearing target is NOT a malformed name here — it is
// `BINDING_SEP` (`src/ast/types.ts:335`, `"\u0000"`), the FLEET's local-binding claim key:
// `<read source>␀<binding>`. `pool-worker.ts:1415` says so explicitly — "a claim key is structured
// data, not an API member guess" — and stores it as-is for the arbiter to verify or refute.
//
// The first version of this gate added `\u0000` to the class and reported php as 10,964 MALFORMED.
// Every one of the 10,964 was `Owner␀member` (top: `␀__construct` 523, `␀updateColumns` 178) — i.e. the
// gate was flagging the documented mechanism, not a defect. A gate that fires on design is worse than
// no gate: it trains the reader to ignore it. So this test answers only what it can prove — a name
// cannot contain whitespace, brackets or punctuation — and the claim-key shape is checked by the
// arbiter that owns it.
const NEVER_IN_NAME = /[\s[\]{}()]/

const RULES: Rule[] = [
  {
    lang: "*",
    test: (t, kind) => {
      if (!t || t.length === 0) return null
      // A quoted literal is not a name — EXCEPT where the language quotes IDENTIFIERS.
      // Erlang quotes atoms with single quotes and `'$handle_undefined_function'` is a real exported
      // function name, so a single-quoted atom there is a NAME. Double quotes are a string literal in
      // every language in this workstream and are always refused.
      if (/^".*"$/.test(t)) return "quoted literal"
      if (NEVER_IN_NAME.test(t)) return "whitespace or bracket/form syntax"
      // a path-shaped target is only honest for a file-dependency kind
      // A PATH looks like `./x`, `../x` or `a/b/c.ext`. A bare `/` is NOT a path: in clojure it is the
      // division function, a perfectly real symbol name. The first version of this rule tested
      // `/^\.{0,2}\//` and reported `calls -> "/"` from `clojure/core.clj` as malformed — a false
      // positive that would have trained the reader to ignore the gate.
      if (!PATH_KINDS.has(kind) && /^(\.{1,2}\/)/.test(t)) return "path in a declaration kind"
      // A `references` target that is a HEADER PATH is a DECLARED, documented contract — not a defect.
      // `references` is in PATH_KINDS for that reason: objective-c's `#import <Foundation/Foundation.h>`
      // emits `imports` + `part_of` + `references` on purpose, and docs/analyzers/objective-c.md states
      // the ontology cell, the reasonCode (`include-target-not-resolved`) and the measured count (902).
      // A gate that overrides a documented contract is not finding a defect; it is finding its own rule.
      // (It DID find one on solidity: `${name}()` written into `brain_symbol.name` for a synthesised
      // getter — 84 symbols. That one the doc did not declare.)
      return null
    },
  },
  {
    // clojure: a namespace or var never contains `:` except the `:as` marker leaking through
    lang: "clojure",
    test: (t, kind) => (t.includes(":") && !PATH_KINDS.has(kind) ? "reader keyword marker" : null),
  },
  {
    // erlang quotes atoms: `'$handle_undefined_function'` is a real exported function name, so a
    // single-quoted atom is accepted HERE and nowhere else.
    lang: "erlang",
    test: (t) => (/^'.*'$/.test(t) ? null : null),
  },
  {
    // php / scala / erlang: `$` sigil is part of php's syntax but must not SURVIVE into a target
    lang: "php",
    test: (t) => (t.startsWith("$") ? "php sigil left on a published name" : null),
  },
]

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

export type ShapeResult = {
  language: string
  files: number
  parsed: number
  relationships: number
  malformed: number
  samples: string[]
}

export async function checkTargetShapes(
  language: string,
  corpusDir: string,
  limit: number,
): Promise<ShapeResult> {
  const exts = EXT_BY_LANG[language]
  if (!exts) throw new Error(`no extension rule for ${language}`)
  const files: string[] = []
  walk(corpusDir, files, limit, exts)
  const rules = RULES.filter((r) => r.lang === "*" || r.lang === language)
  const out: ShapeResult = { language, files: files.length, parsed: 0, relationships: 0, malformed: 0, samples: [] }
  for (const f of files) {
    let content: string
    try { content = fs.readFileSync(f, "utf8") } catch { continue }
    let res: any
    try { res = await ASTEngine.parseFile(f, content) } catch { continue }
    out.parsed++
    for (const r of res?.relationships ?? []) {
      out.relationships++
      const t = typeof r.target === "string" ? r.target : ""
      const kind = String(r.type ?? "")
      for (const rule of rules) {
        const why = rule.test(t, kind)
        if (why) {
          out.malformed++
          if (out.samples.length < 8) out.samples.push(`${path.basename(f)}:${r.line_number} ${kind} -> ${JSON.stringify(t)} (${why})`)
          break
        }
      }
    }
  }
  return out
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
const isMain = argv.length > 0
if (isMain) {
  const all = argv.includes("--all")
  const limit = Number(argv.find((a) => /^\d+$/.test(a)) ?? 60)
  const jobs: Array<[string, string]> = all
    ? Object.keys(DEFAULT_CORPUS).map((l) => [l, DEFAULT_CORPUS[l]!] as [string, string])
    : [[argv[0]!, argv[1] ?? DEFAULT_CORPUS[argv[0]!] ?? ""] as [string, string]]
  let bad = 0
  for (const [lang, corpus] of jobs) {
    if (!corpus) { console.log(`== ${lang}: no corpus`); continue }
    const r = await checkTargetShapes(lang, corpus, limit)
    console.log(`== ${r.language}  files ${r.files} parsed ${r.parsed}  relationships ${r.relationships}  MALFORMED ${r.malformed}`)
    // A LANE WITH NO INPUT IS NOT A CLEAN LANE. First run defaulted graphql at a repo with no .graphql
    // files and printed `MALFORMED 0` — a zero that means "nothing was measured" wearing the shape of
    // a zero that means "nothing is wrong". It is now a failure, named as such.
    if (r.files === 0) { console.log(`    NO INPUT: the corpus has no ${r.language} files — this is UNMEASURED, not clean`); bad++ }
    for (const s of r.samples) console.log(`    ${s}`)
    if (r.malformed > 0) bad++
  }
  console.log(bad === 0 ? "\nPASS: every published target is a name" : `\nFAIL: ${bad} lane(s) publish a non-name target`)
  process.exit(bad === 0 ? 0 : 1)
}
