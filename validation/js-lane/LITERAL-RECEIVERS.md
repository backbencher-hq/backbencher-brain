# JS LANE — FIX 3: a literal receiver states its type, and the analyzer was GUESSING

Found on EXTERNAL CORPORA, not on this repository's fixtures. Every number below is a full-population
count over an isolated store (`BB_DATA_DIR=.tmp-js-lane/bb-data`), never a sample.

## The defect: two wrong bindings per literal, and the store recorded them as RESOLVED

The analyzer's receiver-typing arms handle `new`, `this`, a cast and an identifier. A **literal**
receiver matched none of them, and the literal node types were missing from
`JS_WITHDRAWAL_RECEIVER_TYPES` — so the row fell through to the **name model**, which binds **by
name**.

That is the worst outcome the campaign recognises: not an unresolved row, but a **false** one.

| corpus | literal-receiver calls | **wrongly BOUND** | after |
| --- | --- | --- | --- |
| lodash | 54 | **49** | **0** |
| express | 9 | **5** | **0** |

lodash's 49, by the declaration they were bound to (all of them lodash's own functions):

```
join 16 · concat 13 · indexOf 12 · slice 4 · split 2 · replace 1 · forEach 1
```

`[1, 2, 3].join("-")` in `lodash.js` bound to lodash's own `join` **function**. `" meta title ".indexOf(…)`
bound to lodash's `indexOf` **function**. A literal's member is the builtin prototype's member; a
project function of the same name can never be what that call site invokes. **A string literal IS a
String** — that is a syntax fact, and the analyzer had the vocabulary (`js-builtin-prototypes.ts`)
to say so all along.

## The fix — two halves, each load-bearing, each independently falsified

### Arm A: withdraw the binding (`JS_WITHDRAWAL_RECEIVER_TYPES`)

The set documented its rule as *"a `new_expression`, a `this` and a cast are NOT here — those state
a type"*. A literal states a type too; it was simply never added. The literal node types
(`string`, `template_string`, `number`, `array`, `object`, `regex`, `true`, `false`, `null`) now
join the set, so the row keeps its spelling and the store withdraws the name binding — the same
disposition the lane already applies to every other receiver it cannot type.

### Arm B: make the positive claim (`markExternalClaims`)

`jsLiteralReceiverBase` reads the builtin base from the receiver's **spelling**, and
`jsBuiltinHasMember` decides whether the leaf is real. Claimed with `externalReason:
"builtin-prototype-member"`.

**THE CLAIM IS ABOUT THE RECEIVER, NEVER ABOUT THE NAME.** This distinction is the whole reason the
claim is unrefutable: on lodash **104 of the 129** claims name a leaf the project itself declares
(`join`, `concat`, `indexOf`, `slice`). A claim worded "no project declares `padStart`" would have
been refuted 104 times. The claim says instead that the member reached *through a literal receiver*
is the builtin prototype's — which no project declaration can be.

**VERIFIED, NOT ASSERTED.** `incoming-gate … --repo=lodash --index` on the indexed population:
`extFAIL 0`, `bindFAIL 0`, `causeFAIL 0`; **clause 2 ok** and **clause 4 ok**. The claims are
counted in `extOK` (505 → 531 on `calls`).

### The precision guard, found by testing my own fix

The first draft matched the receiver's **leading token** alone. Probing it against adversarial
shapes showed that was **refutable**:

- `[a][0].join("-")` — claimed as an Array member, but the value read is `a`'s element, typed by nothing.
- `[3,1,2].sort().join("-")` — the outer receiver is a CALL RESULT, not a literal.

So the literal must now be the **WHOLE** receiver (balanced-bracket check, quote-aware), and a call
result inherits nothing. Both are pinned as `forbidRelationships`. The unknown-member guard is
pinned too: `"abc".notAStringMember()` makes **no** claim, so the class cannot bless a name by
association.

## Falsification — both arms go red independently

| revert | fixture result |
| --- | --- |
| Arm A (withdrawal literals removed) | `literal-receiver-is-builtin-proto` **FAIL** — `javascriptUnresolvedReceiver` expectations vanish |
| Arm B (claim block removed) | `literal-receiver-claim` **FAIL** — all four `isExternalTarget` expectations vanish |
| both restored | 107/107 javascript, 66/66 vue, 58/58 svelte, 20/20 html **pass** |

## A defect this work FOUND but did NOT fix

**`(255).toString(16)` emits no `calls` row at all**, in this fixture *or* in lodash (0
number-literal-receiver calls in the whole store). A member call on a number literal is silently
dropped before it reaches any disposition. That is a coverage gap, not a claim question, and it is
out of this fix's scope — recorded here rather than papered over.

## Refusals

- **Did not claim any member whose receiver is a call result, concatenation or ternary.** Their type
  is not stated by their own spelling; blessing them is the guess class the lane forbids.
- **Did not widen the claim to a literal's `uses`/property reads.** Only `calls` is measured and
  pinned; an unmeasured widening would be an arm with no number behind it.
- **Did not touch `parallel-indexer.ts` or `member-owner-resolution.ts`** (lead-owned).

## Instruments

`validation/js-lane/` carries the reusable probes. The per-corpus measurements in this file were
produced by indexing each corpus into the isolated store and reading the literal-receiver rows back
by `calleeExpression`, classifying each as claimed / bound / unresolved.
