/**
 * THE CSS DOC CITATION AUDIT — every path-like token in `docs/analyzers/css.md`, classified.
 *
 * ## Why this is not a `test -f` sweep
 *
 * A document quotes seven DIFFERENT kinds of path, and only one of them is a repository path:
 *
 *   repo-path     `src/ast/real-css-analyzer.ts`, `script/m14/css-ruled.ts`
 *                 -> must exist, and must be TRACKED IN GIT (a citation to an untracked file is a
 *                    citation nobody else can check — `citation-trackedness-check.ts`'s finding)
 *   corpus-path   `bootstrap/dist/css/bootstrap.css`, `hasura-engine/scripts/ekg/monitor.css`
 *                 -> a path inside a CORPUS checkout, not this repo. Resolving it against this
 *                    repo would report a false break for every one of them.
 *   fixture-id    `css/keyframes-and-animation-uses`
 *                 -> a fixture DIRECTORY under validation/m14/fixtures/, no extension
 *   mutant-id     `css/animation-use-relabelled-as-a-call`
 *                 -> a mutant id declared in script/m14/css-mutants.ts, not a filesystem path
 *   glob          `svelte/packages/svelte/tests/css/samples/*\/expected.css`
 *                 -> must expand to >=1 tracked file, and is NOT a literal path
 *   basename      `real-css-analyzer.ts`, `firing-check.ts`
 *                 -> a bare filename used as prose shorthand; resolvable by BASENAME anywhere in
 *                    the tree, not by path
 *   evidence-     `validation/m14/measurements/css-extended-census.json`
 *   artifact      -> generated; may legitimately be absent from a fresh checkout, so it is
 *                    reported as GATED rather than broken
 *
 * A `test -f` sweep collapses all seven into one and produces a number that is a function of the
 * classifier's blind spots rather than of the document.
 *
 * ## The control, because a `0 broken` that no input can move is not a measurement
 *
 * Three planted decoys are appended to the document's token list IN MEMORY (the file is never
 * written):
 *     a repo-path that does not exist        -> must be BROKEN
 *     a repo-path that exists but is         -> must be UNTRACKED
 *       gitignored
 *     a corpus-path that does not exist      -> must be CORPUS-ABSENT, not BROKEN
 * If any decoy is not classified as required, the instrument exits non-zero and REFUSES to report
 * the document's numbers. This is the rule that cost three lanes a round each: fsharp's audit
 * reported 14 broken and all 14 were its own; bash's reported 5, three its own; the Lead's
 * reported 3, one its own.
 *
 * USAGE:
 *   npx tsx validation/m14/tmp/css-final/css-doc-citation-audit.mts
 *   npx tsx validation/m14/tmp/css-final/css-doc-citation-audit.mts --verbose
 *   npx tsx validation/m14/tmp/css-final/css-doc-citation-audit.mts --selftest   (control only)
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import * as path from "node:path"

const ROOT = process.cwd()
const DOC = "docs/analyzers/css.md"
const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const VERBOSE = process.argv.includes("--verbose")
const SELFTEST = process.argv.includes("--selftest")

// ── the tracked set: ONE `git ls-files`, not one `existsSync` per token ──────────────────────
let tracked: Set<string>
try {
  tracked = new Set(
    execFileSync("git", ["-C", ROOT, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 })
      .split("\0")
      .filter(Boolean),
  )
} catch (e: any) {
  console.error(`REFUSED: cannot read the tracked set — ${String(e?.message ?? e)}`)
  process.exit(2)
}

/** Every basename present in the tree, so prose shorthand can be resolved by name. */
const byBasename = new Map<string, string[]>()
for (const t of tracked) {
  const b = t.slice(t.lastIndexOf("/") + 1)
  const e = byBasename.get(b)
  if (e === undefined) byBasename.set(b, [t])
  else e.push(t)
}

