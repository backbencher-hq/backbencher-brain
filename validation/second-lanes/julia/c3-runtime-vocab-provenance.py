#!/usr/bin/env python3
"""Criterion 3 — provenance for `c3-runtime-vocab.json`.

Derives the runtime-name vocabulary from the UPSTREAM julia checkout at the corpus commit
(`git show <commit>:<path>`), never by hand. The C sources are not part of the staged corpus
(`.tmp-julia-stage` has `*.jl`/docs only); the upstream checkout is the lane's declared
reference and the commit recorded in the JSON is that reference's commit.

Rules, one per source family (the `rule` field on each entry):
  * base/boot.jl   : commented-out `struct`/`abstract type`/`primitive type`/`const NAME` lines
                     (`#abstract type Any <: Any end`, `#const nothing = Nothing()`) — the C
                     runtime implements these types/bindings, so no Julia file declares them.
  * src/builtins.c : `add_builtin("name", ...)` registrations in jl_init_primitives.
  * src/builtin_proto.h : `XX(cname, "julia-name")` rows of the JL_BUILTIN_FUNCTIONS list.
  * src/intrinsics.h    : `ADD_I(name, n)` / `ADD_HIDDEN(name, n)` / `ALIAS(name, ...)` rows.
  * src/jltypes.c  : `jl_new_datatype|abstracttype|primitivetype|module(... jl_symbol("name") ...)`
                     core types created in the C runtime (single-line and multiline forms).

Only a NAME spelled by one of those rules is admitted; a `jl_symbol("...")` inside a
parameter list (`"T"`, `"old"`, `"success"`, `"metrics_enabled"`) or a module symbol (`"Core"`)
is NOT a runtime type/function name and is not matched by the patterns.

USAGE: python3 validation/second-lanes/julia/c3-runtime-vocab-provenance.py \
         [--repo <julia-checkout>] [--commit <sha>] [--out <json>] [--check]
With --check, compare the derived entries against the committed JSON and exit 1 on any drift.
"""
import argparse, json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_REPO = "<corpus-root>/bb_tests/repositories/julia"
DEFAULT_COMMIT = "63912639992190c6f56ad13286f292186513ab19"
DEFAULT_OUT = os.path.join(HERE, "c3-runtime-vocab.json")


def show(repo, commit, path):
    r = subprocess.run(["git", "-C", repo, "show", f"{commit}:{path}"], capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(f"git show {commit}:{path} failed: {r.stderr[:200]}")
    return r.stdout.split("\n")


def derive(repo, commit):
    entries, seen = [], set()

    def add(name, source, f, line, snippet, rule):
        if name in seen:
            return
        seen.add(name)
        entries.append(dict(name=name, source=source, file=f, line=line,
                            snippet=snippet.strip()[:240], rule=rule))

    for i, l in enumerate(show(repo, commit, "base/boot.jl")):
        t = l.strip()
        if not t.startswith("#"):
            continue
        r = t.lstrip("#").strip()
        m = re.match(r"(mutable\s+struct|abstract\s+type|primitive\s+type|struct|const)\s+([A-Za-z_][A-Za-z0-9_!]*)(?=\s|\{|<|\(|=|$)", r)
        if m:
            add(m.group(2), "boot.jl-commented", "base/boot.jl", i + 1, l,
                "commented-out declaration in base/boot.jl (implemented in C)")
    for i, l in enumerate(show(repo, commit, "src/builtins.c")):
        m = re.match(r'add_builtin\("([^"]+)"', l.strip())
        if m:
            add(m.group(1), "builtins.c:add_builtin", "src/builtins.c", i + 1, l,
                'add_builtin("<name>") registration in jl_init_primitives')
    for i, l in enumerate(show(repo, commit, "src/builtin_proto.h")):
        m = re.match(r'XX\(\s*[A-Za-z_][A-Za-z0-9_]*\s*,\s*"([^"]+)"', l.strip())
        if m:
            add(m.group(1), "builtin_proto.h:JL_BUILTIN_FUNCTIONS", "src/builtin_proto.h", i + 1, l,
                'JL_BUILTIN_FUNCTIONS XX(cname,"julia-name") entry')
    for i, l in enumerate(show(repo, commit, "src/intrinsics.h")):
        m = re.match(r"(ADD_I|ADD_HIDDEN|ALIAS)\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,", l.strip())
        if m:
            add(m.group(2), "intrinsics.h:INTRINSICS", "src/intrinsics.h", i + 1, l,
                f"{m.group(1)}(name, nargs) intrinsic registration")
    lines = show(repo, commit, "src/jltypes.c")
    for i, l in enumerate(lines):
        for m in re.finditer(r'jl_new_(?:datatype|abstracttype|primitivetype|module)\(\s*\(?jl_value_t\*\)?\s*jl_symbol\("([^"]+)"\)', l):
            add(m.group(1), "jltypes.c:jl_new_*", "src/jltypes.c", i + 1, l,
                'jl_new_datatype/abstracttype/primitivetype(jl_symbol("<name>"), core, ...) core-type/name symbol')
    for i, l in enumerate(lines):
        if re.search(r"jl_new_(datatype|abstracttype|primitivetype|module)\($", l.strip()):
            nxt = lines[i + 1] if i + 1 < len(lines) else ""
            m = re.search(r'jl_symbol\("([^"]+)"\)', nxt)
            if m:
                add(m.group(1), "jltypes.c:jl_new_*", "src/jltypes.c", i + 2, nxt,
                    'jl_new_datatype/abstracttype/primitivetype(jl_symbol("<name>") multiline) core-type symbol')
    return dict(
        commit=commit,
        note=("C sources are NOT in the staged corpus (.tmp-julia-stage); provenance lines are "
              "extracted from the upstream checkout at the corpus commit by "
              "c3-runtime-vocab-provenance.py. Re-run it with --check to verify every entry."),
        entries=entries,
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=DEFAULT_REPO)
    ap.add_argument("--commit", default=DEFAULT_COMMIT)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    doc = derive(a.repo, a.commit)
    if a.check:
        cur = json.load(open(a.out, encoding="utf-8"))
        if cur.get("entries") == doc["entries"] and cur.get("commit") == doc["commit"]:
            print(f"OK {len(doc['entries'])} runtime entries reproduce from {a.commit}")
            return
        cur_names = {e["name"] for e in cur.get("entries", [])}
        new_names = {e["name"] for e in doc["entries"]}
        print(f"DRIFT: committed {len(cur_names)} vs derived {len(new_names)}")
        print("only committed:", sorted(cur_names - new_names))
        print("only derived:  ", sorted(new_names - cur_names))
        raise SystemExit(1)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=1)
        f.write("\n")
    print(f"wrote {a.out}: {len(doc['entries'])} entries from {a.commit}")


if __name__ == "__main__":
    main()
