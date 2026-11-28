/**
 * RUST-D47's FALSIFIER — every `rust-std-path` claim re-derived from the TREE, not from the claim.
 *
 * ## What the claim asserts, and what this file checks
 *
 * A `references`/`uses`/`instantiates`/… edge whose written type path is rooted at a SYSTEM crate
 * (`std::fmt::Formatter`) or at a local name this file binds to one (`use std::fmt;` then
 * `fmt::Formatter`) publishes:
 *
 *     languageNamespace: [<target>, "std", "core", "alloc"]     // the arbiter's list — the target is
 *                                                               // in it because a LEAF has no root
 *     languageNamespacePolicy: "strict-absent"                   // a project declaration still wins
 *     languageClaimSet: "rust-std-path"
 *     languageNamespaceWrittenRoot: "std" | "core" | "alloc"     // the root the SOURCE spelled
 *
 * The statement is "this row's own spelling puts the name behind a system crate". This instrument is
 * a SECOND IMPLEMENTATION of that statement: it walks the corpus with the served grammar, finds the
 * edge's own type/reference node at the edge's line, derives the written root (or the import the
 * root is bound by) from the tree, and REFUSES when the derived root is not a system crate or does
 * not match the claim's `languageNamespaceWrittenRoot`.
 *
 * Refusals (each fatal, exit 1):
 *   · a claimed row whose root cannot be found in the tree at that line/target  -> cannot check
 *   · a claimed row whose derived root is NOT std/core/alloc                    -> false claim
 *   · a claimed row whose evidence field disagrees with the derived root        -> inconsistent claim
 *   · a claimed row that ALSO carries a project/dependency claim                -> two books, one edge
 *   · any row whose root IS a system crate but carries NO claim                 -> the measured class
 *     the claim exists to cover (reported, and fatal only with --require-covered)
 *
 * The DECOY is synthesised here rather than trusted from the corpus: a file whose path is rooted at a
 * local module (`mymod::Thing`) must produce NO claim, and a file whose root is a project module bound
 * by `use crate::…` must produce no std-path claim either. Both are asserted before the corpus walk,
 * so an implementation that claimed by spelling-shape fails even on a corpus with no such rows.
 *
 * CLI:  npx tsx script/m14/rust-std-path-claim-verify.ts [--files N] [--require-covered]
 * Exit: 0 all claimed rows re-derived · 1 otherwise
 */
import { execFileSync } from "node:child_process"
import { readFileSync, statSync, readdirSync } from "node:fs"
import * as path from "node:path"
import { resolveCorpusRoot } from "../lib/corpus-root"

const ROOT = process.cwd()
const argv = process.argv.slice(2)
const argNum = (name: string, dflt: number): number => {
  const i = argv.indexOf(name)
  return i >= 0 && i + 1 < argv.length ? Number(argv[i + 1]) : dflt
}
const LIMIT = argNum("--files", 0)
const REQUIRE_COVERED = argv.includes("--require-covered")
const SYSTEM = ["std", "core", "alloc"]

const mod: any = await import(path.join(ROOT, "src/ast/real-rust-analyzer.ts"))
const Analyzer = mod.RealRustAnalyzer ?? mod.default?.RealRustAnalyzer ?? mod.default

const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-rust.wasm")))
const parser = new ParserClass()
parser.setLanguage(grammar)

type Row = { file: string; line: number; type: string; target: string; root: string; claimRoot: string; alsoProjectClaim: boolean }

/**
 * The `use` bindings of one file: local name -> specifier (\`fmt\` -> \`std::fmt\`).
 *
 * PARSED AS A TREE, not matched with a regex. The first version used a regex over the declaration's
 * text and it silently bound NOTHING for the two shapes Rust programs actually write:
 * \`use std::fs::{self, File};\` (the \`self\` part binds the MODULE) and a MULTI-LINE brace group
 * (\`use std::{\n ffi::OsString,\n io,\n path::{Path, PathBuf},\n};\` — the inner braces stopped the
 * character class). Twelve CORRECT claims from the analyzer failed on those two arms, which is the
 * verifier's defect, not the claim's. This splitter is brace-aware and prefix-propagating:
 * \`use std::{a::B, c};\` binds B -> std::a::B and c -> std::c, and a \`self\` part binds the prefix
 * itself (\`std::fs\` -> fs).
 */
