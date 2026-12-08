#!/usr/bin/env python3
"""DEAD PREDICATE SCAN — exported rules in a tree that nothing imports.

THE DEFECT CLASS THIS FINDS. `refuteGoBinding` in `src/ast/go-package-locality.ts` returned the
exact refutation a real defect needed, had a unit test proving it, was committed under a message
claiming it was wired — and was imported by NOTHING. The indexer's comment even asserted "the pure
decision logic lives in go-package-locality.ts so a gate can call it" while no gate called it. A
correct rule that is unreachable is indistinguishable from a rule that does not exist, except that
it looks safer.

WHY A GREP IS NOT ENOUGH. Four ways a naive text search lies in both directions:
  * A name mentioned in a COMMENT looks like a use. (`parallel-indexer.ts` names
    `go-package-locality.ts` in prose and never imports it — the exact false negative here.)
  * A name exported and used only INSIDE its own file looks dead but is not.
  * A module re-exported from a barrel file is reachable through the barrel, and the barrel is
    what importers name.
  * An import of a MODULE is not an import of every NAME in it — `import * as x` aside, a
    module can be imported for one function while another lies dead.

So this resolves per NAME: (1) collect the exported bindings per file, (2) strip comments and
strings from every file, (3) find real import statements and what they bind, (4) a name is LIVE if
any OTHER file imports it by name (directly or via `* as ns` + `ns.name`), or imports its module
and the module re-exports it. It is also LIVE if it is used inside its own file — but that is
reported separately, because "exported but only self-used" is a weaker form of the same problem.

USAGE  python3 dead-predicates.py --root src/ast [--json out.json] [--include-tests]
Read-only.
"""
import argparse, collections, json, os, re, sys

# Keywords followed by ( that are not calls; keeps self-use detection honest.
NOT_A_CALL = {
    "if", "for", "while", "switch", "catch", "return", "typeof", "function", "await",
    "new", "in", "of", "do", "else", "case", "throw", "delete", "void", "yield",
}


def strip_comments_and_strings(src: str) -> str:
    """Remove // and /* */ comments and string/template literals, preserving length roughly.

    Without this, a module named in prose looks like a dependency — the specific false negative
    that hid `go-package-locality.ts`.
    """
    out = []
    i, n = 0, len(src)
    mode = None  # None | 'line' | 'block' | 'single' | 'double' | 'template'
    while i < n:
        c = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if mode is None:
            if c == "/" and nxt == "/":
                mode = "line"; i += 2; continue
            if c == "/" and nxt == "*":
                mode = "block"; i += 2; continue
            if c == "'":
                mode = "single"; i += 1; out.append(" "); continue
            if c == '"':
                mode = "double"; i += 1; out.append(" "); continue
            if c == "`":
                mode = "template"; i += 1; out.append(" "); continue
            out.append(c); i += 1; continue
        if mode == "line":
            if c == "\n":
                mode = None; out.append(c)
            i += 1; continue
        if mode == "block":
            if c == "*" and nxt == "/":
                mode = None; i += 2
            else:
                i += 1
            continue
        # inside a string
        quote = {"single": "'", "double": '"', "template": "`"}[mode]
        if c == "\\":
            i += 2; continue
        if c == quote:
            mode = None
        i += 1
    return "".join(out)


EXPORT_FN = re.compile(
    r"^export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)", re.MULTILINE)
EXPORT_CONST_FN = re.compile(
    r"^export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?\(", re.MULTILINE)
EXPORT_CONST_ARROW = re.compile(
    r"^export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?\([^)]*\)\s*=>", re.MULTILINE)
EXPORT_CLASS = re.compile(r"^export\s+(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)", re.MULTILINE)
EXPORT_INTERFACE = re.compile(r"^export\s+interface\s+([A-Za-z_$][\w$]*)", re.MULTILINE)
EXPORT_TYPE = re.compile(r"^export\s+type\s+([A-Za-z_$][\w$]*)", re.MULTILINE)

# import { a, b as c } from "x"   |   import * as ns from "x"   |   import d from "x"
IMPORT_RE = re.compile(
    r"import\s+(?:type\s+)?(?:([\w$]+)\s*,\s*)?(?:\{([^}]*)\}|\*\s+as\s+([\w$]+)|([\w$]+))"
    r"\s+from\s+[\"']([^\"']+)[\"']", re.DOTALL)
