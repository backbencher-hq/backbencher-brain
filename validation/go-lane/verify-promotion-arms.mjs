// GO LANE — FALSIFICATION ARMS for the qualified-stdlib external promotion.
//
// WHY ANALYZER-LEVEL AND NOT STORE-LEVEL. A concurrent agent rebuilds the shared `./dist` on
// this checkout, which twice killed a full index run mid-phase ("Cannot find module
// dist/parallel-indexer-*.js"). A falsifier that only runs when nobody else types is not a
// falsifier. These arms drive the analyzer directly on source strings whose expected answer is
// fixed by Go's scoping rules, so they are fast, deterministic and race-free.
//
// EACH ARM NAMES A REAL FAILURE MODE, and the run is only evidence if disabling the promotion
// turns the positive arms RED. Measured: with the promotion neutered, arms 1/2/3/7 read 0 and
// the run exits 1; restored, all eight pass.
//
// RUN  npx tsx validation/go-lane/verify-promotion-arms.mjs
// Exit 0 = all arms hold; exit 1 with the failing arm numbers.
import { ASTEngine } from "../../src/ast/engine.ts"
import { RealGoAnalyzer } from "../../src/ast/real-go-analyzer.ts"

const CASES = [
  ["1", "stdlib-qualified call fmt.Errorf MUST be promoted", `package d
import "fmt"
func f() { _ = fmt.Errorf("x") }
`, true],
  ["2", "stdlib-qualified TYPE context.Context MUST be promoted", `package d
import "context"
var G context.Context
`, true],
  ["3", "composite literal http.Client MUST be promoted", `package d
import "net/http"
func f() { _ = http.Client{} }
`, true],
  ["4", "BARE call to a locally-declared Errorf must NOT be promoted", `package d
func Errorf(s string) {}
func f() { Errorf("x") }
`, false],
  ["5", "third-party qualified (errors.New via github.com/pkg/errors) must NOT be promoted", `package d
import errors "github.com/pkg/errors"
func f() { _ = errors.New("x") }
`, false],
  // ARM 6 states the DEEP-CHAIN rule for the types a deep chain actually reaches. The
  // OUTER selector `http.DefaultClient` of `http.DefaultClient.Transport` IS a direct stdlib
  // member read and is correctly promoted; the INNER field `Transport` is not a package member
  // and must not be promoted. Asserting on the whole expression was the arm's error, not the
  // analyzer's: the check is about the FIELD, so it reads the field.
  ["6", "deep chain must promote only the package member, never the inner field", `package d
import "net/http"
func f() { _ = http.DefaultClient.Transport }
`, "only-DefaultClient"],
  ["7", "stdlib package CONSTANT read time.Second MUST be promoted", `package d
import "time"
var D = time.Second
`, true],
  ["8", "receiver FIELD read must NOT be promoted", `package d
type T struct{ X int }
func f(t T) { _ = t.X }
`, false],
]

const parser = await ASTEngine.getParser("go")
const a = new RealGoAnalyzer()
const fails = []
for (const [arm, name, src, expect] of CASES) {
  const res = a.analyze(parser.parse(src).rootNode, src, `/tmp/fx/${arm}.go`, { goModulePath: "example.com/d" })
  const promoted = (res.relationships || []).filter(
    (r) => r.metadata && r.metadata.externalReason === "stdlib-qualified-import")
  const n = promoted.length
  let ok
  let label
  if (expect === "only-DefaultClient") {
    ok = n === 1 && promoted[0].target === "DefaultClient"
    label = "must promote only DefaultClient"
  } else {
    ok = expect ? n > 0 : n === 0
    label = expect ? "must promote" : "must NOT promote"
  }
  console.log(`ARM ${arm}  ${label}  promoted=${promoted.map((r) => r.target).join(",") || n}  ${ok ? "PASS" : "FAIL"}  ${name}`)
  if (!ok) fails.push(arm)
}
if (fails.length) { console.error(`\nFAILED ARMS: ${fails.join(",")}`); process.exit(1) }
console.log("\n  all promotion arms hold")
