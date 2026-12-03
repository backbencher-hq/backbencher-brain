// APPLIED AS A SCRIPT, NOT A HAND EDIT — because `/tmp` is not shared across bash calls in this
// sandbox and a hand edit lost in an interruption is a hand edit lost for good. Idempotent: it
// refuses to double-apply (its marker is the publishedSuper line it inserts).
import { readFileSync, writeFileSync } from "node:fs"

const MOR = "src/ast/member-owner-resolution.ts"
const RJA = "src/ast/real-javascript-analyzer.ts"

// ---- half 1: the JOIN SITE strips the binding separator -------------------------------------
{
  const src = readFileSync(MOR, "utf8")
  if (src.includes("const sepAt = name.includes(BINDING_SEP)")) { console.log(`${MOR}: already applied`); }
  else {
    const imp = `import { createPhpMemberResolver } from "./php-member-dispatch"`
    if (!src.includes(imp)) throw new Error(`${MOR}: import anchor not found`)
    let out = src.replace(imp, imp + `\nimport { BINDING_SEP } from "./types"`)
    const anchor = `      const leaf = name.includes("\\\\") ? name.slice(name.lastIndexOf("\\\\") + 1) : name\n      for (const key of name === leaf ? [name] : [name, leaf]) {`
    if (!out.includes(anchor)) throw new Error(`${MOR}: parentByName loop anchor not found`)
    const replacement = `      const leaf = name.includes("\\\\") ? name.slice(name.lastIndexOf("\\\\") + 1) : name
      // ★ THE LOCAL-BINDING SEPARATOR IS A SEPARATOR TOO, AND IT WAS NOT STRIPPED (js, 2026-12-03).
      // \`src/ast/types.ts\` defines a published local-binding spelling as \`<container>\\u0000<name>\`,
      // and a class declared inside a function publishes its heritage base that way. The backslash
      // branch above normalises PHP's spelling; this one normalises the binding spelling, and
      // without it the ancestor walk asked \`byName\` for a key no symbol carries.
      // MEASURED by \`.jsaudit/heritage-arms-fixture.mts\`, a four-arm fixture built from the SPEC:
      // raw separator DECLINES (noMember), stripped RESOLVES (inherited), negative control moves 0.
      // WHOLE POPULATION: 666 owner-carrying calls/uses rows, 12 repos, 1.40% (.jsaudit/heritage-population.json).
      const sepAt = name.includes(BINDING_SEP) ? name.lastIndexOf(BINDING_SEP) + BINDING_SEP.length : -1
      const afterSep = sepAt > 0 ? name.slice(sepAt) : ""
      // ORDER: full name, then the segment after the binding separator, then the PHP leaf. Every
      // candidate must still resolve to exactly ONE declaration, so an ambiguous stripped name
      // declines — the strip never guesses.
      const candidates = [...new Set([name, afterSep, leaf].filter((x) => x.length > 0))]
      for (const key of candidates) {`
    out = out.replace(anchor, replacement)
    writeFileSync(MOR, out)
    console.log(`${MOR}: join-site fix applied`)
  }
}

