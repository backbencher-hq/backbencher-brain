// SECOND SWEEP item 4: the DECLARED framework table's failure mode is the convention
// it does NOT list. If a framework is present in the corpus but absent from the table,
// does the tool say "unknown" or does it silently miss?
const { describeFrameworkConventions, classifyFrameworkEntryPoint } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/framework-entry-points")
console.log("conventions DECLARED:")
for (const c of describeFrameworkConventions()) console.log(`  ${c.id.padEnd(24)} ${c.framework}`)
// Frameworks present in a real corpus but NOT declared. These are the silent-miss risk.
const undeclared: Array<[string, string]> = [
  ["Rails controller",      "app/controllers/users_controller.rb"],
  ["Django view",           "blog/views.py"],
  ["Flask route",           "app/routes.py"],
  ["Spring controller",     "src/main/java/com/x/UserController.java"],
  ["Laravel route",         "routes/web.php"],
  ["Angular component",     "src/app/user/user.component.ts"],
  ["Vue SFC",               "src/components/User.vue"],
  ["Svelte page",           "src/routes/+page.svelte"],
  ["Astro page",            "src/pages/index.astro"],
  ["Rust bin",              "src/bin/tool.rs"],
]
console.log("\nUNDECLARED frameworks — what does the classifier say?")
let silentMiss = 0
for (const [label, p] of undeclared) {
  const m = classifyFrameworkEntryPoint(p, false)
  const verdict = m ? `MATCHED ${m.id}` : "NOT CLASSIFIED (silent miss)"
  if (!m) silentMiss++
  console.log(`  ${verdict.padEnd(34)} ${label.padEnd(20)} ${p}`)
}
console.log(`\nsilent misses among undeclared frameworks: ${silentMiss} / ${undeclared.length}`)
console.log("DECLARED frameworks (control) — these MUST classify:")
for (const p of ["app/page.tsx", "app/users/layout.tsx", "pages/index.tsx"]) {
  const m = classifyFrameworkEntryPoint(p, false)
  console.log(`  ${(m ? "MATCHED " + m.id : "NOT CLASSIFIED").padEnd(34)} ${p}`)
}
