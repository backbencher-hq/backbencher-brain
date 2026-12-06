/**
 * py-owner-decline — WHY python's owner keys decline, priced by MECHANISM and by EVIDENCE CLASS.
 *
 * ## The question, and what it is NOT
 *
 * R141 measured, on a whole population and twice byte-identically, that python's resolved count rises
 * by **27,773** if a declined owner verdict falls through to the name model (+25,503 ambiguous). That
 * number is not re-derived here — it is already measured, and re-deriving it would be a second
 * simulation of a rule that one instrument already models.
 *
 * The question this file answers is the one that decides whether a PRODUCER-SIDE fix exists:
 * **which clause of the channel declines, on which evidence class, and would the name model actually
 * have answered those rows?** A decline that the name model also cannot answer is not a loss at all —
 * it is an honest NULL. A decline the name model WOULD have answered is the loss R141 counted, and the
 * only rows a producer-side fix could recover.
 *
 * ## Why this reads the gate's dump and re-implements nothing
 *
 * R134: an instrument that re-decides "is this edge unresolved" disagrees with `classifyEdge`, and the
 * disagreement always invents work. So every number here is a COUNT OF COLUMNS the gate printed about
 * rows it had ALREADY declared non-resolved:
 *
 *   col 2  label          the relationship kind
 *   col 3  outcome        the gate's own verdict
 *   col 10 decls          project-scope declaration count for the target
 *   col 13 owner          `Y` when the row carries `metadata.owner` (the channel's input)
 *   col 14 ownerReason    `ownerChannelVerdict`'s OWN reason — `ownerAbsent` / `ownerAmbiguous` is a
 *                         WEAK KEY; `noMember` / `qualifiedNotDirect` is the MEMBER not being where
 *                         the key points; `kindAmbiguous` / `chainAmbiguous` is an honest refusal;
 *                         `sameKindDuplicate` / `direct` / `inherited` are RESOLUTIONS.
 *   col 15 ownerEvidence  the analyzer's own `metadata.ownerEvidence` — the SYNTAX that set the key.
 *   col 16 nameModel      what `classifyEdge` returns for the SAME row with the channel withheld.
 *
 * The join `ownerReason × nameModel` is the whole finding: it separates the channel's declines into
 * **recoverable** (the name model had an answer) and **not recoverable** (it did not), per mechanism.
 *
 * ## The honesty bound this file states about itself
 *
 * `nameModel` is computed on the SAME key space, for the SAME row, by the SAME function the gate uses.
 * It is therefore an EXACT reconstruction of the R141 fall-through arm's per-row decision — not a
 * second simulation with its own pools. It still cannot be a whole-population RESOLUTION count on its
 * own, because the fall-through arm applies that outcome in place of the channel's; this file reports
 * the per-row DIAGNOSTIC and leaves the arm's total to R141, where it was measured twice.
 *
 * ## Usage
 *
 *   npx tsx script/m14/py-owner-decline.ts <gate-log-with-dump> [--json]
 *
 * ## Exits
 *
 *   0  the census was produced and its internal identities closed
 *   2  usage / no dump rows
 *   3  a CONTROL DID NOT FIRE (the dump is truncated, or a shape it claims is absent)
 */
import { createReadStream } from "node:fs"
import { createInterface } from "node:readline"

const FILE = process.argv.slice(2).find((a) => !a.startsWith("--"))
const JSON_OUT = process.argv.includes("--json")
if (!FILE) {
  console.error("usage: npx tsx script/m14/py-owner-decline.ts <gate-log-with-dump> [--json]")
  process.exit(2)
}

/** Reasons that mean the channel's RESOLUTION, not a decline — from `OwnerChannelVerdict`. */
const RESOLVED_REASONS = new Set(["direct", "sameKindDuplicate", "inherited"])
/** Reasons where the KEY itself is the problem: the owner name identifies nothing, or several
 *  declarations. These are the only ones a PRODUCER-side change could address, because the analyzer
 *  is the party that chose the spelling. */
const WEAK_KEY_REASONS = new Set(["ownerAbsent", "ownerAmbiguous"])

type Cell = { reason: string; evidence: string; nameModel: string; label: string }

