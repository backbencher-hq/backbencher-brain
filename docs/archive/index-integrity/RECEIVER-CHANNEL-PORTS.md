# UNIT 5 — THE RECEIVER CHANNEL: EXACTLY WHAT EACH LANE MUST CHANGE

The `super.X()` refusal and the `Foo.bar()` rebind both need one thing: **the receiver the source
wrote**. Without it no guard can decide anything, because "the target's owner differs from the
receiver" is the whole predicate. This names the exact analyzer change per lane. I implement none of
them.

Order is **kotlin → scala → groovy**, and the ordering is by how much already exists, not by size.

---

## KOTLIN — the channel is COMPUTED and then THROWN AWAY. One-line fix.

`real-kotlin-analyzer.ts:4409` `buildKotlinCallExpression(node)` already returns the **full
receiver-inclusive path** — it recurses into `navigation_expression` and returns e.g. `"super.foo"` or
`"Strings.lenientFormat"`. The analyzer then discards the receiver:

```ts
// :765-767
const callExpr = this.buildKotlinCallExpression(n)
const targetName = callExpr
const leaf = targetName.split(".").pop() || targetName     // <-- receiver dropped here
```

and at `:800-812` publishes only `target: leaf` with

```ts
metadata: { kotlinSpecific: true, ...(importClaimEnabled && !isQualified ? { kotlinBareCallee: true } : {}) }
```

**`callExpr` is never written to metadata.** The only place `callExpression` reaches a row is the
constructor-delegation branch at `:851`.

### The change

Add the callee path to the emitted metadata beside `kotlinSpecific`, in the `Calls` branch at
`:800-812` — the same field java uses, so the guards are portable:

```diff
                 metadata: {
                   kotlinSpecific: true,
+                  // The RECEIVER-INCLUSIVE callee path (`super.foo`, `Foo.bar`, `list.add`).
+                  // The guard set needs the receiver to decide ownership; the leaf alone
+                  // cannot say whether the target belongs to the calling class.
+                  callExpression: targetName,
                   ...(importClaimEnabled && !isQualified ? { kotlinBareCallee: true } : {}),
                 },
```

`targetName` is already in scope. **This is one line**, and it unlocks both ports:

| guard | population waiting on the channel |
| --- | --: |
| `super.` refusal (owner is the calling class) | **295** measured |
| `Foo.bar()` rebind | **not yet measurable** — needs the channel to count |

Reporting the population as "not yet measurable" is deliberate: I will not quote a number for a
measurement the store cannot currently support.

**Second, smaller change for `super` specifically.** Kotlin has a dedicated `super_expression` node
(probed: `call_expression > navigation_expression > super_expression`). A lane can therefore make the
`super` case *structural* rather than textual: set `metadata.hasSuperReceiver = true` when the
`navigation_expression`'s first named child is `super_expression`. That is strictly better than
parsing `"super."` off a string, and it is Kotlin's own node type rather than a convention.

---

## SCALA — the channel does not exist, and the grammar makes it easy

`real-scala-analyzer.ts` records **no receiver at all** (grep for `importedFrom`/`staticImport*`
returns nothing; the store confirms 2 `importedFrom` rows across 14,051).

The grammar gives the shape directly (probed):

```
call_expression :: "super.foo()"
  field_expression :: "super.foo"
    identifier :: "super"
    identifier :: "foo"
  arguments :: "()"
```

### The change

In the `call_expression` branch, walk to the `field_expression` child, read its two identifiers, and
emit `metadata.callExpression = "<recv>.<member>"` on the `Calls` row — mirroring java's
`metadata.javaCallExpression`.

**One Scala-specific hazard that must be handled in the same change.** `super` is a reserved word but
the grammar parses it as an ordinary `identifier` — I verified `class A { val super = 1 }` produces a
normal `val_definition` with `identifier :: "super"` and **no ERROR node**. So the grammar will not
protect a receiver test; the lane must test `node.type === "identifier" && node.text === "super"`
explicitly and comment that it is a reserved-word test, not a name match.

Scala also has a construct java does not: `implicit` conversions and `self`-type annotations. A
`self` name is NOT `this` and NOT `super` — it is a user-chosen alias (`trait X { self: Y => … }`).
Do not map a self-type identifier onto `this`; it names a different type.

| guard | population waiting |
| --- | --: |
| `super.` refusal | **40** measured (`super.` sites: 46) |

---

## GROOVY — the channel is deliberately absent, and the reason must be revisited

`real-groovy-analyzer.ts:81` states it as a design rule:

> `self`/`super` receivers are NOT recorded. The enclosing type is already the edge's `source`, so
> claiming it as the owner would make the row a self-reference.

**That refusal is correct for OWNERSHIP and wrong for THIS guard.** The rule exists to stop the
analyzer claiming a *variable* name (`urlMappingsHolder`) as a *type* owner. But `super` is neither —
it is a keyword denoting the parent, and the guard needs it precisely to prove the target is **not**
the calling class. Recording `metadata.callExpression = "super.foo"` does not claim an owner; it
records what the source wrote.

### The change

Two parts, and the first is the one that needs care:

1. **Keep refusal #1 for `self` and for variable receivers.** Do not weaken it.
2. **Add a narrow exception for `super` only**: when the receiver is the literal keyword `super`,
   record `metadata.callExpression = "super.<member>"` on the `Calls` row. The `super` token is a
   `method_invocation` child; the grammar exposes it (probed: `super.foo()` parses with `super` as a
   named child of the invocation).

| guard | population waiting |
| --- | --: |
| `super.` refusal | **unknown** — no groovy store was measured |

Groovy's `implements`/`extends` mix and its dynamic dispatch mean the population cannot be assumed
from the other two lanes; it must be measured on a groovy corpus before anyone quotes a number.

---

## WHAT NOT TO CHANGE, IN ANY OF THE THREE

- **Do not record `self`/`this` receivers to "complete" the channel.** The java lane measured that
  `this.foo()` legitimately names the caller's own class — 136 of 160 same-owner bindings were
  correct. A guard keyed on "owner equals caller" must see `super` only.
- **Do not widen a wildcard import into a precedence claim.** Same caution as the static-import
  hand-off: `import a.b._` and `import a.b.*` do not say "this name comes from here".
- **Do not record a chained receiver (`a.b.cmd()`) as a single owner.** Groovy's refusal #2 already
  says this: attributing the HEAD's type to the wrong receiver is worse than an unresolved row.

## SUMMARY

| lane | what to add | where | unlocks |
| --- | --- | --- | --: |
| **kotlin** | `callExpression: targetName` (already computed) | `real-kotlin-analyzer.ts:800-812` | **295** `super` rows |
| kotlin | optional: `hasSuperReceiver` from `super_expression` | same branch | structural, not textual |
| **scala** | new `callExpression` from `field_expression` | `call_expression` branch | **40** `super` rows |
| scala | reserved-word test for `super`, not a name match | in that branch | correctness |
| **groovy** | narrow `super`-only exception to refusal #1 | `method_invocation` branch | **unmeasured** |
