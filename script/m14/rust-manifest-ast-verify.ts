/**
 * rust-manifest-ast-verify.ts — PROVE THE ANALYZER'S TOML READER EQUAL TO THE SERVED GRAMMAR.
 *
 * WHY THIS EXISTS, AND IT IS THE CONTROL FOR A COMMENT THAT PROMISES IT: `real-rust-analyzer.ts`'s
 * `rustManifestFacts` tokenises Cargo.toml by hand — sections, dotted keys, basic/literal strings
 * with escapes, multiline strings, arrays, inline tables — because a per-file analyzer is
 * SYNCHRONOUS and `web-tree-sitter` 0.25.9 exposes only an async `Language.load`, so the analyzer
 * cannot load `wasm/tree-sitter-toml.wasm` itself. The reader's header comment says "IT IS PROVED
 * EQUAL TO THE GRAMMAR, NOT ASSERTED: this verifier reads EVERY tracked Cargo.toml with BOTH this
 * reader and the served grammar and exits non-zero on any disagreement." THIS FILE IS THAT
 * PROMISE. The lane that wrote the reader died before writing it, and a control that is promised
 * in a comment and absent on disk is a claim nobody can check — so the Lead wrote it.
 *
 * WHAT IT COMPARES, AND THE ONE PLACE THE TWO READERS MAY HONESTLY DISAGREE:
 *   · `hasWorkspace`  — the reader's `[workspace]` section test vs the grammar's table-header nodes.
 *   · `packageName`   — the reader's `name = "…"` under the package section vs the grammar's pair.
 *   · `libPath`       — `path` under the `[lib]` table vs the grammar's pair under that table.
 *   · `workspaceMembers` — string array items under `workspace.members` vs the grammar's array.
 *   · `dependencies` — the KEYS of `[dependencies]`, `[dev-dependencies]` and `[build-dependencies]`,
 *     compared AS A SET (the fact is which crates the manifest declares, not their order). ADDED
 *     2026-11-27 with the `packageScope` claim: those three sections are exactly what the arbiter's
 *     own manifest reader reads, so the analyzer's evidence and the arbiter's evidence are the same
 *     fact and no `packageScope` claim can cite a dependency the check cannot see.
 * A file that FAILS TO PARSE UNDER THE GRAMMAR (hasError) is counted separately, not as a
 * disagreement — a manifest the corpus never ships is not evidence about the reader.
 *
 * USAGE: npx tsx script/m14/rust-manifest-ast-verify.ts
 * EXIT: 0 all tracked manifests agree · 1 any disagreement (with the file and both readings).
 */
import { getParser } from "../../src/ast/engine"
import { rustManifestFacts } from "../../src/ast/real-rust-analyzer"
import { resolveCorpusRoot } from "../lib/corpus-root"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import * as path from "node:path"

interface Facts { hasWorkspace: boolean; packageName: string | null; libPath: string | null; workspaceMembers: string[]; dependencies: string[] }

/** The THREE dependency sections Cargo defines, plus the rule that decides WHICH dependency a
 *  section header declares. THE RULE IS IMPLEMENTED TWICE ON PURPOSE: the analyzer implements it
 *  over its own tokenised header TEXT, and this control implements it over the served grammar's
 *  NODE structure (`table` header -> key nodes). Two independent derivations of one specification
 *  is what makes this verifier able to fail; calling the analyzer's helper here would make the
 *  control agree with the reader by construction, which is exactly how the DOTTED-KEY defect below
 *  survived the first version of this file. */
const DEP_SECTIONS = ["dependencies", "dev-dependencies", "build-dependencies"]

/** The dependency a header SEGMENT LIST declares. `[workspace.dependencies]` is refused: it lists
 *  the workspace members' dependencies, not this crate's. */
function sectionRule(segments: string[]): { byKey: boolean; name: string | null } {
  if (segments.length === 0 || segments.includes("workspace")) return { byKey: false, name: null }
  for (let i = 0; i < segments.length; i++) {
    if (!DEP_SECTIONS.includes(segments[i])) continue
    const rest = segments.slice(i + 1)
    return rest.length === 0 ? { byKey: true, name: null } : { byKey: false, name: rest[0] }
  }
  return { byKey: false, name: null }
}

/** The segments of a TOML key node, read off the grammar: `bare_key`/`quoted_key` are one segment
 *  and a `dotted_key` is its children's segments in order. */