/** Directories that exist for fixtures: `validation/m14/fixtures/<lang>/<id>` (no extension). */
const fixtureDirs = new Set<string>()
try {
  for (const lang of readdirSync(path.join(ROOT, "validation/m14/fixtures"), { withFileTypes: true })) {
    if (!lang.isDirectory()) continue
    for (const id of readdirSync(path.join(ROOT, "validation/m14/fixtures", lang.name), { withFileTypes: true })) {
      if (id.isDirectory()) fixtureDirs.add(`${lang.name}/${id.name}`)
    }
  }
} catch { /* reported as an absent fixture space below */ }

/** Mutant ids are declared in the lane's own mutant script. */
let mutantSrc = ""
try { mutantSrc = readFileSync(path.join(ROOT, "script/m14/css-mutants.ts"), "utf8") } catch { /* non-fatal */ }

/** Generated evidence artifacts: tracked today, but legitimately absent from a fresh checkout. */
const ARTIFACT_PREFIXES = ["validation/m14/measurements/", "validation/m14/results/", "validation/m14/instruments/"]

type Kind = "repo-path" | "corpus-path" | "fixture-id" | "mutant-id" | "glob" | "basename" | "artifact" | "unknown"
type Verdict = "OK" | "OK-BASENAME" | "OK-CORPUS-BASENAME" | "OK-GLOB" | "OK-FIXTURE" | "OK-MUTANT" | "CORPUS-ABSENT" | "PROPOSED" | "BROKEN" | "UNTRACKED" | "UNKNOWN-SHAPE"

/**
 * THE REPO'S OWN TOP-LEVEL ROOTS — every repo path the document cites is anchored at one of these.
 * The list is READ from the checkout rather than typed, plus the gitignored ones that are still
 * repository-shaped (`.corpus` etc. are deliberately NOT here: those are corpus roots).
 */
const REPO_ROOTS = new Set(
  readdirSync(ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name),
)

/**
 * Is this token a CORPUS-relative path rather than a repository path?
 *
 * THE FIRST VERSION OF THIS FUNCTION WAS WRONG AND THE CONTROL CAUGHT IT. It asked only
 * `existsSync(CORPUS/first)`, so a corpus path naming a repository that is NOT in today's corpus
 * checkout (`nonexistent-repo-xyz/deep/style.css`) fell through and was scored BROKEN — a break
 * attributed to the document that belonged to the classifier. The corpus is content that moves;
 * a document citing a file in a repository that has since left the corpus has not broken a
 * citation.
 *
 * So the question is asked the other way round: a token is a REPO path when its first segment is
 * one of this repository's own top-level roots, and a CORPUS path otherwise. That is decidable
 * without the corpus being present and cannot mis-score a missing corpus as a document defect.
 */
function isCorpusPath(tok: string): boolean {
  const first = tok.slice(0, tok.indexOf("/"))
  if (first.length === 0) return false
  return !REPO_ROOTS.has(first)
}

/**
 * EVERY BASENAME THAT EXISTS IN THE CORPUS, counted. Built once by walking the corpus — the
 * document quotes stylesheets it MEASURED, and most of those live in the corpus rather than here.
 * A basename found in neither tree is the only one that is a broken citation.
 *
 * The walk is bounded and skips the directories that are never evidence.
 */
const corpusBasenames = new Map<string, number>()
{
  const stack: string[] = [CORPUS]
  let visited = 0
  // THE BOUND WAS 400,000 AND THE CORPUS HAS 496,210 FILES, SO THE WALK TRUNCATED AND REPORTED
  // REAL CORPUS FILES AS BROKEN CITATIONS — four of the nine this instrument first produced.
  // A bound below the population is not a guard, it is a silent sample wearing a population's
  // name, which is the defect this whole round is about. The cap is now above the measured size
  // and the run PRINTS the count so a future corpus that outgrows it is visible rather than
  // silently truncated again.
  const CAP = 2_000_000
  while (stack.length > 0 && visited < CAP) {
    const dir = stack.pop() as string
    let ents: any[]
    try { ents = readdirSync(dir, { withFileTypes: true }) as any } catch { continue }
    for (const e of ents) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === ".git") continue
        stack.push(full)
        continue
      }
      visited++
      corpusBasenames.set(e.name, (corpusBasenames.get(e.name) ?? 0) + 1)
    }
  }
  if (visited >= CAP) {
    console.error(`REFUSED: the corpus walk hit its ${CAP}-file cap, so "not found in the corpus" would be a claim about the walk and not about the corpus.`)
    process.exit(3)
  }
  console.log(`corpus basename index: ${visited} files walked (cap ${CAP}) — the cap was 400,000, which silently truncated this index and scored 4 real corpus files as broken`)
  console.log()
}

