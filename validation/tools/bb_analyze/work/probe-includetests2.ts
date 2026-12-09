import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
for (const fp of ["database/mvp_route_manifest.js", "database/mvp_route_manifest", "database"]) {
  for (const it of [false, true]) {
    const a = await callAnalyze(DIR, { mode: "dependencies", filePath: fp, limit: 5, ...(it ? { includeTests: true } : {}) })
    const rows = a.json?.dependencies ?? []
    const sum = rows.reduce((n: number, d: any) => n + d.dependencies.length + d.dependents.length, 0)
    console.log(`filePath=${JSON.stringify(fp)} includeTests=${it}: returned=${a.json?.summary?.returned} totalFiles=${a.json?.summary?.totalFiles} edges=${sum} excluded=${rows.reduce((n: number,d:any)=>n+(d.testFilesExcluded??0),0)} stale=${a.json?.freshness?.stale}`)
  }
}
