import { isVendoredAssetBundle } from "../../../../src/intelligence/patterns/orphans"
const CASES: Array<[string, boolean]> = [
  ["modules/ui/ui/assets/openlayers/ol.js", true],
  // NOT a bundle: the function early-returns false when there is no library
  // directory between /assets/ and the file (`lib.length === 0`). That guard is
  // pre-existing and untouched by the regex->string rewrite; asserting `true` here
  // was MY probe error, caught by running it.
  ["modules/ui/assets/ol.js", false],
  ["x/assets/foo/ol.js", true],
  ["x/assets/foo/brand-solid.js", true],
  ["x/assets/foo/regular.js", true],
  ["x/assets/foo/fontawesome.js", true],
  ["x/assets/lib/js/bundle.js", true],
  ["x/assets/lib/dist/bundle.js", true],
  ["x/assets/lib/build/out.js", true],
  ["modules/http_proxy/http_proxy.go", false],
  ["src/assets/logo.png", false],
  ["src/assets/README.md", false],
  ["x/assets/foo/ol.js.map", false],
  ["x/assets/foo/myol.js", false],
  ["x/assets/js/bundle.js", false],
  ["assets/ol.js", false],
]
let bad = 0
for (const [file, want] of CASES) {
  const got = isVendoredAssetBundle(file)
  const ok = got === want
  if (!ok) bad++
  console.log(`${ok ? "ok  " : "FAIL"} ${String(got).padEnd(5)} want ${String(want).padEnd(5)} ${file}`)
}
console.log(`\nVENDOR REWRITE: ${bad === 0 ? "PASS" : bad + " FAILED"} (${CASES.length} cases)`)
process.exit(bad === 0 ? 0 : 1)