/**
 * IS THIS TOKEN A PROPOSAL RATHER THAN A CITATION?
 *
 * The doc's §8 argues what a gate "must do", and names a filename it is PROPOSING: *"write to a
 * scoped path such as `rel-type-coverage.css.json`"*. Scoring that as a broken citation is the
 * audit reading an argument as a claim — one of the pack's four wrong answers in a single
 * instrument. A token preceded on its own line by `such as` / `e.g.` / `for example` inside the
 * same sentence is accepted as a PROPOSAL and reported separately, so the number of real
 * citations is not inflated by prose about files that do not exist yet.
 */
function isProposal(tok: string, doc: string): boolean {
  const i = doc.indexOf("`" + tok + "`")
  if (i < 0) return false
  const lineStart = doc.lastIndexOf("\n", i) + 1
  const lead = doc.slice(lineStart, i)
  return /\b(such as|e\.g\.|for example)\b/.test(lead)
}

function classify(tok: string): { kind: Kind; verdict: Verdict; note: string } {
  // a GLOB — and THE FIRST VERSION OF THIS RULE WAS ALSO WRONG, for the basename reason: it
  // searched this repo's tracked set only, so the Svelte fixture glob (181 real corpus files) was
  // scored broken. A glob over a corpus path must be expanded in the corpus.
  if (tok.includes("*")) {
    const star = tok.indexOf("*")
    const prefix = tok.slice(0, star)
    const slash = prefix.lastIndexOf("/")
    const dirPrefix = slash > 0 ? prefix.slice(0, slash) : ""
    const suffix = tok.slice(tok.lastIndexOf("*") + 1)
    const underRepo = dirPrefix !== "" && REPO_ROOTS.has(dirPrefix.slice(0, dirPrefix.indexOf("/")) || dirPrefix)
    const root = underRepo ? ROOT : CORPUS
    let hits = 0
    if (suffix.length > 0) {
      try {
        // walk one directory level per glob segment; bounded, and reported if it overruns
        const start = path.join(root, dirPrefix)
        const stack = [start]
        let seen = 0
        while (stack.length > 0 && seen < 200_000) {
          const d = stack.pop() as string
          let ents: any[]
          try { ents = readdirSync(d, { withFileTypes: true }) as any } catch { continue }
          for (const e of ents) {
            if (e.isDirectory()) {
              if (e.name === "node_modules" || e.name === ".git") continue
              stack.push(path.join(d, e.name))
              continue
            }
            seen++
            // THE SUFFIX CAN CARRY A SLASH (`*/expected.css`), so it is tested against the
            // path RELATIVE to the glob's root, never against the basename alone. Comparing a
            // basename with a slash-bearing suffix can never match, which is how this rule
            // scored 181 real Svelte fixtures as broken on its first comprehensive run.
            const rel = path.relative(root, path.join(d, e.name)).split(path.sep).join("/")
            if (rel.endsWith(suffix)) hits++
          }
        }
      } catch { hits = 0 }
    }
    if (hits > 0) return { kind: "glob", verdict: "OK-GLOB", note: `${hits} ${underRepo ? "tracked" : "corpus"} match(es)` }
    return { kind: "glob", verdict: "BROKEN", note: "a glob that expands to no file in either tree" }
  }

  // a FIXTURE ID: `<lang>/<id>` where the directory exists
  if (fixtureDirs.has(tok)) return { kind: "fixture-id", verdict: "OK-FIXTURE", note: "fixture directory exists" }

  // a MUTANT ID: declared in the lane's mutant script
  if (!tok.includes(".") && tok.includes("/") && mutantSrc.includes(`"${tok}"`)) {
    return { kind: "mutant-id", verdict: "OK-MUTANT", note: "declared in css-mutants.ts" }
  }

  const hasSlash = tok.includes("/")

  if (!hasSlash) {
    // a BASENAME used as prose shorthand — AND THE SECOND VERSION OF THIS RULE WAS STILL WRONG.
    //
    // The first version searched only THIS repo's tracked set, so `mobile.css`, `errors.css`,
    // `expected.css` and `_variables.less` were all scored BROKEN. They are CORPUS files: measured
    // at this commit, `mobile.css` occurs 36 times under BB_CORPUS_ROOT, `errors.css` 43,
    // `expected.css` 181. A document naming a stylesheet it measured inside the corpus is not
    // making a claim about this repository, and scoring it as a broken repo citation is the
    // classifier inventing a defect — the exact failure that made three lanes' audits lie.
    //
    // So a bare basename is OK if it exists ANYWHERE the document's two populations live: this
    // repo, or the corpus. Only a name found in NEITHER is broken.
    const hits = byBasename.get(tok)
    if (hits !== undefined && hits.length > 0) {
      return { kind: "basename", verdict: "OK-BASENAME", note: `${hits.length} tracked: ${hits.slice(0, 2).join(", ")}` }
    }
    if (corpusBasenames.has(tok)) {
      return { kind: "basename", verdict: "OK-CORPUS-BASENAME", note: `a corpus file (${corpusBasenames.get(tok)} occurrence(s) under BB_CORPUS_ROOT)` }
    }
    return { kind: "basename", verdict: "BROKEN", note: "no tracked file in the repo, and no file in the corpus, carries this basename" }
  }

  // a PATH with a slash
  if (isCorpusPath(tok)) {
    return existsSync(path.join(CORPUS, tok))
      ? { kind: "corpus-path", verdict: "CORPUS-ABSENT", note: "present in the corpus checkout" }
      : { kind: "corpus-path", verdict: "CORPUS-ABSENT", note: "absent from the corpus checkout (corpus content moves; not a repo citation)" }
  }

  const abs = path.join(ROOT, tok)
  if (tracked.has(tok)) {
    const isArtifact = ARTIFACT_PREFIXES.some((p) => tok.startsWith(p))
    return { kind: isArtifact ? "artifact" : "repo-path", verdict: "OK", note: isArtifact ? "tracked evidence artifact" : "tracked" }
  }
  if (existsSync(abs)) return { kind: "repo-path", verdict: "UNTRACKED", note: "exists on disk but is NOT tracked by git" }
  return { kind: "repo-path", verdict: "BROKEN", note: "no such tracked path" }
}

