#!/usr/bin/env python3
"""
MUTANT HARNESS for the python `implements` rule.

Two properties this has and a shell loop does not:

  1. It VERIFIES each mutation actually changed the file before running the suite, and
     reports `NOT APPLIED` as a failure in its own right. Three mutants in the first pass
     of this work reported "0 failing fixtures" - and two of them had never been applied at
     all, because a shell single-quoted `python3 -c` does not interpret `\\n` and the
     multi-line pattern simply never matched. Reading "0 failing" as "mutant survived" is
     the wrong conclusion in the same way as reading it as "mutant caught": both are
     statements about a mutation that may not exist.

  2. It classifies the outcome. A mutant that fails a fixture is CAUGHT. One that passes is
     a SURVIVOR, and the honesty contract says a surviving mutant fails the suite rather
     than the mutant. One whose change is provably a no-op is EQUIVALENT and must be
     reported as such - an equivalent mutant is a fact about the code (a redundant guard),
     not a fact about the tests.

Usage:  python3 script/m14/python-implements-mutants.py [--verbose]
"""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / "src" / "ast" / "real-python-analyzer.ts"
# ROUND 18 — a mutant may live in another file, and the fixture suite cannot see every file it
# mutates: the store's row model is in the INDEXER, and every python fixture reads the analyzer's
# return value. `target` names the file to mutate and `checker` names the gate that can see it.
INDEXER = ROOT / "src" / "ast" / "parallel-indexer.ts"
ORACLE = ROOT / "script" / "m14" / "oracles" / "python-truth.ts"
TARGETS = {"analyzer": TARGET, "indexer": INDEXER, "oracle": ORACLE}
PIN = ROOT / "validation" / "m14" / "fixtures" / "python" / "import-bound-name-seam.mts"

