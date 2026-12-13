// PATT-025 unit check: does the new rule match the bundles it should, and NOT the
// product code it must leave alone?
const { isVendoredAssetBundle } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const cases: Array<[string, boolean]> = [
  // SHOULD match: vendored bundles under assets/
  ["modules/ui/ui/assets/fontawesome/js/fontawesome.js", true],
  ["modules/ui/ui/assets/fontawesome/js/all.js", true],
  ["modules/ui/ui/assets/openlayers/ol.js", true],
  // NOT a bundle filename and not under a js/dist/build tree -> left alone.
  // Suppressing a hand-written lib would hide real dead code, the unsafe direction.
  ["web/assets/chart.js/Chart.js", false],
  ["app/assets/vendor/dist/lib.js", true],
  // SHOULD NOT match: product code that merely lives near assets/
  ["src/assets/logo.png", false],
  ["lib/assets/image_loader.ts", false],
  ["src/features/billing/invoice.dart", false],
  ["src/app/page.tsx", false],
  ["assets/README.md", false],
  ["modules/ui/screens/home.dart", false],
]
let bad = 0
for (const [p, want] of cases) {
  const got = isVendoredAssetBundle(p)
  const mark = got === want ? "ok  " : "FAIL"
  if (got !== want) bad++
  console.log(`  ${mark} ${String(got).padEnd(5)} (want ${String(want).padEnd(5)}) ${p}`)
}
console.log(bad === 0 ? "\nUNIT: PASS" : `\nUNIT: ${bad} FAILURES`)
process.exit(bad === 0 ? 0 : 1)
