/**
 * Lane C (expression resolution) scratch probe: parses a Dart source string through the
 * real per-file path and prints calls/uses/instantiates edges.
 *
 * Usage: bun run validation/dart-lane/review-2026-12-26/scratch-c/probe.ts <case.ts>
 *   case.ts default-exports an array of { label, src } — this prints every edge per case.
 */
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

type Case = { label: string; src: string; types?: string[] }

export async function run(cases: Case[], types: string[] = ["calls", "uses", "instantiates"]) {
  for (const c of cases) {
    const root = mkdtempSync(path.join(tmpdir(), "dart-c-"))
    writeFileSync(path.join(root, "pubspec.yaml"), "name: probe\n")
    const file = path.join(root, "probe.dart")
    writeFileSync(file, c.src)
    const r: any = await parseFile(file, root)
    const edges: any[] = (r?.relationships ?? []).filter((e: any) => types.includes(String(e.type)))
    console.log(`\n=== ${c.label} ===`)
    for (const e of edges) {
      const t = String(e.target ?? "").replace(/\u0000/g, "<SEP>")
      const meta = e.metadata ?? {}
      const keep: Record<string, any> = {}
      for (const k of ["receiverCause", "receiverType", "qualifier", "baseBeyondRunScope", "isLocalRead", "localBinding", "isDotShorthand", "isExtensionMember", "isPatternTest", "isConstantPattern", "isCascade"]) {
        if (meta[k] !== undefined) keep[k] = meta[k]
      }
      console.log(`  ${String(e.type).padEnd(12)} ${String(e.source).padEnd(14)} -> ${t.padEnd(34)} L${e.line_number} ${JSON.stringify(keep)}`)
    }
  }
}

if (import.meta.main) {
  const mod = process.argv[2]
  if (!mod) { console.error("usage: probe.ts <case-file>"); process.exit(2) }
  const m = await import(path.resolve(mod))
  await run(m.default, m.types)
}
