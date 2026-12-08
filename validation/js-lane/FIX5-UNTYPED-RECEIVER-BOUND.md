# JS LANE — FIX 5: a row that says "receiver not typable" was bound anyway

A fifth wrong-binding class, found on react and confirmed on three more external corpora. This one is
a **contradiction inside a single row**: the row's own metadata said the receiver could not be typed,
and the row was still resolved by bare name.

## The defect

The receiver-typing chain has three outcomes. Two of them pair their reason with the marker that makes
the store withdraw the name binding:

```ts
// outcome 2 — host global / unknown identifier type
return { javascriptUnresolvedReceiver: true, bindReason: "host-global-receiver" | "receiver-type-unknown" }
// outcome 3 — an owner WAS proven
return { owner: recv.type, ownerEvidence: recv.evidence, bindReason: "owner-member" }
// outcome 4 — nothing was proven ... and no marker
: { bindReason: "receiver-not-typable" }
```

`resolveMemberTargetsByOwner` selects rows for withdrawal **by that key alone**
(`metadata LIKE '%"javascriptUnresolvedReceiver":true%'`). A row in outcome 4 never matched, so it
declared "I could not type this receiver" and was then bound by the NAME MODEL.

## The population — whole store, before → after

| corpus | bound calls (before) | **bound while claiming `receiver-not-typable`** | after |
| --- | --- | --- | --- |
| moment | 20,352 | **724** | **0** |
| react | 23,780 | **164** | **0** |
| lodash | 264 | **69** | **0** |
| express | 318 | **3** | **0** |

**The delta is exactly the contradicting population and nothing else**: moment 20,352 → 19,628
(−724), lodash 264 → 195 (−69), express 318 → 315 (−3). No legitimate binding was lost.

## The dominant shape, verified against source

718 of the 724 moment rows are **`this` inside an OBJECT LITERAL method**. A class body binds `this`;
an object literal's `this` is the object, and `enclosingThisClass` correctly returns nothing. So the
receiver is genuinely untyped — the reason was right, the withdrawal was missing.

```js
// moment's locale/es-do.js:69-71
calendar: {
  sameDay: function () {
    return '[hoy a la' + (this.hours() !== 1 ? 's' : '') + '] LT';
  },
},
```

`this.hours()` bound to the **`hours` VARIABLE in `src/lib/duration/get.js`** — a `makeGetter`'s field,
in a different module, answering a call on a locale object's dynamic `this`. The project declares
exactly one `hours`, so the name model had one candidate and took it.

## Why the binding basis names the mechanisms

The 724 rows carried `bindingBasis`: `r1-qualified-name` 402, `r2-bare-name-same-file` 177,
`i13-ranked` 129, none 16. Three different name strategies, all of them reached a row whose own
metadata said the receiver was untyped.

## What this fix is NOT

It is **not receiver typing**, which stays refused: the analyzer still proves no type for these rows
and still emits no owner. It refuses only to let a row that admits it is untyped be resolved by bare
name. No new claim vocabulary, no new binding, no guessing.

## Falsification

Reverting the one-line pairing turns `javascript/object-literal-this-withdrawn` red — the fixture
declares `hours` and `push` itself, so the pre-fix wrong binding reproduces in a single file:

```
- expected relationship not found: {..., "target":"hours", "meta.javascriptUnresolvedReceiver":true, ...}
- expected relationship not found: {..., "target":"push",  "meta.javascriptUnresolvedReceiver":true, ...}
```

Restored: javascript 109/109, vue 66/66, svelte 58/58, html 20/20, `tsc` 0 errors.

## Gate (real arbiter, `BB_CORPUS_ROOT=.corpus`, `--repo=moment --index`)

120,362 edges measured against production's own scope. **clause 2 ok, clause 4 ok** — extFAIL 0,
bindFAIL 0, causeFAIL 0: no claim this fix touches is refuted. Clause 1 and clause 3 still fail on the
pre-existing 42,710-edge residual (zero rulings), which is the campaign-wide baseline and not
introduced here.

## The row partition, with a receipt

Every table above is a full population. The partition test asserts
`bound + external + binding + unresolved == total`:

```
moment   calls=81238 | bound=19628 external=3821 binding=4124 UNRESOLVED=53665 (withdrawn=52921)  partition OK
lodash   calls=29769 | bound=  195 external= 631 binding=4197 UNRESOLVED=24746 (withdrawn=22590)  partition OK
express  calls=11252 | bound=  315 external=3320 binding= 421 UNRESOLVED= 7196 (withdrawn= 6609)  partition OK
```

Note for anyone re-deriving this: SQLite's `LIKE` stops at a NUL byte, so
`target_external LIKE '%'||char(0)||'%'` matches **every** row and silently reports 0 unresolved.
Use `instr(target_external, char(0)) > 0`. I hit that and it produced a clean-looking all-zero
table before I caught it.
