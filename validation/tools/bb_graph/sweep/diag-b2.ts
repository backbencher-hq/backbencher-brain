import { execFileSync } from "node:child_process"
const CORPUS = "<corpus-root>/bettercap"
const env = { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: process.cwd() + "/.bbdata-readonly", BB_PAYLOAD_BUDGET_BYTES: "4096" }
const out = execFileSync("node", ["bin/bb", "tool", "bb_graph", "--dir", CORPUS, "--args", JSON.stringify({ symbol: "Run" })], { cwd: process.cwd(), env, encoding: "utf8", maxBuffer: 64e6 })
const j = JSON.parse(out)
const s = j.summary
console.log(JSON.stringify({
  totalCallers: s.totalCallers, returnedCallers: s.returnedCallers, rows: (j.data.callers ?? []).length,
  totalCallees: s.totalCallees, returnedCallees: s.returnedCallees, returnedEdges: s.returnedEdges,
  truncated: s.truncated, reasons: s.truncationReasons, droppedRows: s.droppedRows, exhaust: s.byteBudgetExhausted,
}, null, 1))