function useBindings(root: any): Map<string, string> {
  const out = new Map<string, string>()

  const bind = (part: string, prefix: string): void => {
    const trimmed = part.trim()
    if (trimmed.length === 0) return
    const as = /^(.*?)\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/.exec(trimmed)
    const head = as ? as[1].trim() : trimmed
    const alias = as ? as[2] : ""
    const full = head.startsWith("::") ? head.replace(/^::/, "") : prefix.length > 0 ? prefix + "::" + head : head
    if (head === "self") {
      const mod = (prefix.length > 0 ? prefix : full).split("::").filter(Boolean).pop() ?? ""
      if (mod) out.set(mod, prefix.length > 0 ? prefix : full)
      return
    }
    const leaf = alias.length > 0 ? alias : full.split("::").filter(Boolean).pop() ?? ""
    if (leaf.length > 0 && leaf !== "*") out.set(leaf, full)
  }

  /** Split a use tree at DEPTH-0 commas and expand brace groups with their own prefix. */
  const parseTree = (text: string, prefix: string): void => {
    let depth = 0
    let cut = -1
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]
      if (ch === "<") depth++
      else if (ch === ">") depth--
      else if (ch === "{" && depth === 0) {
        cut = i
        break
      }
    }
    if (cut < 0) {
      bind(text, prefix)
      return
    }
    let head = text.slice(0, cut).trim()
    if (head.endsWith("::")) head = head.slice(0, -2).trim()
    const groupPrefix =
      head.length > 0
        ? prefix.length > 0 && !head.startsWith("::")
          ? prefix + "::" + head
          : head.replace(/^::/, "")
        : prefix
    let level = 0
    let close = -1
    for (let i = cut; i < text.length; i++) {
      if (text[i] === "{") level++
      else if (text[i] === "}") {
        level--
        if (level === 0) {
          close = i
          break
        }
      }
    }
    const inside = close < 0 ? text.slice(cut + 1) : text.slice(cut + 1, close)
    let inner = 0
    let part = ""
    for (let i = 0; i < inside.length; i++) {
      const ch = inside[i]
      if (ch === "{") inner++
      else if (ch === "}") inner--
      else if (ch === "<") inner++
      else if (ch === ">") inner--
      if (ch === "," && inner === 0) {
        parseTree(part, groupPrefix)
        part = ""
        continue
      }
      part += ch
    }
    if (part.trim().length > 0) parseTree(part, groupPrefix)
    const rest = close < 0 ? "" : text.slice(close + 1).trim()
    if (rest.length > 0) parseTree(rest, prefix)
  }

  const stack: any[] = [root]
  while (stack.length > 0) {
    const n = stack.pop()!
    if (n.type === "use_declaration") {
      const txt = String(n.text)
        .replace(/^pub(\([^)]*\))?\s+/, "")
        .replace(/^use\s+/, "")
        .replace(/;$/, "")
        .trim()
      parseTree(txt, "")
      continue
    }
    for (let i = 0; i < n.namedChildCount; i++) {
      const c = n.namedChild(i)
      if (c) stack.push(c)
    }
  }
  return out
}

/** The type nodes on each line, with the ROOT of the scoped path they sit in (null when bare). */
function typeRootsByLine(root: any): Map<number, { text: string; root: string | null }[]> {
  const out = new Map<number, { text: string; root: string | null }[]>()
  const stack: any[] = [root]
  while (stack.length > 0) {
    const n = stack.pop()!
    if (n.type === "type_identifier" || n.type === "identifier") {
      const line = n.startPosition.row + 1
      let root: string | null = null
      let q = n.parent
      while (q) {
        if (q.type === "scoped_type_identifier" || q.type === "scoped_identifier") {
          root = String(q.text).split("::")[0]
          break
        }
        if (q.type === "source_file" || q.type === "declaration_list" || q.type === "block") break
        q = q.parent
      }
      if (!out.has(line)) out.set(line, [])
      out.get(line)!.push({ text: String(n.text), root })
    }
    for (let i = 0; i < n.namedChildCount; i++) {
      const c = n.namedChild(i)
      if (c) stack.push(c)
    }
  }
  return out
}

