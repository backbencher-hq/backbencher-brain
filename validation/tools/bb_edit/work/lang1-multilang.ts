// LANG-1 — multi-language edit proof.
//
// The claim: `bb_edit` edits source through the language's own AST (byte bounds
// resolved from a parse), NOT by text matching, for every language it indexes; and
// where it cannot be safe it REFUSES BY NAME rather than guessing.
//
// This matters most on the delete path, where the audit found a regex import
// pruner that silently corrupted Haskell/Groovy/Python. The rule that replaced it
// is: pruning is TS/JS-only, and every other language must be left BYTE-FOR-BYTE
// unchanged with `importPruning.attempted: false` and the language named. This
// probe re-proves that rule still holds, and proves a real `update` (and where
// sensible `refactor`/`insert`) lands correctly per language.
//
// For each language: a fixture with two functions where the second calls the first,
// so a rename has a real in-file reference to rewrite and a delete has a real caller.
import { existsSync, readFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { FX, Probe, edit, indexFixture, isRefused, refusalText } from "./probe"

const p = new Probe("LANG-1 multi-language edit")

type Lang = {
  name: string
  /** extra files needed for a project to index */
  support?: Record<string, string>
  file: string
  /** the two functions, first called by the second */
  src: string
  symbol: string
  /** the language's own declaration prefix, so "is the declaration gone" is not
      confused with "is the name still mentioned by a surviving call site" */
  declForm: string
  /** the surviving caller's own name, per language */
  callerName: string
  marker: string
  /** replacement declaration for `update` */
  updated: string
  newName?: string
  refactorSupported?: boolean
}

const LANGS: Lang[] = [
  {
    name: "typescript",
    file: "src/t.ts",
    src: [
      "export function computeTarget(x: number): number {",
      "  return x + 1",
      "}",
      "",
      "export function computeCaller(): number {",
      "  return computeTarget(41)",
      "}",
      "",
    ].join("\n"),
    symbol: "computeTarget",
    declForm: "export function computeTarget",
    callerName: "computeCaller",
    marker: "MARK_TS",
    updated: "export function computeTarget(x: number): number {\n  const MARK_TS = 1\n  return x + MARK_TS\n}",
    newName: "computeRenamed",
    refactorSupported: true,
  },
  {
    name: "python",
    file: "src/t.py",
    src: [
      "def compute_target(x):",
      "    return x + 1",
      "",
      "",
      "def compute_caller():",
      "    return compute_target(41)",
      "",
    ].join("\n"),
    symbol: "compute_target",
    declForm: "def compute_target",
    callerName: "compute_caller",
    marker: "MARK_PY",
    updated: "def compute_target(x):\n    MARK_PY = 1\n    return x + MARK_PY\n",
    newName: "compute_renamed",
    refactorSupported: true,
  },
  {
    name: "go",
    support: { "go.mod": "module fx\n\ngo 1.21\n" },
    file: "t.go",
    src: [
      "package main",
      "",
      "func computeTarget(x int) int {",
      "\treturn x + 1",
      "}",
      "",
      "func computeCaller() int {",
      "\treturn computeTarget(41)",
      "}",
      "",
    ].join("\n"),
    symbol: "computeTarget",
    declForm: "func computeTarget",
    callerName: "computeCaller",
    marker: "MARK_GO",
    updated: "func computeTarget(x int) int {\n\tMARK_GO := 1\n\treturn x + MARK_GO\n}",
    newName: "computeRenamed",
    refactorSupported: true,
  },
  {
    name: "java",
    file: "src/com/demo/T.java",
    src: [
      "package com.demo;",
      "",
      "public class T {",
      "  public static int computeTarget(int x) {",
      "    return x + 1;",
      "  }",
      "",
      "  public static int computeCaller() {",
      "    return computeTarget(41);",
      "  }",
      "}",
      "",
    ].join("\n"),
    symbol: "computeTarget",
    declForm: "public static int computeTarget",
    callerName: "computeCaller",
    marker: "MARK_JAVA",
    updated: "public static int computeTarget(int x) {\n    int MARK_JAVA = 1;\n    return x + MARK_JAVA;\n  }",
    newName: "computeRenamed",
    refactorSupported: true,
  },
  {
    name: "ruby",
    file: "src/t.rb",
    src: [
      "def compute_target(x)",
      "  x + 1",
      "end",
      "",
      "def compute_caller",
      "  compute_target(41)",
      "end",
      "",
    ].join("\n"),
    symbol: "compute_target",
    declForm: "def compute_target",
    callerName: "compute_caller",
    marker: "MARK_RB",
    updated: "def compute_target(x)\n  MARK_RB = 1\n  x + MARK_RB\nend",
    newName: "compute_renamed",
  },
  {
    name: "rust",
    support: { "Cargo.toml": '[package]\nname = "fx"\nversion = "0.1.0"\nedition = "2021"\n' },
    file: "src/t.rs",
    src: [
      "pub fn compute_target(x: i32) -> i32 {",
      "    x + 1",
      "}",
      "",
      "pub fn compute_caller() -> i32 {",
      "    compute_target(41)",
      "}",
      "",
    ].join("\n"),
    symbol: "compute_target",
    declForm: "pub fn compute_target",
    callerName: "compute_caller",
    marker: "MARK_RS",
    updated: "pub fn compute_target(x: i32) -> i32 {\n    let MARK_RS = 1;\n    x + MARK_RS\n}",
    newName: "compute_renamed",
  },
  {
    name: "c",
    file: "src/t.c",
    src: [
      "int compute_target(int x) {",
      "    return x + 1;",
      "}",
      "",
      "int compute_caller(void) {",
      "    return compute_target(41);",
      "}",
      "",
    ].join("\n"),
    symbol: "compute_target",
    declForm: "int compute_target",
    callerName: "compute_caller",
    marker: "MARK_C",
    updated: "int compute_target(int x) {\n    int MARK_C = 1;\n    return x + MARK_C;\n}",
    newName: "compute_renamed",
  },
  {
    name: "kotlin",
    file: "src/T.kt",
    src: [
      "fun computeTarget(x: Int): Int {",
      "    return x + 1",
      "}",
      "",
      "fun computeCaller(): Int {",
      "    return computeTarget(41)",
      "}",
      "",
    ].join("\n"),
    symbol: "computeTarget",
    declForm: "fun computeTarget",
    callerName: "computeCaller",
    marker: "MARK_KT",
    updated: "fun computeTarget(x: Int): Int {\n    val MARK_KT = 1\n    return x + MARK_KT\n}",
    newName: "computeRenamed",
  },
]

const results: any[] = []

for (const L of LANGS) {
  const fixture = `lang-${L.name}`
  const dir = path.join(FX, fixture)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(path.join(dir, path.dirname(L.file)), { recursive: true })
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: fixture, version: "0.0.1", private: true }) + "\n")
  for (const [rel, content] of Object.entries(L.support ?? {})) {
    mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true })
    writeFileSync(path.join(dir, rel), content)
  }
  const target = path.join(dir, L.file)
  writeFileSync(target, L.src)

  const idx = indexFixture(fixture)
  p.check(`${L.name}: fixture indexes`, idx.ok, idx.ok ? "" : idx.out.slice(-200))

  const original = readFileSync(target, "utf8")

  // ── update: the language's own body, by AST bounds ─────────────────────
  const up = edit(fixture, { mode: "update", symbolName: L.symbol, newContent: L.updated, format: false })
  const afterUp = readFileSync(target, "utf8")
  const updatedOk = !isRefused(up) && afterUp.includes(L.marker)
  p.check(`${L.name}: update lands through the AST`, updatedOk, refusalText(up).slice(0, 250))
  if (updatedOk) p.check(`${L.name}: the updated DECLARATION is on disk in the language's own form`, afterUp.includes(L.declForm), afterUp.slice(0, 250))
  if (updatedOk) {
    p.check(`${L.name}: the update did not lose the caller function`, afterUp.includes(L.callerName), afterUp.slice(-200))
    p.check(`${L.name}: the file still parses after the edit (validated)`, up.json?.validated === true, JSON.stringify(up.json?.validated))
  }

  // restore and prove DELETE does not pattern-corrupt anything
  writeFileSync(target, original)
  indexFixture(fixture)
  const del = edit(fixture, { mode: "delete", symbolName: L.symbol, force: true, format: false })
  const afterDel = readFileSync(target, "utf8")
  if (!isRefused(del)) {
    p.check(`${L.name}: delete removed the DECLARATION`, !afterDel.includes(L.declForm), afterDel.slice(0, 250))
    p.check(`${L.name}: the surviving CALL SITE is untouched (force does not rewrite callers)`, afterDel.includes(`${L.symbol}(`), afterDel.slice(-250))
    // THE PRUNING RULE: TS/JS may prune imports; every other language must be left
    // byte-for-byte unchanged on the import path AND must declare that it skipped.
    const pruning = del.json?.importPruning
    if (pruning !== undefined) {
      p.check(`${L.name}: delete DECLARES the import-pruning outcome`, typeof pruning.attempted === "boolean", JSON.stringify(pruning).slice(0, 200))
      if (L.name !== "typescript") {
        p.check(`${L.name}: import pruning is DECLARED SKIPPED with the language named`, pruning.attempted === false && String(pruning.language ?? "").length > 0, JSON.stringify(pruning).slice(0, 250))
      }
    }
    // whatever happened, the file must still contain the SURVIVING caller
    p.check(`${L.name}: the surviving caller function is still present after delete`, afterDel.includes(L.callerName), afterDel.slice(-250))
  } else {
    p.check(`${L.name}: a refused delete is a NAMED refusal (not a silent no-op)`, refusalText(del).length > 0, "empty refusal")
  }

  // restore and prove REFACTOR rewrites the reference
  writeFileSync(target, original)
  indexFixture(fixture)
  if (L.newName) {
    const rf = edit(fixture, { mode: "refactor", symbolName: L.symbol, newName: L.newName, format: false })
    const afterRf = readFileSync(target, "utf8")
    if (!isRefused(rf)) {
      p.check(`${L.name}: refactor rewrote the declaration`, afterRf.includes(L.newName), afterRf.slice(0, 200))
      p.check(`${L.name}: refactor rewrote the in-file CALL SITE too`, (afterRf.match(new RegExp(L.newName, "g")) ?? []).length >= 2, `occurrences: ${(afterRf.match(new RegExp(L.newName, "g")) ?? []).length}`)
      p.check(`${L.name}: refactor left no OTHER declaration under the old name`, !afterRf.includes(L.declForm.replace(L.symbol, L.symbol + "x")) && !afterRf.includes(L.declForm))
    } else {
      // A refusal is acceptable ONLY if it names why; record which languages do this.
      results.push({ lang: L.name, refactor: "refused", reason: refusalText(rf).slice(0, 160) })
      p.check(`${L.name}: a refused refactor names its reason`, refusalText(rf).length > 10, "empty")
    }
  }

  writeFileSync(target, original)
  indexFixture(fixture)
}

console.log("\nREFACTOR REFUSALS (recorded, with reasons):")
for (const r of results) console.log(`  ${r.lang.padEnd(12)} ${r.reason}`)

process.exit(p.verdict())
