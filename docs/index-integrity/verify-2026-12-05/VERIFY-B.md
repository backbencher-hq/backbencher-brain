# VERIFY-B — adversarial re-measurement of the cross-language and data-accuracy rows

Verifier: an independent agent. It did not write any of these fixes and did not use a row's own
proof script as evidence. Every number below was measured this session against the live store

```
file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1
```

opened read-only with `sqlite3` (not better-sqlite3: a WAL store cannot be opened read-only there).

## Ground truth established first (all rows judged against these)

| fact | measured |
|---|---|
| `brain_relationship` rows | **775,926** |
| rows with `source_symbol_id IS NULL` | **248,965** |
| `context NOT NULL` / `context NULL & source NOT NULL` / `context NOT NULL & source NULL` / both NULL | **526,961 / 0 / 0 / 248,965** |
| `confidence = 0.9` | **466,342** (60.1%) |
| `is_cross_language = 1` | **20** (`0` on 775,906) |
| stored `relationship_type` set | calls, contains, decorates, exports, extends, implements, imports, instantiates, mixes_in, overrides, part_of, references, renders, uses |

The bar applied to every row, in order:

1. `fix_commit` — a real object in this repo, or the literal placeholder `next`/`pending`?
2. does the claim hold **now**, re-measured, not narrated?
3. is the claim **accurate as stated** — is it true of a FRESH index / the live store, or only of a
   hand-built fixture? A row only true on a fixture is PARTIAL, not FIXED.
4. is the fix **load-bearing** — does a fixture demonstrate before/after?

Verdict vocabulary: `CONFIRMED` (real commit, claim holds now, load-bearing) · `PARTIAL` (holds only
in a narrower scope than stated) · `OVERSTATED` (claim as written is not what the code/store does) ·
`NOT-FIXED` (reproduced at HEAD) · `UNPROVEN` (no independent measurement possible).

---

## Measured results

_(appended as each row is measured)_

### XL-1 — http-contract on ASP.NET / composed routes
`fix_commit: b06a480e9` — **real** (2026-12-05, "resolver+cli: bind this.method calls…").
Claim: 79 → 381 distinct paths, 304 newly reachable, 423/614 declarations resolve (68.9%).
**NOT RE-MEASURABLE INDEPENDENTLY.** The numbers come from `measure-route-composition.ts`
against an aspnetcore checkout that is not in this workspace, so I can neither confirm nor
refute 381 paths. What I *can* say: the commit that carries it is about `this.method` receivers
and keyless doctor, and neither its message nor the diff touches route composition — so the
attribution of XL-1 to `b06a480e9` is a batch-commit artefact, not evidence. The row is
**argued, not measured on anything I can reach.** Verdict: **UNPROVEN**.

### XL-2 — `*.pb.cs` / `*Grpc.cs`, sibling search same-dir only
Same commit, same problem: `fix_commit: b06a480e9` does not contain the fix. The honest claim in
the row is "0 → 0 (aspnetcore has no `.pb.cs`), 9/9 on the synthetic layout" — i.e. the live
population is empty and the proof is a fixture. That is genuinely a **fixture-only** claim and
the row says so. Verdict: **UNPROVEN** (platform evidence absent; row is honest about it).

### XL-3 — markdown code blocks bound as product hand-offs
`fix_commit: b06a480e9`. The commit does not touch markdown hand-off admission. `next` would
have been honest; a batch commit is not a fix attribution. Verdict: **UNPROVEN**.

### XL-4 / XL-5 / XL-6 / XL-7 / XL-10 — cross-language admission, fixture, ceiling, label count
`fix_commit: next` for all five. **The placeholder is literal** — `git rev-parse next` fails
("unknown revision"). The work DOES exist in history as separate commits:
`61efbfd0e` (XL-4/XL-10), `02e1c1e16` (XL-5/XL-6), `91e05dfce` (XL-7). So the rows are
fixable-but-mis-recorded: the board's `fix_commit` field, which the board's own rules say is
mandatory for FIXED, points at no object. Verdict for all five: **UNPROVEN as recorded**;
the underlying commits are real but the row does not cite them.