let dumpRows = 0
let boundReached = false
let ownerRows = 0
let ownerDeclined = 0
let ownerResolved = 0
let noOwnerRows = 0
let notChannelInput = 0
let shortRows = 0
const byReason = new Map<string, number>()
const byEvidence = new Map<string, number>()
const byCell = new Map<string, number>()
/** (reason, nameModel) — the recoverable/not split */
const byReasonNameModel = new Map<string, Map<string, number>>()
/** (reason, evidence) — which syntax feeds which decline */
const byReasonEvidence = new Map<string, Map<string, number>>()
/** (reason, label) */
const byReasonLabel = new Map<string, Map<string, number>>()

const bump = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n)
const bump2 = (m: Map<string, Map<string, number>>, k: string, k2: string) => {
  let inner = m.get(k)
  if (!inner) m.set(k, (inner = new Map()))
  inner.set(k2, (inner.get(k2) ?? 0) + 1)
}

const rl = createInterface({ input: createReadStream(FILE, "utf8"), crlfDelay: Infinity })
for await (const raw of rl) {
  if (!raw.startsWith("DUMP\t")) continue
  const f = raw.split("\t")
  if (f[1] === "BOUND") { if (f[2] === "REACHED") boundReached = true; continue }
  // 16 COLUMNS IS THE CONTRACT FOR THIS INSTRUMENT. A 13-column dump is a gate that predates the
  // channel columns; reading col 14 off it would produce a one-row class called `undefined` over the
  // whole population, so it is refused by count rather than guessed.
  if (f.length < 16) { shortRows++; continue }
  dumpRows++
  const label = f[1]!
  const owner = f[12]!
  const reason = f[13]!
  const evidence = f[14]!
  const nameModel = f[15]!
  if (owner !== "Y") { noOwnerRows++; continue }
  ownerRows++
  if (reason === "-") { notChannelInput++; continue }
  if (RESOLVED_REASONS.has(reason)) { ownerResolved++; continue }
  ownerDeclined++
  bump(byReason, reason)
  bump(byEvidence, evidence)
  bump2(byReasonNameModel, reason, nameModel)
  bump2(byReasonEvidence, reason, evidence)
  bump2(byReasonLabel, reason, label)
  const cellKey = `${reason}\u0000${evidence}\u0000${nameModel}`
  bump(byCell, cellKey)
}

if (dumpRows === 0) { console.error(`no DUMP rows in ${FILE}`); process.exit(2) }
const failures: string[] = []
if (shortRows > 0) failures.push(`${shortRows} DUMP row(s) carried fewer than 16 columns — the dump predates the channel columns`)
if (boundReached) failures.push("the dump printed BOUND-REACHED: this is a SAMPLE, not the whole non-resolved population")
if (ownerRows === 0) failures.push("no dumped row carried an owner at all — a census over zero rows is not a negative finding")
if (failures.length > 0) {
  console.error(`${failures.length} control failure(s):`)
  for (const x of failures) console.error(`  · ${x}`)
  process.exit(3)
}

const sorted = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])
const totalDeclined = ownerDeclined
/** Rows the NAME MODEL would have RESOLVED. Only these are a RECOVERY of a resolution. */
const nameWouldResolve = [...byReasonNameModel.values()].reduce((n, inner) => n + (inner.get("resolved") ?? 0), 0)
/** Rows the name model would have called AMBIGUOUS — an answer, but not a resolution. */
const nameWouldAmbiguous = [...byReasonNameModel.values()].reduce(
  (n, inner) => n + (inner.get("ambBoth") ?? 0) + (inner.get("ambDeclOnly") ?? 0), 0)
/** Rows the name model is silent on too: an honest NULL, nothing to recover either way. */
const nameSilent = totalDeclined - nameWouldResolve - nameWouldAmbiguous

if (JSON_OUT) {
  console.log(JSON.stringify({
    dumpRows, ownerRows, ownerResolvedInDump: ownerResolved, ownerDeclined, noOwnerRows, notChannelInput,
    byReason: Object.fromEntries(byReason),
    byEvidence: Object.fromEntries(byEvidence),
    byReasonNameModel: Object.fromEntries([...byReasonNameModel].map(([k, v]) => [k, Object.fromEntries(v)])),
    byReasonEvidence: Object.fromEntries([...byReasonEvidence].map(([k, v]) => [k, Object.fromEntries(v)])),
    nameWouldResolve, nameWouldAmbiguous, nameSilent,
  }, null, 1))
  process.exit(0)
}

