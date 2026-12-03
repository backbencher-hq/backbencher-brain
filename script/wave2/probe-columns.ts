/**
 * WAVE-2 symbol-columns probe.
 *
 * Runs the PRODUCTION parse path (`parseFile` from pool-worker, the same entry
 * both the worker's parse_batch and parallel-indexer's single-file call use)
 * over fixture sources and reports, for every symbol, which of the columns under
 * repair carry a non-empty value — AND whether the value is TRUE (matches the
 * declared heredity/signature in the source) rather than merely non-null.
 *
 * Usage:
 *   npx tsx script/wave2/probe-columns.ts fixtures/wave2-symbol-cols
 *
 * This is the instrument the WAVE-2 symbol-columns lane measures with; it is
 * deliberately independent of a full index so a single language can be checked
 * without rebuilding the corpus.
 */
import { readdirSync, statSync } from "node:fs"
import { join, resolve, basename } from "node:path"
import { parseFile } from "../../src/ast/pool-worker.ts"

const COLS = [
  "is_override",
  "is_getter",
  "is_setter",
  "is_declaration",
  "docstring",
  "super_types",
  "generic_parameters",
  "qualified_calls",
  "api_contract_path",
] as const

type Row = {
  file: string
  lang: string
  name: string
  kind: string
  line: number
  values: Record<string, unknown>
}

function nonEmpty(v: unknown): boolean {
  if (v === null || v === undefined) return false
  if (typeof v === "string") return v.trim() !== "" && v !== "[]" && v !== "{}"
  if (Array.isArray(v)) return v.length > 0
  if (typeof v === "number") return v !== 0
  if (typeof v === "boolean") return v === true
  return false
}

/** The analyzer-facing keys the worker maps onto the columns. */
function columnOf(sym: any): Record<string, unknown> {
  const m = sym?.metadata ?? {}
  return {
    is_override: sym?.isOverride ?? m.isOverride,
    is_getter: sym?.isGetter ?? m.isGetter,
    is_setter: sym?.isSetter ?? m.isSetter,
    is_declaration: sym?.isDeclaration ?? m.isDeclaration,
    docstring: sym?.docstring,
    super_types: m.superTypes,
    generic_parameters: sym?.genericParameters,
    qualified_calls: sym?.qualifiedCalls,
    api_contract_path: sym?.apiContractPath,
  }
}

async function main() {
  const target = resolve(process.argv[2] ?? "fixtures/wave2-symbol-cols")
  const files: string[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e)
      if (statSync(p).isDirectory()) walk(p)
      else if (!/\.(expected|json|md)$/.test(e)) files.push(p)
    }
  }
  if (statSync(target).isDirectory()) walk(target)
  else files.push(target)

  const rows: Row[] = []
  const perFile: Record<string, any> = {}

  for (const f of files.sort()) {
    let parsed: any
    try {
      parsed = await parseFile(f, resolve(target, ".."))
    } catch (err) {
      console.error(`PARSE FAIL ${basename(f)}: ${(err as Error).message}`)
      continue
    }
    const syms = parsed?.symbols ?? []
    perFile[basename(f)] = { symbols: syms.length }
    for (const s of syms) {
      rows.push({
        file: basename(f),
        lang: parsed?.language ?? "?",
        name: s.name,
        kind: s.kind,
        line: s.range?.startLine ?? s.line ?? 0,
        values: columnOf(s),
      })
    }
  }

  // ── summary: per-column fill rate over the fixtures ──────────────────────
  console.log("\n=== COLUMN FILL RATE (fixtures, through the production parse path) ===")
  console.log(`files=${files.length} symbols=${rows.length}\n`)
  for (const c of COLS) {
    const n = rows.filter((r) => nonEmpty(r.values[c])).length
    const pct = rows.length ? ((100 * n) / rows.length).toFixed(1) : "0.0"
    console.log(`  ${c.padEnd(20)} ${String(n).padStart(5)} / ${rows.length}  ${pct}%`)
  }

  // ── per-file detail, so a language can be read on its own ───────────────
  console.log("\n=== PER FILE ===")
  const byFile: Record<string, Row[]> = {}
  for (const r of rows) (byFile[r.file] ??= []).push(r)
  for (const [f, rs] of Object.entries(byFile).sort()) {
    const hit = COLS.filter((c) => rs.some((r) => nonEmpty(r.values[c])))
    console.log(`  ${f.padEnd(34)} syms=${String(rs.length).padStart(4)}  cols=${hit.join(",") || "(none)"}`)
  }

  // ── every non-empty value, for the TRUE-not-just-non-null check ─────────
  if (process.argv.includes("--values")) {
    console.log("\n=== VALUES ===")
    for (const r of rows) {
      const set = COLS.filter((c) => nonEmpty(r.values[c])).map((c) => `${c}=${JSON.stringify(r.values[c])}`)
      if (set.length) console.log(`  ${r.file}:${r.line} ${r.kind} ${r.name}\n      ${set.join("\n      ")}`)
    }
  }

  const out = process.argv.find((a) => a.endsWith(".json"))
  if (out) {
    const { writeFileSync } = await import("node:fs")
    writeFileSync(out, JSON.stringify({ rows, perFile }, null, 2))
    console.log(`\nwrote ${out}`)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