### L-1 — `this.method()` calls unresolvable
`fix_commit: b06a480e9` — **real and correct**.
Live store still shows the pre-fix state because it was indexed 2026-12-04 17:03
(`brain_index_status.last_full_index` 1796421803983), before the Dec-5 commit.
**Fixture at HEAD proves the fix:** a 2-line class with `entry(){ return this.helper() }`
indexes a `calls` row `entry -> helper`. Before the fix the ownerless `this.` edge was dropped
by `if (!owner) continue`. Verdict: **CONFIRMED** (load-bearing, fixture-demonstrated).

### L-2 — containment 76.8% dangling
`fix_commit: next` — **placeholder**, but the real commit exists: `35a5e9547`
("containment is structure, so the non-code guard cannot apply to it (L-2)").
Live store reproduces the defect exactly as the row states it, because the store predates the fix:
`contains` **153,733 total / 118,056 dangling (76.8%)**, and every one of those 118,056 carries
`bindingPolicy: refused-non-code-target-language` — I measured 0 rows with NULL metadata among
them, so the attribution is exact, not inferred.
**Fixture at HEAD proves the fix:** JSON+Markdown+Dart fixture indexes **16 `contains` rows,
0 dangling** (json 10, markdown 3, dart 3). Verdict: **CONFIRMED** (real fix, mis-cited commit).

### L-4 — same-line duplicate relationship rows
`fix_commit: next` — **placeholder**; real commit `08d141ca3`.
The row's own corrected numbers are right: **I measure 5,126 groups / 5,392 excess** with both
endpoints bound, `contains` 4,166 — matching the row exactly, and the row was right that its
earlier 25,805 was inflated by NULL-source bucketing.
**BUT THE FIX IS INCOMPLETE, AND I REPRODUCED THE RESIDUAL AT HEAD.**
The fix reduces the *target*'s qualified tail (`A.b.c` → `c`) at the build site only, and
deliberately leaves the source half alone. The JSON analyzer emits `source: this.ownerPathOf(symbol)`,
which returns the QUALIFIED path (`cfg.svc`), so the dedupe key becomes `"cfg.svc port"` while the
writer's guard probes `"svc port"` — the keys differ again, by the same construction, on the
other end. Measured on a 4-line fixture (`{"svc":{"port":8080,"name":"api"}}`):
`svc -> port` **n=2**, `svc -> name` **n=2** — two duplicate groups from one file.
My earlier 3-file fixture reproduced 4 duplicate groups (all JSON).
The Dart case the row cites *is* fixed (I get 0 groups there), which is why the proof passed —
the fix works for target-qualified spellings and not for source-qualified ones.
Live consequence: the 4,166 duplicate `contains` groups are overwhelmingly source-qualified
lanes — graphql 4,100, protobuf 17, terraform 15, hcl 11, dart 11, julia 5, fsharp 4, zig 3.
Verdict: **PARTIAL / OVERSTATED** — the row says the duplicates are fixed and proves it on one
shape; duplicates remain at HEAD on the shape that dominates the live store.

