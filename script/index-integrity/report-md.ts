// script/index-integrity/report-md.ts — render a measure report as Markdown.
//
// WHY THIS FILE EXISTS
//
//   docs/index-integrity/measurements/before.md is the RECORD of the baseline:
//   a human-readable page beside the machine-readable JSON, so a reviewer can
//   read the state of the index without a JSON viewer, and so the ledger's
//   before→after rule has a document to point at. It must be generated from the
//   same bytes as before.json, not typed by hand — a hand-written record drifts
//   from the measurement the moment either is edited.
//
//   Every value here is copied straight out of the report. Nothing is summarised,
//   nothing is rounded except percentages already rounded by measure.ts, and a
//   section that recorded an error prints that error instead of a table — an
//   unreadable metric must never be rendered as an empty one.
//
// Run:
//   npx tsx script/index-integrity/report-md.ts before.json > before.md
//   npx tsx script/index-integrity/report-md.ts before.json --out=before.md
//   npx tsx script/index-integrity/report-md.ts before.json --title="BEFORE (unfixed index)"

import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

type Json = Record<string, unknown>

function parseArgs(argv: string[]): { input: string | null; out: string | null; title: string | null } {
  const opts: { input: string | null; out: string | null; title: string | null } = { input: null, out: null, title: null }
  for (const arg of argv) {
    if (arg.startsWith("--out=")) opts.out = arg.slice("--out=".length)
    else if (arg.startsWith("--title=")) opts.title = arg.slice("--title=".length)
    else if (!arg.startsWith("--")) opts.input = opts.input ?? arg
  }
  return opts
}

/** Metric-name prettifier: keeps the identifier (so it greps against the JSON). */
function prettify(key: string): string {
  return key.replace(/_/g, " ")
}

function isScalar(value: unknown): value is string | number | boolean | null {
  return value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean"
}

function cell(value: unknown): string {
  if (value === null) return "—"
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Math.round(value * 10000) / 10000)
  if (typeof value === "boolean") return value ? "yes" : "no"
  const text = String(value)
  return text.length > 90 ? `${text.slice(0, 89)}…` : text
}

function code(value: unknown): string {
  const text = cell(value)
  return text === "—" ? "—" : `\`${text}\``
}

/**
 * Render one metric group. Scalars become a two-column table; an array of flat
 * objects becomes its own table under the metric name; an array of scalars or a
 * nested object is shown as inline JSON in a fenced block, because a table would
 * lose the shape that makes it auditable.
 */
function renderGroup(name: string, body: Json, lines: string[]): void {
  lines.push(`## ${name}`, "")
  if (body.error !== undefined) {
    // A failed section is stated, never rendered as an empty table.
    lines.push(`> **NOT MEASURED** — \`${String(body.error)}\``, "")
    return
  }

  const scalars: Array<[string, unknown]> = []
  const tables: Array<[string, Array<Record<string, unknown>>]> = []
  const blobs: Array<[string, unknown]> = []

  for (const [key, value] of Object.entries(body)) {
    if (key === "_durationMs" || key === "error") continue
    if (isScalar(value)) {
      scalars.push([key, value])
    } else if (Array.isArray(value)) {
      const rows = value.filter((entry) => entry && typeof entry === "object" && !Array.isArray(entry)) as Array<Record<string, unknown>>
      if (rows.length === value.length && rows.length > 0 && rows.every((row) => Object.values(row).every(isScalar))) {
        tables.push([key, rows])
      } else if (value.length > 0) {
        blobs.push([key, value])
      } else {
        scalars.push([key, "[]"])
      }
    } else if (value && typeof value === "object") {
      blobs.push([key, value])
    }
  }

  if (scalars.length > 0) {
    lines.push("| metric | value |", "|---|---|")
    for (const [key, value] of scalars) lines.push(`| \`${key}\` | ${code(value)} |`)
    lines.push("")
  }

  for (const [key, rows] of tables) {
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
    if (columns.length === 0) continue
    lines.push(`### ${prettify(key)}`, "")
    lines.push(`| ${columns.map((c) => `\`${c}\``).join(" | ")} |`)
    lines.push(`|${columns.map(() => "---").join("|")}|`)
    for (const row of rows) lines.push(`| ${columns.map((c) => cell(row[c])).join(" | ")} |`)
    lines.push("")
  }

  for (const [key, value] of blobs) {
    lines.push(`### ${prettify(key)}`, "", "```json", JSON.stringify(value, null, 1), "```", "")
  }
}

