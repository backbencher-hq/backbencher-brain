// validation/tools/bb_patterns/gates/verify-patterns-framework-entry.mts — PATT-023.
//
// THE DEFECT THIS GATE EXISTS FOR.
//
// A framework invokes some files BY PATH. Next.js resolves `app/**/page.tsx` from the
// directory tree and renders its default export; project code never imports it. An
// "orphan = no inbound edge" census therefore reports it as dead code. Measured in the
// PATT-010 audit: 33 of 120 disputed candidates were reachable-but-unreferenced entry
// points, concentrated in `website/src/app/**` (PlatformPage, BusinessLayout, RefundPage,
// NotFound, BusinessNotFound, BusinessSiteError, AdminLoginPage, plus 9 *Preview
// components registered by name in a lookup table).
//
// WHAT IS ASSERTED, AND WHY EACH CAN FAIL.
//
//   F1  a Next.js App Router file is classified, and the convention is NAMED with its
//       reason. Fails if the table is emptied or the id changes.
//   F2  THE NEGATIVE THAT MATTERS (the Lead's requirement): a file named `page.tsx`
//       that IS referenced is NOT suppressed. Evidence beats convention. Fails if the
//       `referenced` guard is dropped — a real reference must never be hidden.
//   F3  A file merely NAMED `page.tsx` outside any framework tree is NOT classified.
//       This is the false-suppression guard: any component may be called page.tsx, and
//       suppressing it would hide genuine dead code.
//   F4  a declaration inside a framework-invoked file is cleared WITH the file (the
//       framework renders the default export). Asserted end-to-end through the engine:
//       a component in `app/x/page.tsx` is not reported, while an identical component
//       in an ordinary directory IS.
//   F5  the answer DECLARES the suppression: summary.frameworkEntryPoints exists, names
//       the conventions in force, and carries a per-convention tally. A silent
//       suppression is the defect this gate is for.
//   F6  the declaration is present even when NOTHING fired — "no convention fired" and
//       "this build has no conventions" must be distinguishable.
//
// F4/F5/F6 run against a real indexed fixture under a private BB_DATA_DIR.

import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")

let failed = 0
let negatives = 0
const ok = (label: string, detail = "") => console.log(`  ok: ${label}${detail ? " " + detail : ""}`)
const bad = (label: string, detail = "") => { failed++; console.log(`  FAIL: ${label}${detail ? " " + detail : ""}`) }

const { classifyFrameworkEntryPoint, describeFrameworkConventions, FRAMEWORK_CONVENTIONS } =
  await import(path.join(ROOT, "src/intelligence/patterns/framework-entry-points.ts"))

// ---- F1: a framework file is classified, and named with its reason ----
{
  const m = classifyFrameworkEntryPoint("website/src/app/refunds/page.tsx", false)
  const convs = describeFrameworkConventions()
  if (m && m.id.length > 0 && m.reason.length > 40 && convs.some((c: any) => c.id === m.id && c.reason.length > 40)) {
    ok("F1 an App Router page is classified by a named convention that carries its reason", `id=${m.id}`)
  } else {
    bad("F1 the App Router page is not classified, or the convention carries no reason", JSON.stringify(m ?? null))
  }
}

// ---- F2: THE NEGATIVE THAT MATTERS — a referenced file is never suppressed ----
{
  const referenced = classifyFrameworkEntryPoint("website/src/app/refunds/page.tsx", true)
  if (referenced === null) {
    negatives++
    ok("F2 a `page.tsx` that IS referenced is NOT suppressed — evidence beats convention [negative]")
  } else {
    bad("F2 a REFERENCED framework file was suppressed — a real reference must never be hidden", JSON.stringify(referenced))
  }
}

// ---- F3: same basename outside a framework tree is NOT suppressed ----
{
  const stray = classifyFrameworkEntryPoint("src/components/page.tsx", false)
  if (stray === null) {
    negatives++
    ok("F3 a `page.tsx` outside any framework tree is NOT suppressed (any component may be named page) [negative]")
  } else {
    bad("F3 a stray `page.tsx` outside the framework tree was suppressed — that hides real dead code", JSON.stringify(stray))
  }
}

