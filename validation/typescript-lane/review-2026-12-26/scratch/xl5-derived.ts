// Run the two bridge derived passes (pairStoredBridgeFacts + applyCrossLanguageEvidence) on the
// fresh .ts-store-r5-after store (parsed under current code) so links/xl rows can be measured
// without a 30+ min full --post.
import { resolve } from "node:path"
process.env.BB_DATA_DIR = resolve(import.meta.dirname, "../../../..", ".ts-store-r5-after")
process.env.BB_NO_AUTO_REFRESH = "1"
const { BrainDatabase } = await import("../../../../src/brain/database.ts")
const { pairStoredBridgeFacts } = await import("../../../../src/ast/bridge-pairing.ts")
const { applyCrossLanguageEvidence, writeCrossLanguagePhaseOutcome } = await import("../../../../src/ast/cross-language-evidence.ts")
const pid = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const raw: any = await (BrainDatabase as any).getRawInstance(pid)
const t0 = Date.now()
const pair = pairStoredBridgeFacts(raw, pid)
console.log("PAIR", JSON.stringify({ facts: pair.facts, links: pair.links, byMechanism: pair.byMechanism, card: pair.linksByCardinality, langsWithout: pair.languagesWithoutFacts }), "ms", Date.now() - t0)
const t1 = Date.now()
const xl = applyCrossLanguageEvidence(raw, pid)
writeCrossLanguagePhaseOutcome(raw, pid, xl)
console.log("XL", JSON.stringify({ totalFlagged: xl.totalFlagged, cleared: xl.cleared, marked: xl.marked, chain: xl.chainDepthExhausted, scanned: xl.scanned, unavailable: xl.unavailable }), "ms", Date.now() - t1)
console.log("links by lang:", JSON.stringify(raw.prepare(`select mechanism, define_language dl, request_language rl, count(*) c from brain_bridge_link where project_id=? group by 1,2,3 order by c desc`).all(pid)))
console.log("facts by mech:", JSON.stringify(raw.prepare(`select mechanism, role, count(*) c from brain_bridge_fact where project_id=? group by 1,2`).all(pid)))
console.log("xl rows:", JSON.stringify(raw.prepare(`select bridge_mechanism bm, is_cross_language ic, count(*) c from brain_relationship where project_id=? and (is_cross_language=1 or bridge_mechanism is not null) group by 1,2`).all(pid)))
console.log("contradictory flag0+mechanism:", (raw.prepare(`select count(*) c from brain_relationship where project_id=? and coalesce(is_cross_language,0)=0 and bridge_mechanism is not null`).get(pid) as any).c)
console.log("same-family flagged:", JSON.stringify(raw.prepare(`select f1.language sl, f2.language tl, count(*) c from brain_relationship r join brain_symbol s1 on s1.id=r.source_symbol_id join brain_file f1 on f1.id=s1.file_id join brain_symbol s2 on s2.id=r.target_symbol_id join brain_file f2 on f2.id=s2.file_id where r.project_id=? and r.is_cross_language=1 group by 1,2`).all(pid)))
process.exit(0)
