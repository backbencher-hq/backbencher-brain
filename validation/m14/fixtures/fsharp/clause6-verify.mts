import { clause6Check, grammarVocabulary } from "./clause6-gate-core.mjs"
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"

// ─── THE DRIFT CHECK. A COPY NOBODY DIFFS IS A SECOND IMPLEMENTATION WITH A DIFFERENT BUG. ───────
//
// `clause6-gate-core.mts` is slice of the gate's own lines. If the gate's clause-6 logic changes and
// this copy does not, every verdict below is a claim about a file nobody runs. So the slice is
// recomputed from the CURRENT gate source and compared byte-for-byte, and a difference REFUSES.
{
  const gateSrc = readFileSync("script/m14/incoming-gate.ts", "utf8")
  const start = gateSrc.indexOf("const KIND_CANDIDATES")
  const anchor = gateSrc.indexOf("export function loadCauseRulings")
  const sliceEnd = gateSrc.lastIndexOf("/**", anchor)
  const live = gateSrc.slice(start, sliceEnd)
  const mine = readFileSync("validation/m14/fixtures/fsharp/clause6-gate-core.mts", "utf8")
  // BOTH SIDES ARE COMPARED FROM `const KIND_CANDIDATES` ONWARD, so the provenance header and the
  // two type/const declarations above the slice are excluded from the comparison. They are not part
  // of the copied logic, and including them would make every correct copy look drifted.
  // ANCHORED ON THE DECLARATION, not on the bare phrase: the provenance header NAMES
  // `const KIND_CANDIDATES`, so a plain indexOf matched the comment and compared the header
  // against the code. That is a check failing for its own reason, not the copy's.
  const body = mine.slice(mine.indexOf("const KIND_CANDIDATES: Record<"))
  const norm = (t: string) => t.replace(/\s+$/gm, "").trim()
  if (norm(live) !== norm(body)) {
    console.error("DRIFT: clause6-gate-core.mts is NOT the current gate source.")
    console.error("  The gate's clause-6 lines changed and this copy did not, so every verdict below")
    console.error("  would describe code that no longer runs. Re-slice and re-verify.")
    process.exit(9)
  }
  console.log("drift check: the copied clause-6 core IS the current gate source")
}

const POP = "parsed=11807/11807 admitted=11807 exts=fs,fsi,fsx index=no"
const KINDS = ["calls","imports","extends","implements","uses","references","contains","instantiates","overrides","exports","decorates","renders","mixes_in","part_of"]
const vocabRaw = JSON.parse(readFileSync("validation/m14/measurements/fsharp-grammar-nodes.json","utf8"))
const vocab = grammarVocabulary(vocabRaw.namedTypeNames)
const decl = JSON.parse(readFileSync("validation/m14/instruments/fsharp/incoming-declaration.json","utf8"))
// measured kinds come from kind-block on the real log, exactly as the gate derives them
const block = JSON.parse(execFileSync("node",["script/m14/kind-block.mjs","validation/m14/measurements/fsharp-wholepop-r3.txt","--json"],{encoding:"utf8"}))
const measured = new Map(KINDS.map(k => [k, block[k].count]))

const r = clause6Check("fsharp", decl.causeRulings ?? {}, vocab, "validation/m14/instruments/fsharp/incoming-declaration.json", measured, POP)
console.log("CLAUSE 6 ok =", r.ok)
console.log(r.detail)
if (!r.ok) { console.log("FAILURES:"); for (const f of r.failures) console.log("  -", f) }

// NEGATIVE CONTROL: a count off by one must be refused by name
const bad = JSON.parse(JSON.stringify(decl.causeRulings))
bad.__byKind.calls.count = bad.__byKind.calls.count + 1
const r2 = clause6Check("fsharp", bad, vocab, "planted", measured, POP)
console.log("\nNEGATIVE CONTROL (calls off by one) ok =", r2.ok, "->", r2.ok ? "NOT REFUSED — CONTROL BROKEN" : "REFUSED, correct")
if (!r2.ok) console.log("  first refusal:", r2.failures[0]?.slice(0,150))
// NEGATIVE CONTROL 2: a notExpressible claim over a grammar candidate must be REFUTED
const ne = JSON.parse(JSON.stringify(decl.causeRulings))
ne.__byKind.renders = { count:0, population:POP, expressibility:{ verdict:"notExpressible", reason:"no render construct", falsifier:{run:"r",wouldFail:"w"} } }
const r3 = clause6Check("fsharp", ne, vocab, "planted2", measured, POP)
console.log("\nNEGATIVE CONTROL (renders=notExpressible) ok =", r3.ok, "->", r3.ok ? "NOT REFUSED — CONTROL BROKEN" : "REFUSED by refuter, correct")
if (!r3.ok) console.log("  refusal:", r3.failures.find((f:string)=>f.includes("NOT EXPRESSIBLE"))?.slice(0,150))
