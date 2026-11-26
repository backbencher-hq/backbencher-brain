#!/usr/bin/env node
// script/bench/audit-network.ts — re-read stored traces with the CURRENT network detector.
//
// WHY THIS EXISTS. A contamination gate is only worth what it catches. After fixing the detector
// it is not enough to assert the new regex in isolation; the question a reader will ask is "would
// it have caught the runs that actually leaked?" This answers that directly, by replaying the
// real traces through the shipped detector and printing the offending command.
//
// It is also the retroactive check: any wave recorded before the fix can be re-audited without
// re-running it.
//
// USAGE
//   audit-network.ts [runDir ...]        # default: every run under benchmarks/.work
// Exit 0 when no trace contains a network/install call, 1 when one does.

import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../..")

// The SAME pattern the harness uses, imported so this cannot drift from the gate.
const src = readFileSync(path.join(HERE, "lib", "trace.ts"), "utf8")
const line = src.split("\n").find((l) => l.startsWith("const INSTALL_OR_NET"))
if (!line) {
  console.error("audit-network: cannot find INSTALL_OR_NET in lib/trace.ts")
  process.exit(2)
}
const RE = eval(/const INSTALL_OR_NET = (\/.*\/[a-z]*)\s*$/.exec(line)?.[1] ?? "/(?!)/")

interface Hit {
  run: string
  tool: string
  cmd: string
  why: string
}

function traceFiles(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name === "trace.ndjson") out.push(p)
    }
  }
  if (existsSync(root)) walk(root)
  return out
}

const roots = process.argv.slice(2).length > 0
  ? process.argv.slice(2).map((p) => path.resolve(p))
  : [path.join(REPO_ROOT, "benchmarks", ".work")]

const hits: Hit[] = []
let scanned = 0
for (const root of roots) {
  for (const tf of traceFiles(root)) {
    scanned++
    const run = path.basename(path.dirname(tf))
    for (const raw of readFileSync(tf, "utf8").split("\n")) {
      if (!raw.trim().startsWith("{")) continue
      let e: { type?: string; tool?: string; input?: unknown }
      try {
        e = JSON.parse(raw)
      } catch {
        continue
      }
      if (e.type !== "tool_call") continue
      const s = JSON.stringify(e.input ?? "")
      const m = RE.exec(s)
      if (m) hits.push({ run, tool: String(e.tool ?? ""), cmd: s.slice(0, 160), why: String(m[0]).trim() })
    }
  }
}

console.log(`audit-network: scanned ${scanned} trace(s) under ${roots.length} root(s)`)
if (hits.length === 0) {
  console.log("audit-network: CLEAN — no network/install call in any trace")
  process.exit(0)
}
for (const h of hits) console.log(`  CONTAMINATED ${h.run}  [${h.tool}]  ${h.why}`)
const runs = new Set(hits.map((h) => h.run))
console.log(`audit-network: ${hits.length} call(s) across ${runs.size} run(s)`)
process.exit(1)
