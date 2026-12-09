// probe-complexity-scope.ts — how large a scoped complexity target survives?
import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
for (const target of ["lib/core", "lib/bloc", "lib", "test", "lib/core/utils", ""]) {
  const args: any = { mode: "complexity" }
  if (target) args.target = target
  try {
    const a = await callAnalyze(DIR, args)
    if (a.isError || !a.json) {
      console.log(`target=${JSON.stringify(target)} -> isError=${a.isError} ms=${Math.round(a.ms)} TEXT=${a.text.slice(0, 200)}`)
    } else {
      console.log(`target=${JSON.stringify(target)} -> symbolCount=${a.json.symbolCount} filesInScope=${a.json.filesInScope} coupling=${JSON.stringify(a.json.metrics?.couplingEdges)} bytes=${a.bytes} ms=${Math.round(a.ms)}`)
    }
  } catch (e: any) {
    console.log(`target=${JSON.stringify(target)} -> THREW ${e?.constructor?.name}: ${e?.message} (code ${e?.code})`)
  }
}