const failures: string[] = []
const notes: string[] = []

// ── THE DECOYS FIRST: a spelling-shape rule must fail here, not in the corpus ─────────────────────
{
  const cases: { name: string; src: string; wantClaim: boolean }[] = [
    {
      name: "system root",
      src: "pub fn a(v: std::collections::HashMap<u8, u8>) -> usize { v.len() }\n",
      wantClaim: true,
    },
    {
      name: "system root via a local alias",
      src: "use std::fmt;\npub fn b(f: &fmt::Formatter<'_>) -> u8 { 0 }\n",
      wantClaim: true,
    },
    {
      name: "local module decoy",
      src: "pub mod mymod { pub struct Thing; }\npub fn c(t: mymod::Thing) { drop(t) }\n",
      wantClaim: false,
    },
    {
      name: "crate-relative decoy",
      src: "pub fn d(t: crate::mymod::Thing) { drop(t) }\n",
      wantClaim: false,
    },
  ]
  for (const c of cases) {
    const tree = parser.parse(c.src)
    const res = Analyzer.prototype.analyze.call(new Analyzer(), tree.rootNode, c.src, "/tmp/decoy.rs", { projectRoot: "/tmp" })
    const claimed = (res.relationships as any[]).filter((r) =>
      (r.metadata as any)?.languageClaimSet === "rust-std-path")
    if (c.wantClaim && claimed.length === 0) failures.push(`decoy "${c.name}": a system-rooted path produced NO rust-std-path claim`)
    if (!c.wantClaim && claimed.length > 0)
      failures.push(`decoy "${c.name}": a non-system path produced ${claimed.length} rust-std-path claim(s) (${claimed.map((r) => r.target).join(", ")})`)
    tree.delete?.()
  }
}

