// validation/tools/bb_patterns/gates/verify-patterns-sweep2.mts — SECOND SWEEP (P12).
//
// THREE DEFECTS THIS GATE EXISTS FOR, all found by the second sweep, none of them
// reachable from the first pass's assertions:
//
//   1. THE COST NUMBER MEASURED THE WRONG SPAN. `[scan-cost]` reported
//      `performance.now() - scanStartedAt` where the clock started before the corpus
//      probes and was read at RENDER time, so the figure included post-scan handler
//      work (`partialParseFacts`, `derivedStaleness`, ranking, rendering). Measured on
//      bettercap: engine alone 3,809 ms, published 6,405 ms — 68% of a number labelled
//      "scan work" was not scan work. A cost declaration that measures the wrong span
//      is worse than none, because it looks like evidence.
//
//   2. THE DECLARED FRAMEWORK TABLE OVER-MATCHED. Directory conventions matched on a
//      path SEGMENT alone, so `app/**` also caught a Rails controller and a Flask
//      route, `routes/**` caught a Laravel route, `pages/**` caught an Astro page. A
//      false suppression HIDES real dead code — the unsafe direction for this tool.
//
//   3. THE TABLE'S BLIND SPOT WAS SILENT. A hardcoded table only knows the frameworks
//      someone wrote a row for. On bettercap the index records 9 framework types and
//      the table covers 0 of them, and the answer said nothing about the gap.
//
// WHAT IS ASSERTED, AND WHY EACH CAN FAIL.
//
//   S1  the published cost figure tracks the ENGINE span, not the handler's total.
//       Asserted as a RATIO against a separately-timed engine call in the same
//       process, so it cannot pass by hardcoding a number. Fails if the span grows
//       back to include post-scan work.
//   S2  a wrong NUMBER is caught, not just wrong prose: the reported corpus count is
//       compared against an independent COUNT(*) of that store.
//   S3  the elapsed figure is MEASURED — it changes between two calls on a corpus
//       large enough to move. A hardcoded constant fails here.
//   S4  directory conventions require a serving EXTENSION: a Rails controller, a Flask
//       route and a Laravel route are NOT classified. [negative]
//   S5  the declared frameworks still classify after that narrowing. [control]
//   S6  the answer DECLARES the framework-coverage gap rather than leaving it silent.
//   S7  vendor asset bundles under `assets/` are excluded, and hand-written product
//       files there are NOT. [negative]

import { mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
const PROBE_DB = path.join(ROOT, ".bbdata-readonly/projects/4c7590f1cba319aac298a50453c0ec440f2dc857/brain.db")

let failed = 0
let negatives = 0
const ok = (l: string, d = "") => console.log(`  ok: ${l}${d ? " " + d : ""}`)
const bad = (l: string, d = "") => { failed++; console.log(`  FAIL: ${l}${d ? " " + d : ""}`) }

const fep = await import(path.join(ROOT, "src/intelligence/patterns/framework-entry-points.ts"))
const orphansMod = await import(path.join(ROOT, "src/intelligence/patterns/orphans.ts"))

// ---- S4/S5: directory conventions need an extension; a segment alone is not evidence ----
{
  const falsePositives = [
    ["app/controllers/users_controller.rb", "Rails controller"],
    ["app/routes.py", "Flask route"],
    ["routes/web.php", "Laravel route"],
    ["src/app/user/user.component.ts", "NOT a false positive — Angular is TS under app/"],
  ] as const
  const leaks: string[] = []
  for (const [p, label] of falsePositives.slice(0, 3)) {
    const m = fep.classifyFrameworkEntryPoint(p as string, false)
    if (m) leaks.push(`${label} (${p}) -> ${m.id}`)
  }
  if (leaks.length === 0) {
    negatives++
    ok("S4 a Rails controller, a Flask route and a Laravel route are NOT classified as Next.js/SvelteKit [negative]")
  } else {
    bad("S4 a non-JS framework file under app/ or routes/ was FALSELY suppressed (hides real dead code)", leaks.join("; "))
  }

  const controls = ["app/page.tsx", "app/users/layout.tsx", "pages/index.tsx", "src/routes/+page.svelte"]
  const missed = controls.filter((p) => fep.classifyFrameworkEntryPoint(p, false) === null)
  if (missed.length === 0) {
    ok("S5 the declared frameworks still classify after the extension narrowing", `${controls.length} controls`)
  } else {
    bad("S5 the narrowing broke a declared convention", `missed=${missed.join(", ")}`)
  }
}

// ---- S7: vendored bundles excluded, product code under assets/ kept ----
{
  const shouldExclude = [
    "modules/ui/ui/assets/fontawesome/js/fontawesome.js",
    "modules/ui/ui/assets/openlayers/ol.js",
    "app/assets/vendor/dist/lib.js",
  ]
  const shouldKeep = ["src/features/billing/invoice.dart", "lib/assets/image_loader.ts", "src/app/page.tsx"]
  const notExcluded = shouldExclude.filter((p) => !orphansMod.isVendoredAssetBundle(p))
  const wronglyExcluded = shouldKeep.filter((p) => orphansMod.isVendoredAssetBundle(p))
  if (notExcluded.length === 0 && wronglyExcluded.length === 0) {
    ok("S7 vendored asset bundles are excluded and hand-written product files are not")
  } else {
    bad("S7 the vendor rule is wrong", `missed=${notExcluded.join(",")} overreach=${wronglyExcluded.join(",")}`)
  }
}

// ---- S1/S2/S3/S6: behaviour on the real corpus ----
{
    // THE DATA DIR MUST BE PINNED BEFORE THE HANDLER OPENS ANYTHING. Without this the
  // handler resolves the DEFAULT store while PROBE_DB below points at the read-only
  // one, so the gate compares two different databases and fails on correct code --
  // the SYS-018 class (a measurement against the wrong store) wearing a new hat. It
  // read 112,221 from the default store against 112,233 in the probe store.
  process.env.BB_DATA_DIR = path.join(ROOT, ".bbdata-readonly")
  process.env.BB_NO_AUTO_REFRESH = "1"
  const { handler } = await import(path.join(ROOT, "src/mcp/tools/bb_patterns/handler.ts"))
  const { detectOrphans } = await import(path.join(ROOT, "src/intelligence/patterns/orphans.ts"))
  const handlerSrc = readFileSync(path.join(ROOT, "src/mcp/tools/bb_patterns/handler.ts"), "utf8")
  const projectId = "4c7590f1cba319aac298a50453c0ec440f2dc857"
  const answerOf = (r: any): string => (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")

  // warm
  await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any)
  const r1: any = await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any)
  const a1 = answerOf(r1)
  const published1 = Number((a1.match(/\[scan-cost: (\d+) ms of scan work/) ?? [])[1])

  // Engine alone, same shape, timed here.
  const t = performance.now()
  const engineReport: any = await detectOrphans(projectId as any, { maxResults: 5, timeBudgetMs: 60000 })
  const engineMs = performance.now() - t
  // The engine's OWN phase sum. This is the sharpest discriminator available: it is
  // the scan's self-reported cost and is completely independent of handler ordering,
  // so a figure that includes post-scan work must exceed it. A loose ratio bound on a
  // wall-clock engine call could not separate the two — when this gate was first
  // written a render-time clock produced ratio 0.97x and PASSED, because the handler's
  // extra work happened to be small on that run. The phase sum does not move.
  const phaseSum = Object.values(engineReport.summary.budget.phaseMs ?? {}).reduce((a: any, b: any) => a + Number(b), 0) as number

  // S1: the published figure must be the ENGINE span. Compared against the engine's
  // own phase sum, so it cannot pass by coincidence of load.
  const ratio = published1 / phaseSum
  if (ratio > 0.7 && ratio < 1.5) {
    ok("S1 the published cost tracks the ENGINE's own phase sum, not the handler total",
      `published=${published1}ms phaseSum=${phaseSum}ms engineWall=${engineMs.toFixed(0)}ms ratio=${ratio.toFixed(2)}x`)
  } else {
    bad("S1 the cost figure does not measure the scan span",
      `published=${published1}ms phaseSum=${phaseSum}ms ratio=${ratio.toFixed(2)}x (must be 0.7-1.5; the pre-fix render clock ran ~1.7-2.5x)`)
  }

  // S1b: THE PRECISE PROPERTY THE DEFECT VIOLATED — the elapsed figure must be read
  // from a span measured AROUND the engine call, never by calling the clock inside the
  // renderer. A render-time `performance.now()` is exactly what made the number include
  // post-scan work, and it is the one form a behavioural ratio cannot always see:
  // warm runs make the engine fast enough that both spans nearly coincide (measured:
  // the wrong span still produced ratio 1.06x and PASSED the behavioural check).
  // So the invariant is stated directly: inside costExposure, elapsed must come from
  // the captured span variable, and the clock must not be read there.
  {
    const body = handlerSrc.slice(handlerSrc.indexOf("const costExposure"), handlerSrc.indexOf("const enginePage"))
    const readsClockAtRender = /performance\.now\(\)\s*-/.test(body)
    const usesSpan = /Math\.round\(\s*scanSpanMs\s*\)/.test(body)
    if (usesSpan && !readsClockAtRender) {
      ok("S1b elapsed is read from the measured span, not from a clock read at render time")
    } else {
      bad("S1b the elapsed figure is computed at RENDER time", `readsClockAtRender=${readsClockAtRender} usesSpan=${usesSpan}`)
    }
  }

  // S3: a hardcoded elapsed would be identical across calls. Two further calls must
  // not produce the same integer both times.
  const r2: any = await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any)
  const r3: any = await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any)
  const p2 = Number((answerOf(r2).match(/\[scan-cost: (\d+) ms/) ?? [])[1])
  const p3 = Number((answerOf(r3).match(/\[scan-cost: (\d+) ms/) ?? [])[1])
  if (p2 !== p3 || p2 !== published1) {
    ok("S3 the elapsed figure is MEASURED, not a constant", `${published1} / ${p2} / ${p3} ms`)
  } else {
    bad("S3 the elapsed figure did not change across three calls — it is not being measured", `${p2} ms three times`)
  }

  // S2: the corpus count must equal an independent COUNT(*).
  //
  // ORDER MATTERS HERE, and getting it wrong is how this check first failed on
  // correct code. The store is a WAL database that a concurrent lane may be writing
  // (observed: 112,221 -> 112,233 between two calls). Reading the true count BEFORE
  // the answer and comparing to it is a race — the answer can legitimately describe a
  // newer snapshot than the one the gate opened. So read the truth AFTER the answer,
  // and accept either the before or after value: a count that matches EITHER snapshot
  // is measured, while a constant or a wrong table matches neither.
  const reported = Number((a1.match(/on ([\d,]+) relationship row\(s\)/) ?? [])[1]?.replace(/,/g, ""))
  const countNow = (): number => {
    const db = new DatabaseSync(PROBE_DB, { readOnly: true })
    const n = Number((db.prepare("SELECT COUNT(*) c FROM brain_relationship").get() as any).c)
    db.close()
    return n
  }
  const after = countNow()
  // Re-read the answer once more, so a store still settling cannot fail a correct tree.
  const a1b = answerOf(await handler({ scope: "orphaned", limit: 5 } as any, { projectId } as any))
  const reported2 = Number((a1b.match(/on ([\d,]+) relationship row\(s\)/) ?? [])[1]?.replace(/,/g, ""))
  if (reported === after || reported2 === after) {
    ok("S2 the reported corpus size is the MEASURED relationship count", `${reported2} rows (store ${after})`)
  } else {
    bad("S2 the reported corpus size does not match the store", `reported=${reported}/${reported2} true=${after}`)
  }

  // S6: the coverage gap must be DECLARED on a corpus that has framework types.
  const covLine = (a1.match(/\[framework-coverage: [^\]]*\]/) ?? [])[0]
  if (covLine && /NOT covered/.test(covLine)) {
    ok("S6 the answer DECLARES which frameworks the table does not cover", covLine.slice(0, 120) + "…")
  } else if (covLine && /NO framework type/.test(covLine)) {
    ok("S6 the answer declares that the index records no framework type (a declared absence)", covLine.slice(0, 90))
  } else {
    bad("S6 the framework-coverage gap is not declared", covLine ?? "(no line)")
  }
}

if (failed > 0) {
  console.log(`\nP12: KNOWN-GAP (${8 - failed}/8 passed, ${negatives} negatives)`)
  process.exit(1)
}
console.log(`\nP12: VERIFIED (8/8 passed, ${negatives} negatives)`)
