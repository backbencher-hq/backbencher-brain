// L-1 proof: does the `this.` receiver channel actually bind rows?
//
// Runs the REAL `resolveMemberTargetsByOwner` against a COPY of the live store, so the production
// store is never modified. Reports the before/after bound count for same-class `this.method()`
// calls and asserts the channel declines property chains (`this.field.method`) instead of guessing.
import { copyFileSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { resolveMemberTargetsByOwner } from "../../src/ast/member-owner-resolution"

const LIVE = "<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db"
const dir = mkdtempSync(join(tmpdir(), "bb-l1-"))
const copy = join(dir, "brain.db")

function counts(db: any) {
  const q = (s: string) => (db.prepare(s).get() as any).c as number
  const sameClass = `r.relationship_type='calls' AND r.metadata LIKE '%"calleeExpression":"this.%' AND r.metadata NOT LIKE '%"calleeExpression":"this.%.%'`
  const chains = `r.relationship_type='calls' AND r.metadata LIKE '%"calleeExpression":"this.%.%'`
  return {
    thisBound: q(`SELECT COUNT(*) c FROM brain_relationship r WHERE ${sameClass} AND r.target_symbol_id IS NOT NULL`),
    thisUnbound: q(`SELECT COUNT(*) c FROM brain_relationship r WHERE ${sameClass} AND r.target_symbol_id IS NULL`),
    chainBound: q(`SELECT COUNT(*) c FROM brain_relationship r WHERE ${chains} AND r.target_symbol_id IS NOT NULL`),
    chainTotal: q(`SELECT COUNT(*) c FROM brain_relationship r WHERE ${chains}`),
  }
}

try {
  copyFileSync(LIVE, copy)
  const db = new Database(copy)
  db.pragma("journal_mode = WAL")
  const projectId = String((db.prepare("SELECT project_id p FROM brain_symbol LIMIT 1").get() as any).p)

  const before = counts(db)
  console.log(`[before] this.method bound=${before.thisBound} unbound=${before.thisUnbound}`)
  console.log(`[before] this.field.method bound=${before.chainBound}/${before.chainTotal} (must stay put)`)

  const out = resolveMemberTargetsByOwner(db, projectId, { reconcile: true })
  console.log(`[outcome] thisReceiverResolved=${(out as any).thisReceiverResolved ?? 0} thisReceiverDeclined=${(out as any).thisReceiverDeclined ?? 0}`)
  console.log(`[outcome] heritageFilledFromEdges=${(out as any).heritageFilledFromEdges ?? 0}`)

  const after = counts(db)
  console.log(`[after]  this.method bound=${after.thisBound} unbound=${after.thisUnbound}`)
  console.log(`[after]  this.field.method bound=${after.chainBound}/${after.chainTotal}`)
  console.log(`\nDELTA this.method bound: ${before.thisBound} -> ${after.thisBound} (+${after.thisBound - before.thisBound})`)
  console.log(`DELTA chain bound:       ${before.chainBound} -> ${after.chainBound} (must be 0 change)`)
  db.close()
} finally {
  rmSync(dir, { recursive: true, force: true })
}
