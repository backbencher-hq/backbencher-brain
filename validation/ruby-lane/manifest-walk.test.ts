/**
 * The manifest walk must read the manifest that GOVERNS the file, not the project root's.
 *
 * The defect it pins: `rubyTestDslClaim` gated on `rubyDeclaredGems(projectRoot)`, i.e. the ROOT
 * Gemfile only. In a monorepo the specs live under a sub-project whose own Gemfile declares the
 * framework, so 1,311 rows whose name was ALREADY in RUBY_TEST_DSL never fired the claim
 * (measured on the sinatra store: expect 766, eq 434, be 37, describe 35).
 *
 *   npx tsx validation/ruby-lane/manifest-walk.test.ts
 */
import { ASTEngine } from "../../src/ast/engine"
import { rubyDeclaredGems, rubyDeclaredGemsForFile } from "../../src/ast/real-ruby-analyzer"
import { existsSync } from "node:fs"

const root = ".corpus3/ruby-sinatra"
let failed = 0
const check = (label: string, got: boolean, want: boolean) => {
  if (got !== want) failed++
  console.log(`  ${got === want ? "PASS" : "FAIL"}  ${label} (got ${got}, want ${want})`)
}

async function main() {
  if (!existsSync(root)) { console.log(`SKIP — corpus not present at ${root}`); return }
  await ASTEngine.getParser("ruby" as any) // the manifest reader is synchronous; it needs the parser

  const rootGems = rubyDeclaredGems(root)
  console.log("ROOT manifest")
  check("root does NOT declare rspec", rootGems.has("rspec"), false)
  check("root DOES declare minitest", rootGems.has("minitest"), true)

  console.log("\nSUB-PROJECT specs are gated by their OWN Gemfile")
  for (const f of ["sinatra-contrib/spec/namespace_spec.rb", "rack-protection/spec/x_spec.rb"]) {
    const g = rubyDeclaredGemsForFile(root, f)
    check(`${f.split("/")[0]} declares rspec`, g.gems.has("rspec"), true)
    check(`  and does NOT claim minitest`, g.gems.has("minitest"), false)
  }

  console.log("\nROOT-OWNED files are gated by the ROOT manifest")
  for (const f of ["test/server_test.rb", "lib/sinatra/base.rb"]) {
    const g = rubyDeclaredGemsForFile(root, f)
    check(`${f} does NOT get rspec`, g.gems.has("rspec"), false)
    check(`  and DOES get minitest`, g.gems.has("minitest"), true)
  }

  console.log(`\n${failed === 0 ? "ALL PASS" : `${failed} FAILED`}`)
  if (failed > 0) process.exitCode = 1
}
main()
