// Invoke the lead's applyR1ScopingRefusal DIRECTLY against a populated store, exactly as the lead
// must have when they measured "39,416 scanned / 29,180 withdrawn". This separates "the pass is
// broken" from "the pass is never reached in the pipeline".
import Database from "better-sqlite3"
const db = new Database(process.argv[2])
const pid = process.argv[3]
const mod = await import("<corpus-root>/mcp/backbencher-brain/dist/parallel-indexer-OV2EWMWT.js")
const before = db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NOT NULL").get().c
const out = mod.applyR1ScopingRefusal(db, pid)
const after = db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NOT NULL").get().c
console.log(JSON.stringify({ scanned: out.scanned, withdrawn: out.withdrawn, resolvedBefore: before, resolvedAfter: after }))