// ---- half 2: the ANALYZER publishes superTypes ----------------------------------------------
{
  const src = readFileSync(RJA, "utf8")
  if (src.includes("const publishedSuper = boundBase ?? baseName")) { console.log(`${RJA}: already applied`); }
  else {
    // THE ORDERING IS THE DEFECT: heritage is read AFTER the symbol is pushed, so metadata could
    // never carry it. Read it BEFORE the push, then use the same spelling for both.
    const oldHead = `            const decorators = dec.names
            symbols.push({
              name,
              kind: ASTEngine.SymbolKind.Class,`
    if (!src.includes(oldHead)) throw new Error(`${RJA}: class push head anchor not found`)
    const oldHeritage = `            // extends heritage. The base may be a bare identifier OR a
            // member_expression (\`extends Lib.Base\`) — matching only
            // identifier silently dropped every qualified heritage edge.
            const heritage = this.findChildByType(node, "class_heritage")
            if (heritage) {
              const base = this.findChildByType(heritage, "identifier") ?? this.findChildByType(heritage, "member_expression")
              if (base) {`
    if (!src.includes(oldHeritage)) throw new Error(`${RJA}: heritage anchor not found`)
    const oldPushMeta = `                ...(dec.lines.length > 0 ? { decoratorLines: dec.lines } : {}),
                ...(dec.offsets.length > 0 ? { decoratorOffsets: dec.offsets } : {}),
              },
            })`
    if (!src.includes(oldPushMeta)) throw new Error(`${RJA}: push metadata anchor not found`)

    let out = src.replace(oldPushMeta, `                ...(dec.lines.length > 0 ? { decoratorLines: dec.lines } : {}),
                ...(dec.offsets.length > 0 ? { decoratorOffsets: dec.offsets } : {}),
                // M60 parity: the hierarchy this class declares, under the key every other lane
                // publishes and \`parallel-indexer.ts\` copies into \`brain_symbol.super_types\`.
                // A class with no heritage publishes no key ([] and absent are one fact downstream).
                ...(publishedSuper.length > 0 ? { superTypes: [publishedSuper] } : {}),
              },
            })`)
    // insert the heritage READ between `decorators` and the push, and keep the edge emission below
    out = out.replace(oldHead, `            const decorators = dec.names
            // ★ THE HERITAGE IS READ BEFORE THE SYMBOL IS PUBLISHED (2026-12-03). The old order
            // pushed the class with metadata built from \`dec\` alone and only THEN looked for
            // \`class_heritage\`, so a reader walking \`metadata.superTypes\`
            // (\`member-owner-resolution.ts\`'s \`superTypesById\`, the column SDJ-8 copies into
            // \`brain_symbol.super_types\`) saw NOTHING for every class in this language while the
            // \`extends\` edge arrived intact — the 0-of-4,940 shape the php lane measured.
            // MEASURED by \`.jsaudit/supertype-probe.mts\`: superTypes=null on 3 of 3 classes while
            // 2 \`extends\` edges were emitted.
            const heritage = this.findChildByType(node, "class_heritage")
            const heritageBase = heritage
              ? (this.findChildByType(heritage, "identifier") ?? this.findChildByType(heritage, "member_expression"))
              : null
            // A MEMBER BASE PUBLISHES ITS PROPERTY LEAF: bundler output writes
            // \`extends __TURBOPACK__…["default"].Component\` and the whole expression is not a name.
            const heritageBaseText = heritageBase ? String(heritageBase.text ?? "") : ""
            const heritageBaseName = heritageBase
              ? (heritageBase.type === "member_expression" && !isPublishedNameShape(heritageBaseText)
                  ? String(heritageBase.childForFieldName("property")?.text ?? heritageBaseText)
                  : heritageBaseText)
              : ""
            const heritageBound = heritageBase && heritageBase.type === "identifier"
              ? this.localBindingTarget(heritageBase, heritageBase.text, name)
              : null
            // THE PUBLISHED SUPER TYPE IS THE SAME SPELLING THE \`extends\` EDGE CARRIES.
            const publishedSuper = heritageBound ?? heritageBaseName
            symbols.push({
              name,
              kind: ASTEngine.SymbolKind.Class,`)
    // now the OLD heritage block becomes the edge-only block, reusing the names above
    out = out.replace(oldHeritage, `            // extends heritage — the EDGE, from the base read above.
            if (heritage) {
              const base = heritageBase
              if (base) {`)
    // and the body must use the already-derived names rather than recomputing from \`base\`
    out = out.replace(`                const baseText = String(base.text ?? "")
                const baseName = base.type === "member_expression" && !isPublishedNameShape(baseText)
                  ? String(base.childForFieldName("property")?.text ?? baseText)
                  : baseText
                const boundBase = base.type === "identifier" ? this.localBindingTarget(base, base.text, name) : null
                const importedBase = boundBase ? null : (base.type === "identifier" ? this.importedBindingFor(base, base.text) : null)`,
      `                const baseText = heritageBaseText
                const baseName = heritageBaseName
                const boundBase = heritageBound
                const importedBase = boundBase ? null : (base.type === "identifier" ? this.importedBindingFor(base, base.text) : null)`)
    writeFileSync(RJA, out)
    console.log(`${RJA}: superTypes emission applied`)
  }
}
