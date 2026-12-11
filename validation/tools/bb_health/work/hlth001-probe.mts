// HLTH-001 probe — `healthy` must not answer `true` for a store nothing validated.
//
// THE DEFECT. `healthy` was derived from `report.integrity?.verdict`, and that
// verdict only exists when the OPTIONAL integrity battery ran (`integrity:true`).
// The default path therefore fell through to `true`. Measured on the live
// SampleApp store: one store, two answers — `healthy:true` on a default call and
// `healthy:false, verdict=broken` with `integrity:true`. The reassuring answer
// was the cheap one, for the one channel whose whole job is "may I trust this
// index?".
//
// THE FIX. Three states, not two: `healthStatus` is
// "healthy" | "unhealthy" | "undetermined" and is ALWAYS present; `healthy` is
// its projection, `boolean | null`, where `null` means "the battery did not run,
// so nothing validated the store". Undetermined is an ABSENCE of a verdict, never
// a pass.
//
// WHAT THIS PROBE ASSERTS, and why it is not "the two calls are equal". Under a
// tri-state the default call and the `integrity:true` call are ALLOWED to differ
// — one has a verdict, one does not — so equality would be the wrong property,
// and would force the default back to claiming something it did not measure.
// The properties that are true in every correct implementation are:
//
//   H1  a default call is NEVER `healthy:true`          (the defect, directly)
//   H2  the result, the history payload and the text carry the SAME word
//   H3  the default never CONTRADICTS the validated answer: on a store whose
//       integrity verdict is `broken`, the default says `undetermined` (null),
//       NOT `healthy` (true) — it declines to answer instead of answering wrong
//   H4  `integrity:true` RESOLVES undetermined into a real boolean, so the null
//       is not a permanent null (a bug pinning it would pass H1 and fail here)
//
// Usage: BB_DATA_DIR must point at a dir whose projects/ holds the target store.
//   BB_DATA_DIR=<repo>/.hlthdata BB_NO_AUTO_REFRESH=1 npx tsx \
//     validation/tools/bb_health/work/hlth001-probe.mts [projectPath] [outfile]
import { writeFileSync } from "node:fs"
import path from "node:path"
import { handler } from "../../../../src/mcp/tools/bb_health/handler"
import { getProjectId } from "../../../../src/util/project-id"

const REPO = path.resolve(import.meta.dirname ?? ".", "../../../..")
const target = process.argv[2] ?? "<corpus-root>/SampleApp"
const projectPath = path.resolve(target)
const projectId = getProjectId(projectPath)
const out = path.join(REPO, "validation/tools/bb_health/evidence", process.argv[3] ?? "hlth001-default.json")

const ctx = { projectPath, projectId }

function textOf(res: any): string {
  return String((res?.content ?? []).map((c: any) => c.text ?? "").join("\n"))
}

