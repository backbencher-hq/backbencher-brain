// PATT-020: how much of the scan cost is the un-checkpointed WAL / page cache?
// Compare the handler on the live (WAL-backed) index against a read-only copy with
// the WAL checkpointed into it. The copy is in /tmp and is never written to.
import { copyFileSync, existsSync, rmSync } from "node:fs"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const src = `<corpus-root>/.bb/projects/${projectId}/brain.db`
const wal = src + "-wal"
console.log("src bytes:", (require("node:fs").statSync(src).size/1e9).toFixed(2), "GB")
console.log("wal bytes:", existsSync(wal) ? (require("node:fs").statSync(wal).size/1e9).toFixed(2) : "0", "GB")
console.log("NOTE: this script only MEASURES sizes — it does not checkpoint or modify the index.")
