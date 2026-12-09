# COMPOUND-SEMANTICS — which end of a `<callable>\u0000<binding>` row is a reference

**Question inherited from the dead lane:** *"My fix over-clears. Let me establish the
correct semantics with one decisive probe."*

**Answer: the fix DID over-clear, and the mechanism is self-suppression. Only the
BINDING (last) segment is a reference site. Corrected census is 5,727, not 5,607.**

Reference index: SampleApp `7baab08fedaf7aa67a927f3908243a282e890c15`
(5,711 files / 262,865 symbols / 980,916 relationships), opened `readonly: true`,
`BB_NO_AUTO_REFRESH=1`. Every number below is from a command in this directory.

## 1. The documented semantics, read from the producers

`src/ast/types.ts:321` defines `BINDING_SEP = "\u0000"` and the rationale states the
purpose in one sentence: a bare local name is *indistinguishable from a declaration's
name*, and where a local's name collides with a unique declaration "the read is bound to
that declaration". The separator exists so a **binding cannot be read as a declaration**.

`real-dart-analyzer.ts` builds it as `` `${callSource}${BINDING_SEP}${leaf}` `` — the
enclosing callable first, the binding second. The callable is written to say *where the
read happened*, not *what was read*.

The store agrees by its own definition: `parallel-indexer.ts:5115` — "`metadata.localBinding:
true` means the analyzer PROVED the name is bound in a local scope … Such a row can never
name a project declaration".

**So: the callable is the ENCLOSING SCOPE, never a reference site.** The binding is the
name that was read.

## 2. The shape, measured (not assumed)

`probe-shapes.mts` — every distinct compound `target_external` × relationship type:

| shape | rows | rel types |
|---|---|---|
| `plain-identifier binding` | 72,044 | uses, calls, references, instantiates, extends |
| `modulePath:* (module-dep)` | 192 | imports |

`probe-segment-semantics.mts` — the segment-count histogram over clean compound rows is a
**single bucket**:

```
{"2": 72236}
```

There are exactly 2 segments per row and no others.

## 3. THE DECISIVE PROBE — which end is the row's own source

`probe-direction.mts` / `probe-segment-semantics.mts`, over the 72,236 clean compound rows:

```
FIRST == the row's source symbol name : 68,929  (95.4%)
LAST  == the row's source symbol name :     20  (0.0%)
MIDDLE == source name                 :      0
```

**95.4% of the time the FIRST segment is literally the symbol that emitted the row.**
It is the enclosing scope. Adding it to `usedNames` does not record *"something used
this name"* — it records *"this symbol used itself"*.

## 4. THE FIXED-POINT PROBE — self-suppression, proven per candidate

`probe-selfsuppress.mts`: for each of the 120 candidates the both-segments rule clears
beyond the binding end, find the row responsible.

```
disputed candidates: 120
cleared ONLY by their OWN row (self-suppression) : 120
cleared by another symbol's row                  :   0
```

Every single one is cleared by a row whose first segment is its own name:

```
SELF  calls  COLLECT        COLLECT<NUL>isVisible
SELF  calls  PlatformPage   PlatformPage<NUL>t
SELF  uses   localize       localize<NUL>context
SELF  uses   loadMoreDisputes loadMoreDisputes<NUL>nextPage
```

## 5. THE STORE PROBE — 100% of these rows are proven local bindings

`probe-localbinding.mts`:

```
compound CLEAN rows, all                              : 72236 (33551 distinct ext)
  metadata.localBinding = 1 (analyzer PROVED local)   : 72236 (33551 distinct)
  metadata.localBinding IS NULL                       :     0 (0 distinct)
