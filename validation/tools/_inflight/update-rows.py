import io, sys

p = 'docs/TOOLS-LEDGER.md'
lines = io.open(p, encoding='utf-8').read().split('\n')

SEC004_FIXED = (
    "**PARTIALLY FIXED — engine capability shipped, PIPELINE WIRING BLOCKED BY SCOPE.** "
    "The structural machinery is in place and proved: `SourceRule` gains an optional `valueTest` "
    "(`spec-types.ts`); `evaluateSinkFlow` refuses a matched source whose guard returns false, and a "
    "rule WITHOUT a guard is untouched, so this can only remove a false positive; `matcher.ts` exports "
    "`firstCallArgument` so a source guard and a sink argument list can never disagree about argument "
    "bounds; and `flow.ts` gains `resolveModuleLevelExpression`, a character-level scan for a top-level "
    "`const NAME = ...`, because the corpus paths are MODULE-LEVEL (`const MIGRATION_3004 = "
    "path.join(REPO_ROOT, ...)`) and therefore outside every symbol body. `javascript.source.file-read` "
    "now declares the guard: a read is untrusted input unless its path is a literal, resolves to one, "
    "or is a repo-anchored `path.join(__dirname|ROOT, ...)`. "
    "**THE REMAINING GAP IS ONE CALL SITE.** `AnalyzeSymbolOptions.fileScope` (whole-file text) exists "
    "and is threaded through `evaluateSinkFlow`, but the only production caller is "
    "`src/ast/pool-worker.ts:1793`, which passes `source: body` and no `fileScope`; that file is "
    "OUTSIDE this lane's write scope (handler.ts, src/intelligence/security/**, docs, evidence), so "
    "the lane cannot complete it and does not claim to"
)

SEC004_VERIFIED = (
    "**VERIFIED AT THE ENGINE DOOR, NOT YET AT THE CENSUS.** Probe `work/probe-sec004.ts` **7/7 exit 0**: "
    "3 positives (literal path; `const MIGRATION = \"./m/003.sql\"` then read; `path.join(__dirname, ...)`) "
    "and **4 negative controls that must STILL lead** — request-driven path, template-interpolated path, "
    "function-result path, unanchored `path.join(req.body.dir, ...)`. **The template-literal control caught "
    "a real false negative on its first run**: masked text blanks `${...}`, so the owned-path test saw an "
    "empty literal and suppressed a genuine taint; the guard now reads the ORIGINAL text for that check. "
    "Recorded because it is exactly the failure mode this fix could have introduced. "
    "**Capability proved on the real corpus file** (`work/probe-sec004-filescope.ts`, "
    "`_dev/m95_3004_postgres_proof.js`, symbol at line 473): the same symbol yields **2 sql_injection "
    "leads WITHOUT `fileScope` and 0 WITH it**. **The census has NOT moved (26 -> 26) and is not reported "
    "as if it had** — `pool-worker` does not yet supply `fileScope`. Closing this row needs a one-line "
    "change in a file this lane does not own"
)

SEC009_FIXED = (
    "**FIXED 2026-12-09.** Two changes, because the defect had two halves. "
    "(a) **A DERIVED ruleset fingerprint** (`src/intelligence/security/rebuild/ruleset-fingerprint.ts`): "
    "`ENGINE_VERSION` is hand-maintained, so it cannot answer \"was this stored lead produced by the rules I "
    "am running now?\" — the question a reader has after editing a rule. The fingerprint hashes each spec's "
    "DECLARED behaviour (source/sink ids + patterns, argument selector, vulnerability, severity, tier, and "
    "sanitizer identity) and is stamped into every stored row's `evidence.store.ruleset`, so no schema "
    "migration is needed and a read-only open still works. "
    "(b) **The answer now says it** (`handler.ts`, `rulesetDeclaration`): every read carries "
    "`[rule identity: N by the current rule set, M by an EARLIER rule set, K with no rule stamp ...]` and, "
    "when they disagree, states that the page does NOT reflect the current rules and names the re-derive step"
)

SEC009_VERIFIED = (
    "**VERIFIED — both directions, and the gate was proved able to fail.** "
    "`work/probe-sec009-fingerprint.ts` exit 0: identical input twice gives an identical fingerprint; a rule "
    "edit changes it; a selector edit changes it; a spec REORDER does not (the fingerprint sorts, so a "
    "non-behavioural refactor must not invalidate stored rows). "
    "**GREEN:** the freshly-indexed fixture prints `[rule identity: all 26 lead(s) on this page were produced "
    "by the rule set now running (m72-rules/v1:f809cae7)]`. "
    "**RED on a planted stale row:** `work/plant-stale.ts` rewrites ONE row's stamp to `m72-rules/v1:deadbeef` "
    "and the same read prints `34 by the current rule set, 1 by an EARLIER rule set of 35 lead(s) on this page "
    "— rules were changed since these leads were stored, so this page does NOT reflect the current detection "
    "rules`, exit 0 with the defect declared. The fixture was then re-indexed to restore green. "
    "The probe's own first draft was a VACUOUS pass and is recorded as such: its mutant set "
    "`argument: \"argv\"`, which SEC-005 later made that rule's real value, so the mutation became a no-op and "
    "the check passed without changing anything — a mutant that cannot change anything cannot prove anything"
)

updated = set()
for n, l in enumerate(lines):
    if l.startswith('| SEC-004 |'):
        cols = l.split(' | ')
        cols[4] = SEC004_FIXED
        cols[5] = SEC004_VERIFIED
        lines[n] = ' | '.join(cols)
        updated.add('SEC-004')
    elif l.startswith('| SEC-009 |'):
        cols = l.split(' | ')
        cols[4] = SEC009_FIXED
        cols[5] = SEC009_VERIFIED
        lines[n] = ' | '.join(cols)
        updated.add('SEC-009')

io.open(p, 'w', encoding='utf-8').write('\n'.join(lines))
print("updated:", sorted(updated) or "NONE (row missing)")
