// objective-c LANE · OC-SYS-1 — SYSTEM-FRAMEWORK EXTERNALITY. Three checks; the CONTROL is the
// load-bearing one.
//
// THE CLAIM. `#import <Foundation/Foundation.h>` is a PROVEN external target: Foundation ships in
// Apple's SDK and no source tree declares it. The row can never bind in the project's own symbol
// table, and saying so is a fact, not a guess.
//
// WHY THIS IS THE FIX (measured, not assumed). The lane's own census
// (`validation/second-lanes/objective-c/p1-census.ts:193`) names the class
// `system-include-not-flagged-external` at 200 rows on this lane's store — "the analyzer already
// knows the target is a framework/system header and no project symbol can name it — a
// declared-external class carrying no `isExternalTarget`". Every one of those rows carries
// `metadata.isSystem: true` and NO external stamp, so the store's `external` arm for objective-c
// read 0. Same shape as julia's JD-C6 and erlang's ER-D51.
//
// A CLAIM WITH NO NEGATIVE DIRECTION IS NOT EVIDENCE. This corpus IS a framework:
// `<corpus-root>/bb_tests/repositories/afnetworking` declares `AFNetworking/AFURLRequestSerialization.h`
// at its root, so `#import <AFNetworking/AFURLRequestSerialization.h>` in `Framework/AFNetworking.h`
// is an ANGLE include whose prefix is a framework name — and yet the header is a project file. A
// fix that stamped every framework-shaped angle include would file a real project declaration as
// external, which is the false-externality error this programme refuses. So:
//
//   (a) NON-VACUITY — system-framework rows exist in the walked corpus AND carry
//       `isExternalTarget: true` with `externalReason: "objc-system-framework"`. A floor of 20, so
//       (a) cannot pass on one lucky row.
//   (b) THE CONTROL — an angle include naming a header the PROJECT declares is NOT claimed. The
//       synthetic fixture is the strongest form: the SAME file, the SAME `<...>` spelling, the
//       SAME framework prefix — only the existence of the header differs.
//   (c) THE CONTROL'S SIBLING — a genuine system header in the SAME file IS claimed, so (b) cannot
//       pass by the fix simply doing nothing. Without (c), deleting the stamp closes (b) too.
//
// REVERTING the `externalClaim` stamp in `src/ast/real-objective-c-analyzer.ts` makes (a) and (c)
// FAIL (exit 1). DELETING the `objcSystemFrameworkClaim` guard makes (b) FAIL. Both were run.
//
// THE STORE PREDATES THIS FIX. This tool parses source through `ASTEngine.parseFile`; it never
// opens a store and never indexes. The 200 census rows stay GAP until a re-index runs.
//
// USAGE   npx tsx validation/second-lanes/objective-c/verify-system-framework.ts [rootDir] [fileLimit]
// EXIT    0 = GREEN · 1 = RED (a check failed, named)
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const ROOT = process.argv[2] ?? "<corpus-root>/bb_tests/repositories/afnetworking"
const LIMIT = Number(process.argv[3] ?? 400)

/** Mirrors `OBJC_SYSTEM_FRAMEWORK_PREFIXES` in the analyzer. Kept in sync deliberately: the
 *  falsifier must test the SAME vocabulary, or it would be falsifying a rule nobody wrote. */
const PREFIXES = new Set([
  "Foundation", "UIKit", "AppKit", "Cocoa", "CoreGraphics", "QuartzCore", "CoreServices",
  "CoreData", "AVFoundation", "SystemConfiguration", "Security", "MobileCoreServices",
  "WebKit", "WatchKit", "NotificationCenter", "XCTest",
])
const REASON = "objc-system-framework"
const FLOOR = 20

const SOURCE_EXT = new Set([".h", ".m", ".mm"])
function walk(d: string, out: string[]) {
  if (out.length >= LIMIT) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  es.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) // deterministic
  for (const e of es) {
    if (out.length >= LIMIT) return
    if (e.name === "node_modules" || e.name === ".git") continue
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (SOURCE_EXT.has(path.extname(e.name).toLowerCase())) out.push(p)
  }
}

type Row = { file: string; kind: string; target: string; sys: boolean; ext: boolean; reason?: string }
const isExt = (md: any) => md.isExternalTarget === true

