/**
 * XML analyzer — backed exclusively by the vendored tree-sitter-xml AST (M14 completeness ceremony).
 *
 * Author: Muhammad Ishaq Khan.
 *
 * THE RELATIONSHIP TYPES THIS FILE COVERS: SEVEN kinds, every one audited whole-population by the
 * lane's owner — `contains`, `imports`, `references`, and these four measured ones: `calls` is REAL
 * (xslt `call-template`, with 724 cross-file refusals counted), `uses` is REAL (a namespace-prefixed
 * use of a binding the document itself declares), `extends` is REAL (XSD §3.4.2 derivation), and
 * `overrides` is REAL (XSLT §5.5 competing rules). **`instantiates` IS NOT EMITTED AT ALL** — the
 * completeness gate was once asking this lane for instantiation edges on TypeScript's behalf, a
 * mis-attributed kind that no XML construct can carry. A future reader will otherwise "find" the
 * missing instantiation edges; they do not exist.
 *
 * WHERE THE RECORD LIVES: docs/analyzers/history/xml-lane-notes.md + docs/analyzers/xml.md; spec
 * script/m14/spec/xml-completeness.json; fixtures validation/m14/fixtures/xml; grammar
 * grammars/tree-sitter-xml/ (vendored); lane records under validation/m14/verification/.
 *
 * WHEN THIS FILE CHANGES, CO-EDIT: the completeness spec, the expectations under
 * validation/m14/fixtures/xml, the docs above, and `src/ast/file-claim.ts` whenever the claim shape
 * moves (this file reads `fileClaimForTarget`). THE SHARED REGISTRIES ARE LEAD-OWNED:
 * script/m14/run-fixtures.ts, differential.ts, wasm/.
 *
 * THE GRAMMAR IT DEPENDS ON: `wasm/tree-sitter-xml.wasm` built from grammars/tree-sitter-xml.
 */

import type { Node } from "web-tree-sitter"
import { statSync } from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "./engine"
import { fileClaimForTarget } from "./file-claim"

/**
 * XML analyzer backed exclusively by the vendored tree-sitter-xml AST.
 *
 * The grammar exposes XML as a `document` containing `element` nodes. Element
 * names and attributes are direct children of `STag` or `EmptyElemTag`; DTD
 * declarations live below `prolog/doctypedecl`; processing instructions are
 * `PI` nodes. No source-text search is used for declaration extraction.
 *
 * ── M60 XML lane ───────────────────────────────────────────────────────────
 * Four properties this analyzer now holds, each pinned by a measurement recorded
 * in `reviews/xml/master-review.md`:
 *
 * 1. DECLARED, NOT DISCOVERED. Every node type the analyzer acts on is
 *    enumerated in `DECLARED`, and the completeness gate refuses any dispatch
 *    site outside that set. Nothing is reached by a bare `else`, so a node type
 *    that occurs in a real corpus and is neither declared nor classified as a
 *    pass-through literal is a RED GATE, not a silent hole.
 *
 * 2. EVERY `contains` TARGET IS A PUBLISHED SYMBOL. The lane rule "no unknown
 *    symbols" is enforced structurally: a `contains` edge may only name a symbol
 *    this analyzer has already published, or one it publishes in the same pass.
 *    That is why a DTD content-model member and a notation name get a symbol —
 *    without it the edge would point at nothing. `references` and `imports` are
 *    deliberately EXEMPT: a reference whose target lives in another document is
 *    the normal case, and its metadata records whether the target resolves here.
 *
 * 3. THE LINE IS THE TARGET'S LINE (M59.A7 / #825). `addRelationship` takes the
 *    node the TARGET NAME IS WRITTEN ON, never the node the construct starts
 *    at. `<!DOCTYPE a PUBLIC "…" "…/a.dtd">` spans lines; the path is on the
 *    last one, and the edge has to point there.
 *
 * 4. COLLAPSE IS COUNTED, NOT HIDDEN. Edge identity in this graph is
 *    `source|type|target`, so N declarations of one pair necessarily share one
 *    edge. The analyzer no longer lets the first line stand in for all of them:
 *    the edge keeps the first line and carries `occurrences` and `lines`, so the
 *    loss is countable instead of invisible.
 */
export class RealXmlAnalyzer implements ASTEngine.LanguageAnalyzer {
  /**
   * Every node type this analyzer acts on, and why. The F8 completeness gate
   * compares this against the analyzer's dispatch sites AND against the node
   * types observed in a real corpus, so a type that appears in the corpus, is
   * not declared here, and is not a pass-through literal is a red gate.
   */
  public static readonly DECLARED: Record<string, string> = {
    document: "walk root; the root element is reached through the walk",
    prolog: "container: XMLDecl, doctypedecl and the misc PIs/comments under it are dispatched from here",
    element: "the document's structural unit: a symbol plus a `contains` edge from its parent element",
    STag: "start tag: carries the element Name and the Attribute list",
    EmptyElemTag: "empty tag: carries the element Name and the Attribute list",
    Name: "the name-bearing leaf for tags, attributes, PIs, DTD declarations and notations",
    Attribute: "a property of its element, and the source of `references` / `imports` edges for its value",
    doctypedecl: "a Type symbol naming the DTD, plus its ExternalID import",
    ExternalID: "a file reference on a doctypedecl, entity or notation — ONLY when it carries a SystemLiteral",
    SystemLiteral: "the file path inside a SYSTEM ExternalID",
    PubidLiteral: "the public identifier inside a PUBLIC ExternalID; a catalogue name, not a path",
    elementdecl: "a Type symbol for a DTD element declaration; its contentspec is the content model",
    AttlistDecl: "the element whose attributes are declared here",
    AttDef: "a Property symbol plus a `contains` edge from the element it is declared for",
    GEDecl: "a general entity declaration: a Type symbol owned by the DTD, plus its ExternalID import",
    PEDecl: "a parameter entity declaration: a Type symbol owned by the DTD, plus its ExternalID import",
    NotationDecl: "a notation declaration: a Type symbol owned by the DTD, plus its ExternalID import",
    PublicID: "a PUBLIC identifier on a NotationDecl; it names NO file, so it publishes no import",
    NDataDecl: "the notation an unparsed entity points at: a `contains` edge",
    contentspec: "the content model of an element declaration; each Name leaf becomes a `contains` edge",
    NotationType: "the notations an attribute may carry: each Name leaf becomes a `contains` edge",
    PI: "a processing instruction: a Module symbol owned by its enclosing element",
    PITarget: "the name-bearing leaf of a PI",
    StyleSheetPI: "a file reference: the PI spelling the `xml-stylesheet` external token produces",
    XmlModelPI: "a file reference: the PI spelling the `xml-model` external token produces",
    PseudoAtt: "a pseudo-attribute of a StyleSheetPI / XmlModelPI",
    PseudoAttValue: "the value of a pseudo-attribute; `href` is a file path",
  }

  /**
   * Node types the walk deliberately walks THROUGH without acting on them. The
   * F8 gate requires every observed named type to be in `DECLARED` or here; the
   * value is the reason, so a pass-through is a decision on record and not a
   * shrug.
   */
  public static readonly PASSTHROUGH_LITERALS: Record<string, string> = {
    XMLDecl: "`xml` is reserved; version and encoding are not declarations",
    Comment: "not a declaration",
    CharData: "text, not a declaration",
    CData: "text, not a declaration",
    CDSect: "wrapper around CData",
    CDStart: "wrapper for `<![CDATA[`",
    CharRef: "a numeric character reference, not a name",
    EntityRef: "a USE; the declaration is GEDecl / PEDecl",
    PEReference: "inside an internal subset a PEReference is a DeclSep — a separator, not a use",
    content: "an element's child sequence: walked through so each child element is reached; nothing on it is a name",
    conditionalSect: "an INCLUDE/IGNORE section inside an internal subset; walked through so the declarations it guards are reached",
    VersionNum: "the version pseudo-attribute literal inside an XMLDecl, not a name",
    EncName: "the encoding pseudo-attribute literal inside an XMLDecl, not a name",
    URI: "the aliased body of a SystemLiteral; the edge target is the enclosing literal, and the LITERAL carries the edge line",
    _intSubsetItem: "hidden rule; the repeat that carries a subset's declarations and conditional sections",
    ETag: "the repaired grammar rejects a mismatched end name, so the name adds nothing",
    AttValue: "read by the Attribute branch",
    Mixed: "`(#PCDATA|a|b)*` — the names are read from the Name leaves, not the wrapper",
    children: "the element content model; its Name leaves are the declarations that matter",
    Nmtoken: "an enumeration member is a token, not a name",
    Enumeration: "wrapper over the Nmtokens of a DTD attribute type",
    StringType: "the literal CDATA, not a name",
    TokenizedType: "the literal ID / IDREF / … token, not a name",
    DefaultDecl: "the literal #REQUIRED / #IMPLIED / #FIXED value, not a name",
    EntityValue: "an entity's replacement text, not a name",
  }

  /**
   * Namespaces whose members are specification built-ins rather than project
   * symbols. A `type="xsd:string"` reference is real and is emitted, but it is
   * marked `resolvable: "builtin"` and never published as a phantom symbol —
   * recording a `string` symbol that no document in the corpus declares is the
   * M60.R10 "a value where a name belongs" class of lie.
   */
  /**
   * WHERE A DECLARATION'S NAME ACTUALLY LIVES, per vocabulary.
   *
   * In a schema language the DECLARED NAME of a construct is the VALUE of its
   * `name` attribute, not its tag name: `<xs:complexType name="RootType">`
   * declares the type `RootType`. An analyzer that publishes the tag name files
   * every type in a project under one symbol — `xsd:element` alone appears 5,914
   * times in this corpus — and makes the search a developer actually types,
   * `bb_search("RootType")`, return nothing at all.
   *
   * The rule is gated on the element's EFFECTIVE NAMESPACE and on a DECLARED set
   * of local names, and both halves are load-bearing:
   *
   *   · tag-only gating is wrong, and measurably so. Outside a declaration
   *     vocabulary 29,196 elements carry a `name` attribute in this corpus and
   *     nearly all of them are DATA: `<property name="wsdl.dir">`,
   *     `<target name="client">`, a POM's `<name>` display label. Renaming those
   *     would publish a data value as a graph symbol.
   *   · `rng:ref name="…"` is a REFERENCE, not a declaration, so it is
   *     deliberately absent from the RelaxNG set; and because the value carries
   *     no prefix the QName pass cannot see it either. That gap is DECLARED here
   *     rather than left silently open.
   *
   * XSLT's local bindings (`xsl:variable`, `xsl:param`, `xsl:with-param`) are
   * included: they are named, they are scoped to the enclosing template, and the
   * walk already carries that owner.
   */
  private static readonly DECLARATION_VOCABULARIES: Readonly<Record<string, ReadonlySet<string>>> = {
    "http://www.w3.org/2001/XMLSchema": new Set([
      "element", "attribute", "complexType", "simpleType", "group", "attributeGroup",
      "notation", "key", "keyref", "unique",
    ]),
    "http://relaxng.org/ns/structure/1.0": new Set([
      "grammar", "define", "element", "attribute", "group", "data", "value", "text",
      "list", "div", "except", "name", "externalRef",
    ]),
    "http://www.w3.org/1999/XSL/Transform": new Set([
      "template", "attribute-set", "key", "decimal-format", "character-map", "output",
      "strip-space", "preserve-space", "variable", "param", "with-param", "function",
    ]),
    "http://schemas.xmlsoap.org/wsdl/": new Set([
      "definitions", "binding", "portType", "message", "service", "port", "operation",
    ]),
  }

  /**
   * ATTRIBUTE NAMES whose unprefixed value names a declaration.
   *
   * A PREFIX is the primary signal and needs no table: a value written `tns:X`
   * names a declaration, and the census over 3,000 corpus files puts 14,479 such
   * occurrences on real naming attributes (`type` 7,770, `ref` 1,903, `base`
   * 1,608, Spring's `serviceName` 1,526 and `endpointName` 1,516, …). A prefixed
   * value is a reference wherever it appears.
   *
   * An UNPREFIXED value is not, and the first version of this rule treated it as
   * one, which is the M60.R10 class in reverse: the census counted 9,391 bare
   * `key="…"` values that are property names, 4,453 `use="optional|required"`,
   * 1,404 `maxOccurs="unbounded"`, 14,023 `value="…"` and 2,157 `w:val="Normal"`,
   * and the analyzer published references to names like `unbounded` and `Normal`
   * that nothing declares as a type. So an unprefixed value is a reference only
   * on an attribute in this set, and the set is the DECLARATION (this is the
   * M60.R10 target-spelling register, per-vocabulary, with the census above as
   * its evidence).
   */
  private static readonly REFERENCE_ATTRIBUTES: ReadonlySet<string> = new Set([
    // XSD 1.0 §4.2 / §3.4.3 / §3.4.4 — the four attributes whose value is a type
    // or element reference by definition.
    "type", "base", "ref", "itemType", "memberTypes", "substitutionGroup", "refer",
    // WSDL 1.1 §3.5 / §3.6, and the SOAP binding's own reference attributes.
    "portType", "binding",
    // RelaxNG: a `name` on a `ref` names another pattern, not this one. The
    // DECLARING uses of `name` (`rng:element`, `rng:attribute`) are handled by
    // the declared-name rule and must not also become references, which is why
    // `name` is NOT in this set and `rng:ref` is named explicitly below.
    "pattern",
  ])

  /**
   * XSLT and RelaxNG name ONE construct by an attribute the generic set cannot
   * carry, because the attribute is `name` and `name` is a DECLARATION on every
   * sibling construct. Declared explicitly for that reason, and each is pinned by
   * a fixture with its sibling case pinned the other way.
   *
   * `call-template` WAS here and was removed, and the removal is the M60
   * ontology finding rather than a tidiness change. XSLT 1.0 §6 Named Templates
   * is unambiguous about the construct:
   *
   *     "An xsl:call-template element INVOKES A TEMPLATE BY NAME; it has a
   *      required name attribute that identifies the template to be invoked."
   *
   * and a named template is the only procedure the XML family has: it takes
   * parameters (§11.6), is invoked by name, and returns a result tree fragment.
   * Labelling that edge `references` says the document MENTIONS a name, when the
   * document says it CALLS one — a `calls` edge existed in the ontology and the
   * vocabulary was withholding it. So `call-template` emits `calls` (see
   * `XSLT_CALL_ELEMENTS`), and `apply-templates` stays a `references` edge
   * because XSLT 1.0 §5.4 gives `xsl:apply-templates` NO `name` attribute at
   * all — §6 says so outright: "the name attribute on an xsl:template element
   * does not affect whether the template is invoked by an xsl:apply-templates
   * element". A dispatch by pattern and mode is not a call.
   */
  private static readonly NAMED_REFERENCE_ELEMENTS: Readonly<Record<string, ReadonlySet<string>>> = {
    "http://www.w3.org/1999/XSL/Transform": new Set(["apply-templates"]),
    "http://relaxng.org/ns/structure/1.0": new Set(["ref"]),
  }

  /**
   * The XSLT instructions whose `name` attribute names a template that is
   * INVOKED, which is a `calls` edge and not a `references` one.
   *
   * `xsl:call-template` is the whole list, and deliberately so. `xsl:apply-imports`
   * (§5.6) invokes the rule a stylesheet overrides, but it names it by nothing —
   * it takes no `name` — so there is no edge to write. `xsl:apply-templates`
   * dispatches by pattern and mode and, in XSLT 1.0, carries no `name`.
   */
  private static readonly XSLT_CALL_ELEMENTS: ReadonlySet<string> = new Set(["call-template"])

  /**
   * XSLT names a template at its definition and calls it by that name, so `name`
   * on these two is a REFERENCE to a declaration elsewhere in the same document.
   * The QName pass cannot see it: the value carries no prefix, so it is not a
   * QName. Declared explicitly, for the same reason.
   */
  private static readonly XSLT_NAMED_TEMPLATE_REFERENCES: ReadonlySet<string> = new Set([
    "call-template", "apply-templates",
  ])

  /**
   * The M14 Matrix 1d evidence tier for each edge CLASS, assigned where the edge
   * is written so a tier cannot drift from the rule that produced it.
   *
   *   structural         the parent/child or declaration/member relation is READ
   *                       off the tree — the fact needs nothing outside the file
   *   import_based       the target is a FILE, taken from a path the document
   *                       itself writes
   *   reference_qualified the target is a NAME reached through a declared
   *                       namespace prefix, or an XSLT named template reached by
   *                       its declared name
   *   usage_contextual   a containment the document states through an attribute
   *                       rather than through nesting — the DTD content model and
   *                       the NOTATION attribute type, which are the document
   *                       saying what an element MAY contain
   *   inferred           the edge is a reading the analyzer supplies and the
   *                       document does not state outright
   *
   * XML emitted no tier at all before this, so the lane's Matrix 1d cell was
   * silent; the completeness gate's section D now pins four of the five.
   */
  private static readonly EVIDENCE_TIER: Readonly<Record<string, string>> = {
    xml_element: "structural",
    xml_attribute: "structural",
    xml_namespace: "structural",
    dtd_element_declaration: "structural",
    dtd_attribute_declaration: "structural",
    dtd_content_model: "usage_contextual",
    dtd_notation_reference: "usage_contextual",
    // NOT `structural`, and the containment ledger is what moved it. XML 1.0 §4.5
    // writes the clause as "NDATA NotationName", naming a notation that the DTD
    // declares ELSEWHERE — and necessarily EARLIER, so the notation's declaration is
    // never inside the entity's. Measured over the full 11,464-file admitted
    // population: 2 edges, `libxslt/tests/general/bug-21-.xml` (`<!ENTITY test SYSTEM
    // "test.jpg" NDATA JPEG>` with `<!NOTATION JPEG …>` at 96-130 and the entity at
    // 131-174) and `libxslt/tests/general/bug-52.xml`, and in both the target's span lies
    // entirely BEFORE the source's. A `structural` tier is a claim that nesting was
    // observed, and no nesting was; `usage_contextual` already defines this exact shape
    // one row up — "a containment the document states through an attribute rather than
    // through nesting" — and the DTD content model is its precedent. Two edges is not
    // worth a new relationship type, and relabelling them `references` would be worse:
    // `references` resolution has four classes and this construct is not one of them.
    dtd_ndata_notation: "usage_contextual",
    dtd_entity_declaration: "structural",
    dtd_parameter_entity_declaration: "structural",
    dtd_notation_declaration: "structural",
    processing_instruction: "structural",
    pseudo_attribute: "structural",
    doctype_external_id: "import_based",
    entity_external_id: "import_based",
    parameter_entity_external_id: "import_based",
    notation_external_id: "import_based",
    processing_instruction_href: "import_based",
    schema_location: "import_based",
    attribute_qname_reference: "reference_qualified",
    // An XSLT named template INVOKED by name. `reference_qualified` because the
    // document names its target — that is what makes the call resolvable — and
    // not `structural`, because the tree says nothing about which template an
    // instruction invokes until the name is read.
    xslt_named_template_call: "reference_qualified",
    // XSD type derivation, `xs:extension`/`xs:restriction` `base=`. `structural`:
    // the vocabulary element IS the declaration of the relation, so the fact needs
    // nothing outside the file, exactly as a parent/child edge does.
    xsd_derivation_base: "structural",
    // XSLT 1.0 §5.5 competing template rules. `structural`, not `inferred`: both
    // declarations and the three attributes that make them compete are read straight
    // off the tree, and the only thing the spec contributes is WHICH of two colliding
    // declarations wins — a direction, recorded in `metadata.derivation`, not a guess
    // about whether the relation exists. Leaving this role unmapped let `addRelationship`
    // label every one of these edges `inferred`, which is the tier the ontology census
    // counts as heuristic: a deterministic parse fact filed as a guess, and the census
    // row `tier inferred = 0` would have become false without anything changing in the
    // analyzer's behaviour.
    xslt_competing_template_rule: "structural",
    // An entity use is reached through a NAME in the document's own DTD, not
    // through a declared namespace prefix — but it is a reference to a
    // declaration all the same, and `usage_contextual` would say the document is
    // only *using* the entity, which understates it: `&logo;` in content means the
    // element's value IS that entity's replacement text. `reference_qualified` is
    // the same claim an XSLT named-template call makes.
    entity_reference: "reference_qualified",
    xslt_named_template_reference: "reference_qualified",
    // An XInclude directive. `import_based` is the tier for a FILE inclusion
    // directive (the same tier cpp's `#include`, fsharp's `#load` and erlang's
    // `-include` carry): the clause names another FILE, and the fact
    // needs nothing outside the file to be read — but it is not a symbol
    // reference, because the target is a file, not a declaration.
    xinclude_part: "import_based",
    // XSLT's `<xsl:include href>` — the SAME inclusion contract in the stylesheet
    // vocabulary (XSLT 1.0 §2.6.1: the included stylesheet's content is treated as
    // if it were written at the include's position), so the same tier.
    xslt_include_part: "import_based",
    // XSD definition composition: `<xs:group ref="G"/>` / `<xs:attributeGroup ref="G"/>`
    // inside a type composes G's definitions into THIS type with no base and no
    // conformance declared. `reference_qualified` because the document names the
    // composed definition — the same reading a QName reference gets — and the
    // relation the edge asserts (composition into this type) is decided by the
    // vocabulary construct, not inferred.
    xsd_definition_composition: "reference_qualified",
    // XSLT's `<xsl:import href>` — a MODULE import with import precedence
    // (XSLT 1.0 §2.6.2), not a textual splice: the imported definitions are in
    // scope but may be overridden by the importing stylesheet's own. That is the
    // `imports` relation, and it shares `imports`' tier.
    xslt_stylesheet_import: "import_based",
  }

  /**
   * THE XINCLUDE NAMESPACE — the W3C XML Inclusions vocabulary (XInclude 1.0,
   * https://www.w3.org/TR/xinclude/).
   *
   * This is the only XML construct that says "splice the named document's content
   * INTO this one at this point". It is identified by NAMESPACE, never by the
   * written prefix: `xi` is a convention, not syntax, and a document may bind the
   * vocabulary to any prefix or to the default namespace. The analyzer already
   * resolves the element's effective namespace from the document's own `xmlns`
   * declarations (`rememberNamespaces`), so the test is on that URI.
   */
  private static readonly XINCLUDE_NAMESPACE = "http://www.w3.org/2001/XInclude"

  private static readonly BUILTIN_NAMESPACE_URIS: ReadonlySet<string> = new Set([
    "http://www.w3.org/2001/XMLSchema",
    "http://www.w3.org/XML/1998/namespace",
  ])

  /**
   * The five entities XML declares in EVERY document (XML 1.0 §4.6, "Entity
   * declarations"), whether or not a DTD mentions them.
   *
   * The same shape of knowledge as `BUILTIN_NAMESPACE_URIS` above and the
   * spec-bound prefixes below it, and needed for the same reason: the grammar
   * reports each of them as an `EntityRef`, and a pass with only "declared or
   * not" answers has to call all of them undefined. A document containing
   * `&lt;` is well-formed in every conforming parser, so `unresolved` on it is
   * not a cautious reading — it is a false claim about the document.
   *
   * Deliberately exactly five. `&nbsp;`, `&mdash;` and the rest of the HTML
   * entity set are NOT predefined; an XML document that uses one without
   * declaring it really does reference something undefined, and that stays
   * `unresolved`.
   */
  private static readonly PREDEFINED_ENTITIES: ReadonlySet<string> = new Set([
    "lt",
    "gt",
    "amp",
    "apos",
    "quot",
  ])