let failures = 0
const checks: Array<{ label: string; pass: boolean; detail: string }> = []
function check(label: string, condition: boolean, detail = ""): void {
  checks.push({ label, pass: condition, detail })
  if (condition) console.log(`  ok: ${label}`)
  else { failures++; console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

/** The head line the TEXT form prints, if any. Null when the line is absent. */
function healthLine(text: string): string | null {
  return text.split("\n").find((l) => l.startsWith("health: ")) ?? null
}

async function call(name: string, args: Record<string, unknown>) {
  const t0 = Date.now()
  const res: any = await handler(args as any, ctx)
  const text = textOf(res)
  return {
    name,
    args,
    ms: Date.now() - t0,
    healthyOnResult: res?.healthy,
    healthStatusOnResult: res?.healthStatus,
    isError: res?.isError === true,
    healthLine: healthLine(text),
    textHead: text.slice(0, 400),
    _raw: res,
  }
}

/** Read the same answer out of the history JSON so the payload is checked too. */
async function viaJson(args: Record<string, unknown>) {
  const res: any = await handler({ ...args, history: true, limit: 1 } as any, ctx)
  const text = textOf(res)
  const parsed = JSON.parse(text)
  return {
    healthyOnResult: res?.healthy,
    healthStatusOnResult: res?.healthStatus,
    payloadHealthy: parsed?.healthy,
    payloadHealthStatus: parsed?.healthStatus,
    reportHealthStatus: parsed?.health?.healthStatus,
    verdict: parsed?.health?.integrity?.verdict ?? null,
    undeterminedBecause: parsed?.health?.healthUndeterminedBecause ?? null,
    structuralVoids: parsed?.health?.integrity?.structuralVoids?.length ?? null,
  }
}

const def = await call("default", {})
const integ = await call("integrity:true", { integrity: true })
const defJson = await viaJson({})
const integJson = await viaJson({ integrity: true })

console.log("HLTH-001 — one store, a default call vs integrity:true")
console.log(`  default    : healthy=${def.healthyOnResult}  healthStatus=${def.healthStatusOnResult}  verdict=${defJson.verdict}`)
console.log(`  integrity  : healthy=${integ.healthyOnResult}  healthStatus=${integ.healthStatusOnResult}  verdict=${integJson.verdict}`)
console.log(`  default head: ${def.healthLine ?? "(absent)"}`)
console.log(`  integrity head: ${integ.healthLine ?? "(absent)"}`)

// H1 — the defect itself. A default call runs no battery, so it has no verdict
// and must not answer `true`. This is the assertion that goes red on pre-fix code.
check("H1 a default call is NOT healthy:true — it declines to answer", def.healthyOnResult !== true,
  `default healthy=${JSON.stringify(def.healthyOnResult)} healthStatus=${JSON.stringify(def.healthStatusOnResult)} — 'healthy:true' here is the shipped defect: nothing validated this store`)
check("H1b and the third state is named, not merely falsy", def.healthStatusOnResult === "undetermined",
  `healthStatus=${JSON.stringify(def.healthStatusOnResult)} — expected "undetermined"; false/'unhealthy' would claim a fault nobody measured`)
check("H1c the boolean projection of undetermined is null, not false", def.healthyOnResult === null,
  `healthy=${JSON.stringify(def.healthyOnResult)} — null is the absence; false is a verdict that was never computed`)

// H2 — three surfaces, one word. The tool result, the history payload and the
// report's own field must all come from the same predicate.
check("H2 the result, the payload and the report agree on healthStatus",
  def.healthStatusOnResult === defJson.healthStatusOnResult && def.healthStatusOnResult === defJson.payloadHealthStatus && defJson.payloadHealthStatus === defJson.reportHealthStatus,
  `result=${def.healthStatusOnResult} payload=${defJson.payloadHealthStatus} report=${defJson.reportHealthStatus}`)
check("H2b and the two `healthy` channels agree with each other",
  def.healthyOnResult === defJson.payloadHealthy && def.healthyOnResult === defJson.healthyOnResult,
  `result=${JSON.stringify(def.healthyOnResult)} payload=${JSON.stringify(defJson.payloadHealthy)}`)
check("H2c the TEXT form prints the same word the field carries",
  def.healthLine !== null && /UNDETERMINED/.test(def.healthLine),
  `text=${def.healthLine ?? "(absent)"} field=${def.healthStatusOnResult}`)
check("H2d the undetermined state carries its REASON, not just the word",
  typeof defJson.undeterminedBecause === "string" && /integrity battery did not run/.test(defJson.undeterminedBecause),
  String(defJson.undeterminedBecause ?? "(absent)").slice(0, 120))

// H3 — the property that matters on a store that IS broken. The default may say
// "I do not know"; it may never say "fine" when the validated answer is "broken".
const storeIsBroken = integJson.verdict === "broken" || integJson.verdict === "empty"
check("H3 on a store whose integrity verdict is not-ok, the default does not claim healthy",
  !storeIsBroken || def.healthyOnResult !== true,
  `verdict=${integJson.verdict} default healthy=${JSON.stringify(def.healthyOnResult)} — the default declined (null) rather than contradicting (true)`)
check("H3b the two calls differ ONLY by the knowledge the battery added (no contradiction)",
  def.healthyOnResult === null || def.healthyOnResult === integ.healthyOnResult,
  `default=${JSON.stringify(def.healthyOnResult)} integrity=${JSON.stringify(integ.healthyOnResult)}`)

// H4 — the null must be resolvable. A bug that pinned `healthy` to null forever
// would satisfy H1/H3 and be caught only here.
check("H4 integrity:true RESOLVES undetermined into a real boolean", typeof integ.healthyOnResult === "boolean",
  `integrity healthy=${JSON.stringify(integ.healthyOnResult)} healthStatus=${JSON.stringify(integ.healthStatusOnResult)} — a permanently-null channel is not honest, just quieter`)
check("H4b and the resolved status is not still undetermined", integ.healthStatusOnResult !== "undetermined",
  `healthStatus=${JSON.stringify(integ.healthStatusOnResult)} verdict=${integJson.verdict}`)
check("H4c the resolved boolean is the projection of the resolved status",
  integ.healthyOnResult === (integ.healthStatusOnResult === "healthy" ? true : false),
  `healthy=${JSON.stringify(integ.healthyOnResult)} healthStatus=${JSON.stringify(integ.healthStatusOnResult)}`)
check("H4d the text and the field agree on the resolved answer too",
  integ.healthLine !== null && (integ.healthStatusOnResult === "healthy" ? /^health: healthy/.test(integ.healthLine) : /^health: UNHEALTHY/.test(integ.healthLine)),
  `text=${integ.healthLine ?? "(absent)"} field=${integ.healthStatusOnResult}`)

const evidence = {
  generatedAt: new Date().toISOString(),
  projectPath,
  projectId,
  target,
  defaultCall: {
    healthy: def.healthyOnResult,
    healthStatus: def.healthStatusOnResult,
    ms: def.ms,
    healthLine: def.healthLine,
    verdict: defJson.verdict,
    payloadHealthy: defJson.payloadHealthy,
    payloadHealthStatus: defJson.payloadHealthStatus,
    reportHealthStatus: defJson.reportHealthStatus,
    undeterminedBecause: defJson.undeterminedBecause,
  },
  integrityCall: {
    healthy: integ.healthyOnResult,
    healthStatus: integ.healthStatusOnResult,
    ms: integ.ms,
    healthLine: integ.healthLine,
    verdict: integJson.verdict,
    payloadHealthy: integJson.payloadHealthy,
    payloadHealthStatus: integJson.payloadHealthStatus,
    structuralVoids: integJson.structuralVoids,
  },
  storeIsBroken,
  checks,
  failures,
  passed: checks.length - failures,
  total: checks.length,
}
writeFileSync(out, JSON.stringify(evidence, null, 2))
console.log(`\nwrote ${path.relative(REPO, out)}`)
console.log(`HLTH-001: ${failures === 0 ? "GREEN" : "RED"} (${checks.length - failures}/${checks.length} checks)`)
process.exit(failures === 0 ? 0 : 1)
