# TOP-15 LANE QUEUE — the ordered set that must be exhausted before the remaining 35

Owner's ordering rule (2026-12-07): **6 lanes run at a time. A lane leaves its slot ONLY when it
is TRULY done** — every applicable relationship type correctly resolved, or every avenue tried
and the residuals named with reasons. Only then does the next lane from this queue enter.
When the whole set is done, we declare the top-15 done and move to the remaining 35.

The owner named these as "mostly used by developers, liked by developers, and earn a lot". They
named 16; all 16 are in the set (nothing they named is demoted), and the set closes before any
other language.

| # | Language | Lane | Corpus | State |
|---|----------|------|--------|-------|
| 1 | TypeScript | lane-typescript | vue, vscode-complete | RUNNING |
| 2 | JavaScript | lane-javascript | moment, react, lodash, express | RUNNING |
| 3 | Python | lane-python | pygments+rich, flask, requests, sampleapp | RUNNING |
| 4 | Go | lane-go | consul (1,731 files) | RUNNING |
| 5 | Java | lane-java | guava (3,309 files) | RUNNING |
| 6 | C / C++ / C# | lane-c-family | redis, newtonsoft, guava | RUNNING |
| 7 | Rust | small-langs queue | ripgrep | queued |
| 8 | Kotlin | needs a lane | none indexed | queued |
| 9 | Swift | needs a lane | none indexed | queued |
| 10 | Ruby | small-langs queue | jekyll | queued |
| 11 | Dart | needs a lane | none indexed | queued |
| 12 | Elixir | needs a lane | none indexed | queued |
| 13 | Clojure | needs a lane | none indexed | queued |
| 14 | Solidity | needs a lane | none indexed | queued |
| 15 | Scala | small-langs queue | scalatra | queued |
| 16 | R | small-langs queue | ggplot2 | queued |

Wait — that is 16 slots for a set the owner calls "top 15". The owner named 16 languages and said
"i already named more than 15, anyway but these are truly most important". Decision: **the set is
the 16 they named**, because silently dropping one they named is worse than running one extra.
The remaining 35 begin only after all 16 are exhausted.

## The 35 remaining (explicitly NOT forgotten, only ordered second)
php, julia, bash, powershell, clean, haskell, f#, lua, yaml, markdown, makefile, zig, erlang,
html, css, scss, and the rest of the 50 implemented analyzers (graphql, groovy, hcl, json,
matlab, nim, objective-c, perl, protobuf, sql, svelte, toml, vba, vb, vue, xml, …).

Each language matters; the ordering exists so the most useful ones reach the market first.