// The include family the census classifies (`imports`/`part_of`/`references`).
const INCLUDE_KINDS = new Set(["imports", "part_of", "references"])

async function rowsOf(file: string, content: string, projectRoot: string): Promise<Row[]> {
  const out: any = await ASTEngine.parseFile(file, content, { projectRoot })
  const rows: Row[] = []
  for (const r of out?.relationships ?? []) {
    const kind = String(r.type)
    if (!INCLUDE_KINDS.has(kind)) continue
    const md = (r.metadata ?? {}) as any
    const target = String(r.target ?? "")
    // Only `#import`/`#include` rows: the clang-module branch names a MODULE and is a different
    // claim (its own reason code), so it is excluded rather than silently counted.
    if (md.isObjCModuleImport === true) continue
    if (!(md.isObjCImport === true)) continue
    rows.push({
      file, kind, target,
      sys: md.isSystem === true,
      ext: isExt(md),
      reason: typeof md.externalReason === "string" ? md.externalReason : undefined,
    })
  }
  return rows
}

const failures: string[] = []
const files: string[] = []
walk(ROOT, files)

let parsed = 0
let failed = 0
const rows: Row[] = []
for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { failed++; continue }
  try {
    rows.push(...(await rowsOf(f, content, ROOT)))
    parsed++
  } catch { failed++; continue }
}

const systemRows = rows.filter((r) => r.sys && PREFIXES.has(r.target.split("/")[0]))
const claimed = systemRows.filter((r) => r.ext && r.reason === REASON)

// ── (a) NON-VACUITY: system-framework rows exist AND are claimed ──────────────────────────────────
if (systemRows.length < FLOOR) {
  failures.push(`(a) FAIL — only ${systemRows.length} system-framework include rows over ${parsed} files (floor ${FLOOR}); the population is too small to prove anything`)
}
if (claimed.length === 0) {
  failures.push(`(a) FAIL — ZERO system-framework rows carry isExternalTarget/externalReason "${REASON}" (revert the OC-SYS-1 stamp and this is the failure you see)`)
}

// ── (b)+(c) THE CONTROL AND ITS SIBLING, on a synthetic project ───────────────────────────────────
// ONE file exercises both arms of the rule: `<AFNetworking/AFURLRequestSerialization.h>` names a
// header the PROJECT holds (an angle include whose prefix IS a framework name — the corpus's own
// spelling), so a correct analyzer must NOT claim it; `<Foundation/Foundation.h>` names a genuine
// system header, so a correct analyzer MUST claim it. A fix that stamped every framework-shaped
// angle include fails the first half; a fix that stamped nothing fails the second.
// THE CONTROL THAT EXERCISES THE GUARD ITSELF, not merely the vocabulary: the project VENDORS a
// header at a path whose prefix IS in the closed vocabulary, and the import is angle-bracketed.
// Only the guard's filesystem answer separates it from the sibling, so deleting the guard (and
// keeping the vocabulary test) makes (b) fail. That is the half a list alone cannot cover.
const CONTROL_HEADER = "UIKit/UIKit.h"                    // in-vocabulary prefix, project DECLARES it
const CONTROL_HEADER_2 = "AFNetworking/AFURLRequestSerialization.h" // out-of-vocabulary, project declares it
const SIBLING_HEADER = "Foundation/Foundation.h"          // in-vocabulary prefix, project does NOT hold it
let controlRows: Row[] = []
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "objc-sys-"))
try {
  fs.mkdirSync(path.join(tmpRoot, "AFNetworking"), { recursive: true })
  fs.mkdirSync(path.join(tmpRoot, "UIKit"), { recursive: true })
  fs.mkdirSync(path.join(tmpRoot, "App"), { recursive: true })
  fs.writeFileSync(path.join(tmpRoot, CONTROL_HEADER), "@interface UIResponder @end\n")
  fs.writeFileSync(path.join(tmpRoot, CONTROL_HEADER_2), "@interface AFURLRequestSerialization @end\n")
  const controlSrc = `#import <${CONTROL_HEADER}>
#import <${CONTROL_HEADER_2}>
#import <${SIBLING_HEADER}>

@interface SysProbe : NSObject
@end
`
  const controlFile = path.join(tmpRoot, "App", "SysProbe.m")
  fs.writeFileSync(controlFile, controlSrc)
  controlRows = await rowsOf(controlFile, controlSrc, tmpRoot)
} catch (e: any) {
  failures.push(`(b) FAIL — the control fixture could not be built/parsed (${e?.message ?? e}), so the CONTROL was never exercised`)
}

