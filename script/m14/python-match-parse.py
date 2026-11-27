#!/usr/bin/env python3
"""
PYTHON MATCH PARSE FIDELITY (PY-D38) — does the pinned grammar parse every `match` CPython sees?

WHY THIS FILE EXISTS. `match ["go", "north"]:` followed by a case body that starts with a CALL
does not parse as a `match_statement` on `wasm/tree-sitter-python.wasm`: the parser reads
`match[...]` as a SUBSCRIPT and the whole statement becomes an ANNOTATED ASSIGNMENT holding the
`case` clause as a slice, so there is no `match_statement` node at all. The loss is not cosmetic —
every case body inside that statement is invisible to the analyzer, so its calls, uses, references
and the binders PY-D37 reads are all gone, with no parse error to notice it by (`hasError` is
false on the tree).

It is DECLARED as a grammar boundary rather than patched, because patching it means rebuilding
`wasm/tree-sitter-python.wasm` from a grammar whose sources are not in this repository, and the
population does not reach it: measured over the whole admitted corpus, CPython sees 81 `match`
nodes in 42 files and the tree holds 81 `match_statement` nodes, with subject kinds
Name/Attribute/Call/Dict/Subscript/ListComp/NamedExpr and NO list or tuple display.

THIS INSTRUMENT IS THE EXIT CONDITION. The day a corpus file uses a display subject with a
call-shaped case body, the two counts diverge, this exits 1, and the naming is done: the grammar
must then be patched (or the parser upgraded) rather than the boundary re-stated.

Usage:
    python3 script/m14/python-match-parse.py [--corpus DIR] [--json]

Exit: 0 when every Match node in the source has a `match_statement` in the tree (or when the
corpus holds none), 1 when a loss appears, 2 on an environment failure.
"""
import ast
import json
import os
import subprocess
import sys
import warnings

# A corpus file with a `\s` inside a str literal raises SyntaxWarning from `ast.parse` and the
# warning is about THAT file, not about this instrument; the population is large enough that the
# noise buries the report.
warnings.simplefilter("ignore", SyntaxWarning)

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_CORPUS = "/home/ishaq2321/bb_tests/repositories"
SKIP = {".git", "node_modules", "__pycache__", ".venv", "venv", ".tox", "build", "dist"}
SIZE_CAP = 1024 * 1024

TREE_ARM = r'''
import * as fs from "node:fs"
import * as path from "node:path"
const ROOT = %(repo)s
const engine: any = await import(path.join(ROOT, "src/ast/engine.ts"))
const listPath = process.argv[2]
const files: string[] = JSON.parse(fs.readFileSync(listPath, "utf8"))
const out: Record<string, number> = {}
for (const f of files) {
  const src = fs.readFileSync(f, "utf8")
  const tree = (await engine.ASTEngine.parseTree("/tmp/bb-match-arm.py", src)).tree
  let n = 0
  const scan = (node: any): void => {
    if (node.type === "match_statement") n++
    for (let i = 0; i < node.namedChildCount; i++) scan(node.namedChild(i))
  }
  scan(tree.rootNode)
  out[f] = n
}
console.log(JSON.stringify(out))
'''


def main() -> int:
    args = sys.argv[1:]
    corpus = DEFAULT_CORPUS
    if "--corpus" in args:
        corpus = args[args.index("--corpus") + 1]
    as_json = "--json" in args
    if not os.path.isdir(corpus):
        print(f"no corpus at {corpus} — pass --corpus DIR", file=sys.stderr)
        return 2

    files = []
    for dirpath, dirnames, filenames in os.walk(corpus):
        dirnames[:] = [d for d in dirnames if d not in SKIP]
        for fn in filenames:
            if not fn.endswith(".py"):
                continue
            p = os.path.join(dirpath, fn)
            try:
                if os.path.getsize(p) > SIZE_CAP:
                    continue
                src = open(p, encoding="utf-8", errors="ignore").read()
                tree = ast.parse(src)
            except (OSError, SyntaxError, ValueError):
                continue
            matches = [n for n in ast.walk(tree) if isinstance(n, ast.Match)]
            if not matches:
                continue
            files.append({
                "path": os.path.relpath(p, corpus),
                "abs": p,
                "matches": len(matches),
                "subjects": sorted({type(m.subject).__name__ for m in matches}),
            })

    if not files:
        print(json.dumps({"corpus": corpus, "filesWithMatch": 0}))
        return 0

    probe = os.path.join("/tmp", "bb-match-parse-arm.mts")
    open(probe, "w").write(TREE_ARM % {"repo": json.dumps(REPO)})
    listfile = os.path.join("/tmp", "bb-match-parse-files.json")
    open(listfile, "w").write(json.dumps([f["abs"] for f in files]))
    res = subprocess.run(["bun", "run", probe, listfile], capture_output=True, text=True, cwd=REPO)
    if res.returncode != 0:
        print(f"the tree arm failed:\n{res.stderr[-1200:]}", file=sys.stderr)
        return 2
    trees = json.loads(res.stdout.strip().split("\n")[-1])

    lost = []
    for f in files:
        got = trees.get(f["abs"])
        if got != f["matches"]:
            lost.append({"file": f["path"], "cpython": f["matches"], "tree": got, "subjects": f["subjects"]})

    report = {
        "corpus": corpus,
        "filesWithMatch": len(files),
        "cpythonMatchNodes": sum(f["matches"] for f in files),
        "treeMatchStatements": sum(trees.values()),
        "filesShort": len(lost),
        "lost": lost[:25],
        "subjectKinds": sorted({k for f in files for k in f["subjects"]}),
    }
    if as_json:
        print(json.dumps(report, indent=1))
    else:
        print(f"match parse fidelity — corpus {corpus}")
        print(f"  CPython Match nodes  : {report['cpythonMatchNodes']} in {report['filesWithMatch']} file(s)")
        print(f"  tree match_statement : {report['treeMatchStatements']}")
        print(f"  subject kinds seen   : {', '.join(report['subjectKinds']) or '—'}")
        if lost:
            print(f"  LOSS in {len(lost)} file(s):")
            for row in lost[:25]:
                print(f"    {row['file']}  cpython={row['cpython']} tree={row['tree']}  subjects={','.join(row['subjects'])}")
        print()
        print("PASS — every `match` CPython parses is a `match_statement` in the tree" if not lost else
              "FAIL — the pinned grammar drops a `match` statement; PY-D38's boundary is now a real loss")
    return 0 if not lost else 1


if __name__ == "__main__":
    sys.exit(main())
