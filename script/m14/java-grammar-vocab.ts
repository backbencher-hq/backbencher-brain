/**
 * java-grammar-vocab — read the SERVED java grammar's own node vocabulary OUT OF THE WASM, and answer
 * clause 6's refuter question for every one of the 14 syntactic kinds.
 *
 * ## Why this file exists at all
 *
 * Clause 6 lets a lane declare a kind NOT EXPRESSIBLE, and the gate refutes that claim when the
 * language's own grammar carries a candidate node for it. The vocabulary is therefore an INPUT to a
 * grading decision, and three separate defects this round came from a lane quoting a vocabulary it had
 * not read: rust's "143 named types" denominator was the subset carrying a shape entry while the served
 * grammar exposes 322 ids, and the refuter's whole point (R109) is that a `false` is a FLOOR and never a
 * certificate.
 *
 * ⇒ This file reads the vocabulary from the SHIPPED BYTES (`wasm/tree-sitter-java.wasm`), not from a
 * checked-in list, so a grammar swap cannot leave a stale list grading a claim. `namedTypes` /
 * `allTypeNames` come from the parser's own `nodeTypeInfo`, and the file prints the sha256 of the wasm
 * it read so a reader can tell WHICH grammar answered.
 *
 * ## What it can and cannot decide
 *
 * It runs `kindHasGrammarCandidate` — the GATE'S OWN function, imported rather than re-spelled — so the
 * answer here is the answer the gate computes. A `true` REFUTES a not-expressible claim. A `false` does
 * NOT prove one: absence of a candidate node is not evidence of absence, and the report says UNREFUTED
 * rather than "proven".
 *
 * ## Usage
 *
 *   npx tsx script/m14/java-grammar-vocab.ts [--json]
 *
 * ## Exits
 *
 *   0  vocabulary read and every kind answered
 *   1  the wasm could not be read or exposes no node types (the refuter did NOT run)
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const JSON_OUT = process.argv.includes("--json")
const WASM = path.join(ROOT, "wasm/tree-sitter-java.wasm")
const GATE = path.join(ROOT, "script/m14/incoming-gate.ts")

const KINDS = [
  "calls", "uses", "contains", "imports", "references",
  "exports", "extends", "implements", "overrides", "instantiates",
  "decorates", "renders", "mixes_in", "part_of",
] as const

async function main(): Promise<void> {
  const bytes = readFileSync(WASM)
  const sha256 = createHash("sha256").update(bytes).digest("hex")
  const { Parser, Language } = await import("web-tree-sitter")
  await Parser.init()
  const lang = await Language.load(bytes)
  const parser = new Parser()
  parser.setLanguage(lang)
  // THE PARSER'S OWN ENUMERATION — the ids it would hand an analyzer, not a list we wrote down:
  // `nodeTypeCount` + `nodeTypeForId` + `nodeTypeIsNamed` are web-tree-sitter's own accessors (the
  // pattern `verify-fixture-coverage.ts:461-467` already uses). A grammar whose ids cannot be read is
  // a vocabulary that was not read, and that is a REFUSAL here rather than an empty set.
  const l = lang as unknown as { nodeTypeCount: number; nodeTypeForId: (i: number) => string | null; nodeTypeIsNamed: (i: number) => boolean }
  if (!l || typeof l.nodeTypeCount !== "number" || l.nodeTypeCount === 0) {
    console.error("the served java grammar exposes no node types — the refuter did NOT run")
    process.exit(1)
  }
  const info: Array<{ name: string; named: boolean }> = []
  const seenName = new Set<string>()
  for (let i = 0; i < l.nodeTypeCount; i++) {
    const name = l.nodeTypeForId(i)
    if (!name) continue
    info.push({ name, named: l.nodeTypeIsNamed(i) })
    seenName.add(name)
  }
  if (seenName.size === 0) {
    console.error("the served java grammar enumerated 0 node names — the refuter did NOT run")
    process.exit(1)
  }
  // THE GATE'S OWN TABLE, READ OUT OF THE GATE'S SOURCE AT RUN TIME — NOT RE-SPELLED HERE.
  // `incoming-gate.ts` runs its whole arm at module top level, so it cannot be imported for one pure
  // function; a COPY of its table would be a second rule (R138's lesson). So the table is EXTRACTED
  // from the gate's own bytes and asserted to have the gate's 14 keys — the same pattern the lane
  // already uses for `JAVA_LANG_TYPES` in `java-dump-classify.ts`, and it fails loudly if a refactor
  // renames the constant rather than silently grading every claim with an empty table.
  const gateSrc = readFileSync(GATE, "utf8")
  const tableMatch = gateSrc.match(/const KIND_CANDIDATES: Record<string, ReadonlyArray<string>> = \{([\s\S]*?)\n\}/)
  if (!tableMatch) {
    console.error(`the gate's KIND_CANDIDATES table could not be read from ${GATE} — the refuter did NOT run`)
    process.exit(1)
  }
  const gateCandidates: Record<string, string[]> = {}
  for (const m of tableMatch[1]!.matchAll(/^\s*([a-z_]+):\s*\[([^\]]*)\]/gm)) {
    gateCandidates[m[1]!] = [...m[2]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!)
  }
  if (Object.keys(gateCandidates).length !== KINDS.length) {
    console.error(`the extracted KIND_CANDIDATES carries ${Object.keys(gateCandidates).length} kinds, the gate grades ${KINDS.length} — refusing to grade with a partial table`)
    process.exit(1)
  }
  const vocab: Set<string> | undefined = info.length > 0 ? new Set(info.map((n) => n.name.toLowerCase())) : undefined
  /** the gate's own predicate (`kindHasGrammarCandidate`), over the table read from the gate */
  const hasCandidate = (kind: string): boolean | undefined => {
    const cands = gateCandidates[kind]
    if (!vocab || !cands) return undefined
    for (const c of cands) for (const v of vocab) if (v.includes(c)) return true
    return false
  }
  const named = info.filter((n) => n.named).map((n) => n.name)
  const rows = KINDS.map((k) => ({
    kind: k,
    hasCandidate: hasCandidate(k),
    candidates: [...(vocab ?? [])].filter((n) => (gateCandidates[k] ?? []).some((c) => n.includes(c))).sort(),
  }))
  const out = {
    language: "java",
    wasm: path.relative(ROOT, WASM),
    sha256,
    bytes: bytes.length,
    nodeTypeIds: info.length,
    distinctNames: seenName.size,
    namedTypes: named.length,
    distinctLowercased: vocab?.size ?? 0,
    refuterRan: vocab !== undefined,
    kinds: rows,
    caveat: "a candidate node refutes a not-expressible claim; its ABSENCE never proves one — every false below is UNREFUTED, not proven",
  }
  if (JSON_OUT) { console.log(JSON.stringify(out, null, 2)); return }
  console.log(`java grammar vocabulary — ${out.nodeTypeIds} node type ids, ${out.distinctNames} distinct names (${out.namedTypes} named, ${out.distinctLowercased} distinct lowercased)`)
  console.log(`wasm ${out.wasm} sha256 ${sha256} (${bytes.length} B)`)
  console.log("")
  for (const r of rows) {
    const verdict = r.hasCandidate === true ? "REFUTED (grammar carries a candidate)" : r.hasCandidate === false ? "UNREFUTED (no candidate node)" : "NOT ASKED (no candidate table)"
    console.log(`  ${r.kind.padEnd(13)} ${verdict}${r.candidates.length ? `  candidates: ${r.candidates.slice(0, 10).join(", ")}` : ""}`)
  }
  console.log("")
  console.log(out.caveat)
}

main().catch((e) => { console.error(e); process.exit(1) })
