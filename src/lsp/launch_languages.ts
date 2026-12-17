// src/lsp/launch_languages.ts — the SINGLE owner of the bb_lsp launch set.
// Author: Muhammad Ishaq Khan
//
// History: the set was "the five #419-CONFORMANT languages" (M24) and lived
// duplicated in hover.ts and server.ts (a drift hazard found by M29.R2's wave
// execution). M29.R2's wave-1 execution — owner-approved languages recorded
// in validation/m29/results/wave-1-approval.json — extends the set with
// javascript and python (contract §9: language N+1 joins as a routine gated
// wave, and M29.R2's mandate is exactly this onboarding).
//
// Authority rule: this set changes ONLY through an owner-approved wave record
// (validation/mXX/results/wave-N-approval.json). The verifier
// (script/m29/verify-wave-protocol.ts) drift-gates this file against the
// approval record: a language here without approval, or approved but missing,
// fails the gate.

import path from "node:path"
// D3: the ONE owner of the .m ambiguity (matlab vs objective-c).
import { detectLanguageFromPath } from "../ast/language-detection"

/** The launch set: languages bb_lsp serves with real index-backed features.
 *  Extension order: M24 launch five, M29 wave 1 (javascript, python),
 *  M29 wave 2 (owner-approved 2026-09-14: groovy, zig, go, rust, c, cpp,
 *  vue, svelte — validation/m29/results/wave-2-approval.json). */
export const LAUNCH_LANGUAGES = [
  "java",
  "groovy",
  "kotlin",
  "scala",
  "typescript",
  "javascript",
  "python",
  "zig",
  "go",
  "rust",
  "c",
  "cpp",
  "vue",
  "svelte",
  // M29 wave 3 (owner-approved 2026-11-08): the remaining analyzers. Each
  // language joins the launch set only through the wave protocol; the wave
  // execution gate reports which of them can actually serve hover/definition/
  // references today and which are blocked on an analyzer gap.
  "tsx",
  "html",
  "css",
  "scss",
  "sass",
  "json",
  "yaml",
  "toml",
  "markdown",
  "xml",
  "graphql",
  "protobuf",
  "sql",
  "perl",
  "ruby",
  "php",
  "lua",
  "elixir",
  "erlang",
  "haskell",
  "clojure",
  "julia",
  "r",
  "bash",
  "powershell",
  "make",
  "swift",
  "dart",
  "csharp",
  "fsharp",
  "nim",
  "vb",
  "vba",
  "matlab",
  "clean",
  "solidity",
  "hcl",
  "terraform",
] as const

export type LaunchLanguage = (typeof LAUNCH_LANGUAGES)[number]

/** True when the language is in the launch set; anything else is declared
 *  absent — a documented limitation, never a crash. */
export function isLaunchLanguage(language: string | null): boolean {
  return language !== null && (LAUNCH_LANGUAGES as readonly string[]).includes(language)
}

/** Language for a file path (extension-based; L1 scope is extension-level).
 *  path.extname semantics: dotfiles (".gitignore") have no extension. */
export function languageForPath(filePath: string, content?: string): string | null {
  const ext = path.extname(filePath).toLowerCase()
  // D3: `.m` is BOTH matlab and objective-c, and the router owns that decision
  // (it sniffs `function `/`classdef `). Delegating here means the launch set and
  // the router cannot disagree about a `.m` file. Without content the ambiguity is
  // genuinely undecidable, so it stays a declared absence rather than a guess.
  if (ext === ".m") {
    if (content === undefined || content.length === 0) return null
    const detected = detectLanguageFromPath(filePath, content)
    return detected === "matlab" || detected === "objective-c" ? detected : null
  }
  const map: Record<string, string> = {
    ".java": "java",
    ".groovy": "groovy",
    ".gradle": "groovy",
    ".kt": "kotlin",
    ".kts": "kotlin",
    ".scala": "scala",
    ".sc": "scala",
    ".ts": "typescript",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".py": "python",
    ".zig": "zig",
    ".go": "go",
    ".rs": "rust",
    ".c": "c",
    ".h": "c",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".hpp": "cpp",
    ".vue": "vue",
    ".svelte": "svelte",
    // M29 wave 3 — extension-level identity for the onboarded languages.
    //
    // D3, MEASURED DEFECT: this said ".m resolves to NEITHER until content sniffing
    // lands — a declared absence, not a guess", and the declared absence was the
    // bug. The router ALREADY sniffs `.m` (language-detection.ts:405-407: `function `
    // or `classdef ` ⇒ matlab, else objective-c), so content sniffing had landed; it
    // simply was not consulted here. Meanwhile `matlab` IS in LAUNCH_LANGUAGES — so
    // the launch set advertised a language the LSP could never reach, and every
    // matlab file answered "not in the launch set" for a language that is launched.
    // `.m` is resolved by the router's own sniffer below (see `languageForPath`),
    // which keeps ONE owner for the ambiguity instead of a second guess here.
    ".tsx": "tsx",
    ".html": "html",
    ".htm": "html",
    ".css": "css",
    ".scss": "scss",
    ".sass": "sass",
    ".json": "json",
    ".yaml": "yaml",
    ".yml": "yaml",
    ".toml": "toml",
    ".md": "markdown",
    ".markdown": "markdown",
    ".mdx": "markdown",
    ".xml": "xml",
    ".graphql": "graphql",
    ".gql": "graphql",
    ".proto": "protobuf",
    ".sql": "sql",
    ".pl": "perl",
    ".pm": "perl",
    ".rb": "ruby",
    ".php": "php",
    ".lua": "lua",
    ".ex": "elixir",
    ".exs": "elixir",
    ".erl": "erlang",
    ".hrl": "erlang",
    ".hs": "haskell",
    ".clj": "clojure",
    ".cljs": "clojure",
    ".cljc": "clojure",
    ".jl": "julia",
    ".r": "r",
    ".sh": "bash",
    ".bash": "bash",
    ".ps1": "powershell",
    ".psm1": "powershell",
    ".mk": "make",
    ".swift": "swift",
    ".dart": "dart",
    ".cs": "csharp",
    ".fs": "fsharp",
    ".fsi": "fsharp",
    ".fsx": "fsharp",
    ".nim": "nim",
    ".vb": "vb",
    ".bas": "vba",
    ".vba": "vba",
    ".icl": "clean",
    ".dcl": "clean",
    ".sol": "solidity",
    ".hcl": "hcl",
    ".tf": "terraform",
    ".tfvars": "terraform",
  }
  return map[ext] ?? null
}