MUTANTS = [
    {
        "id": "implements/branch-disabled",
        "what": "the whole `implements` route disabled - re-opens the GAP the workstream measured",
        "old": """          const ifaceKind = ctx.interfaceBindings
            ? this.interfaceBaseKind(arg, ctx.interfaceBindings, node.startPosition.row + 1)
            : null""",
        "new": "          const ifaceKind: any = null",
        "expect": "CAUGHT",
    },
    {
        "id": "implements/double-label",
        "what": "an interface base emits BOTH implements and extends - one syntactic fact, two rows",
        "old": """          this.pushRel(ctx, className, baseLeaf, ifaceKind
            ? ASTEngine.RelationshipType.Implements
            : ASTEngine.RelationshipType.Extends, 1.0, {""",
        "new": """          this.pushRel(ctx, className, baseLeaf, ASTEngine.RelationshipType.Extends, 1.0, {
            /* MUTANT */
          })
          if (ifaceKind) this.pushRel(ctx, className, baseLeaf, ASTEngine.RelationshipType.Implements, 1.0, {""",
        "expect": "CAUGHT",
    },
    {
        "id": "implements/spelling-proof",
        "what": "the proof keys on the NAME instead of the binding - fabricates on every user class called ABC/Protocol",
        "old": "  private pythonMarkerKindForBase(base: PyBaseRef, atLine: number, ib: InterfaceBindings): string | null {",
        "new": """  private pythonMarkerKindForBase(base: PyBaseRef, atLine: number, ib: InterfaceBindings): string | null {
    if (base.leaf === "ABC" || base.leaf === "ABCMeta" || base.leaf === "Protocol") return "abc"  // MUTANT: keys on the NAME""",
        "expect": "CAUGHT",
    },
    {
        "id": "implements/bare-route-on-dotted",
        "what": "PY-26 reverted: the bare-name proof fires on a DOTTED base, so `vendor.Protocol` is relabelled as the stdlib's",
        "old": '    if (base.dotted) {',
        "new": '    if (base.dotted && false) {',
        "expect": "CAUGHT",
    },
    {
        "id": "implements/dotted-root-unproven",
        "what": "a dotted spelling proves itself with no root-import condition",
        "old": "      if (!ib.importRoots.has(root)) return null",
        "new": "      if (false) return null",
        "expect": "CAUGHT",
    },
    {
        "id": "implements/register-no-proof",
        "what": "`.register(Y)` emits without a proven receiver - the 492-homonym fabrication",
        "old": "            if (kind) {",
        "new": "            if (true) {",
        "expect": "CAUGHT",
    },
    {
        "id": "implements/generic-accepted",
        "what": "typing.Generic treated as an interface - 291 base occurrences, a type-parameter marker",
        "old": '            if (importedLeaf === "Protocol") {',
        "new": '            if (importedLeaf === "Protocol" || importedLeaf === "Generic") {',
        "expect": "CAUGHT",
    },
    {
        "id": "implements/alias-reads-bound-name",
        "what": "an aliased import tests the BOUND name instead of the IMPORTED one - `from abc import ABC as BaseABC` stops proving",
        "old": '          const importedLeaf = imported.slice(imported.lastIndexOf(".") + 1)',
        "new": "          const importedLeaf = bound",
        "expect": "CAUGHT",
    },
    {
        "id": "implements/typing-extensions-dropped",
        "what": "typing_extensions stops proving Protocol - pydantic writes it in 21 of its base lists",
        "old": '          } else if (mod === "typing" || mod === "typing_extensions") {',
        "new": '          } else if (mod === "typing") {',
        "expect": "CAUGHT",
    },
    {
        "id": "implements/collections-abc-narrowed",
        "what": "collections.abc bases stop proving - the stdlib interface catalogue, 24 proven bases in this corpus",
        "old": '          } else if (mod === "collections.abc") {',
        "new": '          } else if (mod === "__never__") {',
        "expect": "CAUGHT",
    },
    {
        "id": "implements/r7-qualification-removed",
        "what": "the R7 endpoint qualification removed - the 7 placeholder-literal edges return",
        "old": "        this.pushRel(ctx, owner, qualifyReservedEndpoint(s.name, owner), ASTEngine.RelationshipType.Contains, 1.0, {}, s.range?.startLine)",
        "new": "        this.pushRel(ctx, owner, s.name, ASTEngine.RelationshipType.Contains, 1.0, {}, s.range?.startLine)",
        "expect": "CAUGHT",
    },
    {
        "id": "implements/r7-qualification-indiscriminate",
        "what": "the R7 endpoint qualification applied to EVERY member - the fabrication direction",
        "old": """function qualifyReservedEndpoint(name: string, owner: string): string {
  return RESERVED_ENDPOINT_NAMES.has(name) ? `${owner}.${name}` : name
}""",
        "new": """function qualifyReservedEndpoint(name: string, owner: string): string {
  return owner ? `${owner}.${name}` : name
}""",
        "expect": "CAUGHT",
    },
    {
        "id": "owner/deep-chain-widened",
        "what": "the owner boundary widened to ANY `self.`-rooted chain - `self.store.save` would be labelled with the ENCLOSING class and the store would bind it to a method of the wrong class",
        "old": """    const receiverName = dotIdx > 0 && fullCallee.indexOf(".", dotIdx + 1) === -1
      ? fullCallee.slice(0, dotIdx)
      : undefined""",
        "new": """    const receiverName = dotIdx > 0
      ? fullCallee.slice(0, dotIdx)
      : undefined""",
        "expect": "CAUGHT",
    },
    {
        "id": "owner/spelling-only",
        "what": "the owner keyed on the parameter SPELLING alone, inventing one where no class encloses (`def free(self)` at module scope names no class)",
        "old": """    if (!enclosingClass || !receiverName) return undefined
    return receiverName === "self" || receiverName === "cls" ? enclosingClass : undefined""",
        "new": """    if (!receiverName) return undefined
    return receiverName === "self" || receiverName === "cls" ? (enclosingClass ?? "self") : undefined""",
        "expect": "CAUGHT",
    },
    {
        "id": "owner/uses-owner-dropped",
        "what": "the owner dropped from `uses` member reads - the READ half of the channel, so `self.host` stops naming the class it belongs to",
        "old": """              ...(ownerInfo ? { owner: ownerInfo.owner, ownerEvidence: ownerInfo.evidence }
                : ownField ? { owner: ownField.owner, ownerEvidence: ownField.evidence }
                : superRead ? { owner: superRead.owner, ownerEvidence: superRead.evidence } : {}),""",
        "new": """              /* MUTANT owner/uses-owner-dropped */""",
        "expect": "CAUGHT",
    },
    {
        "id": "references/keyword-argument-name-is-not-a-type",
        "what": "round 6 reverted - the annotation walk descends into a validator CALL and publishes its keyword-argument NAMES as type references (`-> min_length`, `-> strict`), the fabrication the verdict named",
        "old": """      if (n.type === "keyword_argument") {
        const v = n.childForFieldName("value")
        if (v) collectTypeNodes(v, out)
        return
      }""",
        "new": """      /* MUTANT: keyword_argument recursed fully, so its NAME is published as a type */""",
        "expect": "CAUGHT",
    },
    {
        "id": "local-callee/axis-removed",
        "what": "the local-callee axis removed - a callee bound in an enclosing function falls back to bare-name-callee, re-opening the 4,837-edge hole round 7 closed",
        "old": """      : this.isLocalCalleeName(calleeLeaf, fullCallee, ctx.functionLocals)
        ? "local-callee"
        : "bare-name-callee"
    // The relation-level OWNER CHANNEL""",
        "new": """      : "bare-name-callee"
    // The relation-level OWNER CHANNEL""",
        "expect": "CAUGHT",
    },
    {
        "id": "local-callee/global-not-subtracted",
        "what": "a `global`-declared name is NOT subtracted - a write to a name that lives in another scope reads as a function-local binding, the over-claim direction",
        "old": """      for (const r of rebinds) names.delete(r)
""",
        "new": """      // MUTANT: rebinds are not subtracted, so a global statement reads as a local binding
""",
        "expect": "CAUGHT",
    },
    {
        "id": "local-callee/nested-body-leaks",
        "what": "the collector walks INTO a nested function's body, so that function's locals leak into the outer scope - a name bound only in `inner` reads as local to `outer`",
        "old": """        if (t === "function_definition" || t === "class_definition") {
          const nm = this.findChildByType(n, "identifier")
          if (nm?.text) names.add(nm.text)
          continue // its BODY is its own scope; only its name binds here
        }""",
        "new": """        if (t === "function_definition" || t === "class_definition") {
          const nm = this.findChildByType(n, "identifier")
          if (nm?.text) names.add(nm.text)
          // MUTANT: no `continue` - the nested BODY is walked and its locals leak outward
        }""",
        "expect": "CAUGHT",
    },
    {
        "id": "import-alias/namespace-alias-dropped",
        "what": "`import X as Y` stops publishing the bound name - every `t.Callable` / `t.Protocol` route returns to reading as a name bound by nothing",
        "old": """          ...(alias ? { importedAs: alias } : {}),
""",
        "new": """          // MUTANT: the namespace alias is not published
""",
        "expect": "CAUGHT",
    },
    {
        "id": "import-alias/from-item-binding-lost",
        "what": "`from X import Z as W` stops publishing the bound name - the second shape, whose binding was lost one layer deeper still",
        "old": """            ...(item.bound ? { importedAs: item.bound } : {}),
""",
        "new": """            // MUTANT: the from-import item binding is not published
""",
        "expect": "CAUGHT",
    },
    {
        "id": "import-alias/invented-for-plain",
        "what": "the bound name is invented for an UN-aliased import - a key that merely repeats the imported name, the direction that turns a fact into noise",
        "old": """          ...(alias ? { importedAs: alias } : {}),
""",
        "new": """          ...(alias ? { importedAs: alias } : { importedAs: moduleName }),
""",
        "expect": "CAUGHT",
    },
    {
        "id": "reference-binding/axis-removed",
        "what": "the local-binding axis removed from `references` - a type-holding name bound in the enclosing function falls back to the position code, and the 246-edge residual round 8 priced returns to UNEXPLAINED",
        "old": "          const bindingReason = this.dynamicTypeBindingReason(tn, t, functionLocals)\n",
        "new": "          const bindingReason = undefined // MUTANT: the binding is not read\n",
        "expect": "CAUGHT",
    },
    {
        "id": "reference-binding/claimed-for-everything",
        "what": "the OVER-claim direction - every reference is declared a local binding, so a module-level type at an isinstance position is labelled dynamic too and the code stops distinguishing anything",
        "old": "  private dynamicTypeBindingReason(leaf: Node | null | undefined, name: string, locals: Map<string, Set<string>>): string | undefined {\n    if (!leaf || !name) return undefined\n",
        "new": "  private dynamicTypeBindingReason(leaf: Node | null | undefined, name: string, locals: Map<string, Set<string>>): string | undefined {\n    if (!leaf || !name) return undefined\n    return \"local-binding-target\" // MUTANT: labelled unconditionally\n",
        "expect": "CAUGHT",
    },
    {
        "id": "extends/dynamic-base-stated-as-a-class",
        "what": "the base axis reverted - `class Row(dump_cls)` publishes an unqualified extends edge for a base whose class only exists at runtime",
        "old": "            ...(!ifaceKind && baseBindingReason ? { reasonCode: baseBindingReason } : {}),\n",
        "new": "            // MUTANT: a dynamic base is not stated\n",
        "expect": "CAUGHT",
    },
    {
        "id": "inline-type-parameter/not-read",
        "what": "PEP-695 type parameters are no longer read - `def f[T]` falls back to the position code, re-opening the 52-edge residual",
        "old": "      if (cur.type === \"function_definition\" || cur.type === \"class_definition\") {\n        if (this.typeParameterNames(cur).has(name)) return \"inline-type-parameter\"\n      }\n",
        "new": "      // MUTANT: the type-parameter clause is not read\n",
        "expect": "CAUGHT",
    },
    {
        "id": "inline-type-parameter/bound-read-as-the-name",
        "what": "the clause is read from the WRONG end - `def f[W: int]` yields the BOUND (`int`) instead of the parameter (`W`), so the name goes unstated and a constraint is published as a reference",
        "old": "    if (n.type === \"identifier\") return n.text\n    for (let i = 0; i < n.namedChildCount; i++) {\n      const c = n.namedChild(i)\n      if (!c) continue\n      const found = this.firstIdentifier(c)\n      if (found !== undefined) return found\n    }\n    return undefined\n",
        "new": "    if (n.type === \"identifier\") return n.text\n    for (let i = n.namedChildCount - 1; i >= 0; i--) {\n      const c = n.namedChild(i)\n      if (!c) continue\n      const found = this.firstIdentifier(c)\n      if (found !== undefined) return found\n    }\n    return undefined\n",
        "expect": "CAUGHT",
    },
    {
        "id": "parser-error/type-clause-claims-again",
        "what": "PY-D17 reverted - a type clause the parser flagged is walked again, so `def f(d: double[:], o: Optional[double[:]])` publishes `references f -> o`, a PARAMETER claimed to be a type",
        "old": "      if ((n as any).hasError === true) return\n      if (n.type === \"identifier\") {\n",
        "new": "      // MUTANT: a parser-flagged clause is trusted again\n      if (n.type === \"identifier\") {\n",
        "expect": "CAUGHT",
    },
    {
        "id": "parser-error/no-clause-is-trusted",
        "what": "the OVER-correction direction - NO declared type is published at all, so the clean clauses that must keep `Optional`/`list`/`Mapping`/`dict`/`double` go silent and the fix stops distinguishing a malformed clause from an ordinary one",
        "old": "      if ((n as any).hasError === true) return\n      if (n.type === \"identifier\") {\n",
        "new": "      if ((n as any).hasError === true) return\n      return // MUTANT: every clause refused\n      if (n.type === \"identifier\") {\n",
        "expect": "CAUGHT",
    },
    {
        "id": "parser-error/call-in-error-region",
        "what": "the CALL side reverted - a call whose subtree the parser flagged publishes a callee again, which is how an ASN.1 document named `.py` produced `calls BitStr -> SIZE`",
        "old": "    if ((node as any).hasError === true) return\n    for (let anc = node.parent; anc; anc = anc.parent) {\n      if (anc.type === \"ERROR\" || (anc as any).isMissing === true) return\n    }\n",
        "new": "    // MUTANT: a call inside a parser-flagged region is published\n",
        "expect": "CAUGHT",
    },
    {
        "id": "round10/global-write-symbol-disabled",
        "what": 'PY-D18 disabled: `global X` + a creating write no longer publishes the module-scope binding, so the priced 98 rows stay unresolved',
        "old": '    this.publishGlobalWriteBindings(rootNode, ctx)',
        "new": '    // MUTANT round10: disabled',
        "expect": "CAUGHT",
    },
    {
        "id": "round10/creation-needs-no-value",
        "what": "the creating write accepts a VALUELESS annotation (`X: T`), which binds nothing in CPython — the price script's overcount, re-opened",
        "old": '            if (!n.childForFieldName("right")) break',
        "new": '            // MUTANT round10: valueless annotations count as creating',
        "expect": "CAUGHT",
    },
    {
        "id": "round10/nested-body-inherits-globals",
        "what": "a nested function's body is read as part of its parent, so an outer `global` + an inner write becomes a pair CPython never makes",
        "old": '        if (t === "function_definition" || t === "class_definition") continue\n        if (t === "lambda" || t === "list_comprehension" || t === "set_comprehension" ||',
        "new": '        if (t === "lambda" || t === "list_comprehension" || t === "set_comprehension" ||',
        "expect": "CAUGHT",
    },
    {
        "id": "round10/module-scope-dedupe-dropped",
        "what": 'the dedupe against module-scope declarations is removed, so a name already bound at module level (and one bound by an import) gets a SECOND declaration',
        "old": '      if (bound.has(name)) continue',
        "new": '      // MUTANT round10: dedupe dropped',
        "expect": "CAUGHT",
    },
    {
        "id": "round10/as-binding-reads-old-fields",
        "what": "round 7's dead reads restored: `with_item.alias` / `except_clause.name`, which are null on every node this grammar produces",
        "old": '            addTargets(this.asBindingTarget(n), names)',
        "new": '            addTargets(n.childForFieldName("alias"), names)  // MUTANT round10: the old dead read',
        "expect": "CAUGHT",
    },
    {
        "id": "round10/star-import-fact-dropped",
        "what": "PY-D19's surface fact dropped: `from M import *` stops saying `starImport`, so the verdict can no longer tell it from `import M`",
        "old": '            ...(item.name === "*" ? { starImport: true } : {}),',
        "new": '            // MUTANT round10: star fact dropped',
        "expect": "CAUGHT",
    },
    # ------------------------------------------------------------------ round 11 (PY-D21 / PY-D22)
    {
        "id": "round11/multi-target-targets-disabled",
        "what": "round 10's gate restored: a non-identifier target publishes NOTHING, so every multi-target assignment binds no name again (the 12-row corpus blast returns)",
        "old": '    const targetNodes = left.type === "identifier" ? [left] : this.patternTargetNodes(left)',
        "new": '    const targetNodes = left.type === "identifier" ? [left] : []',
        "expect": "CAUGHT",
    },
    {
        "id": "round11/splat-target-dropped",
        "what": "the round-11 walker literal removed: `a, *rest = f()` descends the pattern and silently drops the SPLAT element, which is the defect the literal was added to fix",
        "old": '          t.type === "as_pattern_target" || t.type === "list_splat_pattern" ||',
        "new": '          t.type === "as_pattern_target" ||',
        "expect": "CAUGHT",
    },
    {
        "id": "round11/multi-target-form-fact-dropped",
        "what": "the provenance fact dropped from the symbol metadata, so nothing on the published symbol says WHICH spelling bound it",
        "old": '      metadata: { pythonSpecific: true, isModuleVariable: true, ...this.multiTargetForm(left) },',
        "new": '      metadata: { pythonSpecific: true, isModuleVariable: true },',
        "expect": "CAUGHT",
    },
    {
        "id": "round11/comprehension-scope-check-dropped",
        "what": "PY-D22's CALLEE check removed, so a call to a comprehension's own `for` target is attributed to the project again",
        "old": '      } else if (this.scopeOwnBindings(cur).has(name)) {\n        return true\n      }',
        "new": '      }',
        "expect": "CAUGHT",
    },
    {
        "id": "round11/reference-scope-check-dropped",
        "what": "PY-D22's REFERENCE check removed — the same fact read by the annotation emitter, which is 1 of the 12 priced corpus rows and would otherwise drift independently of the call side",
        "old": '      } else if (this.scopeOwnBindings(cur).has(name)) {\n        // PY-D22 (round 11) — a comprehension\'s `for` target and a lambda\'s parameter are bindings',
        "new": '      } else if (cur.type === "no_such_scope_node") {\n        // PY-D22 (round 11) — a comprehension\'s `for` target and a lambda\'s parameter are bindings',
        "expect": "CAUGHT",
    },
    {
        "id": "round11/lambda-scope-check-dropped",
        "what": "the LAMBDA half of PY-D22 removed: a lambda's parameters live under `lambda_parameters`, a spelling different from a `def`'s, and dropping the case reads a parameter call as a project-wide name",
        "old": '      case "lambda": {\n        const params = scope.childForFieldName("parameters")\n        if (params) this.addParameterNames(params, out)\n        return out\n      }',
        "new": '      case "lambda": {\n        return out\n      }',
        "expect": "CAUGHT",
    },
    {
        "id": "round11/first-clause-only",
        "what": "only the FIRST `for` clause of a comprehension is read, so a target of a later clause (`for k, v in ... for v2 in (k, v)`) binds nothing",
        "old": '          if (c?.type !== "for_in_clause") continue',
        "new": '          if (c?.type !== "for_in_clause") continue\n          if (out.size > 0) continue  // MUTANT round11: only the first clause is read',
        "expect": "CAUGHT",
    },
    {
        "id": "round11/comprehension-locals-cheap-fix",
        "what": "THE CHEAP WRONG FIX pinned: comprehension targets are added to the ENCLOSING FUNCTION's local set instead of the comprehension's own scope, so a read of the same name AFTER the comprehension is excused as a local",
        "old": '          continue // its BODY is its own scope; only its name binds here\n        }\n        if (t === "lambda" || t === "list_comprehension" || t === "set_comprehension" ||\n            t === "dictionary_comprehension" || t === "generator_expression") continue',
        "new": '          continue // its BODY is its own scope; only its name binds here\n        }\n        if (t === "lambda" || t === "list_comprehension" || t === "set_comprehension" ||\n            t === "dictionary_comprehension" || t === "generator_expression") {\n          for (let i = 0; i < n.namedChildCount; i++) {\n            const cc = n.namedChild(i)\n            if (cc?.type === "for_in_clause") addTargets(cc.childForFieldName("left"), names)\n          }\n          continue\n        }',
        "expect": "CAUGHT",
    },
    {
        "id": "round12/module-binder-walk-disabled",
        "what": "PY-D23's publication disabled: a module-scope `for`/`with as`/`except as` binding is a name again with no declaration behind it (the wagtail `mixin` row returns)",
        "old": '    this.publishScopeBinderBindings(rootNode, ctx)',
        "new": '    // MUTANT: module/class binder publication disabled',
        "expect": "CAUGHT",
    },
    {
        "id": "round12/with-except-binder-dropped",
        "what": "the `with … as` and `except … as` halves of PY-D23 dropped while the `for` half stays - the shape a fix that only reads the statement it was reported on would have",
        "old": '''          case "with_item": {
            this.collectBinderNames(this.asBindingTarget(n), "with", currentClass, pending)
            break
          }
          case "except_clause": {
            this.collectBinderNames(this.asBindingTarget(n), "except", currentClass, pending)
            break
          }''',
        "new": '''          case "with_item":
          case "except_clause": {
            break // MUTANT: the with/except as-bindings dropped
          }''',
        "expect": "CAUGHT",
    },
    {
        "id": "round12/member-read-rule-dropped",
        "what": "PY-D24's rule disabled: an isinstance type argument written as a member read is published as a declaration-like name again (the 3 corpus rows return to UNEXPLAINED)",
        "old": '    if (leaf.parent?.type === "attribute") {',
        "new": '    if (false && leaf.parent?.type === "attribute") {',
        "expect": "CAUGHT",
    },
    {
        "id": "round13/class-binder-per-name-dedupe-restored",
        "what": "THE ROUND-12 SHAPE restored for the class half: class-body binders deduped on `(class, name)` again, so a second `for x in …:` in one class body publishes no member at that line and its `contains` edge disappears (the fixture's `x equals 2` and the L49 row are the falsifiers; the corpus row this fixes is `AnsibleUnwantedChecker -> method @L157`)",
        "old": '''      if (p.className === null) {
        if (seenModuleNames.has(p.name)) continue
        seenModuleNames.add(p.name)
      }''',
        "new": '''      // MUTANT: per-NAME dedupe for every scope (the round-12 shape)
      if (seenModuleNames.has(p.name)) continue
      seenModuleNames.add(p.name)''',
        "expect": "CAUGHT",
    },
    {
        "id": "round12/member-read-receiver-guard-dropped",
        "what": "THE OVER-FIRING VERSION, pinned: the last-named-child guard removed, so the RECEIVER leaf (`field` inside `field.related_model`) takes `member-read` although the file binds it as a local - the exact defect the probe caught before the rule shipped",
        "old": '      if (!lastNamed || lastNamed.startIndex !== leaf.startIndex || lastNamed.endIndex !== leaf.endIndex) {',
        "new": '      if (false) {',
        "expect": "CAUGHT",
    },
    # ---------------------------------------------------------------- round 17 (PY-D13 store half)
    {
        "id": "round17/item-bindings-publication-dropped",
        "what": "THE PRE-ROUND-17 STATE restored for the ROW the store reads: the from-import stops publishing its per-item binding, so `ImportInfo.itemBindings` is absent again and `brain_import.imported_as` goes back to NULL for every `from X import Z as W` (the edge keeps its `metadata.importedAs`, which is the round-7 half, so this is the exact asymmetry PY-D13 recorded). Caught by `python/import-alias-is-published-as-a-binding`'s `expectImports` rows, which pin the array itself - the mutant battery does not run the standalone seam pin (`import-bound-name-seam.mts`), so without those rows this publication would have had no falsifier in the suite.",
        "old": '        importRow.itemBindings = boundItems.map((it) => ({ name: it.name, as: it.bound as string }))',
        "new": '        void boundItems // MUTANT (round 17): the per-item binding publication dropped',
        "expect": "CAUGHT",
    },
    # ---------------------------------------------------------------- round 14 (PY-D28)
    {
        "id": "round14/getattr-provision-clause-disabled",
        "what": "PY-D28 disabled at its call site: a module-level `__getattr__`'s spelled provisions are published as nothing again, so the module's own `exports` edge has no declaration to resolve against — the state the verdict reported as `tree_sitter_clean/__init__.py -> HIGHLIGHTS_QUERY` and `-> TAGS_QUERY`, both UNEXPLAINED",
        "old": '        this.collectModuleGetattrProvisions(n, pending)',
        "new": '        void n // MUTANT round14: module-level __getattr__ provisions not read',
        "expect": "CAUGHT",
    },
    {
        "id": "round14/getattr-class-gate-dropped",
        "what": "the `currentClass === null` half of the gate removed, so a CLASS-body `__getattr__` (an instance protocol) has its body read as module provisions and its compared name published as a module Variable",
        "old": '      if (n.type === "function_definition" && currentClass === null) {',
        "new": '      if (n.type === "function_definition") { // MUTANT round14: the class gate dropped',
        "expect": "CAUGHT",
    },
    {
        "id": "round14/getattr-function-name-gate-dropped",
        "what": "the `__getattr__` NAME gate removed: any module-level function whose body compares a parameter against string literals is read as a provision, so `__getattr__unrelated`'s `READ_BY_THE_WRONG_FUNCTION` becomes a declaration",
        "old": '    if (!nameNode || nameNode.text !== "__getattr__") return',
        "new": '    if (!nameNode) return // MUTANT round14: any function\'s literals read as provisions',
        "expect": "CAUGHT",
    },
    {
        "id": "round14/getattr-annotated-parameter-refused",
        "what": "THE FIRST BUG THIS ROUND FIXED, restored: the parameter is read raw, so an annotated `def __getattr__(attr: str)` has type `typed_parameter` and the whole function is refused — 6 of the 26 corpus files annotate their parameter, and `_text.py` does (it names 4 of the 14 priced names)",
        "old": '''    const param =
      raw && (raw.type === "typed_parameter" || raw.type === "default_parameter" || raw.type === "typed_default_parameter")
        ? (raw.childForFieldName("name") ?? raw.namedChild(0))
        : raw''',
        "new": '    const param = raw // MUTANT round14: the annotated spelling refused (the pre-probe state)',
        "expect": "CAUGHT",
    },
    {
        "id": "round14/getattr-parameter-hardcoded-to-name",
        "what": "THE FIRST PRICE'S SPELLING, pinned: the comparison's left side is required to be the literal word `name` rather than the function's OWN parameter name, so `_text.py` (`importable_name`) and any file that names its parameter differently publishes nothing — 18 of the 26 corpus files name theirs something else",
        "old": '    if (!param || param.type !== "identifier") return',
        "new": '    if (!param || param.type !== "identifier" || param.text !== "name") return // MUTANT round14: the hardcoded spelling',
        "expect": "CAUGHT",
    },
    {
        "id": "round14/getattr-set-spelling-refused",
        "what": "the SET spelling refused again (`attr in {\"C_EARLY\", \"C_LATE\"}`), which is what `ansible/module_utils/_text.py` writes — 3 of the 14 priced names publish nothing, all in that one `elif`",
        "old": '              right.type === "tuple" || right.type === "list" || right.type === "set" ? right : null',
        "new": '              right.type === "tuple" || right.type === "list" ? right : null // MUTANT round14: the set spelling refused',
        "expect": "CAUGHT",
    },
    {
        "id": "round14/getattr-inverted-guard-dropped",
        "what": "THE DENY-LIST PUBLISHED: the inverted-guard skip removed, so `if attr in (\"NOT_PROVIDED\",): raise AttributeError` — a statement of what the module REFUSES — publishes `NOT_PROVIDED` as an export of a module that raises on it",
        "old": '          if (!inverted) {',
        "new": '          if (inverted || !inverted) { // MUTANT round14: the inverted guard dropped',
        "expect": "CAUGHT",
    },
    {
        "id": "round14/getattr-non-identifier-literal-published",
        "what": "the identifier test on the literal removed, so `attr == \"not-a-name\"` publishes a symbol whose name is not a python identifier and which no reader can resolve",
        "old": '      return isPyIdentifier(value) ? value : null',
        "new": '      return value // MUTANT round14: a non-identifier literal becomes a declaration',
        "expect": "CAUGHT",
    },
    {
        "id": "round14/getattr-module-half-per-site",
        "what": "the module half made PER SITE like the class half, so a file that provides one name at two comparison sites publishes TWO module Variables of the same name — the module half's per-NAME rule (round 12) is the measured half of that asymmetry",
        "old": '''      if (p.className === null) {
        if (seenModuleNames.has(p.name)) continue
        seenModuleNames.add(p.name)
      }''',
        "new": '      // MUTANT round14: the module half publishes per site',
        "expect": "CAUGHT",
    },
    # ---------------------------------------------------------------- round 15 (PY-D31 narrowed)
    {
        "id": "round15/guard-reads-file-wide-import-channel",
        "what": "THE ROUND-14 STATE restored: the publication guard consults the FILE-WIDE import channel again, so a name a FUNCTION-LOCAL import binds blocks a module-scope publication — the declared asymmetry PY-D31 recorded, and 2 of the 14 priced provision names corpus-wide (`cython/Cython/Build/__init__.py`'s `build_ext`, `_text.py`'s `codecs`). Caught by the fixture's `SHADOWED_BY_LOCAL_IMPORT` row, whose count goes 1 -> 0",
        "old": '''      const r = im.range as any
      const line: number | null = typeof r?.startLine === "number" ? r.startLine
        : typeof r?.start?.line === "number" ? r.start.line : null
      if (line !== null && !moduleScopeImportLines.has(line)) continue''',
        "new": '      // MUTANT round15: the file-wide import channel (the pre-narrowing read)',
        "expect": "CAUGHT",
    },
    {
        "id": "round15/guard-ignores-import-channel-entirely",
        "what": "THE OVER-CORRECTION, pinned: the channel check dropped instead of SCOPED, so a name the file imports at MODULE scope is published as a second declaration of the same spelling in the same scope — the ambiguity the guard exists to prevent. Caught by the fixture's `path` forbid row (bound by `from os import path as MODULE_SCOPED_IMPORT`)",
        "old": '      if (line !== null && !moduleScopeImportLines.has(line)) continue',
        "new": '      // MUTANT round15: the import channel not consulted at all',
        "expect": "CAUGHT",
    },
    {
        "id": "round18/row-id-per-statement-restored",
        "what": "THE ROUND-17 STATE restored in the store: the row id is `module:line` again, so every item but the LAST of a multi-item statement is overwritten by the next one (3,000 of 11,903 projected rows on a 2,000-file corpus sample). Checked by the SEAM PIN, not by fixtures: the row model lives in the indexer and no fixture indexes anything — this is the mutant that would have been reported SURVIVED by a harness that only knows one checker",
        "target": "indexer",
        "checker": "seam-pin",
        "old": '''             const importIdBase = `${fileId}:import:${moduleName}:${impLine}`
             const importIdSeqN = (importIdSeq.get(importIdBase) ?? 0) + 1
             importIdSeq.set(importIdBase, importIdSeqN)
             const importId = importIdSeqN === 1 ? importIdBase : `${importIdBase}:${importIdSeqN}`''',
        "new": '             const importId = `${fileId}:import:${moduleName}:${impLine}`  // MUTANT round18',
        "expect": "CAUGHT",
    },
    {
        "id": "round18/module-item-skipped-by-text-restored",
        "what": "the item loop skips the module BY TEXT again, so any ITEM that spells the module name is dropped from `items` and from the edge list — `from datetime import UTC, datetime` publishes `UTC` alone and `from clock import clock` publishes nothing (158 priced items; caught by `python/import-surface-is-a-set`'s `datetime` row edge and its `clock:clock` edge)",
        "old": '          if (moduleNodeId === undefined || c.id !== moduleNodeId) {',
        "new": '          if (c.text !== moduleName) {',
        "expect": "CAUGHT",
    },
    {
        "id": "round18/future-import-dispatch-dropped",
        "what": "`future_import_statement` dropped from the walk's dispatch, so `from __future__ import annotations` publishes no row and no edge again (1,286 statements / 1,298 items over the python population; caught by `python/import-surface-is-a-set`'s `__future__` row and edge)",
        "old": '''        case "import_statement":
        case "import_from_statement":
        // ROUND 18: tree-sitter-python gives `from __future__ import x` a node type of its own, so a
        // dispatch that lists only the two above leaves the file's own `__future__` dependency
        // unwalked — no row, no edge. See `extractImport` for the measurement and for what is
        // deliberately NOT changed for this shape (it binds no name).
        case "future_import_statement": {''',
        "new": '''        case "import_statement":
        case "import_from_statement": {''',
        "expect": "CAUGHT",
    },
    # ── ROUND 20 — the `case`-pattern binder rule (PY-D37) and the four refusals that make it
    # honest. Every one is a rule the fixture `python/case-pattern-binds-a-scope-name` states in
    # its own rows, and each mutant restores exactly the state those rows forbid.
    {
        "id": "round20/case-pattern-binder-walk-disabled",
        "what": "the `case_clause` dispatch dropped from the binder walk, so a `match` in a module or class body publishes NO capture again — `direction` has no declaration and `C.px` does not exist, which is the state round 12 left the lane in (0 corpus sites, so the fixture is the whole population)",
        "old": """            for (let i = 0; i < n.namedChildCount; i++) {
              const c = n.namedChild(i)
              if (c && c.type === "case_pattern") this.collectCasePatternBinderNames(c, currentClass, pending)
            }""",
        "new": "            /* MUTANT round20: the case-pattern binder walk is disabled */",
        "expect": "CAUGHT",
    },
    {
        "id": "round20/case-pattern-attribute-captured",
        "what": "an ATTRIBUTE pattern (`case Color.RED:`) treated as a capture, so the class and the attribute are published as members of a class they never belong to — the fabrication direction a blanket `every identifier under the pattern` walk makes",
        "old": """        case "dotted_name": {
          if (n.namedChildCount === 1) push(n.namedChild(0))
          return
        }""",
        "new": """        case "dotted_name": {
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c) push(c)
          }
          return
        }""",
        "expect": "CAUGHT",
    },
    {
        "id": "round20/case-pattern-class-head-captured",
        "what": "a CLASS pattern's head published as a binding (`case Point(px, y=py):` -> member `Point`), which puts the matched class on the class's own surface",
        "old": """        case "class_pattern": {
          for (let i = 1; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c) walk(c)
          }
          return
        }""",
        "new": """        case "class_pattern": {
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c) walk(c)
          }
          return
        }""",
        "expect": "CAUGHT",
    },
    {
        "id": "round20/case-pattern-keyword-label-captured",
        "what": "a keyword pattern's LABEL published as the binding (`y=py` -> member `y` instead of `py`) — the label is the parameter name the pattern matches against, not a name the pattern binds",
        "old": """        case "keyword_pattern": {
          const v = n.namedChild(n.namedChildCount - 1)
          if (v) walk(v)
          return
        }""",
        "new": """        case "keyword_pattern": {
          const first = n.namedChild(0)
          if (first) push(first)
          return
        }""",
        "expect": "CAUGHT",
    },
    # ── ROUND 19 (final review, 2026-11-27) — the super-owner channel, the narrowed dunder rule,
    # the CPython-verified enum member rule, and the class-HEADER binding scope. Each one is a rule
    # this round added, and each mutant restores exactly the state the fixture beside it forbids.
    {
        "id": "round19/dunder-callee-filter-restored",
        "what": "the BLANKET dunder filter restored (`__x__` callees dropped before any owner is known), so `super().__init__()` and every other explicit magic-method call loses its edge again — 2,198 corpus sites, 1,322 of them `__init__`",
        "old": """    if (isDunderTarget) {
      const proven = superInfo !== undefined ||
        (ownerInfo !== undefined && ownerInfo.evidence === \"self\" &&
          ctx.classDeclaresMember?.(ctx.currentClassKey, targetName) === true)
      if (!proven) return
    }""",
        "new": '    if (isDunderTarget) return  // MUTANT round19',
        "expect": "CAUGHT",
    },
    {
        "id": "round19/super-owner-dropped",
        "what": "the `super()` OWNER withdrawn — `metadata.owner` is no longer published for a `super().member` row, so the target is a bare method name every class in the project declares and the store cannot bind it (the row `super-method-owner` exists for)",
        "old": '        : superInfo ? { owner: superInfo.owner, ownerEvidence: superInfo.evidence } : {}),',
        "new": '        : {}),  // MUTANT round19',
        "expect": "CAUGHT",
    },
    {
        "id": "round19/super-chain-shallow",
        "what": "the `super()` chain walk made SHALLOW — only a DIRECT base that declares the member can be named, so `Leaf.__init__` (whose base `Mid` declares `__init__` further up) loses its owner and `super().__init__()` in a three-level hierarchy stops resolving",
        "old": """        if (d.methods.has(member)) return d.name
        const up = declaring(d, member, seen)
        if (up) return up""",
        "new": """        if (d.methods.has(member)) return d.name  // MUTANT round19: no chain walk""",
        "expect": "CAUGHT",
    },
    {
        "id": "round19/super-qualified-base-walked",
        "what": "the QUALIFIED-BASE refusal dropped from the `super()` chain walk, so `class External(unittest.TestCase)` with `super().setUp()` is given the owner `TestCase` — a class in ANOTHER MODULE whose members this file never read, and a spelling a local namesake can steal",
        "old": """      for (const b of from.bases) {
        // A QUALIFIED base names another module: its body is not in this file, so nothing about
        // its members can be proven here and it is never named as an owner.
        if (b.qualified) continue""",
        "new": """      for (const b of from.bases) {
        if (false && b.qualified) continue  // MUTANT round19""",
        "expect": "CAUGHT",
    },
    {
        "id": "round19/enum-value-allowlist-restored",
        "what": "the OLD enum value allowlist restored (literal node types only), so every COMPUTED value stops being a member — `inverted = ~1`, `negated = not True`, and the commonest Flag spelling `rw = r | w`. CPython is the referee: `list(E.__members__)` reads ['A','C','D','F','G'] for exactly these",
        "old": '          if (!reservedByEnum && literalRight && !descriptorValue) {',
        "new": '          if (!reservedByEnum && literalRight && (literalRight.type === "string" || literalRight.type === "integer" || literalRight.type === "float" || literalRight.type === "identifier" || literalRight.type === "call")) {  // MUTANT round19',
        "expect": "CAUGHT",
    },
    {
        "id": "round19/enum-descriptor-rule-dropped",
        "what": "the DESCRIPTOR exclusion dropped, so `p = property(...)`, `s = staticmethod(...)` and `x = lambda: 1` in an ENUM body are published as members — the class surface CPython does NOT give them (`__members__ == ['v']`)",
        "old": '          if (!reservedByEnum && literalRight && !descriptorValue) {',
        "new": '          if (!reservedByEnum && literalRight) {  // MUTANT round19',
        "expect": "CAUGHT",
    },
    {
        "id": "round19/class-header-binding-is-a-member",
        "what": "the class-HEADER scope rule dropped, so `class Aliased(x := ...)` publishes `x` as a member of `Aliased` with a `contains` edge python does not support — the base list is evaluated in the ENCLOSING scope. The independent differential is what found this class of fabrication",
        "old": """    const headerScope = this.classHeaderBindingScope(node)
    if (headerScope !== undefined) {""",
        "new": """    const headerScope: { kind: "module" | "local" | "class"; owner?: string } | undefined = undefined
    if (headerScope !== undefined) {  // MUTANT round19""",
        "expect": "CAUGHT",
    },
    {"id": "oracle/contains-target-always-bare", "target": "oracle", "checker": "differential", "what": "the oracle stops qualifying a RESERVED member name in a `contains` target, so every such row disagrees with the analyzer that spells `Owner.member`", "old": "RESERVED_CONTAINS_ENDPOINTS.has(name) ? `${owner}.${name}` : name", "new": "name", "expect": "CAUGHT"},
    {"id": "oracle/class-body-comprehension-walk-removed", "target": "oracle", "checker": "differential", "what": "the oracle's class-body walk returns on a comprehension again, so a call evaluated inside one is never derived (the wagtail defect, 149 rows)", "old": "      walkCallsOnly(n)", "new": "      void walkCallsOnly", "expect": "CAUGHT"},
    {"id": "oracle/enum-descriptor-exclusion-everywhere", "target": "oracle", "checker": "differential", "what": "the descriptor exclusion stops being gated on an ENUM class, so `active_history = property(...)` in an ordinary class loses its `contains` row in the oracle", "old": "        if (!(isEnumClass && descriptorValue) && !reservedEnumName) {", "new": "        if (!descriptorValue && !reservedEnumName) {", "expect": "CAUGHT"},
    {"id": "oracle/type-alias-value-not-read", "target": "oracle", "checker": "differential", "what": "the oracle stops reading a PEP 695 alias VALUE, so the class an alias names has no `references` row on its side (PY-D45's mirror)", "old": "        if (value) emitRefs(resolveSource(n), [value], \"type_alias_value\")", "new": "        void value", "expect": "CAUGHT"},
    {"id": "oracle/cast-mirror-disabled", "target": "oracle", "checker": "differential", "what": "the oracle stops deriving cast/TypeVar type references (PY-D44's mirror) - the shape whose first version was DEAD CODE", "old": "        const callee = typingCalleeOf(fn)", "new": "        const callee = undefined as any", "expect": "CAUGHT"},
]