REEXPORT_RE = re.compile(r"export\s+(?:\*|(?:type\s+)?\{[^}]*\})\s+from\s+[\"']([^\"']+)[\"']")

# DYNAMIC IMPORTS ARE IMPORTS. `return new (await import("./real-julia-analyzer")).RealJuliaAnalyzer()`
# is how ALL TEN language analyzers are registered in `engine.ts`, and a scanner that only reads
# static `import` statements reports every one of them as dead — measured: 10 of the 41 first-pass
# hits were live analyzers. The pattern is `import("spec")` optionally followed by `.Name`.
DYNAMIC_IMPORT_RE = re.compile(r"import\s*\(\s*[\"']([^\"']+)[\"']\s*\)\s*(?:\.\s*([A-Za-z_$][\w$]*))?")


def collect_exports(path: str):
    """Every exported binding in one file, with the kind so the report can say what it decides."""
    src = open(path, encoding="utf8", errors="replace").read()
    code = strip_comments_and_strings(src)
    found = {}
    for rx, kind in ((EXPORT_FN, "function"), (EXPORT_CONST_FN, "function"),
                     (EXPORT_CONST_ARROW, "function"), (EXPORT_CLASS, "class"),
                     (EXPORT_INTERFACE, "interface"), (EXPORT_TYPE, "type")):
        for m in rx.finditer(code):
            found.setdefault(m.group(1), kind)
    return found, code


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default="src/ast")
    ap.add_argument("--search", default="src:script")
    ap.add_argument("--json", default=None)
    ap.add_argument("--include-tests", action="store_true")
    a = ap.parse_args()

    roots = [r for r in a.search.split(":") if os.path.isdir(r)]
    all_files = []
    for r in roots:
        for dirpath, _dirnames, filenames in os.walk(r):
            for fn in filenames:
                if fn.endswith((".ts", ".tsx", ".mts")):
                    p = os.path.join(dirpath, fn)
                    all_files.append(p.replace(os.sep, "/"))

    # 1. exports in the target tree
    exports = collections.defaultdict(dict)   # file -> {name: kind}
    codes = {}
    for p in all_files:
        if not p.startswith(a.root.rstrip("/") + "/"):
            continue
        try:
            ex, code = collect_exports(p)
        except Exception:
            continue
        if ex:
            exports[p] = ex
        codes[p] = code
    # code for every file, needed to detect self-use and namespace access
    for p in all_files:
        if p in codes:
            continue
        try:
            codes[p] = strip_comments_and_strings(open(p, encoding="utf8", errors="replace").read())
        except Exception:
            codes[p] = ""

    # IMPORTS ARE PARSED FROM THE ORIGINAL SOURCE, NOT THE STRIPPED TEXT.
    # `strip_comments_and_strings` blanks every string literal — including the module specifier in
    # `from "./auto-refresh"` — so matching imports against stripped code silently finds NOTHING
    # and reports the whole tree as unimported. Measured: it produced false positives for
    # `maybeAutoRefresh` and `ArchitecturalHealthMonitor`, both of which are imported by
    # `src/mcp/tools/*`. The stripper exists to stop a module named in PROSE from looking like a
    # dependency; an `import ... from "x"` statement cannot be faked by prose, so it is read raw.
    raw_sources = {}
    for p in all_files:
        try:
            raw_sources[p] = open(p, encoding="utf8", errors="replace").read()
        except Exception:
            raw_sources[p] = ""

    def module_key(p):
        """The specifier another file would use: without extension, without /index."""
        q = re.sub(r"\.(ts|tsx|mts)$", "", p)
        return q

    def resolve(spec: str, from_file: str):
        """Resolve an import specifier to a file in `all_files`, crudely but safely."""
        if spec.startswith("."):
            base = os.path.normpath(os.path.join(os.path.dirname(from_file), spec)).replace(os.sep, "/")
        else:
            base = spec
        for cand in (base + ".ts", base + ".tsx", base + "/index.ts", base):
            if cand in codes:
                return cand
        return None

    # 2. who imports what
    named_importers = collections.defaultdict(set)   # (file,name) -> {importing files}
    ns_importers = collections.defaultdict(set)      # file -> {importing files that use ns.*}
    barrels = collections.defaultdict(set)           # file -> {files that re-export it}

    for p in all_files:
        imported_names = set()
        raw = raw_sources.get(p, "")
        for m in IMPORT_RE.finditer(raw):
            default_ns, named, star_ns, bare_default, spec = m.groups()
            target = resolve(spec, p)
            if target is None:
                continue
            if named:
                for part in named.split(","):
                    part = part.strip()
                    if not part:
                        continue
                    name = part.split(" as ")[0].strip()
                    if name.startswith("type "):
                        name = name[5:].strip()
                    if re.match(r"^[A-Za-z_$][\w$]*$", name):
                        named_importers[(target, name)].add(p)
            if star_ns:
                # `import * as ns from "x"` -> any `ns.<name>` in this file is a use of <name>
                for nm in re.finditer(
                        r"\b" + re.escape(star_ns) + r"\s*\.\s*([A-Za-z_$][\w$]*)", raw):
                    named_importers[(target, nm.group(1))].add(p)
            if bare_default:
                named_importers[(target, bare_default)].add(p)
        for m in REEXPORT_RE.finditer(raw):
            target = resolve(m.group(1), p)
            if target:
                barrels[target].add(p)
        for m in DYNAMIC_IMPORT_RE.finditer(raw):
            target = resolve(m.group(1), p)
            if target is None:
                continue
            if m.group(2):
                # `import("x").Name` names one binding; without a member it names the module and
                # every export of it becomes reachable through whatever the expression returns.
                named_importers[(target, m.group(2))].add(p)
            else:
                barrels[target].add(p)

    # 3. classify
    verdicts = []
    for path, ex in sorted(exports.items()):
        own = codes.get(path, "")
        # remove the declaration line itself before self-use testing
        for name, kind in ex.items():
            importers = set(named_importers.get((path, name), set()))
            importers.discard(path)
            via_barrel = {b for b in barrels.get(path, set())} if barrels.get(path) else set()
            # Self-use: any occurrence in the file beyond the export declaration.
            decl = re.search(r"^export[^\n]*\b" + re.escape(name) + r"\b", own, re.MULTILINE)
            rest = own.replace(decl.group(0), "", 1) if decl else own
            self_uses = len(re.findall(r"\b" + re.escape(name) + r"\b", rest))
            m = module_key(path)
            verdicts.append({
                "file": path,
                "name": name,
                "kind": kind,
                "importedBy": sorted(importers),
                "reexportedBy": sorted(via_barrel),
                "selfUses": self_uses,
                "publicApi": path.endswith("/index.ts") or "/index.ts" in path,
            })

    dead = [v for v in verdicts
            if not v["importedBy"] and not v["reexportedBy"] and not v["publicApi"]]
    dead_zero_self = [v for v in dead if v["selfUses"] == 0]
    dead_self_only = [v for v in dead if v["selfUses"] > 0]

    if a.json:
        with open(a.json, "w", encoding="utf8") as fh:
            json.dump({"summary": {
                "filesScanned": len(all_files),
                "targetFilesWithExports": len(exports),
                "exportedBindings": len(verdicts),
                "unimported": len(dead),
                "unimportedAndUnused": len(dead_zero_self),
                "unimportedButSelfUsed": len(dead_self_only),
            }, "unimportedAndUnused": dead_zero_self,
                "unimportedButSelfUsed": dead_self_only}, fh, indent=2)

    print(f"files scanned (search roots {roots}) : {len(all_files)}")
    print(f"files with exports in {a.root}       : {len(exports)}")
    print(f"exported bindings examined          : {len(verdicts)}")
    print()
    print(f"IMPORTED BY NOTHING, AND USED NOWHERE : {len(dead_zero_self)}")
    print(f"IMPORTED BY NOTHING, BUT SELF-USED   : {len(dead_self_only)}  (weaker: exported for no reason)")
    print()

    def emit(items, title):
        if not items:
            return
        print(f"=== {title} ===")
        byfile = collections.defaultdict(list)
        for v in items:
            byfile[v["file"]].append(v)
        for f in sorted(byfile):
            print(f"\n  {f}")
            for v in sorted(byfile[f], key=lambda x: x["name"]):
                print(f"      {v['kind']:10s} {v['name']}")
        print()

    emit(dead_zero_self, "EXPORTED, NEVER IMPORTED, NEVER USED — correct-but-unreachable")
    emit(dead_self_only, "EXPORTED, NEVER IMPORTED, only used inside its own file")
    return 0


if __name__ == "__main__":
    sys.exit(main())
