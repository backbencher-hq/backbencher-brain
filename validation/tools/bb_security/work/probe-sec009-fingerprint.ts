// SEC-009: the ruleset fingerprint must be DERIVED from the rules, so that
// editing a rule changes it without anyone remembering to bump a constant.
// It must also be STABLE across a non-behavioural refactor.
import { rulesetFingerprint } from "../../../../src/intelligence/security/rebuild/ruleset-fingerprint"
import { ALL_LANGUAGE_SPECS } from "../../../../src/intelligence/security/rebuild/specs/index"

const base = rulesetFingerprint()
const base2 = rulesetFingerprint()
console.log(`fingerprint                        : ${base}`)
console.log(`same input twice is identical: ${base === base2}`)

// 1. A changed sanitizer identity must change it.
const a = ALL_LANGUAGE_SPECS.map((s) => ({ ...s, sanitizers: [...(s.sanitizers ?? [])] }))
const js = a.find((s) => s.language === "javascript")!
js.sanitizers[0] = { ...js.sanitizers[0]!, id: js.sanitizers[0]!.id + "-CHANGED" }
console.log(`a rule edit changes it      : ${rulesetFingerprint(a) !== base}`)

// 2. A changed SINK selector must change it (the SEC-005 kind of edit).
const b = ALL_LANGUAGE_SPECS.map((s) => ({ ...s, sinks: [...(s.sinks ?? [])] }))
const jsb = b.find((s) => s.language === "javascript")!
// Pick a value DIFFERENT from whatever the rule already declares, so the mutant
// is a real edit. (The first draft hardcoded "argv", which SEC-005 later made
// the rule's actual value — the assignment became a no-op and the check passed
// vacuously. A mutant that cannot change anything cannot prove anything.)
const original = jsb.sinks[0]!.argument
jsb.sinks[0] = { ...jsb.sinks[0]!, argument: (original === "argv" ? "first" : "argv") as any }
console.log(`a selector edit changes it  : ${rulesetFingerprint(b) !== base}`)

// 3. A non-behavioural reorder must NOT change it (the fingerprint sorts).
const c = [...ALL_LANGUAGE_SPECS].reverse()
console.log(`a spec reorder keeps it     : ${rulesetFingerprint(c) === base}`)

const allOk = base === base2 && rulesetFingerprint(a) !== base && rulesetFingerprint(b) !== base && rulesetFingerprint(c) === base
console.log(`\nSEC-009 fingerprint: ${allOk ? "PASS" : "FAIL"}`)
process.exit(allOk ? 0 : 1)