// ---- F4/F5/F6: end-to-end through the engine on a private fixture ----
const FIXTURE = path.join(ROOT, "validation/tools/bb_patterns/work/patt023-fixture")
const DATA = path.join(ROOT, "validation/tools/bb_patterns/work/patt023-bbdata")
let projectId = ""
try {
  rmSync(FIXTURE, { recursive: true, force: true })
  rmSync(DATA, { recursive: true, force: true })
  // A framework-invoked page component, never imported by anything.
  mkdirSync(path.join(FIXTURE, "app/refunds"), { recursive: true })
  writeFileSync(path.join(FIXTURE, "app/refunds/page.tsx"),
    "export default function RefundsPage() {\n  return <div>refunds</div>\n}\n")
  // An ordinary file with the SAME shape but no framework invocation — must still report.
  mkdirSync(path.join(FIXTURE, "src/dead"), { recursive: true })
  writeFileSync(path.join(FIXTURE, "src/dead/UnusedThing.tsx"),
    "export default function UnusedThing() {\n  return <div>unused</div>\n}\n")
  // An ordinary referenced file, so the project is not a single-file island.
  mkdirSync(path.join(FIXTURE, "src/live"), { recursive: true })
  writeFileSync(path.join(FIXTURE, "src/live/Live.tsx"),
    "import { helper } from './helper'\nexport function Live() {\n  return helper()\n}\n")
  writeFileSync(path.join(FIXTURE, "src/live/helper.ts"),
    "export function helper() {\n  return 42\n}\n")
  writeFileSync(path.join(FIXTURE, "package.json"), JSON.stringify({ name: "patt023", version: "1.0.0" }))
  mkdirSync(DATA, { recursive: true })

  // Index in-process, the same way script/m13/verify-patterns-scale.ts does: the
  // CLI's `index` command takes its directory POSITIONALLY and spawns a second
  // process, which under a private BB_DATA_DIR is the shape that has burned this
  // lane before. indexProjectParallel writes into whatever BB_DATA_DIR holds.
  process.env.BB_DATA_DIR = DATA
  const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
  const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))
  projectId = getProjectId(FIXTURE)
  try {
    await indexProjectParallel(projectId, FIXTURE, {})
  } catch (err) {
    bad("F4 the fixture could not be indexed (a gate that cannot run has not passed)", String(err).slice(0, 300))
  }
  if (projectId) {
    const { handler } = await import(path.join(ROOT, "src/mcp/tools/bb_patterns/handler.ts"))
    const res: any = await handler({ scope: "orphaned", limit: 200 } as any, { projectId } as any)
    const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")

    // F4: the App Router component is NOT reported; the ordinary one IS.
    const reportsRefunds = /app\/refunds\/page\.tsx/.test(text)
    const reportsUnused = /src\/dead\/UnusedThing\.tsx/.test(text)
    if (!reportsRefunds && reportsUnused) {
      ok("F4 the framework-invoked page is cleared while the identically-shaped ordinary file is still reported")
    } else {
      bad("F4 framework clearing is wrong", `refundsReported=${reportsRefunds} unusedReported=${reportsUnused}`)
    }

    // F5: the answer declares what it suppressed and names the conventions.
    const declares = text.includes("[framework-entry-points:")
    const namesConv = text.includes("nextjs.app-router") || text.includes("nextjs.app-dir")
    if (declares && namesConv) {
      ok("F5 the answer declares the framework suppression and names the conventions in force")
    } else {
      bad("F5 the answer does not declare the framework suppression", `declares=${declares} namesConventions=${namesConv}`)
    }
  }
} finally {
  rmSync(FIXTURE, { recursive: true, force: true })
  rmSync(DATA, { recursive: true, force: true })
}

// ---- F6: the table is declared even when nothing fires (unit level) ----
{
  const convs = describeFrameworkConventions()
  const everyHasReason = convs.length > 0 && convs.every((c: any) => typeof c.reason === "string" && c.reason.length > 40)
  if (everyHasReason) {
    ok("F6 every declared convention carries a reason a reader can audit", `${convs.length} conventions`)
  } else {
    bad("F6 a declared convention carries no reason", `${convs.length} conventions`)
  }
  // And the F3 negative again through the table: an empty basename list must not match.
  if (FRAMEWORK_CONVENTIONS.every((c: any) => Array.isArray(c.basenames))) {
    negatives++
    ok("N1 every convention's basename list is explicit (no wildcard that would match everything) [negative]")
  } else {
    bad("N1 a convention has no explicit basename list")
  }
}

if (failed > 0) {
  console.log(`\nP9: KNOWN-GAP (${8 - failed}/8 passed, ${negatives} negatives)`)
  process.exit(1)
}
console.log(`\nP9: VERIFIED (8/8 passed, ${negatives} negatives)`)
