# Does the new full-index dotted pass touch erlang? NO — measured, not assumed

`7e2f39587` calls `resolveDottedTargets` at the end of `resolveImportLane`, so every full index now runs it. That
pass selects rows whose `target_external` contains a **dot OR a colon** — and erlang's remote-call spelling is
`module:function/arity`, so this lane looked exposed. It is not.

## The exposure looked real

```
erlang symbols whose qualified_name contains ':'        5,213   (e.g. "rebar_env:create_env/1")
unbound colon-shaped targets                             14,301
  ... whose target matches a symbol qualified_name EXACTLY  6,126
```

6,126 rows had an exact `qualified_name` match available, so a naive reading is that the new pass would bind them
and change erlang's certified numbers.

## A/B on a store copy says otherwise

```
dotted: {"scanned":14592,"resolved":0,"byStage":{"suffix":0,"uniqueLeaf":0,"rankedLeaf":0}}
bound BEFORE: 18,962 -> AFTER: 18,962   (delta 0)
```

**Scanned 14,592, resolved 0.** The pass sees the colon rows and binds none of them.

## Why — and it is structural, not incidental

Every binding stage of the pass gates on a **dot**:

```
:1590   WHERE instr(suffix, '.') > 0 GROUP BY suffix
:1609     AND instr(brain_relationship.target_external, '.') > 0
:1622     AND instr(brain_relationship.target_external, '.') > 0
```

The colon is only in the **selection** predicate (`:1566`), where it is harmless: a colon-only target is admitted
to the scanned set and then excluded by every stage that could bind it. So erlang remote calls are *scanned and
never resolved* — which is why the delta is exactly zero.

**Conclusion: erlang's certified 7/7 is unaffected by `7e2f39587`** — with no re-index needed for this question,
because the pass provably cannot bind a target it has no stage for. This is a stronger result than the read-only
regression sweep, which could only show that a stale store's numbers were stable.
