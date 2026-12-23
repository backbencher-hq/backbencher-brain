// script/m61/stamp-input-fingerprints.ts — backfill inputFingerprint on evidence records.
//
// WHY. Records written before Phase 2 carry `currentCommit` (provenance) but no
// `inputFingerprint`. The freshness rule now prefers the fingerprint; a legacy
// record with none is judged by the old commit rule until it is stamped. This
// tool stamps every record whose `verifierCommand` names a registry gate, so the
// whole corpus moves to the content rule in one pass.
//
// Sealed records are re-sealed through `writeSealed` (the one write path) and, if
// the file has a seal-refresh register row, the row is moved with the seal; the
// seal audit then verifies the result. Unsealed records are written directly —
// they have no seal to preserve.
//
// Run: npx tsx script/m61/stamp-input-fingerprints.ts [--check]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { readEvidence, writeSealed } from "../lib/evidence.ts"
import { withLock } from "../lib/lock.ts"
import { classifyRecordFreshness, fingerprintForGate, gateForVerifierCommand } from "../lib/gate_input_fingerprint.ts"
import { loadVerifyRegistry } from "../lib/verify-registry.ts"
import { reRecordRegisterRow } from "./seal_register.ts"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
const CHECK = process.argv.includes("--check")
const registry = loadVerifyRegistry()

function walk(dir: string, out: string[]): void {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith(".json")) out.push(p)
  }
}

const files: string[] = []
walk(path.join(ROOT, "validation"), files)

let stamped = 0
let resealed = 0
let already = 0
let skipped = 0
for (const file of files) {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    continue
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue
  const record = parsed as Record<string, unknown>
  const cmd = record.verifierCommand
  if (typeof cmd !== "string" || cmd.length === 0) continue
  const gate = gateForVerifierCommand(registry, cmd, ROOT)
  if (!gate) {
    skipped++
    continue
  }
  const rel = path.relative(ROOT, file)
  if (typeof record.inputFingerprint === "string" && /^[0-9a-f]{64}$/.test(record.inputFingerprint)) {
    // Already stamped: only report whether the stored digest is still fresh.
    const v = classifyRecordFreshness(record, registry, ROOT)
    if (v.fresh === true) already++
    else if (!CHECK) {
      const fp = fingerprintForGate(gate, ROOT)
      const next = { ...record, inputFingerprint: fp.inputFingerprint, inputFingerprintAlgorithm: fp.inputFingerprintAlgorithm, inputFingerprintCovers: fp.inputFingerprintCovers }
      writeRecord(file, next, rel)
      stamped++
    }
    continue
  }
  if (CHECK) {
    console.log(`  would stamp ${rel} (${gate.id})`)
    stamped++
    continue
  }
  const fp = fingerprintForGate(gate, ROOT)
  const next = { ...record, inputFingerprint: fp.inputFingerprint, inputFingerprintAlgorithm: fp.inputFingerprintAlgorithm, inputFingerprintCovers: fp.inputFingerprintCovers }
  const wasSealed = readEvidence(file).ok || "bbSeal" in record
  writeRecord(file, next, rel)
  if (wasSealed) resealed++
  stamped++
}

function writeRecord(file: string, record: Record<string, unknown>, rel: string): void {
  if ("bbSeal" in record) {
    writeSealed(file, record)
    rescueRegisterRow(rel)
  } else {
    // An unsealed record's write is a read-modify-write of a results dir shared
    // with the sealing writers, so it takes the declared dir lock like they do.
    withLock(path.dirname(file), () => {
      writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`)
    })
  }
}

function rescueRegisterRow(rel: string): void {
  const r = reRecordRegisterRow(ROOT, rel, "inputFingerprint backfilled by script/m61/stamp-input-fingerprints.ts")
  if (r.ok) resealed++
}

console.log(`stamp-input-fingerprints: ${stamped} stamped, ${resealed} seals refreshed, ${already} already fresh, ${skipped} with no registry gate${CHECK ? " [check only]" : ""}`)