def digest(path: Path = TARGET) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run_fixtures() -> tuple[int, list[str]]:
    proc = subprocess.run(
        ["bun", "script/m14/run-fixtures.ts", "--lang", "python"],
        cwd=ROOT, capture_output=True, text=True, timeout=1200,
    )
    fails = [l.split()[1] for l in proc.stdout.splitlines() if l.startswith("FAIL")]
    return len(fails), fails


def run_seam_pin() -> tuple[int, list[str]]:
    """ROUND 18 — the SECOND CHECKER, because one defect is in the INDEXER and the fixture suite never
    indexes anything.

    The store-side row model lives in `src/ast/parallel-indexer.ts`, and every python fixture reads the
    ANALYZER's return value — so a mutant that reverted the indexer would be reported SURVIVED by this
    harness for the only reason that can make a surviving mutant meaningless: the suite cannot see the
    code under test. `validation/m14/fixtures/python/import-bound-name-seam.mts` runs the real
    `indexProjectParallel` and asserts the store, so a mutant names its CHECKER and the harness runs the
    one that can see it. A mutant is caught when the checker reports at least one problem; the problem
    IDs are printed, so `caught by` names the exact assertion rather than just 'the gate failed'.
    """
    proc = subprocess.run(
        ["bun", PIN], cwd=ROOT, capture_output=True, text=True, timeout=1800,
    )
    if proc.returncode == 0:
        return 0, []
    ids = []
    for line in proc.stdout.splitlines():
        s = line.strip()
        if len(s) > 2 and s[0] in "ABCDEFG" and s[1] == "-" and ":" in s:
            ids.append(s.split(":", 1)[0])
    return (1, ids) if ids else (1, [f"seam pin exit {proc.returncode}"])