/** Section order is fixed, never JSON key order: a record must read the same every run. */
const SECTION_ORDER = [
  "counts",
  "resolution",
  "integrity",
  "cross_language",
  "fts",
  "scope",
  "semantics",
  "enrichment",
  "classification",
  "errors",
  "stores",
  "status",
  "complexity",
  "confidence",
  "names",
  "macro_fixture",
]

function render(report: Json, title: string): string {
  const lines: string[] = []
  const generated = String(report.generated_at ?? "unknown")
  lines.push(`# ${title}`, "")
  lines.push(
    "Generated by `script/index-integrity/measure.ts` and rendered by " +
      "`script/index-integrity/report-md.ts`. The JSON beside this file is the " +
      "authoritative artefact; this page is a reading of it.",
    "",
  )
  lines.push("| field | value |", "|---|---|")
  for (const key of [
    "schema",
    "project_id",
    "generated_at",
    "db_path",
    "db_bytes",
    "db_wal_bytes",
    "open_mode",
    "complete",
  ]) {
    if (report[key] !== undefined) lines.push(`| \`${key}\` | ${code(report[key])} |`)
  }
  lines.push("")

  const failures = Array.isArray(report.section_failures) ? (report.section_failures as unknown[]) : []
  if (failures.length > 0) {
    lines.push("## Sections that could not be measured", "")
    for (const failure of failures) lines.push(`- \`${String(failure)}\``)
    lines.push("")
  }

  const durations = report.section_durations_ms
  if (durations && typeof durations === "object") {
    lines.push("## Section durations (ms)", "")
    lines.push("| section | ms |", "|---|---|")
    for (const [key, value] of Object.entries(durations as Record<string, unknown>)) {
      if (typeof value === "number") lines.push(`| \`${key}\` | ${value} |`)
    }
    lines.push("")
  }

  for (const name of SECTION_ORDER) {
    const body = report[name]
    if (!body || typeof body !== "object" || Array.isArray(body)) continue
    renderGroup(name, body as Json, lines)
  }

  // Any section the harness emits that this renderer does not know about is still
  // printed — a new metric must not be invisible because the order list is stale.
  for (const [name, body] of Object.entries(report)) {
    if (SECTION_ORDER.includes(name)) continue
    if (["schema", "generated_at", "generated_at_ms", "project_id", "db_path", "db_bytes", "db_wal_bytes", "open_mode", "sections_requested", "section_durations_ms", "section_failures", "complete"].includes(name)) continue
    if (!body || typeof body !== "object" || Array.isArray(body)) continue
    renderGroup(name, body as Json, lines)
  }

  return `${lines.join("\n")}\n`
}

function main(): void {
  const opts = parseArgs(process.argv.slice(2))
  if (!opts.input) {
    process.stderr.write("usage: npx tsx script/index-integrity/report-md.ts <report.json> [--out=file.md] [--title=...]\n")
    process.exitCode = 2
    return
  }
  const resolved = path.resolve(opts.input)
  let report: Json
  try {
    report = JSON.parse(readFileSync(resolved, "utf8")) as Json
  } catch (error) {
    process.stderr.write(`report-md: cannot read ${resolved}: ${(error as Error).message}\n`)
    process.exitCode = 2
    return
  }
  const title = opts.title ?? `Index integrity measurement — ${String(report.project_id ?? "unknown project")}`
  const markdown = render(report, title)
  if (opts.out) {
    writeFileSync(path.resolve(opts.out), markdown)
    process.stderr.write(`report-md: wrote ${path.resolve(opts.out)}\n`)
  } else {
    process.stdout.write(markdown)
  }
}

try {
  main()
} catch (error) {
  process.stderr.write(`report-md: ${(error as Error)?.message ?? String(error)}\n`)
  process.exitCode = 2
}
