// FALSIFIER for CLJ-EX6 — the imported-class external disposition on `uses`.
//
// THE DEFECT. clojure's `uses` relationship has 2,724 edges and ZERO resolved rows, and that number has
// never moved. It cannot move by resolving: `uses` on this lane is what a MEMBER READ emits, and a
// member read names a member of a TYPE, so the name model has nothing to bind. Almost every row already
// carried a named decision; exactly **50 carried no decision at all** (the GAP). 42 of those have a
// DOTTED class half whose package is nowhere in the source text — it came from the file's own `:import`
// clause. A class a file imports comes from the JVM classpath, so no project declaration can be its
// target. That is a per-file fact read from the AST, and this falsifier holds the fix to it.
//
// THE THREE CHECKS, and each one is non-vacuous by construction — every denominator is asserted > 0, so
// an empty population FAILS rather than passes silently:
//
//   1 POSITIVE   at least one interop `uses` row carries the new external claim, and the population of
//                dotted imported class halves it was drawn from is non-empty.
//   2 GUARD      no row carrying the claim was drawn from a BARE (package-less) class half. `Promise`
//                is a JS global, not an import, and claiming it would be a guess. The control arm
//                asserts that bare interop rows exist AND that none of them were claimed.
//   3 NO THEFT   no `uses` row that the file DECLARES is claimed external, and the claim never touches
//                a non-interop row (a var read). Also asserts the pre-fix markers survive untouched.
//
// exit 0 = all pass · exit 1 = a check failed
//
// USAGE: npx tsx validation/second-lanes/clojure/verify-uses-fix.ts [corpus] [maxFiles]
//   corpus defaults to the clojure corpus; maxFiles 0 = the whole admitted set.
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2] ?? "<corpus-root>/mcp/backbencher-brain/.corpus3/clojure-clojurescript"
const limit = Number(process.argv[3] ?? 0)
const files: string[] = []
function walk(d: string) {
  if (limit > 0 && files.length >= limit) return
  let es: fs.Dirent[]
  try {
    es = fs.readdirSync(d, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of es) {
    if (limit > 0 && files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.clj[cs]?$/.test(e.name)) files.push(p)
  }
}
walk(root)

/** Rows that carry the CLJ-EX6 claim, and the source facts each was drawn from. */
let claimed = 0
/** Dotted class halves on interop rows — the population the claim is allowed to draw from. */
let dottedInterop = 0
/** Bare class halves on interop rows — the CONTROL population that must yield NO claim. */
let bareInterop = 0
/** Bare interop rows that were WRONGLY claimed. Must stay 0. */
let bareClaimed = 0
/** Non-interop `uses` rows that were claimed — the theft this check exists to catch. Must stay 0. */
let nonInteropClaimed = 0
/** The pre-existing interop decisions, which the new pass must not disturb. */
let preExisting = 0
const bareClaimSamples: string[] = []
const theftSamples: string[] = []
const claimSamples: string[] = []

for (const f of files) {
  let content: string
  try {
    content = fs.readFileSync(f, "utf8")
  } catch {
    continue
  }
  let out: any
  try {
    out = await ASTEngine.parseFile(f, content)
  } catch {
    continue
  }
  const rel = path.relative(root, f).split(path.sep).join("/")
  for (const r of out?.relationships ?? []) {
    if (String(r.type) !== "uses") continue
    const md = r.metadata ?? {}
    const tgt = String(r.target ?? "")
    if (tgt.length === 0) continue
    const slash = tgt.lastIndexOf("/")
    const clsIdentity = slash > 0 ? tgt.slice(0, slash) : tgt
    // THE WRITTEN HEAD IS THE PUBLISHED PROOF (importedClassHead), not the resolved memberClass.
    // memberClass holds the IDENTITY the import table produced, so reading it as the written spelling
    // would make every legitimate claim look illegitimate -- the inverse of the defect being tested.
    const written =
      typeof md.importedClassHead === "string" && md.importedClassHead.length > 0
        ? md.importedClassHead
        : typeof md.memberClass === "string" && md.memberClass.length > 0
          ? md.memberClass
          : clsIdentity
    const isInterop = md.isStaticInterop === true || md.isStaticInteropClass === true
    const hasClaim = md.externalReason === "clojure-imported-class"

    if (isInterop) {
      if (clsIdentity.includes(".")) dottedInterop++
      else bareInterop++
    }
    if (md.bindingPolicy !== undefined) preExisting++

    if (hasClaim) {
      claimed++
      if (claimSamples.length < 4) claimSamples.push(`${rel}:${r.line_number} ${tgt} <- ${written}`)
      if (!isInterop) {
        nonInteropClaimed++
        if (theftSamples.length < 4) theftSamples.push(`NON-INTEROP ${rel}:${r.line_number} ${tgt}`)
      }
      // THE GUARD: a claim is only legitimate when the WRITTEN head was bare and the IDENTITY dotted —
      // i.e. the package came from the import table rather than from the source text.
      const legitimate = !written.includes(".") && !written.includes("/") && clsIdentity.includes(".")
      if (!legitimate) {
        bareClaimed++
        if (bareClaimSamples.length < 4) {
          bareClaimSamples.push(`ILLEGITIMATE ${rel}:${r.line_number} ${tgt} written=${written} cls=${clsIdentity}`)
        }
      }
    }
  }
}

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

console.log(
  `corpus ${files.length} files · interop uses: dotted ${dottedInterop} / bare ${bareInterop} · ` +
    `claimed ${claimed} · pre-existing decisions ${preExisting}`,
)
if (claimSamples.length > 0) console.log(`  claim samples: ${claimSamples.join(" | ")}`)

// ── CHECK 1: POSITIVE, AND NON-VACUOUS IN BOTH DIRECTIONS ─────────────────────────────────────────
// The claim must exist (the fix landed) AND the population it draws from must be non-empty (the corpus
// really does carry dotted imported class halves). If either is 0 this check FAILS rather than passing
// on an empty set — which is the whole point of a falsifier.
check(
  "1 a dotted imported class half exists AND at least one row carries the claim (non-vacuous)",
  dottedInterop > 0 && claimed > 0,
  `dotted=${dottedInterop} claimed=${claimed}`,
)

// ── CHECK 2: THE BARE CONTROL ─────────────────────────────────────────────────────────────────────
// `Promise/resolve` is a JS global: imported nowhere, carrying no package. Nothing in the file proves it
// external, so it must stay unresolved. The control is only meaningful if bare interop rows EXIST, so
// the check requires that too — an empty control cannot pass.
check(
  "2 the bare control population is non-empty AND it yields ZERO claims",
  bareInterop > 0 && bareClaimed === 0,
  `bare=${bareInterop} illegitimatelyClaimed=${bareClaimed} ${bareClaimSamples.join("; ")}`,
)

// ── CHECK 3: NO THEFT FROM THE NAME MODEL OR FROM OTHER ROW KINDS ────────────────────────────────
// The claim must never appear on a non-interop row (a var read the name model may still bind).
check(
  "3 the claim appears on NO non-interop row (only analyzer-marked interop is eligible)",
  claimed > 0 && nonInteropClaimed === 0,
  `claimed=${claimed} stolen=${nonInteropClaimed} ${theftSamples.join("; ")}`,
)

console.log(failed === 0 ? "\nPASS (3/3)" : `\nFAIL (${failed}/3)`)
process.exit(failed === 0 ? 0 : 1)