def run_differential() -> tuple[int, list[str]]:
    """THE THIRD CHECKER — for the ORACLE's own rules.

    The fixture suite reads the ANALYZER's return value, so it cannot see the independent oracle even
    when the oracle is the wrong side: the corpus expectation is written from the analyzer, and the
    oracle is compared by a DIFFERENT instrument. This runs that instrument
    (`script/m14/oracles/python-truth-diff.ts`) over the fixture corpus and counts every label with a
    non-zero `missing` or `unexplained` column. A mutant of the oracle is caught when the differential
    disagrees with the analyzer in either direction.

    WHY IT MATTERS, MEASURED: the oracle's class-body walk returned on every comprehension, so a call
    evaluated inside one was never derived — and a 4,333-file application read 149 rows the oracle
    could not explain before anyone noticed. The oracle is the instrument that makes every other claim
    in this lane checkable, so it needs mutants of its own.
    """
    proc = subprocess.run(
        ["bun", "script/m14/oracles/python-truth-diff.ts", "validation/m14/fixtures/python"],
        cwd=ROOT, capture_output=True, text=True, timeout=1800,
    )
    bad: list[str] = []
    for line in proc.stdout.splitlines():
        m = re.match(r"^(calls|uses|contains|imports|references|exports|extends|implements|overrides|instantiates|decorates)\s+(\d+)\s+(\d+)\s+(\d+)\s*$", line.strip())
        if not m:
            continue
        label, missing, unexplained = m.group(1), int(m.group(3)), int(m.group(4))
        if missing or unexplained:
            bad.append(f"{label}(missing={missing},unexplained={unexplained})")
    if proc.returncode != 0 and not bad:
        bad.append(f"differential exit={proc.returncode}")
    return len(bad), bad


