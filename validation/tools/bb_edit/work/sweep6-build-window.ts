// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — SWEEP 6: the PRE-IMAGE RACE IN THE BUILD WINDOW. The
//   descriptor promises the bytes are "re-checked immediately before the write".
//   For the multi-file all-Go refactor they were not: the check ran, then a
//   `go build ./...` BASELINE ran (up to 120 s), and only then did the write loop
//   start — a second window, after the check, in which a concurrent writer's
//   change is silently overwritten.
// WHICH TOOL IT SERVES — bb_edit (mutability write, requiresIndex true).
// WHY IT IS SHAPED THIS WAY — this window cannot be reached by delaying an update:
//   measured, an update's plan phase is ~100-300 ms and its write lands at ~300-900 ms,
//   while a 2-file `go build` is ~40 ms, so earlier attempts either fired before the
//   build or after the write and measured an unraced call. The build is therefore
//   made genuinely slow with ~6000 trivial functions (real compile work, not a
//   mock), and the interloper is a SEPARATE PROCESS fired at a fixed offset. The
//   assertion is about the interloper's MARKER: if it is gone and the edit reports
//   OK, a concurrent change was destroyed.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_edit/evidence/SWEEP-6-build-window.out
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/edit/edit-engine.ts
//   (commitPlan: where the pre-image check sits relative to the build baseline).
// CONTRACTS IT MUST NOT BREAK — the fixture is a temp directory removed on exit;
//   no persistent tree outside the lane is touched.
// ─────────────────────────────────────────────────────────────────────────────

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { spawn } from "node:child_process"
import { tmpdir } from "node:os"
import path from "node:path"
import { Sweep } from "./sweep-probe"

const s = new Sweep("SWEEP-6 pre-image race inside the build window")

const MARK = "INTERLOPER-MARK"
const COLD_CACHE = path.resolve("validation/tools/bb_edit/work/gocache-cold2")

type Arm = { result: "ok" | "refused"; durMs: number; firedAt: number; markerSurvived: boolean; renamed: boolean; error: string }

/**
 * One race arm: a resolvable cross-package Go rename, a slow build baseline, and a
 * separate-process writer that rewrites a PLANNED target during the build.
 */
async function race(delayMs: number): Promise<Arm> {
  const root = mkdtempSync(path.join(tmpdir(), "bb-race-"))
  try {
    writeFileSync(path.join(root, "go.mod"), "module g\n\ngo 1.21\n")
    mkdirSync(path.join(root, "pkg"))
    mkdirSync(path.join(root, "other"))
    const LIB = path.join(root, "pkg/lib.go")
    const MAIN = path.join(root, "main.go")
    const OTHER = path.join(root, "other/other.go")
    writeFileSync(LIB, "package pkg\n\nfunc Target(x int) int {\n\treturn x + 1\n}\n")
    writeFileSync(MAIN, 'package main\n\nimport "g/pkg"\n\nfunc main() {\n\t_ = pkg.Target(1)\n}\n')
    const OTHER0 = 'package other\n\nimport "g/pkg"\n\nfunc Use(x int) int {\n\treturn pkg.Target(x)\n}\n'
    const OTHER_INTERLOPER = OTHER0.replace("return pkg.Target(x)", `// ${MARK}\n\treturn pkg.Target(x)`)
    writeFileSync(OTHER, OTHER0)
    // Real compile work so the build baseline is seconds, not 40 ms.
    let slow = "package other\n\n"
    for (let i = 0; i < 6000; i++) slow += `func slow${i}(a int) int { return a + ${i} }\n`
    writeFileSync(path.join(root, "other/slow.go"), slow)
    process.env.BB_EDIT_GOCACHE = COLD_CACHE

    const { getProjectId } = await import("../../../../src/cli/index")
    const { indexProjectParallel } = await import("../../../../src/ast/parallel-indexer")
    const { executeEdit } = await import("../../../../src/intelligence/edit/edit-engine")
    const projectId = getProjectId(root)
    await indexProjectParallel(projectId as any, root, {})

    const READY = path.join(root, ".ready"), GO = path.join(root, ".go"), FIRED = path.join(root, ".fired")
    const script = `const fs=require("fs");
      fs.writeFileSync(${JSON.stringify(READY)},"1");
      const t=setInterval(()=>{
        if(!fs.existsSync(${JSON.stringify(GO)}))return;
        clearInterval(t);
        setTimeout(()=>{
          fs.writeFileSync(${JSON.stringify(OTHER)},${JSON.stringify(OTHER_INTERLOPER)});
          fs.writeFileSync(${JSON.stringify(FIRED)},Date.now().toString());
        },${delayMs});
      },1);`
    spawn(process.execPath, ["-e", script], { stdio: "ignore" })
    const started = Date.now()
    while (!existsSync(READY)) await new Promise((r) => setTimeout(r, 2))
    writeFileSync(GO, "1")

    let result: "ok" | "refused" = "ok"
    let error = ""
    try {
      await executeEdit(root, projectId as any, { mode: "refactor", symbolName: "Target", filePath: "pkg/lib.go", newName: "TargetRenamed", format: false })
    } catch (e: any) {
      result = "refused"
      error = String(e?.message ?? e)
    }
    const durMs = Date.now() - started
    const firedAt = (() => { try { return Number(readFileSync(FIRED, "utf8")) - started } catch { return -1 } })()
    const otherNow = readFileSync(OTHER, "utf8")
    return { result, durMs, firedAt, markerSurvived: otherNow.includes(MARK), renamed: otherNow.includes("TargetRenamed"), error }
  } finally {
    try { rmSync(root, { recursive: true, force: true }) } catch { /* best effort */ }
  }
}

