// probe-scope-echo.ts — do ALL FOUR filePath-scoped modes echo the scope?
import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
for (const mode of ["dependencies", "test_mapping", "test_gaps", "test_quality"]) {
  for (const fp of ["lib/bloc", "zzz/nonexistent"]) {
    const a = await callAnalyze(DIR, { mode, filePath: fp, limit: 3 })
    const s = a.json?.summary ?? {}
    const n = Object.keys(a.json ?? {}).filter(k => Array.isArray(a.json?.[k])).map(k => `${k}=${a.json[k].length}`).join(" ")
    console.log(`${mode.padEnd(14)} filePath=${fp.padEnd(18)} scope=${JSON.stringify(s.scope)} totalFiles=${s.totalFiles ?? s.total ?? "-"} truncated=${s.truncated} ${n}`)
  }
}
