import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
for (const fp of [undefined, "lib/bloc", "test", "zzz/nonexistent"]) {
  const args: any = { mode: "test_quality", limit: 3 }
  if (fp) args.filePath = fp
  const a = await callAnalyze(DIR, args)
  const j = a.json
  console.log(`filePath=${JSON.stringify(fp)} -> summary=${JSON.stringify(j?.summary)} scope=${JSON.stringify(j?.scope)} files=${j?.files?.length ?? 0}`)
}
