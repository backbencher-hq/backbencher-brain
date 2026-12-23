// script/lib/verify-registry.ts — the gate registry's single reader.
//
// The 386-step `npm run verify` shell string in package.json could only be
// matched with `.includes()`; it grew for a year and could not say which gate
// ran in which tier or what its inputs were. The registry in
// `script/verify/gates.json` is the structured form (id, command, category,
// tier, inputs, timeout), and `script/verify/run.ts` executes it.
//
// Gates that assert their own wiring still ask "is gate X in the verify
// chain?". They go through this module rather than parsing package.json:
// `verifyChainFor(root)` returns the registry's flat command list, so an
// existing `.includes("script/m13/verify-evidence.ts")` assertion keeps its
// exact meaning without hardcoding the chain a second time.
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

export const REPO_ROOT = path.resolve(import.meta.dirname ?? ".", "../..")

export type GateTier = "pr" | "deep" | "release" | "corpus"

export interface Gate {
  id: string
  command: string
  category: string
  tier: GateTier
  always?: boolean
  /** Prerequisite: runs first, sequentially, before the parallel phase. */
  pre?: boolean
  /** Runs after the parallel phase, sequentially: the gate builds or packs, and
   *  `npm run build` holds a fleet lock and clears dist/ — two in parallel
   *  REFUSE (`another build already holds .fleet-build.lock`) or race readers. */
  serial?: boolean
  inputs: string[]
  timeoutSec?: number
  notes?: string
}

export interface GateRegistry {
  schemaVersion: number
  note?: string
  tiers: Record<string, string>
  gates: Gate[]
}

/** The registry for a repo root (a sandbox passes its own root). */
export function registryPathFor(root: string): string {
  return path.join(root, "script/verify/gates.json")
}

export function loadVerifyRegistry(root: string = REPO_ROOT): GateRegistry {
  const p = registryPathFor(root)
  if (!existsSync(p)) {
    // A gate sandbox that copied only package.json (not script/verify/gates.json)
    // asks about "the verify chain"; the chain IS the real repository's registry,
    // so fall back to it when the sandbox is not the repo itself. A tree that
    // predates the registry entirely still gets the flat-package.json parse.
    const repoReg = registryPathFor(REPO_ROOT)
    if (root !== REPO_ROOT && existsSync(repoReg)) {
      const raw = JSON.parse(readFileSync(repoReg, "utf8")) as GateRegistry
      if (Array.isArray(raw.gates)) return raw
    }
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
      scripts?: Record<string, string>
    }
    const parse = (s: string | undefined, tier: GateTier): Gate[] =>
      String(s ?? "")
        .split(" && ")
        .map((c) => c.trim())
        .filter(Boolean)
        .map((command) => ({ id: command, command, category: "legacy", tier, inputs: [] }))
    return {
      schemaVersion: 0,
      tiers: {},
      gates: [...parse(pkg.scripts?.verify, "deep"), ...parse(pkg.scripts?.["verify:fast"], "pr")],
    }
  }
  const raw = JSON.parse(readFileSync(p, "utf8")) as GateRegistry
  if (!Array.isArray(raw.gates)) throw new Error(`${p}: gates[] missing`)
  return raw
}

/** Expand an npm/bun alias to the script commands it runs (one level, plus
 *  transitively — a chain is a chain). Used by verifyChainFor so a gate that
 *  is removed as a duplicate but still RUNS through `npm run docs:verify`
 *  stays visible to the wiring assertions ("is gate X in the verify chain?"). */
function expandAliases(commands: string[], root: string, depth = 0): string[] {
  if (depth > 4) return commands
  let scripts: Record<string, string> = {}
  try {
    scripts = (JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { scripts?: Record<string, string> }).scripts ?? {}
  } catch {
    return commands
  }
  const out: string[] = []
  for (const cmd of commands) {
    out.push(cmd)
    const m = cmd.match(/^(?:npm|bun) run ([a-z0-9:_-]+)\s*$/)
    if (!m) continue
    const name = m[1]!
    if (name === "verify" || name === "verify:fast" || name === "verify:pr" || name === "verify:release" || name === "verify:corpus" || name === "verify:all") continue
    const expanded = scripts[name]
    if (typeof expanded !== "string" || expanded.length === 0) continue
    const parts = expanded.split(" && ").map((s) => s.trim()).filter(Boolean)
    out.push(...expandAliases(parts, root, depth + 1))
  }
  return out
}

/** Every registry command, joined the way the old shell chain did. npm/bun
 *  aliases are EXPANDED in the returned text: a gate reached through
 *  `npm run docs:verify` is still "in the verify chain" for the wiring
 *  assertions that search this string. */
export function verifyChainFor(root: string = REPO_ROOT): string {
  const commands = loadVerifyRegistry(root).gates.map((g) => g.command)
  return expandAliases(commands, root).join(" && ")
}

/** The PR-tier command list (the CI bar). */
export function fastChainFor(root: string = REPO_ROOT): string {
  return loadVerifyRegistry(root)
    .gates.filter((g) => g.tier === "pr")
    .map((g) => g.command)
    .join(" && ")
}

/** Commands at or below a tier: pr ⊂ deep ⊂ release; corpus is its own lane. */
export function commandsForTier(tier: GateTier, root: string = REPO_ROOT): string[] {
  const gates = loadVerifyRegistry(root).gates
  if (tier === "corpus") return gates.filter((g) => g.tier === "corpus").map((g) => g.command)
  if (tier === "pr") return gates.filter((g) => g.tier === "pr").map((g) => g.command)
  if (tier === "deep") return gates.filter((g) => g.tier === "pr" || g.tier === "deep").map((g) => g.command)
  return gates.filter((g) => g.tier !== "corpus").map((g) => g.command)
}
