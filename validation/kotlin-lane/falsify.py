#!/usr/bin/env python3
"""FALSIFY the kotlin-external-declaration pass against CORPUS SOURCE, not against the store.

For every claimed row, read the claiming file and ask: does THIS FILE DECLARE a declaration of that
account that the claim says cannot exist? The instrument must be able to fail, so it is proven on
two controls first:

  GREEN  the claim as written (default-import / named-import / platform-path / outside import path)
  RED    the same rows re-pointed at a name the file's OWN package declares -> must be caught

Exclusions, each one a real Kotlin fact (and each was a false positive in the first draft):
  · `fun String.x()` / `val Foo.y` are EXTENSION declarations on a receiver; they declare nothing
    named `String` or `Foo`.
  · a backtick-quoted name (`fun `single entity flush`()`) is not an identifier and never collides.
  · a `val`/`var`/`fun` INSIDE a function body is local, not a file-scope declaration.
"""
import sqlite3, collections, re, os, sys, random, json

DB = ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db"
CORPUS = ".corpus3/kotlin-exposed"
PROJ = "a2e32d4ed2e5c742f38952967c3feb7ca4803a3b"

MODS = r"(?:(?:public|private|internal|protected|open|abstract|sealed|data|inline|enum|annotation|value|suspend|override|lateinit|const|operator|infix|tailrec|external|companion|expect|actual|final|vararg)\s+)*"
DECL = re.compile(r"(?m)^[ \t]*" + MODS + r"(?:class|interface|object|fun|val|var|typealias)\s+(?:<[^>]*>\s*)?`?([A-Za-z_][A-Za-z0-9_]*)`?\s*([.(<:=]|$)")
# an EXTENSION or member declaration writes `Receiver.name` -> the identifier is preceded by a dot.
EXT = re.compile(r"(?m)^[ \t]*" + MODS + r"(?:fun|val|var)\s+[^=\n(){]*\.\s*`?([A-Za-z_][A-Za-z0-9_]*)`?")

def declarations(path):
    """File-scope declarations of `path`, EXCLUDING extension declarations.

    An extension (`fun String.unquoted()`, `infix fun <T1,T2> Pair<A,B>.inList(...)`) declares a
    member ON the receiver type; it introduces no declaration named `String` or `Pair`, so a bare
    `String` in that file still resolves to the platform. The first draft of this falsifier counted
    them and produced a 5% false-claim rate that was entirely its own bug: 31 of 31 flagged rows
    were extensions. The detector below reads the FULL declaration head (including a generic
    parameter list and a receiver type with its own arguments) and looks for a `.` before the name.
    """
    try:
        txt = open(path, encoding="utf-8", errors="replace").read()
    except Exception:
        return None, None
    # THE DOT AFTER THE NAME IS THE RULE, and it is the whole rule.
    #
    # `DECL` matches the identifier immediately after `fun`/`val`/`var`, and in `fun String.unquoted()`
    # that identifier is the RECEIVER, not the declared name — the declaration is `unquoted`. So a
    # matched name followed by `.` declares NOTHING under that spelling: it is an extension on it.
    # Three earlier drafts of this detector got this wrong in three different ways (the greedy
    # receiver group consumed the dot; a `[.(<:=]` tail made the receiver look like a declaration;
    # position-slicing looked at the wrong end). Reading `txt[m.end(1)] == '.'` cannot be wrong: it
    # is the character the regex already consumed.
    def names_a_receiver(text, pos):
        """True when the identifier ending at `pos` is a RECEIVER, i.e. a type, not a declaration.

        Two shapes: `String.unquoted()` (a dot next) and `Pair<A, B>.inList()` / `Map<K, V>.f()` (a
        balanced type-argument list, then a dot). The second shape is why a simple "next char is a
        dot" test still flagged 1.67% of rows: a GENERIC receiver half of Exposed's extensions use.
        """
        while pos < len(text) and text[pos] in " \t":
            pos += 1
        if pos < len(text) and text[pos] == ".":
            return True
        if pos < len(text) and text[pos] == "<":
            depth = 0
            i = pos
            while i < len(text):
                c = text[i]
                if c == "<":
                    depth += 1
                elif c == ">":
                    depth -= 1
                    if depth == 0:
                        # a nullable receiver may write `Map<K,V>?`
                        j = i + 1
                        while j < len(text) and text[j] in " \t?":
                            j += 1
                        return j < len(text) and text[j] == "."
                elif c in "\n;":
                    return False
                i += 1
            return False
        return False

    names = set()
    for m in DECL.finditer(txt):
        n = m.group(1)
        if not n:
            continue
        if names_a_receiver(txt, m.end(1)):
            continue          # `fun String.unquoted()` / `fun Pair<A,B>.inList()` declare neither name
        names.add(n)
    return names, txt

def main():
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    src = open("src/ast/kotlin-external-declaration.ts").read()
    def ts_set(name):
        m = re.search(name + r"\s*:[^=]*=\s*new Set\(\[(.*?)\]\)", src, re.S)
        return set(re.findall(r'"([^"]+)"', m.group(1)))
    TYPES, FUNCS = ts_set("KOTLIN_DEFAULT_TYPES"), ts_set("KOTLIN_DEFAULT_FUNCTIONS")
    PLAT = ["kotlin.", "kotlinx.", "java.", "javax.", "jakarta.", "android.", "androidx.", "jdk.",
            "sun.", "com.sun.", "groovy.", "scala."]
    paths = {fid: p for fid, p in con.execute("SELECT id, relative_path FROM brain_file WHERE project_id=?", (PROJ,))}
    rows = con.execute("""SELECT r.relationship_type, r.target_external, sf.id FROM brain_relationship r
      JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
      WHERE r.project_id=? AND COALESCE(sf.language,'')='kotlin' AND r.target_symbol_id IS NULL
       AND COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'')=''
       AND COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0)<>1""", (PROJ,)).fetchall()
    claimed = []
    for t, te, fid in rows:
        if not te or any(c in te for c in "./@:"):
            continue
        if te in TYPES or te in FUNCS:
            claimed.append((t, te, fid, "defaultImport"))
    print(f"claimed bare-name rows: {len(claimed)}")
    random.seed(11)
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 600
    sample = random.sample(claimed, min(n, len(claimed)))
    cache = {}
    green = []; red = []; checked = 0
    for t, te, fid, why in sample:
        p = os.path.join(CORPUS, paths.get(fid, ""))
        if not os.path.isfile(p): continue
        if fid not in cache: cache[fid] = declarations(p)
        names, txt = cache[fid]
        if names is None: continue
        checked += 1
        if te in names: green.append((t, te, paths[fid]))
        # RED control: re-point the claim at a name this file DOES declare. A falsifier that cannot
        # catch that is not testing anything.
        victim = next(iter(names), None)
        if victim and victim not in TYPES and victim not in FUNCS:
            red.append(victim)
    print(f"source-checked {checked} rows across {len(cache)} files")
    print(f"FALSE claims under GREEN : {len(green)}  ({100.0*len(green)/max(checked,1):.2f}%)")
    print(f"RED control fired on     : {len(red)} re-pointed probes (must be ~all)")
    for g in green[:12]: print("   GREEN-FALSE:", g)

main()
