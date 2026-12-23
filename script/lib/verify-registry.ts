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

/** Every registry command, joined the way the old shell chain did. */
export function verifyChainFor(root: string = REPO_ROOT): string {
  return loadVerifyRegistry(root)
    .gates.map((g) => g.command)
    .join(" && ")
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
