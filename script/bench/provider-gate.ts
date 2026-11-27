#!/usr/bin/env node
// script/bench/provider-gate.ts — fail fast when the provider refuses the session.
//
// WHY THIS EXISTS. Measured over 140 recorded probe runs: 34 carried FREEPI_ADS_REQUIRED,
// whose message is literal -- "Keep the FreePi bar above the composer in view, then retry."
// Those failures are not spread evenly; they cluster into bursts that line up exactly with the
// owner being away:
//
//   11-25 22:53  44 consecutive probes OK      (owner present)
//   11-27 01:45  23 consecutive probes FAILED  (owner asleep; FreePi bar not in view)
//   11-27 03:04   6 consecutive probes OK      (owner back)
//
// A closed window therefore does not cost one cell, it costs every cell a wave attempts -- the
// diagnosis wave burned 24 of 25 runs to this and produced no measurement at all. Silence that
// looks like a result is the failure mode this whole campaign exists to avoid, so a run must
// STOP rather than record an infra_error it will later have to explain.
//
// This gate asks the provider a trivial question through the SAME profile the benchmark will
// use, and reports one of three verdicts:
//
//   READY        the provider answered; safe to launch work
//   ADS_REQUIRED the FreePi bar is not in view; the owner must open it -- do not spend a cell
//   BROKEN       any other failure; the message is printed verbatim
//
// USAGE
//   provider-gate.ts --dsh-home <home> [--tries 3] [--json]
// Exit 0 READY, 2 ADS_REQUIRED (a wait-for-human condition), 1 BROKEN.

import { spawnSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { existsSync } from "node:fs"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../..")

export type Verdict = "READY" | "ADS_REQUIRED" | "BROKEN"

export interface GateResult {
  verdict: Verdict
  tries: number
  code: string | null
  message: string | null
}

/** One probe turn through the given DSH home. */
function attempt(dshHome: string, timeoutMs: number): { code: string | null; message: string | null; text: string } {
  const r = spawnSync(
    "dsh",
    ["--profile", "headless", "--json", "reply with exactly: OK"],
    {
      encoding: "utf8",
      timeout: timeoutMs,
      env: { ...process.env, DSH_HOME: dshHome },
      maxBuffer: 16 * 1024 * 1024,
    },
  )
  const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`
  // The terminal `final` event carries the reason; a bare "error:" line is the launcher's.
  let code: string | null = null
  let message: string | null = null
  for (const line of out.split("\n")) {
    if (!line.trim().startsWith("{")) continue
    try {
      const e = JSON.parse(line) as {
        type?: string
        reason?: { kind?: string; error?: { code?: string; message?: string } }
        text?: string
      }
      if (e.type === "final") {
        const err = e.reason?.error
        if (err?.code) code = err.code
        if (err?.message) message = err.message
        if (e.reason?.kind === "completed" && typeof e.text === "string" && e.text.trim().length > 0) {
          return { code: null, message: null, text: e.text }
        }
      }
    } catch {
      /* not a JSON line */
    }
  }
  if (code === null) {
    const m = /FREEPI_ADS_REQUIRED/.exec(out)
    if (m) code = "FREEPI_ADS_REQUIRED"
  }
  return { code, message, text: out.slice(-400) }
}

export function checkProvider(dshHome: string, tries = 3, timeoutMs = 120_000): GateResult {
  if (!existsSync(path.join(dshHome, "profiles", "headless"))) {
    return { verdict: "BROKEN", tries: 0, code: "NO_PROFILE", message: `no headless profile under ${dshHome}` }
  }
  let last: { code: string | null; message: string | null } = { code: null, message: null }
  for (let i = 1; i <= tries; i++) {
    const r = attempt(dshHome, timeoutMs)
    if (r.code === null && r.text.trim().length > 0) return { verdict: "READY", tries: i, code: null, message: null }
    last = { code: r.code, message: r.message }
    // A missing FreePi bar will NOT fix itself between attempts; retrying burns clock for nothing.
    if (r.code === "FREEPI_ADS_REQUIRED") return { verdict: "ADS_REQUIRED", tries: i, ...last }
  }
  return { verdict: "BROKEN", tries, ...last }
}

function main(): void {
  const argv = process.argv.slice(2)
  const get = (n: string): string | null => {
    const i = argv.indexOf(`--${n}`)
    return i >= 0 ? argv[i + 1] ?? null : null
  }
  const home = get("dsh-home") ?? process.env.DSH_HOME ?? path.join(process.env.HOME ?? "", ".dsh")
  const tries = Number(get("tries") ?? "3")
  const r = checkProvider(home, tries)
  if (argv.includes("--json")) {
    console.log(JSON.stringify(r))
  } else if (r.verdict === "READY") {
    console.log(`provider-gate: READY (attempt ${r.tries}) — safe to launch`)
  } else if (r.verdict === "ADS_REQUIRED") {
    console.log(
      `provider-gate: ADS_REQUIRED\n` +
        `  The provider refuses every session until the FreePi bar is visible above the composer.\n` +
        `  Open this session in the DeepSeek Harness window with the FreePi bar showing, then re-run.\n` +
        `  Measured cost of NOT checking: one wave spent 24 of 25 runs on this and produced no number.`,
    )
  } else {
    console.log(`provider-gate: BROKEN after ${r.tries} attempt(s)${r.code ? ` [${r.code}]` : ""}${r.message ? ` — ${r.message}` : ""}`)
  }
  process.exit(r.verdict === "READY" ? 0 : r.verdict === "ADS_REQUIRED" ? 2 : 1)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
