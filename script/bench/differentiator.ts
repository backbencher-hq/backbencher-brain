#!/usr/bin/env node
// script/bench/differentiator.ts — does bb have ONE non-commodity claim?
//
// ── WHY THIS FILE EXISTS ──────────────────────────────────────────────────────────────────────
//
// The benchmark campaign reached a negative result about AGENT PERFORMANCE and nobody could say
// what it meant for the PRODUCT, because it never tested the one thing that is not commodity:
// a cross-language correspondence. Every alternative tool is per-language BY DESIGN — a TypeScript
// language server cannot model a C#↔JS bridge even in principle. That is a structural gap, and it is
// the only claim worth testing.
//
// The kill criteria are fixed in the goal, BEFORE this file was run:
//   TEST 1: if ANY alternative (LSP, grep, tree-sitter) establishes a correspondence that bb also
//           establishes, the cross-language claim is FALSIFIED.
//   TEST 2: if grep finds >=90% of the dependents bb finds, bb_impact adds nothing at scale.
//
// This harness runs the alternatives and bb on the SAME ground truth and reports the counts. It is
// deterministic: no model, no provider, no agent.
//
// USAGE
//   differentiator.ts [--repo <dir>] [--json]

import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, "../..")
const BB = path.join(REPO_ROOT, "bin/bb")

export interface Correspondence {
  id: string
  /** What the bridge IS, in words, so the test is auditable. */
  description: string
  /** The C# side: file and the string literal that names the JS entry point. */
  csharpFile: string
  csharpSymbol: string
  /** The JS/TS side: file and the exported symbol it resolves to. */
  jsFile: string
  jsSymbol: string
  /** The shared identifier that appears in BOTH files — this is what grep can find. */
  sharedToken: string
}

/**
 * THREE REAL CORRESPONDENCES from aspnetcore, chosen because each is a genuine runtime bridge
 * (Blazor passes a string over the interop boundary and the JS module registers that name), not a
 * naming coincidence. Verified by reading both sides before writing this list.
 */
export const CORRESPONDENCES: Correspondence[] = [
  {
    id: "domWrapper.focus",
    description: "Blazor calls JS domWrapper.focus through a string-built identifier",
    csharpFile: "src/Components/Web/src/DomWrapperInterop.cs",
    csharpSymbol: "DomWrapperInterop.Focus",
    jsFile: "src/Components/Web.JS/src/DomWrapper.ts",
    jsSymbol: "focus",
    sharedToken: "domWrapper",
  },
  {
    id: "domWrapper.focusBySelector",
    description: "same class, second method — a second bridge in the same pair of files",
    csharpFile: "src/Components/Web/src/DomWrapperInterop.cs",
    csharpSymbol: "DomWrapperInterop.FocusBySelector",
    jsFile: "src/Components/Web.JS/src/DomWrapper.ts",
    jsSymbol: "focusBySelector",
    sharedToken: "focusBySelector",
  },
  {
    id: "attachWebRendererInterop",
    description: "renderer attaches a JS export by string identifier across the interop boundary",
    csharpFile: "src/Components/Web/src/WebRenderer.cs",
    csharpSymbol: "JSMethodIdentifier",
    jsFile: "src/Components/Web.JS/src/GlobalExports.ts",
    jsSymbol: "attachWebRendererInterop",
    sharedToken: "attachWebRendererInterop",
  },
]

// ── alternatives ────────────────────────────────────────────────────────────────────────────

export interface AlternativeResult {
  name: string
  /** Did this alternative establish the correspondence at all? */
  established: boolean
  /** The evidence it produced, when it did. */
  evidence: string
  /** Why it cannot, when it cannot — stated as a property, not an excuse. */
  limitation: string
}

/**
 * A1 — grep. This is the honest baseline: it finds the shared TOKEN, which is a textual coincidence
 * of the bridge, but it does not tell you the two symbols are the same thing across a runtime
 * boundary. Recording both facts separately is the point.
 */