  /**
   * The two prefixes the Namespaces specification binds in EVERY document,
   * whether or not the document says so (XML Namespaces 1.0 §4, and the
   * Namespaces in XML 1.1 §2.2 which makes it a namespace name rather than a
   * reserved prefix). Neither may be declared to anything else: re-binding `xml`
   * is an error, and `xmlns` is bound to the XMLNS namespace.
   *
   * This table exists because a well-formed document CANNOT supply them, so a
   * resolver that only reads declarations can never resolve them. See M60 X8.
   */
  /**
   * The XML Schema built-in DERIVED types, from Part 2's own list. Written out
   * rather than derived, because the analyzer and the corpus oracle each keep
   * their own copy ON PURPOSE: two implementations that share a constant cannot
   * disagree, and a constant that cannot be disagreed with cannot find a defect.
   */
  private static readonly XSD_BUILTIN_TYPE_NAMES: ReadonlySet<string> = new Set([
    "anyType", "anySimpleType", "string", "boolean", "decimal", "float", "double",
    "duration", "dateTime", "time", "date", "gYearMonth", "gYear", "gMonthDay",
    "gDay", "gMonth", "hexBinary", "base64Binary", "anyURI", "QName", "NOTATION",
    "normalizedString", "token", "language", "NMTOKEN", "NMTOKENS", "Name",
    "NCName", "ID", "IDREF", "IDREFS", "ENTITY", "ENTITIES", "integer",
    "nonPositiveInteger", "negativeInteger", "long", "int", "short", "byte",
    "nonNegativeInteger", "unsignedLong", "unsignedInt", "unsignedShort",
    "unsignedByte", "positiveInteger", "dateTimeStamp", "dayTimeDuration",
    "yearMonthDuration", "lang", "space", "base", "id",
  ])

  private static readonly IMPLICIT_PREFIX_BINDINGS: Readonly<Record<string, string>> = {
    xml: "http://www.w3.org/XML/1998/namespace",
    xmlns: "http://www.w3.org/2000/xmlns/",
  }

  /**
   * THE LANE'S OWN FILE VOCABULARY, as ONE set with two readers — the two halves of the imports
   * file claim must not be able to disagree about what a file of this lane is.
   *
   * The router maps exactly these seven extensions to language `xml`
   * (`src/ast/language-detection.ts:197`, the M60 XML lane comment above it), the incoming gate's
   * lane definition admits exactly these (`script/m14/incoming-gate.ts` LANES_B). The POSITIVE half
   * of the claim passes them to `fileClaimForTarget` as the admitted set; the NEGATIVE half requires
   * a bare target to end in one of them before it will call the target a file. A second spelling of
   * the list in the same file would be a second rule, and the copy that drifted would be the one
   * that mattered.
   */
  private static readonly IMPORT_FILE_EXTENSIONS: ReadonlySet<string> = new Set([
    "xml", "xsd", "dtd", "svg", "xsl", "xslt", "rng",
  ])

  /**
   * Transient per-attribute context, set by the element branch before its
   * attributes run. `bareNameReference` — the element is one that NAMES another
   * declaration rather than being one (XSLT `call-template`, RelaxNG `ref`).
   * `bareNameDeclarationElement` — the element DECLARES through `name`
   * (RelaxNG `element`, `attribute`), so its `name` is a declaration and must not
   * also become a reference to itself.
   */
  private bareNameReference = false
  private bareNameDeclarationElement = false

  /**
   * The project's placeholder for an endpoint that could not be determined. Named
   * here rather than inlined so the refusal that uses it and the census that checks
   * it are reading the same string.
   */
  private static readonly PLACEHOLDER_LITERAL = "unknown"
  /** `xsl:call-template`: its `name` attribute names a template it INVOKES. */
  private xsltCallElement = false
  /** An XSD `extension`/`restriction`: its `base` attribute names a SUPERtype. */
  private xsdDerivationElement = false
  private derivationKind: "extension" | "restriction" = "extension"

