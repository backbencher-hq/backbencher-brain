// Measure the real analyzer's rows on the fixture before authoring the expectation, so the
// line numbers are read off the output rather than guessed. Review instrument, throwaway.
import { run } from "./probe"

const p = "validation/m14/fixtures/typescript/tsx-jsx-component.tsx"
const src = (await import("node:fs")).readFileSync(p, "utf8")
const { res } = await run(src, p.replace(/^validation\//, ""))
for (const r of res.relationships as any[]) {
  if (r.type !== "renders" && !(r.type === "instantiates" && r.metadata?.isJsxComponent)) continue
  console.log(
    r.type.padEnd(13),
    String(r.source).padEnd(12),
    "->",
    String(r.target).padEnd(10),
    "line",
    String(r.line_number ?? "-").padEnd(3),
    JSON.stringify(r.metadata ?? {}),
  )
}
