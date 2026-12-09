# Is "resolved" true? A source-level audit of bound Go relationships

`target_symbol_id IS NOT NULL` is the index's only definition of "resolved", and it counts a
binding chosen by NAME the same as one a language fact proves. This document records the first
pass that asks the other question — *is the bound target the thing the source line means* — and
what it found.

Instrument: `validation/go-lane/verify-resolved.py`.
Measurement: `validation/go-lane/results/resolved-audit-219.json`
(219-file consul subset, module `github.com/hashicorp/consul`, store built by the current Go
analyzer with the qualified-stdlib promotion and the store-side locality pass live).

## The receipt, because a join through `source_symbol_id` silently measures a minority

```
brain_relationship total        23,730
resolved (target_symbol_id set) 15,798
examined by this pass           15,798
source_symbol_id NULL, recovered from the row id rather than dropped:
    uses 3 · references 4 · contains 87
```

A `source_symbol_id IS NULL` row is package-scope or `global` work attributed to the FILE. The
row id still embeds the file path (`<project>:rel:file:<path>:<name>:<type>:<line>`), so those
rows are recovered, not excluded. An inner join on that column would have dropped 94 rows here
and their whole share of the population with them.

Dangling ids: 0 targets and 0 sources unreachable in `brain_symbol`, on every type.

## What the audit found (219-file draw)

| type | resolved | verified OK | WRONG | unverifiable |
|---|---:|---:|---:|---:|
| references | 3,634 | 3,447 | 150 | 37 |
| uses | 3,632 | 1,328 | 84 | 2,220 |
| contains | 3,350 | 3,350 | 0 | 0 |
| instantiates | 2,102 | 2,052 | 41 | 9 |
| calls | 1,660 | 1,486 | 0 | 174 |
| exports | 1,388 | 1,358 | 0 | 30 |
| mixes_in | 21 | 0 | 0 | 21 |
| implements | 9 | 0 | 0 | 9 |
| extends | 1 | 0 | 0 | 1 |
| overrides | 1 | 0 | 0 | 1 |
| **total** | **15,798** | **13,021** | **275** | **2,502** |

`mixes_in`/`implements`/`extends`/`overrides` are reported but labelled *unverifiable by this
pass* rather than folded into a number that would misdescribe them — their semantics differ
enough that borrowing the usage-site rule would produce a confident fiction.

## The WRONG population's shapes

Every bad binding is a **name collision**, not a leaf/link confusion: of 11,021 rows carrying a
dotted expression, **0** bind a target whose name differs from the leaf the source wrote. The
resolver picked the right *name* and the wrong *declaration*.

### Shape A — a stdlib-qualified reference bound to a project symbol (most severe)

The qualifier names an external package, so no project declaration can be what the line means.

```
api/api.go:209        ctx context.Context
                      bound to Context (method) in api/api.go:226   confidence 0.95
api/api.go:226        func (o *QueryOptions) Context() context.Context
                      bound to its own method Context                 confidence 1.00
api/api.go:650        ret := make(http.Header)
                      bound to Header (property) in api/agent.go:510 confidence 0.95
api/api.go:961        if _, ok := err.(net.Error); ok {
                      bound to Error (method) in api/api.go:107        confidence 0.95
```

`context.Context`, `http.Header` and `net.Error` are stdlib types. Each was bound to a
same-named project member at 0.95 confidence and counted as resolved.

### Shape B — a bare identifier bound outside its own package

Go resolves a bare identifier in the file block, then the package block, and never in another
package — so this binding is refuted by the language, not merely unproven.

```
api/acl_test.go:244   func prepTokenPolicies(t *testing.T, acl *ACL) ...
                      bound to ACL (property) in acl/policy.go:59     confidence 0.95
api/acl_test.go:378   config := Config{
                      bound to Config (struct) in acl/acl.go:21       confidence 0.80
```

For `api/agent_test.go:378` the locality pass **saw this row and declined it** — the target was
stamped `go-bare-callee-multiple-candidates-in-package` (8 same-named `Config` declarations in
package `api`) — and the row nonetheless kept its cross-package binding. A decline that leaves
the original binding standing is not a refusal; it is the wrong binding plus a note.

Measured on this store: **161 rows carry a decline stamp and are still bound**; 6 of them are
cross-package.

### Shape C — a member access bound to a package-level symbol

```
acl/policy.go:319     if err := p.PolicyRules.Validate(conf); err != nil {
                      bound to PolicyRules (struct) in acl/policy.go
```

`x.PolicyRules` denotes a member of `x`'s type; the bound target is a struct declared at
package level. Different declaration, same spelling.

## Deliberately NOT counted as correct, and not counted as wrong either

The strict bar in the brief leaves a large honest middle, and it is reported rather than hidden:

- **member access needing receiver typing** — `authz.ACLRead(entCtx)` where `authz` is a
  *parameter* of interface type `Authorizer`. Proving the target needs the parameter's type.
  2,220 `uses` rows; 174 `calls`; 28 `references`.
- **only-callee mentions on line** — the `uses` row's line names the target only as a callee;
  the `calls` pass owns that edge.
- **line imprecise, name elsewhere in the declaration** — a `const (...)` group mentions the type
  on the group's first line while the row points at a later member. Correct binding, imprecise
  line; named separately so it can never inflate WRONG.

## Falsification

The checker was shown able to fail. Six rows — one each of `calls`, `references`, `uses`,
`instantiates`, `contains`, `exports` — were rebound to a symbol whose name appears on none of
their lines (`ZzSeededImpostor`). Result: `+1` WRONG on exactly those six types, the flagged row
set identical to the seeded set, **zero collateral** on the four untouched types.

A verifier that cannot fail is not evidence; this one fails exactly where it is broken.

## What this does not cover

`exports` is verified by the declaration-line rule (1,358 of 1,388). The remaining types'
semantics are named as uncovered rather than assumed. The 1,731-file full-corpus store in
`/tmp/bb-go-lane` predates every fix from 21:24 onward and its numbers are a pre-fix snapshot,
not a current measurement; a fresh at-scale run is in progress.

Nothing here has been fixed. This is the measurement the fixes should be argued from.