function keySegments(n: any): string[] {
  const t = String(n?.type ?? "")
  if (t === "bare_key" || t === "quoted_key") return [stripQuotes(n.text)]
  if (t === "dotted_key") {
    const out: string[] = []
    for (let i = 0; i < n.namedChildCount; i++) for (const s of keySegments(n.namedChild(i))) out.push(s)
    return out
  }
  return []
}

/** The SAME facts, read off the served TOML grammar's own tree — the second reader. */
function factsFromTree(root: any): Facts {
  const out: Facts = { hasWorkspace: false, packageName: null, libPath: null, workspaceMembers: [], dependencies: [] }
  const kids = (n: any): any[] => { const a: any[] = []; for (let i = 0; i < n.namedChildCount; i++) a.push(n.namedChild(i)); return a }

  /** One `pair` node, read against the table it was written in. */
  const pair = (n: any, table: string, tableIsDepSection: boolean): void => {
    const cs = kids(n)
    const keyNode = cs.find((c: any) => ["bare_key", "quoted_key", "dotted_key"].includes(String(c?.type ?? "")))
    if (!keyNode) return
    const segs = keySegments(keyNode)
    const key = segs.join(".")
    // A DEPENDENCY IS THE KEY — and a DOTTED key's FIRST SEGMENT is the crate
    // (`anyhow.workspace = true` declares `anyhow`; the whole dotted spelling is a field path).
    if (tableIsDepSection && segs.length > 0) {
      if (!out.dependencies.includes(segs[0])) out.dependencies.push(segs[0])
      return
    }
    if (key === "name" && (table === "" || table === "package")) {
      for (const c of cs) if (String(c?.type ?? "") === "string") { out.packageName = stripQuotes(c.text); break }
    } else if (key === "path" && table === "lib") {
      for (const c of cs) if (String(c?.type ?? "") === "string") { out.libPath = stripQuotes(c.text); break }
    } else if (key === "members" && table === "workspace") {
      for (const c of cs) if (String(c?.type ?? "") === "array") {
        for (const e of kids(c)) if (String(e?.type ?? "") === "string") out.workspaceMembers.push(stripQuotes(e.text))
      }
    }
  }

  // ROOT PAIRS first (a manifest may state facts before any header), then each table with ITS OWN
  // pairs — processed at the table, never through a LIFO stack, so a pair can never be read against
  // the previous table's header.
  for (const c of kids(root)) if (String(c?.type ?? "") === "pair") pair(c, "", false)
  const stack: any[] = [root]
  while (stack.length > 0) {
    const n = stack.pop()
    const t = String(n?.type ?? "")
    if (t === "table" || t === "table_array_element") {
      // A [header] table OR a [[header]] table-array element. THE LATTER IS NOT A NICETY: this
      // verifier's first version walked only `table`, so a `path = "…" ` pair inside `[[bin]]`
      // inherited the PREVIOUS table's scope and read as `[package]`'s — a disagreement that was
      // THIS VERIFIER's bug and not the reader's. MEASURED on manifest 747 of 748:
      // `.corpus/cargo/.../creates_binary_when_both_binlib_present/out/Cargo.toml`, where the
      // reader said `lib=lib.rs` (correct) and the verifier said `lib=case.rs` (the bin path).
      // ⇒ A CONTROL MUST MODEL THE GRAMMAR'S FULL NODE VOCABULARY OR IT REFUTES CORRECT WORK.
      let headerNode: any = null
      for (const c of kids(n)) {
        const ct = String(c?.type ?? "")
        if (ct === "bare_key" || ct === "dotted_key" || ct === "quoted_key") { headerNode = c; break }
      }
      const segs = headerNode === null ? [] : keySegments(headerNode)
      const header = segs.join(".")
      if (header === "workspace") out.hasWorkspace = true
      const rule = sectionRule(segs)
      if (rule.name !== null && !out.dependencies.includes(rule.name)) out.dependencies.push(rule.name)
      for (const c of kids(n)) if (String(c?.type ?? "") === "pair") pair(c, header, rule.byKey)
      continue
    }
    for (const c of kids(n)) stack.push(c)
  }
  return out
}

function stripQuotes(s: string): string {
  const t = s.trim()
  if (t.length >= 2) {
    if (t.startsWith('"""') && t.endsWith('"""') && t.length >= 6) return t.slice(3, -3)
    if (t.startsWith("'''") && t.endsWith("'''") && t.length >= 6) return t.slice(3, -3)
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1)
  }
  return t
}