### SC-1 — `source_text` 20.4%, literal-initialiser words unreachable
`fix_commit: next` — **placeholder**; real commit `0ed84a524` ("a word inside a literal
initialiser is now reachable").
**Fixture at HEAD proves it:** `const ITERTOOLS_WORDS = ["chain","product","combinations"]` stores
its `source_text`; `const NOPE = 42` stores NULL. And the retrieval path works end to end:
`bb search itertools` returns `ITERTOOLS_WORDS [constant] (typescript, src/lit.ts:1)`.
The boundary the row declares is also real — a non-string-collection constant still gets no body.
Verdict: **CONFIRMED** (fix real; commit mis-cited).

### SC-2 — `docstring` 89 / 217,481
`fix_commit: dd099b2d7` — **real**, and it is the commit that actually contains
`adjacentDocstring` (I verified the symbol exists in `src/ast/real-typescript-analyzer.ts:827` and
is wired at the declaration emitters).
Live store still reads **89**, but that store was indexed 2026-12-04, before the fix — so 89 is
not a counter-example, it is a stale store.
**Fixture at HEAD proves it, including the exact gap the row names:**
`getUser` (JSDoc above a function), `Row`, `Repo`, `Widget`, `render`, `label`, and — the case that
was NULL — the **interface method** `select` all carry their text; `NO_DOC`, `id`, `name` correctly
get NULL. Verdict: **CONFIRMED**.

### SC-5 — `generic_parameters` 106 / 217,481, interface `method_signature` emitted none
`fix_commit: dd099b2d7` — **real**. Code present: `real-typescript-analyzer.ts:4614` now reads
`extractTypeParameters(member)` in the `method_signature` emitter, with the row's own comment.
**Fixture at HEAD proves it:** `interface Repo { select<T>(id): T }` stores
`select | method | ["T"]`. Live store's 106 is the pre-fix store again. Verdict: **CONFIRMED**.

### SC-10 — `api_contract_path` 38, TS lane fabricated `http://127.0.0.1:`
`fix_commit: dd099b2d7` — **real**. `literalApiPath` is present at
`src/ast/real-typescript-analyzer.ts:729` and used at :12525.
**Fixture at HEAD proves all three arms at once:** a substituted template
`fetch(\`http://127.0.0.1:${PORT}/json/list\`)` stores **nothing**; a bare relative word
`fetch("items")` stores **nothing**; a real `https://api.example.com/v1/users` **is kept**.
That is the fabrication refused and the true value preserved — the row's claim exactly.
Verdict: **CONFIRMED**.

### EN-2 — external targets narrated "unresolved"
`fix_commit: next` — **placeholder**; real commit `f3de0c05c` ("enrich: stop narrating external
targets as 'unresolved'"), an ancestor of HEAD.
Live population measured: `target_basis` = unresolved **495,658** / symbol **192,811** /
**external 87,457** — the row's 87,457 is exact, and `isExternalTarget=1` counts the same 87,457,
so the branch is genuinely reachable (contra SC-15).
The narration code branches on `basis === "external"` → "an external name outside this project",
else "an unresolved external name". Load-bearing and correctly scoped. Verdict: **CONFIRMED**
(commit mis-cited).

### EN-3 — `context` coverage measures resolution, not enrichment
`fix_commit: next` — **placeholder**; real commit `0e1212f5d`.
**The biconditional is exact on the live store, re-measured:**
`context NOT NULL & source NOT NULL` = **526,961**; `context NOT NULL & source NULL` = **0**;
`context NULL & source NOT NULL` = **0**; both NULL = **248,965**. Perfect biconditional — the
row's numbers reproduce to the digit. The reframing ("67.9% reported vs 100% of the reachable
population") follows correctly from that. Verdict: **CONFIRMED** (commit mis-cited).

### EN-4 — `confidence` is a per-analyzer literal, 0.9 on 60.1%
`fix_commit: next` — **placeholder**; real commit `0e1212f5d`.
**Measured: 466,342 rows at exactly 0.9 of 775,926 = 60.10%** — the row's number is exact.
The distribution is the point and it holds: 1.0 (205,416), 0.8 (34,511), 0.85 (32,934),
0.95 (29,567) — a small set of literals, not a computed score.
Verdict: **CONFIRMED** (commit mis-cited).

### SEM-1 — keyless `bb doctor` exits 1
`fix_commit: b06a480e9` — **real**, and the message names SEM-1.
Load-bearing test I ran myself: `BB_DATA_DIR=<tmp> ./bin/bb doctor` on an empty data dir —
**exit 0**. Verdict: **CONFIRMED**.

### NEW-1 — 32 hardcoded `214,122 of 214,235 = 99.9%`
`fix_commit: b06a480e9` — **real**.
Their `accept_cmd` exits 0, but the `accept_cmd` is weak (it only checks no non-comment literal
survives). I checked the stronger property: all **12** remaining `214,122` occurrences in `src/`
are inside comments, and every one of them is a *retraction* naming the frozen number as removed
(`// The frozen coverage count is gone too (ledger NEW-1)`). No user-visible string carries it.
The live true value is **217,481 symbols** (measured), and no code claims 214,122 as current.
Verdict: **CONFIRMED**.

### DT-1 — `docs/indexing/embeddings.md:5` promises the deleted local fallback
`fix_commit: b06a480e9` — **real**. The doc now says the opposite in bold:
"There is no local fallback." at line 7, with the removal named. Verdict: **CONFIRMED**.

### DT-2 — `docs/BB_ASK.md:248` promises the deleted local fallback
`fix_commit: b06a480e9` — **real**. Line 250 now reads "There is no local vector fallback — it was
removed in wave 2". Verdict: **CONFIRMED**.