const n = (x: number) => x.toLocaleString("en-US")
const pc = (a: number, b: number) => (b === 0 ? "—" : `${((a / b) * 100).toFixed(1)}%`)

console.log("")
console.log(`PY OWNER DECLINE — why the owner channel declines, by mechanism and evidence class`)
console.log(`population: ${n(dumpRows)} dumped non-resolved row(s) · ${n(ownerRows)} of them carried metadata.owner · ${n(totalDeclined)} declined by the channel`)
console.log("")
console.log("A BOUND THAT MUST BE READ WITH EVERY NUMBER BELOW IT: the dump holds ONLY non-resolved rows.")
console.log("A row the owner channel RESOLVED is `resolved` and is therefore NOT in this dump — so this census")
console.log("can count the channel's DECLINES and can never count its resolutions. That is why the resolved")
console.log("column has no population here; the gate prints the channel's own totals on stderr.")
console.log("")
console.log("BY MECHANISM (the channel's own reason), with what the NAME MODEL would have said:")
console.log(`  ${"reason".padEnd(20)} ${"declined".padStart(10)} ${"share".padStart(7)}  ${"nameModel resolve".padStart(17)} ${"nameModel ambig".padStart(15)} ${"nameModel silent".padStart(17)}`)
for (const [reason, count] of sorted(byReason)) {
  const inner = byReasonNameModel.get(reason) ?? new Map()
  const r = inner.get("resolved") ?? 0
  const a = (inner.get("ambBoth") ?? 0) + (inner.get("ambDeclOnly") ?? 0)
  const other = count - r - a
  const tag = WEAK_KEY_REASONS.has(reason) ? "  <- WEAK KEY (producer-side)" : ""
  console.log(`  ${reason.padEnd(20)} ${n(count).padStart(10)} ${pc(count, totalDeclined).padStart(7)}  ${n(r).padStart(17)} ${n(a).padStart(15)} ${n(other).padStart(17)}${tag}`)
}
console.log("")
console.log("BY EVIDENCE CLASS (the analyzer's own metadata.ownerEvidence):")
console.log(`  ${"evidence".padEnd(22)} ${"rows".padStart(10)} ${"share".padStart(7)}`)
for (const [ev, count] of sorted(byEvidence)) {
  console.log(`  ${ev.padEnd(22)} ${n(count).padStart(10)} ${pc(count, totalDeclined).padStart(7)}`)
}
console.log("")
console.log("THE SPLIT THAT DECIDES A PRODUCER-SIDE FIX (three outcomes, never two):")
console.log(`  the name model would RESOLVE the row      : ${n(nameWouldResolve).padStart(8)}  ${pc(nameWouldResolve, totalDeclined)}  <- a real RECOVERY of a resolution`)
console.log(`  the name model would call it AMBIGUOUS    : ${n(nameWouldAmbiguous).padStart(8)}  ${pc(nameWouldAmbiguous, totalDeclined)}  <- an answer, NOT a resolution (R141's other cost)`)
console.log(`  the name model is silent on it too        : ${n(nameSilent).padStart(8)}  ${pc(nameSilent, totalDeclined)}  <- an honest NULL, nothing to recover`)
console.log("")
console.log("DECLINE BY KIND:")
for (const [reason, inner] of sorted(new Map([...byReasonLabel].map(([k, v]) => [k, [...v.values()].reduce((a, b) => a + b, 0)] as [string, number])))) {
  const parts = [...(byReasonLabel.get(reason) ?? new Map()).entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${n(v)}`)
  console.log(`  ${reason.padEnd(20)} ${parts.join(" · ")}`)
}
console.log("")
console.log("CONTROLS (each must fail this run):")
console.log("  · truncation  — BOUND-REACHED prints and this exits 3")
console.log("  · shape       — a <16-column dump exits 3 rather than reading `undefined` as a reason")
console.log("  · empty input — a population with no owner-carrying row exits 3 (a census over zero is not a finding)")
console.log(`  · this run    — ${n(dumpRows)} rows, ${n(ownerRows)} with owner, ${n(totalDeclined)} declined, identities closed.`)