  public analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): ASTEngine.ParseResult {
    this.bareNameReference = false
    this.bareNameDeclarationElement = false
    this.xsltCallElement = false
    this.xsdDerivationElement = false
    const symbols: ASTEngine.UniversalSymbol[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    const imports: ASTEngine.ImportInfo[] = []
    const errors: ASTEngine.ParseError[] = []
    const seenRelationships = new Map<string, ASTEngine.UniversalRelationship>()

    /**
     * Names already published, so a `contains` edge never points at a symbol that
     * does not exist. Keyed `owner\u0000name` for members and `name` for top-level
     * declarations, matching how the graph resolves an edge target.
     */
    const publishedNames = new Set<string>()

    /**
     * xmlns prefix -> URI, SCOPED. An `xmlns:p` on one element must not resolve a
     * prefix on its sibling, so the map is snapshotted on the way DOWN an element
     * and restored on the way out — a two-entry stack in a worklist, not a
     * mutation that would leak a binding across a whole document.
     */
    const namespaceBindings = new Map<string, string>()
    const bindingScopes: { outer: Map<string, string> }[] = []
    /** Names this document declares, for `references` resolvability. */
    const declaredNames = new Set<string>()
    /**
     * Namespaces this document IMPORTS, and the file each came from.
     *
     * M60 finding X7: a `references` edge whose prefix is bound to a namespace
     * this document imports points at a component declared in ANOTHER FILE, and
     * the reference pass used to refuse it. The refusal is right for a prefix
     * bound to nothing — recording that would put a name in the graph that no
     * file supports, the M60.R10 "a value where a name belongs" lie. It is wrong
     * here, because the document already says where the name lives: the
     * `imports` edge for the same `xsd:import` names the file. Dropping the
     * reference left the graph claiming two documents are independent while
     * holding an edge that says one of them includes the other.
     *
     * So there are THREE resolvability classes, not two, and the third is the
     * one that makes a schema set a graph:
     *   in-document — the name is declared here
     *   builtin     — the name is an XML/XSD built-in type
     *   external    — the name is declared in a file this document imports, and
     *                 the edge records WHICH file, so a consumer can follow it
     */
    const importedNamespaces = new Map<string, { path?: string; element: string }>()

    /**
     * Attribute values that MAY name a declaration, held until the walk is over.
     *
     * The walk is a worklist, so it does not visit the document in reading
     * order, and a forward reference is the normal case in an XSD:
     * `<xs:element type="tns:RootType"/>` at line 12 names a `xs:complexType`
     * declared at line 20. Resolving on the spot would drop every forward
     * reference, which is most of them. So candidates are collected with the
     * namespace binding IN SCOPE AT THE ATTRIBUTE (a prefix bound by a sibling
     * element must not leak into this one) and decided after the last name is
     * known.
     */
    type ReferenceCandidate = {
      ownerName: string
      attributeName: string
      value: string
      nameNode: Node
      valueNode: Node
      binding: string | undefined
      /** The resolved namespace of the ELEMENT carrying the attribute. X11. */
      ownerNs?: string
      bareNameReference?: boolean
    }
    const referenceCandidates: ReferenceCandidate[] = []

    /**
     * NAMED-TEMPLATE CALLS — M60 ontology, the `calls` type this lane withheld.
     *
     * XSLT 1.0 §6: "An xsl:call-template element invokes a template by name; it
     * has a required name attribute that identifies the template to be invoked."
     * Collected and not decided, for the same reason the reference queue exists: the
     * template a call names is very often declared further down the stylesheet, and
     * deciding on the spot drops every forward call.
     */
    type CallCandidate = { ownerName: string; templateName: string; valueNode: Node; textNode: Node }
    const callCandidates: CallCandidate[] = []

    /**
     * XSD TYPE DERIVATION — `xs:extension base=` / `xs:restriction base=`.
     *
     * XSD 1.0 Part 1 §3.4.2 defines both elements with `base = xs:QName`, "the
     * qualified name of the base type", and calls the whole mechanism type
     * DERIVATION: the derived type's content model is the base's plus more
     * (extension) or a narrowing of it (restriction). Both are subtype relations,
     * which is what `extends` means in the ontology, so both emit `extends` rather
     * than the `references` this lane used to give every `base=` value.
     *
     * Same collection-then-decide shape, for the same reason: a schema's types are
     * declared in whatever order the author chose and a derived type routinely
     * precedes its base.
     */
    type DerivationCandidate = {
      ownerName: string
      value: string
      binding: string | undefined
      /** The namespace of the element carrying `base=`, for the X13 bare-value test. */
      ownerNs: string | undefined
      kind: "extension" | "restriction"
      valueNode: Node
      nameNode: Node
    }
    const derivationCandidates: DerivationCandidate[] = []

    /**
     * XSD DEFINITION COMPOSITION — `<xs:group ref="G"/>` / `<xs:attributeGroup ref="G"/>`.
     *
     * THE CONSTRUCT: inside a complexType (or a group nesting another), these elements
     * compose the named group's definitions INTO the composing type — §3.8.2 for groups
     * ("the content model of the containing type is the referenced group's"), §3.6.2 for
     * attribute groups. The composed definitions BECOME PART OF the type, and the type
     * neither extends the group nor declares any conformance to it: a composition with
     * no supertype relation, which is the `mixes_in` contract in `src/ast/types.ts` —
     * a mixin composed into a class without a base and without conformance. The
     * derivation construct (`base=`) is what `extends` is; `substitutionGroup=` is XSD's
     * IS-A for elements, also not this; `type=` is a reference. This is the one XSD
     * construct that composes reusable definitions into a type while declaring nothing
     * about subtyping.
     *
     * Collected not decided, for the same reason the derivation queue is: a group may
     * be declared after the type that composes it.
     *
     * Measured over the whole admitted population:
     * `validation/m14/fixtures/xml/mixin-discriminator.json` — 518 sites (296 group +
     * 222 attributeGroup) across 65 files, 365 resolving in-file, 127 cross-file, 26
     * resolving nowhere this corpus holds.
     */
    type CompositionCandidate = {
      /** The type or element the definitions are composed INTO — nearest named declaration. */
      ownerName: string
      /** The written QName, kept verbatim for the edge metadata. */
      value: string
      binding: string | undefined
      kind: "group" | "attributeGroup"
      valueNode: Node
      nameNode: Node
    }
    const compositionCandidates: CompositionCandidate[] = []

    /**
     * TEMPLATE NAMES THIS STYLESHEET DECLARES.
     *
     * Separate from `declaredNames` on purpose. `declaredNames` also holds the
     * shadow symbols `ensureTargetSymbol` publishes for resolvable references, so
     * asking it "is `render` declared?" would accept a `type` symbol invented for a
     * reference and publish `calls something -> render` pointing at a phantom.
     * A call target must be a real `xsl:template` declaration, so the set is fed
     * from the vocabulary declaration rule and nothing else.
     */
    const declaredTemplateNames = new Set<string>()

    /**
     * MATCH-BASED `xsl:template` DECLARATIONS, collected for the `overrides` pass.
     *
     * One row per `xsl:template` in the XSLT namespace that carries a `match`
     * attribute, keyed on the triple XSLT 1.0 §5.5 defines a template rule's identity
     * by: pattern, mode and priority. Two rows sharing a key are two declarations that
     * replace one another, which is the only sense this language has an override.
     *
     * Collected and not decided, for the same reason as `callCandidates`: a second
     * template may be declared anywhere later in the file, so a rule that decided on
     * sight would drop every forward declaration.
     */
    const competingTemplates: {
      key: string
      /** The `name` attribute's value when the template has one, else "". */
      declaredName: string
      match: string
      mode: string
      priority: string
      node: Node
      /** The `match` attribute node: the line the identity is written on. */
      anchorNode: Node
      /** The enclosing element's own symbol, so the derived identity is owned too. */
      ownerName: string | undefined
    }[] = []

    /**
     * ENTITY USES — M60 M18. `&name;` in content is a real reference to a
     * declared entity, and this analyzer emitted nothing for it.
     *
     * The grammar has an `EntityRef` node for exactly this and it was classified
     * as PASS-THROUGH with the note "a USE; the declaration is GEDecl /
     * PEDecl" — which is the observation that it is a use, followed by the decision
     * to record only the declaration. So the graph could say that entity `greeting`
     * is declared and nothing at all about which element's content depends on it.
     *
     * Measured over the corpus: **12,066 `EntityRef` sites across 268 files, of
     * which 4,423 name an entity NOTHING DECLARES.** A document containing
     * `&undefined;` indexed as clean. That is the same defect X13 fixed for bare
     * type references, in a different syntax: a claim the document makes, dropped
     * because the analyzer could not decide it, and the not-deciding was invisible.
     *
     * Deferred, for the same reason the QName pass is: an entity may be declared
     * after it is used, and resolving on the spot would drop every forward use.
     */
    const entityReferenceCandidates: { ownerName: string; name: string; node: Node; textNode: Node }[] = []

    /**
     * PARAMETER ENTITY REFERENCES, collected not decided, for the same reason the
     * `EntityRef` candidates are: a parameter entity may be declared after it is
     * used, so resolving on the spot would drop every forward reference — and
     * `%defroot;` before its `<!ENTITY % defroot …>` is a real thing documents do.
     */
    const parameterEntityReferences: {
      ownerName: string
      name: string
      node: Node
      textNode: Node
      /** The site sat inside a region the parser could not read. */
      recovery: boolean
    }[] = []

    /**
     * Names a `contains` edge is about to point at that this document may not
     * declare anywhere else: a DTD content-model member, a notation an attribute
     * may carry, the notation an unparsed entity points at.
     *
     * The edge is unconditional — the DTD really does say `a` admits `b` — but
     * the SYMBOL that makes the edge resolvable is not: `<!ELEMENT doc (src|dest)*>`
     * followed by `<!ELEMENT src EMPTY>` names `src` twice, and publishing the
     * shadow on the spot produced two `Type src` symbols for one identity
     * (measured on libxml2's `id3.xml`: three symbols for `(doc, src)`).
     * So the shadow is decided in the deferred pass, once every name is known,
     * and it is published only when nothing else already published that name.
     */
    type ShadowCandidate = {
      name: string
      ownerName: string | undefined
      node: Node
      metadata: Record<string, any>
      edge: { source: string; role: string; dtdName: string | undefined }
    }
    const shadowCandidates: ShadowCandidate[] = []

    let errorNodes = 0
    let missingNodes = 0

    /**
     * THE DOCUMENT ELEMENT'S SYMBOL NAME — the file's own identity in the graph.
     *
     * `part_of`'s contract says the SOURCE is "the file carrying the directive".
     * XML has no file-level symbol, so the document's ROOT ELEMENT is the closest
     * thing it does have: it is the one symbol that stands for the whole document,
     * and every other element is reached through it. The worklist guarantees it is
     * visited before any descendant (a child is only pushed when its parent is
     * popped), so this is set by the time an inclusion directive is processed.
     *
     * Only an element with no enclosing element can be the document element, which
     * is why the assignment is guarded on `ownerName === undefined` rather than on
     * "is first": the prolog's declarations are not elements at all.
     */
    let documentElementName: string | undefined

    const publish = (symbol: ASTEngine.UniversalSymbol, identity: string) => {
      symbols.push(symbol)
      if (identity) publishedNames.add(identity)
      return symbol
    }

    const addRelationship = (
      source: string,
      target: string,
      type: ASTEngine.RelationshipType,
      metadata: Record<string, any>,
      /** The node the TARGET NAME IS WRITTEN ON (M59.A7 / #825). */
      targetNode?: Node | null,
    ) => {
      if (!source || !target) return
      // A construct never REFERENCES or IMPORTS ITSELF. `<xs:element name="root">`
      // carries the attribute `name="root"` — that attribute is the DECLARATION of
      // `root`, not a use of it, and without this the analyzer published
      // `references root -> root` and then invented a `type` symbol for the same
      // name (measured: 3 self-edges and 3 phantom symbols in a 20-symbol XSD).
      // A self-import is a defect in the document, not an edge to publish.
      //
      // `contains` is deliberately NOT covered, and the corpus says why: a DTD and
      // an element it declares routinely share a name — `<!DOCTYPE catalog [<!ELEMENT
      // catalog (entry+)>]>` is the ordinary spelling of "catalog is a catalog" —
      // and those are TWO DISTINCT DECLARATIONS. The first version of this rule
      // refused them too and lost the declaration entirely: the corpus fixture
      // `xml/dtd-declarations` pins `contains catalog -> catalog` and
      // `xml/conditional-section` pins it again at a different line, so a rule
      // that reads as a blanket invariant and is not one is now caught by a gate.
      //
      // The self-loop guard, and it applies to REFERENCES ONLY.
      //
      // It was `References || Imports`, on the reasoning that a thing cannot
      // reference or import itself. That is sound for a reference — a
      // declaration naming itself is a cycle in the document, not a link — and
      // unsound for an import, because the two ends of an `imports` edge are
      // DIFFERENT KINDS OF THING: `source` is a symbol name and `target` is a
      // path read out of a SYSTEM identifier. When the two strings coincide they
      // still denote a symbol and a file, and the file is real.
      //
      // `<!ENTITY emc2.gif SYSTEM "emc2.gif" NDATA GIF>` names a file called
      // `emc2.gif`. The guard dropped the edge, and dropped it ASYMMETRICALLY:
      // `extractExternalId` had already pushed the `ImportInfo` a few lines
      // earlier, so the file was present in `imports` and absent from the
      // relationship graph — the analyzer contradicting itself inside one call.
      // 46 such edges in the corpus, 4 of them entity external ids and the rest
      // notation external ids (`<!NOTATION GIF SYSTEM "GIF">`).
      //
      // Nothing is lost by dropping the guard from `imports`: there is no
      // "meaningless self-import" for it to prevent, since a file that is named
      // after the declaration that names it is still a second thing.
      if (type === ASTEngine.RelationshipType.References) {
        if (source === target) return
      }
      const key = `${source}\u0000${type}\u0000${target}`
      const line = targetNode ? targetNode.startPosition.row + 1 : undefined
      const role = metadata.role as string | undefined
      const existing = seenRelationships.get(key)
      if (existing) {
        // The graph's edge identity is the triple, so N declarations of the same
        // pair share one edge. Count the collapse rather than losing it silently.
        existing.metadata.occurrences = ((existing.metadata.occurrences as number | undefined) ?? 1) + 1
        // Two RULES can produce one edge, and the collapse must not lose which.
        // `<!ELEMENT catalog (entry+)>` (a content-model reading, so
        // `usage_contextual`) and `<entry/>` (a nesting reading, so `structural`)
        // are the same `contains catalog -> entry` pair, and the first one to fire
        // used to erase the other. The extra roles ride on `alsoRoles` beside the
        // extra lines, on the same principle: count the collapse, do not hide it.
        if (role && role !== existing.metadata.role) {
          const also = (existing.metadata.alsoRoles as string[] | undefined) ?? []
          if (!also.includes(role)) also.push(role)
          existing.metadata.alsoRoles = also
          // X14: `evidenceClass` is the tier of the PRIMARY role, so a consumer
          // asking "is this edge ALSO a usage claim?" had to know the tier table
          // and re-derive it. The roles were recorded and their tiers were not, so
          // `alsoRoles` was present but not QUERYABLE — the one thing a field
          // called "also" exists to be.
          //
          // Measured: 148 of 813 content-model sites carry `structural` on the
          // edge with `dtd_content_model` in `alsoRoles`, which is exactly the
          // 148 a consumer could not tell apart from 665 genuine nesting edges.
          //
          // An ARRAY OF OBJECTS rather than a second map keyed by role, so the
          // order of `alsoRoles` and the order of its tiers cannot disagree — a
          // map would have two independent orderings and no way to pair them
          // without trusting the reader to zip them. Position is the join key,
          // which is why `alsoRoles` is never re-sorted and never deduped
          // independently of this list.
          const tiers = (existing.metadata.alsoRoleTiers as { role: string; tier: string }[] | undefined) ?? []
          if (!tiers.some((t) => t.role === role)) {
            tiers.push({ role, tier: RealXmlAnalyzer.EVIDENCE_TIER[role] ?? "inferred" })
          }
          existing.metadata.alsoRoleTiers = tiers
        }
        // Seed from the EDGE's own line_number, not from a metadata key: the
        // relationship carries `line_number`, so reading `metadata.line` seeded
        // the list empty and the first occurrence's line was dropped. Measured on
        // a three-line fixture: occurrences 3, lines [3,4] — the line 2
        // declaration was unreachable.
        const lines = (existing.metadata.lines as number[] | undefined)
          ?? (existing.line_number !== undefined ? [existing.line_number] : [])
        if (line !== undefined) {
          if (!lines.includes(line)) lines.push(line)
          // The edge's own line is the EARLIEST line the target name is written
          // on, not merely the first one the walk happened to reach. The walk is a
          // LIFO worklist, so it does not visit a document in reading order, and a
          // deferred declaration edge can name a pair an on-the-spot element edge
          // already created: `<!ELEMENT catalog (entry+)>` on line 7 and
          // `<entry/>` on line 10 are one edge, and the DECLARATION site is the
          // better line to navigate to. Taking the first-processed line left this
          // edge pointing at the use.
          if (existing.line_number === undefined || line < existing.line_number) {
            existing.line_number = line
            existing.metadata.line = line
          }
        }
        lines.sort((a, b) => a - b)
        existing.metadata.lines = lines
        return
      }
      const relationship: ASTEngine.UniversalRelationship = {
        source,
        target,
        type,
        confidence: 1,
        line_number: line,
        // M14 Matrix 1d: the tier is a property of the RULE that produced the
        // edge, so it is stamped from a table keyed by that rule's role and an
        // unrecognised role is `inferred` — which is the honest default, because
        // a tier nobody can name is a reading the analyzer supplies rather than
        // one the document states.
        metadata: { ...metadata, occurrences: 1, evidenceClass: (role && RealXmlAnalyzer.EVIDENCE_TIER[role]) || "inferred" },
      }
      seenRelationships.set(key, relationship)
      relationships.push(relationship)
    }

    /** Publishes a name a `contains` edge is about to point at, if it is new. */
    const ensureTargetSymbol = (
      name: string,
      ownerName: string | undefined,
      kind: ASTEngine.SymbolKind,
      node: Node | null,
      metadata: Record<string, any>,
    ): string => {
      if (!name || !node) return name
      // If this document ALREADY published a symbol with this name — as a
      // `class` element, a DTD entity, a notation, a content-model member — then
      // the edge target already resolves, and publishing a second, unowned
      // `type` symbol beside it is a duplicate, not a reference. Measured on a
      // 20-symbol XSD: three such shadows, one per referenced type.
      if (declaredNames.has(name)) return name
      const identity = ownerName ? `${ownerName}\u0000${name}` : name
      if (publishedNames.has(identity)) return name
      publish(
        {
          name,
          kind,
          range: this.nodeToRange(node),
          visibility: "public",
          ownerName,
          ownerKind: ownerName ? ASTEngine.SymbolKind.Type : undefined,
          qualifiedName: ownerName ? `${ownerName}.${name}` : name,
          metadata: { ...metadata, nodeType: node.type },
        },
        identity,
      )
      declaredNames.add(name)
      return name
    }

    // Syntax errors are collected centrally by ASTEngine so the tree-level
    // warning is emitted exactly once; this analyzer never duplicates it. It
    // still COUNTS them, because a symbol published from a file the analyzer
    // then reports as erroneous has to say so on the symbol.

    type WorkItem = { node: Node; ownerName?: string; dtdName?: string; bindDepth?: number; nearestNamedDeclaration?: string }
    const work: WorkItem[] = [{ node: rootNode }]

    while (work.length > 0) {
      const { node, ownerName, dtdName, bindDepth, nearestNamedDeclaration } = work.pop()!
      // Leaving an element's subtree: put the outer namespace map back.
      while (bindingScopes.length > (bindDepth ?? 0)) {
        const scope = bindingScopes.pop()!
        namespaceBindings.clear()
        for (const [k, v] of scope.outer) namespaceBindings.set(k, v)
      }
      if (node.isMissing) {
        missingNodes++
        continue
      }
      if (node.isError) errorNodes++

      if (node.type === "element") {
        const tagNode = this.findDirectChild(node, "STag") || this.findDirectChild(node, "EmptyElemTag")
        const nameNode = tagNode ? this.findDirectChild(tagNode, "Name") : null
        const name = nameNode?.text.trim()
        if (name && tagNode) {
          // Bind this element's own namespaces, resolve what THEY mean, and put
          // the outer map back when this subtree is done.
          bindingScopes.push({ outer: new Map(namespaceBindings) })
          this.rememberNamespaces(tagNode, namespaceBindings)

          const colon = name.indexOf(":")
          const prefix = colon >= 0 ? name.slice(0, colon) : ""
          const localName = colon >= 0 ? name.slice(colon + 1) : name
          const effectiveNamespace = namespaceBindings.get(prefix) ?? (colon < 0 ? namespaceBindings.get("") : undefined)
          const declaration = this.declaredNameOf(effectiveNamespace, localName, tagNode)
          const declaredName = declaration?.name
          const symbolName = declaredName ?? name

          // ── NAMESPACE-PREFIX USE — the `uses` type this lane did not emit ─────
          //
          // An element written with a prefix DEPENDS ON the binding that prefix
          // names: `<xsl:template>` is a `template` in whatever namespace the
          // document's own `xmlns:xsl` binds. That binding is published by THIS
          // analyzer as a `namespace` symbol whose name IS the prefix, owned by the
          // element carrying the `xmlns:` attribute (`extractAttribute` below), so a
          // prefix use has a real in-document declaration to resolve to.
          //
          // THE CONSTRUCT, CHOSEN BY DOABILITY: the alternative candidate was XPath
          // built-in function use (`count()`, `substring()`), and those have NO
          // declaration anywhere — in the project or in its corpus — so every edge
          // would be dangling, which is the class this lane already REFUSES rather
          // than emits (the 724 out-of-file `xsl:call-template` targets). A
          // namespace-prefix use resolves inside the file, and any XSLT or XSD corpus
          // is dense with it.
          //
          // EMITTED ONLY WHEN THE DOCUMENT BINDS THE PREFIX. `namespaceBindings` holds
          // exactly what this file writes (`rememberNamespaces`), so the `xml` and
          // `xmlns` prefixes — which the Namespaces specification binds itself and
          // which `IMPLICIT_PREFIX_BINDINGS` covers for the reference pass — are
          // absent by construction: no in-document declaration exists for the edge to
          // name, and an undeclared prefix is refused, not published.
          //
          // THE DEFAULT NAMESPACE IS OUT OF SCOPE FOR THIS EDGE, stated rather than
          // silently dropped: `xmlns="…"` has no written prefix, so its declaration is
          // published with the empty name and its `contains` edge is skipped by
          // `addRelationship`'s own `if (!source || !target) return` guard. A `uses`
          // edge needs a name to point at, and the default binding has none.
          if (prefix.length > 0 && namespaceBindings.has(prefix)) {
            addRelationship(symbolName, prefix, ASTEngine.RelationshipType.Uses, {
              role: "xml_namespace_prefix_use",
              namespaceUri: namespaceBindings.get(prefix),
              resolvable: "in-document",
            }, nameNode)
          }

          // ── THE NEAREST NAMED DECLARATION ABOVE THIS ELEMENT ──────────────────
          //
          // This exists for two edge types, and it exists because the obvious owner was
          // MEASURED to be fabricated: 100% of `extends` and 90.3% of `calls`.
          //
          // `extends` relates two TYPES and `calls` relates a CALLER TO A CALLEE. XSD writes
          // type derivation as a `base=`
          // attribute on an inline `<xs:extension>`/`<xs:restriction>` (XSD 1.0 Part 1
          // §3.4.2), and that element carries no `name` of its own — so line 824's
          // `symbolName = declaredName ?? name` falls back to the TAG TEXT, and lines
          // 908-925 hand that text to `extractAttribute` as the attribute's owner. The
          // edge came out as:
          //
          //   <xs:simpleType name="SKU">
          //     <xs:restriction base="xs:string">        -> "xs:restriction" -> "string"
          //   <xs:element name="quantity">
          //     <xs:simpleType>
          //       <xs:restriction base="xs:positiveInteger">
          //                                                  -> "xs:restriction" -> "positiveInteger"
          //
          // `xs:restriction` is not a type; it is the schema vocabulary's own word for a
          // type CONSTRUCTOR, and a symbol with that name was published so the edge would
          // have somewhere to hang. Over the full 11,456-file admitted population that was
          // **438 of 438 edges — 100%, with zero sources that a document declares**
          // (`validation/m14/fixtures/xml/derivation-accounting.mts`). It is the same defect
          // class the lane brief names for powershell, which published a wildcard as a symbol
          // name: a name in the graph that no file supports, which `bb_graph`, `bb_impact` and
          // `bb_migrate` then present as a real type.
          //
          // The convention "an attribute belongs to the element it sits on" is CORRECT for
          // `type=` — `<xs:element name="x" type="T">` really does give `x` the type `T` —
          // and wrong only for `base=`, because a derivation element is not a named entity.
          // What is being derived is its nearest ancestor that DECLARES a name. So this
          // tracks that ancestor and `extractAttribute` uses it for `base` and nothing else.
          const isNamedVocabularyDeclaration =
            effectiveNamespace !== undefined
            && RealXmlAnalyzer.DECLARATION_VOCABULARIES[effectiveNamespace]?.has(localName) === true
            && declaredName !== undefined
          const namedDeclarationForChildren = isNamedVocabularyDeclaration ? symbolName : nearestNamedDeclaration

          const elementSymbol: ASTEngine.UniversalSymbol = {
            name: symbolName,
            kind: ASTEngine.SymbolKind.Class,
            // M19 (master review, 2026-09-29): a VOCABULARY DECLARATION is written
            // on its `name=` attribute, not on the tag that opens it, and the two
            // are routinely on DIFFERENT LINES. Measured over the 2,500-file
            // blast radius: 4 of 19,852 declarations reported the tag's line, so
            // a search for the symbol landed on `<xsl:with-param` rather than on
            // `name="content"` a line below. The symbol's range therefore starts
            // at the ATTRIBUTE, while `elementRange` below keeps the structural
            // span so a reader can still find the element itself. Before this the
            // two readings shared one field and one of them had to be wrong.
            //
            // M60 (containment ledger, 2026-10-04): the ANCHOR is right about the
            // line and wrong about the SPAN, and the span is what `contains` is made
            // of. Anchoring the same-line case to the `name=` Attribute put the
            // declaration's range INSIDE its own element, so
            //
            //   <define name="boolean">      symbol `boolean` @ name="boolean"
            //     <choice>                   symbol `choice`  @ <choice>…</choice>
            //
            // produced the edge `boolean -contains-> choice` — which is TRUE — with a
            // target that is not inside the source, and the attribute symbol `name`
            // occupied the identical byte range as the declaration itself.
            // Measured over 300 corpus files: 194 contains edges unverifiable by span
            // nesting because two names shared one range, and 280 more whose source
            // span did not enclose a child the source really does contain. Both are
            // invisible to a resolution rate, which is 100 % on this type.
            //
            // So the all-on-one-line case anchors to the ELEMENT, and the reported LINE
            // cannot move, because that is exactly the condition under which the
            // element's row and the attribute's row are the same row. The other two
            // shapes keep the Attribute / AttValue anchor and M19 exactly as measured —
            // at the cost of leaving their containment unverifiable, which is 4 of
            // 19,852 declarations and is declared rather than rounded away.
            range: declaration
              ? this.nodeToRange(declaration.allOnOneLine ? node : declaration.nameNode)
              : this.nodeToRange(node),
            visibility: "public",
            ownerName,
            ownerKind: ownerName ? ASTEngine.SymbolKind.Class : undefined,
            qualifiedName: ownerName ? `${ownerName}.${symbolName}` : symbolName,
            metadata: {
              nodeType: "element",
              isXmlElement: true,
              tagName: name,
              isSchemaConstruct: this.isSchemaConstruct(name),
              // The DECLARED name, when the vocabulary puts it in the `name`
              // attribute. `tagName` stays the tag, so the structural reading is
              // carried rather than overwritten.
              ...(declaration
                ? { isVocabDeclaration: true, declaredName: declaration.name, declarationKind: localName, declaredByAttribute: declaration.attribute, namespaceUri: effectiveNamespace, elementRange: this.nodeToRange(node) }
                : {}),
            },
          }
          publish(elementSymbol, ownerName ? `${ownerName}\u0000${symbolName}` : symbolName)
          declaredNames.add(symbolName)
          // The document element is the file's own symbol — see `documentElementName`.
          if (documentElementName === undefined && ownerName === undefined) documentElementName = symbolName

          // ── INCLUSION: the `part_of` construct, in TWO XML vocabularies ───────
          //
          // XInclude (`<xi:include href="x2.xml"/>`) and XSLT's stylesheet inclusion
          // (`<xsl:include href="part.xsl"/>`) are the SAME relation written in two
          // vocabularies: the named document's content is SPLICED INTO this document
          // at the directive's position — XInclude 1.0 §4.1 replaces the include
          // element with the included content, and XSLT 1.0 §2.6.1 treats the
          // included stylesheet's content "as if it were literally included" at that
          // point. In both cases the included document is a FRAGMENT of the including
          // one: it shares the including document's single scope, contributes no
          // module of its own, and cannot be resolved as a separate unit once
          // included. That is the `part_of` contract in `src/ast/types.ts` word for
          // word, and it is the same construct class as cpp's `#include "…"`,
          // fsharp's `#load`, php's `include`/`require`, erlang's `-include` and
          // typescript's `/// <reference path>` — every one a directive that splices
          // a FILE into this unit.
          //
          // RUNG R3, NO GRAMMAR CHANGE, for BOTH: each construct is a NAMESPACED
          // ELEMENT, so the pinned grammar already parses it as an ordinary `element`
          // with an `Attribute` href — the same nodes every other element uses.
          // Nothing about either is invisible to the parser (unlike, say, a directive
          // the grammar lexes as a comment), so the ladder stops here: R1/R2 would
          // buy nothing.
          //
          // DETECTION IS BY RESOLVED NAMESPACE AND ELEMENT NAME, never by the written
          // prefix: `xi` and `xsl` are conventions, not syntax. `effectiveNamespace`
          // is computed from the document's own `xmlns` declarations
          // (`rememberNamespaces`), so a document binding the vocabulary to any
          // prefix, or to the default namespace, is read the same way — and an
          // `<include>` in NO namespace is read as nothing, which is what it is.
          //
          // ── XInclude's `href`, and only `href` ────────────────────────────────
          // XInclude 1.0 §5.1 gives the include element four attributes — `href`
          // (the target), `parse` (xml|text), `xpointer` (a FRAGMENT selector within
          // the target), and `encoding` (for text). `xpointer` selects a PART OF the
          // included file; it is not the file, so it is not a second target and is
          // not read here.
          //
          // `parse="text"`: DECIDED — still `part_of`. A text inclusion splices the
          // target's BYTES as character data instead of its element content, but it
          // is the same relation: another file's content becomes part of THIS
          // document at this point, shares its scope, and contributes no module.
          // The distinction is recorded on the row as `parseMode`, so a consumer
          // that needs parsed content can filter, and nothing is silently mixed.
          //
          // ── XSLT's `xsl:import` is NOT this relation ──────────────────────────
          // XSLT 1.0 §2.6.2: an IMPORTED stylesheet is a separate module whose
          // definitions are available with LOWER import precedence and may be
          // overridden by the importing stylesheet's own — a module import that
          // creates binding scope, which is the `imports` relation and not a splice.
          // The two are distinguished HERE, at the one place that sees both, because
          // a graph that reads both as one label sees a coupling twice and cannot say
          // which is which. `xsl:import` therefore emits `imports` with its file path
          // as the target (a path is what an import names), and never `part_of`.
          //
          // THE DIRECTION IS THE DIRECTIVE'S OWN (types.ts:167-190): source is the
          // file carrying the directive — here the DOCUMENT ELEMENT, since XML
          // publishes no file-level symbol — and the target is what it names.
          // `partRole` is MANDATORY on every `part_of` row: `"library"` because
          // this document is the host that includes the part, exactly as erlang's
          // `-include` and fsharp's `#load` rows are. XML has no `part of` spelling,
          // so XML never produces the `"part"` half.
          //
          // THE TARGET IS A SYMBOL, NOT A PATH — the measured cpp result: a PATH
          // target resolved 0 of 4,612 `part_of` edges (100% unresolved) because the
          // arbiter resolves TARGET STRINGS AGAINST SYMBOL NAMES and has no space for
          // a path. The contract permits either ("the part's file or its module
          // symbol"); only the symbol can bind. So the target is the included
          // document's module STEM — basename without directory and extension
          // (`sections/intro.xml` -> `intro`) — and the written path is kept in
          // `metadata.partPath` so file identity survives.
          //
          // A REMOTE href is REFUSED, on the same rule the `imports` edges use: a
          // target outside this project cannot be a file claim the arbiter could
          // ever confirm, and the stem of a URL names nothing here. The refusal is
          // counted in the census rather than converted to a dangling row.
          const isXIncludeElement =
            effectiveNamespace === RealXmlAnalyzer.XINCLUDE_NAMESPACE && localName === "include"
          const isXsltIncludeElement =
            effectiveNamespace === "http://www.w3.org/1999/XSL/Transform" && localName === "include"
          const isXsltImportElement =
            effectiveNamespace === "http://www.w3.org/1999/XSL/Transform" && localName === "import"
          if (isXIncludeElement || isXsltIncludeElement) {
            const hrefAttr = this.findDirectAttribute(tagNode, "href")
            const hrefPath = (this.attributeValueOf(tagNode, "href") ?? "").trim()
            if (hrefAttr && hrefPath.length > 0 && !this.isRemoteUri(hrefPath)) {
              const partSymbol = RealXmlAnalyzer.includedModuleStem(hrefPath)
              if (partSymbol.length > 0) {
                addRelationship(documentElementName ?? symbolName, partSymbol, ASTEngine.RelationshipType.PartOf, {
                  // The VOCABULARY rides on the role, so a consumer can tell the two
                  // inclusion channels apart without re-deriving namespace bindings.
                  role: isXIncludeElement ? "xinclude_part" : "xslt_include_part",
                  // Mandatory, per `src/ast/types.ts` — see the block above.
                  partRole: "library",
                  // THE PATH IS EVIDENCE, THE STEM IS THE TARGET. Keeping both is
                  // what makes the difference checkable instead of inferred.
                  partPath: hrefPath,
                  partSymbol,
                  // XInclude alone can spell a TEXT inclusion; XSLT's include is
                  // always a parsed stylesheet, so the field is present only where
                  // the vocabulary gives it a value.
                  ...(isXIncludeElement
                    ? { parseMode: (this.attributeValueOf(tagNode, "parse") ?? "") === "text" ? "text" : "xml" }
                    : {}),
                  // The written element, so the construct is identified on the row
                  // without the consumer having to know the namespace URI.
                  elementName: name,
                  isFileInclusion: true,
                  // A part is NOT an import (the contract keeps them distinct): the
                  // included content does not create an import binding, it becomes
                  // this document's content.
                  isImport: false,
                }, this.findDirectChild(hrefAttr, "AttValue"))
              }
            }
          } else if (isXsltImportElement) {
            // `xsl:import` is a MODULE IMPORT (XSLT 1.0 §2.6.2): the imported
            // stylesheet's definitions are in scope with lower precedence, which is
            // an import and not a splice. Target is the written file PATH — the one
            // relationship whose target is a path (`kindRulings.imports`) — and the
            // resolvability class is stamped exactly as `schemaLocation` stamps it.
            const hrefAttr = this.findDirectAttribute(tagNode, "href")
            const hrefPath = (this.attributeValueOf(tagNode, "href") ?? "").trim()
            if (hrefAttr && hrefPath.length > 0 && !this.isRemoteUri(hrefPath)) {
              addRelationship(documentElementName ?? symbolName, hrefPath, ASTEngine.RelationshipType.Imports, {
                role: "xslt_stylesheet_import",
                attributeName: "href",
                // A module import, and the row says so rather than leaving a consumer
                // to infer it from the element name.
                importKind: "stylesheet",
                resolvable: this.importTargetClass(hrefPath),
              }, this.findDirectChild(hrefAttr, "AttValue"))
            }
          }

          // An `xsl:template name="X"` is the only thing a `calls` edge may name.
          if (declaration && effectiveNamespace === "http://www.w3.org/1999/XSL/Transform" && localName === "template") {
            declaredTemplateNames.add(symbolName)
          }
          // A MATCH-BASED `xsl:template`, collected for the `overrides` pass below.
          //
          // This is a separate condition from the one above on purpose. A template
          // carrying `match` and no `name` has `declaration === null`, so
          // `symbolName` falls back to the TAG name and every match-based template in
          // a stylesheet publishes the SAME symbol, `xsl:template`. That is correct
          // for containment and useless for identity: two templates that XSLT 1.0
          // §5.5 makes replace one another cannot be told apart if they share a name.
          //
          // Measured over the full 11,456-file admitted population, 3 sites in 3 files
          // declare two templates competing at the same match/mode/priority — e.g.
          // `libxslt/tests/docbook/fo/toc.xsl` lines 180 and 190, both
          // `<xsl:template match="*" mode="toc.for.section">`. §5.5: "It is an error if
          // a stylesheet contains more than one template with the same match and same
          // import precedence", and the later one is the one that runs. The lane had
          // RULED `overrides` inapplicable; the corpus overturned that ruling and
          // `script/m14/ontology-coverage-gate.ts` reports it FALSIFIED, so the type
          // is emitted rather than re-ruled.
          if (effectiveNamespace === "http://www.w3.org/1999/XSL/Transform" && localName === "template") {
            const matchAttr = this.findDirectAttribute(tagNode, "match")
            if (matchAttr) {
              const matchValue = this.attributeValueOf(tagNode, "match") ?? ""
              const modeValue = this.attributeValueOf(tagNode, "mode") ?? ""
              const priorityValue = this.attributeValueOf(tagNode, "priority") ?? ""
              // The identity XSLT 1.0 §5.5 compares is the (pattern, mode, priority)
              // triple, and it is the only identity a match-based template HAS.
              competingTemplates.push({
                key: `${matchValue}|${modeValue}|${priorityValue}`,
                declaredName: declaration ? symbolName : "",
                match: matchValue,
                mode: modeValue,
                priority: priorityValue,
                node,
                anchorNode: matchAttr,
                ownerName,
              })
            }
          }

          if (ownerName) {
            addRelationship(ownerName, symbolName, ASTEngine.RelationshipType.Contains, {
              role: "xml_element",
              ...(declaration ? { tagName: name, declarationKind: localName } : {}),
            // M60 requires the edge's line to be the line the TARGET NAME is
            // written on, and `addRelationship` already takes that node for
            // exactly this reason (M59.A7). This call site was passing the
            // ELEMENT, so a multi-line declaration pointed one line too high.
            }, declaration ? declaration.nameNode : node)
          }

          for (let i = 0; i < tagNode.namedChildCount; i++) {
            const child = tagNode.namedChild(i)
            if (!child || child.type !== "Attribute") continue
            this.extractAttribute(
              child,
              symbolName,
              symbols,
              addRelationship,
              publishedNames,
              declaredNames,
              namespaceBindings,
              referenceCandidates,
              ensureTargetSymbol,
              localName,
              effectiveNamespace,
              callCandidates,
              derivationCandidates,
              compositionCandidates,
              ownerName,
              nearestNamedDeclaration,
              isNamedVocabularyDeclaration ? symbolName : undefined,
            )
          }

          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child && child !== tagNode) work.push({ node: child, ownerName: symbolName, dtdName, bindDepth: bindingScopes.length, nearestNamedDeclaration: namedDeclarationForChildren })
          }
          continue
        }
      }

      if (node.type === "doctypedecl") {
        const nameNode = this.findDirectChild(node, "Name")
        const positionedName = this.isPositionedDeclarationName(node, nameNode) ? nameNode!.text.trim() : undefined
        const currentDtdName = positionedName || dtdName
        if (positionedName) {
          publish(
            {
              name: positionedName,
              kind: ASTEngine.SymbolKind.Type,
              range: this.nodeToRange(node),
              visibility: "public",
              metadata: { nodeType: node.type, isDoctype: true, dtdName: positionedName },
            },
            positionedName,
          )
          declaredNames.add(positionedName)
        }

        const externalId = this.findDirectChild(node, "ExternalID")
        if (externalId && currentDtdName) {
          this.extractExternalId(externalId, currentDtdName, "doctype_external_id", addRelationship, imports)
        }

        for (let i = node.namedChildCount - 1; i >= 0; i--) {
          const child = node.namedChild(i)
          if (child && child !== nameNode && child !== externalId) work.push({ node: child, ownerName, dtdName: currentDtdName })
        }
        continue
      }

      if (node.type === "elementdecl") {
        const nameNode = this.findDirectChild(node, "Name")
        const name = nameNode?.text.trim()
        if (name) {
          publish(
            {
              name,
              kind: ASTEngine.SymbolKind.Type,
              range: this.nodeToRange(node),
              visibility: "public",
              ownerName: dtdName,
              ownerKind: dtdName ? ASTEngine.SymbolKind.Type : undefined,
              metadata: { nodeType: node.type, isDtdElementDeclaration: true, dtdName },
            },
            dtdName ? `${dtdName}\u0000${name}` : name,
          )
          declaredNames.add(name)
          if (dtdName) addRelationship(dtdName, name, ASTEngine.RelationshipType.Contains, { role: "dtd_element_declaration" }, nameNode)

          // The CONTENT MODEL. `<!ELEMENT a (b, (c|d)+)>` declares that `a`
          // admits `b`, `c` and `d`. Every one of those names is in the tree;
          // each gets a `contains` edge AND a symbol, so the edge resolves.
          const contentSpec = this.findDirectChild(node, "contentspec")
          if (contentSpec) {
            for (const member of this.descendantsOfType(contentSpec, "Name")) {
              const memberName = member.text.trim()
              if (!memberName) continue
              shadowCandidates.push({
                name: memberName,
                ownerName: dtdName,
                node: member,
                metadata: { isDtdContentModelMember: true, isDoctype: true, dtdName },
                edge: { source: name, role: "dtd_content_model", dtdName },
              })
            }
          }
        }
      }

      if (node.type === "AttlistDecl") {
        const elementName = this.findDirectChild(node, "Name")?.text.trim()
        if (elementName) {
          for (let i = 0; i < node.namedChildCount; i++) {
            const attDef = node.namedChild(i)
            if (!attDef || attDef.type !== "AttDef") continue
            const attrNameNode = this.findDirectChild(attDef, "Name")
            const attrName = attrNameNode?.text.trim()
            if (!attrName) continue
            const defaultDecl = this.findDirectChild(attDef, "DefaultDecl")
            const attrType = attDef.namedChildCount > 0
              ? this.findFirstNamedChild(attDef, new Set(["StringType", "TokenizedType", "Enumeration", "NotationType"]))
              : null
            publish(
              {
                name: attrName,
                kind: ASTEngine.SymbolKind.Property,
                range: this.nodeToRange(attDef),
                visibility: "public",
                ownerName: elementName,
                ownerKind: ASTEngine.SymbolKind.Type,
                metadata: {
                  nodeType: "AttDef",
                  isDtdAttributeDeclaration: true,
                  dtdElement: elementName,
                  attributeType: attrType?.text,
                  defaultDeclaration: defaultDecl?.text,
                },
              },
              `${elementName}\u0000${attrName}`,
            )
            addRelationship(elementName, attrName, ASTEngine.RelationshipType.Contains, { role: "dtd_attribute_declaration" }, attrNameNode)

            // M18 (ATTLIST-default round): AN ATTRIBUTE'S DEFAULT IS A USE OF
            // WHATEVER IT IS BUILT FROM. `<!ATTLIST foo bar CDATA
            // "&lt;&gt;&quot;">>` says `bar`'s default value is assembled from
            // `lt`, `gt` and `quot`, and an attribute cannot be given its default
            // without expanding them. That claim was dropped: an `EntityRef` was
            // only collected under an OWNING ELEMENT, and a DTD declaration has no
            // element above it — the same structural reason the entity
            // replacement-text and parameter-reference rounds hit, and the third
            // instance of it.
            //
            // THE OWNER IS THE ATTRIBUTE, not the element the ATTLIST is about.
            // That is what makes the ruling derivable rather than a preference: the
            // default is a property of `bar`, so `bar` is what depends on `lt`, and
            // it is consistent with the `contains foo -> bar` edge this block
            // already publishes for the declaration itself. Attaching it to `foo`
            // instead would claim `foo` has a dependency its own declaration does
            // not mention.
            //
            // Measured by `script/m12/xml-entity-accounting.mts`, which is the
            // accounting that found it: 10 of the then-21-site residual, across 4
            // files. 9 are the PREDEFINED entities — the same `&lt; &gt; &quot;`
            // M18 made `builtin`, so these are resolvable, not dangling. The tenth
            // is libxml2's `test/errors/rec_att_default.xml`, where `&a;` expands
            // to `&b;` and `&b;` back to `&a;`; that file is an infinite-recursion
            // conformance probe, and publishing the reference is still correct —
            // the cycle is a property of the document, not a parse failure — so it
            // is labelled `recovery` rather than refused.
            if (defaultDecl) {
              const stack: Node[] = [defaultDecl]
              while (stack.length > 0) {
                const n = stack.pop()!
                if (n.type === "EntityRef") {
                  const text = n.text.trim()
                  if (text.length > 2 && text.startsWith("&") && text.endsWith(";")) {
                    const ref = text.slice(1, -1)
                    if (ref.length > 0) {
                      entityReferenceCandidates.push({ ownerName: attrName, name: ref, node: n, textNode: n })
                    }
                  }
                  continue
                }
                for (let i = n.namedChildCount - 1; i >= 0; i--) {
                  const c = n.namedChild(i)
                  if (c) stack.push(c)
                }
              }
            }

            // `<!ATTLIST gif src NOTATION (gif|jpg) #IMPLIED>` declares a
            // dependency on two NOTATIONS. Those names are declarations too.
            for (const notation of this.descendantsOfType(attDef, "NotationType")) {
              for (const notationName of this.descendantsOfType(notation, "Name")) {
                const target = notationName.text.trim()
                if (!target) continue
                shadowCandidates.push({
                  name: target,
                  ownerName: dtdName,
                  node: notationName,
                  metadata: { isDtdNotation: true, dtdName },
                  edge: { source: elementName, role: "dtd_notation_reference", dtdName },
                })
              }
            }
          }
        }
      }

      // ── entity and notation declarations ─────────────────────────────────────
      // `<!ENTITY e "v">`, `<!ENTITY % pe SYSTEM "common.dtd">` and
      // `<!NOTATION gif SYSTEM "image/gif">` are first-class DTD declarations,
      // and a parameter entity with an ExternalID is a real import of a file.
      if (node.type === "GEDecl" || node.type === "PEDecl" || node.type === "NotationDecl") {
        const nameNode = this.findDirectChild(node, "Name")
        const name = nameNode?.text.trim()
        const isParameter = node.type === "PEDecl"
        const isNotation = node.type === "NotationDecl"
        if (name) {
          // NOTE: an entity, a notation and an element may legitimately share a
          // name — libxml2's `id3.xml` has both `<!ELEMENT dest EMPTY>` and
          // `<!ENTITY dest SYSTEM "dtds/destfoo.ent">` — and BOTH are real
          // declarations, so this publishes unconditionally. The duplicate that
          // genuinely had to go was the SHADOW from `NDATA`/`NOTATION`, where the
          // same notation is named once as a declaration and once as a mention;
          // that is decided in the deferred shadow pass, which publishes only
          // when nothing else published the name.
          {
            publish(
              {
                name,
                kind: ASTEngine.SymbolKind.Type,
                range: this.nodeToRange(node),
                visibility: "public",
                ownerName: dtdName,
                ownerKind: dtdName ? ASTEngine.SymbolKind.Type : undefined,
                metadata: {
                  nodeType: node.type,
                  isDtdEntityDeclaration: true,
                  isDtdParameterEntity: isParameter,
                  isDtdNotationDeclaration: isNotation,
                  dtdName,
                },
              },
              dtdName ? `${dtdName}\u0000${name}` : name,
            )
          }
          declaredNames.add(name)
          if (dtdName) {
            addRelationship(dtdName, name, ASTEngine.RelationshipType.Contains, {
              role: isParameter ? "dtd_parameter_entity_declaration" : isNotation ? "dtd_notation_declaration" : "dtd_entity_declaration",
              dtdName,
            }, nameNode)
          }

          // `PUBLIC "pubid"` WITH NO SYSTEM LITERAL NAMES NO FILE, so it is not an
          // ExternalID and there is nothing to import. This used to read
          // `ExternalID || (isNotation ? PublicID : null)`, and the `PublicID` branch is
          // what produced the corpus's one fabricated `imports` edge:
          //
          //   libxslt/tests/general/bug-52.xml
          //     <!NOTATION GIF PUBLIC "GIF">
          //     <!ENTITY graphic SYSTEM "graphic.gif" NDATA GIF>
          //   ->  GIF -imports-> GIF  role=notation_external_id  confidence=1
          //
          // The grammar makes the two shapes distinct nodes, and the distinction is the
          // whole point: `SYSTEM "graphic.gif"` is an `ExternalID` with a `SystemLiteral`,
          // while `PUBLIC "GIF"` is a `PublicID` with a `PubidLiteral` and nothing else.
          // XML's own grammar allows `PUBLIC PubidLiteral` with no system literal
          // precisely so a parser can resolve it from a catalogue — a symbolic name, not
          // a path. Reading it as one is the same defect the powerShell round removed
          // from `New-Object $type`: a value that is not a file published as a target.
          //
          // Measured both ways by `validation/m14/fixtures/xml/public-id-census.mts`, and
          // the two agree, which is what makes this fix exactly scoped rather than a
          // guess: 299 ExternalID/PublicID nodes over 11,552 files, 298 with a
          // SystemLiteral and 1 without, and 469 `imports` edges of which 298 carry
          // `externalIdKind: "system"` and 1 carries `"public"` — that same edge. The
          // SystemLiteral path needs no change; the count matches to the edge.
          const externalId = this.findDirectChild(node, "ExternalID")

          if (externalId) {
            this.extractExternalId(
              externalId,
              name,
              isParameter ? "parameter_entity_external_id" : isNotation ? "notation_external_id" : "entity_external_id",
              addRelationship,
              imports,
            )
          }

          // `<!ENTITY logo SYSTEM "l.png" NDATA png>` points at a notation.
          const ndata = this.findDirectChild(node, "NDataDecl")
          const ndataName = ndata ? this.findDirectChild(ndata, "Name") : null
          if (ndataName) {
            const target = ndataName.text.trim()
            if (target) {
              shadowCandidates.push({
                name: target,
                ownerName: dtdName,
                node: ndataName,
                metadata: { isDtdNotation: true, dtdName },
                edge: { source: name, role: "dtd_ndata_notation", dtdName },
              })
            }
          }

          // M18 (accounting round): AN ENTITY'S REPLACEMENT TEXT IS ITS OWN
          // DOCUMENT. `<!ENTITY laugh1 "&laugh0;&laugh0;">` makes a real claim —
          // `laugh1` cannot be expanded without `laugh0` — and the claim was being
          // dropped, because an `EntityRef` was only collected when it sat under
          // an OWNING ELEMENT (`if (node.type === "EntityRef" && ownerName)`) and
          // the replacement text of a DTD declaration has no element above it.
          //
          // Found by `script/m12/xml-entity-accounting.mts`, the accounting check
          // that exists precisely because the collapse count and the site count
          // were never connected: 11,940 `EntityRef` sites, 11,289 accounted for,
          // and a **651-site shortfall concentrated in exactly this shape** — 611
          // of them (16 files) inside entity replacement text. libxml2's
          // `test/recurse/lol_ig_content.xml` is the extreme: 147 sites, 1 edge.
          //
          // The owner is the DECLARING ENTITY — not the DTD, and not an element —
          // because the dependency belongs to the entity: `laugh1` uses `laugh0`.
          // Collected here rather than left to the generic walk, which is correct
          // about what it sees and has no owner to give it in this position.
          // A parameter entity is excluded: `%pe;` in a replacement text is a
          // `PEReference`, a different construct with a different ruling, and
          // conflating the two would be the same defect one level down.
          // NOT restricted to general entities. The first version guarded this
          // with `!isParameter` to avoid conflating an `EntityRef` with a
          // `PEReference`, and the guard was over-broad: an `EntityRef` inside a
          // PARAMETER entity's replacement text is still an `EntityRef`, and it is
          // still a real reference from that entity — libxml2's `test/valid/t8a.xml`
          // writes `<!ENTITY % deftest '&lt;!ELEMENT test (#PCDATA) >'>`, whose
          // `&lt;` is a predefined reference the document genuinely makes. The
          // construct that needed separating is `%pe;`, which arrives as a
          // `PEReference` node and is not collected here at all.
          {
            const value = this.findDirectChild(node, "EntityValue")
            if (value) {
              const stack: Node[] = [value]
              while (stack.length > 0) {
                const n = stack.pop()!
                if (n.type === "EntityRef") {
                  const text = n.text.trim()
                  if (text.length > 2 && text.startsWith("&") && text.endsWith(";")) {
                    const ref = text.slice(1, -1)
// The name is a SUBSTRING OF A FILE ALREADY IN MEMORY, so it needs no length
                  // cap of its own: a cap here cannot bound anything the file size has
                  // not already bounded. The 256 that used to be here dropped legal
                  // names while the DECLARATION of the same name was published with no
                  // cap at all, so the graph carried `<!ENTITY very_long…>` as a symbol
                  // and none of its uses — libxml2's `result/bigentname.xml` names one
                  // 3,965 characters long, and both its uses vanished. A guard whose only
                  // effect is to disagree with the guard on the other side of the same
                  // fact is a defect, not a defence.
                  if (ref.length > 0) {
                      entityReferenceCandidates.push({ ownerName: name, name: ref, node: n, textNode: n })
                    }
                  }
                  continue
                }
                for (let i = n.namedChildCount - 1; i >= 0; i--) {
                  const c = n.namedChild(i)
                  if (c) stack.push(c)
                }
              }
            }
          }
        }
      }

      if (node.type === "PI") {
        const targetNode = this.findDirectChild(node, "PITarget")
        const target = targetNode?.text.trim()
        // `xml` is reserved: the grammar makes it an XMLDecl, and a PI target
        // that lower-cases to it is a declaration, not an instruction.
        if (target && target.toLowerCase() !== "xml") {
          publish(
            {
              name: target,
              kind: ASTEngine.SymbolKind.Module,
              range: this.nodeToRange(node),
              visibility: "public",
              ownerName,
              ownerKind: ownerName ? ASTEngine.SymbolKind.Class : undefined,
              metadata: { nodeType: node.type, isProcessingInstruction: true, target },
            },
            ownerName ? `${ownerName}\u0000${target}` : target,
          )
          if (ownerName) addRelationship(ownerName, target, ASTEngine.RelationshipType.Contains, { role: "processing_instruction" }, targetNode)
        }
      }

      // ── `<?xml-stylesheet …?>` and `<?xml-model …?>` ────────────────────────
      // The grammar's external scanner turns these into their own node types, so
      // the `PI` branch above never sees them. `href` on either is a FILE
      // reference: the XSLT / RelaxNG linkage between two files in a project.
      if (node.type === "StyleSheetPI" || node.type === "XmlModelPI") {
        const label = node.type === "StyleSheetPI" ? "xml-stylesheet" : "xml-model"
        publish(
          {
            name: label,
            kind: ASTEngine.SymbolKind.Module,
            range: this.nodeToRange(node),
            visibility: "public",
            metadata: { nodeType: node.type, isProcessingInstruction: true, target: label, pseudoInstruction: true },
          },
          label,
        )
        for (let i = 0; i < node.namedChildCount; i++) {
          const pseudo = node.namedChild(i)
          if (!pseudo || pseudo.type !== "PseudoAtt") continue
          const pseudoNameNode = this.findDirectChild(pseudo, "Name")
          const valueNode = this.findDirectChild(pseudo, "PseudoAttValue")
          const attributeName = pseudoNameNode?.text.trim()
          if (!attributeName) continue
          const value = valueNode ? this.unquote(valueNode.text).trim() : undefined
          if (attributeName === "href" && value) {
            // A REMOTE href names a file outside this project, and that is the claim the gate can
            // verify least ambiguously: the key space cannot answer a URI, and `verifyExternalClaim`
            // returns `externalUnverified` for a path-like target rather than refuting it. A
            // `file`-class href is NOT marked — see the note on the count census; a file claim
            // REFUTES when no candidate is an admitted file, and `extFAIL` must stay 0.
            const targetClass = this.importTargetClass(value)
            addRelationship(label, value, ASTEngine.RelationshipType.Imports, {
              role: "processing_instruction_href",
              attributeName,
              resolvable: targetClass,
              ...(targetClass === "external" ? { isExternalTarget: true } : {}),
            }, valueNode)
            imports.push({
              module: value,
              path: value,
              importType: "xml-stylesheet",
              range: this.nodeToRange(valueNode ?? pseudo),
              metadata: { instruction: label, attributeName },
            })
          } else {
            publish(
              {
                name: attributeName,
                kind: ASTEngine.SymbolKind.Property,
                range: this.nodeToRange(pseudo),
                visibility: "public",
                ownerName: label,
                ownerKind: ASTEngine.SymbolKind.Module,
                metadata: { nodeType: pseudo.type, isPseudoAttribute: true, value },
              },
              `${label}\u0000${attributeName}`,
            )
            addRelationship(label, attributeName, ASTEngine.RelationshipType.Contains, { role: "pseudo_attribute" }, pseudoNameNode)
          }
        }
      }

      // M18: an entity USE in content. Collected, not decided — the declaration
      // may come later, and the DTD's own declarations are resolved in the
      // deferred pass with everything else.
      if (node.type === "EntityRef" && ownerName) {
        const text = node.text.trim()
        // `&name;` — the name is between the ampersand and the semicolon, and it
        // is written in the SOURCE, so the line below is the name's line and the
        // M60 rule is satisfied by construction rather than by a convention.
        if (text.length > 2 && text.startsWith("&") && text.endsWith(";")) {
          const name = text.slice(1, -1)
          // Same reasoning as the entity-replacement-text path: no length cap,
          // because the name is bounded by the file and the declaration side has
          // none either.
          //
          // The SOURCE is `nearestNamedDeclaration`, the same re-base the
          // `attribute_qname_reference` pass got, and for the same reason. The node
          // here is CONTENT, so its owner is whatever element encloses the text:
          // `<xsl:if>&gt;</xsl:if>` inside `<xsl:template name="row">` is used by
          // `row`, and the edge said `xsl:if` — the instruction's own tag, an entity
          // no document declares. The work item's `nearestNamedDeclaration` already
          // means self-or-ancestor, so a `use` written directly in a named
          // declaration keeps its source (`row -> amp`) and only the case with no
          // name in scope falls back to the enclosing element, which is the value
          // that was there before. Measured: 158 `references` edges still carried a
          // vocabulary tag as source after the attribute pass alone, and this was
          // the largest remaining class among them.
          if (name.length > 0) entityReferenceCandidates.push({ ownerName: nearestNamedDeclaration ?? ownerName, name, node, textNode: node })
        }
      }

      // M18 (PEReference round): A PARAMETER ENTITY REFERENCE IS A USE, and the
      // 24 corpus sites are not a corner.
      //
      // `<!DOCTYPE root [ <!ENTITY % defroot '…'> %defroot; ]>` is how a DTD pulls
      // in another one: `%defroot;` expands, and the expansion's markup becomes part
      // of this DTD. That is the same fact `entity_external_id` already records for
      // `<!ENTITY % pe SYSTEM "common.dtd">`, reached by reference instead of by
      // ExternalID — and it was recorded only for the ExternalID form. So the graph
      // could say "this document imports common.dtd" and nothing at all about
      // `%defroot;`, which is the dependency the author actually wrote.
      //
      // The OWNER is the DOCTYPE's name, not an element: a parameter reference in
      // the internal subset has no element above it, exactly as an `EntityRef` in
      // replacement text had none. That was the X7 shape — a claim the document
      // makes, dropped because there was nothing obvious to attach it to — and it
      // is why these 24 sites produced no edge at all.
      //
      // The three shapes the corpus actually contains, and the ruling for each:
      //
      //   - 21 sites are a PEReference that is a DIRECT CHILD of `doctypedecl`.
      //     That position is precisely "the external subset is being pulled in
      //     here", so these are references and are published. Measured across
      //     t8/t8a/t9/t9a/index/huge/pe-latin1/lol_param/lol_ep and one
      //     PEDecl-nested case.
      //   - 1 site is `%global-attributes;` inside a `PEDecl`'s `EntityValue`: a
      //     parameter entity's replacement text invoking another. Also a real use,
      //     and the owner is the DECLARING ENTITY for the same reason an
      //     `EntityRef` in a `GEDecl`'s replacement text is.
      //   - 5 sites are under an `ERROR` root in libxml2's deliberately malformed
      //     corpus (`%xx;`, `% zz '&#60;`, `%a;`, `%elem;`, `%z;`). These are
      //     conformance probes for broken input, and the repair-labelling contract
      //     — `xml/recovery-labelling`, which pins that a symbol or edge from a
      //     damaged file is KEPT and LABELLED — is why they are not simply
      //     skipped. They are published with `recovery: true`, so a consumer can see
      //     a document asserted a dependency it never validly expressed.
      if (node.type === "PEReference") {
        const text = node.text.trim()
        if (text.length > 1 && text.startsWith("%")) {
          // `%name;` is a reference; `% name` followed by a quoted replacement is
          // the parameter-entity VALUE form and names nothing, which is why the
          // corpus contains both `%xx;` and `% zz '&#60;` and only the first is a
          // use. The semicolon is the discriminator, and requiring it is what stops
          // a literal `%` in replacement text becoming a name.
          //
          // MEASURED, not assumed — `validation/m14/fixtures/xml/pereference-shape-probe.mts`
          // runs three candidate predicates over every `PEReference` node it can
          // obtain and prints both verdicts per node. The two guards above are BOTH
          // load-bearing, which the prose here did not previously show:
          //
          //   shape                            semicolon  whitespace  published name
          //   `%pe;`  in an internal subset    yes        no         pe      <- the reference
          //   `% zz '&#60;`  (value form)      yes        YES        (none)  <- must stay dropped
          //   `%pe`   in <!ELEMENT %pe EMPTY>  NO         no         (none)  <- must stay dropped
          //
          // The third row is why the semicolon test cannot be relaxed: the grammar's
          // `PEReference` is `"%" Name ";"`, but on `<!ELEMENT %pe EMPTY>` — where the
          // semicolon is missing — error recovery still yields a `PEReference` node
          // whose single child is a `Name`. Reading that child publishes a use of `pe`
          // from a document that never wrote `%pe;`.
          //
          // So the whitespace question below stays a question about TEXT, and it is
          // the last thing in this analyzer that is. The reason is measured too: the
          // whitespace guard is only reachable on shapes where the recovered node's
          // structure does NOT decide the answer, which is exactly the case a
          // tree-walk cannot express. Read on 11 obtainable nodes (4 fixture, 7
          // synthetic, 0 corpus — see the probe's `corpus.counts`), replacing this
          // test with `Name`-child lookup disagreed on 3 and was wrong on 2 of them.
          const semi = text.indexOf(";")
          if (semi > 1) {
            const ref = text.slice(1, semi).trim()
            const isValueForm = ref.length === 0 || RealXmlAnalyzer.containsEcmaWhitespace(ref)
            // Is this reference inside an ENTITY'S REPLACEMENT TEXT? It has to be
            // answered by walking UP — the first version asked the `PEReference`
            // node for a direct `EntityValue` child, which a reference never has,
            // so the test was always false and every replacement-text reference
            // silently took the DOCTYPE as its owner. libxml2's
            // `result/valid/index.xml` has `%global-attributes;` inside a `PEDecl`
            // and was published as `NewsML -> global-attributes` when the owner
            // should be the entity that uses it.
            const inEntityValue = this.withinEntityValue(node)
            if (!isValueForm && ref.length > 0) {
              const ownerForRef = inEntityValue ? (this.enclosingDeclaredName(node) ?? dtdName ?? "") : (dtdName ?? "")
              if (ownerForRef.length > 0) {
                parameterEntityReferences.push({
                  ownerName: ownerForRef,
                  name: ref,
                  node,
                  textNode: node,
                  recovery: !!this.withinErrorRegion(node),
                })
              }
            }
          }
        }
      }

      const childDepth = bindDepth ?? 0
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        // `nearestNamedDeclaration` is PROPAGATED UNCHANGED here, and it has to be: this
        // is the generic tail every non-`element` node takes, and an XSD element's
        // children live under a `content` node, so `<xs:sequence>` and every derivation
        // beneath it are reached through here. Omitting it — which the first version of
        // the fix did — left every real derivation with `owner=""` and silently dropped
        // all 438 edges rather than mislabelling them. A fix that turns a wrong answer
        // into no answer is worth noticing precisely because it is quieter.
        if (child) work.push({ node: child, ownerName, dtdName, bindDepth: childDepth, nearestNamedDeclaration })
      }
    }

    // ── the deferred shadow pass ─────────────────────────────────────────────
    // Every name in the document is known, so a shadow is published only when
    // nothing else published that name — the edge is still emitted either way,
    // because the DTD's own statement does not depend on whether the member was
    // separately declared.
    for (const candidate of shadowCandidates) {
      ensureTargetSymbol(candidate.name, candidate.ownerName, ASTEngine.SymbolKind.Type, candidate.node, candidate.metadata)
      addRelationship(candidate.edge.source, candidate.name, ASTEngine.RelationshipType.Contains, {
        role: candidate.edge.role,
        dtdName: candidate.edge.dtdName,
      }, candidate.node)
    }

    // ── which namespaces does this document IMPORT? ───────────────────────────
    // A separate pass rather than a hook in the element branch, because the
    // import may be declared AFTER the reference that needs it: a schema that
    // references `pic:pic` on line 56 and imports that namespace on line 41 is
    // the ordinary spelling, and resolving on the spot would drop it — the same
    // forward-reference trap the candidate queue exists to avoid, one level up.
    {
      const IMPORT_ELEMENTS = new Set(["import", "include", "import-schema"])
      const stack: Node[] = [rootNode]
      while (stack.length) {
        const n = stack.pop()!
        for (let i = 0; i < n.childCount; i++) {
          const c = n.child(i)
          if (c) stack.push(c)
        }
        if (n.type !== "element") continue
        const tag = n.children.find((c) => c && (c.type === "STag" || c.type === "EmptyElemTag"))
        if (!tag) continue
        const local = this.findDirectChild(tag, "Name")?.text.trim().split(":").pop() ?? ""
        if (!IMPORT_ELEMENTS.has(local)) continue
        let nsUri: string | undefined
        let path: string | undefined
        for (let i = 0; i < tag.namedChildCount; i++) {
          const attr = tag.namedChild(i)
          if (attr?.type !== "Attribute") continue
          const an = this.findDirectChild(attr, "Name")?.text.trim()
          const av = this.findDirectChild(attr, "AttValue")
          const value = av ? this.unquote(av.text).trim() : undefined
          if (!an || value === undefined) continue
          if (an === "namespace") nsUri = value
          // `schemaLocation` is a namespace/URI PAIR LIST; the URIs are the
          // paths, and the odd-indexed tokens are the ones that are files.
          else if (an === "schemaLocation") {
            const parts = RealXmlAnalyzer.splitOnWhitespace(value)
            path = parts.length % 2 === 0 ? parts[parts.length - 1] : parts[0]
          } else if (an === "href") path = value
        }
        if (nsUri) importedNamespaces.set(nsUri, { path, element: local })
      }
    }

    // ── the deferred reference pass ───────────────────────────────────────────
    // Every name in the document is now known, so every candidate can be
    // decided. A value that names nothing this document declares and is not a
    // known built-in is REFUSED: recording it would put a name in the graph that
    // no file in the corpus supports, which is the M60.R10 "a value where a name
    // belongs" class of lie.
    for (const candidate of referenceCandidates) {
      if (candidate.bareNameReference) {
        // A named-template call names a declaration in THIS document; if the
        // document does not declare it, the edge would point at nothing, so it is
        // refused exactly like an unresolved QName.
        if (!declaredNames.has(candidate.value)) continue
        addRelationship(candidate.ownerName, candidate.value, ASTEngine.RelationshipType.References, {
          role: "xslt_named_template_reference",
          attributeName: candidate.attributeName,
          resolvable: "in-document",
        }, candidate.valueNode)
        continue
      }
      const qname = this.asQName(candidate.value)
      if (!qname) continue
      const resolvableInDocument = declaredNames.has(qname.local)
      // A BUILT-IN is reached ONE way: the value carries a PREFIX whose binding is
      // a built-in namespace. `xs:int` and `xml:lang` are recognised.
      //
      // There is a second way — a BARE value names a built-in when the element
      // carrying it is in the XSD namespace, so `<xsd:element type="int"/>` reads
      // as the built-in `int` in a document written `xmlns="…/2001/XMLSchema"`
      // with no prefix at all, which is the older and very common spelling. It is
      // NOT implemented, and implementing it would be a DEFECT rather than a fix.
      //
      // `libxml2/test/schemas/vdv-first5_0.xsd` writes
      //
      //     <xs:schema xmlns:xs="…/2001/XMLSchema">
      //       <xs:include schemaLocation="vdv-simpleTypes.xsd"/>
      //       <xs:element name="born" type="date"/>
      //
      // and `vdv-simpleTypes.xsd` line 32 declares a CUSTOM type called `date`.
      // So that bare `date` is the schema's own type, not XSD's built-in `date` —
      // and both files are libxml2's own schema-composition tests, so the intent
      // is not in doubt. Resolving it as a built-in would replace a correct
      // refusal with a confidently wrong answer, and the corpus differential
      // reported it as a MISS precisely because its oracle made the same unsafe
      // inference and disagreed with a refusal that was right.
      //
      // Telling the two apart needs `xs:include` cross-file declarations, which is
      // the same machinery X7 started for `import` and has not been built for
      // `include` — and `include` is harder, because an included schema shares the
      // INCLUDING schema's target namespace, so a bare name may be satisfied by
      // either file and the disambiguation is a whole-corpus question rather than
      // a per-document one. Until that exists, refusing a bare value that no file
      // in this document declares is the honest reading, and the corpus sites are
      // recorded rather than papered over.
      const isBuiltin = candidate.binding !== undefined && RealXmlAnalyzer.BUILTIN_NAMESPACE_URIS.has(candidate.binding)
      // X7: an IMPORTED namespace makes the name resolvable in a third way. The
      // target symbol is deliberately NOT published — the component is not in
      // this file, and a phantom local symbol is exactly the R10 lie — but the
      // EDGE is, carrying the file it lives in.
      const imported = !resolvableInDocument && !isBuiltin && candidate.binding !== undefined
        ? importedNamespaces.get(candidate.binding)
        : undefined
      // X13: a BARE value, on an attribute that carries a reference, whose OWNER
      // is in a declaration vocabulary, and which this document does not declare.
      //
      // The reference is REAL — the document says this element's type is that
      // name — and it was being DROPPED, which is the same defect the review has
      // been closing all along: a claim the graph cannot see. Two real cases in
      // the corpus, and they are indistinguishable from one file:
      //
      //   cxf/…/calculator.xsd            `xmlns="…XMLSchema"`, `type="int"`
      //     -> the XSD built-in
      //   libxml2/…/vdv-first5_0.xsd     `xs:include`es vdv-simpleTypes.xsd,
      //     `type="date"`                   which declares its OWN `date` at
      //                                        line 32
      //
      // One is a built-in, one is an included custom type, and from inside this
      // file they are the same three characters. Resolving either by rule is a
      // guess: the bare-built-in rule makes the second confidently WRONG, and the
      // refusal makes the first unresolvable for no stated reason.
      //
      // So the claim is EMITTED, with a fourth resolvability class:
      //
      //   in-document  declared here
      //   builtin      an XML/XSD built-in
      //   external     declared in a file this document imports, with the file
      //   unresolved   a real reference this file does not satisfy  <- X13
      //
      // and `ambiguousWithBuiltin` is set when the name is ALSO a built-in, which
      // is precisely the case where a consumer must not guess either way. The
      // target symbol is still not published — the component is not in this file —
      // so this adds an EDGE, never a phantom declaration.
      //
      // Restricted to a BARE value under a vocabulary owner. A PREFIXED value
      // bound to a namespace this document neither declares nor imports is still
      // REFUSED: there is no document anywhere that supports the name, and
      // `xml/xsd-external-reference` pins that. Resolving includes for real needs
      // the include GRAPH, which a per-file analyzer cannot see and which belongs
      // to a project-level pass rather than here — that is a feature, not a gap
      // in this function, and naming it as one would be a way of not doing it.
      const ownerIsVocabulary = candidate.ownerNs !== undefined
        && RealXmlAnalyzer.DECLARATION_VOCABULARIES[candidate.ownerNs] !== undefined
      // "BARE" means the value carries NO PREFIX — tested on the PREFIX, not on
      // `binding === undefined`. Those are not the same predicate: a PREFIXED
      // value whose prefix is bound nowhere also has no binding, and using the
      // proxy classified `type="xsd:int"` in cxf's calculator.xsd as an unresolved
      // BARE reference to the built-in `int` when `xsd` is bound to the XSD
      // namespace and the answer is plainly `builtin`. This is the same
      // conflation that made the corpus oracle's bare-built-in test wrong — it
      // asked whether the VALUE had a namespace instead of whether it had a
      // prefix — and it is worth stating that the mistake survived being spotted
      // once, in a different file, on the same question.
      const isBareValue = qname.prefix.length === 0
      const unresolvedBareReference = !resolvableInDocument && !isBuiltin && !imported
        && isBareValue
        && ownerIsVocabulary
      if (!resolvableInDocument && !isBuiltin && !imported && !unresolvedBareReference) continue
      const ambiguousWithBuiltin = unresolvedBareReference
        && RealXmlAnalyzer.XSD_BUILTIN_TYPE_NAMES.has(qname.local)
      if (resolvableInDocument) {
        ensureTargetSymbol(qname.local, undefined, ASTEngine.SymbolKind.Type, candidate.nameNode, { isReferencedDeclaration: true })
      }
      // THE EXTERNAL CLAIM, earned by the analyzer's OWN class. `builtin` names an XML/XSD
      // built-in and `external` names a declaration in a namespace this document imports — in
      // both cases the declaration is not in this population, which is precisely what
      // `isExternalTarget` claims and what the incoming gate VERIFIES against its key space
      // (`script/m14/incoming-rule.ts` `verifyExternalClaim`). The direction of error is why
      // this key is safe here while a FILE claim would not be: a target that is not
      // identifier-shaped (the DTD names `attribute-name`, `element-name`) comes back
      // `externalUnverified`, never `externalRefuted`, because the rule checks `pathLikeTarget`
      // FIRST. This can add a classification; it cannot manufacture an `extFAIL`.
      const claimsExternalTarget = isBuiltin || (!resolvableInDocument && !unresolvedBareReference)
      addRelationship(candidate.ownerName, qname.local, ASTEngine.RelationshipType.References, {
        role: "attribute_qname_reference",
        attributeName: candidate.attributeName,
        qname: candidate.value,
        prefix: qname.prefix,
        namespaceUri: candidate.binding,
        resolvable: isBuiltin ? "builtin" : resolvableInDocument ? "in-document" : unresolvedBareReference ? "unresolved" : "external",
        ...(claimsExternalTarget ? { isExternalTarget: true } : {}),
        // X13: the name is also a built-in, and this file cannot say whether the
        // document means the built-in or a same-named type an `xs:include` brought
        // in. Recorded so a consumer can see the ambiguity instead of inheriting
        // whichever reading the graph happened to take.
        ...(ambiguousWithBuiltin ? { ambiguousWithBuiltin: true } : {}),
        // where the name actually lives, so a consumer can follow it rather than
        // having to guess from the namespace alone
        ...(imported ? { importedFrom: imported.path, importedBy: imported.element } : {}),
      }, candidate.valueNode)
    }

    // ── named-template CALLS (XSLT 1.0 §6) ────────────────────────────────────
    //
    // `xsl:call-template name="render"` INVOKES the template `render`. The edge is
    // written only when this stylesheet declares a template of that name, and the
    // test is `declaredTemplateNames` rather than `declaredNames` so that a shadow
    // symbol invented for some reference cannot become the target of a call.
    //
    // The 724 libxslt sites whose target is NOT declared in the same file are
    // REFUSED rather than emitted as dangling, and the refusal is a real boundary
    // rather than a gap: the template is declared in an INCLUDED or IMPORTED
    // stylesheet, which a per-file analyzer cannot read. `xsl:import`/`xsl:include`
    // sites are counted and reported as declared debt (see
    // `docs/analyzers/xml.md`, limitations), so the missing half of
    // the call graph is a number in this repository and not a silence.
    for (const cand of callCandidates) {
      if (!declaredTemplateNames.has(cand.templateName)) continue
      // NO self-edge guard here, and its absence is a finding rather than an
      // oversight. The reference pass refuses a construct that references itself,
      // and the obvious move was to copy that guard — which would have dropped
      // RECURSION, because a template invoking itself is ordinary XSLT:
      // `libxslt/tests/XSLTMark/bottles.xsl` calls `bottles` from inside `bottles`
      // three times in one template. XSLT 1.0 §6 makes TWO TEMPLATES of one name and
      // import precedence the error, not a template calling one of them, so
      // `calls countdown -> countdown` is a true edge and is published.
      addRelationship(cand.ownerName, cand.templateName, ASTEngine.RelationshipType.Calls, {
        role: "xslt_named_template_call",
        attributeName: "name",
        templateName: cand.templateName,
        // A name resolved against the stylesheet's own declarations, which is what
        // makes this edge different from a mention. XSLT 2.0 §6.1.3 adds
        // `xsl:use-when`/`use-unless` to conditional dispatch, and neither can change
        // WHICH template is invoked.
        resolvable: "in-document",
      }, cand.textNode)
    }

    // ── COMPETING TEMPLATE RULES (XSLT 1.0 §5.5) ────────────────────────────
    //
    // Two `xsl:template` declarations in one stylesheet with the same `match`, `mode`
    // and `priority` are an ERROR in XSLT 1.0 §5.5 — "It is an error if a stylesheet
    // contains more than one template with the same match and same import precedence"
    // — and the processor resolves it by running the LATER one. That is an override in
    // the only sense this language has one, and it is what this lane's `overrides`
    // verdict now records.
    //
    // WHY THIS IS A GAP AND NOT A RULED TYPE: the lane ruled `overrides` inapplicable
    // on a parse-tree count, and `script/m14/ontology-coverage-gate.ts` reported that
    // ruling FALSIFIED over the full 11,456-file admitted population — 3 sites in 3
    // files. The first counter-example found was `libxslt/tests/docbook/fo/toc.xsl`,
    // which declares `<xsl:template match="*" mode="toc.for.section">` at line 180 and
    // again at line 190. The gate exists because a differential cannot catch this: the
    // oracle omitted the type for the same reason the analyzer did, so nothing
    // disagreed with anything.
    //
    // DIRECTION: source is the template that WINS (the later declaration), target is
    // the one it REPLACES. So the edge answers "what silently took this rule's place",
    // which is the question a reader of a stylesheet with a duplicated rule has.
    //
    // THE ENDPOINT NAMES, and why they are safe. A match-based template has no `name`,
    // so this analyzer gives it the TAG name `xsl:template` — and then every
    // match-based template in the file is the same symbol, which is why this could not
    // be emitted before. A colliding template therefore publishes a DERIVED identity
    // built from the very triple §5.5 compares: `match=<pattern>|mode=<mode>|priority=
    // <priority>`. Two properties make that safe rather than inventive:
    //
    //   1. It is DISJOINT from every name a document can declare. `|`, `=`, `<` and `>`
    //    are not NCName characters (XML 1.0 §2.3: NameChar excludes all four), so no
    //    `xsl:template name="…"` and no declared name in any vocabulary can equal it.
    //    A derived identity can therefore never shadow, merge with or be mistaken for a
    //    real name — it can only ever be its own thing.
    //   2. It is published ONLY for templates that actually collide. 3 sites in 11,456
    //    files, so the symbol table gains a handful of clearly-marked rows rather than
    //    one per match-based template in the corpus.
    //
    // A template that DOES carry a `name` is published under that name, which is the
    // better endpoint and is preferred; the derived identity is a fallback for the
    // nameless case only.
    {
      const byKey = new Map<string, typeof competingTemplates>()
      for (const t of competingTemplates) {
        const arr = byKey.get(t.key) ?? []
        arr.push(t)
        byKey.set(t.key, arr)
      }
      for (const group of byKey.values()) {
        if (group.length < 2) continue
        // Do the members have DISTINCT declared names? If so those names are the better
        // endpoints — they are written in the document. If they share one name, or have
        // none, the declared name cannot separate the two declarations at all: two
        // templates of one name ARE one name as far as the store is concerned, and an
        // `overrides first -> first` self-edge carries no information a reader can use.
        const declared = group.map((t) => t.declaredName)
        const useDeclaredNames = declared.every((d) => d.length > 0) && new Set(declared).size === declared.length
        // Document order is the order §5.5 resolves in, and `competingTemplates` is
        // filled by a walk that visits elements in document order, so index N of a group
        // is a stable property of the declaration rather than of the parse.
        const identityOf = (t: (typeof group)[number], index: number): string => {
          if (useDeclaredNames) return t.declaredName
          const derived = `xsl:template[match=${t.match}|mode=${t.mode}|priority=${t.priority}]#${index}`
          ensureTargetSymbol(derived, t.ownerName, ASTEngine.SymbolKind.Class, t.anchorNode, {
            nodeType: "element",
            tagName: "xsl:template",
            isXmlElement: true,
            // Marked, so a consumer can tell a derived identity from a declared one
            // instead of inferring it from the punctuation.
            derivedTemplateIdentity: true,
            // The `name` attribute is carried here because a colliding pair usually
            // shares one, or has none: dropping it would lose the only name the
            // document actually wrote.
            ...(t.declaredName.length > 0 ? { declaredName: t.declaredName } : {}),
            templateMatch: t.match,
            templateMode: t.mode,
            templatePriority: t.priority,
            templateOccurrenceInGroup: index,
          })
          return derived
        }
        const identities = group.map(identityOf)
        for (let i = 1; i < group.length; i++) {
          const winner = group[i]
          const source = identities[i]
          const target = identities[i - 1]
          if (source.length === 0 || target.length === 0 || source === target) continue
          addRelationship(source, target, ASTEngine.RelationshipType.Overrides, {
            role: "xslt_competing_template_rule",
            // The three attributes §5.5 compares, carried so a consumer can re-derive
            // the collision instead of trusting the edge.
            templateMatch: winner.match,
            templateMode: winner.mode,
            templatePriority: winner.priority,
            derivation: "xslt-5.5-later-template-replaces-earlier",
            resolvable: "in-document",
            ...(winner.declaredName.length > 0 ? { declaredName: winner.declaredName } : {}),
          }, winner.anchorNode)
        }
      }
    }

    // ── XSD TYPE DERIVATION (XSD 1.0 §3.4.2) ─────────────────────────────────
    //
    // The four resolvability classes are the reference pass's, unchanged, because
    // this IS the reference pass's decision with a more precise label: a derived
    // type and its base stand in the relation `extends` names, and the question of
    // whether the base can be resolved is the same question asked of `type=`.
    for (const cand of derivationCandidates) {
      const qname = this.asQName(cand.value)
      if (!qname) continue
      const resolvableInDocument = declaredNames.has(qname.local)
      const isBuiltin = cand.binding !== undefined && RealXmlAnalyzer.BUILTIN_NAMESPACE_URIS.has(cand.binding)
      const imported = !resolvableInDocument && !isBuiltin && cand.binding !== undefined
        ? importedNamespaces.get(cand.binding)
        : undefined
      const ownerIsVocabulary = cand.ownerNs !== undefined
        && RealXmlAnalyzer.DECLARATION_VOCABULARIES[cand.ownerNs] !== undefined
      const isBareValue = qname.prefix.length === 0
      const unresolvedBare = !resolvableInDocument && !isBuiltin && !imported && isBareValue && ownerIsVocabulary
      if (!resolvableInDocument && !isBuiltin && !imported && !unresolvedBare) continue
      // No self-edge guard, because for this edge one could not fire: the owner of a
      // `base=` attribute is the anonymous `xs:extension`/`xs:restriction` element,
      // never the derived type's name, so `ownerName === qname.local` is
      // unreachable. A guard written to look like an invariant and be unreachable is
      // the defect class `xml/dtd-declarations` was written to catch.
      if (resolvableInDocument) {
        ensureTargetSymbol(qname.local, undefined, ASTEngine.SymbolKind.Type, cand.nameNode, { isReferencedDeclaration: true })
      }
      // THE SAME CLAIM AS THE REFERENCE PASS, for the same reason and with the same refusal.
      // A derivation base in the `builtin` class (`xs:string`) or the `external` class (declared in
      // a namespace this document imports) is not a declaration of this population, which is what
      // `isExternalTarget` claims and what the gate VERIFIES against its key space. A base whose
      // class is `unresolved` is deliberately NOT marked: the analyzer has measured that this file
      // does not declare it, not that the population does not.
      const claimsExternalTarget = isBuiltin || (!resolvableInDocument && !unresolvedBare)
      addRelationship(cand.ownerName, qname.local, ASTEngine.RelationshipType.Extends, {
        role: "xsd_derivation_base",
        attributeName: "base",
        qname: cand.value,
        prefix: qname.prefix,
        namespaceUri: cand.binding,
        // WHICH derivation, because XSD has two and they narrow in opposite
        // directions: `extension` keeps everything the base admits and adds to it,
        // `restriction` admits a subset. The edge is the same subtype relation in
        // both cases and this is what tells a consumer which way.
        derivation: cand.kind,
        resolvable: isBuiltin ? "builtin" : resolvableInDocument ? "in-document" : unresolvedBare ? "unresolved" : "external",
        ...(claimsExternalTarget ? { isExternalTarget: true } : {}),
        ...(unresolvedBare && RealXmlAnalyzer.XSD_BUILTIN_TYPE_NAMES.has(qname.local) ? { ambiguousWithBuiltin: true } : {}),
        ...(imported ? { importedFrom: imported.path, importedBy: imported.element } : {}),
      }, cand.valueNode)
    }

    // ── XSD DEFINITION COMPOSITION (XSD 1.0 §3.8.2 groups · §3.6.2 attribute groups) ──
    //
    // The `mixes_in` half of the XSD picture, decided after the walk for the same reason
    // the derivation queue is: a group may be declared after the type that composes it.
    //
    // The four resolvability classes are the reference pass's, because this is the
    // reference decision with a more precise label — the question "does the composed
    // definition resolve?" is the question a `references` candidate answers, and the
    // relation is the vocabulary's, not the resolution's. REFUSED when the name resolves
    // nowhere this document knows: a composed definition that nothing declares is the
    // M60.R10 "a value where a name belongs" class, and publishing it would put a name in
    // the graph no file supports.
    for (const cand of compositionCandidates) {
      const qname = this.asQName(cand.value)
      if (!qname) continue
      const resolvableInDocument = declaredNames.has(qname.local)
      const isBuiltin = cand.binding !== undefined && RealXmlAnalyzer.BUILTIN_NAMESPACE_URIS.has(cand.binding)
      const imported = !resolvableInDocument && !isBuiltin && cand.binding !== undefined
        ? importedNamespaces.get(cand.binding)
        : undefined
      if (!resolvableInDocument && !isBuiltin && !imported) continue
      // The XSD built-ins contain no group or attributeGroup definitions, so `isBuiltin`
      // firing would mean the document composes `xs:...` itself — an unusual but legal
      // shape the classes below still describe honestly.
      if (resolvableInDocument) {
        ensureTargetSymbol(qname.local, undefined, ASTEngine.SymbolKind.Type, cand.nameNode, { isReferencedDeclaration: true })
      }
      addRelationship(cand.ownerName, qname.local, ASTEngine.RelationshipType.MixesIn, {
        role: "xsd_definition_composition",
        attributeName: "ref",
        qname: cand.value,
        prefix: qname.prefix,
        namespaceUri: cand.binding,
        // WHICH carrier, because the two constructs compose different things: a group
        // composes a content model, an attributeGroup composes attribute declarations.
        // A consumer filtering on the kind does not have to re-derive it from the tag.
        composedKind: cand.kind,
        resolvable: isBuiltin ? "builtin" : resolvableInDocument ? "in-document" : "external",
        ...(isBuiltin || !resolvableInDocument ? { isExternalTarget: true } : {}),
        ...(imported ? { importedFrom: imported.path, importedBy: imported.element } : {}),
      }, cand.valueNode)
    }

    // ── entity uses, decided now that every declaration is known ─────────────
    for (const cand of entityReferenceCandidates) {
      const declared = declaredNames.has(cand.name)
      // THE FIVE PREDEFINED ENTITIES ARE BUILTIN, and getting this wrong is a
      // false claim about the document rather than a missed edge.
      //
      // `&lt; &gt; &amp; &apos; &quot;` are declared by the XML specification
      // itself, in every document, whether or not a DTD says so — the same
      // argument X8 settled for the `xml` and `xmlns` namespace prefixes. The
      // grammar hands them over as `EntityRef` nodes, and this pass had exactly
      // two answers, `declared` or nothing, so all of them took the second and were
      // stamped `resolvable: "unresolved"` with `danglingEntityReference: true`:
      // the analyzer asserting that a document references an entity nothing
      // defines, for text that is well-formed in every conforming parser.
      //
      // Measured by `script/m12/xml-entity-accounting.mts`: **4,575 sites across
      // 180 files** name one of the five — 2,175 `&lt;`, 1,683 `&gt;`, 426
      // `&amp;`, 160 `&quot;`, 131 `&apos;`. `&d;` (4,370) and `&nbsp;` (1,381)
      // are NOT predefined and stay unresolved unless the document declares them,
      // which is the correct reading: an undeclared HTML entity in an XML document
      // really is undefined.
      const builtin = RealXmlAnalyzer.PREDEFINED_ENTITIES.has(cand.name)
      // Dangling uses are RECORDED, not refused: `&undefined;` is a claim the
      // document makes about itself, and refusing it is what made 4,423 of them
      // invisible. Same ruling as X13's `unresolved` class, for the same reason,
      // and the target symbol is still not published — a use is not a declaration.
      addRelationship(cand.ownerName, cand.name, ASTEngine.RelationshipType.References, {
        role: "entity_reference",
        entityName: cand.name,
        resolvable: declared ? "in-document" : builtin ? "builtin" : "unresolved",
        ...(declared || builtin ? {} : { danglingEntityReference: true }),
        // `builtin` IS the external claim here: the five predefined entities are not declarations
        // of this population (or of any document), and a bare identifier is verified by
        // `verifyExternalClaim` exactly when the key space does not declare it. `unresolved`
        // (a dangling entity reference) is deliberately NOT marked — the analyzer has not
        // measured that it is outside the population, only that this file does not declare it.
        ...(builtin && !declared ? { isExternalTarget: true } : {}),
      }, cand.textNode)
    }

    // ── parameter entity references, decided now that every declaration is known ──
    //
    // A parameter entity has no builtin form — there is no `%lt;` — so the answer
    // is binary: the document's own DTD declares it, or nothing does. There is no
    // third class here, which is the difference from `EntityRef` and worth stating
    // because the shape of the code invites copying it.
    for (const cand of parameterEntityReferences) {
      const declared = declaredNames.has(cand.name)
      addRelationship(cand.ownerName, cand.name, ASTEngine.RelationshipType.References, {
        role: "parameter_entity_reference",
        entityName: cand.name,
        isParameterEntity: true,
        resolvable: declared ? "in-document" : "unresolved",
        // Kept and LABELLED rather than dropped, which is the recovery-labelling
        // contract `xml/recovery-labelling` already pins for symbols and edges out
        // of a damaged file. libxml2's `test/errors/*` is a corpus of deliberately
        // malformed documents; a parameter reference recovered out of one is a claim
        // the bytes make that no processor would honour, and saying so is more
        // useful than silence.
        ...(cand.recovery ? { recovery: true, reasonCode: "parameter-entity-reference-in-damaged-region" } : {}),
        ...(declared ? {} : { danglingEntityReference: true }),
      }, cand.textNode)
    }

    const hasSyntaxErrors = errorNodes > 0 || missingNodes > 0
    if (hasSyntaxErrors) {
      // Deliberately NOT suppressed: a 90 %-parseable vendor file must stay
      // visible, and the errors are already reported by the engine. But every
      // symbol and edge from such a file now says so, so nothing downstream can
      // present a recovery-shaped reading as a clean one.
      for (const symbol of symbols) symbol.metadata.syntaxErrors = true
      for (const relationship of relationships) relationship.metadata.syntaxErrors = true
    }

    // ── the placeholder-literal refusal (M60 rule R7) ─────────────────────────
    //
    // `unknown` is the project's placeholder for "this endpoint could not be
    // determined", and rule R7 says no edge endpoint may equal it — a consumer
    // reading the string cannot tell a placeholder from a name.
    //
    // The census found the collision in real code, not in theory:
    // `libxslt/tests/general/bug-166.xsl` lines 28-40 build two `xsl:variable`
    // result-tree fragments out of literal result elements, and the first element
    // in BOTH is literally `<unknown/>`. So the analyzer published a symbol named
    // `unknown` and two edges `contains type-sort-order -> unknown` and
    // `contains attribute-sort-order -> unknown` — 2 of the 191,251 relationship
    // endpoints the census resolved, and the only 2 that collided.
    //
    // REFUSED, and the refusal costs 2 symbols and 2 edges in 1 file of 11,066.
    // The alternative is a graph in which `unknown` is both a real component and
    // the absence of one, and no consumer can be told which it is reading — which
    // is the same ruling the lane already applied to a symbol named "" (`xmlns:`
    // with an empty prefix), for the same reason.
    //
    // Placed at ONE choke point rather than at each publish site, because the
    // collision can arrive from any of them — an element tag, an attribute name, a
    // DTD entity name, a notation name, a content-model member — and a guard that
    // is added per site is a guard that will eventually be missed at one of them.
    {
      const isPlaceholder = (name: string) => name === RealXmlAnalyzer.PLACEHOLDER_LITERAL
      const keptSymbols = symbols.filter((s) => !isPlaceholder(String(s.name ?? "")))
      const keptRelationships = relationships.filter((x) => !isPlaceholder(String(x.source ?? "")) && !isPlaceholder(String(x.target ?? "")))
      const droppedSymbols = symbols.length - keptSymbols.length
      const droppedRelationships = relationships.length - keptRelationships.length
      if (droppedSymbols > 0 || droppedRelationships > 0) {
        this.qualifySameFileTier(keptSymbols, keptRelationships)
        this.attachFileClaims(keptRelationships, filePath, context)
        return {
          language: "xml",
          symbols: keptSymbols,
          relationships: keptRelationships,
          imports,
          exports: [],
          errors,
          metadata: {
            complexity: keptSymbols.length + keptRelationships.length,
            linesOfCode: content.split("\n").length,
            cyclomaticComplexity: 1,
            patterns: [],
            framework: "XML",
            errorNodes,
            missingNodes,
            syntaxErrors: hasSyntaxErrors,
            placeholderLiteralRefusals: droppedSymbols + droppedRelationships,
          },
        }
      }
    }

    this.qualifySameFileTier(symbols, relationships)
    this.attachFileClaims(relationships, filePath, context)
    return {
      language: "xml",
      symbols,
      relationships,
      imports,
      exports: [],
      errors,
      metadata: {
        complexity: symbols.length + relationships.length,
        linesOfCode: content.split("\n").length,
        cyclomaticComplexity: 1,
        patterns: [],
        framework: "XML",
        errorNodes,
        missingNodes,
        syntaxErrors: hasSyntaxErrors,
      },
    }
  }

  /**
   * `<!DOCTYPE a PUBLIC "-//X//DTD A//EN" "a.dtd">` spans lines: `PUBLIC` and the
   * public id are on one, the SYSTEM path on another. The edge target is the
   * path, so the edge's line is the LITERAL's line (M59.A7 / #825) — passing the
   * `ExternalID` node instead points the edge at the `SYSTEM` keyword's line,
   * which is the line of no name in the edge.
   *
   * A `SystemLiteral` is REQUIRED and a `PubidLiteral` is not a substitute. The two are
   * different things and only one of them is a file: `SYSTEM "graphic.gif"` names a path
   * a parser opens, `PUBLIC "GIF"` names a symbolic identifier a parser matches against a
   * catalogue. This read was `systemLiteral || pubidLiteral`, so the second stood in for
   * the first and a public identifier became an edge target — the fabricated
   * `GIF -imports-> GIF` in `libxslt/tests/general/bug-52.xml`, at `confidence: 1`, on a
   * tier table that maps `notation_external_id` to `import_based`.
   *
   * The invariant lives HERE rather than only at the one caller that broke it, because
   * this is the single point where the target string is created: any future caller that
   * hands this a `PublicID` now gets nothing instead of an edge, which is the correct
   * outcome for a node that carries no file. Measured by
   * `validation/m14/fixtures/xml/public-id-census.mts` — 298 system-literal nodes and 298
   * `externalIdKind: "system"` edges agree exactly, so nothing legitimate is lost.
   */
  private extractExternalId(
    externalId: Node,
    owner: string,
    role: string,
    addRelationship: (source: string, target: string, type: ASTEngine.RelationshipType, metadata: Record<string, any>, node?: Node | null) => void,
    imports: ASTEngine.ImportInfo[],
  ): void {
    const literal = this.findDirectChild(externalId, "SystemLiteral")
    if (!literal) return
    const path = this.unquote(literal.text)
    if (!path) return
    imports.push({
      module: path,
      path,
      importType: "xml-doctype",
      range: this.nodeToRange(literal),
      metadata: { isDtdExternalId: true, role, systemId: true },
    })
    const targetClass = this.importTargetClass(path)
    addRelationship(owner, path, ASTEngine.RelationshipType.Imports, {
      role,
      externalIdKind: "system",
      resolvable: targetClass,
      // A DOCTYPE whose SYSTEM identifier is a URI names a DTD outside this project — the largest
      // single group of this lane's unresolved edges is exactly this shape
      // (`http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd`). Path-like, so the owner check
      // returns externalUnverified and can never refute; a relative `file` path is left unmarked.
      ...(targetClass === "external" ? { isExternalTarget: true } : {}),
    }, literal)
  }

  /**
   * A correctly-parsed declaration's name is its FIRST named child. If it is
   * not, the node is a recovery shape and any `Name` beneath it may be a
   * fragment of a construct the parser did not understand — publishing it would
   * put a name in the graph that is not a declaration. The pre-repair grammar
   * produced exactly this for a conditional section: the DTD's name came out as
   * the literal text `INCLUDE`.
   */
  private isPositionedDeclarationName(node: Node, nameNode: Node | null): boolean {
    if (!nameNode) return false
    const firstNamed = node.namedChild(0)
    return Boolean(firstNamed) && firstNamed!.id === nameNode.id
  }

  /** Reads the `xmlns` / `xmlns:prefix` attributes of a tag into the binding map. */
  private rememberNamespaces(tagNode: Node, bindings: Map<string, string>): void {
    for (let i = 0; i < tagNode.namedChildCount; i++) {
      const child = tagNode.namedChild(i)
      if (!child || child.type !== "Attribute") continue
      const attributeName = this.findDirectChild(child, "Name")?.text.trim()
      if (attributeName !== "xmlns" && !attributeName?.startsWith("xmlns:")) continue
      const valueNode = this.findDirectChild(child, "AttValue")
      if (!valueNode) continue
      const prefix = attributeName === "xmlns" ? "" : attributeName!.slice(6)
      if (attributeName !== "xmlns" && prefix.length === 0) continue
      bindings.set(prefix, this.unquote(valueNode.text))
    }
  }

  private extractAttribute(
    node: Node,
    ownerName: string,
    symbols: ASTEngine.UniversalSymbol[],
    addRelationship: (source: string, target: string, type: ASTEngine.RelationshipType, metadata: Record<string, any>, node?: Node | null) => void,
    publishedNames: Set<string>,
    declaredNames: Set<string>,
    namespaceBindings: Map<string, string>,
    referenceCandidates: { ownerName: string; attributeName: string; value: string; nameNode: Node; valueNode: Node; binding: string | undefined; ownerNs?: string; bareNameReference?: boolean }[],
    ensureTargetSymbol: (
      name: string,
      ownerName: string | undefined,
      kind: ASTEngine.SymbolKind,
      node: Node | null,
      metadata: Record<string, any>,
    ) => string,
    ownerLocalName: string,
    ownerNamespace: string | undefined,
    // The two ontology queues this method feeds: XSLT named-template CALLS and XSD
    // type DERIVATION. Both are collected here and decided after the walk, because
    // both name a declaration that is usually declared later in the file.
    callCandidates: { ownerName: string; templateName: string; valueNode: Node; textNode: Node }[],
    derivationCandidates: {
      ownerName: string
      value: string
      binding: string | undefined
      ownerNs: string | undefined
      kind: "extension" | "restriction"
      valueNode: Node
      nameNode: Node
    }[],
    // The XSD composition queue — same collection-then-decide shape as the two above,
    // for `ref=` on `xs:group` / `xs:attributeGroup` (the `mixes_in` construct).
    compositionCandidates: {
      ownerName: string
      value: string
      binding: string | undefined
      kind: "group" | "attributeGroup"
      valueNode: Node
      nameNode: Node
    }[],
    /**
     * The OWNER OF THE ELEMENT CARRYING THE ATTRIBUTE — one level further out than
     * `ownerName`, which is the element's OWN symbol.
     *
     * It exists for one edge. A `calls` edge is caller-to-callee in every other
     * analyzer, and the caller of `<xsl:call-template name="x"/>` is the enclosing
     * template, not the instruction: `extractAttribute` is handed the instruction's
     * own symbol, so using `ownerName` produced `calls xsl:call-template -> inner`,
     * which names a call SITE and loses which template made the call. In a stylesheet
     * with forty call instructions the source would be one name forty times over.
     */
    elementOwnerName: string | undefined,
    /**
     * The nearest ancestor that DECLARES a name in a schema vocabulary — used for
     * `base=` and nothing else.
     *
     * `elementOwnerName` is ONE level out, which is the right distance for `calls` and
     * the wrong one for derivation: for
     * `<xs:simpleType name="SKU"><xs:restriction base="xs:string">` the element that owns
     * `<xs:restriction>` is the anonymous `<xs:simpleType>`, so `elementOwnerName` is
     * `"xs:simpleType"` — still a vocabulary tag, still not the type being derived. `SKU`
     * is two levels out and is the only name in that subtree that a document declares.
     *
     * There is deliberately NO fallback to `ownerName` or `elementOwnerName` here. Both
     * can hold a vocabulary tag when no named ancestor exists, and emitting an edge from a
     * vocabulary tag is the fabrication this parameter exists to remove. Undefined is the
     * honest value, and `addRelationship` already refuses a falsy source.
     */
    nearestNamedDeclaration: string | undefined,
    /**
     * This element's OWN declared name, when it has one — undefined when it does not,
     * which is the case that made `ownerName` a vocabulary tag.
     *
     * It is read at the same place `nearestNamedDeclaration` is (the walk knows both),
     * and it exists because the SOURCE of a reference edge is the element that DECLARES
     * the name being referenced FROM, and that is this element when this element has a
     * name of its own. `<xs:element name="e" type="T"/>` is `e -> T`: the element `e`
     * has the type `T`, and `ownerName` already said so. It is only when the carrier has
     * NO name — `<xs:element ref="c"/>` inside `<xs:complexType name="PurchaseOrderType">`
     * — that `ownerName` falls back to the TAG TEXT, and then the declarer is the nearest
     * named ancestor.
     *
     * So the two parameters answer one question between them and the reference pass reads
     * them in that order. Neither is a fallback for the other: `nearestNamedDeclaration`
     * can never be right for an element that declares its own name, because the reference
     * belongs to the declaration, not to its enclosing scope.
     */
    selfNamedDeclaration: string | undefined,
  ): void {
    // The OWNER's resolved namespace, carried on every reference candidate. X11:
    // a BARE value names a built-in type only when the element carrying it is
    // itself in the XSD namespace, because that is what makes an unprefixed
    // QName resolve into it. The value's own binding cannot answer that — a bare
    // value has none — so the question has to travel with the candidate.
    const ownerNs = ownerNamespace
    // Is this element one that NAMES another declaration rather than being one?
    // `name` is the attribute in both cases, and the two readings are opposites,
    // so the vocabulary — not the attribute name — decides which applies.
    const namedRefs = ownerNamespace ? RealXmlAnalyzer.NAMED_REFERENCE_ELEMENTS[ownerNamespace] : undefined
    this.bareNameReference = namedRefs ? namedRefs.has(ownerLocalName) : false
    // `xsl:call-template` names a template it INVOKES (XSLT 1.0 §6), which is a
    // `calls` edge. The predicate is the vocabulary's, not the attribute's, for the
    // reason NAMED_REFERENCE_ELEMENTS states: `name` is a declaration on every
    // sibling construct and a call target on this one.
    this.xsltCallElement =
      ownerNamespace === "http://www.w3.org/1999/XSL/Transform" && RealXmlAnalyzer.XSLT_CALL_ELEMENTS.has(ownerLocalName)
    // `base` on an XSD `extension`/`restriction` is type DERIVATION (§3.4.2), not a
    // reference. Read here, at the only place that knows the element's namespace
    // and local name together.
    this.xsdDerivationElement =
      ownerNamespace === "http://www.w3.org/2001/XMLSchema"
      && (ownerLocalName === "extension" || ownerLocalName === "restriction")
    this.derivationKind = ownerLocalName === "extension" ? "extension" : "restriction"
    this.bareNameDeclarationElement =
      ownerNamespace === "http://relaxng.org/ns/structure/1.0"
      && (ownerLocalName === "element" || ownerLocalName === "attribute" || ownerLocalName === "define")
    const nameNode = this.findDirectChild(node, "Name")
    const valueNode = this.findDirectChild(node, "AttValue")
    const attributeName = nameNode?.text.trim()
    if (!attributeName) return

    const value = valueNode ? this.unquote(valueNode.text) : undefined
    const isNamespace = attributeName === "xmlns" || attributeName.startsWith("xmlns:")
    const namespacePrefix = attributeName === "xmlns" ? "default" : attributeName.slice("xmlns:".length)
    // `xmlns:` with an EMPTY prefix is not well-formed XML, but the grammar
    // accepts it and the attribute name is read from the tree, so the branch is
    // reached. Publishing it would put a symbol named "" in the graph — the one
    // name that is guaranteed to collide with every other and to match no
    // search. Measured on libxml2's `err_1.xml` and two libxslt fixtures.
    if (!attributeName) return
    if (isNamespace && namespacePrefix.length === 0) return
    // M60: a namespaced attribute is published under its LOCAL name, and the
    // written spelling (`xml:space`) is kept in metadata as `attributeName` plus
    // the prefix as `namespacePrefix`. The prefix used to be part of the NAME.
    //
    // WHY, and it is not a naming preference — it is a measured resolution
    // defect. The store reduces an edge target to its last `:`/`.` segment
    // before any lookup (`parallel-indexer.ts:3375-3390`, `extractLeaf`), so an
    // edge spelling `xml:space` is looked up as `space`, while the declaration it
    // names was published as `xml:space`. Nothing matches: no strategy binds it.
    // Measured on the 120-file draw `08d7fb24a87da7e7` through the REAL indexer
    // (`validation/m14/fixtures/xml/store-binding-truth.mts`):
    //
    //   contains rows 3,803 — unbound 179, bound to ANOTHER FILE 35
    //   of the 179 unbound, 178 have a project-unique declaration of the LOCAL
    //   name (`leafUnique`), i.e. the declaration was there the whole time and
    //   the SPELLING hid it
    //   the 35 cross-file rows are the worse half: `g -[inkscape:cx]-> circle.cx`
    //   in one repository's SVG bound to a `circle` element in another
    //   repository's file, because nothing in the source file was named `cx`
    //   and `resolveContainsTargetStmt` (`parallel-indexer.ts:2354-2360`) only
    //   ORDERS same-file first — it does not FILTER to the file. A `contains`
    //   edge asserting ENCLOSURE then bound a declaration in a file that
    //   contains neither endpoint.
    //
    // The top unbound targets were `xml:space` 13, `rdf:resource` 10,
    // `xlink:href` 10, `rdf:about` 8, `cc:Work` 7, `dc:format` 7,
    // `inkscape:window-*` 6 each — every one of them a prefixed attribute.
    //
    // This is the SAME convention the reference edges in this file already use
    // ("the target is the LOCAL NAME ... a prefix never reaches the target",
    // `:2342-2345`, and `qname: "xml:space"` on the row for `ref="xml:space"`),
    // so the analyzer stops disagreeing with itself: the declaration and the edge
    // that names it now carry the same spelling.
    //
    // WHAT IT COSTS, stated rather than implied: the prefixed spelling is no
    // longer a searchable symbol NAME. `attributeName` and `namespacePrefix`
    // carry it, and `pool-worker.ts:1020-1072`'s allowlist drops both at the
    // worker boundary, so until that allowlist is widened (§8 item 11) the
    // written spelling does not survive into the store. Two attributes with the
    // same local name and DIFFERENT prefixes on the same element now share a
    // name and are told apart only by `qualifiedName`'s owner — measured on the
    // corpus as a residual, not asserted away.
    const colon = isNamespace ? -1 : attributeName.indexOf(":")
    const attributePrefix = colon > 0 ? attributeName.slice(0, colon) : undefined
    const attributeLocalName = colon > 0 ? attributeName.slice(colon + 1) : attributeName
    if (colon > 0 && attributeLocalName.length === 0) return
    const name = isNamespace ? namespacePrefix : attributeLocalName
    const kind = isNamespace ? ASTEngine.SymbolKind.Namespace : ASTEngine.SymbolKind.Property

    // ── NAMESPACE-PREFIX USE, ATTRIBUTE HALF ──────────────────────────────────
    // Same construct as the element half above, for an attribute written with a
    // prefix: `xsi:type="…"` USES the binding the document's own `xmlns:xsi`
    // declares. The source is the element carrying the attribute — attributes are
    // published as members of that element (`ownerName`) — and the pair collapses
    // with the element's own edge by `addRelationship`'s (source, type, target) key
    // when both carry the same prefix, which is the ordinary case.
    //
    // The `xmlns:` declaration attributes never reach here: `colon` is forced to -1
    // when `isNamespace`, so `attributePrefix` is undefined for exactly the
    // attribute that IS the declaration — a declaration does not use itself.
    if (attributePrefix && namespaceBindings.has(attributePrefix)) {
      addRelationship(ownerName, attributePrefix, ASTEngine.RelationshipType.Uses, {
        role: "xml_namespace_prefix_use",
        namespaceUri: namespaceBindings.get(attributePrefix),
        resolvable: "in-document",
      }, nameNode)
    }

    symbols.push({
      name,
      kind,
      range: this.nodeToRange(node),
      visibility: "public",
      ownerName,
      ownerKind: ASTEngine.SymbolKind.Class,
      // M60: an attribute is a declaration OWNED BY the element it is written on,
      // and `pool-worker.ts:930` defaults `qualifiedName` to the bare name when the
      // analyzer leaves it unset. So `svg/@fill` and `path/@fill` were both
      // published under the single key `fill` and the store could not tell two
      // declarations of two elements apart (`parallel-indexer.ts:3038` writes
      // `symbol.qualifiedName || symbol.name`). Measured on the 600-file draw
      // `099e7a868f7b73ee`: 83,454 `property` symbols and 1,002 `namespace` symbols
      // carried a qualified name equal to their bare name.
      //
      // The same expression already used for elements at `:790` and `:920`, so this
      // is one convention in one analyzer rather than a second identity scheme.
      //
      // WHAT IT DOES NOT FIX, stated rather than implied: two instances of the SAME
      // tag (`<path fill>` twice) still publish `path.fill` twice, because a
      // qualified name is unique within a scope and the distinguishing information
      // — ancestry and position — is not in the published name. Measured residual
      // for this edit: 2,195 of 14,081 ambiguous edges repaired, 11,886 left
      // (`validation/m14/measurements/xml/qname-population-after-d1.json`).
      qualifiedName: ownerName ? `${ownerName}.${name}` : name,
      metadata: {
        nodeType: node.type,
        isXmlAttribute: !isNamespace,
        isXmlNamespace: isNamespace,
        // The name AS WRITTEN, prefix included. The symbol's `name` is the local
        // part, so this is the only place the prefix survives in the analyzer's
        // output — see the comment on `attributeLocalName` above.
        attributeName,
        attributeLocalName,
        value,
        namespacePrefix: isNamespace ? namespacePrefix : attributePrefix,
        namespaceUri: isNamespace ? value : undefined,
      },
    })
    if (!publishedNames.has(`${ownerName}\u0000${name}`)) publishedNames.add(`${ownerName}\u0000${name}`)

    addRelationship(ownerName, name, ASTEngine.RelationshipType.Contains, {
      role: isNamespace ? "xml_namespace" : "xml_attribute",
      value,
      // M59 (#825): the name as WRITTEN. For `xmlns="…"` the edge's target is the
      // synthesised element name `default` (the default namespace has no written
      // prefix), which appears nowhere in the source — so a source check on the
      // target is unfixable by construction. Carrying `xmlns` (or `xmlns:pfx`)
      // lets the claim be checked against what is actually on the line.
      attributeName,
    }, nameNode)

    if (isNamespace || value === undefined) return

    // ── the cross-file / cross-type reference graph ───────────────────────────
    // An XSD is a graph of files and of types, and its edges are written as
    // attribute VALUES: `type="RootType"`, `base="xs:string"`, `ref="tns:item"`,
    // `xsi:type="…"`, `schemaLocation="../shared/common.xsd"`. Without these the
    // whole type graph of a project is invisible.
    //
    // The target is the LOCAL NAME, because that is the name a declaration in
    // this document (or in a sibling document sharing the namespace) carries. A
    // prefix never reaches the target, so an edge is not a VALUE published where
    // a NAME belongs — the M60.R10 defect class.

    if (attributeName === "schemaLocation") {
      // schemaLocation is a W3C-defined list of namespace/URI PAIRS whose URIs
      // are file paths. The attribute name is read from the tree; the split is
      // on the attribute's own value, never on the source text.
      // `schemaLocation` is defined as namespace/URI PAIRS, but a bare URI is
      // written just as often, so the pairing is decided by the token COUNT and
      // not assumed: an even count is pairs, an odd count is one bare URI.
      const parts = RealXmlAnalyzer.splitOnWhitespace(value)
      const paired = parts.length % 2 === 0 && parts.length >= 2
      let emitted = 0
      for (let i = paired ? 1 : 0; i < parts.length; i += paired ? 2 : 1) {
        const target = parts[i]
        if (!target || this.isRemoteUri(target)) continue
        addRelationship(ownerName, target, ASTEngine.RelationshipType.Imports, {
          role: "schema_location",
          attributeName,
          namespace: paired ? parts[i - 1] : undefined,
          resolvable: this.importTargetClass(target),
        }, valueNode)
        emitted++
      }
      if (emitted > 0) {
        // ONE symbol for the attribute, with every target it names on its
        // metadata. The first version pushed a symbol PER TARGET, so an
        // `xs:include` with two schemaLocations published `schemaLocation` three
        // times for one attribute (measured: 9,679 spurious symbols over the
        // 7,975-file corpus, 8,580 of them edges).
        const last = symbols[symbols.length - 1]
        if (last && last.name === attributeName && last.ownerName === ownerName) {
          last.metadata.schemaLocationTargets = parts.filter((_x, i) => paired ? i % 2 === 1 : true)
        }
        return
      }
    }

    if (this.bareNameReference) {
      // `<xsl:call-template name="render"/>` names a template declared elsewhere
      // in the same document. Not a QName (no prefix), so the prefix rule below
      // cannot see it; recorded as a bare-name reference and resolved in the
      // deferred pass, where the whole document's names are known.
      if (!nameNode || !valueNode) return
      referenceCandidates.push({
        ownerName,
        attributeName,
        value,
        nameNode,
        valueNode,
        binding: undefined,
        ownerNs,
        bareNameReference: true,
      })
      return
    }

    if (this.xsltCallElement && attributeName === "name" && valueNode) {
      // A CALL, not a reference (XSLT 1.0 §6). `return` on purpose: the generic
      // QName path below must not also see this attribute, or one `xsl:call-template`
      // would publish the same pair twice under two labels — the conflation the
      // `Labelled` question exists to catch. The value is a QName per §2.4, and a
      // template's name is read in the DEFAULT-less way the spec prescribes: an
      // unprefixed name is the template's own name.
      const colon = value.indexOf(":")
      const local = colon >= 0 ? value.slice(colon + 1) : value
      // No enclosing NAMED declaration means no caller to name, so the site is recorded
      // nowhere rather than against an instruction's own tag.
      //
      // `nearestNamedDeclaration`, NOT `elementOwnerName`, and this is the same defect
      // `extends` had, found by asking the `extends` question of `calls`:
      // `elementOwnerName` is the enclosing ELEMENT, so a call inside
      // `<xsl:for-each>` or `<xsl:if>` was published as
      // `"xsl:for-each" -> "dumptext"`. Measured over the full admitted corpus that put a
      // vocabulary tag or an HTML tag on the source of 495 of 548 `calls` edges — 90.3 % —
      // leaving 53 whose source is a name the stylesheet declares. `calls` resolves at
      // 100 % at both ends on every draw, which is exactly why this hid: the analyzer
      // mints a symbol for whatever name the edge needs, so a fabricated source resolves
      // perfectly.
      //
      // A `<xsl:call-template>` directly inside `<xsl:template name="tower">` gives
      // `"tower"`, and a call inside a top-level `<xsl:variable name="v">` gives `"v"` —
      // a variable is a legitimate caller, and XSLT 1.0 §6 makes the enclosing
      // instruction sequence the thing doing the calling. A call at stylesheet top level,
      // outside any template or variable, is not executable and now yields no edge.
      if (local.length > 0 && local.length <= 256 && nearestNamedDeclaration) {
        callCandidates.push({ ownerName: nearestNamedDeclaration, templateName: local, valueNode: node, textNode: valueNode })
      }
      return
    }

    // XML Schema's `QName` datatype carries the `collapse` whiteSpace facet
    // (XSD 1.0 §3.3.13 / Part 2 §3.3.5.2), so a QName-typed attribute value has
    // its whitespace runs collapsed and trimmed BEFORE it is read as a name.
    // M60 X10: the analyzer did not, so `type="CT_GeoHierarchyEntity "` — a
    // trailing space, written by a human and perfectly legal, because XML only
    // normalises tab and newline in an attribute value and leaves inner spaces
    // alone — failed `asQName` and the reference was REFUSED. One such site in
    // the corpus, in office_drawing_2014_chartex.xsd, where a complex type
    // declared 7 lines above went unreferenced because of one space.
    //
    // Collapse-and-trim, not trim: the facet replaces every whitespace RUN with a
    // single space and then trims the ends, and `asQName` still rejects a value
    // with an interior space — which is the point, because `type="CT_ T"` is
    // genuinely not a QName and no amount of whitespace folding makes it one. A
    // fix that simply stripped the ends would accept neither more nor fewer
    // wrong values, and would be wrong about why.
    const collapsed = RealXmlAnalyzer.collapseWhitespace(value)
    const qname = this.asQName(collapsed)
    if (!qname || !nameNode || !valueNode) return
    // A PREFIX is the primary signal, and it is a signal the DOCUMENT supplies:
    // `tns:X` names a declaration, and no list of attribute names is consulted.
    // An UNPREFIXED value names a declaration only on an attribute declared to
    // carry one — otherwise `maxOccurs="unbounded"`, `use="required"` and
    // `w:val="Normal"` would each become a reference to a name that is not a
    // type, which is the M60.R10 class in reverse.
    if (!qname.prefix && !RealXmlAnalyzer.REFERENCE_ATTRIBUTES.has(attributeName)) return
    if (!qname.prefix && this.bareNameDeclarationElement) return
    // M60 X8: the `xml` and `xmlns` prefixes are bound by the Namespaces
    // specification ITSELF and need no declaration — `xmlns:xml=…` is forbidden,
    // and no real document writes it. So `namespaceBindings.get("xml")` is
    // undefined in every well-formed file, and every `ref="xml:lang"`,
    // `ref="xml:id"`, `ref="xml:space"` and `ref="xml:base"` came through with
    // NO binding. The reference pass then asked "is this a built-in?", found no
    // namespace to test, and REFUSED them — 71 references across 20 corpus files,
    // including every `xml:lang` in docx4j's Dublin Core schemas.
    //
    // The analyzer already knows the answer: BUILTIN_NAMESPACE_URIS contains
    // `http://www.w3.org/XML/1998/namespace`. It was consulted only when a
    // binding existed, and for the one prefix the spec guarantees can never
    // arrive with one. The knowledge was present and unreachable.
    const declared = namespaceBindings.get(qname.prefix)
    const binding = declared ?? RealXmlAnalyzer.IMPLICIT_PREFIX_BINDINGS[qname.prefix]
    if (this.xsdDerivationElement && attributeName === "base") {
      // DERIVATION, not a reference — XSD 1.0 §3.4.2. The queue carries the raw
      // value and the deferred pass re-parses it with the same `asQName`, so both
      // readers see one string and the resolution classes stay identical to the
      // reference pass they were factored from.
      derivationCandidates.push({
        // `nearestNamedDeclaration`, NOT `ownerName`. `ownerName` is the derivation
        // ELEMENT's own symbol, which for `<xs:restriction>` is the tag text — measured at
        // 438 of 438 corpus edges naming a vocabulary constructor instead of a declared
        // type. See the NEAREST NAMED SCHEMA DECLARATION block in the walk above.
        ownerName: nearestNamedDeclaration ?? "",
        value: collapsed,
        binding,
        ownerNs,
        kind: this.derivationKind,
        valueNode,
        nameNode,
      })
      return
    }

    // ── XSD DEFINITION COMPOSITION — `ref=` on `xs:group` / `xs:attributeGroup` ──
    //
    // Not a reference, for the same reason `base=` is not: the vocabulary construct
    // declares a RELATION, and a name-mention label understates it. `t -references-> m`
    // says the type mentions the group; `t -mixes_in-> m` says the group's content model
    // IS COMPOSED INTO the type (XSD 1.0 §3.8.2 / §3.6.2), with no base and no conformance
    // declared — the composition the `mixes_in` contract exists to spell.
    //
    // THE DISCRIMINATOR IS THE CARRIER, NOT THE ATTRIBUTE NAME: only `xs:group` and
    // `xs:attributeGroup` in the XSD namespace compose definitions. The `ref=` on an
    // ELEMENT (`<xs:element ref="e"/>`) is a reference to a declared element and stays in
    // the generic QName path below — that is the impostor class this branch must not
    // swallow, and the fixture forbids it as a mixes_in row.
    if (
      attributeName === "ref"
      && ownerNs === "http://www.w3.org/2001/XMLSchema"
      && (ownerLocalName === "group" || ownerLocalName === "attributeGroup")
    ) {
      compositionCandidates.push({
        // Same rule as derivation: the composed-INTO type is the nearest named
        // declaration above the carrier — the carrier itself is `xs:group`, a vocabulary
        // tag no document declares. `selfNamedDeclaration` is undefined here in practice
        // (a composing group/attributeGroup has no `name=` of its own), and the nearest
        // named ancestor is the type or nesting group the definitions become part of.
        ownerName: selfNamedDeclaration ?? nearestNamedDeclaration ?? ownerName,
        value: collapsed,
        binding,
        kind: ownerLocalName as "group" | "attributeGroup",
        valueNode,
        nameNode,
      })
      return
    }
    referenceCandidates.push({
      // THE SOURCE OF A REFERENCE EDGE. This is the third edge type to need it, and the
      // defect is the same one the other two had: `ownerName` is the element's OWN symbol,
      // which is its declared name when the vocabulary writes one on `name=` and its TAG
      // TEXT when it does not. A tag text is not an entity a document declares.
      //
      // From FSharp.Data/docs/data/po.xsd, verbatim:
      //
      //   "xs:element" -> "comment"   (role=attribute_qname_reference)
      //
      // `<xs:element ref="comment" minOccurs="0"/>` sits inside
      // `<xs:complexType name="PurchaseOrderType">`. The reference is made BY that type's
      // content model, so the source is `PurchaseOrderType`; the analyzer published
      // `xs:element`, which is the schema vocabulary's word for a type CONSTRUCTOR and a
      // symbol no document declares. Measured at 1,066 of 10,411 `references` edges on the
      // gate's own sample — see `docs/analyzers/xml.md`.
      //
      // The rule, and it is deliberately two lines rather than one:
      //
      //   self declared      the carrier HAS a name of its own, so the reference belongs
      //                      to that declaration — `<xs:element name="e" type="T"/>` is
      //                      `e -> T`, and this branch leaves those edges exactly as they
      //                      were. It is also why `nearestNamedDeclaration` must not be
      //                      consulted here: for that element the enclosing scope is not
      //                      the declarer.
      //   nearest, else tag  the carrier has NO name, so the declarer is the nearest
      //                      named ancestor, and the tag is kept when there is none. That
      //                      fallback is the difference between this fix and the
      //                      `extends` fix, which has no fallback at all and refuses
      //                      instead: `references` is emitted for carriers in EVERY
      //                      vocabulary — Spring, SVG, WSDL, DocBook and application XML —
      //                      and most of them have no named schema ancestor, so refusing
      //                      would delete real edges rather than re-base them. It cannot
      //                      fabricate, because it is the value that was there before.
      ownerName: selfNamedDeclaration ?? nearestNamedDeclaration ?? ownerName,
      attributeName,
      // The COLLAPSED value, not the raw one. The deferred pass re-parses
      // `candidate.value` with `asQName`, so storing the raw text meant the
      // facet was applied once for the push-site check and then thrown away —
      // the candidate passed the collapsed test here and failed the raw one
      // there, and the edge was refused exactly as before. One transformation,
      // at the point the value enters the queue, and both readers see the same
      // string. It also makes `metadata.qname` the reading the spec defines
      // rather than the bytes a human typed.
      value: collapsed,
      nameNode,
      valueNode,
      binding,
      ownerNs,
    })
  }

  /**
   * A QName is `NCName` or `NCName ':' NCName` with NOTHING else in the value.
   * Written as a character scan rather than a regular expression: the lane's rule
   * is that no regular expression does syntax work, and this is a syntax
   * decision about an attribute value.
   */
  private asQName(value: string): { prefix: string; local: string } | null {
    if (!value || value.length > 256) return null
    let colon = -1
    for (let i = 0; i < value.length; i++) {
      if (value[i] === ":") {
        if (colon >= 0) return null
        colon = i
      }
    }
    const prefix = colon < 0 ? "" : value.slice(0, colon)
    const local = colon < 0 ? value : value.slice(colon + 1)
    if (!this.isNcName(local)) return null
    if (colon >= 0 && !this.isNcName(prefix)) return null
    return { prefix, local }
  }

  /** XML `NCName` — the character set the grammar's own `Name` rule accepts. */
  private isNcName(text: string): boolean {
    if (text.length === 0) return false
    for (let i = 0; i < text.length; i++) {
      const c = text[i]
      const alpha = (c >= "A" && c <= "Z") || (c >= "a" && c <= "z")
      const ok = i === 0
        ? alpha || c === "_"
        : alpha || (c >= "0" && c <= "9") || c === "_" || c === "." || c === "-" || c === ":"
      if (!ok) return false
    }
    return true
  }

  /** A URI with a scheme or an authority is not a repository-relative file path. */
  private isRemoteUri(target: string): boolean {
    for (let i = 0; i < target.length; i++) {
      const c = target[i]
      if (c === "/" || c === "\\" || c === ".") return false
      if (c === ":") return true
    }
    return false
  }

  /**
   * WHAT KIND OF THING an `imports` target is, so the edge carries a class a consumer
   * can count instead of reading as a dangling name.
   *
   * `imports` is the only relationship type this analyzer emits whose target is not a
   * symbol, and until this existed the type reported 0 % resolution with nothing on the
   * edge to say why — which is the state the round brief's cause C calls "silently
   * unresolved". Measured on the census draw `3bd539410d1a9189` by
   * `validation/m14/fixtures/xml/imports-target-classes.mts`: 263 edges, 84 distinct
   * targets, **0 of 263 carrying any class**. The same probe splits them 153 path-shaped,
   * 107 scheme-bearing, 3 in-document fragments.
   *
   * Three classes, and each is a claim this function can actually keep:
   *
   *   `in-document` — the target starts with `#`, so it names a location in THIS file.
   *     The one `imports` shape whose target can resolve to a symbol here.
   *   `external`    — `isRemoteUri`, the SAME test `schemaLocation` already applies, so
   *     this file does not grow a second notion of "remote" that disagrees with the
   *     first. Outside the corpus by construction.
   *   `file`        — a path. **Not a claim that the file exists.** The analyzer is a
   *     per-file pure unit and does no filesystem access, so existence is a corpus
   *     question it cannot answer; the probe answers it for one draw and the honest
   *     split of the 153 is 130 admitting as xml, 21 present nowhere, 2 present but not
   *     admitted. A consumer that needs that split must ask the corpus, not the edge.
   *
   * `file` is a new member of the vocabulary `references` and `extends` already use
   * (`in-document` / `builtin` / `external` / `unresolved`); nothing outside this file
   * switches on it, which was checked rather than assumed.
   */
  private importTargetClass(target: string): "in-document" | "file" | "external" {
    if (target.startsWith("#")) return "in-document"
    return this.isRemoteUri(target) ? "external" : "file"
  }

  /**
   * WHICH ATTRIBUTE carries a declaration's name, where `name` is not it.
   *
   * XSLT 1.0 §7.1 gives `xsl:output` no `name` at all: the output method IS its
   * name, written `method="html"`. That is the only such case measured across
   * the four vocabularies, and it is a table rather than a branch so that the
   * next one is a DECLARATION in the same place as the first, and so the
   * completeness gate can see that the attribute vocabulary is not silently
   * assumed to be `{name}`.
   */
  /**
   * Declared EMPTY, and that emptiness is the finding.
   *
   * This used to read `{ output: "method" }`, on the theory that XSLT
   * `xsl:output` names something. It does not: `method` names the output METHOD
   * (`xml`, `html`, `text`) and nothing else. So `<xsl:output method="xml"/>`
   * was published as a symbol called **`xml`**, marked `isVocabDeclaration`,
   * with `method`/`encoding`/`indent` hung off it as its attributes — and the
   * element's real name, `xsl:output`, appeared nowhere in the graph.
   *
   * That is the M60.R10 defect class in MIRROR IMAGE. R10 is publishing a VALUE
   * where a NAME belongs, into a `contains` target; this was taking a value
   * where a NAME belongs and calling the element IT. The comment on
   * REFERENCE_ATTRIBUTES above spends two paragraphs refusing to publish
   * `unbounded` and `Normal` as names, and then the declared-name table handed
   * `xml` to the graph in the very next screen. The corpus paid for it in
   * bug-128.xml and bug-92.xml, where `contains xsl:stylesheet -> xsl:output`
   * was missing and the element had been renamed to its own configuration.
   *
   * XSLT 2.0 does give `xsl:output` a `name`, for stylesheets that declare
   * several outputs — and `name` is already this function's default, so the
   * correct table is the empty one. `xsl:output` in XSLT 1.0, which is what
   * these files are, has no name at all and is correctly published under its
   * written name: it is an instruction, not a declaration.
   */
  private static readonly DECLARATION_NAME_ATTRIBUTE: Readonly<Record<string, string>> = {}

  /**
   * The DECLARED NAME of an element, when its vocabulary puts the name in an
   * attribute — and ONLY then.
   *
   * Returns null for every other element, which is the common case: a document's
   * elements are named by their tag, and an attribute that happens to be spelled
   * `name` is data. An ANONYMOUS inline declaration (`<xs:complexType>` with no
   * `name` inside an `<xs:element>`) is also null, and correctly so: an inline
   * type has no name, and publishing the tag for it is the honest reading.
   *
   * `nameNode` is the node the NAME ITSELF is written on, which is the AttValue
   * when the value is on a different line from the attribute keyword and the
   * whole Attribute otherwise. It is not the same node in both cases, and
   * picking the Attribute unconditionally was the whole of M19:
   *
   *     <xsd:element name=
   *         "InvalidModificationFault"
   *
   * (cxf/wsn/wsdl/rp-2.xsd) — the Attribute starts on 233, where the line reads
   * `<xsd:element name=` and carries no part of the name; the AttValue is on
   * 234. Anchoring to the Attribute reported 233, so a search for the name
   * landed one line above the string that spells it.
   *
   * `allOnOneLine` says which of the shapes this declaration is, because the shapes
   * want DIFFERENT spans even where two of them agree on the line. See the call site:
   * when all three share a line the SYMBOL anchors to the whole element, and the
   * difference is containment rather than cosmetics.
   */
  private declaredNameOf(
    namespaceUri: string | undefined,
    localName: string,
    tagNode: Node,
  ): { name: string; attribute: string; /** The node the NAME is written on — AttValue when it is on another line. */
    nameNode: Node
    /** Whether the tag, the `name=` attribute and its value all sit on ONE line. This is
     *  the switch that decides the SYMBOL's span, and it is a different question from
     *  which node carries the name's LINE. See the call site. */
    allOnOneLine: boolean } | null {
    if (!namespaceUri) return null
    const declaring = RealXmlAnalyzer.DECLARATION_VOCABULARIES[namespaceUri]
    if (!declaring || !declaring.has(localName)) return null
    const attribute = RealXmlAnalyzer.DECLARATION_NAME_ATTRIBUTE[localName] ?? "name"
    for (let i = 0; i < tagNode.namedChildCount; i++) {
      const node = tagNode.namedChild(i)
      if (node?.type !== "Attribute") continue
      const attrNameNode = this.findDirectChild(node, "Name")
      if (attrNameNode?.text.trim() !== attribute) continue
      const valueNode = this.findDirectChild(node, "AttValue")
      if (!valueNode) return null
      const value = this.unquote(valueNode.text).trim()
      if (value.length === 0 || value.length > 256) return null
      // The line the NAME is written on is the line carrying the VALUE. When the
      // value sits on another line from the attribute keyword, that is the value
      // node's line; when they share a line, both give the same answer and the
      // whole Attribute is the wider, more useful anchor.
      const anchor = valueNode.startPosition.row !== node.startPosition.row ? valueNode : node
      return {
        name: value,
        attribute,
        nameNode: anchor,
        // The switch the call site needs is "are the TAG, the ATTRIBUTE and the VALUE
        // all on ONE line". Either half alone is wrong, and the M19 fixture
        // `xml/xsd-declared-name-lines` fails on each of them in turn:
        //
        //   tag 27 / attribute 28 / value 28   `<xsd:attribute` + `name="X"` on 28
        //        — attribute and value share a line, the tag does not. Testing the
        //          value's row alone anchors to the element and reports 27.
        //   tag 23 / attribute 23 / value 24   `<xsd:element name=` + `"X"` on 24
        //        — tag and attribute share a line, the value does not. Testing the
        //          attribute's row alone anchors to the element and reports 23.
        //
        // All three on one line is the only shape where the element's row and the
        // attribute's row are the same row, which is the whole reason the element
        // anchor is line-safe.
        allOnOneLine:
          node.startPosition.row === tagNode.startPosition.row
          && valueNode.startPosition.row === node.startPosition.row,
      }
    }
    return null
  }

  /**
   * Splits on runs of whitespace as a CHAR WALK, never a regex.
   *
   * `schemaLocation` is the one attribute whose value is a token list rather than
   * a single name, and tokenising it is the only place this analyzer needs to cut
   * a value into words. `\s` was doing that job and it was the analyzer's last
   * regex — which made this doc's "zero regex usages" claim false and left the
   * machine census carrying that line as `needs_review` with an empty
   * justification. The census and the doc disagreed and the census was right.
   *
   * The character set is spelled out rather than borrowed from `\s` so the
   * behaviour is pinned to a stated set — space, tab, LF, CR, the XML `S`
   * production — instead of to a regex dialect.
   */
  /**
   * XML Schema's `collapse` whiteSpace facet, as a char walk.
   *
   * Every run of space/tab/LF/CR becomes ONE space, and the ends are trimmed.
   * This is the transformation the `collapse` facet defines, and it is NOT the
   * same as trimming: `"a  b"` collapses to `"a b"` rather than `"ab"`. Applied to
   * a QName-typed attribute value before the value is read as a name — see the
   * call site in the reference pass for why that matters and why an interior
   * space must still be refused afterwards.
   */
  private static collapseWhitespace(text: string): string {
    const out: string[] = []
    let pendingSpace = false
    let sawAny = false
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) {
        // A leading run produces nothing at all; an interior one produces exactly
        // one space, however long the run was.
        if (sawAny) pendingSpace = true
        continue
      }
      if (pendingSpace) { out.push(" "); pendingSpace = false }
      out.push(text[i])
      sawAny = true
    }
    return out.join("")
  }

  private static splitOnWhitespace(text: string): string[] {
    const parts: string[] = []
    let start = -1
    for (let i = 0; i <= text.length; i++) {
      const c = i < text.length ? text.charCodeAt(i) : 0x20
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) {
        if (start >= 0) { parts.push(text.slice(start, i)); start = -1 }
      } else if (start < 0) {
        start = i
      }
    }
    return parts
  }

  /**
   * Does `text` contain any code point JavaScript's `\s` matches?
   *
   * This is the analyzer's LAST regular expression, deleted. It stood at the
   * `PEReference` branch as `/\s/.test(ref)` — the predicate separating a parameter
   * entity REFERENCE (`%name;`) from the VALUE form (`% name '...'`) — and the doc
   * already claimed zero regex usages while the machine census carried that line as
   * unremoved. The census and the doc disagreed and the census was right.
   *
   * ## Why the class is spelled out and NOT narrowed to XML's own `S`
   *
   * The obvious replacement is {@link splitOnWhitespace}, since XML 1.0 §2.3 `S` is
   * `[ \t\r\n]` and that is the only whitespace a document may use BETWEEN tokens.
   * Narrowing to it is a behaviour change, and it was measured rather than assumed:
   * `validation/m14/fixtures/xml/pereference-shape-probe.mts` runs the deleted
   * predicate (`\s`), the narrowed one (`S`) and a `Name`-child lookup over every
   * `PEReference` node obtainable from the corpus, the lane's fixtures and eight
   * synthetic shapes.
   *
   *   - corpus: 0 nodes. The branch is not exercised by the fixture corpus
   *     at all, so no corpus number can decide this. The 22 admitted files whose
   *     text contains `<!ENTITY %` are bare `.dtd` fragments, which this grammar
   *     cannot root (no `document`), and the one admitted `.xml` — libxslt's
   *     `tests/xmlspec/REC-xml-20001006.xml` — carries its `<!ENTITY %` inside
   *     `CDSect`/`CDATA`, i.e. documentation ABOUT parameter entities.
   *   - fixtures: 4 nodes, `\s` and `S` agree on 4 of 4.
   *   - synthetic: 7 nodes, `\s` and `S` agree on 6 of 7. The one disagreement is
   *     `%p<U+00A0>e;`, where `\s` drops it and `S` publishes a symbol named
   *     `p<U+00A0>e` — a name no XML parser would accept, since `Name` is
   *     `[a-zA-Z_][a-zA-Z0-9_:.·-]*`. On that single node the wider class is the
   *     better answer, so this keeps it.
   *
   * ## Why the code points are listed rather than inherited
   *
   * The set is ECMAScript's `WhiteSpace` and `LineTerminator` productions, written
   * out so the behaviour is pinned to a stated list rather than to a dialect. It is
   * 25 code points and `isEcmaWhitespace` is total over them, which is what makes
   * this a replacement rather than an approximation: for any string, the answer is
   * identical to the deleted expression's, because both ask the same per-character
   * question and a character class is a per-character question.
   *
   * A narrower class WOULD be defensible here on XML grounds, and is recorded as a
   * limitation rather than shipped, because shipping it would change one measured
   * verdict on a shape the corpus cannot produce, which is the trade this lane has
   * no evidence to make.
   */
  private static containsEcmaWhitespace(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
      if (RealXmlAnalyzer.isEcmaWhitespace(text.charCodeAt(i))) return true
    }
    return false
  }

  /** ECMAScript `\s`: `WhiteSpace` + `LineTerminator`. 25 code points, total. */
  private static isEcmaWhitespace(c: number): boolean {
    if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) return true // SP TAB LF CR
    if (c === 0x0b || c === 0x0c) return true                             // VT FF
    if (c === 0xa0) return true                                          // NBSP
    if (c === 0x1680) return true                                        // OGHAM SPACE MARK
    if (c >= 0x2000 && c <= 0x200a) return true                           // EN QUAD .. HAIR SPACE
    if (c === 0x2028 || c === 0x2029) return true                        // LS PS
    if (c === 0x202f || c === 0x205f) return true                        // NNBSP MMSP
    if (c === 0x3000) return true                                        // IDEOGRAPHIC SPACE
    if (c === 0xfeff) return true                                        // ZWNBSP
    return false
  }

  private isSchemaConstruct(name: string): boolean {
    const separator = name.lastIndexOf(":")
    const localName = separator >= 0 ? name.slice(separator + 1) : name
    switch (localName) {
      case "schema":
      case "element":
      case "attribute":
      case "complexType":
      case "simpleType":
      case "sequence":
      case "choice":
      case "all":
      case "group":
      case "attributeGroup":
      case "notation":
      case "import":
      case "include":
      case "redefine":
      case "annotation":
      case "documentation":
      case "appinfo":
      case "any":
      case "anyAttribute":
        return true
      default:
        return false
    }
  }

  /**
   * The DECLARATION a node sits inside, for a reference inside replacement text.
   *
   * `<!ENTITY % shared "… %other; …">` makes `shared` depend on `other`, and the
   * owner of that use is `shared` — not the DOCTYPE, and not an element. Same
   * reasoning as the `GEDecl` EntityValue case, reached by walking up to the
   * nearest declaration rather than by descending into it, because the reference
   * may be nested inside arbitrary markup in the replacement text.
   */
  private enclosingDeclaredName(node: Node): string | null {
    let cur: Node | null = node.parent
    let depth = 0
    while (cur && depth < 12) {
      if (cur.type === "GEDecl" || cur.type === "PEDecl" || cur.type === "NotationDecl") {
        const name = this.findDirectChild(cur, "Name")?.text.trim()
        return name && name.length > 0 ? name : null
      }
      cur = cur.parent
      depth++
    }
    return null
  }

  /**
   * Is this node inside a region the PARSER could not read?
   *
   * Walks up rather than asking the file: `errorNodes` is a whole-file count and
   * would label every edge in a partly-damaged document, which is the opposite of
   * what `recovery` is for. libxml2's `test/errors/*` is a corpus of
   * deliberately malformed documents whose only purpose is to be malformed, and
   * their parameter references are assertions about bytes no processor would accept.
   */
  /**
   * Is this node inside an entity's replacement text?
   *
   * Walks UP, deliberately: the question is about a node's POSITION, and asking
   * the node itself for an `EntityValue` child cannot answer it. See the call site
   * for what the first version got wrong.
   */
  private withinEntityValue(node: Node): boolean {
    let cur: Node | null = node.parent
    let depth = 0
    while (cur && depth < 12) {
      if (cur.type === "EntityValue") return true
      // A declaration boundary ends the question: replacement text cannot contain
      // a nested declaration, so nothing further up is this reference's business.
      if (cur.type === "GEDecl" || cur.type === "PEDecl" || cur.type === "NotationDecl") return false
      cur = cur.parent
      depth++
    }
    return false
  }

  private withinErrorRegion(node: Node): boolean {
    let cur: Node | null = node
    let depth = 0
    while (cur && depth < 24) {
      if (cur.type === "ERROR") return true
      if ((cur as any).isMissing) return true
      cur = cur.parent
      depth++
    }
    return false
  }

  private findDirectChild(node: Node, type: string): Node | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child?.type === type) return child
    }
    return null
  }

  /**
   * THE INCLUDED DOCUMENT'S MODULE STEM — the `part_of` target, for BOTH inclusion
   * vocabularies this analyzer reads: XInclude's `<xi:include href>` and XSLT's
   * `<xsl:include href>`.
   *
   * `part_of`'s contract allows "the part's file OR its module symbol", and this
   * analyzer emits the SYMBOL because that is the only half the arbiter can bind: a
   * PATH target resolved 0 of 4,612 `part_of` edges (100% unresolved) in cpp's
   * measurement, because targets are resolved against SYMBOL NAMES. The path is kept
   * on the row as `metadata.partPath`; this is the symbol-shaped spelling of the same
   * fact.
   *
   * An href is a URI reference (RFC 3986): a `#fragment` selects a part of the
   * target, and a `?query` is not part of a file name, so both are cut BEFORE the
   * basename is taken — otherwise `intro.xml#sec2` would yield `xml#sec2`. The
   * directory segments are dropped and the extension is dropped, so
   * `sections/intro.xml` and `../shared/intro.xml` both name the module `intro`,
   * which is what a consumer sees. A dot at position 0 (`.hidden`) is not an
   * extension separator, so that name is kept whole.
   *
   * PURE CHARACTER SCAN, never a pattern: the analyzer's no-regex rule is a
   * committed gate, and this is string arithmetic on a path, not a shape search.
   */
  private static includedModuleStem(href: string): string {
    let end = href.length
    const hash = href.indexOf("#")
    if (hash >= 0 && hash < end) end = hash
    const query = href.indexOf("?")
    if (query >= 0 && query < end) end = query
    const pathOnly = href.slice(0, end)
    const slash = pathOnly.lastIndexOf("/")
    const base = slash >= 0 ? pathOnly.slice(slash + 1) : pathOnly
    const dot = base.lastIndexOf(".")
    const stem = dot > 0 ? base.slice(0, dot) : base
    return stem.trim()
  }

  /**
   * A named `Attribute` child of a tag node, by attribute name.
   *
   * Read off the TREE rather than off the tag's text: an attribute name is a `Name`
   * child inside an `Attribute` node, and three sibling attributes on one tag differ
   * only in which of their own `Name` children says `match`. Splitting the tag's text
   * would have to re-tokenise, and would match an attribute NAME that appears inside
   * another attribute's VALUE.
   */
  private findDirectAttribute(tagNode: Node, attrName: string): Node | null {
    for (let i = 0; i < tagNode.namedChildCount; i++) {
      const attr = tagNode.namedChild(i)
      if (attr?.type !== "Attribute") continue
      const nameNode = this.findDirectChild(attr, "Name")
      const text = nameNode?.text.trim()
      if (text === attrName) return attr
    }
    return null
  }

  /**
   * An attribute's value, unquoted and with the XML Schema `collapse` facet applied.
   *
   * `unquote` rather than a pattern, for the reason the rest of this analyzer spells
   * out: an `AttValue` is `"…"` or `'…'` in the tree, and only the quote characters
   * need removing. Returns `null` for an attribute written with no value, which is a
   * different thing from an empty value and must not collapse to `""`.
   */
  private attributeValueOf(tagNode: Node, attrName: string): string | null {
    const attr = this.findDirectAttribute(tagNode, attrName)
    if (!attr) return null
    const valueNode = this.findDirectChild(attr, "AttValue")
    if (!valueNode) return null
    return RealXmlAnalyzer.collapseWhitespace(this.unquote(valueNode.text.trim()))
  }

  private findFirstNamedChild(node: Node, types: Set<string>): Node | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && types.has(child.type)) return child
    }
    return null
  }

  private descendantsOfType(node: Node, type: string): Node[] {
    const out: Node[] = []
    const stack: Node[] = [node]
    while (stack.length > 0) {
      const current = stack.pop()!
      for (let i = 0; i < current.namedChildCount; i++) {
        const child = current.namedChild(i)
        if (!child) continue
        if (child.type === type) out.push(child)
        stack.push(child)
      }
    }
    return out
  }

  /**
   * THE SAME-FILE TIER — a BOUNDED fix for 366 edges of this lane's ~9,131 residual, and not a fix for
   * the lane. Sized from a POPULATION-scope run of the lane's own `ambiguity-split.mts`
   * (`validation/m14/fixtures/xml/measurements/ambiguity-split-population.txt`): the same-file bucket (B1)
   * totals 1,798 across every type — references 189 · extends 173 · calls 4 · overrides 0, plus 1,432
   * `contains` which production ALREADY binds through `containsLike` and which is therefore not part of
   * the residual. So the tier reaches 366, and the commit that lands it says exactly that, because the
   * next reader would otherwise inherit a 600-file draw's 279 as the lane's shape — which is how the
   * assignment that produced this file's measurement was written in the first place.
   *
   * THE RULE, and why it cannot be wrong: the lane ALREADY computes a two-part identity
   * (`qualifiedName = ownerName + "." + name`, `:780` and `:934`) and then hands the graph the BARE name,
   * because `addRelationship` takes two strings. `src/ast/parallel-indexer.ts:3435-3437` already looks up
   * `name === target` and then `qualifiedName === target`. So emitting the qualified form is readable to
   * the store WITHOUT changing the store. An edge is qualified only when the file declares its target
   * under EXACTLY ONE owner — `set.size === 1` — so there is no choice to make and no preference to
   * invent, which is the difference between a tier and a guess. Zero owners leaves it bare (nothing to
   * name) and two or more leaves it bare (still ambiguous, and the tier does not pretend otherwise).
   *
   * The BARE name is preserved as `metadata.bareTarget`, so nothing is lost and a consumer that matched
   * the old spelling can still see it.
   */
  /**
   * THE FILE CLAIM — the ~466-edge lever, taken through infrastructure that ALREADY EXISTS.
   *
   * The lane's own note above the DOCTYPE emission says a file claim "REFUTES when no candidate is an
   * admitted file, and `extFAIL` must stay 0" — and that is true of an UNGUARDED claim. It is not true of
   * `fileClaimForTarget` (`src/ast/file-claim.ts:137`), whose whole contract is the opposite: it returns
   * the project-relative path ONLY when a candidate is CONFIRMED, and null otherwise, "because an
   * unconfirmed claim is what REFUTES". Two lanes already use it in production — `real-clean-analyzer.ts`
   * and `real-graphql-analyzer.ts` — and `resolveImportTargets` (`src/ast/import-resolution.ts:382`) is
   * wired into the indexer at `parallel-indexer.ts:5015` and `:5561`. So this is a USE of a channel rather
   * than a file model to build.
   *
   * WHAT IT DOES TO THE COLUMNS: the arbiter's `projectFile` branch is the one claim it can CHECK against
   * the project's own file list (`verifyFileClaim`), so a confirmed claim moves an edge out of
   * `unresolved` and into `extOK` — a claim the project VERIFIES, which is what clause 1 asks for and is
   * a RESOLUTION in the owner's standard rather than a ruling. An edge whose path cannot be confirmed is
   * left exactly as it was: no claim, no refutation, extFAIL stays zero.
   *
   * ── THE NEGATIVE HALF OF THE SAME CLAIM, WHICH WAS THE UNSTATED HOLE ────────────────────────────
   *
   * The file claim above can only ever say "the file IS here". When the file is not here the edge said
   * NOTHING checkable, and the incoming gate counted it as `unresolved` — this lane's largest unresolved
   * class: **60 of its 72 whole-population unresolved edges (83.3 %), all of them `imports`** (39
   * `schemaLocation` paths + 21 external-ID `SYSTEM` paths; measured at HEAD `fb93f6f18`, recorded in
   * `validation/m14/verification/XML-FIX.md` §2.2). The analyzer already computes the reason —
   * `importTargetClass` returns `resolvable: "file"` for exactly this shape (`:2780`) — and then
   * publishes it on a key the gate does not read. That is the fleet-wide cause (a) of
   * `RESIDUAL-CLASSIFICATION-41-LANES.md:20-34`, present on this lane.
   *
   * So the negative half is published as `sourcePathClaim`, the claim kind the arbiter ALREADY verifies
   * (`SOURCE_PATH_CLAIM_KEY`, `script/m14/incoming-rule.ts:321-337`, `classifyEdge`'s inverted-polarity
   * branch): *nothing the project ADMITS resolves to this written source string*. No new channel, no new
   * marker spelling, no claim the project cannot check.
   *
   * WHY THIS CAN NEVER REFUTE, which is the property `extFAIL` 0 depends on: the gate's verdict for this
   * claim is a pure function of `facts.files` (the admitted-file list), and `facts.files` is a SUBSET of
   * the files that exist on disk. Before attaching, every spelling the gate's `sourcePathCandidates`
   * tests — plus separator-normalised variants of them — is checked against the filesystem under the
   * project root (`isFileAbsentFromProject`). If ANY candidate exists as a regular file, the claim is NOT
   * attached and the edge is left exactly as it was. So "claim attached" implies "no candidate can be in
   * `facts.files`" implies "the gate cannot refute it" — by construction, not by measurement luck.
   *
   * AND THE SHAPE GUARD IS NOT THE BARE-NAME LAUNDERING HOLE THE CLAIM'S OWN RULE WARNS ABOUT: the claim
   * is attached only to an `imports` target the LANE classified `resolvable: "file"`, and only when it is
   * spelled as a path (a separator) or ends in one of THIS LANE's seven admitted file extensions.
   * `imports` targets are created from `SystemLiteral`/`schemaLocation` attribute text — a file reference
   * by construction, never a declaration name — and a target ending in `.dtd`/`.xsd`/… cannot be a
   * published symbol in this lane's key space in any ordinary document. What is refused is the bare word
   * with no file spelling (`SYSTEM "foo"`), which is exactly where the "could also name a declaration"
   * risk the claim's contract names actually lives.
   */
  private attachFileClaims(
    relationships: ASTEngine.UniversalRelationship[],
    filePath: string,
    context: ASTEngine.AnalyzeContext | undefined,
  ): void {
    const projectRoot = typeof context?.projectRoot === "string" && context.projectRoot.length > 0 ? context.projectRoot : null
    if (projectRoot === null) return
    for (const rel of relationships) {
      if (String(rel.type ?? "") !== ASTEngine.RelationshipType.Imports) continue
      const md = (rel.metadata ?? {}) as Record<string, unknown>
      if (typeof md.importProjectFile === "string") continue
      const written = String(rel.target ?? "")
      if (written.length === 0) continue
      const claim = fileClaimForTarget({
        projectRoot,
        filePath,
        written,
        admittedExtensions: [...RealXmlAnalyzer.IMPORT_FILE_EXTENSIONS],
      })
      if (claim !== null) {
        md.importProjectFile = claim
        rel.metadata = md as ASTEngine.UniversalRelationship["metadata"]
        continue
      }
      // THE NEGATIVE HALF — see the docstring above. `resolvable` is the class `importTargetClass`
      // already computed for this edge, so this branch cannot reach a target the analyzer did not
      // itself classify as a file.
      if (md.resolvable !== "file") continue
      if (!this.isPathShapedImportTarget(written)) continue
      if (!this.isFileAbsentFromProject(projectRoot, written)) continue
      md.sourcePathClaim = [written]
      rel.metadata = md as ASTEngine.UniversalRelationship["metadata"]
    }
  }

  /**
   * IS THIS `imports` TARGET SPELLED AS A FILE? — the guard for the negative file claim.
   *
   * A target with a path separator is a path. A target with no separator is a FILE only when it
   * carries a file EXTENSION this lane admits — the vocabulary comes from `IMPORT_FILE_EXTENSIONS`,
   * the same set the positive file claim is checked against, so the two halves of the claim cannot
   * disagree about what a file of this lane is. A bare word with no file spelling (`SYSTEM "foo"`)
   * is refused, because that is the one shape that could also be a declaration name.
   */
  private isPathShapedImportTarget(written: string): boolean {
    if (written.includes("/") || written.includes("\\")) return true
    const dot = written.lastIndexOf(".")
    if (dot <= 0 || dot === written.length - 1) return false
    return RealXmlAnalyzer.IMPORT_FILE_EXTENSIONS.has(written.slice(dot + 1).toLowerCase())
  }

  /**
   * NO SPELLING OF THIS TARGET IS A FILE UNDER THE PROJECT ROOT — the proof that the negative file
   * claim cannot be refuted by the arbiter.
   *
   * The candidate arithmetic MIRRORS the gate's `sourcePathCandidates` (`incoming-rule.ts:344-353`:
   * the written string, `./`-stripped, `../`-stripped, the dot-segment-joined path, the basename)
   * and is a SUPERSET of it (separator normalisation is added), so a spelling the gate would test can
   * never be missing here. A superset is the safe direction: a candidate this guard sees but the gate
   * does not can only make the guard refuse a claim (the edge stays unresolved, never refuted).
   *
   * It is a REFUSAL, never a resolution: it returns true only when nothing was found, and its only
   * effect is to suppress a claim.
   *
   * PURE CHARACTER SCANS, no patterns. Each of the three normalisations below is a shape test on a
   * FIXED PREFIX or a single character, which is what a pattern would be doing too — only a pattern
   * reaches back into the source text to do it, and this analyzer's no-regex rule is a committed
   * gate (script/m14/no-regex-gate.sh). The three replacements are behaviour-identical to the
   * patterns they replace, stated here so the equivalence is checkable: every backslash becomes a
   * slash; a leading `./` is dropped; a leading `../` is dropped (and `./../x` therefore becomes
   * `../x`, exactly as `.replace(/^\.\//, "")` did).
   */
  private isFileAbsentFromProject(projectRoot: string, written: string): boolean {
    const trimmed = written.trim()
    let normalised = ""
    for (const ch of trimmed) normalised += ch === "\\" ? "/" : ch
    const segments = normalised.split("/").filter((s) => s.length > 0 && s !== "." && s !== "..")
    const candidates = new Set<string>([
      trimmed,
      normalised,
      normalised.startsWith("./") ? normalised.slice(2) : normalised,
      normalised.startsWith("../") ? normalised.slice(3) : normalised,
      segments.join("/"),
      segments.length > 0 ? segments[segments.length - 1]! : "",
    ])
    for (const candidate of candidates) {
      // A candidate the gate could never find in `facts.files` (which holds project-relative POSIX
      // paths): absolute spellings, `..` escapes, and the empty string are not lookups to make.
      if (candidate.length === 0 || candidate.startsWith("/")) continue
      if (candidate === ".." || candidate.startsWith("../")) continue
      try {
        if (statSync(path.join(projectRoot, candidate)).isFile()) return false
      } catch {
        // Absent IS the answer this guard needs; only a found file stops the claim.
      }
    }
    return true
  }

  private qualifySameFileTier(symbols: ASTEngine.UniversalSymbol[], relationships: ASTEngine.UniversalRelationship[]): void {
    const byName = new Map<string, Set<string>>()
    for (const sym of symbols) {
      const n = String(sym.name ?? "")
      const q = String((sym as { qualifiedName?: string }).qualifiedName ?? "")
      if (n.length === 0 || q.length === 0 || q === n) continue
      let set = byName.get(n)
      if (!set) byName.set(n, (set = new Set()))
      set.add(q)
    }
    const TIER_TYPES = new Set(["references", "extends", "calls", "uses", "overrides"])
    for (const rel of relationships) {
      if (!TIER_TYPES.has(String(rel.type ?? ""))) continue
      const target = String(rel.target ?? "")
      const qs = byName.get(target)
      if (qs === undefined || qs.size !== 1) continue
      const md = (rel.metadata ?? {}) as Record<string, unknown>
      md.bareTarget = target
      rel.metadata = md as ASTEngine.UniversalRelationship["metadata"]
      rel.target = [...qs][0]!
    }
  }

  private unquote(text: string): string {
    if (text.length >= 2) {
      const first = text[0]
      const last = text[text.length - 1]
      if ((first === "\"" || first === "'") && first === last) return text.slice(1, -1)
    }
    return text
  }

  private nodeToRange(node: Node): ASTEngine.UniversalSymbol["range"] {
    // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
    // of the row after its final token — which is exactly what a whole-document node does in
    // a file whose last line is terminated. A symbol ending at the start of line L does not
    // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
    // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
    const endRow = node.endPosition.row + 1
    const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
    const endLine = endsAtLineStart ? endRow - 1 : endRow
    return {
      startLine: node.startPosition.row + 1,
      startColumn: node.startPosition.column + 1,
      endLine,
      endColumn: node.endPosition.column + 1,
      startIndex: node.startIndex,
      endIndex: node.endIndex,
    }
  }
}
