import { verifyFileClaim } from "../../../script/m14/incoming-rule"
// THE GATE's file facts for the html lane hold ONLY the lane's admitted files (html extensions).
const facts:any = { files: new Set(["docs/api/index.html","docs/api/exposed-core/index.html"]), packages:new Set(), sdkLib:false }
console.log("=== WOULD the analyzer's claim verify?")
for (const cand of ["docs/api/styles/main.css","docs/api/scripts/main.js","docs/api/images/logo.svg","docs/api/index.html"]) {
  console.log(`  candidate=${JSON.stringify(cand)} => ${verifyFileClaim(facts,[cand])}`)
}
console.log("\n=== CONTROL: the SAME function on a candidate that IS in facts.files")
console.log(`  docs/api/index.html => ${verifyFileClaim(facts,["docs/api/index.html"])}  (must be externalVerified)`)
