// SRCH-005 equivalence probe: the `.replace(/^\/+/, "")` this row removed and
// the `while (startsWith("/")) slice(1)` helper that replaced it must agree on
// every input the field can hold — including the shapes that only occur when a
// Windows separator or a rooted relative path reaches the handler.
// Run: npx tsx validation/tools/bb_search/work/srch005-equivalence.ts
function newStrip(path: string): string {
  let trimmed = path
  while (trimmed.startsWith("/")) trimmed = trimmed.slice(1)
  return trimmed
}
const oldStrip = (p: string) => p.replace(/^\/+/, "")
const cases = ["", "/", "//", "///", "src/app.ts", "/src/app.ts", "//src/app.ts", "/./src/a.ts",
  "a/b/c", "/a//b", "src/a b.ts", "/ü/日本.ts", "/🚀/x.ts", "/".repeat(50) + "deep/file.ts",
  "nested/dir/", "src\\app.ts"]
let failures = 0
for (const input of cases) {
  const before = oldStrip(input)
  const after = newStrip(input)
  if (before !== after) { failures++; console.log(`MISMATCH ${JSON.stringify(input)}: old=${JSON.stringify(before)} new=${JSON.stringify(after)}`) }
}
console.log(JSON.stringify({ cases: cases.length, failures, verdict: failures === 0 ? "EQUIVALENT" : "DIVERGENT" }))
process.exit(failures === 0 ? 0 : 1)
