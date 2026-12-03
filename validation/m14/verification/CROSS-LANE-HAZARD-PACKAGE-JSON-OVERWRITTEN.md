# ⛔ CROSS-LANE HAZARD — `package.json` was OVERWRITTEN with another project's manifest, and it breaks every tsx entry point

**Found while running a differential and getting an error that had nothing to do with the code being measured.**

## What happened

`package.json` at the repo root — **32,271 bytes** — was replaced, **uncommitted**, with:

```json
{"name":"tree-sitter-scss","version":"1.0.0","main":"grammar.js","dependencies":{"tree-sitter-css":"file:../tree-sitter-css"}}
```

**127 bytes. A different package entirely** — the manifest of the `tree-sitter-scss` grammar, almost certainly
copied by a probe that wrote its output to `package.json` instead of a scratch path.

## Why it is fleet-critical

The repo's manifest carries **`"type": "module"`**. Replacing it removed that field, so every `.ts` entry point
loads as **CommonJS**, and the first top-level `await` in any transitively imported module becomes a hard
transform failure:

```
Error: Transform failed with 4 errors:
  script/m14/oracles/vue-contains.ts:649:42: ERROR: Top-level await is currently not supported
                                     with the "cjs" output format
```

**`script/m14/differential.ts` failed to load entirely** — so the correctness instrument for all four lanes was
dead, with an error naming `vue-contains.ts` and a cause in `package.json`. **A lane debugging that message would
chase the vue oracle, which was innocent.**

## The blast radius, measured

- **The differential could not run for ANY lane** — the only instrument that answers "are these edges right".
- `git status` showed `M package.json`, which is exactly the kind of change a lane skating past a file list
  ignores.
- **No lane reported it.** It was found only because a measurement I expected to succeed returned a transform
  error instead of a verdict line.

## What was done

**Restored from HEAD, not reconstructed:** `git show HEAD:package.json > package.json` → 32,271 bytes, valid
JSON, `name = @backbencher/brain`, `type = module`. Verified: the differential loads again.

**Deliberately NOT reverted wholesale:** only `package.json` was replaced. Every other working-tree change is a
lane's real work and was left untouched.

## The rule this is the third instance of

**A shared checkout turns every tool invocation into a concurrent-write hazard, and the failure surfaces
somewhere unrelated to the cause.** This campaign has now recorded three:

1. **A `git add` sweeping other lanes' files** into an unrelated commit.
2. **A stale instrument digest** naming an analyzer that was no longer on disk.
3. **`package.json` replaced by another project's manifest**, killing every entry point while naming a file that
   was innocent.

**The detector is the same each time: when a tool fails, check that the TOOL is itself intact before believing
the error.** A measurement that cannot load measures nothing, and its error message is evidence about the
environment, never about the subject.

**Recommended guard for whoever owns the harness:** a pre-flight in every `script/m14/*` entry point asserting
`JSON.parse(readFileSync("package.json")).name === "@backbencher/brain"`. One line, and it converts an
inscrutable transform error into a named environment fault.