CHECKERS = {"fixtures": run_fixtures, "seam-pin": run_seam_pin, "differential": run_differential}


def main() -> int:
    verbose = "--verbose" in sys.argv
    # `--only <substr>` runs a SUBSET, for iteration while a round is being worked. The full run is the
    # record, and the CONTROL is still taken over the whole suite either way, so a filtered run cannot
    # report a green control it did not take.
    only = None
    if "--only" in sys.argv:
        i = sys.argv.index("--only")
        if i + 1 < len(sys.argv):
            only = sys.argv[i + 1]
    selected = [m for m in MUTANTS if only is None or only in m["id"]]
    if only is not None:
        print(f"--only {only!r}: {len(selected)} of {len(MUTANTS)} mutant(s)")
    originals = {name: path.read_text() for name, path in TARGETS.items()}
    base_digests = {name: hashlib.sha256(text.encode()).hexdigest() for name, text in originals.items()}

    # ── PRE-FLIGHT, BEFORE THE CONTROL AND BEFORE ANY MUTATION ─────────────────────────────────
    #
    # A stale anchor is the cheapest failure in this harness and used to be the most expensive to
    # LEARN ABOUT: the run takes the control first and then one fixture sweep per mutant, so an
    # anchor that no longer matches the source was reported after ~12 minutes — and three of them
    # (round18/row-id-per-statement-restored, owner/uses-owner-dropped,
    # round14/getattr-non-identifier-literal-published) had been silently NOT APPLIED on main for
    # long enough that nobody noticed the suite was red. The check below is the whole fix: every
    # `old` must occur EXACTLY ONCE in its target, checked in milliseconds, before anything runs.
    #
    # EXACTLY ONCE, not "at least once": a duplicated anchor means the mutation changes code the
    # author did not name (and `str.replace` rewrites both copies), which is a different experiment
    # from the one the `what` line describes.
    preflight = []
    for m in selected:
        target_name = m.get("target", "analyzer")
        source = originals[target_name]
        n = source.count(m["old"])
        if n != 1:
            preflight.append((m["id"], n))
    if preflight:
        print("PRE-FLIGHT FAILED — these anchors are stale or ambiguous, so the run would report NOT APPLIED")
        print("instead of a mutant result (and would only say so after the full fixture sweep):")
        for mid, n in preflight:
            print(f"  {mid:52} occurrences={n} (expected exactly 1)")
        print()
        print("Fix the anchor against the CURRENT source before trusting any verdict below.")
        return 2
    print(f"pre-flight: all {len(selected)} anchor(s) occur exactly once in their target")

    n0, f0 = run_fixtures()
    print(f"control (unmutated): {n0} failing fixture(s) {f0}")
    if n0 != 0:
        print("CONTROL IS RED - the suite must be green before a mutant result means anything.")
        for name, path in TARGETS.items():
            path.write_text(originals[name])
        return 2

    results = []
    for m in selected:
        target_name = m.get("target", "analyzer")
        path = TARGETS[target_name]
        original = originals[target_name]
        if m["old"] not in original:
            results.append((m, "NOT APPLIED", [], "pattern absent from the source"))
            continue
        path.write_text(original.replace(m["old"], m["new"], 1))
        if digest(path) == base_digests[target_name]:
            path.write_text(original)
            results.append((m, "NOT APPLIED", [], "replacement was a no-op"))
            continue
        try:
            n, fails = CHECKERS[m.get("checker", "fixtures")]()
        finally:
            path.write_text(original)
        verdict = "CAUGHT" if n > 0 else "SURVIVED"
        results.append((m, verdict, fails, ""))
        if verbose and n == 0:
            print(f"    {m['id']}: survived with 0 failures")

    print()
    print(f"{'mutant':44} {'verdict':12} caught by")
    print("-" * 110)
    bad = 0
    for m, verdict, fails, why in results:
        print(f"{m['id']:44} {verdict:12} {', '.join(fails) if fails else why}")
        if verdict != m["expect"]:
            bad += 1

    print()
    caught = sum(1 for _, v, _, _ in results if v == "CAUGHT")
    survived = sum(1 for _, v, _, _ in results if v == "SURVIVED")
    notapplied = sum(1 for _, v, _, _ in results if v == "NOT APPLIED")
    print(f"{caught} caught · {survived} survived · {notapplied} not applied · of {len(results)}")
    print()
    for m, verdict, _, why in results:
        print(f"  {verdict:12} {m['id']}")
        print(f"               {m['what']}")
        if why:
            print(f"               {why}")

    for name, path in TARGETS.items():
        path.write_text(originals[name])
    print()
    restored = all(digest(path) == base_digests[name] for name, path in TARGETS.items())
    print("SOURCES RESTORED to the unmutated state" if restored else "RESTORE FAILED")
    # A surviving mutant fails the suite, not the mutant (docs/M14-HONESTY-CONTRACT.md 5.3).
    if survived or notapplied:
        print(f"SUITE FAILS: {survived} surviving, {notapplied} unapplied.")
        return 1
    print("every mutant was applied and caught.")
    return 0


if __name__ == "__main__":
    sys.exit(main())