```

Not one compound row is a plain declaration reference. By the store's own persisted
proof, **no segment of a compound row can name a project declaration**. Using either
segment as "a declaration that was used" re-opens exactly the false binding that
`BINDING_SEP` was introduced to close — the move `types.ts` rules against in so many
words ("no consumer splits on NUL").

## 6. A/B/C/D census — the four candidate rules

`ab-census.mts <variant> <out>` on one frozen index:

| rule | variant | census | clears vs pre-fix |
|---|---|---|---|
| whole string (pre-fix) | `v-none.ts` | **5,784** | — |
| **binding end only (CORRECT)** | `v-last.ts` | **5,727** | 57 |
| callable end only | `v-first.ts` | 5,636 | 148 |
| both ends (committed fix) | `v-all.ts` | 5,607 | 177 |

`all-segments` clears exactly `union(first-clears, last-clears)` = **177**, and the
decomposition is clean:

```
cleared by the BINDING end only (a reference site) :  57
cleared by the CALLABLE end only (the row's scope) : 120
cleared by BOTH ends (name is both)                :  28
```

## 7. Hand-verification of the 120 disputed candidates

`disputed-firstseg.json` → `/tmp/verify120.py` word-boundary source search of the whole
repo, excluding comments and string literals (`disputed-verified.json`):

```
REACHABLE          : 33
DEAD               : 82
operator-spelling  :  5   (`operator >`, `operator []`, …)
```

The 82 DEAD are the tool's own answer being **more correct before the fix**. Spot checks:

- `lib/services/pms/stripe_service.dart:751 getPayouts` — declaration only, no call site
  anywhere in the repo.
- `lib/utils/phone_number_helper.dart:330 parsePhoneNumber` — same.
- `lib/core/errors/error_code_l10n.dart:30 localize` — the only `.localize(` occurrence in
  the tree is inside a **doc comment** on line 12.

The 33 REACHABLE are mostly route/page entry points (`PlatformPage`, `BusinessLayout`,
`optionalAuth`, `authenticateScreen`) plus Next.js `page.tsx`/`layout.tsx`/`error.tsx`
conventions. They are *also* dead by the index's own call graph — they are entry points,
which is a **framework-entry-point** false-positive class (PATT-011), not a compound
problem. Clearing them by accident is still wrong: the fix cleared them for the wrong
reason (self-suppression) and cleared 82 real ones with them.

## 8. The BINDING end is sound — 57/57 genuinely referenced

`cleared-by-last.json` → `/tmp/v57.py` (`cleared-by-last-verified.json`):

```
REFERENCED : 57
NOT-FOUND  :  0
```

Call-site kinds show real consumption, not local declarations:

```
_checkFinancialGates  CALL  business_deletion_service.js:642  await _checkFinancialGates(client, businessId, stripeAccountId);
_clampLimit           CALL  admin_deletion_ops_service.js:193 const lim = _clampLimit(limit);
filterDownstream      CALL  mcp-server/index.js:2082          var downstream = filterDownstream(qCalls);
disputeUrgency        CALL  stripe_routes.js:4168             urgency: disputeUrgency(row.status, …),
```

Caveat recorded honestly: 8 of the 57 matched on a *generic* spelling (`review`, `txt`,
`safe`, `spacing`, `rgb`, `middleware`, `localizedReason`, `withStepUp`) where the hit is a
comment, a prose line, or a named argument rather than a call to the declaration. That is
the name channel's known ambiguity weakness (PATT-012), not a compound-specific error, and
it is bounded: 8 of 57.

## 9. What changed in the tree

`src/intelligence/patterns/orphans.ts` — `referenceSegments()` now returns **only the
binding end**, and the block comment states the measurement rather than the predecessor's
assumption. Pre-fix behaviour for a non-compound value is unchanged (the whole value is
returned as one segment), so this is a strict narrowing of the committed fix, not a
revert: it keeps the 57 real recoveries and gives back the 120.

```
whole string (session start) : 5,784
both segments (committed)    : 5,607   ← OVER-CLEARS by 120, 82 of them real dead code
binding end only (this change): 5,727   ← the number PATT-001 must carry
```

**The census PATT-001 records is 5,727, not 5,607 and not 5,784.**

## 10. Reproduction

```bash
cd <corpus-root>/mcp/backbencher-brain
export BB_NO_AUTO_REFRESH=1
npx tsx validation/tools/bb_patterns/work/probe-shape*.mts
npx tsx validation/tools/bb_patterns/work/probe-segment-semantics.mts
npx tsx validation/tools/bb_patterns/work/probe-selfsuppress.mts
npx tsx validation/tools/bb_patterns/work/probe-localbinding.mts
npx tsx validation/tools/bb_patterns/work/ab-census.mts ./v-last.ts out.json
```