// ── THE CORPUS WALK ───────────────────────────────────────────────────────────────────────────────
const corpus = resolveCorpusRoot(process.cwd()) ?? path.resolve(process.cwd(), ".corpus")
const repos = readdirSync(corpus).filter((e) => {
  try {
    return statSync(path.join(corpus, e)).isDirectory()
  } catch {
    return false
  }
})
const files: string[] = []
for (const r of repos) {
  try {
    const out = execFileSync("git", ["ls-files", "*.rs"], { cwd: path.join(corpus, r), encoding: "utf8", maxBuffer: 1 << 28 })
    for (const rel of out.split("\n").map((s) => s.trim()).filter(Boolean)) {
      const abs = path.join(corpus, r, rel)
      try {
        if (statSync(abs).size <= 1024 * 1024) files.push(abs)
      } catch {
        /* absent on disk */
      }
    }
  } catch {
    /* not a git checkout */
  }
}
const admitted = LIMIT > 0 ? files.slice(0, LIMIT) : files
const analyzer = new Analyzer()
let claimedRows = 0
let uncovered = 0
for (const f of admitted) {
  let src = ""
  try {
    src = readFileSync(f, "utf8")
  } catch {
    continue
  }
  let tree: any
  try {
    tree = parser.parse(src)
  } catch {
    continue
  }
  if (!tree) continue
  let res: any
  try {
    res = analyzer.analyze(tree.rootNode, src, f, { projectRoot: corpus })
  } catch {
    tree.delete?.()
    continue
  }
  const bindings = useBindings(tree.rootNode)
  const useTextByLine = new Map<number, string>()
  {
    const st: any[] = [tree.rootNode]
    while (st.length > 0) {
      const n = st.pop()!
      if (n.type === "use_declaration") {
        useTextByLine.set(n.startPosition.row + 1, String(n.text).replace(/^pub(\([^)]*\))?\s+/, "").replace(/^use\s+/, "").replace(/;$/, "").trim())
        continue
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) st.push(c)
      }
    }
  }
  const roots = typeRootsByLine(tree.rootNode)
  for (const r of res.relationships as any[]) {
    const md: any = r.metadata ?? {}
    const isStdPath = md.languageClaimSet === "rust-std-path"
    const target = String(r.target ?? "")
    const line = Number(r.line_number ?? 0)
    // A TARGET MAY BE A KEY THIS FILE PUBLISHES, not a source spelling: `publishQualifiedCallTargets`
    // re-spells a call as `<Type>::<member>` when the file declares the key, so `ExitCode::from(0)`
    // (with `ExitCode` imported from `std::process`) is published as `ExitCode::from`. The OWNER
    // segment is the name the source wrote, so that is what the walk looks for — the same rule the
    // claim itself follows (the owner's import is its evidence).
    const spelled = target.includes("::")
      ? target.split("::").filter(Boolean)[0]
      : target
    const cands = (roots.get(line) ?? []).filter((x) => x.text === spelled)
    const derived = ((): string | null => {
      // AN `imports` ROW NAMES A MODULE PATH, not a type: `use std::fs;` publishes target `std`,
      // and its root is the path's first segment. Read from the `use` declaration on the row's
      // line, which is the same spelling the import claim is built from.
      if (String(r.type) === "imports") {
        const decl = useTextByLine.get(line)
        if (decl !== undefined) {
          const seg = decl.split("::")[0].trim()
          if (SYSTEM.includes(seg)) return seg
        }
        if (SYSTEM.includes(target)) return target
        return null
      }
      for (const c of cands) {
        if (c.root === null) continue
        if (SYSTEM.includes(c.root)) return c.root
        const spec = bindings.get(c.root)
        if (spec !== undefined) {
          const specRoot = spec.split("::")[0]
          if (SYSTEM.includes(specRoot)) return specRoot
        }
      }
      return null
    })()
    if (isStdPath) {
      claimedRows++
      if (md.languageNamespacePolicy !== "strict-absent")
        failures.push(`${path.relative(corpus, f)}:${line} ${r.type} -> ${target}: claim is not strict-absent`)
      if (md.packageScope || md.importedName || md.projectFile || md.importProjectFile)
        failures.push(`${path.relative(corpus, f)}:${line} ${r.type} -> ${target}: a system-path claim AND a project claim on one edge`)
      if (derived === null) {
        failures.push(`${path.relative(corpus, f)}:${line} ${r.type} -> ${target}: no system root could be re-derived from the tree (candidates: ${cands.length})`)
      } else if (String(md.languageNamespaceWrittenRoot ?? "") !== derived) {
        failures.push(
          `${path.relative(corpus, f)}:${line} ${r.type} -> ${target}: claim states root "${md.languageNamespaceWrittenRoot}", the tree says "${derived}"`,
        )
      }
    } else if (derived !== null) {
      uncovered++
      if (notes.length < 6) notes.push(`${path.relative(corpus, f)}:${line} ${r.type} -> ${target} [${derived}]`)
    }
  }
  tree.delete?.()
}

console.log(`rust std-path claim verify — ${admitted.length} file(s) of ${files.length}, ${claimedRows} claimed row(s)`)
if (notes.length > 0) {
  console.log(`  rows with a system root and NO claim (first ${notes.length}):`)
  for (const n of notes) console.log(`    ${n}`)
}
console.log(`  system-rooted rows without a claim: ${uncovered}`)
if (failures.length > 0) {
  for (const f of failures.slice(0, 40)) console.log(`  FAIL ${f}`)
  console.log(`\nFAIL — ${failures.length} claim(s)/control(s) did not check out.`)
  process.exit(1)
}
if (claimedRows === 0) {
  console.log("\nFAIL — no rust-std-path claim was emitted over this population: a verifier that measured nothing cannot pass.")
  process.exit(1)
}
if (REQUIRE_COVERED && uncovered > 0) {
  console.log(`\nFAIL — --require-covered: ${uncovered} system-rooted row(s) carry no claim.`)
  process.exit(1)
}
console.log("\nPASS — every rust-std-path claim re-derived from the tree, the decoys stayed silent, and the claim is strict-absent everywhere.")
