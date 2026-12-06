/**
 * rust-bykind-refuter.ts — THE GRAMMAR REFUTER, RUN FOR ALL 14 KINDS, BY EXECUTION.
 *
 * Clause 6's third arm accepts a `notExpressible` claim only when the language's own grammar
 * vocabulary carries NO candidate node for the kind. That check is `kindHasGrammarCandidate`
 * (`incoming-gate.ts:3707`) over `KIND_CANDIDATES` (`:3679`), fed a vocabulary the gate builds at
 * `:2437` from the parser it loads.
 *
 * ⚠ WHY THIS FILE DOES NOT IMPORT THE GATE (R134 / no duplicate table). `incoming-gate.ts` is a CLI:
 * its top level executes an arm when it is imported with two arguments and prints usage and exits 2
 * when it is not. So the gate CANNOT be imported as a library. The two options were (a) copy the
 * candidate table here — a SECOND COPY of the gate's classifier, which R134 forbids — or (b) read the
 * table OUT OF THE GATE'S OWN SOURCE at run time. This does (b): the table below is lifted from
 * `script/m14/incoming-gate.ts` textually on every run, so there is exactly one authored copy in the
 * repository and a divergence between the two is impossible.
 *
 * The vocabulary is built by the SAME procedure the gate uses (`nodeTypeCount` / `nodeTypeForId` ->
 * lowercased distinct names), and if that procedure cannot read the grammar this instrument REFUSES
 * rather than reporting a clean zero.
 *
 * WHAT IT CAN AND CANNOT SAY: a candidate hit REFUTES "this language cannot express it". A miss
 * proves NOTHING — a vocabulary is a list of NODE NAMES, and absence of a matching spelling is not
 * absence of the construct. A kind with no hit is reported UNREFUTED, never "proven".
 *
 * USAGE: bun script/m14/rust-bykind-refuter.ts [--json=<out>]
 */
import { getParser } from "../../src/ast/engine"
import { readFileSync, writeFileSync } from "node:fs"

const GATE = "script/m14/incoming-gate.ts"

const KINDS = [
  "calls", "uses", "contains", "imports", "references", "exports", "extends",
  "implements", "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of",
] as const

/** Lift `KIND_CANDIDATES` out of the gate's own source. Refuses rather than inventing a table. */
function readCandidateTable(): Record<string, string[]> {
  const src = readFileSync(GATE, "utf8")
  const start = src.indexOf("const KIND_CANDIDATES")
  if (start < 0) { console.error(`REFUSED: ${GATE} carries no KIND_CANDIDATES table — the refuter's own input is absent`); process.exit(6) }
  const open = src.indexOf("{", start)
  let depth = 0
  let end = -1
  for (let i = open; i < src.length; i++) {
    const ch = src[i]
    if (ch === "{") depth++
    else if (ch === "}") { depth--; if (depth === 0) { end = i + 1; break } }
  }
  if (end < 0) { console.error("REFUSED: KIND_CANDIDATES is unterminated in the gate source"); process.exit(6) }
  const literal = src.slice(open, end)
  // The literal is PURE DATA (kind -> string[]). Evaluating it is how the single authored copy is
  // reused without transcription; nothing in it can execute.
  const table = new Function(`return (${literal});`)() as Record<string, readonly string[]>
  const n = Object.keys(table).length
  if (n !== 14) { console.error(`REFUSED: the gate's KIND_CANDIDATES carries ${n} kinds, not 14 — a refuter over a changed table is a different instrument`); process.exit(6) }
  return Object.fromEntries(Object.entries(table).map(([k, v]) => [k, [...v]]))
}

async function main(): Promise<void> {
  const CAND = readCandidateTable()
  const parser: any = await getParser("rust" as any)
  const L: any = parser?.language ?? parser?.getLanguage?.()
  if (typeof L?.nodeTypeCount !== "number" || L.nodeTypeCount <= 0) {
    console.error("REFUSED: the rust grammar vocabulary is UNREADABLE (nodeTypeCount absent) — this reports UNCHECKED, not passed")
    process.exit(6)
  }
  const names: string[] = []
  for (let i = 0; i < L.nodeTypeCount; i++) {
    const t = L.nodeTypeForId?.(i)
    if (t) names.push(String(t).toLowerCase())
  }
  const vocab = [...new Set(names)].sort()
  if (vocab.length === 0) { console.error("REFUSED: the vocabulary is empty over a non-zero nodeTypeCount"); process.exit(6) }

  const rows = KINDS.map((kind) => {
    const cands = CAND[kind]
    if (!cands) { console.error(`REFUSED: the gate's table carries no candidate list for "${kind}"`); process.exit(6) }
    // The gate's predicate, verbatim in meaning: a node is a candidate iff its (lowercased) name
    // CONTAINS one of the kind's candidate spellings.
    const witnesses = vocab.filter((v) => cands.some((c) => v.includes(c)))
    return {
      kind,
      refuter: witnesses.length > 0 ? "REFUTED" : "UNREFUTED",
      candidateSpellings: cands,
      witnessCount: witnesses.length,
      witnesses,
    }
  })

  const out = {
    instrument: "script/m14/rust-bykind-refuter.ts",
    grammarSource: GATE + " (candidate table lifted from source at run time; no second copy authored)",
    vocabularyNodeIds: L.nodeTypeCount,
    vocabularyDistinctNames: vocab.length,
    note:
      "REFUTED = 'notExpressible' is UNAVAILABLE for this kind: the grammar carries node names containing a candidate spelling. UNREFUTED = no candidate spelling matched. UNREFUTED is NOT proof of inexpressibility — a node list can refute a claim, never establish one.",
    rows,
  }
  const arg = process.argv.find((a) => a.startsWith("--json="))
  const dest = arg ? arg.slice(7) : "validation/m14/measurements/rust-r8/bykind-refuter.json"
  writeFileSync(dest, JSON.stringify(out, null, 2) + "\n")
  console.log(`rust-bykind-refuter: ${L.nodeTypeCount} node ids / ${vocab.length} distinct names -> ${dest}`)
  for (const r of rows) {
    console.log(`  ${r.kind.padEnd(13)} ${r.refuter.padEnd(10)} ${String(r.witnessCount).padStart(4)} witness(es)` +
      (r.witnesses.length ? `  ${r.witnesses.slice(0, 5).join(", ")}${r.witnesses.length > 5 ? ", …" : ""}` : ""))
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