const control = controlRows.find((r) => r.kind === "imports" && r.target === CONTROL_HEADER)
const sibling = controlRows.find((r) => r.kind === "imports" && r.target === SIBLING_HEADER)

if (!control) {
  failures.push(`(b) FAIL — CONTROL VACUOUS: the fixture produced no \`imports\` row for <${CONTROL_HEADER}>, so the project-declared case was never tested`)
} else if (control.ext) {
  failures.push(`(b) FAIL — CONTROL BROKEN: <${CONTROL_HEADER}> is an ANGLE include whose prefix IS in the closed vocabulary, and the project DECLARES that header (${tmpRoot}/${CONTROL_HEADER} exists), yet the row was claimed external (reason=${control.reason ?? "none"}). The declared-file guard is not holding`)
}
const control2 = controlRows.find((r) => r.kind === "imports" && r.target === CONTROL_HEADER_2)
if (control2?.ext) {
  failures.push(`(b) FAIL — CONTROL BROKEN: <${CONTROL_HEADER_2}> is a project-declared header (${tmpRoot}/${CONTROL_HEADER_2} exists) yet was claimed external (reason=${control2.reason ?? "none"})`)
}

if (!sibling) {
  failures.push(`(c) FAIL — CONTROL'S SIBLING VACUOUS: the fixture produced no \`imports\` row for <${SIBLING_HEADER}>`)
} else if (!(sibling.ext && sibling.reason === REASON)) {
  failures.push(`(c) FAIL — CONTROL'S SIBLING: <${SIBLING_HEADER}> is a genuine system header in the SAME file yet was not claimed external. The guard swallowed a genuine framework, or the stamp is gone`)
}

try { fs.rmSync(tmpRoot, { recursive: true, force: true }) } catch { /* best effort */ }

const pct = systemRows.length ? ((100 * claimed.length) / systemRows.length).toFixed(1) : "0.0"
const byKind: Record<string, number> = {}
for (const r of claimed) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1
console.log("objective-c system-framework externality — OC-SYS-1")
console.log(`  walked ${parsed} files (${failed} unreadable/unparseable) of ${files.length} found under ${ROOT}`)
console.log(`  (a) system-framework include rows: ${systemRows.length}  claimed external: ${claimed.length} (${pct}%)  not claimed: ${systemRows.length - claimed.length}`)
console.log(`      by kind: ${Object.entries(byKind).sort().map(([k, v]) => `${k} ${v}`).join(" · ") || "(none)"}`)
console.log(`      non-vacuity floor ${FLOOR}: ${systemRows.length >= FLOOR ? "PASS" : "FAIL"}`)
console.log(`      e.g. ${[...new Set(claimed.slice(0, 8).map((r) => r.target))].join(", ") || "(none)"}`)
console.log(`  (b) CONTROL — a project-declared header must NOT be claimed:`)
console.log(`      <${CONTROL_HEADER}>  ${control ? (control.ext ? "CLAIMED EXTERNAL (must not) — RED" : "not external OK") : "MISSING — vacuous"}   (in-vocabulary prefix, project holds the header)`)
console.log(`      <${CONTROL_HEADER_2}>  ${control2 ? (control2.ext ? "CLAIMED EXTERNAL (must not) — RED" : "not external OK") : "MISSING — vacuous"}   (project holds the header)`)
console.log(`  (c) CONTROL'S SIBLING — a genuine system header in the SAME file must BE claimed:`)
console.log(`      <${SIBLING_HEADER}>  ${sibling ? (sibling.ext && sibling.reason === REASON ? "external OK" : "NOT external — RED") : "MISSING — vacuous"}`)

if (failures.length > 0) {
  console.log("")
  for (const f of failures) console.log("  " + f)
  console.log("\nRESULT: RED")
  process.exit(1)
}
console.log("\nRESULT: GREEN")