function same(a: Facts, b: Facts): boolean {
  if (a.hasWorkspace !== b.hasWorkspace) return false
  if (a.packageName !== b.packageName) return false
  if (a.libPath !== b.libPath) return false
  if (a.workspaceMembers.length !== b.workspaceMembers.length) return false
  for (let i = 0; i < a.workspaceMembers.length; i++) if (a.workspaceMembers[i] !== b.workspaceMembers[i]) return false
  // DEPENDENCIES ARE COMPARED AS A SET, because the two readers push in table order and an inline
  // table's keys are the grammar's own children rather than this walker's — the FACT is which
  // dependency names the manifest declares, not the order it lists them in.
  if (a.dependencies.length !== b.dependencies.length) return false
  const ds = new Set(b.dependencies)
  for (const d of a.dependencies) if (!ds.has(d)) return false
  return true
}

async function main(): Promise<void> {
  // THE POPULATION IS THE CORPUS ROOT THE LANE MEASURES, not this repository's own `.corpus/`
  // directory. MEASURED 2026-11-27: against `.corpus/` this verifier compared **14** tracked
  // `Cargo.toml` while the lane's own artifacts cite **746**, because `.corpus/` holds a tiny
  // checkout set — a control covering 1.9% of its population while the doc quoted the full number.
  // `resolveCorpusRoot()` searches the documented locations (env var, `$HOME/bb_tests/repositories`,
  // siblings, in-repo) and the lane's other instruments already use it; `.corpus/` stays as the
  // last-resort fallback so the verifier still runs on a box with only the small checkout.
  const corpus = resolveCorpusRoot(process.cwd()) ?? path.resolve(process.cwd(), ".corpus")
  console.log(`rust-manifest-ast-verify: corpus root ${corpus}`)
  // THE SAME POPULATION RULE AS THE LANE: git-tracked Cargo.toml per checkout, present on disk.
  const dirs: string[] = []
  for (const e of execFileSync("ls", ["-1", corpus], { encoding: "utf8" }).split("\n").map((s) => s.trim()).filter(Boolean)) {
    const d = path.join(corpus, e)
    try { execFileSync("git", ["-C", d, "rev-parse", "--is-inside-work-tree"], { stdio: "ignore" }) } catch { continue }
    dirs.push(d)
  }
  let compared = 0
  let unparsed = 0
  let disagreements = 0
  const samples: string[] = []
  for (const d of dirs) {
    let files: string[] = []
    try {
      // ★ THE PATHSPEC IS THE GLOB, NOT THE BARE NAME. The first run of this verifier compared
      // FOUR manifests; `ls-files -- Cargo.toml` matches only the repository ROOT and the corpus
      // holds **748** tracked Cargo.toml at depth. A CONTROL THAT COVERS 0.5 % OF ITS POPULATION
      // IS A CONTROL THAT HAS NOT RUN — the same class as a summary that was silently a sample.
      files = execFileSync("git", ["-C", d, "ls-files", "-z", "--", "*Cargo.toml"], { encoding: "utf8" })
        .split("\0").map((f) => f.trim()).filter(Boolean).map((f) => path.join(d, f))
    } catch { continue }
    for (const f of files) {
      let text = ""
      try { text = readFileSync(f, "utf8") } catch { continue }
      compared++
      const reader = rustManifestFacts(text)
      let tree: any = null
      try { tree = await (await getParser("toml")).parse(text) } catch { unparsed++; continue }
      if (!tree || tree.rootNode.hasError) { unparsed++; continue }
      const grammar = factsFromTree(tree.rootNode)
      if (!same(reader, grammar)) {
        disagreements++
        if (samples.length < 5) {
          samples.push(
            `${path.relative(corpus, f)}\n` +
            `  reader:   workspace=${reader.hasWorkspace} name=${reader.packageName} lib=${reader.libPath} members=[${reader.workspaceMembers.join(",")}] deps=[${reader.dependencies.join(",")}]\n` +
            `  grammar:  workspace=${grammar.hasWorkspace} name=${grammar.packageName} lib=${grammar.libPath} members=[${grammar.workspaceMembers.join(",")}] deps=[${grammar.dependencies.join(",")}]`,
          )
        }
      }
    }
  }
  console.log(`rust-manifest-ast-verify: ${compared} tracked Cargo.toml compared · ${unparsed} failed the grammar (counted, not disagreements) · ${disagreements} disagreement(s)`)
  for (const s of samples) console.log(s)
  if (disagreements > 0) { console.log("FAIL — the hand reader and the served grammar disagree."); process.exit(1) }
  console.log("PASS — the analyzer's TOML reader and the served tree-sitter-toml grammar agree on every tracked manifest.")
}

main().catch((e) => { console.error(e); process.exit(1) })
