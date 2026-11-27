# Proposal — widen the arbiter's manifest reader to every Cargo dependency section

**Lane:** rust · **Date:** 2026-11-27 · **Owner of the file:** Lead (the arbiter is Lead-owned;
`src/ast/real-rust-analyzer.ts`'s header forbids a lane editing `script/m14/**`)

## What is asked

`script/m14/manifest-reader.ts`'s Cargo branch reads exactly three sections:

```ts
if (sec) { inBlock = sec[1] === "dependencies" || sec[1] === "dev-dependencies" || sec[1] === "build-dependencies"; continue }
```

and `packageDependenciesByFile` (the evidence `verifyPackageScopeClaim` reads) is built from it. Cargo
declares dependencies in **five** more places that this misses:

| section | how common | why it matters |
| --- | --- | --- |
| `[target.'cfg(unix)'.dependencies]` (and any other `target.<cfg>.dependencies`) | every crate with a platform-specific dependency (`winapi`/`libc`/`windows-sys`) | the names are real dependencies of the crate, and a `use winapi::…` claim is TRUE and currently UNVERIFIABLE |
| `[workspace.dependencies]` | every modern workspace root | a member writes `flate2.workspace = true` under `[dependencies]`, so the KEY is already read there — but a crate that only reads the workspace root's manifest (or a `[workspace.dependencies]`-only member) misses it |
| `[dependencies.foo]` (a section, not a key) | less common; legal TOML/Cargo | the dependency is named by the SECTION, which the line reader never sees as a key |
| `[target.'cfg(…)'.dev-dependencies]` / `[…build-dependencies]` | rare | same class |
| `[patch.crates-io]`, `[replace]` | rare | a patched source is still a declared dependency |

## Why the lane cannot do this itself

The analyzer CAN read those sections — it has its own TOML reader (`rustManifestFacts`) and its own
proof of equality with the served grammar (`script/m14/rust-manifest-ast-verify.ts`, 746 manifests,
0 disagreements). **It must not**, and that is the claim mechanism working as designed: a claim is only
worth something when the arbiter's own evidence can confirm it. A claim citing a dependency the
arbiter's reader cannot see comes back `externalUnverified` — which is counted in `ext?` and **blocks a
PASS** — so emitting it would make the lane worse, not better. The measurement that would price this
change cannot exist until the reader is widened.

## The measurement that would price it

After widening, the arm to run is the one this pass already uses:

```
BB_CORPUS_ROOT=… bun script/m14/incoming-gate.ts rust rs 0
```

with the analyzer's `rustCargoDependencyNames` widened to the same section list
(`rustManifestFacts` already parses sections structurally, so the change is a one-line membership test
plus a verifier row). The expected movement is confined to `imports` unresolved (1,648 on the
2026-11-27 arm) and the `packageScope` claims of `calls`/`references`/`decorates`: a platform-specific
dependency is a minority of each crate's imports.

**The pre-registered falsifier:** any `extFAIL` (a claim the widened reader REFUTES) on the rows this
reaches refutes the widening, because a manifest that lists the dependency and an arbiter that still
refutes the claim is an inconsistency between two readers — and this lane's own verifier proves those
two readers agree over every tracked manifest.

## What this proposal is NOT

It is not a request to accept a lane-maintained vocabulary. The evidence stays the CHECKOUT's own
manifest; the change only makes the reader see the sections Cargo actually defines. A crate that does
not declare the dependency still cannot be claimed, and a manifest that does declare it still cannot
be refuted by a name the project happens to use.
