// ASK-019 GATE — the sibling-door pointer fires on the EXACT-NAME arm and NOWHERE ELSE.
//
// WHY THIS GATE EXISTS, and why it has TWO mutants instead of one.
//
// The owner's uniqueness law ("if some mods are copy of others we need to cut, but unique no")
// forbids two doors for one question. It does NOT forbid a fast path that says where the proper
// door is — so ASK-019 adds one clause on `bb_ask`'s `method=exact-name` arm naming `bb_search`
// as the lookup door. That clause is only correct in BOTH directions at once:
//
//   MUTANT A — the clause ABSENT.  Then a caller who wanted lookup is never told the lookup door
//              exists while bb_ask silently does that door's job (the filed defect).
//   MUTANT B — the clause LEAKED onto a semantic answer.  Then the tool points at a name matcher
//              for a question about BEHAVIOUR, which bb_search cannot answer — the "forced"
//              failure the same law names, and the mirror of SRCH-010's error.
//
// A gate with only mutant A would pass a leak; a gate with only mutant B would pass the defect.
// Both are asserted, and each is asserted by the clause's own SENTENCE so it cannot be satisfied
// by the unrelated generic hints that legitimately mention bb_search elsewhere in this answer.
//
// The routing is the tool's own declaration (`method=` on the retrieval line). This gate does not
// guess which arm ran; it reads the arm the answer says it used, so it cannot agree with the
// product by accident.
//
// Run:
//   source validation/tools/bb_ask/work/ask-env.sh
//   BB_NO_AUTO_REFRESH=1 bun run validation/tools/bb_ask/work/verify-ask019-sibling-door.mts
// Exit 1 on either failure; exit 2 when the corpus cannot produce the two arms (vacuous).
import { spawnSync } from "node:child_process"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const TARGET = process.env.ASK019_TARGET ?? "<corpus-root>/bettercap"

// The clause's own opening words. Asserted verbatim so the check cannot be satisfied by the
// pre-existing generic hints, which legitimately say "Use bb_search for precise symbol lookup".
const CLAUSE = "If you meant to look a NAME up"

const ask = (query: string): { text: string; method: string | null } => {
  const r = spawnSync(
    "node",
    ["bin/bb", "tool", "bb_ask", "--dir", TARGET, "--args", JSON.stringify({ query })],
    { cwd: REPO, encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1" }, timeout: 600_000, maxBuffer: 32e6 },
  )
  const text = `${r.stdout ?? ""}${r.stderr ?? ""}`
  const method = /method=([a-z-]+)/.exec(text)?.[1] ?? null
  return { text, method }
}

const failures: string[] = []

// ── ARM 1 · EXACT NAME → the clause MUST fire ───────────────────────────────────────────
const exact = ask(process.env.ASK019_EXACT ?? "cookietracker")
console.log(`ARM exact-name: method=${exact.method} clause=${exact.text.includes(CLAUSE)}`)
if (exact.method !== "exact-name") {
  console.error(`ASK-019: VACUOUS — the exact-name probe did not route to exact-name (got ${exact.method})`)
  process.exit(2)
}
// MUTANT A: with the clause removed this is the only assertion that can catch it.
if (!exact.text.includes(CLAUSE)) {
  failures.push("exact-name arm does NOT name bb_search as the lookup door (MUTANT A: clause absent)")
}
// The pointer must name the DOOR, not merely mention the word.
if (!/bb_search/.test(exact.text)) {
  failures.push("exact-name arm does not mention bb_search at all")
}
// It must NOT tell the caller the exact match was wrong — the forced failure in reverse.
if (/not found|no match|did you mean/i.test(exact.text)) {
  failures.push("exact-name arm suggests the exact match was wrong, which would be the forced failure")
}

// ── ARM 2 · SEMANTIC QUESTION → the clause MUST NOT fire ────────────────────────────────
const semantic = ask(process.env.ASK019_SEMANTIC ?? "how does the proxy map a stripped domain back to its original host")
console.log(`ARM semantic:   method=${semantic.method} clause=${semantic.text.includes(CLAUSE)}`)
if (semantic.method === "exact-name") {
  console.error(`ASK-019: VACUOUS — the semantic probe routed to exact-name (got ${semantic.method}); pick a non-name query`)
  process.exit(2)
}
// MUTANT B: a clause that fires here points a behaviour question at a name matcher.
if (semantic.text.includes(CLAUSE)) {
  failures.push(`the sibling-door clause LEAKED onto the ${semantic.method} arm (MUTANT B: clause leaked)`)
}

// ── ARM 3 · a second exact name, to show the clause is the ARM's property, not one string ──
const exact2 = ask(process.env.ASK019_EXACT2 ?? "ArpSpoofer")
console.log(`ARM exact-name2: method=${exact2.method} clause=${exact2.text.includes(CLAUSE)}`)
if (exact2.method === "exact-name" && !exact2.text.includes(CLAUSE)) {
  failures.push("a second exact-name lookup did NOT carry the clause, so it is not the arm's property")
}

console.log("")
if (failures.length) {
  console.error(`ASK-019 SIBLING DOOR: FAIL (${failures.length})`)
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log("ASK-019 SIBLING DOOR: PASS — clause on every exact-name lookup, absent on every other route")