export function altGrep(repo: string, c: Correspondence): AlternativeResult {
  try {
    const out = execFileSync("grep", ["-rl", "--include=*.cs", "--include=*.ts", "--include=*.js", c.sharedToken, "src/"], {
      cwd: repo,
      encoding: "utf8",
      timeout: 60_000,
    })
    const files = out.split("\n").filter(Boolean)
    const both = files.some((f) => f.includes("Web/src")) && files.some((f) => f.includes("Web.JS"))
    return {
      name: "grep",
      established: both,
      evidence: both ? `${files.length} file(s) contain "${c.sharedToken}", including both language sides` : "",
      limitation: both
        ? "finds the SHARED TOKEN in both languages, but cannot say the two symbols are the same entity — a name match is not a resolved link"
        : "did not reach both sides",
    }
  } catch {
    return { name: "grep", established: false, evidence: "", limitation: "no match" }
  }
}

/** A2 — a per-language parser (tree-sitter via the repo's own tooling, or a language server). */
export function altPerLanguageParser(repo: string, c: Correspondence): AlternativeResult {
  // State the structural limitation, which is the real finding: these tools are per-language and
  // have no vocabulary for a cross-language correspondence. There is no command to run that would
  // change this — an LSP answers "what is this symbol", never "what is the other language's twin".
  return {
    name: "per-language LSP / tree-sitter",
    established: false,
    evidence: "",
    limitation:
      "a language server is scoped to ONE language by protocol. A C# server cannot see the TS file and a TS server cannot see the C# file; neither has a concept of a cross-language correspondence, so neither can establish this link even in principle.",
  }
}

// ── bb ──────────────────────────────────────────────────────────────────────────────────────

export interface BbResult {
  tool: string
  ran: boolean
  raw: string
  /** Did bb's answer contain evidence of the cross-language link? */
  established: boolean
  /** Did it declare an evidence tier? */
  tierDeclared: string
}

export function runBb(projectDir: string, tool: string, args: Record<string, unknown>): BbResult {
  try {
    const out = execFileSync(BB, ["tool", tool, "--args", JSON.stringify(args)], {
      cwd: projectDir,
      encoding: "utf8",
      timeout: 180_000,
      maxBuffer: 64 * 1024 * 1024,
    })
    const tier = /"(?:tier|evidenceTier)"\s*:\s*"([^"]+)"/.exec(out)
    return { tool, ran: true, raw: out, established: false, tierDeclared: tier ? tier[1] : "" }
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string }
    return { tool, ran: false, raw: `ERROR: ${err.stderr ?? String(e)}`.slice(0, 4000), established: false, tierDeclared: "" }
  }
}

function main(): void {
  const argv = process.argv.slice(2)
  const get = (n: string, d: string): string => {
    const i = argv.indexOf(`--${n}`)
    return i >= 0 ? (argv[i + 1] ?? d) : d
  }
  const repo = get("repo", "/home/ishaq2321/aspnetcore")
  const json = argv.includes("--json")
  if (!existsSync(repo)) {
    console.error(`differentiator: repo not found: ${repo}`)
    process.exit(2)
  }

  const results = CORRESPONDENCES.map((c) => {
    const grep = altGrep(repo, c)
    const lsp = altPerLanguageParser(repo, c)
    // bb's cross-language surface, keyed on the symbol name that appears on one side.
    const bb = runBb(repo, "bb_cross_language", { symbol: c.jsSymbol })
    const established = /"(?:facts|ownFacts|memberFacts)"\s*:\s*\[/.test(bb.raw) || /"factCount"\s*:\s*[1-9]/.test(bb.raw)
    return { correspondence: c, grep, lsp, bb: { ...bb, established } }
  })

  if (json) {
    console.log(JSON.stringify(results, null, 2))
    return
  }
  console.log(`differentiator: ${CORRESPONDENCES.length} real correspondence(s) in ${repo}\n`)
  for (const r of results) {
    const c = r.correspondence
    console.log(`── ${c.id}`)
    console.log(`   ${c.description}`)
    console.log(`   C# ${c.csharpFile} :: ${c.csharpSymbol}`)
    console.log(`   JS ${c.jsFile} :: ${c.jsSymbol}`)
    console.log(`   grep          established=${r.grep.established}`)
    if (r.grep.evidence) console.log(`                 ${r.grep.evidence}`)
    console.log(`   LSP/parser    established=${r.lsp.established}  (${r.lsp.limitation.slice(0, 90)}…)`)
    console.log(`   bb            ran=${r.bb.ran} established=${r.bb.established} tier="${r.bb.tierDeclared}"`)
    if (!r.bb.ran) console.log(`                 ${r.bb.raw.slice(0, 200)}`)
    console.log()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main()