await (async () => {
  // ── control: the SAME refactor with no interloper at all ────────────────
  // Without this, a "refused" result in the arms below would be indistinguishable
  // from a fixture that cannot be edited, and the arms would prove nothing.
  {
    const a = await race(60_000) // fires long after the call is over
    s.check("build-window/control", "an undisturbed cross-package rename SUCCEEDS", a.result === "ok", a.error.slice(0, 240))
    s.check("build-window/control", "and it renamed the call site in the OTHER package", a.renamed, "call site not renamed")
  }

  // ── the race: writer fires inside the build baseline ────────────────────
  const arms: Arm[] = []
  for (const delay of [700, 900, 1100]) arms.push(await race(delay))
  for (const a of arms) {
    console.log(`  fired=${String(a.firedAt).padStart(5)}ms dur=${String(a.durMs).padStart(5)}ms ${a.result.padEnd(7)} markerSurvived=${a.markerSurvived} renamed=${a.renamed}`)
  }
  const clobbered = arms.filter((a) => a.firedAt > 0 && !a.markerSurvived && a.result === "ok")
  const refused = arms.filter((a) => a.result === "refused")
  s.check("build-window/race", "the interloper actually landed inside the call (the window was entered)", arms.some((a) => a.firedAt > 0 && a.firedAt < a.durMs), JSON.stringify(arms.map((a) => `${a.firedAt}/${a.durMs}`)))
  s.check(
    "build-window/race",
    "a concurrent write inside the build window is NOT silently clobbered",
    clobbered.length === 0,
    `clobbered in ${clobbered.length}/${arms.length} arms: a ` + "`go build` baseline ran between the pre-image check and the write, so the interloper's bytes were overwritten by an edit reported OK",
  )
  s.check(
    "build-window/race",
    "when the interloper lands in the window the edit REFUSES",
    refused.length === arms.length,
    `${refused.length}/${arms.length} refused — the pre-image check must run AFTER the build baseline, immediately before the write`,
  )
  if (refused.length > 0) {
    s.check("build-window/race", "the refusal names the changed-on-disk cause", /changed on disk|planning and committing/i.test(refused[0].error), refused[0].error.slice(0, 240))
  } else {
    s.check("build-window/race", "the refusal names the changed-on-disk cause", false, "no refusal to inspect")
  }

  process.exit(s.verdict())
})()