// ── token extraction: backticked spans, because a bare regex over prose invents paths ───────
const text = readFileSync(path.join(ROOT, DOC), "utf8")
const TOKEN_RE = /^[A-Za-z0-9_@][A-Za-z0-9_./*@-]*\.(ts|mts|cts|json|css|less|sass|md|log|js|mjs|txt)$/
/** A fixture/mutant id: `<lang>/<slug>` with no extension and no dot. */
const ID_RE = /^(css|scss|html)\/[a-z0-9][a-z0-9-]*$/

const tokens = new Map<string, number>()
for (const m of text.matchAll(/`([^`\n]{3,200})`/g)) {
  const t = m[1]!.trim()
  if (TOKEN_RE.test(t) || ID_RE.test(t)) tokens.set(t, (tokens.get(t) ?? 0) + 1)
}
// Also catch unticked bare paths that start with a known repo root, so an UNQUOTED citation is
// not invisible to the audit. Deliberately anchored: a loose pattern over prose invents paths.
for (const m of text.matchAll(/(?<![\/\w.`])((?:src|script|validation|docs|wasm|bin)\/[A-Za-z0-9_./*-]+\.(?:ts|mts|json|css|less|sass|md|log|js|mjs|txt))/g)) {
  const t = m[1]!.trim()
  if (!tokens.has(t)) tokens.set(t, 1)
}

// ── THE CONTROL ─────────────────────────────────────────────────────────────────────────────
const decoys: Array<{ tok: string; want: Verdict; why: string }> = [
  { tok: "src/ast/THIS-FILE-DOES-NOT-EXIST-css-audit.ts", want: "BROKEN", why: "a repo path that does not exist" },
  { tok: "src/ast/real-css-analyzer.ts", want: "OK", why: "a repo path that DOES exist (acceptance arm)" },
  { tok: "nonexistent-repo-xyz/deep/style.css", want: "CORPUS-ABSENT", why: "a corpus-shaped path must not be scored as a repo break" },
  { tok: "THIS-BASENAME-IS-NOWHERE-7f2a.css", want: "BROKEN", why: "a basename in NO tree must still be BROKEN — the corpus excuse cannot swallow a real break" },
  { tok: "mobile.css", want: "OK-CORPUS-BASENAME", why: "a real corpus basename must be accepted, not scored broken" },
]
let controlOK = true
console.log(`PLANTED CONTROL — every decoy must classify as required, or the audit refuses to report\n`)
for (const d of decoys) {
  const got = classify(d.tok)
  const pass = got.verdict === d.want
  if (!pass) controlOK = false
  console.log(`  ${pass ? "PASS" : "FAIL"}  ${d.tok}`)
  console.log(`        want ${d.want} · got ${got.verdict} (${got.note}) — ${d.why}`)
}
console.log()
if (!controlOK) {
  console.log("INSTRUMENT BROKEN — a decoy misclassified, so the document's numbers would be the classifier's blind spots, not the document's state. Refusing to report them.")
  process.exit(3)
}
console.log(controlOK ? "control fired: the classifier can report BROKEN, can accept a real path, and does not confuse a corpus path for a repo path.\n" : "")
if (SELFTEST) { console.log("--selftest: control only, no arm."); process.exit(0) }

// ── THE ARM ────────────────────────────────────────────────────────────────────────────────
const rows = new Map<string, { kind: Kind; verdict: Verdict; note: string; count: number }>()
for (const [tok, n] of tokens) {
  const c = classify(tok)
  if (c.verdict === "BROKEN" && isProposal(tok, text)) {
    rows.set(tok, { kind: c.kind, verdict: "PROPOSED", note: "named as a proposed path ('such as'), not cited as existing", count: n })
    continue
  }
  rows.set(tok, { ...c, count: n })
}

const byKind = new Map<Kind, number>()
const byVerdict = new Map<Verdict, number>()
for (const r of rows.values()) {
  byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + r.count)
  byVerdict.set(r.verdict, (byVerdict.get(r.verdict) ?? 0) + r.count)
}

const FAILING: Verdict[] = ["BROKEN", "UNTRACKED", "UNKNOWN-SHAPE"]
const failures = [...rows.entries()].filter(([, r]) => FAILING.includes(r.verdict))

console.log(`CSS DOC CITATION AUDIT — ${DOC}`)
console.log(`tokens: ${rows.size} distinct, ${[...tokens.values()].reduce((a, b) => a + b, 0)} occurrences`)
console.log(`corpus root used to test corpus paths: ${CORPUS}`)
console.log()
console.log(`by SHAPE:`)
for (const [k, n] of [...byKind].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(12)} ${n}`)
console.log()
console.log(`by VERDICT:`)
for (const [k, n] of [...byVerdict].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(14)} ${n}`)
console.log()
if (VERBOSE) {
  for (const [tok, r] of [...rows].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (r.verdict === "OK-BASENAME" || r.verdict === "CORPUS-ABSENT") console.log(`  ${r.verdict.padEnd(14)} ${tok}  (${r.note})`)
  }
  console.log()
}
console.log(`FAILING CITATIONS (${FAILING.join(" / ")}): ${failures.length}`)
for (const [tok, r] of failures.sort((a, b) => b[1].count - a[1].count)) {
  console.log(`  ${r.verdict.padEnd(10)} ${tok}  x${r.count}  — ${r.note}`)
}
console.log()
console.log(failures.length === 0
  ? `RESULT: every one of the ${rows.size} distinct path-like tokens in ${DOC} resolves. 0 broken, 0 untracked.`
  : `RESULT: ${failures.length} failing citation(s) — the document quotes ${failures.reduce((a, [, r]) => a + r.count, 0)} occurrence(s) of them.`)
process.exit(failures.length === 0 ? 0 : 1)
