/**
 * BOTH-WAY FALSIFIER AGAINST THE LIVE STORE (not a copy, not a fixture).
 *
 * The claim under test: a relay call (`to`/`not_to`/`to_not`) carries `packageScope={package:'rspec'}`
 * ONLY where the governing manifest declares rspec, and never where it does not.
 *
 * Run AFTER the --force reindex:
 *   npx tsx validation/ruby-lane/live-store-falsifier.ts <brain.db> <corpus-root>
 */
import Database from "better-sqlite3"
import { rubyDeclaredGemsForFile } from "../../src/ast/real-ruby-analyzer"
import { ASTEngine } from "../../src/ast/engine"

const [dbPath, corpus] = process.argv.slice(2)
if (!dbPath || !corpus) { console.error("usage: live-store-falsifier.ts <brain.db> <corpus-root>"); process.exit(2) }

async function main() {
  await ASTEngine.getParser("ruby" as any) // the manifest reader is synchronous
  const db = new Database(dbPath, { readonly: true } as any)
  const pid = (db.prepare("SELECT project_id p FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").get() as any).p
  const rows = db.prepare(`SELECT r.id rid, r.target_external leaf,
      json_extract(r.metadata,'$.packageScope.package') pkg, sf.relative_path sp
    FROM brain_relationship r
    LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    LEFT JOIN brain_file sf ON sf.id = ss.file_id
    WHERE r.project_id = ? AND r.target_external IN ('to','not_to','to_not')`).all(pid) as any[]

  const pathOf = (r: any) => {
    if (r.sp) return String(r.sp)
    const b = String(r.rid).split(":rel:")[1] ?? ""
    const seg = b.split(":")
    return seg.length > 1 ? seg[1] : ""
  }

  let fired = 0, shouldNotHaveFired = 0, shouldHaveFiredButDidNot = 0, notApplicable = 0
  const examples: string[] = []
  for (const r of rows) {
    const rel = pathOf(r)
    const declared = rubyDeclaredGemsForFile(corpus, rel).gems
    const manifestSaysRspec = declared.has("rspec")
    const claimFired = r.pkg === "rspec"
    if (claimFired) fired++
    if (claimFired && !manifestSaysRspec) {
      shouldNotHaveFired++
      if (examples.length < 5) examples.push(`POSITIVE-LIE ${rel} ${r.leaf} claims rspec, manifest does not declare it`)
    }
    if (!claimFired && manifestSaysRspec) {
      shouldHaveFiredButDidNot++
      if (examples.length < 10) examples.push(`MISS ${rel} ${r.leaf} manifest declares rspec, claim did not fire`)
    }
    if (!manifestSaysRspec && !claimFired) notApplicable++
  }

  console.log(`relay rows in LIVE store : ${rows.length}`)
  console.log(`  claim fired (rspec)    : ${fired}`)
  console.log(`  correctly refused      : ${notApplicable}  (no rspec in any governing manifest)`)
  console.log(`  FALSE POSITIVE         : ${shouldNotHaveFired}   <- must be 0`)
  console.log(`  FALSE NEGATIVE         : ${shouldHaveFiredButDidNot}   <- must be 0`)
  for (const e of examples) console.log("   " + e)
  const ok = shouldNotHaveFired === 0 && shouldHaveFiredButDidNot === 0 && fired > 0
  console.log(`\nLIVE FALSIFICATION: ${ok ? "PASS — fires only where rspec is declared" : "FAIL"}`)
  if (!ok) process.exitCode = 1
  db.close()
}
main()
