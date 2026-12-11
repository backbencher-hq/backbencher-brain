import {
  IMPACT_BUDGET,
  computeImpact
} from "./chunk-OKULT2SY.js";
import {
  executeEdit
} from "./chunk-JDBAEIOQ.js";
import {
  searchSymbols
} from "./chunk-GOND5ZM3.js";
import {
  readSymbolSnippet
} from "./chunk-3CTFIJJB.js";
import {
  formatSecurityTierDeclaration,
  securityEntryFor
} from "./chunk-MW7FVCW7.js";
import {
  ANALYZE_DEFAULT_MAX_DEPTH,
  ANALYZE_MAX_DEPTH,
  ANALYZE_MIN_DEPTH,
  DEPTH_MODES,
  FILEPATH_MODES,
  FILE_DISAMBIGUATION_MODES,
  LIMIT_MODES,
  LIMIT_RULES,
  TARGET_MODES,
  TARGET_REQUIRED_MODES,
  TOOL_DESCRIPTORS,
  depthRefusal,
  limitCeilingRefusal,
  limitRefusal
} from "./chunk-GULB3RSV.js";
import {
  BrainTools,
  MIN_CONFIGURED_SPACE_COVERAGE,
  PatternBrainTools,
  autoRefreshLine,
  collectStaleFiles,
  detectOrphans,
  executeAnalysis,
  formatUnifiedHealth,
  getAnalysisHistory,
  getUnifiedHealth,
  maybeAutoRefresh,
  planEmbeddingSpaces,
  readEmbeddingSpaces,
  resolveConfiguredEmbeddingModel
} from "./chunk-JNFJAUZR.js";
import {
  healthyBooleanFor
} from "./chunk-7GB6K64Q.js";
import {
  applyPathAliasCandidates,
  readCrossLanguagePhaseOutcome,
  reindexFilesParallel
} from "./chunk-64Y3UL3Z.js";
import {
  cosineFloat32,
  readRowVector
} from "./chunk-GEFFO6O2.js";
import {
  SemanticEngine
} from "./chunk-FTODCI6Y.js";
import {
  SECURITY_ROWS_RULESET_FINGERPRINT,
  readSecurityFlows
} from "./chunk-PXHIXT2V.js";
import {
  UNKNOWN_PARAMETER_LIST,
  renderParameterList,
  renderSignature
} from "./chunk-3RM3PMQD.js";
import {
  graphTraversal
} from "./chunk-OTENY2V4.js";
import {
  makeProvenance
} from "./chunk-UUNHHX4M.js";
import {
  FRESHNESS_REMEDIATION,
  FRESHNESS_REMEDIATION_MANUAL_ONLY,
  buildStalenessEnvelope,
  checkResultsFreshness,
  fileUnchangedSince,
  resolveRowsFreshnessDetailed
} from "./chunk-N5EQXCZ2.js";
import {
  ASTEngine
} from "./chunk-3SID2DQE.js";
import {
  create
} from "./chunk-JLXAXK2V.js";
import {
  BrainDatabase
} from "./chunk-7LVRS3ID.js";
import {
  goPackageDirForSpecifier
} from "./chunk-LXJVICWN.js";
import {
  languageExtensionEntries
} from "./chunk-KCDECRJY.js";
import {
  CROSS_LANGUAGE_DEFAULT_LIMIT,
  CROSS_LANGUAGE_MAX_LIMIT,
  LANGUAGE_FAMILY_EXPR,
  analysis_exclusions_exports,
  resolveCrossLanguageName,
  storedCrossLanguageFactsByName,
  symbolBoundaryGap
} from "./chunk-FHET3DPJ.js";
import {
  NON_CODE_TEST_LANGUAGES
} from "./chunk-L5TDYKYK.js";
import {
  classifyTier
} from "./chunk-QANT6KXX.js";

// src/mcp/tools/shared.ts
import { existsSync, readFileSync, realpathSync, statSync } from "fs";
import path from "path";
function derivedStaleness(raw, projectId, relPaths) {
  const rels = [...new Set(relPaths.filter((p) => !!p))];
  const relToId = /* @__PURE__ */ new Map();
  if (rels.length) {
    for (const r of raw.prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ? AND relative_path IN (${rels.map(() => "?").join(",")})`).all(projectId, ...rels)) {
      relToId.set(r.relative_path, r.id);
    }
  }
  const rows = rels.map((p) => ({ fileId: relToId.get(p) ?? null }));
  const detail = rows.length ? resolveRowsFreshnessDetailed(raw, projectId, rows) : null;
  const statuses = detail?.statuses ?? /* @__PURE__ */ new Map();
  const fresh = rows.filter((r) => statuses.get(r.fileId ?? "") === "fresh").length;
  const stale = rows.filter((r) => statuses.get(r.fileId ?? "") === "stale").length;
  const missing = rows.filter((r) => statuses.get(r.fileId ?? "") !== "fresh" && statuses.get(r.fileId ?? "") !== "stale").length;
  const summary = { fresh, stale, missing, staleRatio: rows.length ? (stale + missing) / rows.length : 0, freshnessMode: "complete" };
  return {
    isStale: (rel) => rel != null && statuses.get(relToId.get(rel) ?? "") === "stale",
    footer: stale + missing > 0 ? `${stale} stale, ${missing} missing of ${rows.length} findings' files \u2014 ${FRESHNESS_REMEDIATION.dir}` : "",
    summary
  };
}
var SECURITY_FINDINGS_WINDOW = 20;
var SECURITY_SUSPICIOUS_WINDOW = 5;
var SECURITY_SCAN_CAP = 500;
var SECURITY_RECORD_RUN_CENSUS_CAP = 5e4;
var ANALYZE_GRAPH_WALK_CEILING_MS = 2e3;
function textResult(text, isError = false) {
  return { content: [{ type: "text", text }], ...isError ? { isError: true } : {} };
}
var PAYLOAD_BUDGET_BYTES = 256 * 1024;
var PAYLOAD_ENVELOPE_SLACK_BYTES = 8192;
function payloadBudgetBytes() {
  const raw = Number(process.env.BB_PAYLOAD_BUDGET_BYTES);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : PAYLOAD_BUDGET_BYTES;
}
function envelopeBytes(text) {
  return Buffer.byteLength(text, "utf8");
}
function boundedResult(summary, data, options = {}) {
  const budgetBytes = options.budgetBytes ?? payloadBudgetBytes();
  const declared = { ...summary, payloadBytes: 0, payloadBudgetBytes: budgetBytes };
  const serialise = (head, body) => JSON.stringify({ summary: head, data: body }, null, 2);
  let payloadData = data;
  const dropped = {};
  if (envelopeBytes(serialise(declared, payloadData)) > budgetBytes + PAYLOAD_ENVELOPE_SLACK_BYTES) {
    const arrays = Object.entries(payloadData).filter((entry) => Array.isArray(entry[1]));
    if (arrays.length > 0) {
      const cutAt = (ratio) => {
        const next = { ...payloadData };
        for (const [key, rows] of arrays) next[key] = rows.slice(0, Math.max(0, Math.floor(rows.length * ratio)));
        return next;
      };
      let low = 0;
      let high = 1;
      let fitted = cutAt(0);
      for (let i = 0; i < 24; i++) {
        const mid = (low + high) / 2;
        const candidate = cutAt(mid);
        if (envelopeBytes(serialise({ ...declared, truncated: true }, candidate)) <= budgetBytes) {
          fitted = candidate;
          low = mid;
        } else {
          high = mid;
        }
      }
      payloadData = fitted;
      for (const [key, rows] of arrays) dropped[key] = rows.length - (payloadData[key]?.length ?? 0);
      if (options.onTruncate) {
        const hook = options.onTruncate(payloadData, dropped);
        if (hook && typeof hook === "object" && "data" in hook) {
          payloadData = hook.data;
          const patch = hook.summary;
          if (patch) Object.assign(declared, patch);
        } else {
          payloadData = hook;
        }
      }
      declared.truncated = true;
      declared.truncationReason = declared.truncationReason ? `${String(declared.truncationReason)}+payload-byte-budget-exhausted` : "payload-byte-budget-exhausted";
      const existingReasons = Array.isArray(declared.truncationReasons) ? declared.truncationReasons : [];
      declared.truncationReasons = [.../* @__PURE__ */ new Set([...existingReasons.map(String), "payload-byte-budget-exhausted"])];
      declared.droppedRows = Object.values(dropped).reduce((total, count) => total + count, 0);
      declared.droppedByArray = dropped;
    }
  }
  declared.droppedRows = declared.droppedRows ?? 0;
  declared.droppedByArray = declared.droppedByArray ?? {};
  declared.byteBudgetRule = "payload-byte-budget";
  declared.byteBudgetExhausted = declared.droppedRows > 0;
  let text = serialise(declared, payloadData);
  declared.payloadBytes = envelopeBytes(text);
  text = serialise(declared, payloadData);
  declared.payloadBytes = envelopeBytes(text);
  text = serialise(declared, payloadData);
  return textResult(text);
}
async function autoRefreshFile(projectId, projectPath, absPath, type = "modified") {
  try {
    await reindexFilesParallel(projectId, projectPath, [{ path: absPath, type }]);
  } catch {
  }
}
async function readSnippet(filePath, lineStart) {
  try {
    if (!existsSync(filePath)) return null;
    return readFileSync(filePath, "utf8").split("\n").slice(lineStart - 1, lineStart + 12).join("\n");
  } catch {
    return null;
  }
}
function resolveProjectPath(projectPath, relativePath) {
  return path.resolve(projectPath, relativePath);
}
function ensureWithinProject(projectPath, absolutePath) {
  const relative2 = path.relative(projectPath, absolutePath);
  if (relative2 === ".." || relative2.startsWith(`..${path.sep}`) || path.isAbsolute(relative2)) {
    throw new Error(`path escapes project root: ${absolutePath}`);
  }
}
function resolveSafeReadPath(projectPath, requested) {
  const root = realpathSync(projectPath);
  const candidate = path.resolve(root, requested);
  ensureWithinProject(root, candidate);
  if (!existsSync(candidate)) throw new Error(`not found: ${requested}`);
  if (!statSync(candidate).isFile()) throw new Error(`not a file: ${requested}`);
  const absolute = realpathSync(candidate);
  ensureWithinProject(root, absolute);
  return { absolute, relative: path.relative(root, absolute).split(path.sep).join("/") };
}
function readIndexedFile(absolute, projectPath, relative2) {
  try {
    ensureWithinProject(realpathSync(projectPath), realpathSync(absolute));
  } catch (error) {
    return { error: `refused: ${error?.message ?? String(error)}` };
  }
  try {
    return { content: readFileSync(absolute, "utf8") };
  } catch (error) {
    return { error: `could not read ${relative2}: ${error?.code ?? error?.message ?? String(error)}` };
  }
}
async function describeUnknownFilters(projectId, args) {
  const language = typeof args.language === "string" ? args.language.trim() : "";
  const symbolKind = typeof args.symbolKind === "string" ? args.symbolKind.trim() : "";
  if (!language && !symbolKind) return null;
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  if (language) {
    const known = raw.prepare("SELECT DISTINCT language FROM brain_file WHERE project_id=? ORDER BY language").all(projectId).map((row) => row.language).filter((value) => typeof value === "string" && value.length > 0);
    if (!known.some((value) => value.toLowerCase() === language.toLowerCase())) {
      return `bb_search: language "${language}" is not in this project's index \u2014 indexed languages: ${known.join(", ") || "(none)"}`;
    }
  }
  if (symbolKind) {
    const known = raw.prepare("SELECT DISTINCT symbol_type FROM brain_symbol WHERE project_id=? ORDER BY symbol_type").all(projectId).map((row) => row.symbol_type).filter((value) => typeof value === "string" && value.length > 0);
    if (!known.some((value) => value.toLowerCase() === symbolKind.toLowerCase())) {
      return `bb_search: symbolKind "${symbolKind}" is not in this project's index \u2014 indexed kinds: ${known.join(", ") || "(none)"}`;
    }
  }
  return null;
}
async function canonicalImpactReport(raw, projectId, target) {
  const notFound = () => ({
    target,
    found: false,
    scope: "transitive",
    directSymbols: 0,
    affectedFiles: [],
    transitiveFiles: 0,
    crossLanguageFiles: 0,
    unresolvedEdges: 0,
    riskLevel: "low",
    truncated: false,
    // Declared even when empty: a response whose key set changes with the
    // result forces every consumer to branch on presence.
    truncationReason: null,
    depthCap: IMPACT_BUDGET.maxDepth,
    nodeBudget: IMPACT_BUDGET.maxNodes,
    depthReached: 0,
    totalSymbols: 0,
    totalSymbolsIfKnown: null,
    // No root, so no match — the same key set in every state.
    root: null,
    notFoundReason: "absent",
    source: "impact@lsp-canonical (computeImpact) \u2014 no walk was performed",
    provenance: makeProvenance({
      evidenceClass: "unknown",
      engine: "impact@lsp-canonical",
      engineVersion: "m48.01",
      projectId,
      source: "computeImpact-not-found",
      limitations: ["Target not found in the indexed graph \u2014 no impact set exists (declared, never an invented empty set)."],
      unknowns: ["target-not-found"]
    })
  });
  let capturedEdges = [];
  let capturedNodes = {};
  let capturedRoot = null;
  let capturedRootCandidates = 1;
  let capturedRootMatch = null;
  let result;
  try {
    result = await computeImpact(raw, projectId, target, {
      traverse: (async (pid, symbol, opts) => {
        const r = await graphTraversal(pid, symbol, opts);
        capturedEdges = r.callers ?? [];
        capturedNodes = r.nodes ?? {};
        capturedRoot = r.root ?? null;
        capturedRootCandidates = r.rootCandidates ?? 1;
        capturedRootMatch = r.rootMatch ?? null;
        return r;
      })
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/not a traversable root|owning-declaration/i.test(message)) {
      return {
        ...notFound(),
        notFoundReason: "not-traversable",
        reason: message,
        provenance: makeProvenance({
          evidenceClass: "unknown",
          engine: "impact@lsp-canonical",
          engineVersion: "m48.01",
          projectId,
          source: "computeImpact-declared-error",
          limitations: [
            "The target IS in the index; the graph engine cannot root a traversal at it. No impact set exists for it \u2014 this is a declared refusal, not an empty answer.",
            "callers/callees/trace resolve the same name by exact match of ANY symbol type; use those modes, or target the owning declaration."
          ],
          unknowns: ["target-not-traversable"]
        })
      };
    }
    if (!/not found/i.test(message)) {
      return {
        ...notFound(),
        notFoundReason: "error",
        reason: message,
        provenance: makeProvenance({
          evidenceClass: "unknown",
          engine: "impact@lsp-canonical",
          engineVersion: "m48.01",
          projectId,
          source: "computeImpact-error",
          limitations: ["The impact calculation failed; the reason is reported verbatim rather than as a missing target."],
          unknowns: ["impact-calc-failed"]
        })
      };
    }
    return notFound();
  }
  const internal = /* @__PURE__ */ new Map();
  const unresolvedNodes = /* @__PURE__ */ new Set();
  let depthReached = 0;
  for (const entry of result.impact) {
    if (entry.depth > depthReached) depthReached = entry.depth;
    const node = capturedNodes[entry.id];
    if (node?.isExternal === true || !entry.file) {
      unresolvedNodes.add(entry.id);
      continue;
    }
    const existing = internal.get(entry.id);
    if (!existing || entry.depth < existing.depth) internal.set(entry.id, { name: entry.name, file: entry.file, depth: entry.depth });
  }
  for (const edge of capturedEdges) {
    const node = capturedNodes[edge.from];
    if (node?.isExternal === true) unresolvedNodes.add(edge.from);
  }
  const unresolvedEdges = unresolvedNodes.size;
  const crossLangFiles = /* @__PURE__ */ new Set();
  for (const edge of capturedEdges) {
    const node = capturedNodes[edge.from];
    if (!node || node.isExternal === true) continue;
    if (edge.isCrossLanguage === true && node.file) crossLangFiles.add(node.file);
  }
  const byFile = /* @__PURE__ */ new Map();
  for (const entry of internal.values()) {
    const cur = byFile.get(entry.file);
    if (!cur || entry.depth < cur.depth) {
      byFile.set(entry.file, { via: entry.name, depth: entry.depth, crossLanguage: crossLangFiles.has(entry.file) });
    }
  }
  const affectedFiles = Array.from(byFile.entries()).map(([file, v]) => ({ file, via: v.via, depth: v.depth, crossLanguage: v.crossLanguage })).sort((a, b) => a.depth - b.depth || a.file.localeCompare(b.file));
  const directSymbols = Array.from(internal.values()).filter((e) => e.depth === 0).length;
  const transitiveFiles = affectedFiles.filter((f) => f.depth > 0).length;
  const crossLanguageFiles = new Set(affectedFiles.filter((f) => f.crossLanguage).map((f) => f.file)).size;
  const total = affectedFiles.length;
  const riskLevel = total >= 20 || crossLanguageFiles > 0 ? "critical" : total >= 8 ? "high" : total >= 3 ? "medium" : "low";
  return {
    target,
    found: true,
    // The symbol every number below is about, and how the name resolved to it.
    root: capturedRoot ? {
      name: capturedRoot.name,
      symbolType: capturedRoot.symbolType,
      file: capturedRoot.file,
      line: capturedRoot.line,
      candidates: capturedRootCandidates,
      match: capturedRootMatch
    } : null,
    scope: "transitive",
    directSymbols,
    affectedFiles,
    transitiveFiles,
    crossLanguageFiles,
    unresolvedEdges,
    riskLevel,
    truncated: result.truncated,
    truncationReason: result.truncationReason,
    // Declared limits: the cap and the depth actually reached are
    // always stated — a reader never has to guess whether more exists.
    depthCap: IMPACT_BUDGET.maxDepth,
    nodeBudget: IMPACT_BUDGET.maxNodes,
    depthReached,
    // The exact bb_impact count (same result object) — gate-asserted equal.
    totalSymbols: result.shownCount,
    // computeImpact already runs the bounded independent COUNT that exists
    // for exactly this ("showing X of Y"). It was computed and then dropped,
    // so a truncated set could only ever be read as the whole set.
    totalSymbolsIfKnown: result.totalCountIfKnown,
    source: "impact@lsp-canonical (computeImpact)",
    provenance: makeProvenance({
      evidenceClass: "inferred",
      engine: "impact@lsp-canonical",
      engineVersion: "m48.01",
      projectId,
      source: "brain_relationship+brain_symbol+brain_file via computeImpact",
      limitations: [
        "Impact set, truncation, and totals come from the editor-canonical calculator (src/lsp/impact.ts).",
        `Depth cap ${IMPACT_BUDGET.maxDepth} and node budget ${IMPACT_BUDGET.maxNodes} are declared; depthReached states how far the walk actually went.`,
        "Static impact cannot establish runtime behavior; unresolved external edges are counted but not followed."
      ],
      truncated: result.truncated
    })
  };
}

// src/mcp/tools/bb_search/handler.ts
import { relative, resolve, sep, isAbsolute } from "path";
import { readFileSync as readFileSync2 } from "fs";
var SYMBOL_SOURCE_MAX_CHARS = 2e3;
var SYMBOL_DEFAULT_PAGE = 15;
var SYMBOL_PAYLOAD_MAX_CHARS = 512e3;
function stripLeadingSlashes(path5) {
  let trimmed = path5;
  while (trimmed.startsWith("/")) trimmed = trimmed.slice(1);
  return trimmed;
}
function symbolSourceSlice(projectPath, absolutePath, relativePath, byteStart, byteEnd) {
  const candidate = absolutePath || (relativePath ? resolve(projectPath, relativePath) : "");
  if (!candidate) return { source: null, sourceTruncated: false, sourceUnavailable: "no file path on the indexed record" };
  try {
    const inside = relative(projectPath, candidate);
    if (!inside || inside.startsWith("..") || isAbsolute(inside)) return { source: null, sourceTruncated: false, sourceUnavailable: "recorded path escapes the project root" };
    const buffer = readFileSync2(candidate);
    const start = byteStart != null && Number.isFinite(byteStart) && byteStart > 0 ? byteStart : 0;
    if (start > buffer.length) return { source: null, sourceTruncated: false, sourceUnavailable: "indexed byte bounds are past the end of the file" };
    let end = byteEnd != null && Number.isFinite(byteEnd) && byteEnd > start ? byteEnd : buffer.length;
    let truncated = false;
    if (end > buffer.length) {
      end = buffer.length;
      truncated = true;
    }
    let text = buffer.subarray(start, end).toString("utf8");
    if (text.includes("\uFFFD")) {
      const characters = buffer.toString("utf8");
      text = characters.slice(Math.min(start, characters.length), Math.min(end, characters.length));
    }
    if (text.length > SYMBOL_SOURCE_MAX_CHARS) {
      text = text.slice(0, SYMBOL_SOURCE_MAX_CHARS);
      truncated = true;
    }
    return { source: text, sourceTruncated: truncated };
  } catch (error) {
    return { source: null, sourceTruncated: false, sourceUnavailable: `file could not be read: ${error?.message ?? "unknown error"}` };
  }
}
var handler = async (args, { projectId, projectPath }) => {
  const mode = args.mode === "content" ? "content" : args.mode === "symbol" || args.mode === "file" ? args.mode : "symbols";
  if (args.mode !== void 0 && !"symbols content symbol file".split(" ").includes(String(args.mode))) {
    return textResult(`bb_search: unknown mode "${args.mode}" (known: symbols, content, symbol, file)`, true);
  }
  const LIMIT_CEILING = 2e3;
  if (args.limit !== void 0 && Number(args.limit) > LIMIT_CEILING) {
    return textResult(
      `bb_search: limit must be between 0 and ${LIMIT_CEILING} \u2014 refused rather than clamped, so a returned page always means the page asked for`,
      true
    );
  }
  if (args.regex === true && args.exact === true) {
    return textResult("bb_search symbols mode: exact and regex cannot be combined \u2014 exact asks for a whole-name match, regex asks for a pattern; pass one", true);
  }
  if (mode === "symbols" || mode === "content") {
    const unknown = await describeUnknownFilters(projectId, args);
    if (unknown) return textResult(unknown, true);
  }
  if (mode === "file") {
    if (args.refresh !== void 0) {
      return textResult("bb_search file mode does not accept: refresh \u2014 accepted for file: mode, filePath (file mode never auto-refreshes; its stale remediation names the manual reindex command)", true);
    }
    let target;
    try {
      target = resolveSafeReadPath(projectPath, String(args.filePath));
    } catch (e) {
      return textResult(`bb_search mode=file: ${e?.message ?? "invalid path"}`, true);
    }
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const byRelative = raw.prepare("SELECT id, language, file_hash FROM brain_file WHERE project_id=? AND relative_path=?").get(projectId, target.relative);
    const row = byRelative ?? raw.prepare("SELECT id, language, file_hash FROM brain_file WHERE project_id=? AND path=?").get(projectId, target.absolute);
    if (!row) return textResult(`bb_search mode=file: file is not indexed: ${target.relative}`, true);
    const read = readIndexedFile(target.absolute, projectPath, target.relative);
    if ("error" in read) return textResult(`bb_search mode=file: ${read.error}`, true);
    const content = read.content;
    const maxChars = 1e5;
    const truncated = content.length > maxChars;
    const detail = resolveRowsFreshnessDetailed(raw, projectId, [{ fileId: row.id }]);
    const fileStatus = detail.statuses.get(row.id) ?? "missing";
    return textResult(JSON.stringify({
      searchMode: "file",
      file: target.relative,
      fileId: row.id,
      language: row.language || "unknown",
      content: truncated ? content.slice(0, maxChars) : content,
      contentLength: content.length,
      truncated,
      // Declared so every mode's response names its match set, even the one
      // that can only ever match a single file.
      totalMatches: 1,
      stale: fileStatus !== "fresh",
      // This mode never auto-refreshes: it reads current source and measures
      // it against the index hash. The envelope must not claim a repair path
      // that does not exist here (nor name `refresh=false`, which this mode
      // rejects).
      freshness: buildStalenessEnvelope(detail.summary, { kind: "file", path: target.relative, autoRefresh: false })
    }, null, 2));
  }
  if (mode === "content") {
    const { searchContent } = await import("./content-search-TFEYW32R.js");
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const runPass2 = async () => {
      const results = await searchContent(projectId, String(args.query ?? ""), {
        maxResults: Number(args.limit ?? 15),
        offset: Number(args.offset ?? 0),
        languages: args.language ? [String(args.language)] : void 0,
        symbolKind: args.symbolKind ? String(args.symbolKind) : void 0
      });
      const detail = resolveRowsFreshnessDetailed(raw, projectId, results.map((r) => ({ fileId: r.fileId })));
      const pageOffset = Number(args.offset ?? 0);
      const contentTotal = results.totalMatches ?? results.length;
      const pageCut = pageOffset + results.length < contentTotal;
      return {
        answer: {
          searchMode: "content",
          query: String(args.query ?? ""),
          // `total` is the MATCH SET and `returned` is the page. Reporting the
          // page length as `total` meant a caller could not tell one match
          // from fifteen, and a truncated page read as a complete one.
          total: contentTotal,
          returned: results.length,
          staleCount: results.staleCount ?? 0,
          freshCount: results.freshCount ?? 0,
          // staleCount/freshCount describe the RETURNED PAGE, while total
          // describes the whole match set; the names sat next to each other and
          // read as one set. Both remain for compatibility, and the page-local
          // meaning is now stated in a field name too.
          pageStaleCount: results.staleCount ?? 0,
          // True when EITHER bound fired — a scan cap or the page — because a
          // reader asking "is this the whole answer" needs both. The reason
          // names which; `pageCut` below separates them for a caller that
          // needs the distinction.
          truncated: (results.truncated ?? false) || pageCut,
          ...results.truncationReason || pageCut ? {
            truncationReason: [results.truncationReason, pageCut ? "page-limit" : null].filter((reason) => !!reason).join(",")
          } : {},
          // Declared positively as well, so a caller can page without parsing
          // a reason string: the next offset to pass, or null at the end.
          pageCut,
          nextOffset: pageCut ? pageOffset + results.length : null,
          // Which route matched, and how much of the corpus has a searchable
          // body. Without these a caller cannot tell a phrase hit (the text
          // says this verbatim) from a keyword coincidence (it discusses the
          // same words), nor "nothing matched" from "nothing could match" on a
          // database indexed before bodies were stored. Declared in
          // SearchResults and populated by searchContent; carried here because a
          // disclosure that stops at the search layer is not a disclosure.
          ...results.matchMode ? { matchMode: results.matchMode } : {},
          // Which words carried the match, when the answer is a keyword
          // coincidence rather than the phrase that was asked for. This was
          // computed, declared in SearchResults, and then dropped here — so
          // the comment above ("a disclosure that stops at the search layer
          // is not a disclosure") was true of every OTHER field on this
          // object and false of this one.
          ...results.termMatch ? { termMatch: results.termMatch } : {},
          ...results.bodyCoverage ? { bodyCoverage: results.bodyCoverage } : {},
          freshness: buildStalenessEnvelope(detail.summary, { kind: "dir" }),
          results
        },
        rows: results.map((r) => ({ fileId: r.fileId })),
        statuses: detail.statuses
      };
    };
    const pass12 = await runPass2();
    const staleFiles = collectStaleFiles(raw, pass12.rows, pass12.statuses);
    if (staleFiles.length > 0) {
      const decision = await maybeAutoRefresh(projectId, projectPath, staleFiles, { perCallOptOut: args.refresh === false });
      if (decision.action === "refreshed") {
        const pass2 = await runPass2();
        return textResult(JSON.stringify({ ...pass2.answer, autoRefresh: autoRefreshLine(decision) }, null, 2));
      }
      if (decision.action === "declined") {
        return textResult(JSON.stringify({ ...pass12.answer, autoRefresh: autoRefreshLine(decision) }, null, 2));
      }
    }
    return textResult(JSON.stringify(pass12.answer, null, 2));
  }
  if (mode === "symbol") {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const filePath = typeof args.filePath === "string" ? args.filePath.split("\\").join("/") : void 0;
    const scopedPath = filePath?.includes("/") ? resolve(projectPath, filePath) : void 0;
    const relativeScope = scopedPath ? relative(projectPath, scopedPath).split(sep).join("/") : void 0;
    if (scopedPath) {
      const scopedFile = raw.prepare(
        "SELECT path FROM brain_file WHERE project_id = ? AND (relative_path = ? OR path = ?) LIMIT 1"
      ).get(projectId, relativeScope, scopedPath);
      if (!scopedFile) {
        return textResult(
          `bb_search mode=symbol: filePath is not indexed: ${relativeScope} \u2014 a symbol lookup cannot be scoped to a file the index does not contain. Check the path (project-relative), or index it with bb_index, or call mode=file for the on-disk file`,
          true
        );
      }
    }
    const runPass2 = async () => {
      let found;
      const scopeRows = [];
      try {
        const scopedFile = scopedPath ? raw.prepare(
          "SELECT path FROM brain_file WHERE project_id = ? AND (relative_path = ? OR path = ?) LIMIT 1"
        ).get(projectId, relativeScope, scopedPath) : void 0;
        found = scopedPath && !scopedFile ? { matches: [] } : await ASTEngine.findSymbol(
          projectId,
          String(args.symbolName ?? args.query ?? "").trim(),
          scopedFile?.path ?? filePath
        );
        if (scopedFile) found.matches = found.matches.filter((match) => String(match.absolutePath ?? match.fileId) === scopedFile.path);
        if (scopedFile) scopeRows.push({ filePath: scopedFile.path });
        else if (scopedPath) scopeRows.push({ filePath: scopedPath });
      } catch (error) {
        return { envelope: `bb_search mode=symbol: ${error?.message ?? String(error)}` };
      }
      const matches = found.matches ?? [];
      const totalMatches = matches.length;
      const explicitLimit = args.limit === void 0 ? null : Number(args.limit);
      const pageLimit = explicitLimit ?? SYMBOL_DEFAULT_PAGE;
      const pageOffset = Number(args.offset ?? 0);
      const page = matches.slice(pageOffset, pageOffset + pageLimit);
      for (const m of page) {
        const absolute = String(m.absolutePath ?? m.fileId ?? "");
        const relativeSymbolPath = stripLeadingSlashes(String(m.relativePath ?? "").split("\\").join("/"));
        m.fileId = relativeSymbolPath ? `${String(projectId)}:${relativeSymbolPath}` : absolute;
        m.absolutePath = absolute;
        const sliced = symbolSourceSlice(
          projectPath,
          absolute,
          relativeSymbolPath,
          m.byteStart == null ? null : Number(m.byteStart),
          m.byteEnd == null ? null : Number(m.byteEnd)
        );
        m.source = sliced.source;
        m.sourceTruncated = sliced.sourceTruncated;
        if (sliced.sourceUnavailable) m.sourceUnavailable = sliced.sourceUnavailable;
        if (m.stale === void 0) m.stale = false;
      }
      let payloadChars = 2;
      let take = 0;
      for (const m of page) {
        const pretty = JSON.stringify(m, null, 2);
        const size = pretty.length + 4 * (pretty.split("\n").length + 1) + 2;
        if (take > 0 && payloadChars + size > SYMBOL_PAYLOAD_MAX_CHARS) break;
        payloadChars += size;
        take++;
      }
      const byteCut = take < page.length;
      const delivered = page.slice(0, take);
      const rows = [...scopeRows, ...delivered.map((m) => ({ filePath: String(m.absolutePath ?? m.fileId ?? "") }))];
      const detail = resolveRowsFreshnessDetailed(raw, projectId, rows);
      for (const m of delivered) {
        m.stale = detail.statuses.get(String(m.absolutePath ?? m.fileId ?? "")) !== "fresh";
      }
      const pageCut = pageOffset + delivered.length < totalMatches;
      const returned = delivered.length;
      return {
        answer: {
          ...found,
          matches: delivered,
          // `found` spells out absence, because an empty `matches` array is
          // otherwise the same shape as a symbol with no output.
          found: totalMatches > 0,
          totalMatches,
          returned,
          // SRCH-008: `truncated` now tells the truth about the DEFAULT page.
          // It used to read `false` whenever the caller omitted `limit`, because
          // the page was the whole set — a true flag on an unusable answer. Any
          // cut of any kind is truncated, and the reason names WHICH cut.
          truncated: pageCut || byteCut,
          ...pageCut ? { truncationReason: "page-limit", nextOffset: pageOffset + returned } : {},
          ...byteCut ? { truncationReason: pageCut ? "page-limit,payload-byte-cap" : "payload-byte-cap" } : {},
          // The bound the caller must be able to read back: the page size that
          // applied, and whether it was the tool's default or their request.
          pageLimit,
          pageLimitIsDefault: explicitLimit === null,
          ...byteCut ? { payloadChars, payloadMaxChars: SYMBOL_PAYLOAD_MAX_CHARS } : {},
          freshness: buildStalenessEnvelope(detail.summary, relativeScope === void 0 ? { kind: "dir" } : { kind: "file", path: relativeScope })
        },
        rows,
        statuses: detail.statuses
      };
    };
    const pass12 = await runPass2();
    if ("envelope" in pass12) return textResult(pass12.envelope, true);
    const staleFiles = collectStaleFiles(raw, pass12.rows, pass12.statuses);
    if (staleFiles.length > 0) {
      const decision = await maybeAutoRefresh(projectId, projectPath, staleFiles, { perCallOptOut: args.refresh === false });
      if (decision.action === "refreshed") {
        const pass2 = await runPass2();
        if ("envelope" in pass2) return textResult(pass2.envelope, true);
        return textResult(JSON.stringify({ ...pass2.answer, autoRefresh: autoRefreshLine(decision) }, null, 2));
      }
      if (decision.action === "declined") {
        return textResult(JSON.stringify({ ...pass12.answer, autoRefresh: autoRefreshLine(decision) }, null, 2));
      }
    }
    return textResult(JSON.stringify(pass12.answer, null, 2));
  }
  const query = String(args.query ?? "").trim();
  if (!query) return textResult("bb_search: query must not be empty", true);
  const runPass = async () => {
    const results = await BrainTools.searchCode(projectId, query, {
      maxResults: Number(args.limit ?? 15),
      languages: args.language ? [String(args.language)] : void 0,
      symbolKind: args.symbolKind ? String(args.symbolKind) : void 0,
      includeContent: args.includeContent === true,
      exact: args.exact === true,
      caseSensitive: args.caseSensitive === true,
      regex: args.regex === true,
      offset: Number(args.offset ?? 0)
    });
    const lines = results.map((result) => {
      const stale = result.stale ? " [STALE]" : "";
      const snippet = result.snippet && result.snippet !== result.symbolName ? `
    ${String(result.snippet).split("\n").slice(0, 8).join("\n    ")}${result.stale ? "\n    [snippet read from the current file; the line numbers above are from the index]" : ""}` : "";
      return `${result.symbolName} [${result.symbolType}] ${result.file}:${result.line} (${result.language})${stale}${snippet}`;
    });
    const total = results.totalMatches ?? results.length;
    const totalIsFloor = results.totalMatchesAtLeast === true;
    const totalLabel = totalIsFloor ? "totalMatchesAtLeast" : "totalMatches";
    const footer = [];
    if (total > lines.length) {
      footer.push(
        (totalIsFloor ? `showing ${lines.length} of at least ${total} matches` : `showing ${lines.length} of ${total} match${total === 1 ? "" : "es"}`) + (results.truncated ? ` \u2014 TRUNCATED: ${results.truncationReason === "page-limit" ? "this is a page of a larger match set \u2014 pass offset to continue" : "a candidate cap, the noise filter or the time budget kept matches out of this page"}` : "")
      );
    }
    if ((results.staleCount ?? 0) > 0) footer.push(`${results.staleCount} of ${lines.length} results are STALE \u2014 the file changed after indexing`);
    if (results.freshnessError) footer.push("freshness could not be resolved for these results (staleCount is not a freshness claim)");
    const scanCut = results.truncated === true && results.truncationReason !== "page-limit";
    if (scanCut && lines.length === 0) {
      footer.push(
        `scan was cut short (${results.truncationReason ?? "unknown"}) over ${results.scannedRows ?? "some"} candidate rows \u2014 this is NOT a complete answer`
      );
    } else if (scanCut) {
      footer.push(`TRUNCATED (${results.truncationReason ?? "unknown"}) \u2014 this page is not the whole match set`);
    }
    footer.push(
      `[match-set] searchMode=symbols ${totalLabel}=${total} returned=${lines.length} truncated=${results.truncated === true} staleCount=${results.staleCount ?? 0}` + (results.truncationReason ? ` truncationReason=${results.truncationReason}` : "") + (totalIsFloor ? " totalMatchesComplete=false" : "") + (results.freshnessError ? " freshnessError=true" : "")
    );
    return {
      text: lines.length ? lines.join("\n") + (footer.length ? `
${footer.join("\n")}` : "") : (
        // SRCH-006: `limit:0` (and any page past the end) answered `no results
        // for "…"` while the very next line reported a non-zero match set —
        // prose that reads as absence beside a count that says otherwise. An
        // empty PAGE over a non-empty match set is now stated as such.
        (total > 0 ? `no rows on this page for "${query}" \u2014 ${totalIsFloor ? "at least " : ""}${total} match${total === 1 ? "" : "es"} exist; pass a smaller offset or a non-zero limit to see them` : `no results for "${query}"`) + (footer.length ? `
${footer.join("\n")}` : "")
      ),
      results,
      lines,
      rows: results.map((r) => ({ fileId: r.fileId }))
    };
  };
  const pass1 = await runPass();
  if ((pass1.results.staleCount ?? 0) > 0) {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const detail = resolveRowsFreshnessDetailed(raw, projectId, pass1.rows);
    const staleFiles = collectStaleFiles(raw, pass1.rows, detail.statuses);
    if (staleFiles.length > 0) {
      const decision = await maybeAutoRefresh(projectId, projectPath, staleFiles, { perCallOptOut: args.refresh === false });
      if (decision.action === "refreshed") {
        const pass2 = await runPass();
        return textResult(`${pass2.text}
${autoRefreshLine(decision)}`);
      }
      if (decision.action === "declined") {
        return textResult(`${pass1.text}
${autoRefreshLine(decision)}`);
      }
    }
  }
  return textResult(pass1.text);
};

// src/intelligence/search/quick-answer.ts
import { existsSync as existsSync2 } from "fs";

// src/intelligence/search/semantic-search.ts
var VECTOR_SCAN_CAP_DEFAULT = 2e4;
var VECTOR_SCAN_HARD_MAX = 2e5;
function resolveVectorScanCap(env) {
  const declared = Number(env.BB_VECTOR_SCAN_CAP);
  if (!Number.isFinite(declared) || declared < 1) return VECTOR_SCAN_CAP_DEFAULT;
  return Math.min(Math.floor(declared), VECTOR_SCAN_HARD_MAX);
}
var VECTOR_SCAN_CAP = resolveVectorScanCap(process.env);
var EMBEDDING_WAIT_CEILING_MS = 2e3;
var EMBEDDING_WAIT_HARD_MAX_MS = 6e4;
function resolveEmbeddingWaitMs(env) {
  const fromEnv = Number(env.BB_EMBEDDING_TIMEOUT_MS);
  const declared = Number.isFinite(fromEnv) && fromEnv > 0;
  if (declared) return Math.min(fromEnv, EMBEDDING_WAIT_HARD_MAX_MS);
  return Math.min(3e4, EMBEDDING_WAIT_CEILING_MS);
}
var NON_DISCRIMINATIVE_MARGIN = 0.05;
var DENSE_MODEL_FLOOR = 0.35;
var NON_DENSE_MODELS = /* @__PURE__ */ new Set(["tfidf-v1"]);
async function measureCounts(raw, projectId, model, dimension) {
  let librarySymbols = 0;
  let libraryEmbeddings = 0;
  let comparableEmbeddings = 0;
  try {
    librarySymbols = raw.prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?").get(projectId)?.c ?? 0;
    const DENSE_READABLE = "(embedding_blob IS NOT NULL OR embedding_vector IS NOT NULL)";
    libraryEmbeddings = raw.prepare(`SELECT COUNT(DISTINCT entity_id) AS c FROM brain_semantic_embedding WHERE project_id = ? AND ${DENSE_READABLE}`).get(projectId)?.c ?? 0;
    if (model !== null) {
      comparableEmbeddings = raw.prepare(`SELECT COUNT(DISTINCT entity_id) AS c FROM brain_semantic_embedding WHERE project_id = ? AND embedding_model = ? AND vector_dimension = ? AND ${DENSE_READABLE}`).get(projectId, model, dimension)?.c ?? 0;
    }
  } catch {
  }
  return {
    queryModel: model ?? "none",
    dimension,
    // A model is only named when one was resolved, and a count is only scoped when a
    // model exists. `model === null` is exactly the "nothing was compared" case: the
    // zero below is then ABSENCE, not a measurement (ASK-003).
    measured: model !== null,
    comparableSymbols: librarySymbols,
    comparableEmbeddings,
    comparableCoverage: librarySymbols > 0 ? comparableEmbeddings / librarySymbols : 0,
    librarySymbols,
    libraryEmbeddings,
    libraryCoverage: librarySymbols > 0 ? libraryEmbeddings / librarySymbols : 0
  };
}
var blobColumnByHandle = /* @__PURE__ */ new WeakMap();
function hasBlobColumn(raw) {
  const cached = blobColumnByHandle.get(raw);
  if (cached !== void 0) return cached;
  let has2 = false;
  try {
    has2 = raw.prepare("PRAGMA table_info(brain_semantic_embedding)").all().some((c) => c.name === "embedding_blob");
  } catch {
    has2 = false;
  }
  blobColumnByHandle.set(raw, has2);
  return has2;
}
async function boundedWait(promise, waitMs) {
  let timer = null;
  const timeout = new Promise((resolve2) => {
    timer = setTimeout(() => resolve2({ timedOut: true }), waitMs);
    if (typeof timer.unref === "function") timer.unref();
  });
  const settled = promise.then(
    (value) => ({ timedOut: false, value }),
    () => ({ timedOut: true })
  );
  const winner = await Promise.race([settled, timeout]);
  if (timer) clearTimeout(timer);
  return winner;
}
async function semanticVectorSearch(projectId, query, options = {}) {
  const maxResults = Math.max(1, Math.min(100, Math.floor(options.maxResults ?? 50)));
  let raw;
  try {
    raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  } catch (error) {
    return unreadableResult(projectId, error?.message ?? String(error));
  }
  const waitCeilingMs = resolveEmbeddingWaitMs(process.env);
  let queryVector = [];
  let queryModel = "unknown";
  let embeddingBound;
  try {
    const raced = await boundedWait(SemanticEngine.embed(query, projectId), waitCeilingMs);
    if (raced.timedOut) {
      embeddingBound = { waitCeilingMs, timedOut: true, fellBackTo: "keyword-fallback" };
      const timeoutComparison = await measureCounts(raw, projectId, null, 0);
      return await keywordFallback(projectId, query, options, maxResults, "embedding-timeout", {
        comparison: timeoutComparison,
        scan: emptyScan(),
        ...embeddingBound ? { embeddingBound } : {},
        extraUnknowns: [
          `The embedding provider did not answer within ${waitCeilingMs} ms. The local word-vector fallback space was REMOVED, so this answer is a KEYWORD match over the FTS index (which covers every one of the ${timeoutComparison.librarySymbols.toLocaleString()} indexed symbols) and not a semantic ranking. Raise BB_EMBEDDING_TIMEOUT_MS if the provider is merely slow.`
        ]
      });
    } else {
      queryVector = raced.value;
      queryModel = SemanticEngine.getLastEmbeddingModel();
    }
  } catch {
    return await keywordFallback(projectId, query, options, maxResults, "embedding-error", {
      comparison: await measureCounts(raw, projectId, null, 0),
      scan: emptyScan(),
      ...embeddingBound ? { embeddingBound } : {}
    });
  }
  if (!queryVector || queryVector.length === 0) {
    return await keywordFallback(projectId, query, options, maxResults, "no-query-vector", {
      comparison: await measureCounts(raw, projectId, null, 0),
      scan: emptyScan(),
      ...embeddingBound ? { embeddingBound } : {}
    });
  }
  let dimension = queryVector.length;
  if (queryVector.every((component) => component === 0)) {
    return await keywordFallback(projectId, query, options, maxResults, "degenerate-query-vector", {
      comparison: await measureCounts(raw, projectId, queryModel, dimension),
      scan: emptyScan(),
      ...embeddingBound ? { embeddingBound } : {}
    });
  }
  if (NON_DENSE_MODELS.has(queryModel)) {
    return await keywordFallback(projectId, query, options, maxResults, "non-dense-query-model", {
      comparison: await measureCounts(raw, projectId, null, 0),
      scan: emptyScan(),
      ...embeddingBound ? { embeddingBound } : {}
    });
  }
  let spacePlan = null;
  let pendingBackfillNote = null;
  try {
    const librarySymbols = (await measureCounts(raw, projectId, null, 0)).librarySymbols;
    spacePlan = planEmbeddingSpaces({
      configuredModel: await resolveConfiguredEmbeddingModel(),
      localModel: SemanticEngine.LEGACY_LOCAL_MODEL_LABEL,
      symbolCount: librarySymbols,
      spaces: readEmbeddingSpaces(raw, projectId)
    });
    if (spacePlan.pendingBackfill) pendingBackfillNote = spacePlan.pendingDetail;
  } catch {
  }
  const fallbackExtras = pendingBackfillNote ? { extraUnknowns: [pendingBackfillNote] } : {};
  if (spacePlan && spacePlan.compareModel === null) {
    const underCovered = await measureCounts(raw, projectId, queryModel, dimension);
    const covered = underCovered.comparableSymbols > 0 || underCovered.librarySymbols > 0 ? underCovered.comparableCoverage : 0;
    return await keywordFallback(projectId, query, options, maxResults, "configured-space-under-covered", {
      comparison: underCovered,
      scan: emptyScan(),
      ...embeddingBound ? { embeddingBound } : {},
      extraUnknowns: [
        `The configured embedding space ${queryModel} covers ${underCovered.comparableEmbeddings} of ${underCovered.librarySymbols} indexed symbols (${(covered * 100).toFixed(3)}%), below the ${(MIN_CONFIGURED_SPACE_COVERAGE * 100).toFixed(0)}% floor at which a vector answer is presented as "the configured space". A scan over that share cannot rank the codebase \u2014 it would rank the ${underCovered.comparableEmbeddings} symbols that happen to be embedded \u2014 so it was not run and this answer is LEXICAL over the whole corpus. The cause is an unfinished backfill, not your question: \`bb index\` (or \`bb index --force\`) fills the space.`,
        ...pendingBackfillNote ? [pendingBackfillNote] : []
      ]
    });
  }
  const comparison = await measureCounts(raw, projectId, queryModel, dimension);
  const columnsBase = "SELECT brain_semantic_embedding.rowid AS rowid, brain_semantic_embedding.entity_id AS entityId, brain_semantic_embedding.embedding_vector AS vector, ";
  const columnsBlob = columnsBase + "brain_semantic_embedding.embedding_blob AS blob, brain_semantic_embedding.embedding_model AS model ";
  const columnsJson = columnsBase + "brain_semantic_embedding.embedding_model AS model ";
  const scanOrder = process.env.BB_ASK_SCAN_ORDER === "entity" ? "entity" : "hash";
  const codeOnlyRequested = process.env.BB_ASK_SCAN_CODE_ONLY === "0" ? false : true;
  const CODE_LANGUAGES = [
    "dart",
    "typescript",
    "tsx",
    "javascript",
    "jsx",
    "python",
    "go",
    "java",
    "kotlin",
    "rust",
    "ruby",
    "swift",
    "c",
    "cpp",
    "cs",
    "csharp",
    "php",
    "scala",
    "elixir",
    "clojure",
    "haskell",
    "lua",
    "r",
    "julia",
    "zig"
  ];
  const codeLanguagesSql = CODE_LANGUAGES.map((l) => `'${l}'`).join(",");
  const codeFilterJoin = "JOIN brain_symbol s ON s.id = brain_semantic_embedding.entity_id JOIN brain_file f ON f.id = s.file_id ";
  const scanWhere = "WHERE brain_semantic_embedding.project_id = ? AND brain_semantic_embedding.embedding_model = ? AND brain_semantic_embedding.vector_dimension = ? ";
  const codePoolWhere = `AND f.language IN (${codeLanguagesSql}) `;
  const runScan = (codeOnly) => {
    const from = "FROM brain_semantic_embedding " + (codeOnly ? codeFilterJoin : "") + scanWhere + (codeOnly ? codePoolWhere : "") + (scanOrder === "hash" ? "ORDER BY (brain_semantic_embedding.rowid * 2654435761) % 4294967296 LIMIT ?" : "ORDER BY brain_semantic_embedding.entity_id LIMIT ?");
    let poolRows = 0;
    try {
      poolRows = Number(
        raw.prepare(`SELECT COUNT(*) AS c ${from.replace(/ORDER BY[\s\S]*$/, "")}`).get(projectId, queryModel, dimension)?.c ?? 0
      );
    } catch {
      poolRows = 0;
    }
    const bind = [projectId, queryModel, dimension, VECTOR_SCAN_CAP];
    let rows;
    if (hasBlobColumn(raw)) {
      try {
        rows = raw.prepare(columnsBlob + from).all(...bind);
      } catch {
        blobColumnByHandle.set(raw, false);
        rows = raw.prepare(columnsJson + from).all(...bind);
      }
    } else {
      rows = raw.prepare(columnsJson + from).all(...bind);
    }
    return { rows, poolRows };
  };
  const queryF32 = new Float32Array(dimension);
  for (let i = 0; i < dimension; i++) queryF32[i] = queryVector[i];
  const scratch = new Float32Array(dimension);
  const scoreRows = (rows) => {
    const scored2 = [];
    for (const row of rows) {
      const vec = readRowVector(row.blob ?? null, row.vector, dimension, scratch);
      if (!vec) continue;
      const similarity = cosineFloat32(queryF32, vec, dimension);
      if (Number.isFinite(similarity)) scored2.push({ entityId: row.entityId, similarity });
    }
    return scored2;
  };
  const threshold = options.similarityThreshold ?? DENSE_MODEL_FLOOR;
  const codePool = runScan(codeOnlyRequested);
  let activePoolRows = codePool.poolRows;
  let scannedRows = codePool.rows.length;
  let scored = scoreRows(codePool.rows);
  let pool = codeOnlyRequested ? "code" : "all";
  let fellBackFromCodePool = false;
  if (codeOnlyRequested && !scored.some((s) => s.similarity >= threshold)) {
    const fullPool = runScan(false);
    if (fullPool.rows.length > 0) {
      pool = "all";
      fellBackFromCodePool = true;
      activePoolRows = fullPool.poolRows;
      scannedRows = fullPool.rows.length;
      scored = scoreRows(fullPool.rows);
    }
  }
  if (scannedRows === 0) {
    return await keywordFallback(projectId, query, options, maxResults, "no-matching-model-embeddings", {
      comparison,
      scan: emptyScan(),
      ...embeddingBound ? { embeddingBound } : {},
      ...fallbackExtras
    });
  }
  const aboveThreshold = scored.filter((s) => s.similarity >= threshold);
  const ranked = aboveThreshold.sort((a, b) => b.similarity - a.similarity).slice(0, Math.min(maxResults * 10, 500));
  const scan = {
    cap: VECTOR_SCAN_CAP,
    scannedRows,
    filteredRows: scored.length,
    rankedCandidates: aboveThreshold.length,
    capped: scannedRows >= VECTOR_SCAN_CAP,
    // ASK-017: the prose that explains a cap must be derived from what RAN.
    order: scanOrder,
    pool,
    poolRows: activePoolRows,
    ...fellBackFromCodePool ? { fallbackFromCodePool: true } : {}
  };
  if (ranked.length === 0) {
    return await keywordFallback(projectId, query, options, maxResults, "no-vector-above-threshold", {
      comparison,
      scan,
      ...embeddingBound ? { embeddingBound } : {},
      ...fallbackExtras
    });
  }
  const results = await resolveEntities(projectId, ranked, options, maxResults);
  if (results.length === 0) {
    return await keywordFallback(projectId, query, options, maxResults, "no-resolvable-entities", {
      comparison,
      scan,
      ...embeddingBound ? { embeddingBound } : {},
      ...fallbackExtras
    });
  }
  const rankedScores = ranked.map((r) => r.similarity);
  const topScore = rankedScores[0];
  const competitors = rankedScores.filter((s) => s >= topScore - NON_DISCRIMINATIVE_MARGIN).length - 1;
  const lastEmbeddingError = SemanticEngine.lastEmbeddingError();
  const providerLimited = typeof lastEmbeddingError === "string" && /rate.?limit|429|quota/i.test(lastEmbeddingError);
  return {
    results,
    provenance: makeProvenance({
      evidenceClass: "semantic_candidate",
      engine: "semantic-search@intelligence",
      engineVersion: "m10.03",
      projectId,
      source: "brain_semantic_embedding",
      limitations: ["Semantic similarity is candidate discovery and does not prove behavior, ownership, or architecture."],
      truncated: scan.capped,
      unknowns: [
        ...competitors > 0 ? [
          `The ranking is not discriminative: ${competitors} other candidate(s) scored within ${NON_DISCRIMINATIVE_MARGIN} of the best (top score ${topScore.toFixed(4)}), so the scores separate these results by vocabulary rather than by anything about the question. This is reported instead of a confidence number because a number there would be false precision. Coverage is ${(comparison.comparableCoverage * 100).toFixed(1)}% in this comparison space \u2014 discrimination improves as coverage does, and the configured-model backfill is what raises it.${providerLimited ? " The backfill is currently PROVIDER-LIMITED: the last embedding attempt was rate-limited, so coverage cannot rise until the provider has quota again. This is a supply problem, not a ranking problem \u2014 no change to the scoring would make these vectors more separable." : ""}`
        ] : [],
        // A TIMED-OUT QUERY NEVER REACHES THIS LINE. The timeout arm above returns
        // `keywordFallback()` directly, because there is no local space left to rank
        // in; this branch used to say "the question was embedded with the local
        // word-vector model (local-word-vectors-v3)", which named a space the product
        // can no longer fill. `embeddingBound` is therefore undefined on every vector
        // answer, and a non-timed-out bound is nothing to declare.
        ...[],
        ...embeddingBound?.timedOut ? [`IMPOSSIBLE: a timed-out embedding cannot reach a vector answer \u2014 the local word-vector fallback space was removed, so a timeout routes to the keyword fallback. Reaching this line means the routing above was bypassed.`] : [],
        ...pendingBackfillNote ? [pendingBackfillNote] : []
      ]
    }),
    metadata: {
      queryModel,
      indexModel: queryModel,
      method: "vector",
      dimension,
      scannedRows: scan.scannedRows,
      filteredRows: scan.filteredRows,
      discriminative: competitors === 0,
      nonDiscriminativeCompetitors: competitors,
      indexSymbolCount: comparison.librarySymbols,
      embeddedSymbolCount: comparison.comparableEmbeddings,
      embeddingCoverage: comparison.comparableCoverage
    },
    comparison,
    scan,
    ...embeddingBound ? { embeddingBound } : {}
  };
}
function emptyScan() {
  return { cap: VECTOR_SCAN_CAP, scannedRows: 0, filteredRows: 0, rankedCandidates: 0, capped: false };
}
function unreadableResult(projectId, error) {
  const comparison = {
    queryModel: "none",
    dimension: 0,
    // The index could not be opened: no space, no model, no comparison.
    measured: false,
    comparableSymbols: 0,
    comparableEmbeddings: 0,
    comparableCoverage: 0,
    librarySymbols: 0,
    libraryEmbeddings: 0,
    libraryCoverage: 0
  };
  return {
    results: [],
    provenance: makeProvenance({
      evidenceClass: "unknown",
      engine: "semantic-search@intelligence",
      engineVersion: "m10.03",
      projectId,
      source: "index-not-readable",
      limitations: ["The index could not be opened read-only, so nothing could be compared."],
      unknowns: [`Index read failed: ${error}`]
    }),
    metadata: {
      queryModel: "none",
      indexModel: "none",
      method: "keyword-fallback",
      dimension: 0,
      scannedRows: 0,
      filteredRows: 0,
      fallbackReason: "index-not-readable",
      indexSymbolCount: 0,
      embeddedSymbolCount: 0,
      embeddingCoverage: 0
    },
    comparison,
    scan: emptyScan()
  };
}
async function resolveEntities(projectId, ranked, options, maxResults) {
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  const ids = ranked.map((r) => r.entityId);
  if (ids.length === 0) return [];
  const placeholders2 = ids.map(() => "?").join(",");
  const symbols = raw.prepare(
    "SELECT s.id, s.name, s.symbol_type AS symbolType, COALESCE(s.line_start, 0) AS line, COALESCE(s.line_end, 0) AS lineEnd, f.id AS fileId, f.relative_path AS relativePath, f.path AS filePath, COALESCE(f.language, 'unknown') AS language FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.id IN (" + placeholders2 + ")"
  ).all(projectId, ...ids);
  const symbolMap = new Map(symbols.map((s) => [s.id, s]));
  const freshness = checkResultsFreshness(raw, symbols.map((s) => ({ fileId: s.fileId })));
  const results = [];
  for (const entry of ranked) {
    if (results.length >= maxResults) break;
    const symbol = symbolMap.get(entry.entityId);
    if (!symbol) continue;
    if (analysis_exclusions_exports.isAnalysisExcluded(symbol.relativePath)) continue;
    if (options.filePath && !symbol.relativePath.includes(options.filePath) && !symbol.filePath.includes(options.filePath)) continue;
    if (options.languages?.length && !options.languages.includes(symbol.language)) continue;
    if (options.symbolKind && symbol.symbolType !== options.symbolKind) continue;
    const snippet = await readSymbolSnippet(symbol.filePath, symbol.line, symbol.lineEnd, 30) || symbol.name;
    const status = freshness.get(symbol.fileId);
    results.push({
      entityId: entry.entityId,
      symbolName: symbol.name,
      symbolType: symbol.symbolType,
      file: symbol.relativePath,
      line: symbol.line,
      snippet,
      similarity: entry.similarity,
      language: symbol.language,
      stale: status === "stale" || status === "missing" || void 0,
      missing: status === "missing" || void 0,
      fileId: symbol.fileId
    });
  }
  return results;
}
async function keywordFallback(projectId, query, options, maxResults, reason, facts) {
  const { searchContent } = await import("./content-search-TFEYW32R.js");
  let content = [];
  let lexicalTotal;
  let lexicalCapped = false;
  let lexicalMatchMode;
  let lexicalBodyCoverage;
  try {
    content = await searchContent(projectId, query, {
      maxResults,
      languages: options.languages,
      symbolKind: options.symbolKind
    });
    const meta = content;
    if (typeof meta.totalMatches === "number" && Number.isFinite(meta.totalMatches)) lexicalTotal = meta.totalMatches;
    lexicalCapped = meta.truncated === true;
    if (meta.matchMode === "phrase" || meta.matchMode === "terms") lexicalMatchMode = meta.matchMode;
    if (meta.bodyCoverage && typeof meta.bodyCoverage === "object") lexicalBodyCoverage = meta.bodyCoverage;
  } catch {
    content = [];
    lexicalTotal = void 0;
  }
  const results = content.map((row) => ({
    entityId: row.fileId,
    symbolName: row.symbolName || row.context,
    symbolType: row.symbolType || "symbol",
    file: row.file,
    line: row.line,
    snippet: row.snippet,
    similarity: null,
    language: row.language,
    stale: row.stale === true || void 0,
    fileId: row.fileId
  }));
  return {
    results,
    provenance: makeProvenance({
      evidenceClass: "semantic_candidate",
      engine: "semantic-search@intelligence",
      engineVersion: "m10.03",
      projectId,
      source: "content-search-fallback",
      limitations: ["Keyword fallback is not vector-ranked and similarity is not meaningful; results are candidate discovery, not behavioral proof."],
      truncated: facts.scan.capped,
      unknowns: [reason, ...facts.extraUnknowns ?? []]
    }),
    metadata: {
      // A keyword answer still carries the vector space that was COMPARED before
      // the lexical route answered (the coverage number beside it describes that
      // space). Hardcoding "none" here hid the model from every keyword-fallback
      // line — measured on bettercap: `queryModel=none` on a line whose
      // `embeddingCoverage=0% (1/55785 … in this model space)` named no model.
      queryModel: facts.comparison.queryModel,
      indexModel: facts.comparison.queryModel,
      method: "keyword-fallback",
      dimension: facts.comparison.dimension,
      scannedRows: facts.scan.scannedRows,
      filteredRows: facts.scan.filteredRows,
      fallbackReason: reason,
      // The terms route reports which query words produced these rows; a match on
      // ONE common word is a coincidence with any query sharing that word, and an
      // answer that lists code blocks without saying so reads as a finding.
      ...content.termMatch ? { termMatch: content.termMatch } : {},
      indexSymbolCount: facts.comparison.librarySymbols,
      embeddedSymbolCount: facts.comparison.libraryEmbeddings,
      embeddingCoverage: facts.comparison.libraryCoverage
    },
    comparison: facts.comparison,
    scan: facts.scan,
    ...facts.embeddingBound ? { embeddingBound: facts.embeddingBound } : {},
    // Absent (not zero) when the lexical engine did not report a count: a
    // fallback that threw has an UNKNOWN match set, and `0` would be a claim.
    ...lexicalTotal === void 0 ? {} : {
      lexicalMatchSet: {
        totalMatches: lexicalTotal,
        capped: lexicalCapped,
        ...lexicalMatchMode ? { matchMode: lexicalMatchMode } : {},
        ...lexicalBodyCoverage ? { bodyCoverage: lexicalBodyCoverage } : {}
      }
    }
  };
}

// src/intelligence/search/quick-answer.ts
var ENGINE = "quick-answer@intelligence";
var ENGINE_VERSION = "m10.04";
var ASK_LIMIT_MIN = 1;
var ASK_LIMIT_MAX = 100;
var ASK_LIMIT_DEFAULT = 5;
var ASK_LIMIT_REFUSAL = "bb_ask: limit must be a whole number between 1 and 100 \u2014 0 would return no matches (it is refused, not silently answered), and above 100 the answer stops being a bounded page; refused rather than clamped.";
function scanCapSentence(r) {
  const cap = r.scanCap;
  const poolText = r.scanPool === "code" ? "code vectors" : "vectors";
  const how = r.scanOrder === "hash" ? "a deterministic PSEUDO-RANDOM SAMPLE of the embedding table (hash order, not path order)" : "a deterministic prefix of the embedding table (ordered by entity_id)";
  const covered = typeof r.scanPoolRows === "number" && r.scanPoolRows > 0 && typeof cap === "number" ? ` \u2014 ${cap.toLocaleString("en-US")} of ${r.scanPoolRows.toLocaleString("en-US")} ${poolText} (${(cap / r.scanPoolRows * 100).toFixed(1)}% of the pool)` : "";
  const fellBack = r.scanFallbackFromCodePool === true ? "; the CODE pool produced nothing above the similarity floor, so this scan fell back to the FULL pool (non-code vectors included)" : "";
  return `scan cap ${cap} reached; candidates are ${how}${covered}${fellBack}. Results are bounded by this sample, not by the whole corpus`;
}
function semanticProvenance(projectId, inner) {
  return makeProvenance({
    evidenceClass: "semantic_candidate",
    engine: ENGINE,
    engineVersion: ENGINE_VERSION,
    projectId,
    source: "semantic-search@intelligence",
    limitations: inner.limitations,
    truncated: inner.truncated,
    unknowns: inner.unknowns.length ? inner.unknowns : ["The natural-language query is matched by similarity, not parsed for intent."]
  });
}
function fallbackProvenance(projectId, reason) {
  return makeProvenance({
    evidenceClass: "unknown",
    engine: ENGINE,
    engineVersion: ENGINE_VERSION,
    projectId,
    source: "symbol-search@intelligence",
    limitations: ["No semantic or statistical answer derived; only named-symbol matches returned."],
    unknowns: [reason]
  });
}
function emptyProvenance(projectId) {
  return makeProvenance({
    evidenceClass: "unknown",
    engine: ENGINE,
    engineVersion: ENGINE_VERSION,
    projectId,
    source: "no-result",
    limitations: ["No indexed evidence matched the query."],
    unknowns: ["Query may refer to behavior not captured by the AST index."]
  });
}
async function indexState(projectId) {
  const dbPath = BrainDatabase.getDbPath(projectId);
  if (!existsSync2(dbPath)) return { state: "empty", dbPath };
  try {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const row = raw.prepare("SELECT COUNT(*) c FROM brain_file WHERE project_id = ?").get(projectId);
    return { state: (row?.c ?? 0) > 0 ? "indexed" : "empty", dbPath };
  } catch (error) {
    return { state: "unreadable", error: error?.message ?? String(error), dbPath };
  }
}
async function readIndexSnapshot(projectId) {
  try {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const row = raw.prepare(
      "SELECT time_updated AS updatedAt, last_full_index AS lastFullIndex, last_incremental_index AS lastIncrementalIndex FROM brain_index_status WHERE project_id = ?"
    ).get(projectId);
    if (!row || row.updatedAt == null) return null;
    const updatedAt = Number(row.updatedAt);
    return {
      updatedAt,
      ageMs: Number.isFinite(updatedAt) ? Math.max(0, Date.now() - updatedAt) : null,
      lastFullIndex: row.lastFullIndex == null ? null : Number(row.lastFullIndex),
      lastIncrementalIndex: row.lastIncrementalIndex == null ? null : Number(row.lastIncrementalIndex)
    };
  } catch {
    return null;
  }
}
var LANGUAGE_ALIASES = {
  "c++": "cpp",
  "cpp": "cpp",
  "c#": "csharp",
  "csharp": "csharp",
  "objective c": "objective-c",
  "objective-c": "objective-c",
  "objc": "objective-c",
  "js": "javascript",
  "node": "javascript",
  "javascript": "javascript",
  "ts": "typescript",
  "typescript": "typescript",
  "py": "python",
  "python": "python",
  "rb": "ruby",
  "ruby": "ruby",
  "golang": "go",
  "go": "go",
  "kt": "kotlin",
  "kotlin": "kotlin",
  "rs": "rust",
  "rust": "rust",
  "sh": "bash",
  "shell": "bash",
  "bash": "bash",
  "yml": "yaml",
  "yaml": "yaml",
  "md": "markdown",
  "markdown": "markdown",
  "cs": "csharp",
  "vb": "visualbasic",
  "visualbasic": "visualbasic",
  "fs": "fsharp",
  "fsharp": "fsharp",
  "swift": "swift",
  "dart": "dart",
  "php": "php",
  "perl": "perl",
  "lua": "lua",
  "r": "r",
  "scala": "scala",
  "groovy": "groovy",
  "clojure": "clojure",
  "elixir": "elixir",
  "erlang": "erlang",
  "haskell": "haskell",
  "zig": "zig",
  "nim": "nim",
  "hcl": "hcl",
  "sql": "sql"
};
var COUNTABLE = [
  { nouns: ["symbol", "symbols"], label: "symbols", types: null },
  { nouns: ["function", "functions", "method", "methods", "routine", "routines", "procedure", "procedures", "func", "funcs"], label: "functions", types: ["function", "method"] },
  { nouns: ["class", "classes"], label: "classes", types: ["class"] },
  { nouns: ["interface", "interfaces"], label: "interfaces", types: ["interface"] },
  { nouns: ["struct", "structs", "record", "records"], label: "structs", types: ["struct", "class"] },
  { nouns: ["enum", "enums"], label: "enums", types: ["enum"] },
  { nouns: ["trait", "traits"], label: "traits", types: ["interface", "class"] },
  { nouns: ["type", "types", "typedef", "typedefs"], label: "types", types: ["type", "interface"] },
  { nouns: ["constant", "constants", "consts"], label: "constants", types: ["constant", "variable"] },
  { nouns: ["relationship", "relationships", "relation", "relations", "edge", "edges"], label: "relationships", table: "brain_relationship" },
  { nouns: ["import", "imports", "dependency", "dependencies"], label: "imports", table: "brain_import" }
];
var NOT_COUNTABLE = [
  "endpoint",
  "endpoints",
  "route",
  "routes",
  "line",
  "lines",
  "todo",
  "todos",
  "comment",
  "comments",
  "test",
  "tests",
  "bug",
  "bugs",
  "issue",
  "issues",
  "component",
  "components",
  "module",
  "modules",
  "package",
  "packages",
  "variable",
  "variables",
  "field",
  "fields",
  "parameter",
  "parameters",
  "argument",
  "arguments"
];
var STOPWORDS = /* @__PURE__ */ new Set([
  "how",
  "many",
  "much",
  "there",
  "are",
  "is",
  "in",
  "of",
  "the",
  "this",
  "that",
  "project",
  "code",
  "does",
  "do",
  "did",
  "have",
  "has",
  "a",
  "an",
  "it",
  "we",
  "i",
  "to",
  "for",
  "and",
  "total",
  "currently",
  "get",
  "me",
  "give",
  "show",
  "tell",
  "list",
  "count",
  "please",
  "want",
  "need",
  "know",
  "number"
]);
function words(lower) {
  return lower.split(" ").filter((w) => w.length > 0);
}
function hasLetterOrDigit(query) {
  const lower = query.toLowerCase();
  const upper = query.toUpperCase();
  for (let i = 0; i < lower.length; i++) {
    if (lower[i] !== upper[i]) return true;
    if (lower[i] >= "0" && lower[i] <= "9") return true;
  }
  return false;
}
function has(lower, phrase) {
  return lower.includes(phrase);
}
function stripTrailingPunctuation(name) {
  const PUNCTUATION = ".,;:!?";
  let end = name.length;
  while (end > 0 && PUNCTUATION.includes(name[end - 1])) end--;
  return name.slice(0, end);
}
function containsWhitespace(value) {
  for (const character of value) {
    if (character.trim().length === 0) return true;
  }
  return false;
}
async function exactSymbolMatch(projectId, query) {
  const name = stripTrailingPunctuation(query.trim()).trim();
  if (name.length < 2 || name.length > 120 || containsWhitespace(name)) return null;
  try {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const row = raw.prepare(
      "SELECT s.name, s.symbol_type AS symbolType, COALESCE(s.line_start, 0) AS line, s.id AS entityId, f.relative_path AS file, f.file_hash AS fileHash, f.path AS filePath, f.size_bytes AS sizeBytes, f.last_modified AS lastModified FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.name = ? COLLATE NOCASE AND COALESCE(s.line_start, 0) > 0 ORDER BY s.id ASC LIMIT 1"
    ).get(projectId, name);
    if (!row) return null;
    const missing = !existsSync2(row.filePath);
    const stale = !missing && !fileUnchangedSince(row.filePath, row.fileHash, row.sizeBytes, row.lastModified);
    return { name: row.name, symbolType: row.symbolType ?? "symbol", file: row.file, line: row.line, entityId: row.entityId, stale, missing };
  } catch {
    return null;
  }
}
function freshnessMarker(source) {
  if (source.missing) return " [MISSING \u2014 file no longer on disk]";
  if (source.stale) return " [STALE \u2014 file changed since index]";
  return "";
}
function boundsWith(returned, totalMatches, truncated, truncationReason2) {
  return truncationReason2 ? { returned, totalMatches, truncated, truncationReason: truncationReason2 } : { returned, totalMatches, truncated };
}
function indexSnapshotLimitation(snapshot) {
  if (!snapshot || snapshot.updatedAt == null) {
    return ["The index's own last-write timestamp is unavailable, so the age of this count is unknown."];
  }
  return [`The answer is exact about the indexed snapshot written at ${new Date(snapshot.updatedAt).toISOString()} (${snapshot.ageMs == null ? "age unknown" : `${Math.round(snapshot.ageMs / 1e3)} s ago`}); files changed on disk after that write are not reflected.`];
}
async function quickAnswer(projectId, query, options = {}) {
  const requestedLimit = options.limit ?? ASK_LIMIT_DEFAULT;
  if (!Number.isFinite(requestedLimit) || !Number.isInteger(requestedLimit) || requestedLimit < ASK_LIMIT_MIN || requestedLimit > ASK_LIMIT_MAX) {
    return {
      answer: ASK_LIMIT_REFUSAL,
      confidence: 0,
      confidenceKind: "none",
      sources: [],
      route: "none",
      bounds: boundsWith(0, null, false),
      provenance: makeProvenance({
        evidenceClass: "unknown",
        engine: ENGINE,
        engineVersion: ENGINE_VERSION,
        projectId,
        source: "limit-refused",
        limitations: ["No retrieval ran: the requested page size is outside the advertised range."],
        unknowns: [`limit must be a whole number between ${ASK_LIMIT_MIN} and ${ASK_LIMIT_MAX}; got ${String(requestedLimit)}.`]
      })
    };
  }
  const limit = requestedLimit;
  const index = await indexState(projectId);
  if (index.state === "unreadable") {
    return {
      answer: `I can't answer this: the index for this project exists but could not be read (${index.error ?? "unknown error"}). Re-indexing will not help until the database is readable \u2014 check the error above, then run \`bb index <dir> --force\`.`,
      confidence: 0,
      confidenceKind: "none",
      sources: [],
      route: "no-index",
      bounds: boundsWith(0, null, false),
      provenance: makeProvenance({
        evidenceClass: "unknown",
        engine: ENGINE,
        engineVersion: ENGINE_VERSION,
        projectId,
        source: "index-unreadable",
        limitations: ["The index could not be opened, so nothing could be answered from it."],
        unknowns: [`Index read failed: ${index.error ?? "unknown error"}`]
      })
    };
  }
  if (index.state === "empty") {
    return {
      answer: "I can't answer this: no index exists for this project. Index it first (bb_health refresh or full reindex), then ask again.",
      confidence: 0.1,
      confidenceKind: "declared-floor",
      sources: [],
      route: "no-index",
      bounds: boundsWith(0, null, false),
      provenance: makeProvenance({
        evidenceClass: "unknown",
        engine: ENGINE,
        engineVersion: ENGINE_VERSION,
        projectId,
        source: "no-index",
        limitations: ["No index means no evidence exists to answer from."],
        unknowns: ["No index exists for this project; run indexing first."]
      })
    };
  }
  if (!hasLetterOrDigit(query)) {
    return {
      answer: `I can't answer this: the query ${JSON.stringify(query)} contains no words \u2014 no letters or digits \u2014 so there is nothing to match against any symbol name, docstring or source body. A search for punctuation would only find those characters inside pieces of unrelated text, which is not an answer to a question.`,
      confidence: 0,
      confidenceKind: "none",
      sources: [],
      route: "none",
      bounds: boundsWith(0, 0, false),
      provenance: makeProvenance({
        evidenceClass: "unknown",
        engine: ENGINE,
        engineVersion: ENGINE_VERSION,
        projectId,
        source: "wordless-query",
        limitations: ["No retrieval ran: the query carries no content term to retrieve with."],
        unknowns: [
          `The query has no letters or digits, so it contributes no term and cannot have a content match. Ask a question in words, or use bb_search for a literal character sequence.`
        ]
      })
    };
  }
  const lowerQuery = query.toLowerCase();
  const tokens = words(lowerQuery).filter((w) => !STOPWORDS.has(w));
  if (has(lowerQuery, "largest") || has(lowerQuery, "biggest") && has(lowerQuery, "file")) {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const row = raw.prepare("SELECT relative_path AS path, size_bytes AS size FROM brain_file WHERE project_id = ? ORDER BY size_bytes DESC LIMIT 1").get(projectId);
    if (row?.size) {
      const snapshot = await readIndexSnapshot(projectId);
      return {
        answer: `The largest file is "${row.path}" at ${(row.size / 1024).toFixed(1)} KB`,
        confidence: 0.9,
        confidenceKind: "exact-aggregate",
        sources: [{ file: row.path, line: 0, context: `${(row.size / 1024).toFixed(1)} KB` }],
        route: "aggregate",
        bounds: boundsWith(1, 1, false),
        indexSnapshot: snapshot ?? void 0,
        provenance: makeProvenance({
          evidenceClass: "indexed",
          engine: ENGINE,
          engineVersion: ENGINE_VERSION,
          projectId,
          source: "max(brain_file.size_bytes)",
          limitations: indexSnapshotLimitation(snapshot)
        })
      };
    }
  }
  if (has(lowerQuery, "most complex") || has(lowerQuery, "highest complexity") || has(lowerQuery, "complexest")) {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const row = raw.prepare(
      "SELECT s.name AS name, s.complexity AS complexity, COALESCE(s.line_start, 0) AS line, f.relative_path AS file FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.symbol_type IN ('function','method') AND s.complexity IS NOT NULL ORDER BY s.complexity DESC, s.gravity_score DESC, s.id ASC LIMIT 1"
    ).get(projectId);
    if (row) {
      const snapshot = await readIndexSnapshot(projectId);
      return {
        answer: `The most complex function is "${row.name}" with complexity ${row.complexity}`,
        confidence: 0.9,
        confidenceKind: "exact-aggregate",
        sources: [{ file: row.file, line: row.line || 0, context: `Function: ${row.name}` }],
        route: "aggregate",
        bounds: boundsWith(1, 1, false),
        indexSnapshot: snapshot ?? void 0,
        provenance: makeProvenance({
          evidenceClass: "indexed",
          engine: ENGINE,
          engineVersion: ENGINE_VERSION,
          projectId,
          source: "max(brain_symbol.complexity) over symbol_type in (function, method)",
          limitations: indexSnapshotLimitation(snapshot)
        })
      };
    }
  }
  if (has(lowerQuery, "how many") || has(lowerQuery, "count the") || has(lowerQuery, "number of") || has(lowerQuery, "total")) {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const snapshot = await readIndexSnapshot(projectId);
    const wantsTotalOnly = has(lowerQuery, "total") && !COUNTABLE.some((entry) => entry.nouns.some((n) => tokens.includes(n)));
    if (!wantsTotalOnly) {
      const tokenSet = new Set(tokens);
      for (const entry of COUNTABLE) {
        if (!entry.nouns.some((noun) => tokenSet.has(noun))) continue;
        let value;
        let aggregate;
        const types = entry.types;
        if (entry.table) {
          const row = raw.prepare(`SELECT count(*) AS c FROM ${entry.table} WHERE project_id = ?`).get(projectId);
          value = row?.c ?? 0;
          aggregate = `count(${entry.table})`;
        } else if (!types) {
          const row = raw.prepare("SELECT count(*) AS c FROM brain_symbol WHERE project_id = ?").get(projectId);
          value = row?.c ?? 0;
          aggregate = "count(brain_symbol)";
        } else {
          const placeholders2 = types.map(() => "?").join(",");
          const row = raw.prepare(
            `SELECT count(*) AS c FROM brain_symbol WHERE project_id = ? AND symbol_type IN (${placeholders2})`
          ).get(projectId, ...types);
          value = row?.c ?? 0;
          aggregate = `count(brain_symbol where symbol_type in (${types.join(", ")}))`;
        }
        return {
          answer: `There are ${value.toLocaleString()} ${entry.label} in this project`,
          confidence: 0.95,
          confidenceKind: "exact-aggregate",
          sources: [],
          route: "aggregate",
          aggregate: { noun: entry.label, aggregate, value },
          bounds: boundsWith(0, null, false),
          indexSnapshot: snapshot ?? void 0,
          provenance: makeProvenance({
            evidenceClass: "indexed",
            engine: ENGINE,
            engineVersion: ENGINE_VERSION,
            projectId,
            source: aggregate,
            limitations: indexSnapshotLimitation(snapshot)
          })
        };
      }
      const uncountable = NOT_COUNTABLE.filter((noun) => tokens.includes(noun));
      if (uncountable.length > 0) {
        const noun = uncountable[0];
        return {
          answer: `I can't count ${noun} \u2014 the index has no aggregate for it, so I won't invent one. What I can count exactly: ${COUNTABLE.map((e) => e.label).join(", ")}, and files (optionally by language). For a related question try: bb_search(query='${noun}') or bb_analyze(mode='dependencies').`,
          confidence: 0.3,
          confidenceKind: "declared-floor",
          sources: [],
          route: "none",
          bounds: boundsWith(0, null, false),
          provenance: makeProvenance({
            evidenceClass: "unknown",
            engine: ENGINE,
            engineVersion: ENGINE_VERSION,
            projectId,
            source: "no-aggregate-for-noun",
            limitations: ["No aggregate exists for this noun; no count is reported."],
            unknowns: [`The index cannot count "${noun}".`]
          })
        };
      }
    }
    const mentionsFile = has(lowerQuery, "file") || tokens.some((t) => LANGUAGE_ALIASES[t] !== void 0);
    if (mentionsFile) {
      let lang = "";
      for (const token of tokens) {
        const mapped = LANGUAGE_ALIASES[token];
        if (mapped) {
          lang = mapped;
          break;
        }
      }
      if (lang) {
        const row2 = raw.prepare("SELECT count(*) AS c FROM brain_file WHERE project_id = ? AND language = ?").get(projectId, lang);
        const value2 = row2?.c ?? 0;
        return {
          answer: `There are ${value2.toLocaleString()} ${lang} files in this project`,
          confidence: 0.95,
          confidenceKind: "exact-aggregate",
          sources: [],
          route: "aggregate",
          aggregate: { noun: `${lang} files`, aggregate: `count(brain_file where language=${lang})`, value: value2 },
          bounds: boundsWith(0, null, false),
          indexSnapshot: snapshot ?? void 0,
          provenance: makeProvenance({
            evidenceClass: "indexed",
            engine: ENGINE,
            engineVersion: ENGINE_VERSION,
            projectId,
            source: `count(brain_file where language=${lang})`,
            limitations: indexSnapshotLimitation(snapshot)
          })
        };
      }
      const row = raw.prepare("SELECT count(*) AS c FROM brain_file WHERE project_id = ?").get(projectId);
      const value = row?.c ?? 0;
      return {
        answer: `There are ${value.toLocaleString()} files in this project`,
        confidence: 0.95,
        confidenceKind: "exact-aggregate",
        sources: [],
        route: "aggregate",
        aggregate: { noun: "files", aggregate: "count(brain_file)", value },
        bounds: boundsWith(0, 0, false),
        indexSnapshot: snapshot ?? void 0,
        provenance: makeProvenance({
          evidenceClass: "indexed",
          engine: ENGINE,
          engineVersion: ENGINE_VERSION,
          projectId,
          source: "count(brain_file)",
          limitations: indexSnapshotLimitation(snapshot)
        })
      };
    }
  }
  const exact = await exactSymbolMatch(projectId, query);
  if (exact && limit === 1) {
    return exactNameResult(projectId, exact, [], limit, true);
  }
  const semantic = await semanticVectorSearch(projectId, query, { maxResults: limit });
  const retrieval = retrievalFacts(semantic);
  if (exact) {
    const rest = semantic.results.filter((r) => !(r.symbolName === exact.name && r.file === exact.file && r.line === exact.line)).slice(0, Math.max(0, limit - 1));
    return exactNameResult(projectId, exact, rest, limit, false, retrieval);
  }
  if (semantic.results.length > 0) {
    return retrievalResult(projectId, query, semantic, limit, retrieval);
  }
  try {
    const symbolResults = await searchSymbols(projectId, query, { maxResults: limit, includeContent: true });
    if (symbolResults.length > 0) {
      let fallbackAnswer = `I found these symbols matching "${query}" (use bb_search with mode="symbol" to read their code):

`;
      for (const r of symbolResults) {
        const staleMark = freshnessMarker(r);
        fallbackAnswer += `- ${r.symbolName || r.context} [${r.symbolType || "symbol"}] in ${r.file}:${r.line}${staleMark}
`;
      }
      const scored = symbolResults.map((r) => (Number(r._relevance) || 0) / 3);
      const quality = scored.reduce((a, b) => a + b, 0) / scored.length;
      return {
        answer: fallbackAnswer,
        confidence: Math.round(Math.max(0.2, Math.min(0.8, quality)) * 100) / 100,
        confidenceKind: "heuristic",
        sources: symbolResults.map((r) => ({ file: r.file, line: r.line, context: r.symbolName || r.context })),
        route: "symbol-name",
        bounds: boundsWith(symbolResults.length, null, false),
        retrieval,
        provenance: fallbackProvenance(projectId, "semantic search returned no results; symbol-name match used as fallback")
      };
    }
  } catch (error) {
    return {
      answer: `I could not search the index for "${query}": ${error?.message ?? String(error)}. This is a tool failure, not a statement about your code.`,
      confidence: 0,
      confidenceKind: "none",
      sources: [],
      route: "none",
      bounds: boundsWith(0, null, false),
      provenance: makeProvenance({
        evidenceClass: "unknown",
        engine: ENGINE,
        engineVersion: ENGINE_VERSION,
        projectId,
        source: "symbol-search-error",
        limitations: ["Symbol search threw; nothing was searched."],
        unknowns: [`Symbol search failed: ${error?.message ?? String(error)}`]
      })
    };
  }
  return {
    answer: "I couldn't find a specific answer or matching code to your query in the brain database. Nothing in the index matched \u2014 that is a statement about the index, not proof that the behaviour you asked about does not exist.",
    confidence: 0.1,
    confidenceKind: "declared-floor",
    sources: [],
    suggestions: [
      "How many functions are in this project?",
      "What is the most complex function?",
      "How many classes are there?",
      "How many methods are there?",
      "How many files are in this project?",
      "Use bb_search for precise symbol lookup"
    ],
    route: "none",
    bounds: boundsWith(0, 0, false),
    retrieval,
    provenance: emptyProvenance(projectId)
  };
}
function retrievalFacts(semantic) {
  const scan = semantic.scan;
  const measured = semantic.comparison.measured === true;
  return {
    method: semantic.metadata.method,
    queryModel: semantic.metadata.queryModel,
    indexModel: semantic.metadata.indexModel,
    dimension: semantic.metadata.dimension,
    fallbackReason: semantic.metadata.fallbackReason,
    measured,
    ...measured ? {
      embeddingCoverage: {
        embedded: semantic.comparison.comparableEmbeddings,
        symbols: semantic.comparison.comparableSymbols,
        ratio: semantic.comparison.comparableCoverage
      }
    } : {},
    libraryCoverage: {
      embedded: semantic.comparison.libraryEmbeddings,
      symbols: semantic.comparison.librarySymbols,
      ratio: semantic.comparison.libraryCoverage
    },
    discriminative: semantic.metadata.discriminative,
    nonDiscriminativeCompetitors: semantic.metadata.nonDiscriminativeCompetitors,
    degenerateQueryVector: semantic.metadata.fallbackReason === "degenerate-query-vector",
    scannedRows: scan.scannedRows,
    filteredRows: scan.filteredRows,
    rankedCandidates: scan.rankedCandidates,
    scanCap: scan.cap,
    scanCapped: scan.capped,
    ...scan.order ? { scanOrder: scan.order } : {},
    ...scan.pool ? { scanPool: scan.pool } : {},
    ...typeof scan.poolRows === "number" ? { scanPoolRows: scan.poolRows } : {},
    ...scan.fallbackFromCodePool ? { scanFallbackFromCodePool: true } : {},
    embeddingWaitCeilingMs: semantic.embeddingBound?.waitCeilingMs,
    embeddingTimedOut: semantic.embeddingBound?.timedOut,
    embeddingFellBackTo: semantic.embeddingBound?.fellBackTo ?? null,
    // The lexical route's own measured match set. Carried so the bounds line can
    // report the LEXICAL match-set size on a keyword answer instead of the vector
    // candidate count — which is 0 on every fallback, because nothing was compared.
    lexicalMatchSet: semantic.lexicalMatchSet
  };
}
function exactNameResult(projectId, exact, neighbours, limit, scanSkipped, retrieval) {
  const sources = [
    { file: exact.file, line: exact.line, context: exact.name + (exact.stale ? " (STALE)" : "") + (exact.missing ? " (MISSING)" : "") },
    ...neighbours.map((r) => ({ file: r.file, line: r.line, context: r.symbolName + (r.stale ? " (STALE)" : "") + (r.missing ? " (MISSING)" : "") }))
  ];
  const body = scanSkipped ? `\`${exact.name}\` is a symbol in this project (${exact.symbolType}). Matched by NAME, not by similarity \u2014 this is an exact lookup, and you asked for one result, so no neighbour scan ran.

` : `\`${exact.name}\` is a symbol in this project (${exact.symbolType}). Matched by NAME, not by similarity \u2014 this is an exact lookup, so what follows is its neighbours, not better matches.

`;
  const neighbourLines = neighbours.length ? neighbours.map((r) => `--- ${r.file}:${r.line}${freshnessMarker(r)} \u2014 ${r.symbolType} ${r.symbolName}
`).join("") : "";
  const freshnessNote = exact.missing ? "\nNote: the file behind this symbol is no longer on disk.\n" : exact.stale ? "\nNote: the file behind this symbol changed on disk since the last index run.\n" : "";
  const limits = ["Identity of the symbol is exact; its behaviour is not described and no similarity ranking decided this result."];
  const unknowns = [];
  if (exact.missing) unknowns.push("The file behind this symbol is no longer on disk.");
  else if (exact.stale) unknowns.push("The file behind this symbol changed on disk since the last index run.");
  if (scanSkipped) limits.push("No neighbour scan ran: the caller asked for exactly one result.");
  return {
    // The header must describe the route that actually answered (ASK-011). The
    // generic "Closest matches … search results, not a verified answer" is the
    // LEXICAL/search framing; on an exact-name lookup it contradicts the very next
    // sentence ("matched by NAME, not by similarity — this is an exact lookup") and
    // the `confidence: 0.9 (exact name lookup, not a similarity claim)` line below
    // it. Two sentences in one answer should not describe two different routes.
    answer: `Exact name match in the AST index (\`${exact.name}\`, a ${exact.symbolType}):

${body}${freshnessNote}${neighbourLines}`,
    // A certainty about the INDEX identity, not about behaviour.
    confidence: exact.missing ? 0.7 : exact.stale ? 0.8 : 0.9,
    confidenceKind: "exact-symbol",
    sources,
    route: "retrieval",
    bounds: boundsWith(sources.length, sources.length, false),
    retrieval: {
      method: "exact-name",
      queryModel: "name-lookup",
      indexModel: "name-lookup",
      dimension: 0,
      ...retrieval ? {
        fallbackReason: retrieval.fallbackReason,
        embeddingCoverage: retrieval.embeddingCoverage,
        libraryCoverage: retrieval.libraryCoverage,
        discriminative: retrieval.discriminative,
        nonDiscriminativeCompetitors: retrieval.nonDiscriminativeCompetitors,
        scannedRows: retrieval.scannedRows,
        filteredRows: retrieval.filteredRows,
        rankedCandidates: retrieval.rankedCandidates,
        scanCap: retrieval.scanCap,
        scanCapped: retrieval.scanCapped,
        scanOrder: retrieval.scanOrder,
        scanPool: retrieval.scanPool,
        scanPoolRows: retrieval.scanPoolRows,
        scanFallbackFromCodePool: retrieval.scanFallbackFromCodePool,
        embeddingWaitCeilingMs: retrieval.embeddingWaitCeilingMs,
        embeddingTimedOut: retrieval.embeddingTimedOut,
        embeddingFellBackTo: retrieval.embeddingFellBackTo
      } : {}
    },
    provenance: makeProvenance({
      evidenceClass: "indexed",
      engine: ENGINE,
      engineVersion: ENGINE_VERSION,
      projectId,
      source: "exact-symbol-name (brain_symbol.name)",
      limitations: limits,
      unknowns
    })
  };
}
function fallbackCause(reason, retrieval) {
  switch (reason) {
    // ── nothing was compared: the cause is upstream of the corpus ────────────
    case "embedding-timeout":
      return {
        compared: false,
        sentence: `Note: the embedding provider did not answer within ${retrieval.embeddingWaitCeilingMs ?? 0} ms, and there is no local fallback model, so this question could not be embedded` + (retrieval.embeddingFellBackTo ? ` (the request was abandoned, not answered: ${retrieval.embeddingFellBackTo})` : "") + `. NOTHING was compared against the index \u2014 this is a provider-latency problem, not a coverage problem \u2014 so the matches below come from lexical search and no similarity score exists. Raise BB_EMBEDDING_TIMEOUT_MS if the provider is merely slow.`
      };
    case "embedding-error":
      return {
        compared: false,
        sentence: "Note: the embedding step failed, so NOTHING was compared against the index \u2014 this is an embedding-provider fault, not a coverage problem. The matches below come from lexical search and carry no similarity score."
      };
    case "no-query-vector":
      return {
        compared: false,
        sentence: "Note: the embedding step returned nothing at all, so NOTHING was compared against the index \u2014 this is a provider problem, not a coverage problem. The matches below come from lexical search and carry no similarity score."
      };
    case "degenerate-query-vector":
      return {
        compared: false,
        sentence: "Note: the embedding model returned an all-zero vector for this query \u2014 usually an identifier or terms outside its vocabulary \u2014 so NOTHING was compared against the index. The cause is in the QUERY, not in the index's coverage. The matches below come from lexical search, and no similarity score is shown because none was computed."
      };
    case "non-dense-query-model":
      return {
        compared: false,
        sentence: "Note: the configured query model is a sparse (tfidf) model and cannot enter the dense cosine path, so NOTHING was compared against dense vectors. This is a model-SHAPE limitation, not a coverage problem. The matches below come from lexical search and carry no similarity score."
      };
    case "index-not-readable":
      return {
        compared: false,
        sentence: "Note: the index could not be opened read-only, so NOTHING was compared and no coverage was measured. The matches below, if any, come from lexical search. This is an index-access failure, not a statement about your code."
      };
    // ── a vector comparison DID happen ───────────────────────────────────────
    case "no-matching-model-embeddings":
      return {
        compared: true,
        sentence: `Note: no stored embedding was found in the space this query was compared in (${retrieval.queryModel}, ${retrieval.dimension} dimensions), so the vector route had nothing to compare even though the index was readable. The matches below come from lexical search and carry no similarity score.`
      };
    case "no-vector-above-threshold":
      return {
        compared: true,
        sentence: `Note: vectors WERE compared in this query's model space and none cleared the similarity floor, so the matches below are lexical rather than semantic \u2014 this query has no close match in the embedded part of the index. No similarity score is shown because none was above the floor.`
      };
    case "no-resolvable-entities":
      return {
        compared: true,
        sentence: "Note: vectors were compared and the best scorers no longer resolve to indexed symbols (a stale embedding row), so the matches below are lexical rather than semantic. This is an index-consistency problem, not a coverage problem."
      };
    // ── the floor refused the space: nothing was compared ON PURPOSE ─────────
    // This reason is the one a MEASURED decision produces, so it is the only
    // fallback reason that states the coverage as the cause. `no-vector-above-
    // threshold` used to carry this case, and it carries the opposite meaning:
    // it says the vectors were compared and the QUERY found no close match. On
    // an under-covered space that verdict is about the 0.06% that happened to
    // be embedded, not about the question (ASK-009).
    case "configured-space-under-covered": {
      const covered = retrieval.embeddingCoverage;
      const share = covered ? `${covered.embedded.toLocaleString()} of ${covered.symbols.toLocaleString()} indexed symbols (${(covered.ratio * 100).toFixed(3)}%)` : "a share below the coverage floor";
      return {
        compared: false,
        sentence: `Note: the configured embedding space covers only ${share}, which is under the ${(MIN_CONFIGURED_SPACE_COVERAGE * 100).toFixed(0)}% floor at which a similarity ranking is presented as "the configured space". The vector route was therefore NOT run: a scan over that share would rank the symbols that happen to be embedded rather than your codebase. The matches below are LEXICAL over the whole corpus. The cause is an unfinished embedding backfill, not your question or your query \u2014 re-run \`bb index\` to fill the space, and the vector route re-arms automatically once the floor is cleared.`
      };
    }
    default:
      return {
        compared: false,
        sentence: `Note: the vector route was abandoned for reason "${reason ?? "unknown"}", so the matches below come from lexical search rather than from similarity. This answer does not claim which cause applies \u2014 the reason code above is the measured fact.`
      };
  }
}
function retrievalResult(projectId, query, semantic, limit, retrieval) {
  const isFallback = semantic.metadata.method === "keyword-fallback";
  const comparable = retrieval.embeddingCoverage;
  const notes = [];
  const REACH_DISCLOSURE_RATIO = 0.5;
  if (isFallback) {
    notes.push(fallbackCause(semantic.metadata.fallbackReason, retrieval).sentence);
  } else if (semantic.metadata.discriminative === false) {
    const competitors = semantic.metadata.nonDiscriminativeCompetitors ?? 0;
    notes.push(
      `Note: this ranking does not distinguish its top results \u2014 ${competitors} other symbol(s) scored within the same margin of the best. The similarity numbers below separate candidates by an accident of length, not by relevance to the question, so treat the ORDER as unreliable and the scores as a weak signal at best. The confidence figure is capped for the same reason.`
    );
  } else if (comparable && comparable.ratio < 0.9 && comparable.ratio >= REACH_DISCLOSURE_RATIO) {
    notes.push(
      `Note: only ${comparable.embedded.toLocaleString()} of ${comparable.symbols.toLocaleString()} indexed symbols (${Math.round(comparable.ratio * 100)}%) have embeddings in the space this query was compared in, so a symbol matching your question may be absent from this list entirely.`
    );
  }
  if (retrieval.measured === true && comparable && comparable.ratio < REACH_DISCLOSURE_RATIO) {
    const pctOf = (ratio) => {
      const pct = ratio * 100;
      if (pct < 1e-3) return "under 0.001";
      let fixed = pct.toFixed(3);
      while (fixed.endsWith("0")) fixed = fixed.slice(0, -1);
      if (fixed.endsWith(".")) fixed = fixed.slice(0, -1);
      return fixed;
    };
    notes.push(
      `Note: the vector route could only compare ${comparable.embedded.toLocaleString()} of ${comparable.symbols.toLocaleString()} indexed symbols (${pctOf(comparable.ratio)}%) \u2014 the configured model has no stored embedding for the rest. A "no close match" finding above is therefore about that small share of the index, not about the whole corpus; the lexical matches below cover the whole corpus. Run the embedding backfill to widen what the vector route can compare.`
    );
  }
  const tm = semantic.metadata.termMatch;
  if (tm && tm.queryTerms.length > 0) {
    const matched = tm.topMatched;
    const ignored = tm.queryTerms.filter((t) => !matched.includes(t));
    const basis = matched.length === tm.queryTerms.length ? `every word you used (${matched.join(", ")})` : matched.length === 1 ? `ONE word (${matched[0]})` : `${matched.length} of ${tm.queryTerms.length} words (${matched.join(", ")})`;
    notes.push(
      `Note: these came from a KEYWORD match on ${basis} of your query, not from understanding it. ` + (ignored.length ? `The result does not mention ${ignored.join(", ")} at all, so the code you asked about may simply not be here \u2014 this codebase may not do that. ` : "") + `Treat the list below as places that happen to contain those words, not as an answer.`
    );
  }
  const header = "Closest matches from the AST index for your query (search results, not a verified answer):\n\n";
  let combinedAnswer = notes.length ? notes.join("\n") + "\n\n" + header : header;
  const sources = [];
  for (const res of semantic.results) {
    const staleMark = freshnessMarker(res);
    combinedAnswer += `--- File: ${res.file} (Line ${res.line})${staleMark} ---
`;
    const score = typeof res.similarity === "number" ? ` \u2014 similarity ${res.similarity.toFixed(3)}` : "";
    combinedAnswer += `[${res.symbolType}] ${res.symbolName}${score}${staleMark}
`;
    const truncated2 = (res.snippet || "").split("\n").slice(0, 30).join("\n");
    if (truncated2) combinedAnswer += `\`\`\`
${truncated2}
\`\`\`

`;
    sources.push({ file: res.file, line: res.line, context: res.symbolName + (res.stale ? " (STALE)" : "") + (res.missing ? " (MISSING)" : "") });
  }
  combinedAnswer += `
\u2014 Use bb_search for precise symbol lookup: "bb_search(query='${query}')".
`;
  combinedAnswer += `\u2014 Use bb_search with mode="file" to read any indexed file.`;
  const measured = semantic.results.map((r) => typeof r.similarity === "number" ? r.similarity : null).filter((s) => s !== null);
  const nonDiscriminative = semantic.metadata.discriminative === false;
  const rawConfidence = measured.length === 0 ? 0.2 : Math.round(Math.max(0.2, Math.min(0.85, measured.reduce((a, b) => a + b, 0) / measured.length)) * 100) / 100;
  const confidence = nonDiscriminative ? Math.min(0.4, rawConfidence) : rawConfidence;
  const confidenceKind = nonDiscriminative ? "non-discriminative" : measured.length === 0 ? "declared-floor" : "similarity-mean";
  const lexical = isFallback ? retrieval.lexicalMatchSet : void 0;
  let truncationReason2;
  let truncated;
  let totalMatches;
  if (lexical) {
    totalMatches = lexical.totalMatches;
    truncated = lexical.capped || lexical.totalMatches > sources.length;
    truncationReason2 = lexical.capped ? `the keyword match set was capped by the lexical engine's own bound; ${lexical.totalMatches} match(es) were ranked, and this page shows ${sources.length}` : lexical.totalMatches > sources.length ? `limit ${limit} of ${lexical.totalMatches} keyword matches` : void 0;
  } else {
    totalMatches = retrieval.rankedCandidates ?? null;
    truncationReason2 = retrieval.scanCapped ? scanCapSentence(retrieval) : retrieval.rankedCandidates != null && retrieval.rankedCandidates > sources.length ? `limit ${limit} of ${retrieval.rankedCandidates} candidates above the similarity floor` : void 0;
    truncated = retrieval.scanCapped === true || (retrieval.rankedCandidates ?? 0) > sources.length;
  }
  return {
    answer: combinedAnswer,
    confidence,
    confidenceKind,
    sources,
    route: "retrieval",
    bounds: boundsWith(sources.length, totalMatches, truncated, truncationReason2),
    retrieval,
    provenance: semanticProvenance(projectId, semantic.provenance)
  };
}

// src/mcp/tools/bb_ask/handler.ts
var CONFIDENCE_LABEL = {
  "exact-aggregate": "exact aggregate over the index",
  "exact-symbol": "exact name lookup, not a similarity claim",
  "similarity-mean": "mean of the returned similarities, bounded 0.2\u20130.85",
  "non-discriminative": "capped, because the ranking cannot separate its top results",
  "declared-floor": "declared floor; no score was computed on that path",
  heuristic: "name-match heuristic",
  none: "no answer was derived"
};
function renderRetrieval(result) {
  const facts = result.retrieval;
  if (!facts) return null;
  const bits = [`method=${facts.method}`, `queryModel=${facts.queryModel}`, `indexModel=${facts.indexModel}`];
  if (facts.dimension > 0) bits.push(`dimension=${facts.dimension}`);
  const coverage = facts.embeddingCoverage;
  if (coverage) {
    bits.push(
      `embeddingCoverage=${Math.round(coverage.ratio * 100)}% (${coverage.embedded}/${coverage.symbols} symbols embedded in this model space)`
    );
  } else {
    bits.push("embeddingCoverage=not-applicable (no vector comparison ran)");
  }
  const library = facts.libraryCoverage;
  if (library && (library.symbols > 0 || library.embedded > 0)) {
    bits.push(`libraryCoverage=${Math.round(library.ratio * 100)}% (${library.embedded}/${library.symbols} across all models)`);
  }
  if (facts.fallbackReason) {
    bits.push(facts.method === "exact-name" ? `neighbourScanReason=${facts.fallbackReason}` : `reason=${facts.fallbackReason}`);
  }
  if (facts.scannedRows != null) {
    const cap = facts.scanCap != null ? `/${facts.scanCap}` : "";
    bits.push(`scanned=${facts.scannedRows}${cap}${facts.scanCapped ? " (cap reached)" : ""}`);
  }
  if (facts.scanPool) {
    const rows = typeof facts.scanPoolRows === "number" && facts.scanPoolRows > 0 ? ` of ${facts.scanPoolRows.toLocaleString("en-US")}` : "";
    bits.push(`pool=${facts.scanPool}${rows}`);
  }
  if (facts.scanFallbackFromCodePool) {
    bits.push("poolFallback=code-pool had nothing above the floor, so the full pool was scanned");
  }
  if (facts.filteredRows != null && facts.filteredRows > 0) bits.push(`scored=${facts.filteredRows}`);
  if (facts.lexicalMatchSet) bits.push(`keywordMatches=${facts.lexicalMatchSet.totalMatches}${facts.lexicalMatchSet.capped ? " (capped)" : ""}`);
  if (facts.rankedCandidates != null) bits.push(`candidates=${facts.rankedCandidates}`);
  if (facts.embeddingTimedOut) {
    bits.push(`embeddingTimeout=${facts.embeddingWaitCeilingMs ?? "?"}ms${facts.embeddingFellBackTo ? ` (fell back to ${facts.embeddingFellBackTo})` : " (no local fallback available)"}`);
  }
  if (facts.discriminative === false) {
    bits.push(`ranking=non-discriminative (${facts.nonDiscriminativeCompetitors ?? 0} within the margin of the best)`);
  }
  return `[retrieval: ${bits.join(", ")}]`;
}
function renderBounds(result) {
  const bounds = result.bounds;
  const total = bounds.totalMatches == null ? "unknown" : String(bounds.totalMatches);
  const reason = bounds.truncated && bounds.truncationReason ? `, truncationReason=${bounds.truncationReason}` : "";
  return `[bounds: returned=${bounds.returned}, totalMatches=${total}, truncated=${bounds.truncated}${reason}]`;
}
function renderIndexSnapshot(result) {
  if (result.route !== "aggregate") return null;
  const snapshot = result.indexSnapshot;
  if (!snapshot || snapshot.updatedAt == null) {
    return "[index: snapshot time unavailable \u2014 the age of these counts is unknown]";
  }
  const age = snapshot.ageMs == null ? "age unknown" : `${Math.round(snapshot.ageMs / 1e3)} s ago`;
  return `[index: snapshot ${new Date(snapshot.updatedAt).toISOString()} (${age}); these counts describe the indexed snapshot, not the working tree]`;
}
function renderProvenance(result) {
  const prov = result.provenance;
  const unknowns = prov.unknowns.length ? `; unknowns: ${prov.unknowns.join("; ")}` : "";
  const truncated = prov.truncated ? "; truncated: the candidate scan was capped" : "";
  return `[provenance: ${prov.evidenceClass} via ${prov.engine} (${result.route})${truncated}${unknowns}]`;
}
var handler2 = async (args, { projectId }) => {
  const requested = args.limit === void 0 ? ASK_LIMIT_DEFAULT : Number(args.limit);
  if (!Number.isInteger(requested) || requested < ASK_LIMIT_MIN || requested > ASK_LIMIT_MAX) {
    return textResult(ASK_LIMIT_REFUSAL, true);
  }
  const limit = requested;
  const result = await quickAnswer(projectId, String(args.query), { limit });
  const parts = [];
  if (result.answer) parts.push(`answer: ${result.answer}`);
  if (result.confidenceKind === "non-discriminative") {
    parts.push(`confidence: not a measurement (${CONFIDENCE_LABEL["non-discriminative"]})`);
  } else {
    parts.push(`confidence: ${result.confidence} (${CONFIDENCE_LABEL[result.confidenceKind]})`);
  }
  const shown = result.sources.slice(0, limit);
  if (shown.length) {
    parts.push(shown.map((source, index) => `${index + 1}. ${source.file}:${source.line}
   ${source.context ?? ""}`).join("\n"));
  } else if (result.route === "retrieval" || result.route === "symbol-name") {
    parts.push(`no matches for "${args.query}" in the index`);
  }
  const indexLine = renderIndexSnapshot(result);
  if (indexLine) parts.push(indexLine);
  const retrieval = renderRetrieval(result);
  if (retrieval) parts.push(retrieval);
  parts.push(renderBounds(result));
  parts.push(renderProvenance(result));
  return textResult(parts.join("\n\n"));
};

// src/intelligence/testing/quality.ts
import { readFile } from "fs/promises";

// src/intelligence/analysis/dependencies.ts
var MAX_ROW_ENTRIES = 100;
var MAX_PAGE_ROW_ENTRIES = 300;
function isTestSource(relativePath) {
  const p = relativePath.toLowerCase();
  return p.endsWith("_test.go") || p.endsWith(".test.ts") || p.endsWith(".test.tsx") || p.endsWith(".test.js") || p.endsWith(".test.jsx") || p.endsWith(".spec.ts") || p.endsWith(".spec.tsx") || p.endsWith(".spec.js") || p.endsWith(".spec.jsx") || p.endsWith("_test.py") || p.endsWith("_test.rs") || p.includes("/__tests__/") || p.includes("/tests/") || p.includes("/testdata/");
}
var ENGINE2 = "dependencies@intelligence";
var ENGINE_VERSION2 = "m10.04";
var SOURCE_EXTENSIONS = ["", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
function posixJoin(dir, rel) {
  const out = [];
  for (const part of (dir ? dir.split("/") : []).concat(rel.split("/"))) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      out.pop();
      continue;
    }
    out.push(part);
  }
  return out.join("/");
}
function resolveInternalSpecifier(importerRel, specifier, filesByPath, aliases = []) {
  const dir = importerRel.includes("/") ? importerRel.slice(0, importerRel.lastIndexOf("/")) : "";
  if (aliases.length > 0) {
    for (const cand of applyPathAliasCandidates(specifier, aliases)) {
      for (const ext of SOURCE_EXTENSIONS) {
        const hit = filesByPath.get(cand + ext);
        if (hit) return { fileId: hit, resolution: "resolved" };
      }
      for (const ext of SOURCE_EXTENSIONS) {
        if (!ext) continue;
        const hit = filesByPath.get(cand + "/index" + ext);
        if (hit) return { fileId: hit, resolution: "resolved" };
      }
      const exact = filesByPath.get(cand);
      if (exact) return { fileId: exact, resolution: "resolved" };
    }
  }
  const base = specifier.startsWith("./") || specifier.startsWith("../") || specifier.startsWith("/") ? posixJoin(dir, specifier.startsWith("/") ? specifier.slice(1) : specifier) : specifier;
  for (const ext of SOURCE_EXTENSIONS) {
    const hit = filesByPath.get(base + ext);
    if (hit) return { fileId: hit, resolution: "resolved" };
  }
  for (const ext of SOURCE_EXTENSIONS) {
    if (!ext) continue;
    const hit = filesByPath.get(base + "/index" + ext);
    if (hit) return { fileId: hit, resolution: "resolved" };
  }
  let needleEnd = specifier.length;
  while (needleEnd > 0 && specifier[needleEnd - 1] === "/") needleEnd--;
  const needle = specifier.slice(0, needleEnd);
  if (needle && !needle.startsWith(".")) {
    for (const [rel, id] of filesByPath) {
      if (rel !== needle && !rel.endsWith("/" + needle)) continue;
      const dot = rel.lastIndexOf(".");
      const stem = dot > 0 ? rel.slice(0, dot) : rel;
      if (stem === needle || stem.endsWith("/" + needle)) return { fileId: id, resolution: "suffix-match" };
    }
  }
  return { resolution: "unresolved" };
}
function escapeLike(value) {
  let out = "";
  for (const ch of value) out += ch === "\\" || ch === "%" || ch === "_" ? "\\" + ch : ch;
  return out;
}
function dependencyProvenance(projectId) {
  return makeProvenance({
    evidenceClass: "inferred",
    engine: ENGINE2,
    engineVersion: ENGINE_VERSION2,
    projectId,
    source: "brain_relationship+brain_import",
    limitations: [
      "File-level edges are derived from symbol-level import relationships; alias/barrel re-exports may flatten multi-hop edges.",
      `Internal specifiers are resolved against the importing file's directory. One that resolves to nothing is reported with resolution "unresolved" and no fileId \u2014 never guessed from a basename.`,
      "Only a small minority of 'imports' relationships carry both a source and a target symbol and brain_import.resolved_symbol_id is empty, so specifier resolution is the primary path here, not a fallback.",
      "A file's dependent and dependency lists are capped per row; dependentsTotal and dependenciesTotal are the real sizes and the Truncated flags say the list was cut.",
      "GO CLASSIFICATION BASIS: a Go import is internal when it equals the project's go.mod module path or starts with it; the specifier then names a PACKAGE (every .go file in one directory). The module path is read from go.mod at index time and persisted per project. When a project has no recorded module path, a domain-shaped Go specifier cannot be classified internal and is reported external with no resolution claim \u2014 the page cannot then claim Go coupling, and that absence is a classification limit, not a measurement of zero coupling."
    ]
  });
}
function normalizeScopePath(filePath) {
  let end = filePath.length;
  while (end > 0 && filePath[end - 1] === "/") end--;
  return filePath.slice(0, end);
}
async function scopeFileCount(projectId, filePath) {
  const raw = await BrainDatabase.getRawInstance(projectId);
  if (!filePath) {
    return Number(raw.prepare("SELECT COUNT(*) c FROM brain_file WHERE project_id = ?").get(projectId).c);
  }
  const prefix = escapeLike(normalizeScopePath(filePath));
  return Number(
    raw.prepare("SELECT COUNT(*) c FROM brain_file WHERE project_id = ? AND (relative_path = ? OR relative_path LIKE ? ESCAPE '\\')").get(projectId, normalizeScopePath(filePath), prefix + "/%").c ?? 0
  );
}
async function getFileDependencies(projectId, options = {}) {
  const raw = await BrainDatabase.getRawInstance(projectId);
  const includeExternal = options.includeExternal !== false;
  const includeTests = options.includeTests === true;
  let aliases = [];
  try {
    const row = raw.prepare("SELECT value FROM brain_project_meta WHERE project_id = ? AND key = 'path_aliases'").get(projectId);
    if (row?.value) aliases = JSON.parse(row.value);
    if (!Array.isArray(aliases)) aliases = [];
  } catch {
    aliases = [];
  }
  const fileById = /* @__PURE__ */ new Map();
  const languageById = /* @__PURE__ */ new Map();
  for (const row of raw.prepare("SELECT id, relative_path AS relativePath, COALESCE(language, '') AS language FROM brain_file WHERE project_id = ?").all(projectId)) {
    fileById.set(row.id, row.relativePath);
    languageById.set(row.id, row.language);
  }
  let goModule = null;
  try {
    const metaRows = raw.prepare("SELECT key, value FROM brain_project_meta WHERE project_id = ? AND key IN ('go_module_path', 'go_module_dir')").all(projectId);
    const modulePath = metaRows.find((r) => r.key === "go_module_path")?.value ?? null;
    if (modulePath) goModule = { modulePath, moduleDir: metaRows.find((r) => r.key === "go_module_dir")?.value ?? "" };
  } catch {
    goModule = null;
  }
  const importEdges = raw.prepare(
    "SELECT srcsym.file_id AS sourceFileId, tgt.file_id AS targetFileId, r.target_external AS targetExternal FROM brain_relationship r LEFT JOIN brain_symbol srcsym ON srcsym.id = r.source_symbol_id LEFT JOIN brain_symbol tgt ON tgt.id = r.target_symbol_id WHERE r.project_id = ? AND r.relationship_type = 'imports'"
  ).all(projectId);
  const depsByFile = /* @__PURE__ */ new Map();
  const dependentsByFile = /* @__PURE__ */ new Map();
  for (const edge of importEdges) {
    const targetFileId = edge.targetFileId;
    if (!targetFileId) continue;
    const sourceFileId = edge.sourceFileId;
    if (!sourceFileId || sourceFileId === targetFileId) continue;
    if (!depsByFile.has(sourceFileId)) depsByFile.set(sourceFileId, /* @__PURE__ */ new Set());
    depsByFile.get(sourceFileId).add(targetFileId);
    if (!dependentsByFile.has(targetFileId)) dependentsByFile.set(targetFileId, /* @__PURE__ */ new Set());
    dependentsByFile.get(targetFileId).add(sourceFileId);
  }
  const allImports = raw.prepare(
    "SELECT file_id AS fileId, import_path AS importPath, is_external AS isExternal FROM brain_import WHERE project_id = ?"
  ).all(projectId);
  const filesByPath = /* @__PURE__ */ new Map();
  for (const [fileId, rel] of fileById) filesByPath.set(rel, fileId);
  const rawDepsByFile = /* @__PURE__ */ new Map();
  for (const imp of allImports) {
    const external = !!imp.isExternal;
    let externalOverrideInternal = false;
    if (external && !includeExternal) continue;
    const importerLanguage = languageById.get(imp.fileId) ?? "";
    const resolvedTargets = [];
    let resolution = "unresolved";
    const aliasShaped = aliases.length > 0 && applyPathAliasCandidates(imp.importPath, aliases).length > 0;
    if (!external || aliasShaped) {
      let handledByLanguage = false;
      if (importerLanguage === "go" && goModule) {
        const packageDir = goPackageDirForSpecifier(imp.importPath, goModule);
        if (packageDir !== null) {
          handledByLanguage = true;
          const prefix = packageDir.length > 0 ? packageDir + "/" : "";
          for (const [rel, targetId] of filesByPath) {
            if (!rel.endsWith(".go")) continue;
            if (rel === packageDir) continue;
            const inPackage = prefix.length === 0 ? rel.indexOf("/") === -1 : rel.startsWith(prefix) && rel.slice(prefix.length).indexOf("/") === -1;
            if (inPackage && targetId !== imp.fileId) resolvedTargets.push(targetId);
          }
          if (resolvedTargets.length > 0) resolution = "resolved";
        }
      }
      if (!handledByLanguage) {
        const resolved = resolveInternalSpecifier(fileById.get(imp.fileId) ?? "", imp.importPath, filesByPath, aliases);
        if (resolved.fileId) externalOverrideInternal = true;
        resolution = resolved.resolution;
        const targetFileId = resolved.fileId === imp.fileId ? void 0 : resolved.fileId;
        if (targetFileId) resolvedTargets.push(targetFileId);
      }
      for (const targetFileId of resolvedTargets) {
        if (!dependentsByFile.has(targetFileId)) dependentsByFile.set(targetFileId, /* @__PURE__ */ new Set());
        dependentsByFile.get(targetFileId).add(imp.fileId);
        if (!depsByFile.has(imp.fileId)) depsByFile.set(imp.fileId, /* @__PURE__ */ new Set());
        depsByFile.get(imp.fileId).add(targetFileId);
      }
    }
    if (!rawDepsByFile.has(imp.fileId)) rawDepsByFile.set(imp.fileId, []);
    const list = rawDepsByFile.get(imp.fileId);
    const reportedExternal = externalOverrideInternal ? false : external;
    const reportResolution = reportedExternal && importerLanguage === "go";
    const reportedPaths = resolvedTargets.length > 0 ? resolvedTargets.map((id) => fileById.get(id) ?? imp.importPath) : [imp.importPath];
    for (const reportedPath of reportedPaths) {
      const targetFileId = resolvedTargets.length > 0 && reportedPaths.length === 1 ? resolvedTargets[0] : resolvedTargets.find((id) => (fileById.get(id) ?? "") === reportedPath);
      const emittedExternal = externalOverrideInternal ? false : external;
      if (list.some((d) => d.path === reportedPath && d.external === emittedExternal)) continue;
      list.push(
        reportResolution ? { path: reportedPath, fileId: targetFileId, external: emittedExternal, resolution: void 0 } : { path: reportedPath, fileId: targetFileId, external: emittedExternal, resolution }
      );
    }
  }
  let fileRows = Array.from(fileById.entries()).map(([id, relativePath]) => ({ id, relativePath }));
  if (options.filePath) {
    const prefix = escapeLike(normalizeScopePath(options.filePath));
    fileRows = fileRows.filter((f) => f.relativePath === prefix || f.relativePath.startsWith(prefix + "/"));
  }
  const results = [];
  const maxRowsForBudget = Math.max(1, Math.floor(MAX_PAGE_ROW_ENTRIES / 2));
  const limit = Math.min(options.limit ?? 50, maxRowsForBudget);
  const pageRows = Math.min(fileRows.length, limit);
  let rowsRemaining = MAX_PAGE_ROW_ENTRIES;
  for (let rowIndex = 0; rowIndex < pageRows; rowIndex++) {
    const file = fileRows[rowIndex];
    const allDeps = rawDepsByFile.get(file.id) ?? [];
    const allDependents = Array.from(dependentsByFile.get(file.id) ?? []).map((depFileId) => ({ path: fileById.get(depFileId) ?? depFileId, fileId: depFileId })).sort((a, b) => a.path.localeCompare(b.path));
    const deps = includeTests ? allDeps : allDeps.filter((d) => !d.fileId || !isTestSource(fileById.get(d.fileId) ?? ""));
    const dependents = includeTests ? allDependents : allDependents.filter((d) => !isTestSource(d.path));
    const testFilesExcluded = allDeps.length - deps.length + (allDependents.length - dependents.length);
    const internalDeps = deps.filter((d) => !d.external && d.fileId).length;
    const unresolved = deps.filter((d) => d.resolution === "unresolved" && !d.external).length;
    const dependenciesTotal = deps.length;
    const dependentsTotal = dependents.length;
    const rowsLeft = Math.max(1, pageRows - rowIndex);
    const fairShare = Math.max(1, Math.floor(rowsRemaining / (rowsLeft * 2)));
    const depBudget = Math.min(MAX_ROW_ENTRIES, fairShare, Math.max(0, rowsRemaining));
    const depdentBudget = Math.min(MAX_ROW_ENTRIES, fairShare, Math.max(0, rowsRemaining - depBudget));
    rowsRemaining -= depBudget + depdentBudget;
    results.push({
      file: file.relativePath,
      fileId: file.id,
      // Neither list carries `fileId`. A file id is
      // `<40-hex project id>:<relative path>`, so every edge repeated the path
      // it sat next to: 506 edges carried 506 copies, 56,540 of 121,340 bytes on
      // a 20-file page of backbencher-brain/src. The path IS the locator — the
      // handler resolves freshness from it, and the row above carries the id for
      // the file the row is about. `resolution` is kept: it is the part that is
      // NOT derivable from a path.
      dependencies: deps.slice(0, depBudget).map((d) => ({
        path: d.path,
        external: d.external,
        resolution: d.resolution
      })),
      dependents: dependents.slice(0, depdentBudget).map((d) => ({ path: d.path })),
      dependenciesTotal,
      dependentsTotal,
      dependenciesTruncated: dependenciesTotal > depBudget,
      dependentsTruncated: dependentsTotal > depdentBudget,
      testFilesExcluded,
      score: internalDeps + dependentsTotal,
      unresolvedSpecifiers: unresolved
    });
  }
  results.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  return results.slice(0, limit);
}
function dependencyPageProvenance(provenance, opts) {
  return makeProvenance({
    evidenceClass: provenance.evidenceClass,
    engine: provenance.engine,
    engineVersion: provenance.engineVersion,
    projectId: opts.projectId,
    source: provenance.source,
    limitations: provenance.limitations,
    truncated: opts.total > opts.shown,
    unknowns: opts.total > opts.shown ? [`file-page: showing ${opts.shown} of ${opts.total} files \u2014 raise limit for the rest`] : []
  });
}

// src/intelligence/testing/test-intel.ts
var DIRECT_TYPES = /* @__PURE__ */ new Set(["calls", "instantiates"]);
var REFERENCE_TYPES = /* @__PURE__ */ new Set(["references", "uses", "extends", "implements"]);
var IMPORT_TYPES = /* @__PURE__ */ new Set(["imports"]);
var TEST_IMPACT_KINDS = [
  ...DIRECT_TYPES,
  ...REFERENCE_TYPES,
  ...IMPORT_TYPES
];
var EVIDENCE_CONFIDENCE = {
  direct_call: 0.85,
  reference: 0.6,
  import: 0.4
};
var PROD_SYMBOL_TYPES = "('function','method','class','interface','struct','enum')";
function codeTestClause(alias) {
  const col = alias ? `${alias}.language` : "language";
  return {
    sql: ` AND LOWER(COALESCE(${col}, '')) NOT IN (${NON_CODE_TEST_LANGUAGES.map(() => "?").join(", ")})`,
    params: [...NON_CODE_TEST_LANGUAGES]
  };
}
var DEFAULT_PAGE = 50;
var DEFAULT_MAX_LINKS = 20;
var NO_EVIDENCE_UNKNOWN = "no-test-evidence-edges: no calls/references/imports relationship originates from a code test file, so every production symbol is reported untested \u2014 this is an absence of evidence, not evidence of absence";
function noEvidenceUnknown() {
  return NO_EVIDENCE_UNKNOWN;
}
function nonCodeUnknown(nonCodeTestFiles) {
  return nonCodeTestFiles > 0 ? `non-code-test-files-excluded: ${nonCodeTestFiles} is_test_file path(s) are data/config formats, not test sources, and were excluded from the test corpus` : null;
}
var PACKAGE_DIRECTORY_LANGUAGES = /* @__PURE__ */ new Set(["go", "java", "kotlin", "scala", "csharp"]);
function posixDir(p) {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
}
function posixBase(p) {
  const i = p.lastIndexOf("/");
  return i < 0 ? p : p.slice(i + 1);
}
function withoutExtension(p) {
  return p.replace(/\.[^./]+$/, "");
}
function importReachesTarget(spec, testFile, targetFile, language) {
  if (!spec) return false;
  const targetNoExt = withoutExtension(targetFile);
  if (spec === targetFile || withoutExtension(spec) === targetNoExt) return true;
  if (spec.startsWith(".") || spec.startsWith("/")) {
    const base = posixDir(testFile);
    const joined = spec.startsWith("/") ? spec : base ? base + "/" + spec : spec;
    const parts = [];
    for (const seg of joined.split("/")) {
      if (seg === "" || seg === ".") continue;
      if (seg === "..") {
        parts.pop();
        continue;
      }
      parts.push(seg);
    }
    const resolved = parts.join("/");
    return resolved.length > 0 && (resolved === targetNoExt || targetNoExt.startsWith(resolved + "/") || posixBase(resolved) === posixBase(targetNoExt));
  }
  if (language === "go") {
    const segs = spec.split("/").filter(Boolean);
    const last = segs[segs.length - 1] ?? "";
    return last.length > 0 && last === posixBase(posixDir(targetFile));
  }
  return posixBase(withoutExtension(spec)) === posixBase(targetNoExt);
}
function goPackageNameFor(file) {
  return posixBase(posixDir(file));
}
function newReceiverCaches() {
  return { fileRows: /* @__PURE__ */ new Map(), texts: /* @__PURE__ */ new Map(), typeRows: /* @__PURE__ */ new Map(), ownerMethod: /* @__PURE__ */ new Map() };
}
function stripTypeText(text) {
  return text.replace(/[\[\]\s*]/g, "");
}
async function freshTestSource(raw, projectId, rel, caches) {
  if (caches.texts.has(rel)) return caches.texts.get(rel) ?? null;
  let row = caches.fileRows.get(rel);
  if (row === void 0) {
    row = raw.prepare("SELECT path, file_hash AS fileHash FROM brain_file WHERE project_id = ? AND relative_path = ? LIMIT 1").get(projectId, rel) ?? null;
    caches.fileRows.set(rel, row);
  }
  if (!row?.path) {
    caches.texts.set(rel, null);
    return null;
  }
  let text = null;
  try {
    const [{ readFileSync: readFileSync4 }, { createHash: createHash3 }, fsMod] = await Promise.all([import("fs"), import("crypto"), import("path")]);
    void fsMod;
    text = readFileSync4(row.path, "utf8");
    if (row.fileHash) {
      const hash = createHash3("sha256").update(text).digest("hex");
      if (hash !== row.fileHash && hash.slice(0, row.fileHash.length) !== row.fileHash) text = null;
    }
  } catch {
    text = null;
  }
  caches.texts.set(rel, text);
  return text;
}
function declarationsOfType(text, root) {
  const out = [];
  const esc = root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`\\bvar\\s+${esc}\\s+([*\\[\\]]?[A-Za-z_][\\w.]*)`, "g"),
    new RegExp(`\\b${esc}\\s*:=\\s*&?\\s*([A-Za-z_][\\w.]*)\\s*\\{`, "g"),
    new RegExp(`\\b${esc}\\s*:=\\s*new\\(\\s*([A-Za-z_][\\w.]*)\\s*\\)`, "g"),
    // function parameters: `func x(a *T, b T)` — name followed by a type.
    new RegExp(`\\b${esc}\\s+([*\\[\\]]?[A-Za-z_][\\w.]*)`, "g")
  ];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) if (m[1]) out.push(stripTypeText(m[1]));
  }
  return Array.from(new Set(out.filter((t) => t.length > 0 && t !== root)));
}
function projectTypeRows(raw, projectId, name, caches) {
  const hit = caches.typeRows.get(name);
  if (hit) return hit;
  const rows = raw.prepare(
    "SELECT id, file_id AS fileId, name FROM brain_symbol WHERE project_id = ? AND name = ? AND symbol_type NOT IN ('function','method','module','property','variable','parameter','field') LIMIT 4"
  ).all(projectId, name);
  caches.typeRows.set(name, rows);
  return rows;
}
function fieldTypeOf(text, field) {
  const esc = field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const out = [];
  for (const m of text.matchAll(new RegExp(`\\b${esc}\\s+([*\\[\\]]?[A-Za-z_][\\w.]*)`, "g"))) {
    if (m[1]) out.push(stripTypeText(m[1]));
  }
  return Array.from(new Set(out));
}
function importIsStdlibPackage(imports, pkg) {
  for (const spec of imports) {
    const segs = spec.split("/").filter(Boolean);
    const last = segs[segs.length - 1] ?? "";
    if (last !== pkg) continue;
    return !segs[0].includes(".");
  }
  return false;
}
function importIsNonStdlibPackage(imports, pkg) {
  for (const spec of imports) {
    const segs = spec.split("/").filter(Boolean);
    const last = segs[segs.length - 1] ?? "";
    if (last === pkg && segs[0].includes(".")) return true;
  }
  return false;
}
async function ownerHasMethod(raw, projectId, typeId, methodName, caches) {
  const key = `${typeId}|${methodName}`;
  const hit = caches.ownerMethod.get(key);
  if (hit !== void 0) return hit;
  const row = raw.prepare(
    "SELECT COUNT(*) c FROM brain_symbol WHERE project_id = ? AND name = ? AND symbol_type = 'method' AND owner_symbol_id = ?"
  ).get(projectId, methodName, typeId);
  const ok = Number(row?.c ?? 0) > 0;
  caches.ownerMethod.set(key, ok);
  return ok;
}
async function inferReceiverEvidence(raw, projectId, testFileRel, language, testImports, callExpression, targetName, caches) {
  if (String(language ?? "").toLowerCase() !== "go") return null;
  const segments = callExpression.split(".").filter((seg) => seg.length > 0);
  if (segments.length < 2) return null;
  const text = await freshTestSource(raw, projectId, testFileRel, caches);
  if (!text) return null;
  const root = segments[0];
  const declared = declarationsOfType(text, root);
  if (declared.length === 0) return null;
  if (declared.length > 1) return null;
  let current = null;
  const classifyType = (typeText) => {
    const dot = typeText.lastIndexOf(".");
    const base = dot >= 0 ? typeText.slice(dot + 1) : typeText;
    const pkg = dot >= 0 ? typeText.slice(0, dot) : "";
    if (pkg) {
      if (importIsStdlibPackage(testImports, pkg)) return { kind: "external", typeName: typeText };
      if (importIsNonStdlibPackage(testImports, pkg)) {
        const rows2 = projectTypeRows(raw, projectId, base, caches);
        return rows2.length === 1 ? { kind: "project", typeName: base, typeId: rows2[0].id } : null;
      }
      return null;
    }
    const rows = projectTypeRows(raw, projectId, base, caches);
    return rows.length === 1 ? { kind: "project", typeName: base, typeId: rows[0].id } : null;
  };
  current = classifyType(declared[0]);
  if (!current) return null;
  for (const field of segments.slice(1, segments.length - 1)) {
    if (current.kind !== "project" || !current.typeId) return null;
    const rows = projectTypeRows(raw, projectId, current.typeName, caches);
    if (rows.length !== 1) return null;
    const typeFileRow = raw.prepare("SELECT relative_path AS rel FROM brain_file WHERE id = ?").get(rows[0].fileId);
    if (!typeFileRow?.rel) return null;
    const typeText = await freshTestSource(raw, projectId, typeFileRow.rel, caches);
    if (!typeText) return null;
    const fieldTypes = fieldTypeOf(typeText, field);
    if (fieldTypes.length !== 1) return null;
    const next = classifyType(fieldTypes[0].startsWith(current.typeName + ".") ? fieldTypes[0].slice(current.typeName.length + 1) : fieldTypes[0]);
    if (!next) return null;
    current = next;
  }
  if (current.kind === "external") return { kind: "external", typeName: current.typeName };
  if (!current.typeId) return { kind: "project", typeName: current.typeName, ownerHasMethod: false };
  const has2 = await ownerHasMethod(raw, projectId, current.typeId, targetName, caches);
  return { kind: "project", typeName: current.typeName, ownerHasMethod: has2 };
}
function validateTestLink(input) {
  const language = String(input.language ?? "").toLowerCase();
  const meta = input.metadata ?? {};
  const isDirect = input.relationshipType === "calls" || input.relationshipType === "instantiates";
  const callExpression = String((meta.callExpression ?? meta.selectorExpression ?? "") || "");
  const sameDirectory = posixDir(input.testFile) === posixDir(input.targetFile);
  const sameFile = input.testFile === input.targetFile;
  const reachableByImport = input.testImports.some((spec) => importReachesTarget(spec, input.testFile, input.targetFile, language));
  const reachable = sameFile || sameDirectory && PACKAGE_DIRECTORY_LANGUAGES.has(language) || reachableByImport;
  if (meta.isStdlib === true) return { ok: false, reason: "external-stdlib-leaf" };
  if (!isDirect) return reachable ? { ok: true } : { ok: false, reason: "cross-package-unreachable" };
  if (!callExpression) return reachable ? { ok: true } : { ok: false, reason: "cross-package-unreachable" };
  const segments = callExpression.split(".").filter((s) => s.length > 0);
  const leaf = segments[segments.length - 1] ?? "";
  if (leaf !== input.targetName) return { ok: false, reason: "target-name-mismatch" };
  if (segments.length > 1) {
    if (input.receiver) {
      if (input.receiver.kind === "external") return { ok: false, reason: "external-stdlib-leaf" };
      if (input.receiver.kind === "project") {
        if (input.receiver.ownerHasMethod === true) return reachable ? { ok: true } : { ok: false, reason: "cross-package-unreachable" };
        return { ok: false, reason: "receiver-selector-unresolved" };
      }
    }
    if (segments.length > 2) return { ok: false, reason: "receiver-selector-unresolved" };
    const qualifier = segments[0];
    const targetPkg = goPackageNameFor(input.targetFile);
    const qualifierNamesTargetPackage = language === "go" ? qualifier === targetPkg : true;
    if (qualifierNamesTargetPackage && reachableByImport) return { ok: true };
    if (sameDirectory && PACKAGE_DIRECTORY_LANGUAGES.has(language) && qualifier === targetPkg) return { ok: true };
    return { ok: false, reason: "qualified-call-target-is-a-leaf" };
  }
  return reachable ? { ok: true } : { ok: false, reason: "cross-package-unreachable" };
}
function classify(relType) {
  if (DIRECT_TYPES.has(relType)) return "direct_call";
  if (REFERENCE_TYPES.has(relType)) return "reference";
  if (IMPORT_TYPES.has(relType)) return "import";
  return null;
}
function escapeLikeValue(value) {
  let out = "";
  for (const ch of value) out += ch === "\\" || ch === "%" || ch === "_" ? "\\" + ch : ch;
  return out;
}
function pathScope(alias, filePath) {
  let clean = filePath;
  while (clean.endsWith("/")) clean = clean.slice(0, -1);
  const col = alias ? `${alias}.relative_path` : "relative_path";
  return { sql: ` AND (${col} = ? OR ${col} LIKE ? ESCAPE '\\')`, params: [clean, escapeLikeValue(clean) + "/%"] };
}
function strongest(links) {
  if (links.some((l) => l.evidence === "direct_call")) return "direct_call";
  if (links.some((l) => l.evidence === "reference")) return "reference";
  if (links.some((l) => l.evidence === "import")) return "import";
  return "none";
}
async function loadGraph(projectId, includeMethods, filePath) {
  const raw = await BrainDatabase.getRawInstance(projectId);
  const scope = filePath ? pathScope("f", filePath) : { sql: "", params: [] };
  const scopeSql = scope.sql;
  const scopeParams = scope.params;
  const prodRows = raw.prepare(
    "SELECT s.id, s.name, s.symbol_type AS symbolType, f.relative_path AS file, COALESCE(s.line_start,0) AS line, COALESCE(s.complexity,0) AS complexity, COALESCE(s.gravity_score,0) AS gravity FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND COALESCE(f.is_test_file,0) = 0 AND s.symbol_type IN " + PROD_SYMBOL_TYPES + scopeSql
  ).all(projectId, ...scopeParams);
  const fileCode = codeTestClause("");
  const flaggedTestFiles = raw.prepare("SELECT COUNT(*) c FROM brain_file WHERE project_id=? AND COALESCE(is_test_file,0)=1").get(projectId).c;
  const testFileCount = raw.prepare("SELECT COUNT(*) c FROM brain_file WHERE project_id=? AND COALESCE(is_test_file,0)=1" + fileCode.sql).get(projectId, ...fileCode.params).c;
  const symCode = codeTestClause("f");
  const testSymCount = raw.prepare("SELECT COUNT(*) c FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND COALESCE(f.is_test_file,0)=1" + symCode.sql).get(projectId, ...symCode.params).c;
  const nonCodeTestFiles = Math.max(0, flaggedTestFiles - testFileCount);
  const edgeCode = codeTestClause("tf");
  const rawEdges = testFileCount === 0 ? [] : raw.prepare(
    "SELECT r.target_symbol_id AS targetId, r.relationship_type AS relType, ts.id AS testSymId, ts.name AS testSymName, tf.relative_path AS testFile, tf.language AS testLanguage, tgt.name AS targetName, tgtf.relative_path AS targetFile, r.metadata AS metadata FROM brain_relationship r JOIN brain_symbol ts ON ts.id = r.source_symbol_id JOIN brain_file tf ON tf.id = ts.file_id AND COALESCE(tf.is_test_file,0) = 1 LEFT JOIN brain_symbol tgt ON tgt.id = r.target_symbol_id LEFT JOIN brain_file tgtf ON tgtf.id = tgt.file_id WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL" + edgeCode.sql
  ).all(projectId, ...edgeCode.params);
  const noisePathMemo = /* @__PURE__ */ new Map();
  const isNoisePath = (file) => {
    let v = noisePathMemo.get(file);
    if (v === void 0) {
      v = analysis_exclusions_exports.isHardNoisePath(file);
      noisePathMemo.set(file, v);
    }
    return v;
  };
  const filtered = prodRows.filter(
    (r) => !isNoisePath(r.file) && !analysis_exclusions_exports.isNoiseSymbolName(r.name) && (includeMethods || r.symbolType !== "method")
  );
  const filteredIds = new Set(filtered.map((r) => r.id));
  const testImportsByFile = /* @__PURE__ */ new Map();
  if (testFileCount > 0) {
    const importCode = codeTestClause("f");
    const importRows = raw.prepare(
      "SELECT f.relative_path AS file, COALESCE(i.import_path, '') AS target FROM brain_file f JOIN brain_import i ON i.file_id = f.id AND i.project_id = f.project_id WHERE f.project_id = ? AND COALESCE(f.is_test_file,0) = 1" + importCode.sql
    ).all(projectId, ...importCode.params);
    for (const row of importRows) {
      if (!row.target) continue;
      const arr = testImportsByFile.get(row.file) ?? [];
      arr.push(row.target);
      testImportsByFile.set(row.file, arr);
    }
  }
  const rejectedLinks = {};
  let rejectedTotal = 0;
  const receiverCaches = newReceiverCaches();
  const testEdges = [];
  for (const edge of rawEdges) {
    if (!classify(edge.relType)) continue;
    if (!filteredIds.has(edge.targetId)) continue;
    if (!edge.targetFile || !edge.targetName) {
      rejectedLinks["target-name-mismatch"] = (rejectedLinks["target-name-mismatch"] ?? 0) + 1;
      rejectedTotal++;
      continue;
    }
    let metadata = null;
    if (edge.metadata) {
      try {
        metadata = JSON.parse(edge.metadata);
      } catch {
        metadata = null;
      }
    }
    let receiver;
    const callExpr = String((metadata?.callExpression ?? metadata?.selectorExpression ?? "") || "");
    if (callExpr.split(".").filter((seg) => seg.length > 0).length > 1) {
      try {
        receiver = await inferReceiverEvidence(raw, projectId, edge.testFile, edge.testLanguage, testImportsByFile.get(edge.testFile) ?? [], callExpr, edge.targetName, receiverCaches) ?? void 0;
      } catch {
        receiver = void 0;
      }
    }
    const verdict = validateTestLink({
      relationshipType: edge.relType,
      targetExternal: edge.targetName,
      targetName: edge.targetName,
      targetFile: edge.targetFile,
      testFile: edge.testFile,
      language: edge.testLanguage,
      metadata,
      testImports: testImportsByFile.get(edge.testFile) ?? [],
      receiver
    });
    if (verdict.ok) {
      testEdges.push(edge);
      continue;
    }
    rejectedLinks[verdict.reason] = (rejectedLinks[verdict.reason] ?? 0) + 1;
    rejectedTotal++;
  }
  const excludedAsNoise = prodRows.length - filtered.length;
  return { filtered, testEdges, testFileCount, testSymCount, nonCodeTestFiles, excludedAsNoise, rejectedLinks, rejectedTotal };
}
function aggregateTestLinks(testEdges) {
  const linksByTarget = /* @__PURE__ */ new Map();
  const linkSlot = /* @__PURE__ */ new Map();
  let consolidatedLinks = 0;
  let classifiedEdges = 0;
  for (const e of testEdges) {
    const kind = classify(e.relType);
    if (!kind) continue;
    classifiedEdges++;
    if (!linksByTarget.has(e.targetId)) linksByTarget.set(e.targetId, []);
    const slots = linkSlot.get(e.targetId) ?? /* @__PURE__ */ new Map();
    if (!linkSlot.has(e.targetId)) linkSlot.set(e.targetId, slots);
    const incoming = {
      testSymbolId: e.testSymId,
      testSymbolName: e.testSymName,
      testFile: e.testFile,
      evidence: kind,
      relationshipType: e.relType,
      confidence: EVIDENCE_CONFIDENCE[kind]
    };
    const existingIndex = slots.get(e.testSymId);
    if (existingIndex !== void 0) {
      consolidatedLinks++;
      const list = linksByTarget.get(e.targetId);
      if (incoming.confidence > list[existingIndex].confidence) list[existingIndex] = incoming;
      continue;
    }
    slots.set(e.testSymId, linksByTarget.get(e.targetId).length);
    linksByTarget.get(e.targetId).push(incoming);
  }
  return { linksByTarget, consolidatedLinks, classifiedEdges };
}
async function testMapping(projectId, options = {}) {
  const includeMethods = options.includeMethods ?? true;
  const maxResults = options.maxResults ?? DEFAULT_PAGE;
  const { filtered, testEdges, testFileCount, testSymCount, nonCodeTestFiles, excludedAsNoise, rejectedLinks, rejectedTotal } = await loadGraph(projectId, includeMethods, options.filePath);
  const { linksByTarget, consolidatedLinks, classifiedEdges } = aggregateTestLinks(testEdges);
  const entries = filtered.map((s) => {
    const links = linksByTarget.get(s.id) ?? [];
    return {
      symbolId: s.id,
      name: s.name,
      symbolType: s.symbolType,
      file: s.file,
      line: s.line,
      complexity: s.complexity,
      gravity: s.gravity,
      links,
      strongestEvidence: strongest(links)
    };
  });
  const tested = entries.filter((e) => e.links.length > 0).length;
  const totalLinks = entries.reduce((sum, e) => sum + e.links.length, 0);
  entries.sort((a, b) => b.links.length - a.links.length || b.complexity - a.complexity);
  const page = entries.slice(0, maxResults);
  const ranked = page.map((e) => ({
    ...e,
    links: e.links.slice(0, DEFAULT_MAX_LINKS),
    linksTruncated: e.links.length > DEFAULT_MAX_LINKS
  }));
  const mappingUnknowns = [];
  if (rejectedTotal > 0) {
    const why = Object.entries(rejectedLinks).map(([reason, count]) => `${reason}=${count}`).sort().join(", ");
    mappingUnknowns.push(
      `unvalidated-test-links: ${rejectedTotal} stored relationship row(s) from test files did not prove their target and were NOT published as evidence (${why}); a stored call is not test evidence until the test can reach the target's exact symbol`
    );
  }
  if (classifiedEdges === 0) mappingUnknowns.push(NO_EVIDENCE_UNKNOWN);
  const mappingNonCode = nonCodeUnknown(nonCodeTestFiles);
  if (mappingNonCode) mappingUnknowns.push(mappingNonCode);
  if (entries.length > ranked.length) {
    mappingUnknowns.push(`entry-page: showing ${ranked.length} of ${entries.length} production symbols \u2014 raise limit for the rest`);
  }
  return {
    entries: ranked,
    provenance: makeProvenance({
      evidenceClass: "inferred",
      engine: "test-intel@intelligence",
      engineVersion: "m10.05",
      projectId,
      source: "brain_symbol+brain_relationship+brain_file",
      limitations: [
        "Static relationships do not prove runtime execution or line coverage.",
        "A production symbol is one whose type is in PROD_SYMBOL_TYPES; constants, properties, type aliases, modules and namespaces are outside the untested denominator entirely.",
        `An entry carries at most ${DEFAULT_MAX_LINKS} links (linksTruncated says when more exist); the ranking and the summary use the complete set.`
      ],
      truncated: entries.length > ranked.length,
      unknowns: mappingUnknowns
    }),
    summary: {
      productionSymbols: entries.length,
      // So `productionSymbols + excludedAsNoise` is the store's population
      // under this mode's own documented filter, and a reader can check it.
      excludedAsNoise,
      returned: ranked.length,
      truncated: entries.length > ranked.length,
      testedSymbols: tested,
      untestedSymbols: entries.length - tested,
      testFiles: testFileCount,
      scannedTestSymbols: testSymCount,
      evidenceLinks: totalLinks,
      // P1-3: candidate rows that failed reachability validation. Not part of the
      // frozen TestMappingReport contract (contracts.ts is frozen for this wave),
      // so it is attached as a declared intersection field.
      unvalidatedLinks: rejectedTotal,
      consolidatedLinks,
      unvalidatedByReason: rejectedLinks,
      // ANLZ-003 (class fix): the scope must be ECHOED on every filePath-scoped
      // mode, not only on the one it was reported against. An empty page under a
      // path that matches nothing is otherwise byte-identical to a project with
      // no tests — two different facts about two different questions.
      scope: options.filePath ? normalizeScopePath(options.filePath) : null,
      scopeEmpty: !!options.filePath && entries.length === 0
    }
  };
}
async function testGaps(projectId, options = {}) {
  const maxResults = options.maxResults ?? DEFAULT_PAGE;
  const includeMethods = options.includeMethods ?? true;
  const { filtered, testEdges, nonCodeTestFiles, excludedAsNoise, rejectedLinks, rejectedTotal } = await loadGraph(projectId, includeMethods, options.filePath);
  const anyEvidence = /* @__PURE__ */ new Set();
  const hasDirect = /* @__PURE__ */ new Set();
  const linkCount = /* @__PURE__ */ new Map();
  let classifiedEdges = 0;
  for (const e of testEdges) {
    const kind = classify(e.relType);
    if (!kind) continue;
    classifiedEdges++;
    anyEvidence.add(e.targetId);
    linkCount.set(e.targetId, (linkCount.get(e.targetId) ?? 0) + 1);
    if (kind === "direct_call") hasDirect.add(e.targetId);
  }
  const candidates = filtered.filter((s) => !hasDirect.has(s.id)).map((s) => ({
    s,
    links: linkCount.get(s.id) ?? 0,
    category: anyEvidence.has(s.id) ? "weak_evidence" : "no_evidence",
    riskScore: Math.round((s.complexity * 2 + s.gravity * 10) * 100) / 100
  }));
  candidates.sort((a, b) => b.links - a.links || b.s.complexity - a.s.complexity);
  candidates.sort((a, b) => b.riskScore - a.riskScore || a.s.file.localeCompare(b.s.file));
  const byCategory = {};
  let highRisk = 0;
  for (const c of candidates) {
    byCategory[c.category] = (byCategory[c.category] ?? 0) + 1;
    if (c.riskScore >= 10) highRisk++;
  }
  const gaps = candidates.slice(0, maxResults).map((c) => ({
    symbolId: c.s.id,
    name: c.s.name,
    symbolType: c.s.symbolType,
    file: c.s.file,
    line: c.s.line,
    category: c.category,
    complexity: c.s.complexity,
    gravity: c.s.gravity,
    riskScore: c.riskScore,
    recommendation: c.category === "no_evidence" ? "No test references this symbol; add a direct test." : "Only indirect/import evidence; add a direct assertion-bearing test."
  }));
  const gapUnknowns = [];
  if (rejectedTotal > 0) {
    const why = Object.entries(rejectedLinks).map(([reason, count]) => `${reason}=${count}`).sort().join(", ");
    gapUnknowns.push(
      `unvalidated-test-links: ${rejectedTotal} stored test-file relationship row(s) did not prove their target and are NOT counted as evidence (${why})`
    );
  }
  if (classifiedEdges === 0) gapUnknowns.push(NO_EVIDENCE_UNKNOWN);
  const gapNonCode = nonCodeUnknown(nonCodeTestFiles);
  if (gapNonCode) gapUnknowns.push(gapNonCode);
  return {
    gaps,
    provenance: makeProvenance({ evidenceClass: "inferred", engine: "test-gaps@intelligence", engineVersion: "m10.02", projectId, source: "static-test-mapping", limitations: ["A missing static link does not prove that runtime coverage is absent."], truncated: candidates.length > maxResults, unknowns: gapUnknowns }),
    summary: {
      // `total` is the number of GAPS, not the number of production symbols —
      // it is `productionSymbols` minus the ones with a direct test. That is
      // correct and it was invisible, because `test_mapping.summary` reports a
      // field of the same name meaning the population: on the atlas corpus the
      // two modes answered 169 and 163 for what reads as one question, and
      // nothing in either payload said the arithmetic.
      //
      // The identity closes in public, and it is stated in the CONTRACTS
      // vocabulary rather than invented here:
      //   productionSymbols = total + directlyTested      (gaps + directly tested)
      //   productionSymbols + excludedAsNoise = the store's population under
      //                                        this mode's own filter
      // `excludedAsNoise` is NOT part of `productionSymbols` — the population is
      // already post-noise. Measured on the behaviour fixture: 17 = 17 + 0, and
      // productionSymbols + 0 = the 17 filtered production symbols.
      productionSymbols: filtered.length,
      total: candidates.length,
      directlyTested: filtered.length - candidates.length,
      excludedAsNoise,
      returned: gaps.length,
      truncated: candidates.length > gaps.length,
      byCategory,
      // ANLZ-003 (class fix): same scope echo as test_mapping — see the note there.
      scope: options.filePath ? normalizeScopePath(options.filePath) : null,
      scopeEmpty: !!options.filePath && gaps.length === 0,
      highRisk
    }
  };
}
async function testImpact(projectId, target, options = {}) {
  const { graphTraversal: graphTraversal2 } = await import("./graph-engine-UK4PD2LK.js");
  const raw = await BrainDatabase.getRawInstance(projectId);
  const testFileIds = new Set(
    raw.prepare("SELECT id FROM brain_file WHERE project_id=? AND COALESCE(is_test_file,0)=1").all(projectId).map((r) => r.id)
  );
  const symbolFile = /* @__PURE__ */ new Map();
  for (const r of raw.prepare("SELECT id, file_id AS fileId FROM brain_symbol WHERE project_id=?").all(projectId)) {
    symbolFile.set(r.id, r.fileId);
  }
  const fileRel = /* @__PURE__ */ new Map();
  for (const r of raw.prepare("SELECT id, relative_path AS rel FROM brain_file WHERE project_id=?").all(projectId)) {
    fileRel.set(r.id, r.rel);
  }
  const timeBudgetMs = Math.max(0, Math.floor(options.timeBudgetMs ?? 2e3));
  const depthCap = options.maxDepth ?? 4;
  let graph;
  try {
    graph = await graphTraversal2(projectId, target, {
      direction: "callers",
      maxDepth: depthCap,
      timeBudgetMs,
      // The declared rule (see TEST_IMPACT_KINDS): the walk sees only kinds this
      // engine can classify, so `contains` membership is never read as a test
      // dependency and every entry below can name its own tier.
      relationshipTypes: [...TEST_IMPACT_KINDS]
    });
  } catch {
    return {
      target,
      found: false,
      directTests: [],
      indirectTests: [],
      affectedTestFiles: [],
      truncated: false,
      truncationReason: null,
      // ANLZ-006: the not-found answer must carry the SAME key set as a found
      // one, or every consumer has to branch on presence before it can read a
      // field — the handler's own stated rule. These two keys were present only
      // when the walk ran, so "no such symbol" and "no tests found, here is how
      // many links were rejected" were distinguishable only by probing. No walk
      // ran, so nothing was rejected: 0 is the MEASURED value here (zero
      // candidate links were examined), not a substituted one.
      summary: { returned: 0, total: 0, truncated: false, truncationReason: null, timeBudgetMs, timeBudgetExhausted: false, depthCap, unvalidatedLinks: 0, unvalidatedByReason: {} },
      provenance: makeProvenance({ evidenceClass: "unknown", engine: "test-impact@intelligence", engineVersion: "m10.02", projectId, source: "graph-resolution", limitations: ["The target could not be resolved in the indexed graph."], unknowns: ["target-not-found"] }),
      runtimeCoverage: { available: false }
    };
  }
  const direct = [];
  const indirect = [];
  const affected = /* @__PURE__ */ new Set();
  const rejectedLinks = {};
  let rejectedTotal = 0;
  const receiverCaches = newReceiverCaches();
  const languageByFile = /* @__PURE__ */ new Map();
  for (const r of raw.prepare("SELECT relative_path AS rel, language FROM brain_file WHERE project_id=?").all(projectId)) {
    languageByFile.set(r.rel, r.language);
  }
  const nameAndFile = /* @__PURE__ */ new Map();
  for (const r of raw.prepare("SELECT s.id AS id, s.name AS name, f.relative_path AS file FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id WHERE s.project_id=?").all(projectId)) {
    nameAndFile.set(r.id, { name: r.name, file: r.file });
  }
  const importsByFile = /* @__PURE__ */ new Map();
  for (const r of raw.prepare(
    "SELECT f.relative_path AS file, COALESCE(i.import_path,'') AS target FROM brain_file f JOIN brain_import i ON i.file_id=f.id AND i.project_id=f.project_id WHERE f.project_id=? AND COALESCE(f.is_test_file,0)=1"
  ).all(projectId)) {
    if (!r.target) continue;
    const arr = importsByFile.get(r.file) ?? [];
    arr.push(r.target);
    importsByFile.set(r.file, arr);
  }
  const edgeMeta = /* @__PURE__ */ new Map();
  const metadataFor = (sourceId, targetId, relType) => {
    const key = `${sourceId}|${targetId}|${relType}`;
    if (!edgeMeta.has(key)) {
      const row = raw.prepare("SELECT metadata FROM brain_relationship WHERE project_id=? AND source_symbol_id=? AND target_symbol_id=? AND relationship_type=? LIMIT 1").get(projectId, sourceId, targetId, relType);
      edgeMeta.set(key, row?.metadata ?? null);
    }
    const rawMeta = edgeMeta.get(key);
    if (!rawMeta) return null;
    try {
      return JSON.parse(rawMeta);
    } catch {
      return null;
    }
  };
  for (const edge of graph.callers) {
    const node = graph.nodes[edge.from];
    if (!node || node.isExternal) continue;
    const fileId = symbolFile.get(node.id);
    if (!fileId || !testFileIds.has(fileId)) continue;
    const testFile = fileRel.get(fileId) ?? node.file;
    const kind = classify(String(edge.relationshipType));
    if (!kind) continue;
    const targetMeta = nameAndFile.get(String(edge.to));
    if (!targetMeta?.file) {
      rejectedLinks["target-name-mismatch"] = (rejectedLinks["target-name-mismatch"] ?? 0) + 1;
      rejectedTotal++;
      continue;
    }
    const metadata = metadataFor(node.id, String(edge.to), String(edge.relationshipType));
    let receiver;
    const callExpr = String((metadata?.callExpression ?? metadata?.selectorExpression ?? "") || "");
    if (callExpr.split(".").filter((seg) => seg.length > 0).length > 1) {
      try {
        receiver = await inferReceiverEvidence(raw, projectId, testFile, languageByFile.get(testFile) ?? node.language ?? null, importsByFile.get(testFile) ?? [], callExpr, targetMeta.name, receiverCaches) ?? void 0;
      } catch {
        receiver = void 0;
      }
    }
    const verdict = validateTestLink({
      relationshipType: String(edge.relationshipType),
      targetExternal: targetMeta.name,
      targetName: targetMeta.name,
      targetFile: targetMeta.file,
      testFile,
      language: languageByFile.get(testFile) ?? node.language ?? null,
      metadata,
      testImports: importsByFile.get(testFile) ?? [],
      receiver
    });
    if (!verdict.ok) {
      rejectedLinks[verdict.reason] = (rejectedLinks[verdict.reason] ?? 0) + 1;
      rejectedTotal++;
      continue;
    }
    affected.add(testFile);
    const entry = {
      testSymbol: node.name,
      testFile,
      depth: edge.depth,
      relationshipType: String(edge.relationshipType),
      evidence: kind
    };
    if (edge.depth === 0) direct.push(entry);
    else indirect.push(entry);
  }
  const testSymbols = raw.prepare("SELECT COUNT(*) c FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND COALESCE(f.is_test_file,0) = 1").get(projectId).c;
  const unknowns = ["runtime-coverage-unavailable"];
  if (rejectedTotal > 0) {
    const reasons = Object.entries(rejectedLinks).map(([reason, count]) => `${reason}=${count}`).join(", ");
    unknowns.unshift(`unvalidated-test-links: ${rejectedTotal} caller edge(s) from test files did not prove a test link and are NOT test impact (${reasons})`);
  }
  if (testSymbols === 0) unknowns.unshift(NO_EVIDENCE_UNKNOWN);
  const walk = graph.summary;
  const truncationReason2 = walk.truncationReason ?? (Array.isArray(walk.truncationReasons) && walk.truncationReasons.length ? walk.truncationReasons.join("+") : null);
  return {
    target,
    found: true,
    directTests: direct,
    indirectTests: indirect,
    affectedTestFiles: Array.from(affected).sort(),
    truncated: graph.summary.truncated,
    truncationReason: truncationReason2,
    // What this engine returned and which bound fired. `total` is the set the
    // walk produced (the engine's own derivation, not the caller's site count):
    // when the walk was cut, `truncationReason`/`timeBudgetExhausted` say so
    // instead of leaving `truncated: true` unexplained.
    summary: {
      returned: direct.length + indirect.length,
      total: direct.length + indirect.length,
      truncated: graph.summary.truncated,
      truncationReason: truncationReason2,
      timeBudgetMs,
      timeBudgetExhausted: walk.timeBudgetExhausted === true,
      depthCap: graph.summary.maxDepth,
      // P1-3 completion: caller edges that FAILED the test-link contract are
      // counted per reason and declared, exactly as test_mapping does — they are
      // NOT test impact and must never be published as such.
      unvalidatedLinks: rejectedTotal,
      unvalidatedByReason: rejectedLinks
    },
    provenance: makeProvenance({ evidenceClass: "inferred", engine: "test-impact@intelligence", engineVersion: "m10.02", projectId, source: "brain_relationship", limitations: ["Static test impact does not prove runtime execution or coverage."], truncated: graph.summary.truncated, unknowns }),
    runtimeCoverage: { available: false }
  };
}

// src/intelligence/testing/quality.ts
function dim(partial) {
  return {
    relevance: null,
    evidenceStrength: null,
    penaltyPotential: null,
    observedAnchor: null,
    confidence: null,
    ...partial
  };
}
var UNKNOWN = dim({ supported: false });
function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}
function escapeLikeValue2(value) {
  let out = "";
  for (const ch of value) out += ch === "\\" || ch === "%" || ch === "_" ? "\\" + ch : ch;
  return out;
}
function testFileScope(filePath) {
  if (!filePath) return { sql: "", params: [] };
  let clean = filePath;
  while (clean.endsWith("/")) clean = clean.slice(0, -1);
  return { sql: " AND (relative_path = ? OR relative_path LIKE ? ESCAPE '\\')", params: [clean, escapeLikeValue2(clean) + "/%"] };
}
var GO_VOCAB = {
  id: "go",
  languages: ["go"],
  assertions: [
    // One pattern per literal token so `observedAnchor` can name the token that
    // actually matched (`t.Fatal × 2` is not `t.Fatalf × 2`).
    { re: /\bt\.Fatalf\(/g, label: "t.Fatalf" },
    { re: /\bt\.Errorf\(/g, label: "t.Errorf" },
    { re: /\bt\.Fatal\(/g, label: "t.Fatal" },
    { re: /\bt\.Error\(/g, label: "t.Error" },
    { re: /\brequire\.[A-Z]\w*\(/g, label: "require" },
    { re: /\bassert\.[A-Z]\w*\(/g, label: "assert" },
    { re: /\bcmp\.Diff\(/g, label: "cmp.Diff" }
  ],
  errorPaths: [
    { re: /if[^\n]*\berr\s*!=\s*nil/g, label: "if err != nil" },
    { re: /if[^\n]*\berr\s*==\s*nil/g, label: "if err == nil" },
    { re: /\brecover\(\)/g, label: "recover()" }
  ],
  // Go table tests / subtest runners. The printf verb `%s` is NOT parameterization.
  parameterization: [
    { re: /\bt\.Run\(/g, label: "t.Run" },
    { re: /for\s+[^\n]*range\s+tests\b/g, label: "range tests" }
  ],
  fixtures: [
    { re: /\bt\.TempDir\(/g, label: "t.TempDir" },
    { re: /\bos\.MkdirTemp\(/g, label: "os.MkdirTemp" },
    { re: /\bioutil\.TempFile\(/g, label: "ioutil.TempFile" },
    { re: /\bos\.CreateTemp\(/g, label: "os.CreateTemp" },
    { re: /\bos\.MkdirAll\(/g, label: "os.MkdirAll" },
    { re: /\bt\.Setenv\(/g, label: "t.Setenv" },
    { re: /\bhttptest\.NewServer\(/g, label: "httptest.NewServer" }
  ],
  longTestName: /\bfunc\s+(?:Test|Benchmark|Example)[A-Za-z0-9_]{11,}\(/g,
  longTestNameLabel: "func Test",
  commentLine: /(^|\n)\s*(\/\/|\/\*)/g,
  commentLabel: "//"
};
var PYTHON_VOCAB = {
  id: "python",
  languages: ["python", "py"],
  assertions: [
    { re: /^\s*assert\s+/gm, label: "assert" },
    { re: /\bself\.assert[A-Z]\w*\(/g, label: "self.assert" },
    { re: /\bassert[A-Z]\w*\(/g, label: "assert" }
  ],
  errorPaths: [
    { re: /\bpytest\.raises\(/g, label: "pytest.raises" },
    { re: /\bassert_raises\(/g, label: "assert_raises" },
    { re: /\bself\.assertRaises\(/g, label: "self.assertRaises" },
    { re: /^\s*except\b/gm, label: "except" }
  ],
  parameterization: [
    { re: /@pytest\.mark\.parametrize/g, label: "pytest.mark.parametrize" },
    { re: /\.subTest\(/g, label: "subTest" }
  ],
  fixtures: [
    { re: /\btmp_path\b/g, label: "tmp_path" },
    { re: /\btmpdir\b/g, label: "tmpdir" },
    { re: /\bNamedTemporaryFile\(/g, label: "NamedTemporaryFile" },
    { re: /\bmkdtemp\(/g, label: "mkdtemp" }
  ],
  longTestName: /\bdef\s+test_[a-z0-9_]{10,}\(/g,
  longTestNameLabel: "def test_",
  commentLine: /(^|\n)\s*#/g,
  commentLabel: "#"
};
var JS_VOCAB = {
  id: "javascript",
  languages: ["javascript", "typescript", "jsx", "tsx", "javascriptreact", "typescriptreact"],
  assertions: [
    { re: /\bexpect\s*\(/g, label: "expect" },
    { re: /\bassert(?:\.[A-Za-z]+)?\s*\(/g, label: "assert" },
    { re: /\bshould\./g, label: "should." },
    { re: /\.toBe\(/g, label: "toBe" },
    { re: /\.toEqual\(/g, label: "toEqual" },
    { re: /\.toStrictEqual\(/g, label: "toStrictEqual" },
    { re: /\.toThrow\(/g, label: "toThrow" },
    { re: /\.toMatch\(/g, label: "toMatch" },
    { re: /\.toContain\(/g, label: "toContain" }
  ],
  errorPaths: [
    { re: /\btry\s*\{/g, label: "try {" },
    { re: /\bcatch\s*\(/g, label: "catch (" },
    { re: /\.toThrow\(/g, label: "toThrow" },
    { re: /\brejects\b/g, label: "rejects" },
    { re: /\bresolves\b/g, label: "resolves" }
  ],
  parameterization: [
    { re: /\bit\.each\b/g, label: "it.each" },
    { re: /\btest\.each\b/g, label: "test.each" },
    { re: /\bdescribe\.each\b/g, label: "describe.each" }
  ],
  fixtures: [
    { re: /\bbeforeEach\(/g, label: "beforeEach" },
    { re: /\bbeforeAll\(/g, label: "beforeAll" },
    { re: /\bmsw\./g, label: "msw" }
  ],
  longTestName: /\b(?:it|test|describe)\s*\(\s*['"`][^'"`]{24,}['"`]/g,
  longTestNameLabel: "it(",
  commentLine: /(^|\n)\s*(\/\/|\/\*)/g,
  commentLabel: "//"
};
var RUST_VOCAB = {
  id: "rust",
  languages: ["rust"],
  assertions: [
    { re: /\bassert_eq!\(/g, label: "assert_eq!" },
    { re: /\bassert_ne!\(/g, label: "assert_ne!" },
    { re: /\bassert!\(/g, label: "assert!" },
    { re: /\bdebug_assert(?:_eq|_ne)?!\(/g, label: "debug_assert!" }
  ],
  errorPaths: [
    { re: /#\[should_panic\]/g, label: "should_panic" },
    { re: /\bpanic!\(/g, label: "panic!" }
  ],
  // Rust has no in-language parameterization construct; the dimension is declared
  // unsupported rather than fabricated as 0.
  parameterization: [],
  fixtures: [{ re: /\btempdir\(/g, label: "tempdir" }],
  longTestName: /\bfn\s+[a-z0-9_]{16,}\(/g,
  longTestNameLabel: "fn ",
  commentLine: /(^|\n)\s*(\/\/|\/\*)/g,
  commentLabel: "//"
};
var GENERIC_VOCAB = {
  id: "generic-superset",
  languages: [],
  assertions: [
    { re: /\bassert(?:\.[A-Za-z]+)?\s*\(/g, label: "assert" },
    { re: /\bexpect\s*\(/g, label: "expect" },
    { re: /\bshould\./g, label: "should." }
  ],
  errorPaths: [
    { re: /\btry\s*\{/g, label: "try {" },
    { re: /\bcatch\s*\(/g, label: "catch (" },
    { re: /\bthrows\b/g, label: "throws" }
  ],
  parameterization: [
    { re: /\bit\.each\b/g, label: "it.each" },
    { re: /\btest\.each\b/g, label: "test.each" }
  ],
  fixtures: [
    { re: /\btempdir\(/gi, label: "tempdir" },
    { re: /\bfixtures?\//gi, label: "fixtures/" }
  ],
  longTestName: /\b(?:it|test|describe)\s*\(\s*['"`][^'"`]{24,}['"`]/g,
  longTestNameLabel: "it(",
  commentLine: /(^|\n)\s*(\/\/|\/\*|#)/g,
  commentLabel: "//"
};
var TEST_VOCABULARIES = {
  go: GO_VOCAB,
  python: PYTHON_VOCAB,
  javascript: JS_VOCAB,
  rust: RUST_VOCAB,
  "generic-superset": GENERIC_VOCAB
};
var CONTENT_CLASSIFIERS = {
  assertCall: /\bassert(?:\.[A-Za-z]+)?\s*\(/g,
  expectCall: /\bexpect\s*\(/g,
  shouldMember: /\bshould\./g,
  chainedMatcher: /\.(?:toBe|toEqual|toStrictEqual|toThrow|toBeTruthy|toBeFalsy|toMatch|toContain|rejects|resolves)\s*\(/g,
  rejectsResolves: /\b(rejects|resolves)\b/g,
  tryBlock: /\btry\s*\{/g,
  throwMatcher: /\btoThrow|throws\b/g,
  catchClause: /\bcatch\s*\(/g,
  parameterized: /\b(?:it|test)\.each\b|\b(?:describe|it|test)\s*\(\s*`/g,
  commentLine: /(^|\n)\s*(\/\/|\/\*|#)/g,
  longTestName: /\b(?:it|test|describe)\s*\(\s*['"`][^'"`]{24,}['"`]/g,
  spyMockCall: /\b(jest|sinon)\.(fn|spyOn|mock)\b|vi\.(fn|spyOn|mock)|\.mockImplementation|nock\(/g
};
var MOCK_LIB_PREFIXES = ["jest", "vitest", "mocha", "chai", "sinon", "@sinonjs", "testdouble", "nock", "msw", "@testing-library", "ava", "tap", "node:test", "github.com/stretchr/testify/mock", "go.uber.org/mock", "github.com/golang/mock"];
var TEST_FRAMEWORK_PREFIXES = ["testing", "github.com/stretchr/testify", "pytest", "unittest", "mock", "coverage", "vitest", "jest", "mocha", "chai", "sinon", "@testing-library", "ava", "tap", "node:test", "node:assert", "assert"];
var NODE_BUILTINS = /* @__PURE__ */ new Set([
  "assert",
  "buffer",
  "child_process",
  "cluster",
  "console",
  "constants",
  "crypto",
  "dgram",
  "dns",
  "domain",
  "events",
  "fs",
  "http",
  "http2",
  "https",
  "inspector",
  "net",
  "os",
  "path",
  "perf_hooks",
  "process",
  "punycode",
  "querystring",
  "readline",
  "repl",
  "stream",
  "string_decoder",
  "timers",
  "tls",
  "trace_events",
  "tty",
  "url",
  "util",
  "v8",
  "vm",
  "wasi",
  "worker_threads",
  "zlib"
]);
var PY_STDLIB = /* @__PURE__ */ new Set([
  "os",
  "sys",
  "io",
  "re",
  "json",
  "time",
  "datetime",
  "pathlib",
  "tempfile",
  "shutil",
  "subprocess",
  "typing",
  "unittest",
  "collections",
  "functools",
  "itertools",
  "math",
  "random",
  "logging",
  "copy",
  "types",
  "abc",
  "dataclasses",
  "enum",
  "warnings",
  "threading",
  "contextlib",
  "inspect",
  "hashlib",
  "base64",
  "csv",
  "pickle",
  "socket",
  "struct",
  "textwrap",
  "traceback",
  "uuid",
  "argparse",
  "glob",
  "fnmatch",
  "stat",
  "errno",
  "signal"
]);
function vocabularyFor(language) {
  const lang = String(language ?? "").toLowerCase();
  for (const [id, vocab] of Object.entries(TEST_VOCABULARIES)) {
    if (id === "generic-superset") continue;
    if (vocab.languages.includes(lang)) return { id, vocabulary: vocab, fallback: false };
  }
  return { id: GENERIC_VOCAB.id, vocabulary: GENERIC_VOCAB, fallback: true };
}
function isRelativeImport(spec) {
  return spec.startsWith(".") || spec.startsWith("/");
}
function firstSegment(spec) {
  const cleaned = spec.replace(/^@/, "");
  return cleaned.split("/")[0] ?? "";
}
function isInfrastructureImport(language, spec) {
  if (!spec) return true;
  const lang = String(language ?? "").toLowerCase();
  if (TEST_FRAMEWORK_PREFIXES.some((prefix) => spec === prefix || spec.startsWith(prefix + "/"))) return true;
  if (lang === "go") {
    return !firstSegment(spec).includes(".");
  }
  if (lang === "javascript" || lang === "typescript" || lang === "jsx" || lang === "tsx") {
    if (spec.startsWith("node:")) return true;
    return !isRelativeImport(spec) && NODE_BUILTINS.has(firstSegment(spec));
  }
  if (lang === "python" || lang === "py") {
    return PY_STDLIB.has(firstSegment(spec));
  }
  return false;
}
function countPatterns(content, patterns) {
  const matched = [];
  let total = 0;
  for (const p of patterns) {
    const count = (content.match(p.re) || []).length;
    if (count > 0) {
      matched.push({ label: p.label, count });
      total += count;
    }
  }
  matched.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { total, matched };
}
function observedAnchorFor(matched) {
  if (matched.length === 0) return null;
  return matched.slice(0, 2).map((m) => `${m.label} \xD7 ${m.count}`).join(", ");
}
function measureTestContent(input) {
  const { id: vocabId, vocabulary, fallback } = vocabularyFor(input.language);
  const language = String(input.language ?? "").toLowerCase();
  const c = input.content;
  const imports = input.imports ?? [];
  const issues = [];
  const strengths = [];
  const unsupported = [];
  const dims = {
    assertions: { ...UNKNOWN },
    mocking: { ...UNKNOWN },
    error_handling: { ...UNKNOWN },
    parameterization: { ...UNKNOWN },
    docs: { ...UNKNOWN },
    fixtures: { ...UNKNOWN }
  };
  const asserts = countPatterns(c, vocabulary.assertions);
  dims.assertions = dim({
    supported: true,
    evidenceStrength: clamp01(asserts.total / 6),
    penaltyPotential: asserts.total === 0 ? 1 : clamp01(1 - asserts.total / 6),
    observedAnchor: observedAnchorFor(asserts.matched),
    confidence: 0.85
  });
  if (asserts.total === 0) issues.push({ category: "no_assertion_evidence", description: `no ${vocabId} assertion statement observed` });
  else strengths.push(`${asserts.total} assertion site(s): ${observedAnchorFor(asserts.matched)}`);
  const err = countPatterns(c, vocabulary.errorPaths);
  dims.error_handling = dim({
    supported: true,
    evidenceStrength: clamp01(err.total / 3),
    penaltyPotential: err.total === 0 ? 1 : clamp01(1 - err.total / 3),
    observedAnchor: observedAnchorFor(err.matched),
    confidence: 0.8
  });
  if (err.total === 0) issues.push({ category: "no_error_path_evidence", description: `no ${vocabId} error-path evidence observed` });
  else strengths.push(`${err.total} error-path site(s): ${observedAnchorFor(err.matched)}`);
  if (vocabulary.parameterization.length === 0) {
    unsupported.push("parameterization");
    dims.parameterization = { ...UNKNOWN };
  } else {
    const param = countPatterns(c, vocabulary.parameterization);
    dims.parameterization = dim({
      supported: true,
      evidenceStrength: clamp01(param.total / 3),
      penaltyPotential: 0,
      // absence is not penalized heavily
      observedAnchor: observedAnchorFor(param.matched),
      confidence: 0.75
    });
    if (param.total > 0) strengths.push(`parameterized cases: ${observedAnchorFor(param.matched)}`);
  }
  const comments = (c.match(vocabulary.commentLine) || []).length;
  const longNames = (c.match(vocabulary.longTestName) || []).length;
  const docsTotal = comments + longNames;
  dims.docs = dim({
    supported: true,
    evidenceStrength: clamp01(docsTotal / 6),
    penaltyPotential: clamp01(1 - docsTotal / 6),
    observedAnchor: observedAnchorFor([
      ...comments > 0 ? [{ label: vocabulary.commentLabel, count: comments }] : [],
      ...longNames > 0 ? [{ label: vocabulary.longTestNameLabel, count: longNames }] : []
    ]),
    confidence: 0.7
  });
  const fixtureHits = countPatterns(c, vocabulary.fixtures);
  const fixtureImports = imports.filter((spec) => spec.length > 0 && !isRelativeImport(spec) ? !isInfrastructureImport(language, spec) : false);
  const localFixtureImports = imports.filter((spec) => spec.length > 0 && isRelativeImport(spec));
  const fixtureEvidence = fixtureHits.total + fixtureImports.length + localFixtureImports.length;
  const fixturesAnchor = observedAnchorFor(fixtureHits.matched) ?? (localFixtureImports.length > 0 ? `import: ${localFixtureImports[0]}` : null);
  dims.fixtures = dim({
    supported: true,
    evidenceStrength: clamp01(fixtureEvidence / 3),
    observedAnchor: fixturesAnchor,
    confidence: fixtureHits.total > 0 || localFixtureImports.length > 0 ? 0.8 : 0.5
  });
  if (fixtureHits.total > 0) strengths.push(`fixture setup: ${observedAnchorFor(fixtureHits.matched)}`);
  else if (localFixtureImports.length > 0) strengths.push(`local fixture module(s): ${localFixtureImports[0]}`);
  const spyHits = (c.match(CONTENT_CLASSIFIERS.spyMockCall) || []).length;
  const mockImports = imports.filter((spec) => MOCK_LIB_PREFIXES.some((prefix) => spec === prefix || spec.startsWith(prefix + "/")));
  if (mockImports.length > 0 || spyHits > 0) {
    dims.mocking = dim({
      supported: true,
      evidenceStrength: clamp01((mockImports.length > 0 ? 0.5 : 0) + Math.min(spyHits, 4) / 8),
      penaltyPotential: 0,
      observedAnchor: mockImports.length > 0 ? `mock-library import: ${mockImports[0]}` : "spy/mock call site",
      confidence: 0.8
    });
    strengths.push("mocking evidence present");
  } else {
    dims.mocking = dim({ supported: true, evidenceStrength: 0, penaltyPotential: 0, confidence: 0.6 });
  }
  const dimObjs = Object.keys(dims).map((id) => ({ id, ...dims[id] })).sort((a, b) => a.id.localeCompare(b.id));
  for (const d of dimObjs) if (!d.supported && !unsupported.includes(d.id)) unsupported.push(d.id);
  return {
    relativePath: input.relativePath,
    language: language || "unknown",
    vocabulary: vocabId,
    vocabularyFallback: fallback,
    dimensions: dimObjs,
    unsupported: unsupported.sort(),
    issues,
    strengths
  };
}
function overallScore(dimensions) {
  const measured = dimensions.filter((d) => d.supported && d.evidenceStrength !== null);
  if (measured.length === 0) return null;
  let sum = 0;
  let w = 0;
  for (const d of measured) {
    const conf = d.confidence ?? 0.5;
    const penalty = clamp01(d.penaltyPotential ?? 0);
    sum += conf * clamp01((d.evidenceStrength ?? 0) * (1 - 0.5 * penalty));
    w += conf;
  }
  return w > 0 ? sum / w : null;
}
function aggregateQuality(files) {
  const overalls = files.map((f) => overallScore(f.dimensions)).filter((x) => x !== null);
  const perDim = {};
  for (const id of ["assertions", "mocking", "error_handling", "parameterization", "docs", "fixtures"]) {
    const vals = files.flatMap((f) => f.dimensions.filter((d) => d.id === id && d.evidenceStrength !== null).map((d) => d.evidenceStrength));
    perDim[id] = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }
  return { mean: overalls.length > 0 ? overalls.reduce((a, b) => a + b, 0) / overalls.length : null, perDimension: perDim };
}
async function testQuality(projectId, options = {}) {
  const maxFiles = options.maxFiles ?? 50;
  const maxBytes = options.maxBytes ?? 64 * 1024;
  const scope = testFileScope(options.filePath);
  const scopeSql = scope.sql;
  const scopeParams = scope.params;
  const normalizedScope = options.filePath ? normalizeScopePath(options.filePath) || null : null;
  const raw = await BrainDatabase.getRawInstance(projectId);
  const codeClause = codeTestClause("");
  const files = raw.prepare(
    "SELECT id, relative_path AS rel, path, language, COALESCE(line_count,0) AS lines FROM brain_file WHERE project_id = ? AND COALESCE(is_test_file,0) = 1" + scopeSql + codeClause.sql + " ORDER BY relative_path"
  ).all(projectId, ...scopeParams, ...codeClause.params);
  const flaggedFiles = raw.prepare(
    "SELECT COUNT(*) c FROM brain_file WHERE project_id = ? AND COALESCE(is_test_file,0) = 1" + scopeSql
  ).get(projectId, ...scopeParams).c;
  const nonCodeTestFiles = Math.max(0, flaggedFiles - files.length);
  const importRows = raw.prepare(
    "SELECT f.id AS fileId, COALESCE(i.import_path, '') AS target FROM brain_file f JOIN brain_import i ON i.file_id = f.id AND i.project_id = f.project_id WHERE f.project_id = ? AND COALESCE(f.is_test_file,0) = 1" + scopeSql + codeClause.sql
  ).all(projectId, ...scopeParams, ...codeClause.params);
  const fileImports = /* @__PURE__ */ new Map();
  for (const r of importRows) {
    if (!r.target) continue;
    const arr = fileImports.get(r.fileId) ?? [];
    arr.push(r.target);
    fileImports.set(r.fileId, arr);
  }
  const report = [];
  let analyzed = 0;
  const vocabularyCoverage = /* @__PURE__ */ new Map();
  const fallbackLanguages = /* @__PURE__ */ new Map();
  for (const f of files) {
    const imports = fileImports.get(f.id) ?? [];
    let content = null;
    if (analyzed < maxFiles) {
      analyzed++;
      try {
        const buf = await readFile(f.path);
        content = buf.subarray(0, maxBytes).toString("utf8");
      } catch {
        content = null;
      }
    }
    if (content !== null) {
      const measurement = measureTestContent({ relativePath: f.rel, language: f.language, content, imports });
      vocabularyCoverage.set(measurement.vocabulary, (vocabularyCoverage.get(measurement.vocabulary) ?? 0) + 1);
      if (measurement.vocabularyFallback) {
        const lang = measurement.language;
        fallbackLanguages.set(lang, (fallbackLanguages.get(lang) ?? 0) + 1);
      }
      report.push({
        relativePath: f.rel,
        overall: overallScore(measurement.dimensions),
        dimensions: measurement.dimensions,
        unsupported: measurement.unsupported,
        issues: measurement.issues,
        strengths: [...measurement.strengths, `vocabulary: ${measurement.vocabulary}`]
      });
    } else {
      const language = String(f.language ?? "");
      const fixtureImports = imports.filter((spec) => spec.length > 0 && !isRelativeImport(spec) ? !isInfrastructureImport(language, spec) : false);
      const mockImports = imports.filter((spec) => MOCK_LIB_PREFIXES.some((prefix) => spec === prefix || spec.startsWith(prefix + "/")));
      const dims = {
        assertions: { ...UNKNOWN },
        mocking: mockImports.length > 0 ? dim({ supported: true, evidenceStrength: 0.5, penaltyPotential: 0, observedAnchor: `mock-library import: ${mockImports[0]}`, confidence: 0.8 }) : { ...UNKNOWN },
        error_handling: { ...UNKNOWN },
        parameterization: { ...UNKNOWN },
        docs: { ...UNKNOWN },
        fixtures: dim({ supported: true, evidenceStrength: clamp01(fixtureImports.length / 3), observedAnchor: fixtureImports[0] ?? null, confidence: fixtureImports.length > 0 ? 0.8 : 0.5 })
      };
      const dimObjs = Object.keys(dims).map((id) => ({ id, ...dims[id] })).sort((a, b) => a.id.localeCompare(b.id));
      report.push({
        relativePath: f.rel,
        overall: overallScore(dimObjs),
        dimensions: dimObjs,
        unsupported: ["assertions", "error_handling", "parameterization", "docs"],
        issues: [],
        strengths: []
      });
    }
  }
  const aggregate = aggregateQuality(report);
  const unsupportedCount = report.reduce((n, r) => n + r.unsupported.length, 0);
  const vocabularyUnknowns = [...vocabularyCoverage.entries()].map(([vocab, count]) => `language-vocabulary: ${vocab} (${count} file(s))`);
  for (const [lang, count] of fallbackLanguages.entries()) {
    vocabularyUnknowns.push(`language-vocabulary-fallback: ${lang || "unknown"} has no registered vocabulary \u2014 measured with the generic superset (${count} file(s)); its assertion idioms may be under-counted`);
  }
  return {
    files: report,
    aggregate,
    provenance: makeProvenance({
      evidenceClass: "static_finding",
      engine: "test-quality@intelligence",
      engineVersion: "m10.03",
      projectId,
      source: "brain_file+brain_import+bounded-source-content",
      limitations: [
        "Content heuristics do not measure runtime assertion effectiveness, branch coverage, mutation score, or flakiness.",
        "Each file is measured with its language's vocabulary; observedAnchor names the observed token, never a hard-coded construct."
      ],
      sampled: files.length > maxFiles,
      unknowns: [
        ...report.flatMap((file) => file.unsupported).filter((value, index, values) => values.indexOf(value) === index),
        ...vocabularyUnknowns,
        ...nonCodeTestFiles > 0 ? [nonCodeUnknown(nonCodeTestFiles)] : [],
        ...files.length === 0 ? [noEvidenceUnknown()] : []
      ]
    }),
    summary: {
      filesWithContent: report.filter((r) => r.dimensions.some((d) => d.supported)).length,
      filesUnknown: report.filter((r) => r.overall === null).length,
      unsupportedDimensionCount: unsupportedCount,
      returned: report.length,
      totalFiles: files.length,
      truncated: files.length > maxFiles,
      // ANLZ-003: the scope must be ECHOED. Without it a scoped call that
      // matched nothing is indistinguishable from a project with no tests.
      // Normalization uses the SHARED helper rather than a second copy of the
      // trailing-slash rule, and the value is null for an unscoped call, so the
      // field is always present and its absence never has to be inferred.
      scope: normalizedScope,
      scopeEmpty: normalizedScope !== null && files.length === 0
    }
  };
}

// src/intelligence/analysis/project-stats.ts
var ENGINE3 = "project-stats@intelligence";
var ENGINE_VERSION3 = "m10.05";
var COUPLING_RELATIONSHIP_TYPES = [
  "calls",
  "instantiates",
  "references",
  "uses",
  "imports",
  "extends",
  "implements",
  // EXTENDED 2026-10-18 (canonical vocabulary). These are real couplings and leaving them out
  // UNDER-reports the metric with no disclosure: `renders` is a component-to-component dependency,
  // `mixes_in` composes a supertype, `decorates` is a dependency on the decorator, and `part_of` is
  // a compilation-unit inclusion (module-level coupling, like imports). The two copies of this
  // constant are a known duplication; both are updated here and in the same words.
  "renders",
  "decorates",
  "mixes_in",
  "part_of"
];
var UNKNOWN2 = "unknown";
async function getProjectStats(projectId) {
  const raw = await BrainDatabase.getRawInstance(projectId);
  const placeholders2 = COUPLING_RELATIONSHIP_TYPES.map(() => "?").join(",");
  const row = raw.prepare(
    `
    SELECT
      (SELECT COUNT(*) FROM brain_file WHERE project_id = ?) AS files,
      (SELECT COALESCE(SUM(line_count), 0) FROM brain_file WHERE project_id = ?) AS linesOfCode,
      (SELECT COALESCE(AVG(size_bytes), 0) FROM brain_file WHERE project_id = ?) AS avgFileSize,
      (SELECT COUNT(*) FROM brain_symbol WHERE project_id = ?) AS symbols,
      (SELECT COALESCE(AVG(complexity), 0) FROM brain_symbol WHERE project_id = ?) AS avgComplexity,
      (SELECT COUNT(*) FROM brain_relationship WHERE project_id = ?) AS relationships,
      (SELECT COUNT(*) FROM brain_file WHERE project_id = ? AND COALESCE(is_test_file,0) = 1) AS testFiles,
      -- \u2500\u2500 W16: "NOT A TEST" IS NOT "PRODUCTION" \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      --
      -- This counted every file that is not flagged as a test, so this repository's
      -- MEASUREMENT SCAFFOLDING was published as product code: 4,649 of the 5,880 indexed
      -- TypeScript files live under script/ and 863 under validation/, and the tool
      -- called all of them production. Every "top call target", "orphan" and "complexity
      -- hotspot" list inherits that and becomes dominated by the harness.
      --
      -- productionFiles keeps its definition (not-a-test) so no existing reader changes
      -- meaning, and the distinction is published BESIDE it: a file whose path segment is
      -- script/, script*/ , validation/ or validation*/ is tooling. Both numbers are given,
      -- so a reader can see the ratio that the single number hid.
      (SELECT COUNT(*) FROM brain_file WHERE project_id = ? AND COALESCE(is_test_file,0) = 0) AS productionFiles,
      (SELECT COUNT(*) FROM brain_file f WHERE f.project_id = ? AND COALESCE(f.is_test_file,0) = 0
         AND (
           LOWER(f.relative_path) LIKE 'script/%' OR LOWER(f.relative_path) LIKE 'scripts/%'
           OR LOWER(f.relative_path) LIKE '%/script/%' OR LOWER(f.relative_path) LIKE '%/scripts/%'
           OR LOWER(f.relative_path) LIKE 'validation/%' OR LOWER(f.relative_path) LIKE '%/validation/%'
           OR LOWER(f.relative_path) LIKE 'test/%' OR LOWER(f.relative_path) LIKE '%/test/%'
         )
      ) AS toolingFiles,
      (SELECT COUNT(*) FROM brain_symbol WHERE project_id = ? AND complexity IS NOT NULL) AS symbolsWithComplexity,
      (SELECT COUNT(*) FROM brain_relationship WHERE project_id = ? AND relationship_type IN (${placeholders2})) AS callEdges
  `
  ).get(
    projectId,
    // files
    projectId,
    // linesOfCode
    projectId,
    // avgFileSize
    projectId,
    // symbols
    projectId,
    // avgComplexity
    projectId,
    // relationships
    projectId,
    // testFiles
    projectId,
    // productionFiles
    projectId,
    // toolingFiles  <- W16
    projectId,
    // symbolsWithComplexity
    projectId,
    ...COUPLING_RELATIONSHIP_TYPES
  );
  const languages = raw.prepare(
    `SELECT COALESCE(NULLIF(LOWER(f.language), ''), '${UNKNOWN2}') AS language,
                COUNT(f.id) AS files,
                COALESCE(SUM(f.line_count), 0) AS linesOfCode,
                COALESCE(SUM(s.sym_count), 0) AS symbols
         FROM brain_file f
         LEFT JOIN (
           SELECT file_id, project_id, COUNT(*) AS sym_count
           FROM brain_symbol
           WHERE project_id = ?
           GROUP BY file_id, project_id
         ) s ON s.file_id = f.id AND s.project_id = f.project_id
         WHERE f.project_id = ?
         GROUP BY language
         ORDER BY files DESC, language ASC`
  ).all(projectId, projectId).map((l) => ({ ...l, files: Number(l.files), linesOfCode: Number(l.linesOfCode), symbols: Number(l.symbols) }));
  return {
    files: Number(row.files ?? 0),
    linesOfCode: Number(row.linesOfCode ?? 0),
    avgFileSize: Number(row.avgFileSize ?? 0),
    // The unit the column is measured in. `size_bytes` is bytes; the field was
    // published as a bare "avgFileSize" with no unit anywhere in the payload.
    avgFileSizeUnit: "bytes",
    symbols: Number(row.symbols ?? 0),
    // How many symbols actually carry a complexity measurement. `avgComplexity`
    // is a SQLite AVG, which SKIPS nulls — so its denominator is this number,
    // not `symbols`, and the two differ the moment any symbol is unmeasured.
    symbolsWithComplexity: Number(row.symbolsWithComplexity ?? 0),
    avgComplexity: Number(row.avgComplexity ?? 0),
    relationships: Number(row.relationships ?? 0),
    callEdges: Number(row.callEdges ?? 0),
    couplingRelationshipTypes: [...COUPLING_RELATIONSHIP_TYPES],
    testFiles: Number(row.testFiles ?? 0),
    productionFiles: Number(row.productionFiles ?? 0),
    // W16: the part of `productionFiles` that is measurement/verification scaffolding
    // (`script/`, `validation/`, `test/`) rather than shipped code. Published as its own
    // field because a single "not a test" count made a 93.7%-scaffolding corpus look like
    // product source, and every ranking downstream inherited it.
    toolingFiles: Number(row.toolingFiles ?? 0),
    productionCodeFiles: Number(row.productionFiles ?? 0) - Number(row.toolingFiles ?? 0),
    languages,
    projectId,
    provenance: makeProvenance({
      evidenceClass: "indexed",
      engine: ENGINE3,
      engineVersion: ENGINE_VERSION3,
      projectId,
      source: "brain_file+brain_symbol+brain_relationship",
      limitations: [
        "Aggregates are over indexed rows only; unindexed sources are not counted.",
        // W25: this string said "non-blank lines, not physical lines" and the
        // STORE contradicted it. Measured twice, on five files this lane never
        // edited, `line_count` equals the physical count and not the non-blank
        // one: engine.ts 3,040 vs 2,870 non-blank, doctor.ts 806 vs 768,
        // brain/semantic/engine.ts 592 vs 551, edit-engine.ts 2,741 vs 2,627,
        // verify-engine.ts 132 vs 106. Both reads returned identical values.
        // So the CODE's honesty string was the false side; it is corrected to
        // the measurement (the ledger W1 fix made the column a physical count).
        "linesOfCode sums brain_file.line_count, which is the file's PHYSICAL line count \u2014 every line on disk, blank and comment lines included.",
        `avgComplexity is averaged over the ${Number(row.symbolsWithComplexity ?? 0)} symbols that carry a complexity measurement, not over all ${Number(row.symbols ?? 0)} symbols.`,
        "A test file is one brain_file.is_test_file=1, set by src/ast/test-classification.ts; a project whose tests are not recognisable counts as having none."
      ]
    })
  };
}

// src/intelligence/analysis/complexity.ts
var ENGINE4 = "complexity@intelligence";
var ENGINE_VERSION4 = "m10.04";
var SQL_PLACEHOLDER_CEILING = 32766;
function batchedIn(ids, perBatch, combine, identity, placeholdersPerId = 1, reservedPlaceholders = 0) {
  if (ids.length === 0) return identity;
  const budget = SQL_PLACEHOLDER_CEILING - reservedPlaceholders;
  const perChunk = Math.max(1, Math.floor(budget / placeholdersPerId));
  let acc = identity;
  for (let i = 0; i < ids.length; i += perChunk) {
    const chunk2 = ids.slice(i, i + perChunk);
    acc = combine(acc, perBatch(chunk2));
  }
  return acc;
}
var metric = (value) => ({ value, available: value !== null });
function escapeLike2(value) {
  let out = "";
  for (const ch of value) out += ch === "\\" || ch === "%" || ch === "_" ? "\\" + ch : ch;
  return out;
}
function stripTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}
var COUPLING_RELATIONSHIP_TYPES2 = [
  "calls",
  "instantiates",
  "references",
  "uses",
  "imports",
  "extends",
  "implements",
  // EXTENDED 2026-10-18 (canonical vocabulary). These are real couplings and leaving them out
  // UNDER-reports the metric with no disclosure: `renders` is a component-to-component dependency,
  // `mixes_in` composes a supertype, `decorates` is a dependency on the decorator, and `part_of` is
  // a compilation-unit inclusion (module-level coupling, like imports). The two copies of this
  // constant are a known duplication; both are updated here and in the same words.
  "renders",
  "decorates",
  "mixes_in",
  "part_of"
];
var couplingClause = () => "relationship_type IN (" + COUPLING_RELATIONSHIP_TYPES2.map(() => "?").join(",") + ")";
function maintainabilityIndex(cyclomaticAvg, loc) {
  if (cyclomaticAvg === null || loc === null || loc <= 0) return null;
  const raw = 171 - 5.2 * Math.log(cyclomaticAvg + 1) - 16.2 * Math.log(loc + 1);
  if (raw < 0) return null;
  return Math.round(raw * 100) / 100;
}
async function analyzeComplexity(projectId, options = {}) {
  const raw = await BrainDatabase.getRawInstance(projectId);
  const scope = options.scope ?? "project";
  const target = options.target ?? "entire project";
  const base = "SELECT s.id, s.name, s.symbol_type AS symbolType, COALESCE(s.complexity,0) AS complexity, COALESCE(s.line_start,0) AS line, COALESCE(s.line_end,0) AS lineEnd, f.relative_path AS file, f.id AS fileId FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ?";
  if (scope === "project") {
    const agg = raw.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(COALESCE(complexity,0)),0) AS total FROM brain_symbol WHERE project_id = ?").get(projectId);
    const symbolCount2 = Number(agg.n);
    const totalCyclomatic2 = Number(agg.total);
    const topRows = raw.prepare(
      base + " ORDER BY COALESCE(s.complexity,0) DESC, s.name ASC, s.id ASC LIMIT 20"
    ).all(projectId);
    const locRow = raw.prepare("SELECT COALESCE(SUM(line_count),0) AS lc, COUNT(*) AS fc FROM brain_file WHERE project_id = ?").get(projectId);
    const loc2 = Number(locRow.lc);
    const filesInScope2 = Number(locRow.fc);
    const couplingRow = raw.prepare("SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ? AND " + couplingClause()).get(projectId, ...COUPLING_RELATIONSHIP_TYPES2);
    const couplingEdges2 = Number(couplingRow.c);
    const cyclomaticAvg2 = symbolCount2 > 0 ? Math.round(totalCyclomatic2 / symbolCount2 * 100) / 100 : null;
    const maintainability2 = maintainabilityIndex(cyclomaticAvg2, symbolCount2 > 0 ? loc2 : null);
    return {
      target,
      scope,
      metrics: {
        cyclomaticAvg: metric(cyclomaticAvg2),
        cyclomaticTotal: metric(symbolCount2 > 0 ? totalCyclomatic2 : null),
        linesOfCode: metric(loc2),
        couplingEdges: metric(couplingEdges2),
        maintainability: metric(maintainability2),
        depthOfInheritance: metric(null)
        // not computed yet — never fabricated
      },
      breakdown: topRows.map((s) => ({ name: s.name, type: s.symbolType, complexity: s.complexity, file: s.file, line: s.line })),
      symbolCount: symbolCount2,
      // The breakdown is a page: at most the 20 highest-complexity symbols. Both
      // numbers are published so a 20-row list for a 206-symbol scope is never
      // read as the whole set.
      breakdownReturned: topRows.length,
      breakdownTruncated: symbolCount2 > topRows.length,
      filesInScope: filesInScope2,
      // Project-wide: the two counts are the same question here.
      filesMatchingScope: filesInScope2,
      couplingRelationshipTypes: [...COUPLING_RELATIONSHIP_TYPES2],
      provenance: makeProvenance({ evidenceClass: "indexed", engine: ENGINE4, engineVersion: ENGINE_VERSION4, projectId, source: "brain_symbol+brain_file+brain_relationship", limitations: ["depthOfInheritance unavailable; cyclomatics use indexed heuristics not dynamic dispatch.", "breakdown carries at most the 20 highest-complexity symbols; breakdownReturned/breakdownTruncated state what was cut."] })
    };
  }
  let symbols;
  let scopeMatch;
  if (scope === "function") {
    if (!options.target) throw new Error("Function name required for function scope");
    symbols = raw.prepare(base + " AND s.name = ? LIMIT 50").all(projectId, options.target);
  } else if (scope === "class") {
    if (!options.target) throw new Error("Class name required for class scope");
    symbols = raw.prepare(base + " AND s.name = ? AND s.symbol_type = 'class' LIMIT 50").all(projectId, options.target);
  } else if (scope === "file") {
    if (!options.target) throw new Error("File path required for file scope");
    const wanted = stripTrailingSlashes(options.target);
    symbols = raw.prepare(base + " AND f.relative_path = ?").all(projectId, wanted);
    scopeMatch = "exact-file";
    if (symbols.length === 0) {
      symbols = raw.prepare(base + " AND f.relative_path LIKE ? ESCAPE '\\'").all(projectId, escapeLike2(wanted) + "/%");
      scopeMatch = "directory-prefix";
    }
    if (symbols.length === 0) {
      throw new Error(
        `complexity: no indexed file matches "${options.target}" \u2014 pass a project-relative file path (e.g. src/core/engine.ts) or a directory prefix (e.g. src/core). A symbol NAME is not a scope for this mode; use bb_analyze mode=callers target="${options.target}" instead.`
      );
    }
  } else {
    symbols = raw.prepare(base).all(projectId);
  }
  const symbolCount = symbols.length;
  let filesMatchingScope = 0;
  if (scope === "file" && options.target) {
    const clean = normalizeScopePath(options.target);
    const exact = raw.prepare(base + " AND f.relative_path = ?").all(projectId, clean);
    if (exact.length > 0) {
      filesMatchingScope = new Set(exact.map((r) => r.fileId)).size;
    } else {
      filesMatchingScope = Number(
        raw.prepare("SELECT COUNT(*) c FROM brain_file f WHERE f.project_id = ? AND f.relative_path LIKE ? ESCAPE '\\'").get(projectId, escapeLike2(clean) + "/%").c ?? 0
      );
    }
  }
  let filesInScope = 0;
  let totalCyclomatic = 0;
  const breakdown = [];
  for (const sym of symbols) {
    totalCyclomatic += sym.complexity;
    breakdown.push({ name: sym.name, type: sym.symbolType, complexity: sym.complexity, file: sym.file, line: sym.line });
  }
  breakdown.sort((a, b) => b.complexity - a.complexity);
  const cyclomaticAvg = symbolCount > 0 ? Math.round(totalCyclomatic / symbolCount * 100) / 100 : null;
  let loc = null;
  if (scope === "function" || scope === "class") {
    loc = symbols.reduce((sum, s) => sum + (s.lineEnd >= s.line ? s.lineEnd - s.line + 1 : 0), 0);
  } else if (scope === "file" && symbols.length > 0) {
    const fileIds = [...new Set(symbols.map((s) => s.fileId))];
    const row = batchedIn(
      fileIds,
      (chunk2) => raw.prepare("SELECT COALESCE(SUM(line_count),0) AS lc, COUNT(*) AS fc FROM brain_file WHERE id IN (" + chunk2.map(() => "?").join(",") + ")").get(...chunk2),
      (acc, next) => ({ lc: acc.lc + next.lc, fc: acc.fc + next.fc }),
      { lc: 0, fc: 0 },
      1,
      0
    );
    loc = row.lc;
    filesInScope = row.fc;
  }
  let couplingEdges = null;
  if (symbols.length > 0) {
    const ids = symbols.map((s) => s.id);
    couplingEdges = batchedIn(
      ids,
      (chunk2) => {
        const placeholders2 = chunk2.map(() => "?").join(",");
        const row = raw.prepare(
          "SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ? AND " + couplingClause() + " AND (source_symbol_id IN (" + placeholders2 + ") OR target_symbol_id IN (" + placeholders2 + "))"
        ).get(projectId, ...COUPLING_RELATIONSHIP_TYPES2, ...chunk2, ...chunk2);
        return Number(row.c);
      },
      (acc, next) => acc + next,
      0,
      // Each id is bound on BOTH sides of the OR.
      2,
      1 + COUPLING_RELATIONSHIP_TYPES2.length
    );
  } else {
    couplingEdges = null;
  }
  const maintainability = symbolCount > 0 ? maintainabilityIndex(cyclomaticAvg, loc) : null;
  return {
    target,
    scope,
    metrics: {
      cyclomaticAvg: metric(cyclomaticAvg),
      cyclomaticTotal: metric(symbolCount > 0 ? totalCyclomatic : null),
      linesOfCode: metric(loc),
      couplingEdges: metric(couplingEdges),
      maintainability: metric(maintainability),
      depthOfInheritance: metric(null)
      // not computed yet — never fabricated
    },
    breakdown: breakdown.slice(0, 20),
    symbolCount,
    // The breakdown is a page: at most the 20 highest-complexity symbols. Both
    // numbers are published so a short list is never read as the whole set.
    breakdownReturned: Math.min(breakdown.length, 20),
    breakdownTruncated: breakdown.length > 20,
    filesInScope,
    filesMatchingScope,
    scopeMatch,
    couplingRelationshipTypes: [...COUPLING_RELATIONSHIP_TYPES2],
    provenance: makeProvenance({ evidenceClass: "indexed", engine: ENGINE4, engineVersion: ENGINE_VERSION4, projectId, source: "brain_symbol+brain_file+brain_relationship", limitations: ["depthOfInheritance unavailable; cyclomatics use indexed heuristics not dynamic dispatch.", "breakdown carries at most 20 symbols; breakdownReturned/breakdownTruncated state what was cut."] })
  };
}

// src/mcp/tools/bb_analyze/handler.ts
var handler3 = async (args, { projectId }) => {
  const mode = String(args.mode ?? "");
  const allowed = /* @__PURE__ */ new Set(["mode", "target", "filePath", "limit", "includeTests", "maxDepth", "file"]);
  if (args.limit !== void 0 && !LIMIT_MODES.has(mode)) {
    return textResult(limitRefusal(mode), true);
  }
  if (args.limit !== void 0 && Number(args.limit) === 0) {
    return textResult("bb_analyze " + mode + ": limit must be at least 1 \u2014 limit 0 returns an empty result that is indistinguishable from a real answer", true);
  }
  if (args.limit !== void 0 && Number(args.limit) > LIMIT_RULES[mode].ceiling) {
    return textResult(limitCeilingRefusal(mode), true);
  }
  const MAX_TARGET_ECHO = 200;
  const unused = Object.keys(args).filter((key) => !allowed.has(key));
  if (unused.length) return textResult(`bb_analyze ${mode || "unknown"}: irrelevant options: ${unused.join(", ")}`, true);
  const target = args.target ? String(args.target) : "";
  const echo = (t) => t.length > MAX_TARGET_ECHO ? `${t.slice(0, MAX_TARGET_ECHO)}\u2026(+${t.length - MAX_TARGET_ECHO} more characters)` : t;
  const targetModes = TARGET_MODES;
  const fileModes = FILEPATH_MODES;
  if (args.target && !targetModes.has(mode)) return textResult(`bb_analyze ${mode}: irrelevant options: target`, true);
  if (args.filePath && !fileModes.has(mode)) return textResult(`bb_analyze ${mode}: irrelevant options: filePath`, true);
  if (args.includeTests !== void 0 && mode !== "dependencies") {
    return textResult(
      `bb_analyze ${mode}: includeTests does not apply to this mode \u2014 it restores test-file dependencies on mode "dependencies", which filters them by default and publishes how many it removed (testFilesExcluded). The test-intel modes are ABOUT test files and take filePath instead. Refusing it rather than ignoring it.`,
      true
    );
  }
  if (args.includeTests !== void 0 && typeof args.includeTests !== "boolean") {
    return textResult(`bb_analyze ${mode}: includeTests must be a boolean`, true);
  }
  if (args.maxDepth !== void 0 && !DEPTH_MODES.has(mode)) {
    return textResult(
      `bb_analyze ${mode}: maxDepth does not apply to this mode \u2014 the graph walk runs for callers, callees and trace only (mode impact publishes its own depthCap from the canonical impact walk). Refusing it rather than ignoring it.`,
      true
    );
  }
  if (args.maxDepth !== void 0) {
    const requested = Number(args.maxDepth);
    if (!Number.isInteger(requested) || requested < ANALYZE_MIN_DEPTH || requested > ANALYZE_MAX_DEPTH) {
      return textResult(depthRefusal(mode, args.maxDepth), true);
    }
  }
  const walkDepth = args.maxDepth !== void 0 ? Number(args.maxDepth) : ANALYZE_DEFAULT_MAX_DEPTH;
  if (args.file !== void 0 && !FILE_DISAMBIGUATION_MODES.has(mode)) {
    return textResult(
      `bb_analyze ${mode}: file does not apply to this mode \u2014 it disambiguates WHICH copy of a name to walk, on callers, callees and trace. Refusing it rather than ignoring it.`,
      true
    );
  }
  if (args.file !== void 0 && typeof args.file !== "string") {
    return textResult(`bb_analyze ${mode}: file must be a string (a project-relative or absolute path)`, true);
  }
  if (TARGET_REQUIRED_MODES.has(mode) && !target.trim())
    return textResult(`bb_analyze ${mode} requires a non-empty target`, true);
  const FRESHNESS_SAMPLE_CAP = 64;
  const raw = await BrainDatabase.getRawInstance(projectId);
  const withFreshness = async (data, rows, opts = {}) => {
    if (process.env.BB_TEST_HOOKS === "1" && process.env.BB_M35_SKIP_FRESHNESS === "1") return textResult(JSON.stringify(data, null, 2));
    let resolved = rows;
    let mode2 = "complete";
    const cap = opts.sample;
    if (cap && rows.length > cap) {
      const step = Math.ceil(rows.length / cap);
      resolved = rows.filter((_, i) => i % step === 0);
      mode2 = "sampled";
    }
    const detail = resolveRowsFreshnessDetailed(raw, projectId, resolved, { freshnessMode: mode2 });
    opts.onRows?.(detail.statuses);
    const text = JSON.stringify({ ...data, freshness: buildStalenessEnvelope(detail.summary, opts.scope ?? { kind: "dir" }) }, null, 2);
    return textResult(text);
  };
  let relMap = null;
  const relToFileId = () => {
    if (!relMap) {
      relMap = /* @__PURE__ */ new Map();
      for (const r of raw.prepare("SELECT id, relative_path FROM brain_file WHERE project_id = ?").all(projectId)) {
        relMap.set(r.relative_path, r.id);
      }
    }
    return relMap;
  };
  const statusFor = (statuses, rel) => {
    const fid = relToFileId().get(rel);
    return fid ? statuses.get(fid) ?? "missing" : "no-row";
  };
  const relIdsFor = (rels) => {
    const uniq = [...new Set(rels.filter(Boolean))];
    const map = /* @__PURE__ */ new Map();
    if (!uniq.length) return map;
    const rows = raw.prepare(
      `SELECT id, relative_path FROM brain_file WHERE project_id = ? AND relative_path IN (${uniq.map(() => "?").join(",")})`
    ).all(projectId, ...uniq);
    for (const r of rows) map.set(r.relative_path, r.id);
    return map;
  };
  if (mode === "callers" || mode === "callees" || mode === "trace") {
    let result;
    try {
      result = await graphTraversal(projectId, target, {
        direction: mode === "trace" ? "both" : mode,
        // ANLZ-002: declared, parameterised, and defaulted to the same value
        // bb_graph uses so the two doors agree on a default question.
        maxDepth: walkDepth,
        // The copy to walk, when the caller named one — the argument the
        // engine's own ambiguity remediation tells them to pass.
        ...args.file !== void 0 ? { rootFile: String(args.file) } : {},
        timeBudgetMs: ANALYZE_GRAPH_WALK_CEILING_MS
      });
    } catch {
      return withFreshness(
        {
          mode,
          target: echo(target),
          found: false,
          // The reason must name the ACTUAL cause. When a `file`
          // disambiguator was supplied and no copy of the name lives in it,
          // the symbol is not "absent from the index" — it is absent from
          // THAT FILE, and there may be hundreds of copies elsewhere. Telling
          // the caller to "check the spelling" of a name with 223 indexed
          // copies sends them to fix a non-problem.
          notFoundReason: args.file !== void 0 ? "absent-in-file" : "absent",
          reason: args.file !== void 0 ? `bb_analyze ${mode}: no copy of '${echo(target)}' is stored in the file '${echo(String(args.file))}' \u2014 so there is nothing to walk there. This is NOT "the symbol does not exist": the name may be indexed in other files. Re-ask without \`file\` to see which copy a gravity tie-break picks, or name a file the symbol is actually declared in (the ambiguity text lists them).` : `bb_analyze ${mode}: symbol '${echo(target)}' is not in the indexed graph \u2014 no caller or callee set exists for it (this is a declared absence, not an empty answer). Index the project (bb index), or check the spelling.`,
          root: null,
          rootCandidates: 0,
          // No root, so no step: null, not a guess.
          rootMatch: null,
          callers: [],
          callees: [],
          nodes: {},
          // The key set must not change with the result, or every consumer
          // has to branch on presence before it can read a field.
          summary: {
            totalCallers: 0,
            totalCallees: 0,
            maxDepthReached: 0,
            // ANLZ-002: the declared depth CAP is the depth that was ASKED
            // for, even when the walk never ran, so a not-found answer states
            // the same bound a found answer does. It used to be 0, which is
            // not a bound anyone requested — it read as "depth zero" rather
            // than "no walk happened at depth 3".
            maxDepth: walkDepth,
            crossLanguageEdges: 0,
            truncated: false,
            edgeLimit: 0,
            cappedQueries: 0,
            callersIfUncapped: null,
            calleesIfUncapped: null,
            totalsAreLowerBounds: false,
            dedupedAtToolLayer: { cascadeRepeatsCollapsed: 0, spellingVariantsCollapsed: 0 },
            // Declare the walk bound even for a declared absence, so the
            // not-found summary has the same bound fields as a found answer
            // (F-001). No walk ran, so the budget was not exhausted.
            timeBudgetMs: ANALYZE_GRAPH_WALK_CEILING_MS,
            timeBudgetExhausted: false
          },
          provenance: makeProvenance({
            evidenceClass: "unknown",
            engine: "graph@intelligence",
            engineVersion: "m10.02",
            projectId,
            source: "brain_symbol",
            limitations: ["The target does not exist in the index, so no relationship set was computed. Nothing is claimed about what depends on it."],
            unknowns: ["target-not-found"]
          })
        },
        [],
        { scope: { kind: "dir" } }
      );
    }
    const GRAPH_EDGE_PAGE = 25;
    const edgeLimit = args.limit != null ? Number(args.limit) : GRAPH_EDGE_PAGE;
    const fullCallers = result.callers ?? [];
    const fullCallees = result.callees ?? [];
    const trim = (e) => e?.metadata?.enrichment ? { ...e, metadata: { evidenceClass: e.metadata.evidenceClass } } : e;
    const pageCallers = fullCallers.slice(0, edgeLimit).map(trim);
    const pageCallees = fullCallees.slice(0, edgeLimit).map(trim);
    const allNodes = result.nodes ?? {};
    const nodeIds = /* @__PURE__ */ new Set([result.root?.id]);
    for (const e of [...pageCallers, ...pageCallees]) {
      if (e.from) nodeIds.add(e.from);
      if (e.to) nodeIds.add(e.to);
    }
    const nodes = [];
    for (const id of nodeIds) {
      const n = allNodes[id];
      if (n) nodes.push({ ...n });
    }
    for (const n of nodes) delete n.filePath;
    const rootNode = result.root ? { ...result.root } : null;
    if (rootNode) delete rootNode.filePath;
    const freshable = nodes.filter((n) => !n.isExternal);
    return withFreshness(
      {
        ...result,
        mode,
        target,
        found: true,
        root: rootNode ?? result.root,
        callers: pageCallers,
        callees: pageCallees,
        nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
        summary: {
          ...result.summary,
          // What was returned against what the traversal found.
          // `callersIfUncapped` / `calleesIfUncapped` above are the
          // traversal's own bounded count, so "showing 50 of 390" is a real
          // pair of numbers whenever a cap fired.
          returnedCallers: pageCallers.length,
          returnedCallees: pageCallees.length,
          pageEdgeLimit: edgeLimit,
          pageTruncated: pageCallers.length < fullCallers.length || pageCallees.length < fullCallees.length
        }
      },
      freshable.map((n) => ({ filePath: allNodes[n.id]?.filePath ?? n.file })),
      {
        onRows: (statuses) => {
          for (const n of freshable) n.stale = statuses.get(allNodes[n.id]?.filePath || n.file) !== "fresh";
        }
      }
    );
  }
  if (mode === "dependencies") {
    const rawScope = args.filePath ? String(args.filePath) : void 0;
    const scopePath = rawScope ? normalizeScopePath(rawScope) : null;
    const deps = await getFileDependencies(projectId, { filePath: scopePath ?? void 0, limit: Number(args.limit ?? 20), includeTests: args.includeTests === true });
    const rows = deps.flatMap((d) => [
      { fileId: d.fileId },
      // Neither list ships a file id any more — a file id is
      // `<40-hex project id>:<relative path>`, so it repeated the path it sat
      // next to (56,540 of 121,340 bytes on a 20-file page of this repo's own
      // src). The path is the locator; resolve it to a row id here, once.
      ...d.dependencies.filter((x) => !x.external && x.resolution !== "unresolved").map((x) => ({ fileId: relToFileId().get(x.path) ?? null })),
      ...d.dependents.map((x) => ({ fileId: relToFileId().get(x.path) ?? null }))
    ]);
    const first = deps[0];
    const totalFiles = await scopeFileCount(projectId, scopePath);
    return withFreshness(
      {
        dependencies: deps,
        // One provenance for the report. It used to be repeated on all 20
        // rows — the same engine, the same evidence class, the same
        // limitations — and that repetition was roughly a third of the
        // payload on a default call.
        provenance: dependencyPageProvenance(
          dependencyProvenance(projectId),
          { projectId, shown: deps.length, total: totalFiles }
        ),
        summary: {
          returned: deps.length,
          totalFiles,
          scope: scopePath,
          // ANLZ-003 (class fix): the same declaration the test-intel modes
          // now carry. `scope` alone says WHICH path was searched; this says
          // whether it matched anything, so a caller can tell a wrong path
          // from a project with no dependencies without cross-checking the
          // denominator.
          scopeEmpty: !!scopePath && deps.length === 0,
          truncated: deps.length < totalFiles,
          // Counted over the RETURNED page, and named as such: these are not
          // project totals.
          returnedInternalDependencies: deps.reduce(
            (n, d) => n + d.dependencies.filter((x) => !x.external).length,
            0
          ),
          returnedInternalDependents: deps.reduce((n, d) => n + d.dependents.length, 0),
          pageLimit: Number(args.limit ?? 20),
          // ANLZ-005: the filter's state belongs on the answer, not only in the
          // per-file `testFilesExcluded` count. A caller must be able to see
          // whether the rows they are reading are the filtered or the complete
          // set without inferring it from a count.
          includeTests: args.includeTests === true
        }
      },
      rows,
      {
        // A page over a path PREFIX is a directory scope even though `scope` on
        // the wire says "file" for both shapes: naming one file here told a
        // caller to reindex `src/wide/w0.ts` when the stale files were
        // `w4.ts`/`w5.ts` (measured). One returned file that IS the scope keeps
        // the file scope, because that is what the caller asked about.
        scope: scopePath ? deps.length === 1 && deps[0].file === scopePath ? { kind: "file", path: deps[0].file } : { kind: "dir", path: scopePath } : first ? { kind: "dir" } : void 0,
        onRows: (statuses) => {
          for (const d of deps) {
            d.stale = statuses.get(d.fileId) !== "fresh";
            for (const x of d.dependencies)
              if (!x.external && x.resolution !== "unresolved") x.stale = statuses.get(relToFileId().get(x.path) ?? "") !== "fresh";
            for (const x of d.dependents) x.stale = statuses.get(relToFileId().get(x.path) ?? "") !== "fresh";
          }
        }
      }
    );
  }
  if (mode === "stats") {
    const stats = await getProjectStats(projectId);
    const fileRows = raw.prepare("SELECT id FROM brain_file WHERE project_id = ? ORDER BY id").all(projectId);
    return withFreshness(stats, fileRows.map((f) => ({ fileId: f.id })), { sample: 64 });
  }
  if (mode === "complexity") {
    const report = await analyzeComplexity(projectId, { scope: target ? "file" : "project", target: target || void 0 });
    const relIds = relIdsFor((report.breakdown ?? []).map((b) => b.file));
    return withFreshness(
      report,
      (report.breakdown ?? []).map((b) => ({ fileId: relIds.get(b.file) ?? null })),
      { onRows: (statuses) => {
        for (const b of report.breakdown) b.stale = statuses.get(relIds.get(b.file) ?? "") !== "fresh";
      } }
    );
  }
  if (mode === "impact") {
    const rep = await canonicalImpactReport(raw, projectId, target);
    const affected = rep.found ? rep.affectedFiles : [];
    const rows = affected.map((a) => ({ fileId: relToFileId().get(a.file) ?? null }));
    const detail = rows.length ? resolveRowsFreshnessDetailed(raw, projectId, rows) : null;
    const statuses = detail?.statuses ?? /* @__PURE__ */ new Map();
    for (const a of affected) a.stale = statusFor(statuses, a.file) !== "fresh";
    const freshness = detail ? buildStalenessEnvelope(detail.summary, { kind: "dir" }) : buildStalenessEnvelope({ fresh: 0, stale: 0, missing: 0, staleRatio: 0, freshnessMode: "complete" }, { kind: "dir" });
    const summary = {
      truncated: rep.truncated,
      truncationReason: rep.truncationReason,
      truncationReasons: rep.truncated && rep.truncationReason ? [String(rep.truncationReason)] : [],
      target: rep.target,
      found: rep.found,
      depthCap: rep.depthCap,
      nodeBudget: rep.nodeBudget,
      depthReached: rep.depthReached,
      totalSymbols: rep.totalSymbols,
      totalSymbolsIfKnown: rep.totalSymbolsIfKnown,
      directSymbols: rep.directSymbols,
      transitiveFiles: rep.transitiveFiles,
      crossLanguageFiles: rep.crossLanguageFiles,
      unresolvedEdges: rep.unresolvedEdges,
      riskLevel: rep.riskLevel,
      freshness
    };
    return boundedResult(summary, rep);
  }
  if (mode === "test_mapping") {
    const report = await testMapping(projectId, {
      filePath: args.filePath ? String(args.filePath) : void 0,
      maxResults: args.limit != null ? Number(args.limit) : void 0
    });
    return withFreshness(
      report,
      report.entries.map((e) => ({ fileId: relToFileId().get(e.file) ?? null })),
      { sample: 64, onRows: (statuses) => {
        for (const e of report.entries) e.stale = statusFor(statuses, e.file) !== "fresh";
      } }
    );
  }
  if (mode === "test_gaps") {
    const report = await testGaps(projectId, {
      filePath: args.filePath ? String(args.filePath) : void 0,
      maxResults: args.limit != null ? Number(args.limit) : void 0
    });
    return withFreshness(
      report,
      report.gaps.map((g) => ({ fileId: relToFileId().get(g.file) ?? null })),
      { sample: 64, onRows: (statuses) => {
        for (const g of report.gaps) g.stale = statusFor(statuses, g.file) !== "fresh";
      } }
    );
  }
  if (mode === "test_impact") {
    const report = await testImpact(projectId, target, { timeBudgetMs: ANALYZE_GRAPH_WALK_CEILING_MS });
    if (report.found) {
      const tests = [...report.directTests, ...report.indirectTests];
      return withFreshness(
        report,
        tests.map((t) => ({ fileId: relToFileId().get(t.testFile) ?? null })),
        { onRows: (statuses) => {
          for (const t of tests) t.stale = statusFor(statuses, t.testFile) !== "fresh";
        } }
      );
    }
    return textResult(JSON.stringify({ ...report, freshness: buildStalenessEnvelope({ fresh: 0, stale: 0, missing: 0, staleRatio: 0, freshnessMode: "complete" }, { kind: "dir" }) }, null, 2));
  }
  if (mode === "test_quality") {
    const pageLimit = Number(args.limit ?? 50);
    const report = await testQuality(projectId, { maxFiles: pageLimit, filePath: args.filePath ? String(args.filePath) : void 0 });
    const page = report.files.slice(0, pageLimit);
    const paged = {
      ...report,
      files: page,
      summary: { ...report.summary, returned: page.length, totalFiles: report.files.length, truncated: report.files.length > page.length }
    };
    const relIds = relIdsFor(page.map((f) => f.relativePath));
    return withFreshness(
      paged,
      page.map((f) => ({ fileId: relIds.get(f.relativePath) ?? null })),
      { sample: 64, onRows: (statuses) => {
        for (const f of page) f.stale = statuses.get(relIds.get(f.relativePath) ?? "") !== "fresh";
      } }
    );
  }
  return textResult("bb_analyze requires mode: callers|callees|trace|dependencies|stats|complexity|impact|test_mapping|test_gaps|test_impact|test_quality", true);
};

// src/mcp/tools/bb_health/handler.ts
function irrelevantOptionRefusal(args) {
  const history = args.history === true;
  const refreshRequested = args.refresh === true || args.force === true;
  const completeCensus = args.freshness === "complete";
  if (args.limit !== void 0 && !history) {
    return "bb_health: limit is the analysis-history page size and is only read with history=true \u2014 pass history=true, or omit limit";
  }
  if (args.wait !== void 0 && !refreshRequested) {
    return "bb_health: wait only applies to a refresh \u2014 pass refresh=true (or force=true), or omit wait";
  }
  if (args.sampleSize !== void 0 && completeCensus) {
    return 'bb_health: sampleSize sizes the SAMPLED freshness check, while freshness="complete" checks every indexed file \u2014 omit sampleSize, or use freshness="sampled"';
  }
  if (args.sampleSize !== void 0 && args.sampleSize !== null) {
    const n = Number(args.sampleSize);
    if (!Number.isInteger(n) || n < 1) {
      return 'bb_health: sampleSize must be a whole number >= 1 \u2014 0 would mean checking no files, which this tool reports as a clean result; use freshness="complete" to check every indexed file';
    }
  }
  if (args.paths !== void 0 && args.paths !== null) {
    if (!Array.isArray(args.paths)) {
      return "bb_health: paths must be an array of project-relative file paths";
    }
    if (args.paths.length === 0) {
      return "bb_health paths must name at least one file \u2014 an empty list would check nothing while looking like a scoped answer";
    }
    if (args.paths.length > 50) {
      return `bb_health paths accepts at most 50 files (got ${args.paths.length}) \u2014 for a whole-project census use freshness="complete"`;
    }
    for (const entry of args.paths) {
      if (typeof entry !== "string" || entry.trim().length === 0) {
        return "bb_health paths entries must be non-empty strings";
      }
    }
    const trimmed = args.paths.map((p) => p.trim());
    if (new Set(trimmed).size !== trimmed.length) {
      const dupes = trimmed.filter((p, i) => trimmed.indexOf(p) !== i);
      return `bb_health paths contains duplicate entries: ${[...new Set(dupes)].join(", ")} \u2014 each file is checked once, and a duplicate would report it twice`;
    }
  }
  if (history && Number(args.limit) === 0) {
    return "bb_health: limit must be at least 1 when history=true \u2014 0 returns an empty history page that is indistinguishable from a project with no runs; omit limit for the default 20";
  }
  return null;
}
var handler4 = async (args, { projectId, projectPath }) => {
  const refusal2 = irrelevantOptionRefusal(args);
  if (refusal2) return textResult(refusal2, true);
  const refreshRequested = args.refresh === true || args.force === true;
  const report = await getUnifiedHealth(projectId, projectPath, {
    refresh: refreshRequested,
    force: args.force === true,
    wait: args.wait !== false,
    freshness: args.freshness === "complete" ? "complete" : "sampled",
    sampleSize: args.sampleSize != null ? Number(args.sampleSize) : void 0,
    integrity: args.integrity === true,
    includeAnalysisRuns: args.includeAnalysisRuns === true,
    checkUnindexed: args.checkUnindexed === true,
    paths: Array.isArray(args.paths) ? args.paths.map((p) => String(p)) : void 0,
    verbose: args.verbose === true,
    logger: { log: (..._a) => {
    }, write: (_s) => {
    } }
  });
  const healthStatus = report.healthStatus;
  const healthy = healthyBooleanFor(healthStatus);
  if (args.history === true) {
    const history = await getAnalysisHistory(projectId, void 0, Number(args.limit ?? 20));
    return {
      ...textResult(JSON.stringify({ health: report, history, healthy, healthStatus }, null, 2)),
      healthy,
      healthStatus
    };
  }
  return { ...textResult(formatUnifiedHealth(report)), healthy, healthStatus };
};

// src/mcp/tools/bb_patterns/handler.ts
var DEFAULT_LIMIT = 20;
var MAX_LIMIT = 500;
var HISTORY_FINDINGS_WINDOW = 200;
var RECORD_RUN_CENSUS_CAP = 5e4;
var DEFAULT_SCAN_TIME_BUDGET_MS = 6e4;
var MAX_SCAN_TIME_BUDGET_MS = 6e5;
async function openReadOnly(projectId) {
  try {
    return { rawDb: await BrainDatabase.getRawInstance(projectId, { readonly: true }) };
  } catch (error) {
    return { error: String(error?.message ?? error) };
  }
}
function resolveLimit(value) {
  if (value === void 0 || value === null) return { limit: DEFAULT_LIMIT };
  const limit = Number(value);
  if (!Number.isFinite(limit) || !Number.isInteger(limit) || limit < 0) {
    return { error: `bb_patterns: limit must be a whole number >= 0 (got ${String(value)})` };
  }
  if (limit > MAX_LIMIT) {
    return {
      error: `bb_patterns: limit ${limit} exceeds the maximum page size ${MAX_LIMIT} \u2014 this tool answers one bounded page. The answer's [scan: \u2026] line names the full census and the per-rule breakdown, so a smaller page still tells you what exists.`
    };
  }
  return { limit };
}
function resolveTimeBudget(value) {
  if (value === void 0 || value === null) return { budget: DEFAULT_SCAN_TIME_BUDGET_MS };
  const budget = Number(value);
  if (!Number.isFinite(budget) || !Number.isInteger(budget) || budget < 0) {
    return { error: `bb_patterns: timeBudgetMs must be a whole number >= 0 (got ${String(value)}) \u2014 0 means no clock bound` };
  }
  if (budget > MAX_SCAN_TIME_BUDGET_MS) {
    return {
      error: `bb_patterns: timeBudgetMs ${budget} exceeds the maximum ${MAX_SCAN_TIME_BUDGET_MS} (10 minutes). A longer wall-clock ceiling is not a page bound and this tool will not accept one.`
    };
  }
  return { budget };
}
function resolveThreshold(value) {
  if (value === void 0 || value === null) return { threshold: 0 };
  const threshold = Number(value);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    return { error: `bb_patterns: confidenceThreshold must be between 0 and 1 (got ${String(value)})` };
  }
  return { threshold };
}
function stalenessFooter(summary) {
  const staleish = summary.stale + summary.missing;
  if (staleish === 0) return "";
  const total = summary.fresh + summary.stale + summary.missing;
  return `
${summary.stale} stale, ${summary.missing} missing of ${total} findings' files \u2014 ${FRESHNESS_REMEDIATION_MANUAL_ONLY.dir}`;
}
function toFindingInputs(patternFindings) {
  return patternFindings.map((item) => ({
    fingerprint: item.fingerprint ?? `${item.type ?? "pattern"}:${item.location?.file ?? "?"}:${item.location?.line ?? "?"}`,
    rule: item.type ?? "pattern",
    title: item.description ?? item.type ?? "pattern finding",
    severity: item.severity ?? "info",
    confidence: item.confidence ?? null,
    evidence: item.evidence ?? [],
    location: item.location?.file ? `${item.location.file}:${item.location.line ?? "?"}` : null
  }));
}
function partialParseFacts(rawDb, projectId) {
  try {
    const rows = rawDb.prepare(
      `SELECT f.relative_path AS rel,
                f.has_syntax_errors AS syntaxErrors,
                (COALESCE(f.line_count, 0) > 0
                 AND EXISTS (SELECT 1 FROM brain_symbol s
                              WHERE s.file_id = f.id AND COALESCE(s.line_end, 0) > f.line_count)) AS extentsOver
           FROM brain_file f
          WHERE f.project_id = ?
            AND (f.has_syntax_errors = 1
                 OR (COALESCE(f.line_count, 0) > 0
                     AND EXISTS (SELECT 1 FROM brain_symbol s
                                  WHERE s.file_id = f.id AND COALESCE(s.line_end, 0) > f.line_count)))`
    ).all(projectId);
    const totalRow = rawDb.prepare(`SELECT COUNT(*) AS c FROM brain_file WHERE project_id = ?`).get(projectId);
    let syntaxErrorFiles = 0;
    let extentsBeyondLineCount = 0;
    const partial = /* @__PURE__ */ new Set();
    for (const row of rows) {
      const rel = String(row.rel ?? "");
      if (rel.length > 0) partial.add(rel);
      const syntax = Number(row.syntaxErrors ?? 0) === 1;
      const extents = Number(row.extentsOver ?? 0) === 1;
      if (syntax) syntaxErrorFiles++;
      else if (extents) extentsBeyondLineCount++;
    }
    const incompleteFiles = rows.length;
    const totalFiles = Number(totalRow?.c ?? 0);
    if (incompleteFiles === 0) {
      return {
        totalFiles,
        incompleteFiles: 0,
        syntaxErrorFiles,
        extentsBeyondLineCount,
        isPartialFile: () => false,
        note: null
      };
    }
    return {
      totalFiles,
      incompleteFiles,
      syntaxErrorFiles,
      extentsBeyondLineCount,
      isPartialFile: (relativeFile) => partial.has(relativeFile),
      note: `ORPHAN DETECTION INPUT IS PARTIAL: ${incompleteFiles} of ${totalFiles} indexed file(s) did not parse completely (${syntaxErrorFiles} recorded a syntax error; ${extentsBeyondLineCount} store symbols whose line extents run past their own recorded line_count, which a whole-file parse cannot produce). An orphan is "no inbound edge", and a region that never reached the index cannot have emitted one \u2014 so a candidate in one of those files may be a CALLED function whose call site was never parsed. Treat those candidates as UNVERIFIED, not as dead code. Reindex the affected files to settle it.`
    };
  } catch {
    return null;
  }
}
function demotePartials(findings, isPartial) {
  if (!isPartial) return { ordered: findings, demoted: 0 };
  const complete = [];
  const partial = [];
  for (const f of findings) {
    const file = String(f.location?.file ?? "");
    if (file && isPartial(file)) partial.push(f);
    else complete.push(f);
  }
  return { ordered: [...complete, ...partial], demoted: partial.length };
}
async function recordPatternRun(projectId, args, patternFindings, found) {
  const recorded = await executeAnalysis({
    projectId,
    kind: "patterns",
    input: { options: args },
    // The FULL analysed set, never the display slice: a recorded run that stored only
    // the page would mark every off-page live finding as resolved on the next run.
    persist: () => toFindingInputs(patternFindings)
  });
  const capped = found > patternFindings.length;
  const capNote = capped ? ` \u2014 CAPPED at ${RECORD_RUN_CENSUS_CAP}; ${found} findings exist and ${found - patternFindings.length} were not recorded, so they will be auto-resolved on the next run` : "";
  return { recorded, capNote };
}
var handler5 = async (args, { projectId }) => {
  const limitResult = resolveLimit(args.limit);
  if ("error" in limitResult) return textResult(limitResult.error, true);
  const limit = limitResult.limit;
  const thresholdResult = resolveThreshold(args.confidenceThreshold);
  if ("error" in thresholdResult) return textResult(thresholdResult.error, true);
  const budgetResult = resolveTimeBudget(args.timeBudgetMs);
  if ("error" in budgetResult) return textResult(budgetResult.error, true);
  const scopeArg = String(args.scope ?? "all");
  if (scopeArg !== "all" && scopeArg !== "orphaned") {
    return textResult(`bb_patterns: unknown scope: ${scopeArg} (expected all|orphaned)`, true);
  }
  const scope = scopeArg;
  const opened = await openReadOnly(projectId);
  if ("error" in opened) return textResult(`bb_patterns: ${opened.error}`, true);
  const rawDb = opened.rawDb;
  if (args.history === true) {
    try {
      const history = await getAnalysisHistory(projectId, "patterns", limit);
      const findingsTotal = history.findings.length;
      const findings = history.findings.slice(0, HISTORY_FINDINGS_WINDOW);
      return textResult(JSON.stringify({
        runs: history.runs,
        summary: history.summary,
        findings,
        findingsTotal,
        findingsReturned: findings.length,
        findingsWindow: HISTORY_FINDINGS_WINDOW,
        findingsTruncated: findingsTotal > findings.length
      }, null, 2));
    } catch (error) {
      return textResult(`bb_patterns: ${String(error?.message ?? error)}`, true);
    }
  }
  const enginePage = args.recordRun === true ? RECORD_RUN_CENSUS_CAP : limit;
  try {
    if (scope === "orphaned") {
      const report = await detectOrphans(projectId, {
        minConfidence: thresholdResult.threshold,
        maxResults: enginePage,
        timeBudgetMs: budgetResult.budget
      });
      const parseFacts = partialParseFacts(rawDb, projectId);
      const isPartialFile = parseFacts?.isPartialFile ?? null;
      const ranked = demotePartials(report.findings, isPartialFile);
      const items2 = ranked.ordered.slice(0, limit);
      const derived2 = derivedStaleness(rawDb, projectId, items2.map((finding) => finding.location.file));
      const lines2 = items2.map((finding) => {
        const where = finding.location.symbol || finding.location.file;
        const stale = derived2.isStale(finding.location.file) ? " [stale]" : "";
        return `  ${finding.rule} ${where} \u2014 ${finding.location.file}:${finding.location.line} (${Math.round(finding.confidence * 100)}%)${stale}`;
      });
      const census2 = Number(report.summary?.candidatesTotal ?? items2.length);
      const byRule = Object.entries(report.summary?.candidatesByRule ?? {}).sort((a, b) => b[1] - a[1]).map(([rule, count]) => `${rule}=${count}`).join(" ");
      const suppressed = report.summary?.suppressedByReason;
      const suppressedLine = suppressed ? `
[suppressed: ${Object.entries(suppressed).filter(([, count]) => count > 0).map(([key, count]) => `${key}=${count}`).join(" ") || "nothing"}]` : "";
      const usageEvidence = report.summary?.unverifiedUsageEdges;
      const importResolution = report.summary?.importResolution;
      let storeBoundImports = null;
      try {
        const row = rawDb.prepare(
          `SELECT COUNT(*) AS bound FROM brain_relationship
              WHERE project_id = ? AND relationship_type = 'imports' AND target_symbol_id IS NOT NULL`
        ).get(projectId);
        storeBoundImports = Number(row?.bound ?? 0);
      } catch {
        storeBoundImports = null;
      }
      const storeClause = storeBoundImports === null ? `store: the bound-target count could not be read, so whether the index resolved these imports is UNKNOWN` : `store: ${storeBoundImports} of ${importResolution?.rowsSeen ?? 0} import edge(s) carry a bound target_symbol_id (the INDEX's own resolution, a different measurement from the engine's path-walk above \u2014 read both, they are not meant to agree)`;
      const evidenceLine = usageEvidence && importResolution ? `
[usage-evidence: refused ${usageEvidence.total} row(s) (selfLoop=${usageEvidence.byReason?.selfLoop ?? 0}, inferred=${usageEvidence.byReason?.inferred ?? 0}, lowConfidence=${usageEvidence.byReason?.lowConfidence ?? 0}); imports: ${importResolution.rowsSeen} row(s), ${importResolution.attributedToASourceFile} attributed to a file, ${importResolution.resolvedToAFile} resolved by THIS ENGINE'S path-walk, ${importResolution.filesClearedByImport} file(s) cleared; ${storeClause}]` : "";
      const callResolution = report.summary?.callResolution;
      const resolutionLine = callResolution === void 0 ? "" : (() => {
        const shown = callResolution.byLanguage.filter((r) => r.namedReferences >= 100).slice(0, 6);
        if (shown.length === 0) {
          return `
[call-resolution: NONE MEASURED \u2014 no language produced 100+ named usage edges, so how much of this graph the census rests on is UNESTABLISHED]`;
        }
        const items3 = shown.map((r) => `${r.language} ${(r.rate * 100).toFixed(1)}% (${r.resolvedReferences}/${r.namedReferences})`);
        const weak = shown.filter((r) => r.rate < 0.5).map((r) => r.language);
        const verdict = weak.length ? ` \u2014 WEAK in ${weak.join(", ")}: a candidate there may be a reference the analyzer could not resolve rather than dead code` : ` \u2014 every language shown resolves most of its references`;
        return `
[call-resolution: ${items3.join(", ")}${verdict}. Resolved/named usage edges BY THE SOURCE LANGUAGE - this BOUNDS one error source (edges the analyzer wrote but could not resolve) and is NOT a precision estimate: a reference that produced no row at all is invisible to it, so a high rate does not certify the census]`;
      })();
      const dispatchBlock = report.summary?.dispatchBlindSpot;
      const dispatchLine = dispatchBlock === void 0 ? `
[dispatch-blindspot: NOT DECLARED \u2014 this engine build did not report the ambiguity split, so how much of the census is unattributable is UNESTABLISHED]` : (() => {
        const total = dispatchBlock.uniqueName + dispatchBlock.ambiguousName;
        if (total === 0) {
          return `
[dispatch-blindspot: no symbol candidate was classified, because none was published]`;
        }
        const ambPct = dispatchBlock.ambiguousName / total * 100;
        const m = dispatchBlock.measuredElsewhere;
        const measured = m && m.ambiguousNameSample ? ` Measured against source on ${m.corpus ?? "a reference corpus"} (${m.findings ?? "?"} findings): unique-name candidates were ${((m.uniqueNameFalseOrphanRate ?? 0) * 100).toFixed(0)}% false orphans (${m.uniqueNameSample ?? 0} sampled), ambiguous-name candidates ${((m.ambiguousNameFalseOrphanRate ?? 0) * 100).toFixed(0)}% (${m.ambiguousNameSample ?? 0} sampled)` : "";
        return `
[dispatch-blindspot: of ${total} symbol candidate(s), ${dispatchBlock.uniqueName} have a name declared ONCE (a mention would have been decisive, so the absence is real evidence) and ${dispatchBlock.ambiguousName} (${ambPct.toFixed(0)}%) have a name declared 2+ times \u2014 for those, a mention WAS seen and DISCARDED as unattributable, so the finding and a missed reference are the same observation.${measured}. Treat the ambiguous-name rows as LEADS requiring a source check, not as dead code; a use reached by interface dispatch, same-file call, reflection or build-tag variant produces no resolvable edge here]`;
      })();
      const provenance = `
[provenance: ${report.provenance.evidenceClass} via ${report.provenance.engine}; scanned ${report.summary?.scannedSymbols ?? 0} symbol(s) in ${report.summary?.scannedFiles ?? 0} file(s); limitations: ${report.provenance.limitations.length}]${resolutionLine}${dispatchLine}`;
      const scanBudget = report.summary?.budget;
      const scanBudgetExists = scanBudget !== void 0;
      const scanBudgetExhausted = scanBudget?.exhausted === true;
      const scanBudgetMs = scanBudget?.timeBudgetMs ?? 0;
      const budgetLine = scanBudget === void 0 ? `
[scan-budget: NOT DECLARED \u2014 this engine build did not report a budget block, so whether the scan ran to completion is UNESTABLISHED]` : scanBudget.exhausted ? `
[scan-budget: PARTIAL \u2014 the ${scanBudget.timeBudgetMs} ms ceiling fired, so the census is a SAMPLE of the candidate set, not its size. Ran: ${scanBudget.phasesCompleted.join(", ") || "none"}. Did NOT run: ${scanBudget.phasesSkipped.join(", ")}. Raise \`timeBudgetMs\` (0 = no clock bound) for the complete census]` : `
[scan-budget: complete \u2014 the scan finished inside its ${scanBudget.timeBudgetMs} ms ceiling (${scanBudget.timeBudgetMs === 0 ? "no clock bound was requested" : "the ceiling did not fire"}), so the census is the whole candidate set]`;
      const countLine2 = `
[scan: ${census2} orphan candidate(s)${scanBudget?.exhausted ? " AT LEAST (partial scan)" : ""} ${byRule ? `(${byRule})` : ""}; showing ${items2.length}${census2 > items2.length ? ` \u2014 raise \`limit\` to see more (maximum ${MAX_LIMIT})` : ""}]`;
      const demotionLine = isPartialFile === null ? `
[orphan-ranking: NOT QUALIFIED \u2014 the partial-parse probe could not run, so candidates are ranked exactly as the engine emitted them; a known-partial file is NOT demoted and its candidates may outrank complete ones]` : ranked.demoted > 0 ? `
[orphan-ranking: ${ranked.demoted} of ${ranked.ordered.length} candidate(s) were DEMOTED because their file is a known-partial parse (syntax error, or stored symbol extents past the file's line_count) \u2014 every candidate above them comes from a file that parsed completely. The demoted ones are still listed, at the bottom of this page]` : `
[orphan-ranking: no candidate sits in a known-partial file, so this page's order carries no truncation artefact]`;
      const parseTruth2 = parseFacts;
      const parseLine2 = parseTruth2 === null ? `
[orphan-input: NOT MEASURED \u2014 the parse-completeness probe could not run, so whether a "no inbound edge" reading rests on a truncated parse is UNESTABLISHED]` : parseTruth2.note ? `
[orphan-input: ${parseTruth2.note}]` : `
[orphan-input: complete \u2014 every one of ${parseTruth2.totalFiles} indexed file(s) parsed to its recorded extents, so "no inbound edge" is a measurement over the whole source, not over a truncated one]`;
      const footer2 = stalenessFooter(derived2.summary);
      if (args.recordRun === true) {
        const { recorded, capNote } = await recordPatternRun(projectId, args, report.findings, census2);
        return textResult(
          `orphaned code (${census2} found, ${recorded.report.run.findingCount} recorded) recorded run ${recorded.report.run.id}: new=${recorded.report.newFindings} repeated=${recorded.report.repeatedFindings} resolved=${recorded.report.resolvedFindings}${capNote}
${lines2.join("\n") || "  none"}${countLine2}${budgetLine}${suppressedLine}${evidenceLine}${provenance}${demotionLine}${parseLine2}${footer2}`
        );
      }
      const headline = scanBudgetExists && scanBudgetExhausted ? `orphaned code: UNSCANNED \u2014 the ${scanBudgetMs} ms budget stopped the scan before the clearing channels finished, so NO candidate set was produced. This is not a clean project and not a count of zero; it is an answer that was not computed.` : `orphaned code (${census2} found):`;
      const emptyPageLine = scanBudgetExists && scanBudgetExhausted ? `  (no page: the candidate set was not attempted \u2014 see [scan-budget] below. Re-run with a larger \`timeBudgetMs\`, or 0 for no clock bound)` : "  none";
      return textResult(`${headline}
${lines2.join("\n") || emptyPageLine}${countLine2}${budgetLine}${demotionLine}${suppressedLine}${evidenceLine}${provenance}${parseLine2}${footer2}`);
    }
    const result = await PatternBrainTools.detectPatterns(projectId, {
      includeOrphaned: args.includeOrphaned !== false,
      includeFramework: args.includeFramework !== false,
      includeAntiPatterns: args.includeAntiPatterns !== false,
      confidenceThreshold: thresholdResult.threshold,
      // The DISPLAYED page is bounded by the caller's limit, not by a larger internal
      // page: the engine keeps one slot per requested class on the page it is asked
      // for, and slicing a bigger page afterwards would discard exactly that promotion.
      maxResults: enginePage,
      // THE BUDGET, forwarded. It was not, and the omission was invisible: this scope
      // accepted `timeBudgetMs`, validated it, published it as a descriptor default
      // of 60000 — and the two engines that do the work never received it. Measured
      // before the fix, `timeBudgetMs:1` on the SampleApp index ran **56.41 / 24.58 /
      // 30.10 s** and the answer carried no `[scan-budget: …]` line at all, while
      // `scope=orphaned` with the same 1 ms returned in 4.49 s and declared PARTIAL.
      // A forwarded budget nobody can print is still silent, so the renderer below
      // is part of this fix rather than a follow-up.
      timeBudgetMs: budgetResult.budget
    });
    const allPatterns = result?.patterns ?? [];
    const items = allPatterns.slice(0, limit);
    const derived = derivedStaleness(rawDb, projectId, items.map((item) => item.location?.file));
    const lines = items.map((item) => {
      const stale = derived.isStale(item.location?.file) ? " [stale]" : "";
      return `  [${item.severity}] ${item.type} @ ${item.location?.file}:${item.location?.line} (${Math.round(item.confidence * 100)}%)${stale}`;
    });
    const census = Number(result?.scan?.findingsBeforeDisplayLimit ?? result?.statistics?.totalFound ?? allPatterns.length);
    const typeCounts = Object.entries(result?.statistics?.byType ?? {}).sort((a, b) => b[1] - a[1]).map(([type, count]) => `${type}=${count}`);
    const allBudget = result?.budget;
    const allBudgetExhausted = allBudget?.exhausted === true;
    const allBudgetLine = allBudget === void 0 ? `
[scan-budget: NOT DECLARED \u2014 this engine build did not report a budget block, so whether the scan ran to completion is UNESTABLISHED]` : allBudget.exhausted ? `
[scan-budget: PARTIAL \u2014 the ${allBudget.timeBudgetMs} ms ceiling fired, so this census is a SAMPLE of the finding set, not its size. Ran: ${allBudget.phasesCompleted.join(", ") || "none"}. Did NOT run: ${allBudget.phasesSkipped.join(", ") || "none"}. Raise \`timeBudgetMs\` (0 = no clock bound) for the complete census]` : `
[scan-budget: complete \u2014 the scan finished inside its ${allBudget.timeBudgetMs} ms ceiling (${allBudget.timeBudgetMs === 0 ? "no clock bound was requested" : "the ceiling did not fire"}), so the census is the whole finding set]`;
    const ranking = result?.ranking;
    const rankingLine = ranking === void 0 ? `
[page-order: NOT DECLARED \u2014 this engine build did not report how the page was ranked, so the order may be alphabetical rather than product-code-first]` : `
[page-order: ${ranking.describe()}]`;
    const countLine = `
[scan: ${census} finding(s)${allBudgetExhausted ? " AT LEAST (partial scan)" : ""} across ${typeCounts.join(" ") || "no rules"}; showing ${items.length}${census > items.length ? ` \u2014 raise \`limit\` to see more (maximum ${MAX_LIMIT})` : ""}]`;
    const includeOrphaned = args.includeOrphaned !== false;
    const parseTruth = includeOrphaned ? partialParseFacts(rawDb, projectId) : null;
    const parseLine = !includeOrphaned ? "" : parseTruth === null ? `
[orphan-input: NOT MEASURED \u2014 the parse-completeness probe could not run, so whether a "no inbound edge" reading rests on a truncated parse is UNESTABLISHED]` : parseTruth.note ? `
[orphan-input: ${parseTruth.note}]` : `
[orphan-input: complete \u2014 every one of ${parseTruth.totalFiles} indexed file(s) parsed to its recorded extents, so "no inbound edge" is a measurement over the whole source, not over a truncated one]`;
    const footer = stalenessFooter(derived.summary);
    if (args.recordRun === true) {
      const { recorded, capNote } = await recordPatternRun(projectId, args, allPatterns, census);
      return textResult(
        `patterns (${census} found, ${recorded.report.run.findingCount} recorded) recorded run ${recorded.report.run.id}: new=${recorded.report.newFindings} repeated=${recorded.report.repeatedFindings} resolved=${recorded.report.resolvedFindings}${capNote}
${lines.join("\n") || "  none"}${countLine}${allBudgetLine}${rankingLine}${parseLine}${footer}`
      );
    }
    const allHeadline = allBudgetExhausted && items.length === 0 ? `patterns: UNSCANNED \u2014 the ${allBudget?.timeBudgetMs ?? 0} ms budget stopped the scan before a candidate set was produced, so this is NOT a count of zero findings. This is an answer that was not computed.` : `patterns (${census} found):`;
    const allEmptyPageLine = allBudgetExhausted ? `  (no page: the finding set was not attempted \u2014 see [scan-budget] below. Re-run with a larger \`timeBudgetMs\`, or 0 for no clock bound)` : "  none";
    return textResult(`${allHeadline}
${lines.join("\n") || allEmptyPageLine}${countLine}${allBudgetLine}${rankingLine}${parseLine}${footer}`);
  } catch (error) {
    return textResult(`bb_patterns: ${String(error?.message ?? error)}`, true);
  }
};

// src/security/cross-language-security.ts
var CrossLanguageSecurityAnalysis;
((CrossLanguageSecurityAnalysis2) => {
  async function analyze(projectId) {
    return analyzeSecurityAcrossLanguages(projectId);
  }
  CrossLanguageSecurityAnalysis2.analyze = analyze;
  async function analyzeSecurity(projectId, options) {
    const { analyzeTaintFlows } = await import("./taint-VWR23GL2.js");
    return analyzeTaintFlows(projectId, options);
  }
  CrossLanguageSecurityAnalysis2.analyzeSecurity = analyzeSecurity;
  async function analyzeSecurityAcrossLanguages(projectId, options) {
    const { analyzeTaintFlows } = await import("./taint-VWR23GL2.js");
    const report = await analyzeTaintFlows(projectId, options);
    const toLegacy = (f) => ({
      id: f.id,
      type: f.vulnerabilityType,
      label: f.label,
      severity: f.severity,
      file: f.file,
      line: f.line,
      symbol: f.symbol,
      language: f.language,
      sourceType: f.sourceType,
      sinkType: f.sinkType,
      sinkSymbol: f.sink.name,
      sourceFile: f.source.file,
      sourceLine: f.source.line,
      sourceSymbol: f.source.name,
      flow: f.path.map((n) => n.name ?? n.symbolId ?? "?"),
      mitigated: f.mitigated,
      crossLanguage: f.crossLanguage,
      state: f.state,
      confidence: f.confidence,
      evidence: f.evidence,
      limitations: f.limitations
    });
    const findings = [];
    const suspiciousSources = [];
    const crossLang = [];
    for (const f of report.findings) {
      const legacy = toLegacy(f);
      if (f.state === "source_only" || f.state === "unresolved") {
        suspiciousSources.push(legacy);
      } else {
        findings.push(legacy);
        if (f.crossLanguage) crossLang.push(legacy);
      }
    }
    const byType = {};
    const byFile = {};
    for (const f of findings) {
      byType[f.type] = (byType[f.type] ?? 0) + 1;
      if (f.file) byFile[f.file] = (byFile[f.file] ?? 0) + 1;
    }
    const severityCounts = { critical: 0, high: 0, medium: 0, low: 0, unknown: 0 };
    const all = [...findings, ...suspiciousSources];
    for (const f of all) {
      if (f.severity in severityCounts) severityCounts[f.severity]++;
      else severityCounts.unknown++;
    }
    const summary = {
      total: all.length,
      critical: severityCounts.critical,
      high: severityCounts.high,
      medium: severityCounts.medium,
      low: severityCounts.low,
      unknown: severityCounts.unknown,
      resolved: findings.length,
      unresolvedSources: suspiciousSources.length,
      sourceOnly: suspiciousSources.filter((f) => f.state === "source_only").length,
      sinkOnly: suspiciousSources.filter((f) => f.state === "unresolved").length,
      mitigated: all.filter((f) => f.mitigated).length,
      crossLanguage: crossLang.length,
      byType,
      byFile
    };
    return {
      findings,
      cross_language_vulnerabilities: crossLang,
      suspiciousSources,
      summary,
      provenance: report.provenance,
      scannedFlows: report.summary.scannedFlows,
      deduplicatedFlows: report.summary.deduplicatedFlows,
      truncatedFindings: report.summary.truncatedFindings
    };
  }
  CrossLanguageSecurityAnalysis2.analyzeSecurityAcrossLanguages = analyzeSecurityAcrossLanguages;
})(CrossLanguageSecurityAnalysis || (CrossLanguageSecurityAnalysis = {}));

// src/mcp/tools/bb_security/handler.ts
var SECURITY_HISTORY_FINDINGS_CAP = 200;
var MANUAL_REFRESH_REMEDIATION = "manual repair: run: bb index --changed (or the bb_index tool with the project path \u2014 incremental, changed files only)";
function securityStaleness(raw, projectId, relPaths) {
  const rels = [...new Set(relPaths.filter((p) => !!p))];
  const relToId = /* @__PURE__ */ new Map();
  if (rels.length) {
    const rows2 = raw.prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ? AND relative_path IN (${rels.map(() => "?").join(",")})`).all(projectId, ...rels);
    for (const row of rows2) relToId.set(row.relative_path, row.id);
  }
  const rows = rels.map((p) => ({ fileId: relToId.get(p) ?? null }));
  const detail = rows.length ? resolveRowsFreshnessDetailed(raw, projectId, rows) : null;
  const statuses = detail?.statuses ?? /* @__PURE__ */ new Map();
  let fresh = 0;
  let stale = 0;
  let missing = 0;
  for (const row of rows) {
    const status = statuses.get(row.fileId ?? "");
    if (status === "fresh") fresh++;
    else if (status === "stale") stale++;
    else missing++;
  }
  const summary = {
    fresh,
    stale,
    missing,
    staleRatio: rows.length ? (stale + missing) / rows.length : 0,
    freshnessMode: "complete"
  };
  return {
    isStale: (rel) => rel != null && statuses.get(relToId.get(rel) ?? "") === "stale",
    footer: stale + missing > 0 ? `${stale} stale, ${missing} missing of ${rows.length} referenced file(s) \u2014 ${MANUAL_REFRESH_REMEDIATION}` : "",
    summary
  };
}
var HISTORY_STATES = ["open", "resolved", "suppressed", "reopened", "mitigated", "stale"];
var HISTORY_STATE_ORDER = { open: 0, reopened: 1, mitigated: 2, stale: 3, suppressed: 4, resolved: 5 };
function parseHistoryJson(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function readSecurityHistory(raw, projectId, limit) {
  const runs = raw.prepare("SELECT * FROM brain_analysis_run WHERE project_id = ? AND kind = 'security' ORDER BY started_at DESC LIMIT ?").all(projectId, limit).map((row) => ({
    id: row.id,
    projectId: row.project_id,
    kind: row.kind,
    status: row.status,
    engineVersion: row.engine_version,
    inputHash: row.input_hash,
    startedAt: row.started_at,
    completedAt: row.completed_at ?? null,
    findingCount: row.finding_count,
    error: row.error ?? null
  }));
  let rows = [];
  try {
    rows = raw.prepare("SELECT * FROM brain_analysis_finding WHERE project_id = ? AND kind = 'security'").all(projectId);
  } catch {
    rows = [];
  }
  const findings = rows.map((row) => ({
    id: row.id,
    projectId: row.project_id,
    kind: row.kind,
    fingerprint: row.fingerprint,
    rule: row.rule,
    title: row.title,
    severity: row.severity,
    state: typeof row.state === "string" && HISTORY_STATES.includes(row.state) ? row.state : "open",
    confidence: row.confidence ?? null,
    evidence: parseHistoryJson(row.evidence),
    location: row.location ?? null,
    limitations: parseHistoryJson(row.limitations).filter((item) => typeof item === "string"),
    evidenceClass: row.evidence_class ?? null,
    engine: row.engine ?? null,
    engineVersion: row.engine_version ?? null,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    resolvedAt: row.resolved_at ?? null,
    suppressedAt: row.suppressed_at ?? null,
    mitigatedAt: row.mitigated_at ?? null,
    occurrenceCount: row.occurrence_count
  })).sort((a, b) => HISTORY_STATE_ORDER[a.state] - HISTORY_STATE_ORDER[b.state] || b.lastSeenAt - a.lastSeenAt || a.fingerprint.localeCompare(b.fingerprint));
  const summary = Object.fromEntries(HISTORY_STATES.map((state) => [state, findings.filter((finding) => finding.state === state).length]));
  return { runs, findings, summary };
}
function observedPaths(findings, suspicious) {
  return [...findings, ...suspicious].map((finding) => typeof finding?.file === "string" ? finding.file : null);
}
function taintCoverageDeclaration(raw, projectId) {
  let flows = null;
  try {
    const exists = raw.prepare(`SELECT COUNT(*) AS c FROM sqlite_master WHERE type IN ('table','view') AND name = 'brain_taint_flow'`).get();
    if (exists?.c) {
      flows = Number(
        raw.prepare(`SELECT COUNT(*) AS c FROM brain_taint_flow WHERE project_id = ?`).get(projectId)?.c ?? 0
      );
    }
  } catch {
    flows = null;
  }
  if (flows === null) {
    return `
[data-flow input: UNKNOWN \u2014 brain_taint_flow could not be read, so whether the data-flow half of this tool has any input is NOT established]`;
  }
  if (flows === 0) {
    return `
[data-flow input: EMPTY \u2014 brain_taint_flow holds 0 rows, so the data-flow half of this tool has no input and produced nothing. The leads below are the ENTIRE output here; none came from data flow. Re-run the derived phases (bb_index mode=post) to derive them.]`;
  }
  return `
[data-flow input: ${flows} taint flow(s) indexed]`;
}
function rulesetDeclaration(rows) {
  const current = SECURITY_ROWS_RULESET_FINGERPRINT;
  if (rows.length === 0) return "";
  let stamped = 0;
  let same = 0;
  for (const row of rows) {
    if (!row.ruleset) continue;
    stamped++;
    if (row.ruleset === current) same++;
  }
  const unstamped = rows.length - stamped;
  const times = rows.map((row) => Number(row.timeCreated ?? 0)).filter((value) => Number.isFinite(value) && value > 0);
  let age = "";
  if (times.length > 0) {
    const oldestMs = Math.min(...times);
    const days = Math.floor((Date.now() - oldestMs) / 864e5);
    const when = new Date(oldestMs).toISOString().slice(0, 10);
    age = days <= 0 ? `; oldest row written today (${when})` : `; oldest row ${days} day(s) old (${when})`;
  }
  if (same === rows.length) {
    return `
[rule identity: all ${rows.length} lead(s) on this page were produced by the rule set now running (${current})${age}]`;
  }
  const parts = [];
  if (same > 0) parts.push(`${same} by the current rule set`);
  if (stamped - same > 0) parts.push(`${stamped - same} by an EARLIER rule set`);
  if (unstamped > 0) parts.push(`${unstamped} with no rule stamp (written before rule identity was recorded)`);
  return `
[rule identity: ${parts.join(", ")} of ${rows.length} lead(s) on this page${age} \u2014 rules were changed since these leads were stored, so this page does NOT reflect the current detection rules. Re-derive them: bb index --changed (or fetch a fresh page after the derived phases run)]`;
}
function projectLanguageDeclaration(raw, projectId) {
  let languages = [];
  try {
    const rows = raw.prepare("SELECT DISTINCT language FROM brain_file WHERE project_id = ?").all(projectId);
    languages = [...new Set(rows.map((r) => (r.language ?? "").trim().toLowerCase()).filter(Boolean))];
  } catch {
    return "";
  }
  const unsupported = [];
  let leads = 0;
  for (const language of languages.sort()) {
    const entry = securityEntryFor(language);
    if (entry.tier === "unsupported") unsupported.push({ language, reason: entry.reason });
    else if (entry.tier === "leads") leads++;
  }
  const parts = [];
  if (unsupported.length > 0) {
    parts.push(
      `not scanned by bb_security (no executable source model): ${unsupported.map((u) => u.language).join(", ")} \u2014 ${unsupported[0].reason}`
    );
  }
  if (leads > 0) parts.push(`leads tier: ${leads} language(s) present; lexical output only`);
  if (languages.length === 0) parts.push("no indexed files \u2014 nothing was scanned by bb_security");
  return parts.length > 0 ? `
${parts.join("\n")}` : "";
}
var handler6 = async (args, { projectId }) => {
  if (args.limit !== void 0 && (!Number.isInteger(args.limit) || args.limit < 1)) {
    throw new Error("bb_security: limit must be a positive integer (live lead page size, or history run limit)");
  }
  if (args.offset !== void 0) {
    if (!Number.isInteger(args.offset) || args.offset < 0) {
      throw new Error("bb_security: offset must be a non-negative integer (live lead pagination only)");
    }
    if (args.history === true) {
      throw new Error("bb_security: offset does not apply to the history page \u2014 omit offset when history: true");
    }
  }
  if (args.history === true && args.recordRun === true) {
    throw new Error(
      "bb_security: history and recordRun are different answers \u2014 pass at most one (history reads the persisted runs; recordRun scans and persists a new one)"
    );
  }
  let raw;
  try {
    raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  } catch (error) {
    throw new Error(`bb_security: ${error?.message ?? String(error)}`);
  }
  if (args.history === true) {
    const limit = Number(args.limit ?? 20);
    const history = readSecurityHistory(raw, projectId, limit);
    const findings2 = history.findings.slice(0, SECURITY_HISTORY_FINDINGS_CAP);
    const findingsTotal = history.findings.length;
    const truncated = Math.max(0, findingsTotal - findings2.length);
    return textResult(
      JSON.stringify(
        {
          runs: history.runs,
          findings: findings2,
          findingsTotal,
          findingsShown: findings2.length,
          findingsTruncated: truncated,
          ...truncated > 0 ? { truncationReason: `history findings are capped at ${SECURITY_HISTORY_FINDINGS_CAP}; findingsTotal is the complete persisted count` } : {},
          summary: history.summary,
          census: { runsTotal: history.runs.length, runLimit: limit, findingsTotal, findingsShown: findings2.length, findingsBeyondCap: truncated }
        },
        null,
        2
      )
    );
  }
  const legacyRead = process.env.BB_SECURITY_LEGACY === "1";
  if (args.recordRun !== true && !legacyRead) {
    const limit = Math.max(1, Math.min(200, Number.isFinite(Number(args.limit)) ? Math.floor(Number(args.limit)) : 50));
    const offset = Math.max(0, Number.isFinite(Number(args.offset)) ? Math.floor(Number(args.offset)) : 0);
    const page = readSecurityFlows(raw, projectId, { limit, offset, tier: "leads" });
    const banner2 = "\u26A0\uFE0F  LEXICAL TOKEN CO-OCCURRENCE \u2014 NOT DATA FLOW; NOT A VULNERABILITY FINDING\n";
    const tierNote2 = formatSecurityTierDeclaration() + projectLanguageDeclaration(raw, projectId) + taintCoverageDeclaration(raw, projectId) + rulesetDeclaration(page.rows);
    const gradeLabel2 = (severity) => severity === "critical" ? "exec" : severity === "high" ? "high" : severity === "medium" ? "medium" : severity === "low" ? "low" : "unknown";
    const leadLabel = (type) => String(type ?? "unknown").replace(/_/g, " ");
    if (!page.initialized) {
      return textResult(banner2 + tierNote2 + `
security leads: engine not initialized \u2014 ${page.message ?? "run bb index --post"}`);
    }
    const derived2 = securityStaleness(raw, projectId, page.rows.map((row) => row.file));
    const lines2 = page.rows.map((row) => {
      const evidence = row.evidence ?? {};
      const sourceLine = row.sourceLine ?? evidence?.store?.sourceLine ?? evidence?.source?.line ?? null;
      const sinkLine = row.sinkLine ?? evidence?.store?.sinkLine ?? evidence?.sink?.line ?? null;
      const reach = Array.isArray(evidence?.reachPath) && evidence.reachPath.length > 0 ? ` [reach: ${evidence.reachPath.join(" -> ")}]` : "";
      const where2 = row.file ? `${row.file}:${sinkLine ?? "?"}` : "<unknown file>";
      return `  [${gradeLabel2(row.severity)}] lead: ${leadLabel(String(row.vulnerabilityType))} @ ${where2} <- source:${sourceLine ?? "?"}; rule=${row.ruleId}; symbol=${row.symbolName ?? "?"}${reach}${row.file && derived2.isStale(row.file) ? " [stale]" : ""}`;
    });
    const head2 = `security leads: ${page.total} stored lead(s)` + (page.total === 0 ? " (none stored for this project \u2014 declared empty, not a clean result)" : "");
    const countLine2 = `
[leads: showing ${page.rows.length} of ${page.total}; offset ${offset}; page size ${page.limit}; tier=leads${page.truncated ? "; more available \u2014 pass offset to page" : ""}]`;
    const footer2 = derived2.footer ? `

${derived2.footer}` : "";
    return textResult(
      banner2 + tierNote2 + "\n" + head2 + "\n" + (lines2.length > 0 ? lines2.join("\n") : "  no stored leads on this page") + countLine2 + footer2
    );
  }
  if (args.recordRun === true && !legacyRead) {
    const banner2 = "\u26A0\uFE0F  LEXICAL TOKEN CO-OCCURRENCE \u2014 NOT DATA FLOW; NOT A VULNERABILITY FINDING\n";
    const tierNote2 = formatSecurityTierDeclaration() + projectLanguageDeclaration(raw, projectId);
    const page = readSecurityFlows(raw, projectId, { limit: 5e4, offset: 0, tier: "leads" });
    if (!page.initialized) {
      return textResult(banner2 + tierNote2 + `
recordRun: engine not initialized \u2014 ${page.message ?? "run bb index --post"}`);
    }
    const gradeLabel2 = (severity) => severity === "critical" ? "exec" : severity === "high" ? "high" : severity === "medium" ? "medium" : severity === "low" ? "low" : "unknown";
    const leadLabel = (type) => String(type ?? "unknown").replace(/_/g, " ");
    const rows = page.rows;
    const recorded2 = await executeAnalysis({
      projectId,
      kind: "security",
      input: { options: args },
      persist: () => rows.map(
        (row) => ({
          fingerprint: `m72:${row.id}`,
          rule: row.ruleId,
          title: `lead: ${leadLabel(String(row.vulnerabilityType))}`,
          severity: row.severity,
          confidence: null,
          evidence: [
            {
              kind: "security_lead",
              description: `${row.ruleId} ${row.vulnerabilityType} ${row.file ?? "?"}:${row.sinkLine ?? "?"}`
            }
          ],
          limitations: ["Lexical lead: not a dataflow proof; validate manually."],
          evidenceClass: "static_finding",
          engine: "m72-security-spec",
          location: row.file ? `${row.file}:${row.sinkLine ?? "?"}` : null,
          state: void 0
        })
      )
    });
    const preview = rows.slice(0, SECURITY_FINDINGS_WINDOW).map((row) => {
      const where2 = row.file ? `${row.file}:${row.sinkLine ?? "?"}` : "<unknown file>";
      return `  [${gradeLabel2(row.severity)}] lead: ${leadLabel(String(row.vulnerabilityType))} @ ${where2} <- source:${row.sourceLine ?? "?"}; rule=${row.ruleId}`;
    });
    return textResult(
      banner2 + tierNote2 + `
recorded run: ${recorded2.report.run.id}
new=${recorded2.report.newFindings} repeated=${recorded2.report.repeatedFindings} resolved=${recorded2.report.resolvedFindings}
${rows.length} leads recorded` + (preview.length > 0 ? "\n" + preview.join("\n") : "\n  no stored leads to record") + `
[recordRun: ${rows.length} lead(s) persisted; preview shows ${Math.min(rows.length, SECURITY_FINDINGS_WINDOW)}]`
    );
  }
  const recordRun = args.recordRun === true;
  const scanCap = recordRun ? SECURITY_RECORD_RUN_CENSUS_CAP : SECURITY_SCAN_CAP;
  const result = await CrossLanguageSecurityAnalysis.analyzeSecurityAcrossLanguages(projectId, { maxResults: scanCap });
  const findings = result?.findings ?? [];
  const suspicious = result?.suspiciousSources ?? [];
  const summary = result?.summary;
  const derived = securityStaleness(raw, projectId, observedPaths(findings, suspicious));
  const banner = "\u26A0\uFE0F  LEXICAL TOKEN CO-OCCURRENCE \u2014 NOT DATA FLOW; NOT A VULNERABILITY FINDING\n";
  const tierNote = formatSecurityTierDeclaration() + projectLanguageDeclaration(raw, projectId);
  const gradeLabel = (severity) => severity === "critical" ? "exec" : severity === "high" ? "high" : severity === "medium" ? "medium" : severity === "low" ? "low" : "unknown";
  const capNote = result?.truncatedFindings > 0 ? ` \u2014 CAPPED at ${scanCap.toLocaleString("en-US")}; ${result.deduplicatedFlows} lead(s) exist and ${result.truncatedFindings} were not examined` : "";
  const countLine = `
[scan: ${result?.scannedFlows ?? 0} taint flow(s) indexed \u2192 ${result?.deduplicatedFlows ?? 0} lead(s)${result?.truncatedFindings ? ` (${result.truncatedFindings} beyond the cap)` : ""}; showing ${Math.min(findings.length, SECURITY_FINDINGS_WINDOW)} lead(s)${suspicious.length ? ` and ${Math.min(suspicious.length, SECURITY_SUSPICIOUS_WINDOW)} of ${suspicious.length} unvalidated observation(s)` : ""}]` + capNote;
  const head = summary ? `security leads: ${summary.resolved} resolved pair(s) / ${summary.unresolvedSources} unvalidated; lexical grades (not risk): ${summary.critical} exec / ${summary.high} high / ${summary.medium} medium / ${summary.low} low${summary.unknown ? ` / ${summary.unknown} unknown` : ""} / ${summary.mitigated} mitigated` : `security leads (${findings.length})`;
  const where = (finding) => finding.file ? `${finding.file}:${finding.line ?? "?"}` : "<unresolved location>";
  const lines = findings.slice(0, SECURITY_FINDINGS_WINDOW).map(
    (finding) => `  [${gradeLabel(finding.severity)}] lead: ${finding.label ?? finding.type} token pair${finding.symbol ? ` (${finding.symbol})` : ""} @ ${where(finding)}${finding.sourceType ? ` <- ${finding.sourceType}` : ""}${finding.sinkType ? ` -> ${finding.sinkType}` : ""}${finding.mitigated ? " [mitigated]" : ""}${finding.file && derived.isStale(finding.file) ? " [stale]" : ""}`
  );
  const sourceLines = suspicious.slice(0, SECURITY_SUSPICIOUS_WINDOW).map((source) => {
    const isSourceOnly = source.state === "source_only";
    return `  [${gradeLabel(source.severity)}] unvalidated ${isSourceOnly ? "input source" : "sink"}: ${source.label ?? source.type}${source.symbol ? ` ${source.symbol}` : ""} @ ${where(source)} (${isSourceOnly ? "no sink reached" : "sink found; source endpoint not resolved to an indexed symbol"})${source.file && derived.isStale(source.file) ? " [stale]" : ""}`;
  });
  const footer = derived.footer ? `

${derived.footer}` : "";
  if (!recordRun) {
    return textResult(
      banner + tierNote + "\n" + head + "\n" + (lines.length ? lines.join("\n") : "  no leads with both endpoints resolved") + countLine + (sourceLines.length ? `

unvalidated observations (leads, not confirmed exploitable paths):
${sourceLines.join("\n")}` : "") + footer
    );
  }
  const recorded = await executeAnalysis({
    projectId,
    kind: "security",
    input: { options: args },
    persist: () => findings.map(
      (finding) => ({
        // Identity survives a re-grade (severity is not part of it) and must
        // distinguish the two flow states: a confirmed flow and a mitigated
        // flow at the same sink are two findings in the report, so they cannot
        // share one persisted row: completeAnalysisRun de-duplicates by
        // fingerprint, so a key without the state drops the second one while
        // the response counts both.
        fingerprint: `taint:${finding.type}:${finding.sinkType ?? "?"}:${finding.state ?? "confirmed"}:${finding.file ?? "?"}:${finding.line ?? "?"}`,
        rule: finding.type ?? "security",
        title: finding.label ?? finding.type ?? "security finding",
        severity: finding.severity ?? "medium",
        confidence: typeof finding.confidence === "number" ? finding.confidence : null,
        evidence: finding.evidence ?? [],
        limitations: finding.limitations ?? [],
        evidenceClass: "static_finding",
        engine: "taint@intelligence",
        location: finding.file ? `${finding.file}:${finding.line ?? "?"}` : null,
        state: finding.mitigated ? "mitigated" : void 0
      })
    )
  });
  return textResult(
    banner + tierNote + "\n" + head + `
recorded run: ${recorded.report.run.id}
new=${recorded.report.newFindings} repeated=${recorded.report.repeatedFindings} resolved=${recorded.report.resolvedFindings}
${findings.length} leads recorded` + capNote + (lines.length ? "\n" + lines.join("\n") : "") + countLine + (sourceLines.length ? `

unvalidated observations (not persisted \u2014 leads, not confirmed exploitable paths):
${sourceLines.join("\n")}` : "") + footer
  );
};

// src/ast/visualization/map-renderer.ts
var BT = "`";
function assemble(parts) {
  return parts.join(BT);
}
var MAP_CSS = assemble([`
  :root{
    --bg:#08090c; --ink:#e9ecf2; --muted:#8b90a0; --faint:#6f7684;
    --line:rgba(255,255,255,.10); --panel:#14161c; --accent:#5eead4; --warn:#fbbf24;
  }
  *{box-sizing:border-box}
  html,body{margin:0;height:100%;background:var(--bg);color:var(--ink);
    font:12.5px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}
  #stage{position:absolute;inset:0}
  canvas{display:block;width:100%;height:100%;cursor:grab}
  canvas.dragging{cursor:grabbing}
  /* Everything that floats over the canvas is ONE kind of thing, and there are four
     of them: where you look (search), what just happened (progress), what the frame
     holds (shown), and what you picked (detail). The census, the legend and the
     filters are NOT here \u2014 they belong to the sidebar, and this document no longer
     draws them. */
  .ov{position:absolute;background:var(--panel);border:1px solid var(--line);border-radius:10px;
    backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 8px 30px rgba(0,0,0,.45)}
  #search{top:14px;right:14px;padding:9px 11px;display:flex;gap:8px;align-items:center}
  #search input{background:rgba(0,0,0,.4);border:1px solid var(--line);color:var(--ink);
    border-radius:7px;padding:7px 10px;width:210px;outline:none;font:inherit}
  #search input:focus{border-color:var(--accent)}
  #qstat{color:var(--muted);font-size:11px;min-width:46px}
  #progress{left:50%;transform:translateX(-50%);top:14px;padding:6px 12px;color:var(--accent);
    font-size:11px;border-radius:999px;font-variant-numeric:tabular-nums}
  /* The overlays are OPAQUE: a translucent panel let canvas labels read through the
     search box, which looked like the box itself was wrong. */
  #shown{left:50%;transform:translateX(-50%);bottom:14px;padding:6px 12px;color:var(--muted);
    font-size:11px;border-radius:999px;font-variant-numeric:tabular-nums;max-width:72vw;text-align:center;
    white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #hint{left:50%;transform:translateX(-50%);bottom:44px;padding:6px 12px;color:var(--muted);
    font-size:11px;border-radius:999px;max-width:72vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  body.detail-open #hint{opacity:0;pointer-events:none}
  #hint{transition:opacity .45s ease}
  #hint.gone{opacity:0;pointer-events:none}
  /* The relationship box: dockable to either side, collapsible to its own heading.
     MEASURED in the reader's report of this artifact: the box had one control, an X in
     one fixed corner, and that X also cleared the selection -- so getting the panel out
     of the way cost the reader the focus and the zoom they had just asked for. Three
     controls now, because they are three different intentions. */
  #detail{right:14px;bottom:14px;padding:11px 11px 11px;max-width:380px;max-height:46vh;overflow:auto;display:none;border-radius:12px;
    transition:max-width .2s ease,opacity .2s ease}
  #detail.on{display:block}
  #detail.dock-right{left:auto;right:14px}
  #detail.dock-left{left:14px;right:auto}
  #detail.collapsed{padding:7px 10px;max-width:none;overflow:hidden}
  #detail.collapsed #dbody{display:none}
  #dhead{display:flex;align-items:center;gap:8px;cursor:grab}
  #dhead.dragging{cursor:grabbing}
  #dtitle{flex:1;min-width:0;font-size:11.5px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #detail.collapsed #dtitle{color:var(--muted)}
  .ctls{display:flex;align-items:center;gap:1px;flex:none}
  .ctl{background:none;border:0;font:inherit;font-size:12px;line-height:1;color:var(--muted);cursor:pointer;padding:3px 6px;border-radius:6px}
  .ctl:hover{color:var(--accent);background:rgba(255,255,255,.07)}
  .ctl:focus-visible{outline:1px solid var(--accent)}
  #detail h3{margin:2px 0 7px;font-size:10px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:var(--faint)}
  #detail dl{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;margin:0;font-variant-numeric:tabular-nums}
  #detail dt{color:var(--muted)} #detail dd{margin:0;word-break:break-all}
  @media (max-width:760px){#hint{display:none}#search input{width:150px}}
`]);
var MAP_BODY = assemble(['\n<div id="stage"><canvas id="c"></canvas></div>\n<div class="ov" id="search">\n  <input id="q" placeholder="Find a node&hellip;" autocomplete="off" spellcheck="false">\n  <span id="qstat"></span>\n</div>\n<div class="ov" id="progress" style="display:none"></div>\n<div class="ov" id="shown" style="display:none"></div>\n<div class="ov" id="hint">drag to pan &middot; scroll to zoom &middot; click a node to focus, click an edge to frame both ends, double-click a node to fill the view with its neighbours</div>\n<div class="ov" id="detail" role="dialog" aria-label="What you picked">\n  <div id="dhead"><span id="dtitle">nothing picked</span><span class="ctls"><button class="ctl" id="dmove" type="button" title="move this panel to the other side">&#8646;</button><button class="ctl" id="dcollapse" type="button" aria-expanded="true" title="collapse this panel and keep the selection">&#9662;</button><button class="ctl" id="dclose" type="button" title="close and clear the selection">&#10005;</button></span></div>\n  <div id="dbody"></div>\n</div>\n<noscript><p style="padding:24px">This map is interactive and needs JavaScript. The graph data is embedded below.</p></noscript>\n']);
var MAP_SCRIPT = assemble([`
(function () {
  "use strict";
  var G = JSON.parse(document.getElementById("bb-graph-data").textContent);
  var N = G.nodes || [], L = G.links || [];
  // The id -> node index is built FIRST, before anything can draw.
  // MEASURED in a real browser: it used to be built after the layout driver, so the
  // driver's first draw() found it empty, the byId lookup threw a TypeError, and the
  // whole script died before resize() -- leaving the canvas at its default 300x150
  // with nothing painted on it. An index that must exist before the first paint is a
  // precondition, and preconditions belong at the top.
  var byId = {};
  for (var bi = 0; bi < N.length; bi++) byId[N[bi].id] = N[bi];
  var dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  var cv = document.getElementById("c"), ctx = cv.getContext("2d");
  var W = 0, H = 0, view = { x: 0, y: 0, k: 1 };
  var sel = null, hover = null, q = "";
  // ---- WHICH LAYOUT THIS DOCUMENT DRAWS, read from the document itself.
  //
  // renderDocument writes data-bb-layout onto <html> exactly as it writes data-bb-view,
  // so a file that lands in the wrong slot still draws what it says it is. "regions" is
  // the directory map: every node is grouped into the region it lives in, each region is
  // anchored and outlined and named, and an edge BETWEEN two regions is summarised.
  // "force" ignores directories completely -- one force layout, no pods, no region
  // links, every edge drawn as itself -- which is the graph as it looked before the
  // regions arrived.
  //
  // MEASURED by the two readers in order: the review that produced the regions called
  // the earlier picture a purple mesh and asked for named parts; the reader who then
  // used the map asked for that earlier picture back as an OPTION, because for a
  // connected project whose parts do not fall along directory lines the mesh is the
  // honest shape. Both are wanted, so both are here and the reader picks -- the default
  // stays the map, because it is the one that names things.
  var LAYOUT = document.documentElement.getAttribute("data-bb-layout") === "force" ? "force" : "regions";
  function regions() { return LAYOUT === "regions"; }
  // ---- THE RELATIONSHIP BOX: hiding it is not clearing it, and one corner is not the
  //      only place it can sit. See the controls further down for what was measured.
  var dock = "right", panelCollapsed = false;
  // Filter state lives HERE, with the renderer's other state, because draw() runs
  // before the sidebar block below is reached: a var declared down there hoists
  // as undefined, and the FIRST frame then throws on hiddenTypes[l.type]. MEASURED:
  // the mounted view died at load with "Cannot read properties of undefined
  // (reading 'calls')" -- the property name was the relationship type.
  var hiddenTypes = {}, hiddenGroups = {}, hiddenKinds = {}, hiddenFlags = {}, hiddenModules = {};
  // ---- the overview draws REGION LINKS, not every cross-region edge.
  //
  // MEASURED in the artifact's own screenshot (200 nodes, 437 edges, 15 regions): the
  // pods were legible and the map was not -- the cross-region edges are 300-900 px long
  // at the fitted scale, so 300 of them paint a web over every region they pass. The
  // unit of this drawing is the REGION, so at the overview the unit of an edge is a
  // REGION PAIR: one line per pair, width and alpha from how many stored edges it
  // stands for. Past BUNDLE_K (or under a focus) the individual edges come back.
  // Nothing is hidden silently: the frame's readout says how many edges a summary
  // stands for and how to open it, and every row stays in the census and the downloads.
  var BUNDLE_K = 1.15;
  var selLinkKey = null, hoverLinkKey = null;
  // The last frame's region geometry, published for the PICKER and the zoom-to-link
  // interaction, both of which run outside draw(). A bundle is rebuilt every frame, so
  // a picked one is remembered by KEY rather than by object identity.
  var lastCent = {}, lastBoxes = {}, lastBundles = [], lastPairs = 0, lastCross = 0;

  // ---- colour: one stable hue per relationship type, plus a dash for
  // structural vs behavioural edges so the two are distinguishable without colour.
  var PALETTE = ["#5eead4","#a78bfa","#f472b6","#60a5fa","#fbbf24","#34d399","#fb923c","#c084fc"];
  var types = [], tidx = {};
  for (var i = 0; i < L.length; i++) {
    var t = L[i].type || "dependency";
    if (!(t in tidx)) { tidx[t] = types.length; types.push(t); }
  }
  function col(t) { return PALETTE[(tidx[t] || 0) % PALETTE.length]; }
  // Node fill is the LANGUAGE, not one hue for every node.
  //
  // MEASURED in the review screenshots: every node was painted #5eead4, so the
  // only thing a reader could see in the map was cyan. Size already carried the
  // index's gravity and the ring carried staleness; the fill was the one channel
  // left for a categorical fact, and language is the fact this tool exists to show.
  var LANG_PALETTE = ["#5eead4", "#a78bfa", "#fbbf24", "#60a5fa", "#f472b6", "#34d399", "#fb923c", "#c084fc", "#94a3b8"];
  var langIdx = {}, langOrder = [];
  for (var lgi = 0; lgi < N.length; lgi++) { var lg = N[lgi].group || "unknown"; if (!(lg in langIdx)) { langIdx[lg] = langOrder.length; langOrder.push(lg); } }
  function langColor(g) { return LANG_PALETTE[(langIdx[g] || 0) % LANG_PALETTE.length]; }
  // Degree per node, so the sidebar can offer "isolated" as a filter. MEASURED on the
  // assembled page once the fit landed: most of the 200-node slice carries no edge
  // INSIDE the slice, and those nodes read as dust around a dense core. The reader
  // asked for a clear graph, and one chip turns the dust off without lying about it:
  // the census keeps every row and the counts stay visible.
  var NODE_DEG = {};
  for (var dgi = 0; dgi < L.length; dgi++) { NODE_DEG[L[dgi].source] = (NODE_DEG[L[dgi].source] || 0) + 1; NODE_DEG[L[dgi].target] = (NODE_DEG[L[dgi].target] || 0) + 1; }
  var isolatedCount = 0;
  for (var ici = 0; ici < N.length; ici++) if (!NODE_DEG[N[ici].id]) isolatedCount++;
  // ---- modules: the REGIONS of this map.
  //
  // MEASURED in the review screenshot: the layout produced ONE ball. A force layout
  // over a graph this connected has no reason to separate anything -- the parts a
  // reader names when they talk about a repository (src/ast, src/mcp, script/m13)
  // are invisible in it. So each node is assigned its module, each module gets a
  // deterministic anchor, and the layout pulls nodes toward their anchor (below).
  // The regions are also outlined and named when drawn, which is the whole
  // difference between a mesh and a map.
  var MODULES = [], MODULE_MEMBERS = {}, MODULE_OF = [], MODULE_SEQ = [], ANCHOR = {};
  (function () {
    // The region of a symbol is its DIRECTORY, and a directory with fewer than three
    // symbols of this slice folds into its PARENT.
    //
    // MEASURED on this repository's 200-node slice: two path segments produced 43
    // regions, 26 of them holding one or two symbols (one per single-file directory).
    // 43 named regions is not a map, it is a file listing. Three symbols is the point
    // where a region can be SEEN as a group rather than as two dots, so that is the
    // rule, and it is a rule about the picture rather than a tuned constant: a region
    // of three or more is drawn, a smaller one is part of its parent.
    function dirOf(nd) {
      var p = String(nd.filePath || nd.file || "");
      if (!p) return "(no file)";
      var parts = p.split("/");
      parts.pop();
      return parts.length ? parts.slice(0, 2).join("/") : "(root)";
    }
    var raw = {}, i2;
    for (i2 = 0; i2 < N.length; i2++) {
      var d = dirOf(N[i2]);
      if (!raw[d]) raw[d] = [];
      raw[d].push(i2);
    }
    var guard = 0, moved = true;
    while (moved && guard++ < 20) {
      moved = false;
      var names = Object.keys(raw);
      for (var nk = 0; nk < names.length; nk++) {
        var k3 = names[nk];
        if (k3 === "(root)" || !(k3 in raw) || raw[k3].length >= 3) continue;
        var up = k3.indexOf("/") >= 0 ? k3.split("/").slice(0, -1).join("/") : "(root)";
        if (!(up in raw)) raw[up] = [];
        raw[up] = raw[up].concat(raw[k3]);
        delete raw[k3];
        moved = true;
      }
    }
    var order = Object.keys(raw).sort(function (a, b) { return raw[b].length - raw[a].length; });
    var members = {};
    for (var r2 = 0; r2 < order.length; r2++) {
      members[order[r2]] = raw[order[r2]];
      for (var q = 0; q < raw[order[r2]].length; q++) {
        var ni2 = raw[order[r2]][q];
        MODULE_OF[ni2] = order[r2];
        MODULE_SEQ[ni2] = q;
        // published ON the node as well, because the Modules filter asks a node what
        // region it is in and nothing else carries that answer. MEASURED: without it
        // the chips toggled their own state and hid nothing at all.
        N[ni2].module = order[r2];
      }
    }
    // Anchors are PHYLLOTAXIS, not a grid: sizes are wildly unequal, and a grid with
    // one slot per region either wastes the frame on a small one or overlaps the big
    // ones. The golden angle spreads any number of regions without an RNG, so two
    // renders of the same graph place a region in the same spot. The radii stay
    // INSIDE the layout box (2000x1400, below): MEASURED, anchors outside it made the
    // step clamp pile whole regions onto the box edge, which read as a ring of dots.
    var AXW = 2000, AXH = 1400;
    for (var mi = 0; mi < order.length; mi++) {
      var a2 = mi * 2.399963229728653;
      var rr = order.length === 1 ? 0 : 150 + 560 * Math.sqrt((mi + 0.5) / order.length);
      ANCHOR[order[mi]] = {
        x: AXW / 2 + Math.cos(a2) * rr,
        y: AXH / 2 + Math.sin(a2) * rr * 0.7,
      };
    }
    MODULES = order; MODULE_MEMBERS = members;
  })();
  // Edge WIDTH encodes how much stored evidence sits behind the edge. A call made
  // from 15 call sites is one drawn edge with weight 15, and MEASURED on cargo the
  // heaviest edge is exactly that: parse -> push, 15 rows. Without this the hot
  // edges and the stray references look identical, which is the one distinction a
  // dependency picture most needs to make.
  var widest = 1;
  for (var w = 0; w < L.length; w++) if ((L[w].occurrences || 1) > widest) widest = L[w].occurrences || 1;
  function weightOf(l) { return 0.7 + 2.6 * Math.sqrt(((l.occurrences || 1) - 1) / Math.max(1, widest - 1)); }
  var STRUCTURAL = { contains: 1, exports: 1, imports: 1 };
  function dash(t) { return STRUCTURAL[t] ? [] : [5, 4]; }
  // A cross-language edge is a LANGUAGE BOUNDARY, not a dependency: wide, long
  // dashes, and drawn under the local edges so the local structure reads first.
  function edgeDash(l) { return l.crossLanguage ? [11, 8] : dash(l.type); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c];
    });
  }

  // ---- the census, published rather than painted.
  //
  // These numbers used to be written into this document's own corner panel. The
  // reader asked for the graph to be clear and the data to live in one place beside
  // it, so they are FUNCTIONS the mount renders. The counting is unchanged; only the
  // destination is, and every row still goes through the same (label, value, warn)
  // triple this file always produced.
  var stale = N.filter(function (n) { return n.stale; }).length;
  var cross = L.filter(function (l) { return l.crossLanguage; }).length;
  var heaviest = L.reduce(function (a, l) { return Math.max(a, l.occurrences || 1); }, 1);
  var evidenceRows = L.reduce(function (a, l) { return a + (l.occurrences || 1); }, 0);
  var byType = {};
  for (var j = 0; j < L.length; j++) { byType[L[j].type] = (byType[L[j].type] || 0) + 1; }
  function row(k, v, warn) { return { label: k, value: v, warn: !!warn }; }
  function uniq(a) { var s = {}, n = 0; for (var i = 0; i < a.length; i++) if (!s[a[i]]) { s[a[i]] = 1; n++; } return n; }
  // The count ITSELF, never ".length" of a count: the previous expression read
  // "uniq(...).length", which is 4 for four distinct types and undefined-shaped for
  // everything else, and the row had never rendered a value in its life.
  var nodeTypes = uniq(N.map(function (n) { return n.type; }));
  var languages = uniq(N.map(function (n) { return n.group; }));
  function censusRows() {
    var out = [row("nodes", N.length), row("edges", L.length), row("node types", nodeTypes), row("languages", languages),
      row("stored edges behind them", evidenceRows + (evidenceRows > L.length ? " (heaviest " + heaviest + ")" : ""))];
    if (cross) out.push(row("cross-language edges", cross, true));
    if (stale) out.push(row("stale since index", stale, true));
    return out;
  }
  var ex = G.excluded;
  function excludedNote() {
    return ex && ex.symbols
      ? ex.symbols + " symbols excluded as noise by " +
        (Object.keys(ex.byPattern || {}).join(", ") || "the default patterns") +
        (ex.includesTestFiles ? "" : " (test sources excluded)") +
        " \\u2014 this map is not the whole project"
      : "nothing excluded \\u2014 this map is the whole project";
  }
  function legendRows() {
    return types.map(function (t) {
      return { value: t, count: byType[t] || 0, color: col(t), dash: STRUCTURAL[t] ? "solid" : "dashed" };
    });
  }
  function encodingRows() {
    return [
      { swatch: "dot", color: "#ffffff", text: "size = index gravity" },
      { swatch: "dot", color: "lang", text: "fill = language (see Languages)" },
      { swatch: "ring", color: "#fbbf24", text: "hollow ring = stale since index" },
      { swatch: "line", color: "#9aa3b2", text: "opacity = stored confidence" },
      { swatch: "line", color: "#9aa3b2", text: "thickness = stored rows behind the edge" },
      { swatch: "line", color: "#f0abfc", text: cross ? "cross-language edge (" + cross + ")" : "cross-language edge (none in this slice)" },
      // The last two rows describe the region map's own marks, so they appear only
      // where those marks are drawn. A key that explains a dotted line to a reader
      // looking at a layout with no dotted lines is the same defect as a readout that
      // counts links the canvas is not drawing.
      { swatch: "bar", color: "#ffffff", text: regions() ? "outline = module region (see Modules)" : "no region pods in this layout \\u2014 the Modules filter still scopes what is drawn" },
      { swatch: "line", color: "#5eead4", text: regions() ? "dotted line = region link: every cross-region edge of one region pair, bundled (zoom in to open)" : "every edge is drawn as itself: this layout bundles nothing and hides nothing" }
    ];
  }


  // ---- layout: Fruchterman-Reingold over a Barnes-Hut tree, run as a STEPPER.
  //
  // Two measurements shaped this, both of them on the artifact rather than on a
  // model of it:
  //
  //   The first inlined renderer used textbook O(n^2) repulsion \\u2014 every node
  //   against every other, every iteration. At n=2000 that is 40,319 ms of
  //   SYNCHRONOUS work: the page freezes for forty seconds before the first
  //   frame, which is the first thing a caller ever sees.
  //
  //   Barnes-Hut fixes the algorithm \\u2014 a distant cluster is treated as one body,
  //   so the repulsion is ~20 cell visits per node per iteration instead of 2000
  //   pairwise comparisons. But the measurement does not stop there: even pruned,
  //   a 2000-node graph is ~4.1 million cell visits, which is 3-5 seconds of
  //   JavaScript. A frame is ~16 ms. No tuning makes seconds fit in a frame, so a
  //   layout that blocks the main thread is a defect however good the algorithm is.
  //
  // Therefore: the layout is a stepper. It does a slice of iterations per
  // animation frame, yields, and redraws. The canvas is painted with the seeded
  // positions on the FIRST frame, so there is never a blank screen; the page stays
  // interactive throughout; the work is bounded and scaled to the graph; and a
  // progress readout says what is happening, because a layout that takes seconds
  // must not be silent about it.
  //
  // The repulsion is APPROXIMATE by construction. That is stated rather than
  // hidden: two renders of different sizes will not place a node in the same spot,
  // which is inherent to the algorithm and not a defect to chase.
  function makeLayout(nodes, links) {
    var n = nodes.length;
    var W0 = 2000, H0 = 1400;
    var k = Math.sqrt((W0 * H0) / n) * 0.62;
    // Deterministic spiral seeding: no RNG, so a given graph always lays out
    // identically and two renders can be compared.
    var pos = new Array(n);
    for (var i = 0; i < n; i++) {
      // The seed is per REGION, not one global spiral, because the seed is what the
      // first painted frame shows (below): a global spiral paints one ball for the
      // first second and then rearranges itself into regions, which is a jump the
      // reader sees. Seeding each module around its own anchor makes the first frame
      // already correct.
      if (regions()) {
        var an0 = ANCHOR[MODULE_OF[i]];
        var seq0 = MODULE_SEQ[i] || 0;
        var a = seq0 * 2.399963229728653;
        var r = 30 * Math.sqrt(seq0 + 1);
        pos[i] = {
          x: (an0 ? an0.x : W0 / 2) + Math.cos(a) * r,
          y: (an0 ? an0.y : H0 / 2) + Math.sin(a) * r,
          vx: 0, vy: 0,
        };
      } else {
        // The force layout has no anchors, so its seed is ONE global spiral: the first
        // painted frame is the whole graph spread over the box, which is the most a
        // force layout can honestly promise before it has run a single iteration.
        var ga = i * 2.399963229728653;
        var gr = Math.sqrt(i + 1) * (Math.min(W0, H0) / (2.6 * Math.sqrt(Math.max(1, n))));
        pos[i] = { x: W0 / 2 + Math.cos(ga) * gr, y: H0 / 2 + Math.sin(ga) * gr * 0.78, vx: 0, vy: 0 };
      }
    }
    // Publish the seeded positions IMMEDIATELY, before a single iteration runs.
    // MEASURED in a real browser: publishing them only inside step() left the
    // canvas at 0 ink samples, because the one draw() that happened before the
    // first animation frame found every x and y undefined. The spiral seed is
    // already deterministic and readable, so the graph is correct from the first
    // frame and the simulation only ever improves it.
    publish();
    var idx = {};
    for (var m = 0; m < n; m++) idx[nodes[m].id] = m;
    var edges = [];
    for (var e = 0; e < links.length; e++) {
      var s = idx[links[e].source], t = idx[links[e].target];
      if (s !== undefined && t !== undefined && s !== t) edges.push([s, t]);
    }
    // Work is bounded and scaled: a big graph gets fewer, cheaper iterations
    // because it must, and a small one gets more because it can.
    var total = n > 1400 ? 110 : n > 700 ? 160 : n > 300 ? 240 : 340;
    var THETA = 0.9, MAX_DEPTH = 10, it = 0;
    var temp = Math.min(W0, H0) * 0.09;

    function Cell(x, y, half) { return { x: x, y: y, h: half, n: 0, cx: 0, cy: 0, c: null }; }
    function cellOf(root, x, y) {
      var cell = root, depth = 0;
      while (depth++ < MAX_DEPTH) {
        var h = cell.h / 2;
        if (h < 0.5) return cell;
        var q = (x >= cell.x ? 1 : 0) + (y >= cell.y ? 2 : 0);
        if (!cell.c) cell.c = [null, null, null, null];
        if (!cell.c[q]) cell.c[q] = Cell(cell.x + (q & 1 ? h : -h), cell.y + (q & 2 ? h : -h), h);
        cell = cell.c[q];
      }
      return cell;
    }
    function accumulate(cell) {
      // A LEAF already holds its own point, so it returns. An internal cell starts
      // at n = 0 and only gets its count by summing children \\u2014 so it must NOT be
      // skipped for being zero. Getting this backwards leaves every internal cell
      // at n = 0, makes the centre of mass NaN, and silently disables the prune:
      // the layout then costs O(n^2) while looking like Barnes-Hut.
      if (cell.c === null) return;
      for (var q = 0; q < 4; q++) {
        var kid = cell.c[q];
        if (kid === null) continue;
        accumulate(kid);
        cell.n += kid.n; cell.cx += kid.cx; cell.cy += kid.cy;
      }
    }
    function repulsion(cell, i, out) {
      var dx = pos[i].x - cell.cx / cell.n, dy = pos[i].y - cell.cy / cell.n;
      var d2 = dx * dx + dy * dy;
      if (cell.c === null || d2 > THETA * THETA * cell.h * cell.h) {
        if (d2 < 0.01) d2 = 0.01;
        var f = (cell.n * k * k) / d2;
        out.vx += (dx / Math.sqrt(d2)) * f; out.vy += (dy / Math.sqrt(d2)) * f;
        return;
      }
      for (var q = 0; q < 4; q++) if (cell.c[q] !== null) repulsion(cell.c[q], i, out);
    }

    /** Run until the time budget for one frame is spent. Returns progress 0..1. */
    function step(budgetMs) {
      var deadline = Date.now() + budgetMs;
      while (it < total) {
        var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
        for (var p = 0; p < n; p++) {
          if (pos[p].x < minx) minx = pos[p].x;
          if (pos[p].x > maxx) maxx = pos[p].x;
          if (pos[p].y < miny) miny = pos[p].y;
          if (pos[p].y > maxy) maxy = pos[p].y;
        }
        var root = Cell((minx + maxx) / 2, (miny + maxy) / 2, Math.max(maxx - minx, maxy - miny) / 2 + 1);
        for (var p2 = 0; p2 < n; p2++) { pos[p2].vx = 0; pos[p2].vy = 0; }
        for (var b = 0; b < n; b++) {
          var c = cellOf(root, pos[b].x, pos[b].y);
          c.n++; c.cx += pos[b].x; c.cy += pos[b].y;
        }
        accumulate(root);
        for (var r = 0; r < n; r++) repulsion(root, r, pos[r]);
        for (var e2 = 0; e2 < edges.length; e2++) {
          var s2 = edges[e2][0], t2 = edges[e2][1];
          var ex = pos[s2].x - pos[t2].x, ey = pos[s2].y - pos[t2].y;
          var d = Math.sqrt(ex * ex + ey * ey) || 0.01;
          var g = (d * d) / k;
          pos[s2].vx -= (ex / d) * g; pos[s2].vy -= (ey / d) * g;
          pos[t2].vx += (ex / d) * g; pos[t2].vy += (ey / d) * g;
        }
        for (var m2 = 0; m2 < n; m2++) {
          // The region pull is a FORCE, added to the same accumulator as repulsion and
          // edge tension, and capped by the temperature like everything else.
          //
          // MEASURED: as a positional step (x += (anchor - x) * 0.12, in this loop) it
          // collapsed every region onto its anchor -- the step ran every iteration while
          // repulsion decays with the temperature -- and the screenshot drew 200 nodes
          // as about twenty dots, one per region. As a force it balances instead:
          // repulsion at distance d is ~k^2/d against C*d from the spring, so a region
          // settles near d = k/sqrt(C) -- 73/sqrt(0.12) ~ 210 world units, wide enough
          // for a 30-symbol region to be a shape rather than a point.
          if (regions()) {
            var an2 = ANCHOR[MODULE_OF[m2]];
            if (an2) {
              pos[m2].vx += (an2.x - pos[m2].x) * 0.12;
              pos[m2].vy += (an2.y - pos[m2].y) * 0.12;
            }
          } else {
            // Nothing holds an unanchored layout together, and repulsion between
            // disconnected components pushes them apart without bound: MEASURED on the
            // anchored version, the percentile rescale further down existed precisely
            // because a few degree-0 nodes ended up far outside everything else. A weak
            // pull toward the centre is the honest fix -- it is a force like the others,
            // it does not move a node into a region it does not belong to, and repulsion
            // balances it into a spread rather than letting the graph drift apart.
            pos[m2].vx += (W0 / 2 - pos[m2].x) * 0.012;
            pos[m2].vy += (H0 / 2 - pos[m2].y) * 0.012;
          }
          var sp = Math.sqrt(pos[m2].vx * pos[m2].vx + pos[m2].vy * pos[m2].vy) || 0.01;
          var adv = sp < temp ? sp : temp;
          pos[m2].x += (pos[m2].vx / sp) * adv;
          pos[m2].y += (pos[m2].vy / sp) * adv;
          pos[m2].x = Math.max(30, Math.min(W0 - 30, pos[m2].x));
          pos[m2].y = Math.max(30, Math.min(H0 - 30, pos[m2].y));
        }
        temp *= 0.978;
        it++;
        if (Date.now() >= deadline) break;
      }
      publish();
      return it / total;
    }
    /** Copy the current positions onto the nodes the renderer draws. */
    function publish() {
      // Normalise on a PERCENTILE, not on the extremes.
      //
      // A screenshot showed 1,200 nodes squashed into a tight central blob with a
      // handful of isolated pairs flung to the far corners, leaving most of the
      // canvas empty. That is this function's fault rather than the layout's: a
      // graph with a few disconnected components has a handful of nodes that
      // repulsion pushes much further out than the rest, and mapping min..max onto
      // the world box lets those few dictate the scale for everyone. The dense core
      // -- the part a reader came for -- ended up occupying a small fraction of the
      // frame, which is exactly the "mess" complaint.
      //
      // A DIRECT transform, with no percentile rescaling and no rim.
      //
      // MEASURED, in this order: percentile scaling (first the 2nd-98th, then the
      // interquartile range) existed because an un-anchored layout flings degree-0
      // nodes far past everything else, so a handful of outliers set the scale for
      // every other node. Anchored, that cannot happen -- every node is pulled toward
      // a region anchor placed inside this box -- and the previous screenshot showed
      // what the old machinery did to a bounded layout: it clamped whole regions onto
      // the world edge, which drew a ring of dots and named regions in the wrong
      // places. The layout box IS the world box now, so publishing is subtraction.
      // Region SHAPES come from the simulation; region POSITIONS come from the
      // anchors. This is the change that made the picture a diagram instead of a
      // smear, and the screenshot that demanded it is in the batch: with positions
      // straight from the simulation, the 382 cross-region call edges pulled every
      // region into one central lump while a few stragglers drifted to the corners, so
      // the region hulls -- drawn over scattered members -- came out as huge spiky
      // stars spanning the whole frame. Nothing about a force layout separates parts
      // of a graph that is this connected, so it is not asked to: each region's
      // members are centred on their own centroid, scaled to a target radius, and
      // translated to their anchor. The interior of every region still comes from the
      // simulation (that is the part a force layout IS good at), and a region's size
      // grows with the square root of its member count because area is what a reader
      // compares.
      // The FORCE layout publishes the simulation's own positions, rescaled on the
      // interquartile range, and then runs the same de-overlap pass as the region
      // layout. The rescale is the machinery the anchored layout made redundant and
      // which an unanchored graph cannot do without: repulsion flings a few
      // disconnected nodes far past everything else, and mapping min..max onto the
      // world box would let those few set the scale for all 200 -- the dense core a
      // reader came for ends up in a corner of the frame.
      if (!regions()) { publishForce(); deOverlap(); return; }
      var rcx = {}, rcy = {}, rrad = {};
      for (var rm = 0; rm < MODULES.length; rm++) {
        var mkey = MODULES[rm], mem = MODULE_MEMBERS[mkey] || [], ax2 = 0, ay2 = 0, mi2;
        for (mi2 = 0; mi2 < mem.length; mi2++) { ax2 += pos[mem[mi2]].x; ay2 += pos[mem[mi2]].y; }
        rcx[mkey] = mem.length ? ax2 / mem.length : W0 / 2;
        rcy[mkey] = mem.length ? ay2 / mem.length : H0 / 2;
        var offs = [];
        for (mi2 = 0; mi2 < mem.length; mi2++) {
          offs.push(Math.sqrt(Math.pow(pos[mem[mi2]].x - rcx[mkey], 2) + Math.pow(pos[mem[mi2]].y - rcy[mkey], 2)));
        }
        offs.sort(function (a, b) { return a - b });
        // the 90th percentile, not the maximum: one straggler must not set a region's
        // radius for every other member of it
        rrad[mkey] = offs.length ? Math.max(1, offs[Math.min(offs.length - 1, Math.floor(offs.length * 0.9))]) : 1;
      }
      // Every member is REFRACTED into its region's radius, not merely scaled toward
      // it. MEASURED: scaling by a capped factor still left one straggler per region
      // far outside it -- a cap on the FACTOR does not cap the OFFSET it multiplies --
      // and the screenshot showed the regions as long spiky lobes instead of shapes.
      // off/(off+r) * 2 is a compression with a hard bound: at the region's measured
      // radius it is exactly 1, and no offset, however large, can exceed 2. No member
      // is dropped or moved to another region; it is only pulled in.
      for (var q3 = 0; q3 < n; q3++) {
        var qkey = MODULE_OF[q3], qan = ANCHOR[qkey] || { x: W0 / 2, y: H0 / 2 };
        var want = 30 + 13 * Math.sqrt(Math.max(1, (MODULE_MEMBERS[qkey] || []).length));
        var qdx = pos[q3].x - rcx[qkey], qdy = pos[q3].y - rcy[qkey];
        var qd = Math.sqrt(qdx * qdx + qdy * qdy);
        // Coincident members get the golden angle instead of one direction: the
        // simulation does place isolated nodes on top of each other, and MEASURED, a
        // three-symbol region (reviews/cpp) drew as a single dot with a max radius of 0
        // -- three symbols reported and one visible.
        if (qd < 1e-6) {
          var sa = (MODULE_SEQ[q3] || 0) * 2.399963229728653;
          qdx = Math.cos(sa); qdy = Math.sin(sa); qd = 1;
        }
        var qr = want * (qd / (qd + rrad[qkey])) * 2;
        nodes[q3].x = (qan.x - W0 / 2) + (qdx / qd) * qr;
        nodes[q3].y = (qan.y - H0 / 2) + (qdy / qd) * qr;
      }
      deOverlap();
    }

    /** The force layout's own positions, rescaled on the interquartile range.
     *
     *  The IQR is what the bulk of the graph occupies, so it sets the scale and anything
     *  past the box edge is clamped onto the rim instead of compressing everyone else.
     *  Degree-0 nodes are placed on a deterministic rim: the simulation has no springs
     *  attached to them at all, so it has no opinion about where they go, and repulsion
     *  alone would push them out of the frame. They are still drawn and still counted.
     *  MEASURED: this is the same rescale the renderer carried before the regions
     *  arrived, minus the disconnected-component damage the centre pull now prevents. */
    function publishForce() {
      var xs = [], ys = [], qi;
      for (qi = 0; qi < n; qi++) { xs.push(pos[qi].x); ys.push(pos[qi].y); }
      xs.sort(function (a3, b3) { return a3 - b3; });
      ys.sort(function (a3, b3) { return a3 - b3; });
      function pct(arr, p2) {
        if (!arr.length) return 0;
        return arr[Math.min(arr.length - 1, Math.max(0, Math.round((arr.length - 1) * p2)))];
      }
      var md_x = pct(xs, 0.5), md_y = pct(ys, 0.5);
      var iq_x = pct(xs, 0.75) - pct(xs, 0.25), iq_y = pct(ys, 0.75) - pct(ys, 0.25);
      var sx = (iq_x > 1e-6 ? iq_x : 1) / 1.1, sy = (iq_y > 1e-6 ? iq_y : 1) / 1.1;
      var loners = 0;
      for (var qf = 0; qf < n; qf++) {
        if (NODE_DEG[nodes[qf].id]) {
          var fxx = (pos[qf].x - md_x) / sx, fyy = (pos[qf].y - md_y) / sy;
          nodes[qf].x = (fxx < -1 ? -1 : fxx > 1 ? 1 : fxx) * W0 * 0.42;
          nodes[qf].y = (fyy < -1 ? -1 : fyy > 1 ? 1 : fyy) * H0 * 0.42;
        } else {
          // Where a degree-0 node goes is the simulation's own business: repulsion pushes
          // it out along the direction it started in, and that angle is the only thing the
          // layout knows about it, so the angle is kept and only the DISTANCE is set.
          // MEASURED in the first screenshot of this layout: an index-ordered angle drew
          // 76 isolated symbols as a bead necklace on one perfect circle around the graph,
          // which reads as structure the data does not have. The radius varies with the
          // golden sequence, so the fringe is scattered rather than strung.
          var lax = pos[qf].x - md_x, lay2 = pos[qf].y - md_y;
          var lad = Math.sqrt(lax * lax + lay2 * lay2);
          var ra = lad > 1e-6 ? Math.atan2(lay2, lax) : (qf * 2.399963229728653);
          var rf = 0.40 + 0.09 * ((loners * 2.399963229728653) % 1);
          loners++;
          nodes[qf].x = Math.cos(ra) * W0 * rf;
          nodes[qf].y = Math.sin(ra) * H0 * rf;
        }
      }
    }

    /** A node drawn exactly on top of another is a node the reader cannot see.
     *
     *  MEASURED: the census said 15 symbols in docs/analyzers and the screenshot showed
     *  three -- the simulation leaves coincident nodes when the temperature is cold, and
     *  the placement above preserves whatever offsets it produced, up to and including
     *  zero. Nodes are walked in order and any position already taken (on a grid of the
     *  node's own size) is pushed out along the golden angle until it is free:
     *  deterministic, bounded, and nothing is hidden. It runs for BOTH layouts. */
    function deOverlap() {
      var TAKEN = {}, CELL = 15;
      for (var q5 = 0; q5 < n; q5++) {
        var ox = nodes[q5].x, oy = nodes[q5].y, nx = ox, ny = oy, t5 = 0;
        while (TAKEN[Math.round(nx / CELL) + "," + Math.round(ny / CELL)] && t5 < 80) {
          var ang5 = t5 * 2.399963229728653;
          var rad5 = CELL * (1 + Math.floor(t5 / 6));
          nx = ox + Math.cos(ang5) * rad5;
          ny = oy + Math.sin(ang5) * rad5;
          t5++;
        }
        TAKEN[Math.round(nx / CELL) + "," + Math.round(ny / CELL)] = 1;
        nodes[q5].x = nx;
        nodes[q5].y = ny;
      }
    }
    return { step: step, total: total, done: function () { return it >= total; } };
  }

  // Drive the layout in frame-sized slices. The graph is painted from the seed
  // before any iteration runs, so the canvas is never blank, and the page stays
  // interactive while the graph settles. The progress readout is shown because a
  // layout that takes seconds must not be silent about it.
  var progressEl = document.getElementById("progress");
  var lay = N.length > 0 ? makeLayout(N, L) : null;
  // requestAnimationFrame does NOT fire in a hidden or background tab, and a
  // generated report is usually opened in one, so a purely rAF-driven layout never
  // advances there. MEASURED: 0 ink samples, forever, because positions were only
  // published inside the layout step and no step ever ran.
  //
  // A timer therefore rides alongside rAF as a watchdog. The FIRST version of this
  // registered BOTH unconditionally on every round with no cancellation, so the
  // number of pending callbacks doubled each step and the tab saturated -- even a
  // trivial evaluate against the page timed out at 60 seconds. Exactly ONE wake-up
  // is ever pending: whichever fires cancels the other, does the work, and arms one
  // replacement. A watchdog that can multiply is worse than no watchdog.
  var rafId = 0, timerId = 0;
  // Open FRAMED. MEASURED on the assembled page: the layout's own scale left the
  // graph as a dense blob in the middle of an empty canvas -- 118 of 200 nodes
  // inside a 600px box on a 1264x1000 canvas. The positions are correct; the VIEW
  // was simply not framed on them. One fit when the layout settles, and again on a
  // resize, until the reader pans or zooms -- after that the view is theirs.
  var autoFitted = false, userMoved = false;
  function schedule() {
    if (rafId || timerId) return;
    if (typeof requestAnimationFrame === "function") rafId = requestAnimationFrame(tickLayout);
    timerId = setTimeout(tickLayout, 80);
  }
  function tickLayout() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (timerId) { clearTimeout(timerId); timerId = 0; }
    if (!lay || lay.done()) return;
    var p = lay.step(12);
    // Positions moved, so the spatial index built from them is stale. Rebuilding
    // per slice would be wasteful at 60 slices; the grid is only needed for
    // CULLING, which is an optimisation, so it is simply invalidated here and
    // rebuilt lazily on the next frame that asks for it.
    grid = null;
    draw();
    if (progressEl) {
      progressEl.style.display = p < 1 ? "block" : "none";
      progressEl.textContent = "laying out\\u2026 " + Math.round(p * 100) + "%";
    }
    notify();
    if (p >= 1 && !autoFitted) { autoFitted = true; if (!userMoved) fitAll(); }
    if (p < 1) schedule();
  }
  if (lay) { draw(); schedule() }
  // Switching layout means a NEW simulation: the anchors, the seed and the published
  // placement all differ, so reusing the settled positions would draw the force layout
  // as the region layout with the pods switched off. The stepper is re-armed rather than
  // re-regulated -- exactly one wake-up pending, as above.
  function restartLayout() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (timerId) { clearTimeout(timerId); timerId = 0; }
    grid = null;
    autoFitted = false; userMoved = false;
    lay = N.length > 0 ? makeLayout(N, L) : null;
    if (lay) { draw(); schedule(); } else { draw(); }
    notify();
  }

  var gmax = 1;
  for (var gi = 0; gi < N.length; gi++) gmax = Math.max(gmax, N[gi].gravity || 0);
  function radius(nd) { return 4 + 13 * Math.sqrt((nd.gravity || 0) / gmax); }

  function resize() {
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function toScreen(x, y) { return [W / 2 + (x * view.k + view.x), H / 2 + (y * view.k + view.y)]; }

  // ---- spatial index over world space.
  //
  // Positions are fixed once the layout settles, so this is built once and reused.
  // It is what makes deep zoom possible at all: a frame asks the grid which cells
  // the viewport touches and draws only those, instead of stroking 3,831 edges and
  // throwing away the 3,700 that are off-screen.
  // The grid's minimum cell pitch, in world units. It lives HERE rather than in
  // the enclosing scope because buildGrid reads it: MEASURED, with the constant in
  // the outer scope the function computed NaN for its cell size (typeof CELL was
  // undefined inside it), so the grid dimensions were NaN and the cell allocation
  // threw RangeError -- which killed the entire renderer, leaving a blank canvas and
  // nothing in the console to explain it. A helper that cannot be broken by an outer
  // binding is worth more here than a shared constant.
  // The grid pitch FOLLOWS THE ZOOM, and this is the second-order version of the
  // culling bug. MEASURED: with a fixed 80-world-unit pitch, zooming took the
  // visible set from 1,148 nodes to 207 and then STUCK at 207 for every further
  // step, all the way to the 600x ceiling -- because one cell is 80 units, which at
  // high zoom is thousands of pixels, so the viewport still intersected the same
  // handful of cells. A uniform grid can only cull down to its own resolution.
  //
  // So the pitch is rebuilt to match the current scale: a cell is about a twelfth of
  // the viewport height, which keeps the culling equally effective at every zoom.
  // A rebuild is O(nodes + edges) -- about 5,000 steps for a large graph, well
  // under a millisecond -- and it happens only when the zoom moves by more than 60%,
  // so panning never pays for it and zooming pays rarely.
  var grid = null, gW = 0, gH = 0, gOX = 0, gOY = 0, cellSize = 80;
  var gridAtK = 0;
  function buildGrid() {
    var n = N.length;
    if (!n) return;
    var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (var i = 0; i < n; i++) {
      var px = N[i].x, py = N[i].y;
      // A grid that meets one non-finite coordinate must not take the renderer down
      // with it. MEASURED: buildGrid threw "Invalid array length" on the first frame
      // because a NaN span propagated into the cell count, which killed the whole
      // script -- the canvas stayed blank with no console clue about the cause.
      // Non-finite nodes are placed off-grid and simply never cull into view, which
      // is the honest degradation: a node with no position cannot be zoomed to.
      if (!isFinite(px) || !isFinite(py)) { N[i].x = 1e7; N[i].y = 1e7; px = 1e7; py = 1e7 }
      if (px < minx) minx = px;
      if (px > maxx) maxx = px;
      if (py < miny) miny = py;
      if (py > maxy) maxy = py;
    }
    if (!isFinite(minx) || !isFinite(maxx) || !isFinite(miny) || !isFinite(maxy)) return;
    var spanX = Math.max(1, maxx - minx), spanY = Math.max(1, maxy - miny);
    // A cell is about a twelfth of the visible height, in world units, so the
    // culling stays equally sharp whatever the zoom.
    var minCell = Math.max(0.35, (H / Math.max(view.k, 1e-6)) / 12);
    var pitch = Math.max(minCell, Math.max(spanX, spanY) / 220);
    // Hard cap, so no extent can ask for an allocation the process cannot satisfy.
    if (Math.ceil(spanX / pitch) * Math.ceil(spanY / pitch) > 65536) pitch = Math.max(pitch, Math.max(spanX, spanY) / 256);
    // The pitch is a CHOICE made from the extent, so visible() must divide by the
    // same number the build used. Leaving it at the nominal CELL made the lookup
    // index the wrong cells \u2014 the grid existed and disagreed with itself about its
    // own geometry, which is why the first version of this culling drew nothing.
    gW = Math.max(1, Math.ceil(spanX / pitch) + 1);
    gH = Math.max(1, Math.ceil(spanY / pitch) + 1);
    gOX = minx; gOY = miny;
    cellSize = pitch;
    gridAtK = view.k;
    if (!isFinite(gW * gH) || gW * gH <= 0 || gW * gH > 4e6) { grid = null; return }
    grid = new Array(gW * gH);
    for (var c = 0; c < grid.length; c++) grid[c] = { n: [], e: [] };
    for (var j = 0; j < n; j++) {
      var cx = Math.min(gW - 1, Math.max(0, Math.floor((N[j].x - gOX) / pitch)));
      var cy = Math.min(gH - 1, Math.max(0, Math.floor((N[j].y - gOY) / pitch)));
      grid[cy * gW + cx].n.push(j);
    }
    // An edge lives in every cell its bounding box crosses, so a long edge is
    // visible from any cell along it rather than only where it started.
    for (var e = 0; e < L.length; e++) {
      var a = byId[L[e].source], b = byId[L[e].target];
      if (!a || !b) continue;
      var ax = Math.min(gW - 1, Math.max(0, Math.floor((Math.min(a.x, b.x) - gOX) / pitch)));
      var bx = Math.min(gW - 1, Math.max(0, Math.floor((Math.max(a.x, b.x) - gOX) / pitch)));
      var ay = Math.min(gH - 1, Math.max(0, Math.floor((Math.min(a.y, b.y) - gOY) / pitch)));
      var by2 = Math.min(gH - 1, Math.max(0, Math.floor((Math.max(a.y, b.y) - gOY) / pitch)));
      for (var yy = ay; yy <= by2; yy++) {
        for (var xx = ax; xx <= bx; xx++) grid[yy * gW + xx].e.push(e);
      }
    }
  }
  /** The world rectangle currently visible, with a margin in pixels. */
  function viewport(marginPx) {
    var m = (marginPx || 0) / view.k;
    var hw = W / 2 / view.k + m, hh = H / 2 / view.k + m;
    return { x0: -view.x / view.k - hw, x1: -view.x / view.k + hw, y0: -view.y / view.k - hh, y1: -view.y / view.k + hh };
  }
  /** Indices of the nodes and edges that can touch the viewport, de-duplicated. */
  function visible(marginPx) {
    if (!N.length) return { nodes: [], edges: [] };
    if (!grid || Math.abs(Math.log(view.k / Math.max(gridAtK, 1e-9))) > 0.47) buildGrid();
    var v = viewport(marginPx);
    var ax = Math.min(gW - 1, Math.max(0, Math.floor((v.x0 - gOX) / cellSize)));
    var bx = Math.min(gW - 1, Math.max(0, Math.floor((v.x1 - gOX) / cellSize)));
    var ay = Math.min(gH - 1, Math.max(0, Math.floor((v.y0 - gOY) / cellSize)));
    var by = Math.min(gH - 1, Math.max(0, Math.floor((v.y1 - gOY) / cellSize)));
    var seenN = {}, nodes = [], seenE = {}, edges = [];
    for (var y = ay; y <= by; y++) {
      for (var x = ax; x <= bx; x++) {
        var cellRef = grid[y * gW + x];
        if (!cellRef) continue;
        for (var i = 0; i < cellRef.n.length; i++) {
          var ni = cellRef.n[i];
          if (!seenN[ni]) { seenN[ni] = 1; nodes.push(ni); }
        }
        for (var j = 0; j < cellRef.e.length; j++) {
          var ei = cellRef.e[j];
          if (!seenE[ei]) { seenE[ei] = 1; edges.push(ei); }
        }
      }
    }
    return { n: nodes, e: edges };
  }

  // ---- adjacency: what touches what.
  //
  // Without this, selecting a node cannot dim the rest of the graph, so the edge
  // you are trying to trace is one of several thousand drawn at the same strength.
  var adj = null;
  function buildAdjacency() {
    adj = [];
    for (var i = 0; i < N.length; i++) adj.push([]);
    for (var e = 0; e < L.length; e++) {
      var a = byId[L[e].source], b = byId[L[e].target];
      if (!a || !b) continue;
      var ai = N.indexOf(a), bi = N.indexOf(b);
      if (ai >= 0) adj[ai].push(e);
      if (bi >= 0 && bi !== ai) adj[bi].push(e);
    }
  }
  var nodeIndex = null;
  function idxOf(nd) {
    if (!nodeIndex) {
      nodeIndex = {};
      for (var i = 0; i < N.length; i++) nodeIndex[N[i].id] = i;
    }
    return nodeIndex[nd.id];
  }
  /** When something is selected, the edges worth seeing are its own; everything
   *  else becomes a ghost. Returns null when nothing is focused. */
  /** The ego network to FOCUS -- the selected node's, never the hovered one's.
   *
   * MEASURED in a real browser: this read "sel || hover", so moving the pointer across
   * the canvas entered focus mode on whatever node it crossed -- every other node dimmed
   * to 0.05, the region links replaced by the ~300 individual cross-region edges, and a
   * click on a link picking whichever stored edge lay nearest instead. A map that
   * dissolves under the pointer is not a map, so the click focuses and the pointer
   * emphasises (the hovered node's own edges are drawn as themselves, in draw()). */
  function focusSet() {
    var target = sel;
    if (!target) return null;
    // A region LINK is a summary of many edges, not one ego network: selecting it
    // highlights the link (drawn white) and leaves the map whole. MEASURED before this:
    // selecting a link left the frame with zero links, because the bundle was treated as
    // an edge and L.indexOf() on it is -1. Opening a link is the double-click.
    if (target.kind === "regionLink") return null;
    if (target.name !== undefined) {
      var i = idxOf(target);
      if (i == null || !adj) return null;
      var keep = {};
      for (var j = 0; j < adj[i].length; j++) keep[adj[i][j]] = 1;
      return { node: i, edges: keep };
    }
    var keep2 = {};
    keep2[L.indexOf(target)] = 1;
    return { node: -1, edges: keep2 };
  }

  // ---- labels that can be READ.
  //
  // Placed in importance order and any label whose box overlaps one already placed
  // this frame is skipped. The earlier version drew every visible node's name, so
  // add_deps, add_unit_deps and add_deps_for_unit printed on top of one
  // another -- a screenshot showed them as an illegible smear. Skipping is not
  // losing: the search box, the hover and the selection always name their target,
  // and zooming in spreads labels apart until more of them fit.
  var labelBoxes = [];
  function placeLabel(nd, s, r, important) {
    var text = nd.name || "";
    if (!text) return;
    ctx.font = (important ? "600 " : "") + "11px ui-sans-serif,system-ui,sans-serif";
    var w = ctx.measureText(text).width;
    var x0 = s[0] - w / 2 - 2, x1 = s[0] + w / 2 + 2;
    var y0 = s[1] + r + 4, y1 = y0 + 12;
    for (var i = 0; i < labelBoxes.length; i++) {
      var b = labelBoxes[i];
      if (x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]) return;
    }
    labelBoxes.push([x0, y0, x1, y1]);
    ctx.save();
    ctx.globalAlpha = important ? 1 : 0.9;
    ctx.fillStyle = important ? "#ffffff" : "#cfd4e0";
    ctx.textAlign = "center";
    // a dark plate behind the text, so a name stays readable over a dense mesh
    ctx.fillStyle = "rgba(8,8,12,0.72)";
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = important ? "#ffffff" : "#cfd4e0";
    ctx.fillText(text, s[0], s[1] + r + 13);
    ctx.restore();
  }

  /** The screen box a region occupies, padded, with the corner radius its path uses. */
  function podOf(pts, pad) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, i;
    for (i = 0; i < pts.length; i++) {
      if (pts[i][0] < x0) x0 = pts[i][0];
      if (pts[i][0] > x1) x1 = pts[i][0];
      if (pts[i][1] < y0) y0 = pts[i][1];
      if (pts[i][1] > y1) y1 = pts[i][1];
    }
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    return { x0: x0, y0: y0, x1: x1, y1: y1, r: Math.min((y1 - y0) / 2, 40) };
  }

  /** A rounded rectangle for a region.
   *
   *  It replaced a convex hull, and the screenshots are the reason. MEASURED: a region
   *  of three or four members has a hull that IS a triangle, so docs/analyzers,
   *  script, src and reviews/cpp each drew as a sharp cone with the region's name
   *  balanced on its apex -- shapes that read as artefacts of the drawing code rather
   *  than as parts of the project. A rounded pod is stable for any member count, its
   *  name has an obvious place (its top edge), and pods of different sizes read as
   *  regions of different size without pretending to trace the exact outline of the
   *  last symbol in the corner. */
  function podPath(p) {
    ctx.beginPath();
    ctx.moveTo(p.x0 + p.r, p.y0);
    ctx.lineTo(p.x1 - p.r, p.y0);
    ctx.quadraticCurveTo(p.x1, p.y0, p.x1, p.y0 + p.r);
    ctx.lineTo(p.x1, p.y1 - p.r);
    ctx.quadraticCurveTo(p.x1, p.y1, p.x1 - p.r, p.y1);
    ctx.lineTo(p.x0 + p.r, p.y1);
    ctx.quadraticCurveTo(p.x0, p.y1, p.x0, p.y1 - p.r);
    ctx.lineTo(p.x0, p.y0 + p.r);
    ctx.quadraticCurveTo(p.x0, p.y0, p.x0 + p.r, p.y0);
    ctx.closePath();
  }

  /** The named regions, behind the mesh. Skipped while a selection is focused: the
   *  reader asked for one node's neighbourhood, and a region plate under it is noise. */
  function drawModuleRegions() {
    if (focusSet()) return 0;
    // A region is only drawn when MOST of its members are in the frame: a hull over
    // the two members that happen to be on screen would name a region that is not
    // actually there, which is the same class of lie as a count that says "showing
    // all" while it draws a subset.
    if (view.k > 2.6 || MODULES.length > 60) return 0;
    var drawn = 0;
    for (var mi = 0; mi < MODULES.length; mi++) {
      var key = MODULES[mi], mem = MODULE_MEMBERS[key] || [], pts = [], vis2 = 0;
      for (var mj = 0; mj < mem.length; mj++) {
        var nd = N[mem[mj]];
        if (nodeHidden(nd)) continue;
        var s = toScreen(nd.x, nd.y);
        if (s[0] < -240 || s[0] > W + 240 || s[1] < -240 || s[1] > H + 240) continue;
        pts.push(s); vis2++;
      }
      if (vis2 < 3 || vis2 < mem.length * 0.6) continue;
      var pod = podOf(pts, 24);
      ctx.save();
      podPath(pod);
      ctx.fillStyle = "rgba(255,255,255,.030)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.15)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      drawn++;
      // The region's NAME on its top edge, put through the same collision list the node
      // labels use, so a name never lands on a name.
      ctx.save();
      ctx.font = "600 10.5px ui-sans-serif,system-ui,sans-serif";
      ctx.textAlign = "center";
      var label = key;
      var w2 = ctx.measureText(label).width;
      var lx = Math.min(Math.max((pod.x0 + pod.x1) / 2, 20 + w2 / 2), W - 20 - w2 / 2), ly = pod.y0 - 7;
      var box = [lx - w2 / 2 - 4, ly - 11, lx + w2 / 2 + 4, ly + 3];
      var clash = false;
      for (var bi = 0; bi < labelBoxes.length; bi++) {
        var b = labelBoxes[bi];
        if (box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]) { clash = true; break; }
      }
      if (!clash) {
        labelBoxes.push(box);
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = "rgba(8,8,12,.75)";
        ctx.fillRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = "#9aa3b2";
        ctx.fillText(label, lx, ly);
      }
      ctx.restore();
    }
    return drawn;
  }

  /** How many edges may be stroked at this zoom, heaviest first.
   *
   *  MEASURED in the review screenshot: 450 edges over 200 nodes, every one of them
   *  stroked at 0.2-0.9 alpha, produced a purple smear in which nothing could be
   *  followed. The alpha fix (below) removes most of it; this removes the rest
   *  where it is worst -- the fitted overview, which is the first thing anyone sees.
   *  The cut is never silent: the readout names it, and zooming in lifts it. */
  function edgeBudget(edges, focus) {
    if (focus) return edges;
    var cap = view.k < 0.55 ? 150 : view.k < 0.9 ? 260 : view.k < 1.5 ? 420 : edges.length;
    if (edges.length <= cap) return edges;
    return edges.slice().sort(function (x, y) {
      return (L[y].occurrences || 1) - (L[x].occurrences || 1);
    }).slice(0, cap);
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    var focus = focusSet();
    var vis = visible(80);
    var visEdges = vis.e, visNodes = vis.n;
    // What survives the sidebar's filters. The culling grid stays whole; this is the
    // second pass that decides what may be drawn, picked and fit.
    var shownEdges = [];
    for (var fe = 0; fe < (visEdges ? visEdges.length : 0); fe++) if (!edgeHidden(L[visEdges[fe]])) shownEdges.push(visEdges[fe]);
    var shownNodes = [];
    for (var fn = 0; fn < (visNodes ? visNodes.length : 0); fn++) if (!nodeHidden(N[visNodes[fn]])) shownNodes.push(visNodes[fn]);
    var q2 = q.toLowerCase();
    labelBoxes = [];
    // Labels follow the zoom: at the fitted scale a dense core cannot carry 200 names,
    // so only the most important few are drawn and the rest wait for the reader to zoom
    // in. A selection or a hover always labels itself, budget or not.
    var labelled = 0, labelBudget = view.k < 0.75 ? 24 : view.k < 1.4 ? 70 : 600;

    // Where each region IS on screen right now, from the members that survived the
    // filters. A region with nothing on screen has no centroid, and a link to it is
    // not drawn -- the alternative is a line to nowhere.
    var cenX = {}, cenY = {}, cenN = {}, boxes = {};
    for (var ci = 0; ci < shownNodes.length; ci++) {
      var cn = N[shownNodes[ci]], cs = toScreen(cn.x, cn.y), cm = cn.module;
      if (!cenN[cm]) { cenN[cm] = 0; cenX[cm] = 0; cenY[cm] = 0; boxes[cm] = [cs[0], cs[1], cs[0], cs[1]]; }
      cenN[cm]++; cenX[cm] += cs[0]; cenY[cm] += cs[1];
      var bx = boxes[cm];
      if (cs[0] < bx[0]) bx[0] = cs[0]; if (cs[0] > bx[2]) bx[2] = cs[0];
      if (cs[1] < bx[1]) bx[1] = cs[1]; if (cs[1] > bx[3]) bx[3] = cs[1];
    }
    var cent = {};
    for (var ck in cenN) cent[ck] = [cenX[ck] / cenN[ck], cenY[ck] / cenN[ck]];
    lastCent = cent; lastBoxes = boxes;

    // The split: an edge inside one region is drawn as itself at every zoom, because it
    // is the region's own structure and it is short. An edge between two regions is what
    // the overview summarises.
    // The force layout never bundles: it has no regions for a summary to stand between,
    // so every stored edge is drawn as itself, under the same zoom-dependent cap.
    var bundling = regions() && !focus && !q2 && view.k < BUNDLE_K;
    var candidates = shownEdges, crossShown = 0;
    var bundles = [];
    if (bundling) {
      var locals = [], fars = [];
      // The edges of the node under the POINTER are drawn as themselves even at the
      // overview: a reader pointing at a node is asking what it connects to, and the
      // answer cannot be a dotted summary line. They leave the summary, so the readout's
      // count of summarised edges stays true.
      var hovNode = hover && hover.name !== undefined ? hover : null;
      for (var se = 0; se < shownEdges.length; se++) {
        var sl = L[shownEdges[se]], sa = byId[sl.source], sb = byId[sl.target];
        if (!sa || !sb) continue;
        var incident = hovNode && (sa === hovNode || sb === hovNode);
        if (incident || (sa.module && sa.module === sb.module)) locals.push(shownEdges[se]); else fars.push(shownEdges[se]);
      }
      candidates = locals;
      crossShown = fars.length;
      var byPair = {};
      for (var fi = 0; fi < fars.length; fi++) {
        var fl = L[fars[fi]], fa = byId[fl.source], fb = byId[fl.target];
        if (!fa || !fb) continue;
        var k1 = String(fa.module || "(unassigned)"), k2 = String(fb.module || "(unassigned)");
        var pk = k1 < k2 ? k1 + "\\u0000" + k2 : k2 + "\\u0000" + k1;
        var grp = byPair[pk];
        if (!grp) { grp = byPair[pk] = { key: pk, a: fa.module || "(unassigned)", b: fb.module || "(unassigned)", kind: "regionLink", type: "region link", ids: [], count: 0, rows: 0, types: {}, heaviest: "", heaviestRows: 0 }; }
        grp.ids.push(fars[fi]); grp.count++;
        var rowsN = fl.occurrences || 1;
        grp.rows += rowsN;
        grp.types[fl.type] = (grp.types[fl.type] || 0) + 1;
        if (rowsN > grp.heaviestRows) { grp.heaviestRows = rowsN; grp.heaviest = (fa.name || fa.id) + " \\u2192 " + (fb.name || fb.id) + " (" + rowsN + (rowsN === 1 ? " row)" : " rows)"); }
      }
      var pairs = [];
      for (var pkk in byPair) if (byPair[pkk].count) pairs.push(byPair[pkk]);
      // Heaviest first, so the cap keeps the load-bearing links. The cap is named in the
      // readout: a summary that quietly drops 30 of 60 links would be the same lie this
      // file was fixed for twice.
      pairs.sort(function (x, y) { return y.count - x.count; });
      lastPairs = pairs.length;
      bundles = pairs.length > 48 ? pairs.slice(0, 48) : pairs;
      for (var bi = 0; bi < bundles.length; bi++) {
        var domType = null, domN = 0;
        for (var ty in bundles[bi].types) if (bundles[bi].types[ty] > domN) { domN = bundles[bi].types[ty]; domType = ty; }
        bundles[bi].type = domType || "dependency";
        bundles[bi].dominantRelationship = domType || "dependency";
      }
    } else {
      lastPairs = 0;
      // Zoomed in or focused: every cross-region edge is drawn as itself, so the count
      // the sidebar reports is the number of individual edges on the frame.
      for (var cc = 0; cc < shownEdges.length; cc++) {
        var cl = L[shownEdges[cc]], ca2 = byId[cl.source], cb2 = byId[cl.target];
        if (ca2 && cb2 && !(ca2.module && ca2.module === cb2.module)) crossShown++;
      }
    }
    lastBundles = bundles; lastCross = crossShown;

    // Regions behind everything: a mesh inside named parts is a map, a mesh alone is
    // a hairball. They are counted, not returned, because the readout speaks about
    // nodes and edges and a region is neither.
    // No pods in the force layout: there are no regions on screen to outline, and an
    // outline around symbols that were never grouped would be a boundary that means
    // nothing. The Modules FILTER still scopes what is drawn, in both layouts.
    if (regions()) drawModuleRegions();
    // The region links next, under the members' own edges, because they are the
    // summary of what lies between the parts rather than part of any one of them.
    var maxLink = 1;
    for (var ml = 0; ml < bundles.length; ml++) if (bundles[ml].count > maxLink) maxLink = bundles[ml].count;
    for (var dl = 0; dl < bundles.length; dl++) {
      var bu = bundles[dl], ca = cent[bu.a], cb = cent[bu.b];
      if (!ca || !cb) continue;
      var strength = bu.count / maxLink;
      var isSelLink = selLinkKey === bu.key, isHovLink = hoverLinkKey === bu.key;
      ctx.save();
      ctx.strokeStyle = (isSelLink || isHovLink) ? "#ffffff" : col(bu.type);
      ctx.globalAlpha = (isSelLink || isHovLink) ? 0.95 : 0.2 + 0.55 * strength;
      ctx.lineWidth = (isSelLink || isHovLink ? 3 : 0.8) + 2.5 * strength;
      // Dotted, because the line is a summary and not a stored row; the individual
      // edges it stands for are solid when they are drawn.
      ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(ca[0], ca[1]); ctx.lineTo(cb[0], cb[1]); ctx.stroke();
      ctx.restore();
    }
    // Edges next, so nodes read on top of them.
    var drawnEdges = edgeBudget(candidates, focus);
    var budgeted = drawnEdges.length < candidates.length;
    for (var ei = 0; ei < drawnEdges.length; ei++) {
      var l = L[drawnEdges[ei]];
      var a = byId[l.source], b = byId[l.target];
      if (!a || !b) continue;
      var hit = hover === l || sel === l;
      var inFocus = !focus || hit || focus.edges[drawnEdges[ei]];
      var p1 = toScreen(a.x, a.y), p2 = toScreen(b.x, b.y);
      // cheap segment-vs-viewport reject before any stroking work
      if (Math.max(p1[0], p2[0]) < 0 || Math.min(p1[0], p2[0]) > W ||
          Math.max(p1[1], p2[1]) < 0 || Math.min(p1[1], p2[1]) > H) continue;
      var conf = (typeof l.confidence === "number") ? l.confidence : 0.5;
      // Alpha FALLS OFF WITH SPAN, and this is the single change that turns the
      // smear back into a graph. MEASURED on the 450-edge slice: an edge between two
      // symbols of one module is ~40px on screen, while a cross-language edge between
      // distant modules is ~900px; drawn at one alpha the long ones paint over
      // everything (each crossing ~20 empty regions) and the short ones -- the
      // structure a reader is looking for -- are lost inside them. Locality is 1 for
      // a short edge and 0 for one that spans the frame.
      var span = Math.sqrt((p2[0] - p1[0]) * (p2[0] - p1[0]) + (p2[1] - p1[1]) * (p2[1] - p1[1]));
      var locality = Math.max(0, 1 - span / 420);
      ctx.save();
      if (l.crossLanguage) {
        ctx.globalAlpha = hit ? 1 : (inFocus ? (0.18 + 0.55 * conf) * (0.25 + 0.75 * locality) : 0.05);
        ctx.strokeStyle = "#f0abfc";
        ctx.lineWidth = hit ? 3.2 : (inFocus ? 1.1 : 0.6) + weightOf(l);
        ctx.setLineDash(hit ? [] : edgeDash(l));
      } else {
        ctx.globalAlpha = hit ? 1 : (inFocus ? (0.16 + 0.62 * conf) * (0.3 + 0.7 * locality) : 0.05);
        ctx.strokeStyle = col(l.type);
        ctx.lineWidth = hit ? 2.6 + weightOf(l) : (inFocus ? 0.5 : 0.35) + weightOf(l);
        ctx.setLineDash(hit ? [] : edgeDash(l));
      }
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
      ctx.restore();
    }

    // nodes, most important first, so labels land on the ones a reader wants
    var order = shownNodes.slice();
    if (order.length) {
      order.sort(function (p, q2i) {
        var np = N[p], nq = N[q2i];
        var sp = (sel === np ? 2 : 0) + (hover === np ? 2 : 0) + (np.gravity || 0) / 1e6;
        var sq = (sel === nq ? 2 : 0) + (hover === nq ? 2 : 0) + (nq.gravity || 0) / 1e6;
        return sq - sp;
      });
    }
    var focusIdx = focus && focus.node >= 0 ? focus.node : -1;
    for (var oi = 0; oi < order.length; oi++) {
      var ni = order[oi], nd = N[ni], s = toScreen(nd.x, nd.y), r = radius(nd);
      if (s[0] < -r - 40 || s[0] > W + r + 40 || s[1] < -r - 40 || s[1] > H + r + 40) continue;
      var on = !q2 || (nd.name || "").toLowerCase().indexOf(q2) >= 0;
      var isSel = sel === nd, isHov = hover === nd;
      var near = focusIdx < 0 || ni === focusIdx;
      ctx.save();
      ctx.globalAlpha = on ? (focusIdx < 0 || near || (adj && adj[focusIdx] && false) ? 1 : 0.22) : 0.12;
      ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, 6.2832);
      if (nd.stale) { ctx.strokeStyle = "#fbbf24"; ctx.lineWidth = 1.6; ctx.stroke(); }
      else { ctx.fillStyle = isSel || isHov ? "#ffffff" : langColor(nd.group); ctx.fill(); }
      if (isSel || isHov) { ctx.strokeStyle = "#a78bfa"; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.restore();
      if (isSel || isHov || (on && labelled < labelBudget)) { labelled++; placeLabel(nd, s, r, isSel || isHov || (focusIdx >= 0 && ni === focusIdx)); }
    }

    // the readout says what the frame actually drew, so a culled view is not
    // mistaken for a small graph
    var shownEl = document.getElementById("shown");
    if (shownEl) {
      var drawnE = drawnEdges.length, drawnN = order.length;
      var liveN = filteredNodes(), liveE = filteredEdges();
      var filtered = liveN < N.length || liveE < L.length;
      if (bundling || drawnE < liveE || drawnN < liveN || filtered) {
        shownEl.style.display = "block";
        var text = "showing " + drawnN + " of " + liveN + " nodes and " + drawnE + " of " + liveE + " edges";
        if (filtered) text += " (" + (N.length - liveN) + " nodes and " + (L.length - liveE) + " edges hidden by filters)";
        // One tail, not two: MEASURED in a screenshot of the readout, the budget clause
        // and the pan/zoom clause both fired and the pill said "zoom in for the rest --
        // zoom out for the whole graph". The cut and the advice are the same sentence.
        if (bundling) text += " \\u2014 " + crossShown + " cross-region edges summarised as " + bundles.length + " region link" + (bundles.length === 1 ? "" : "s") + (lastPairs > bundles.length ? " (the heaviest " + bundles.length + " of " + lastPairs + " pairs)" : "") + ", zoom in or double-click a link to open them";
        else if (budgeted) text += " \\u2014 the heaviest " + drawnE + " drawn at this zoom, zoom in for the rest";
        else text += " \\u2014 " + (view.k < 1 ? "zoom out for the whole graph" : "zoom in, or click a node to focus");
        shownEl.textContent = text;
      } else {
        shownEl.style.display = "none";
      }
    }
  }

  /** Animate the view to a target scale and offset. Used by the two interactions a
   *  reader actually asks for: frame an edge's endpoints, frame a node's
   *  neighbourhood. Both are eased so the reader can see WHERE they were taken. */
  var anim = null;
  function animateTo(k, cx, cy, done) {
    var from = { k: view.k, x: view.x, y: view.y };
    // the target offset that puts world point (cx, cy) at the viewport centre
    var to = { k: k, x: -cx * k, y: -cy * k };
    var t0 = Date.now(), dur = 420;
    if (anim) cancelAnimationFrame(anim);
    function frame() {
      var p = Math.min(1, (Date.now() - t0) / dur);
      var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      view.k = from.k + (to.k - from.k) * e;
      view.x = from.x + (to.x - from.x) * e;
      view.y = from.y + (to.y - from.y) * e;
      draw();
      if (p < 1) anim = requestAnimationFrame(frame);
      else { anim = null; if (done) done(); }
    }
    anim = requestAnimationFrame(frame);
  }
  /** Frame the WHOLE graph: every node, at the largest scale that still fits.
   *
   *  The map had no fit control, so the reader's only way back to the overview after
   *  scrolling in was to scroll back out by hand -- and the studio worked around that
   *  by dispatching a synthetic wheel event on load, moving the view for the reader
   *  before they had looked at it (MEASURED: the same graph read "showing 140 of 200
   *  nodes" standalone and "118 of 200" inside the studio). */
  function fitAll() {
    if (!N.length) return;
    var lo = { x: Infinity, y: Infinity }, hi = { x: -Infinity, y: -Infinity };
    for (var i = 0; i < N.length; i++) {
      var nd = N[i];
      if (!isFinite(nd.x) || !isFinite(nd.y)) continue;
      if (nodeHidden(nd)) continue;
      var r = radius(nd);
      if (nd.x - r < lo.x) lo.x = nd.x - r;
      if (nd.x + r > hi.x) hi.x = nd.x + r;
      if (nd.y - r < lo.y) lo.y = nd.y - r;
      if (nd.y + r > hi.y) hi.y = nd.y + r;
    }
    if (!isFinite(lo.x) || !isFinite(hi.x) || !isFinite(lo.y) || !isFinite(hi.y)) return;
    animateTo(fitScale(lo.x, lo.y, hi.x, hi.y, 70), (lo.x + hi.x) / 2, (lo.y + hi.y) / 2);
  }

  function worldX(sx) { return (sx - W / 2 - view.x) / view.k; }
  function worldY(sy) { return (sy - H / 2 - view.y) / view.k; }

  /** The scale at which a world-space box fills the viewport with a margin. */
  function fitScale(x0, y0, x1, y1, marginPx) {
    var w = Math.max(1e-6, x1 - x0), h = Math.max(1e-6, y1 - y0);
    var m = marginPx || 90;
    return Math.max(0.02, Math.min(3000, Math.min((W - m * 2) / w, (H - m * 2) / h)));
  }

  // ---- interaction: pan, zoom, pick
  var drag = null, moved = false;
  var hintEl = document.getElementById("hint"), hintGone = false;
  function dismissHint() { if (!hintGone && hintEl) { hintEl.classList.add("gone"); hintGone = true; } }
  setTimeout(dismissHint, 6000);
  cv.addEventListener("mousedown", function (ev) { dismissHint(); userMoved = true; drag = { x: ev.clientX, y: ev.clientY, vx: view.x, vy: view.y }; moved = false; cv.classList.add("dragging"); });
  window.addEventListener("mousemove", function (ev) {
    if (drag) {
      var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      view.x = drag.vx + dx; view.y = drag.vy + dy; draw();
    } else {
      var hit = pick(ev.clientX, ev.clientY);
      var hitKey = hit && hit.kind === "regionLink" ? hit.key : null;
      if (hit !== hover || hitKey !== hoverLinkKey) { hover = hit; hoverLinkKey = hitKey; draw(); }
      cv.style.cursor = hit ? "pointer" : "grab";
    }
  });
  window.addEventListener("mouseup", function (ev) {
    cv.classList.remove("dragging");
    if (drag && !moved) {
      var p = pick(ev.clientX, ev.clientY);
      sel = p; selLinkKey = p && p.kind === "regionLink" ? p.key : null; show(p); draw();
      // Clicking an EDGE frames the two things it connects. A side panel that NAMES
      // the endpoints answers "what are these" only on paper; framing them answers
      // it in the picture, which is what the reader was reaching for.
      //
      // A REGION LINK is not an edge: it selects (and the detail panel explains the
      // summary), and the DOUBLE-click is what opens it. MEASURED: framing on the click
      // took the view to 2.48x, which turned the bundling off and made the follow-up
      // double-click unable to find the link it was meant to open.
      if (p && p.name === undefined && !p.kind) frameEndpoints(p);
    }
    drag = null;
  });
  /** Frame both regions of a link. The pick runs outside draw(), so the boxes come
   *  from the last frame's geometry rather than from a fresh projection. */
  function frameLink(l) {
    var ba = lastBoxes[l.a], bb = lastBoxes[l.b];
    if (!ba || !bb) return;
    var sx0 = Math.min(ba[0], bb[0]), sy0 = Math.min(ba[1], bb[1]);
    var sx1 = Math.max(ba[2], bb[2]), sy1 = Math.max(ba[3], bb[3]);
    // The boxes are in SCREEN space and the view moves in WORLD space, so both corners
    // are converted back through the view the frame was drawn with.
    var wx0 = worldX(sx0), wy0 = worldY(sy0), wx1 = worldX(sx1), wy1 = worldY(sy1);
    animateTo(
      fitScale(wx0, wy0, wx1, wy1, 120),
      (wx0 + wx1) / 2, (wy0 + wy1) / 2,
    );
  }

  function frameEndpoints(l) {
    var a = byId[l.source], b = byId[l.target];
    if (!a || !b) return;
    var padX = Math.max(60, Math.abs(a.x - b.x) * 0.18), padY = Math.max(60, Math.abs(a.y - b.y) * 0.18);
    animateTo(
      fitScale(Math.min(a.x, b.x) - padX, Math.min(a.y, b.y) - padY, Math.max(a.x, b.x) + padX, Math.max(a.y, b.y) + padY, 120),
      (a.x + b.x) / 2, (a.y + b.y) / 2,
    );
  }
  /** Double-clicking a node frames it AND its neighbours \\u2014 the "zoom in to a single
   *  node" that used to dead-end against the zoom ceiling in a wall of lines. */
  cv.addEventListener("dblclick", function (ev) {
    var p = pick(ev.clientX, ev.clientY);
    // A double-click on a REGION LINK opens it: both regions are framed at once, which
    // is also the zoom at which the link's individual edges are drawn.
    if (p && p.kind === "regionLink") { frameLink(p); return; }
    if (p && p.name !== undefined) {
      var i = idxOf(p);
      var lo = p, hi = p;
      if (adj && adj[i]) {
        for (var j = 0; j < adj[i].length; j++) {
          var l = L[adj[i][j]];
          var other = byId[l.source] === p ? byId[l.target] : byId[l.source];
          if (!other) continue;
          if (other.x < lo.x) lo = other;
          if (other.x > hi.x) hi = other;
          if (other.y < lo.y) lo = other;
          if (other.y > hi.y) hi = other;
        }
      }
      var pad = 40;
      animateTo(
        fitScale(lo.x - pad, lo.y - pad, hi.x + pad, hi.y + pad, 110),
        (lo.x + hi.x) / 2, (lo.y + hi.y) / 2,
      );
    } else if (p) {
      frameEndpoints(p);
    }
  });
  // The ceiling is 600x rather than 14x, and is only safe BECAUSE a frame now draws
  // what is visible: at 600x that is a handful of primitives instead of five
  // thousand. The old ceiling was the "point where you cannot zoom in anymore" a
  // reader hit, and it hit it while still drawing the entire graph.
  cv.addEventListener("wheel", function (ev) {
    ev.preventDefault();
    dismissHint();
    userMoved = true;
    var f = Math.exp(-ev.deltaY * 0.0016);
    var nk = Math.max(0.02, Math.min(600, view.k * f));
    var mx = ev.clientX - W / 2, my = ev.clientY - H / 2;
    view.x = mx - (mx - view.x) * (nk / view.k);
    view.y = my - (my - view.y) * (nk / view.k);
    view.k = nk; draw();
  }, { passive: false });
  function pick(cx, cy) {
    // only what is on screen is pickable, which also keeps picking O(visible)
    var vis = visible(24);
    var list = vis.n;
    var best = null, bd = 18;
    for (var i = 0; list && i < list.length; i++) {
      var nd = N[list[i]];
      if (nodeHidden(nd)) continue;
      var s = toScreen(nd.x, nd.y), d = Math.hypot(s[0] - cx, s[1] - cy) - radius(nd);
      if (d < bd) { bd = d; best = nd; }
    }
    if (best) return best;
    // edges, tightest first, and only near the cursor \\u2014 the old loop tested every
    // edge in the graph on every mousemove
    // A region link is picked between the nodes and the individual edges: a click on a
    // node is a click on a node, and a click on the line between two regions is a
    // question about the regions, not about whichever stored edge is nearest.
    if (lastBundles.length) {
      var lpick = null, lbd = 9;
      for (var lbi = 0; lbi < lastBundles.length; lbi++) {
        var lbu = lastBundles[lbi], lca = lastCent[lbu.a], lcb = lastCent[lbu.b];
        if (!lca || !lcb) continue;
        var ld = distSeg(cx, cy, lca, lcb);
        if (ld < lbd) { lbd = ld; lpick = lbu; }
      }
      if (lpick) return lpick;
    }
    var el = vis.e, ebest = null, ebd = 7;
    for (var j = 0; el && j < el.length; j++) {
      var l = L[el[j]], a = byId[l.source], b = byId[l.target];
      if (!a || !b || edgeHidden(l)) continue;
      var p1 = toScreen(a.x, a.y), p2 = toScreen(b.x, b.y);
      var d2 = distSeg(cx, cy, p1, p2);
      if (d2 < ebd) { ebd = d2; ebest = l; }
    }
    return ebest;
  }
  function distSeg(px, py, a, b) {
    var vx = b[0] - a[0], vy = b[1] - a[1], wx = px - a[0], wy = py - a[1];
    var L2 = vx * vx + vy * vy;
    var t = L2 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / L2)) : 0;
    return Math.hypot(px - (a[0] + t * vx), py - (a[1] + t * vy));
  }

  var det = document.getElementById("detail"), dbody = document.getElementById("dbody");
  // The view no longer ships fit/save BUTTONS: those live in the sidebar, and every
  // control in one place is the point of this pass. The behaviour stays here and is
  // published below, so the shell calls the same code the buttons used to call.
  function saveSelf(name) {
    try {
      var blob = new Blob(["<!DOCTYPE html>" + String.fromCharCode(10) + document.documentElement.outerHTML], { type: "text/html" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      return true;
    } catch (e) { return false; }
  }
  // \u2500\u2500 the relationship box: three controls, three intentions \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  //
  // MEASURED in the reader's report: the X was the only exit from this panel AND it ran
  // "sel = null", so a reader who hid the box to see the whole picture lost the focus
  // and the zoom they had just asked for. Hiding a panel is not clearing a selection.
  // Collapsing keeps the selection and narrows the box to its own heading; the heading
  // always names what is picked, so a collapsed panel is never a panel you have to
  // reopen to remember; X clears; and the box docks to either side (by its control, or
  // by dragging its heading across the middle of the frame).
  var dtitleEl = document.getElementById("dtitle");
  var collapseEl = document.getElementById("dcollapse");
  var moveEl = document.getElementById("dmove");
  function panelState() {
    return { collapsed: panelCollapsed, dock: dock, visible: det.classList.contains("on"),
             title: dtitleEl ? dtitleEl.textContent : "" };
  }
  function applyPanel() {
    det.classList.toggle("collapsed", panelCollapsed);
    det.classList.toggle("dock-left", dock === "left");
    det.classList.toggle("dock-right", dock === "right");
    if (collapseEl) {
      collapseEl.innerHTML = panelCollapsed ? "&#9652;" : "&#9662;";
      collapseEl.setAttribute("title", panelCollapsed ? "expand this panel (the selection stays)" : "collapse this panel and keep the selection");
      collapseEl.setAttribute("aria-expanded", panelCollapsed ? "false" : "true");
    }
    if (moveEl) moveEl.setAttribute("title", "move this panel to the " + (dock === "left" ? "right" : "left") + " side");
  }
  function setPanel(opts) {
    if (opts && opts.collapsed != null) panelCollapsed = !!opts.collapsed;
    if (opts && (opts.dock === "left" || opts.dock === "right")) dock = opts.dock;
    applyPanel();
    return panelState();
  }
  if (collapseEl) collapseEl.onclick = function () { setPanel({ collapsed: !panelCollapsed }); };
  if (moveEl) moveEl.onclick = function () { setPanel({ dock: dock === "left" ? "right" : "left" }); };
  (function () {
    var head = document.getElementById("dhead");
    if (!head) return;
    var from = null;
    head.addEventListener("mousedown", function (ev) {
      if (ev.target && ev.target.className && String(ev.target.className).indexOf("ctl") >= 0) return;
      ev.preventDefault();
      from = { x: ev.clientX, y: ev.clientY, last: dock };
      head.classList.add("dragging");
    });
    window.addEventListener("mouseup", function (ev) {
      if (!from) return;
      var start = from;
      from = null;
      head.classList.remove("dragging");
      if (Math.abs(ev.clientX - start.x) > 40) setPanel({ dock: ev.clientX < window.innerWidth / 2 ? "left" : "right" });
      // A click, not a drag: on a collapsed panel that is the reader asking for the box
      // back, and on an open one it does nothing -- the heading is a handle, not a
      // second X.
      else if (panelCollapsed) setPanel({ collapsed: false });
    });
  }());
  applyPanel();
  document.getElementById("dclose").onclick = function () { det.classList.remove("on"); document.body.classList.remove("detail-open"); sel = null; draw(); };
  /** What the box is about, in one line: the heading, and the whole text of the
   *  collapsed panel. A collapsed panel that cannot say what it is hiding is a panel
   *  the reader has to reopen to remember what they picked. */
  function summaryOf(o) {
    if (!o) return "nothing picked";
    if (o.kind === "regionLink") return o.a + " \\u2194 " + o.b + " \\u00b7 " + o.count + (o.count === 1 ? " edge" : " edges");
    if (o.name !== undefined) return o.name + " \\u00b7 " + (o.type || "symbol") + " \\u00b7 " + (o.filePath || "unknown file") + (o.line != null ? ":" + o.line : "");
    var sN = byId[o.source], tN = byId[o.target];
    return (sN ? (sN.name || sN.id) : o.source) + " \\u2192 " + (tN ? (tN.name || tN.id) : o.target) + " \\u00b7 " + (o.type || "edge");
  }
  function show(o) {
    if (!o) { det.classList.remove("on"); document.body.classList.remove("detail-open"); return; }
    var isLink = o.kind === "regionLink";
    var isNode = o.name !== undefined;
    var rows = isLink
      ? [["regions", o.a + "  \\u2194  " + o.b], ["cross-region edges in this link", o.count + (o.count === 1 ? " edge" : " edges")],
         ["stored rows behind them", o.rows], ["commonest relationship", o.dominantRelationship || o.type],
         ["heaviest member", o.heaviest], ["this link is a summary", "zoom in, or double-click the link, for the individual edges"]]
      : isNode
      ? [["name", o.name], ["type", o.type], ["language", o.group], ["file", o.filePath],
         ["line", o.line != null ? o.line + (o.lineEnd ? "-" + o.lineEnd : "") : "unknown"],
         ["qualified name", o.qualifiedName || "\u2014"], ["gravity", o.gravity != null ? o.gravity : "\u2014"],
         ["stale", o.stale ? "yes \u2014 file changed since index" : "no"]]
      : [["from", (byId[o.source] || {}).name || o.source], ["to", (byId[o.target] || {}).name || o.target],
         ["type", o.type], ["confidence", o.confidence != null ? o.confidence : "unknown"],
         ["line", o.line != null ? o.line : "unknown"],
         ["language", o.crossLanguage ? (o.bridge || "crosses a language boundary") : "within one language"],
         ["stored rows", o.occurrences ? (o.occurrences + (o.occurrences === 1 ? " row" : " rows")) : "unknown"],
         ["first row", o.rowId || "\u2014"],
         ["all rows", o.rowIds && o.rowIds.length > 1 ? o.rowIds.length + " carried" : "\u2014"],
         ["owner cascade", o.ownerCascade ? "yes \u2014 folded from a stored member row, attributed to this owner" : "no"],
         ["matched member(s)", o.matchedMembers && o.matchedMembers.length ? o.matchedMembers.join(", ") : "\u2014"],
         ["stale", o.stale ? "yes" : "no"]];
    dbody.innerHTML = "<h3>" + (isLink ? "Region link" : isNode ? "Symbol" : "Relationship") + "</h3><dl>" +
      rows.map(function (r) { return "<dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd>"; }).join("") + "</dl>";
    if (dtitleEl) dtitleEl.textContent = summaryOf(o);
    det.classList.add("on");
    document.body.classList.add("detail-open");
    applyPanel();
    notify();
  }

  var input = document.getElementById("q"), qstat = document.getElementById("qstat");
  input.addEventListener("input", function () {
    q = input.value; var v = q.toLowerCase();
    var hits = v ? N.filter(function (n) { return (n.name || "").toLowerCase().indexOf(v) >= 0; }).length : 0;
    qstat.textContent = v ? hits + " match" + (hits === 1 ? "" : "es") : "";
    draw();
    notify();
  });

  // ---- filters.
  //
  // Hiding is a DISPLAY decision: nothing leaves the data, the census keeps every
  // row, and the downloads carry every node and edge. A filter that silently drops
  // rows from the answer would be the same lie this file was fixed for twice.
  // The state itself is declared with the renderer's other state, at the top.
  function nodeHidden(nd) { return !!nd && (!!hiddenKinds[nd.type] || !!hiddenGroups[nd.group] || (!!hiddenFlags.isolated && !NODE_DEG[nd.id]) || !!hiddenModules[nd.module]); }
  function edgeHidden(l) { return !!hiddenTypes[l.type] || nodeHidden(byId[l.source]) || nodeHidden(byId[l.target]); }
  function filteredNodes() { var n = 0; for (var i = 0; i < N.length; i++) if (!nodeHidden(N[i])) n++; return n; }
  function filteredEdges() { var n = 0; for (var i = 0; i < L.length; i++) if (!edgeHidden(L[i])) n++; return n; }
  function toggleInto(map, key, show) { if (show) delete map[key]; else map[key] = 1; }
  function filterOptions() {
    var groups = {};
    for (var i = 0; i < N.length; i++) groups[N[i].group] = (groups[N[i].group] || 0) + 1;
    var kinds = {};
    for (var k = 0; k < N.length; k++) kinds[N[k].type] = (kinds[N[k].type] || 0) + 1;
    var out = [
      { id: "types", label: "Relationship types",
        options: types.map(function (t) { return { value: t, count: byType[t] || 0, color: col(t), dash: STRUCTURAL[t] ? "solid" : "dashed" }; }),
        hidden: function (v) { return !!hiddenTypes[v]; },
        set: function (v, show) { toggleInto(hiddenTypes, v, show); changed(); } },
      { id: "languages", label: "Languages",
        options: Object.keys(groups).sort().map(function (g) { return { value: g, count: groups[g], color: langColor(g) }; }),
        hidden: function (v) { return !!hiddenGroups[v]; },
        set: function (v, show) { toggleInto(hiddenGroups, v, show); changed(); } },
      { id: "kinds", label: "Symbol kinds",
        options: Object.keys(kinds).sort().map(function (t) { return { value: t, count: kinds[t] }; }),
        hidden: function (v) { return !!hiddenKinds[v]; },
        set: function (v, show) { toggleInto(hiddenKinds, v, show); changed(); } },
      // The regions are the map's own vocabulary now, so they get a control too: a
      // module the reader is not working on can be turned off without a scope change.
      { id: "modules", label: "Modules",
        options: MODULES.map(function (m) { return { value: m, count: (MODULE_MEMBERS[m] || []).length }; }),
        hidden: function (v) { return !!hiddenModules[v]; },
        set: function (v, show) { toggleInto(hiddenModules, v, show); changed(); } }
    ];
    if (isolatedCount > 0) out.push({ id: "connectivity", label: "Connectivity",
      options: [{ value: "isolated", count: isolatedCount }],
      hidden: function (v) { return !!hiddenFlags[v]; },
      set: function (v, show) { toggleInto(hiddenFlags, v, show); changed(); } });
    return out;
  }
  /** The region links this frame is drawing, and where they run on screen.
   *
   *  The overview draws a summary instead of every cross-region edge, and a summary that
   *  can only be SEEN is a summary that cannot be checked. This is the same list the
   *  canvas strokes, with each link's midpoint in canvas coordinates, so the sentence in
   *  the readout has data behind it. */
  function regionLinks() {
    var out = [];
    for (var li = 0; li < lastBundles.length; li++) {
      var lb = lastBundles[li], lc = lastCent[lb.a], ld = lastCent[lb.b];
      if (!lc || !ld) continue;
      out.push({
        key: lb.key, a: lb.a, b: lb.b,
        count: lb.count, rows: lb.rows,
        type: lb.dominantRelationship || lb.type, heaviest: lb.heaviest,
        from: { x: lc[0], y: lc[1] }, to: { x: ld[0], y: ld[1] },
        mid: { x: (lc[0] + ld[0]) / 2, y: (lc[1] + ld[1]) / 2 },
      });
    }
    return out;
  }
  function viewState() {
    return { visibleNodes: filteredNodes(), totalNodes: N.length, visibleEdges: filteredEdges(), totalEdges: L.length,
             // The summary, so the sidebar's live line can say that the canvas is
             // drawing region links rather than the individual cross-region edges.
             regionLinks: lastBundles.length, linkPairs: lastPairs, crossRegionEdgesOnFrame: lastCross,
             zoom: view.k,
             // A selected link names the two regions, because "regionLink" is the kind of
             // thing it is and not the answer to "what did I just pick".
             selected: sel ? (sel.name || (sel.kind === "regionLink" ? sel.a + " to " + sel.b : null) || sel.type || null) : null,
             // Which layout is on screen and where the relationship box is, so the sidebar
             // (or a reader checking the picture) can read both rather than infer them.
             layout: LAYOUT, panel: panelState(), onScreen: onScreenRows() };
  }
  function notify() { /* the shell polls state(); a cross-frame event would be redundant */ }
  function changed() { grid = null; draw(); if (!userMoved) fitAll(); notify(); }
  /** The rows the sidebar's On screen line prints, in THIS view's own words.
   *
   * MEASURED in the sidebar's own source and in the browser gate: this sentence used to be
   * composed by the SHELL, out of st.visibleNodes / st.visibleEdges / st.regionLinks -- so
   * the mount had to know what a region link is, and a view mounted in place of the graph
   * would have been described in the graph's vocabulary and its own counts. It does not
   * have to: the view publishes the rows it wants printed and the shell prints them, which
   * is the same division of labour the census already uses.
   */
  function onScreenRows() {
    var shownNodes = filteredNodes(), shownEdges = filteredEdges();
    var out = [row("nodes", shownNodes + " of " + N.length), row("edges", shownEdges + " of " + L.length)];
    var hidden = (N.length - shownNodes) + (L.length - shownEdges);
    if (hidden > 0) out.push({ label: "", value: hidden + " hidden by filters", warn: true });
    // The overview draws a REGION LINK per region pair rather than each cross-region edge,
    // so this line and the ~40 lines on the canvas would otherwise contradict each other.
    // MEASURED in the artifact: the sidebar is where a reader checks what is on screen, so
    // the reconciliation belongs here and not only in the frame's own readout.
    if (lastBundles.length > 0) {
      out.push({ label: "edges on screen", tone: "plain", value: lastBundles.length + (lastBundles.length === 1 ? " region link stands" : " region links stand") +
        " for " + lastCross + " cross-region edges" + (lastPairs > lastBundles.length ? " (heaviest " + lastBundles.length + " of " + lastPairs + " pairs)" : "") });
    }
    out.push(row("layout", LAYOUT));
    // A selected link names the two regions, because "regionLink" is the kind of thing it
    // is and not the answer to "what did I just pick".
    var name = sel ? (sel.name || (sel.kind === "regionLink" ? sel.a + " to " + sel.b : null) || sel.type || null) : null;
    if (name) out.push(row("selected", name));
    return out;
  }
  window.__bbView = {
    kind: "graph",
    title: "Architecture Map",
    subtitle: "bb_visualize \\u00b7 self-contained \\u00b7 no network",
    census: censusRows,
    note: excludedNote,
    legend: legendRows,
    encoding: encodingRows,
    filters: filterOptions,
    state: viewState,
    hint: "drag to pan \xB7 scroll to zoom \xB7 click a node to focus, an edge to frame both ends, double-click a node to fill the view with its neighbours",
    links: regionLinks,
    // The layouts this document can draw, and which one is on screen. Published so the
    // sidebar can offer the choice -- and so the choice can be CHECKED, rather than
    // inferred from what the pixels happen to look like.
    layouts: function () { return [
      { value: "regions", label: "Regions", hint: "group symbols into the directory they live in: named pods, and one dotted region link per region pair at the overview" },
      { value: "force", label: "Force", hint: "no directories: one force layout, no pods and no region links, every edge drawn as itself" }
    ]; },
    layout: function () { return LAYOUT; },
    setLayout: function (next) {
      var mode = next === "force" ? "force" : "regions";
      if (mode === LAYOUT) return LAYOUT;
      LAYOUT = mode;
      document.documentElement.setAttribute("data-bb-layout", LAYOUT);
      // A picked region link does not exist in the other layout: drop the pick rather
      // than keep a panel open about a line that is no longer on the screen.
      sel = null; hover = null; selLinkKey = null; hoverLinkKey = null;
      show(null);
      restartLayout();
      return LAYOUT;
    },
    // Where the box sits and whether it is collapsed: the reader's state, published for
    // the same reason the links are -- a state that can only be seen cannot be checked.
    panel: panelState,
    setPanel: setPanel,
    data: function () { return G; },
    fit: function () { fitAll(); },
    reset: function () { hiddenTypes = {}; hiddenGroups = {}; hiddenKinds = {}; hiddenFlags = {}; hiddenModules = {}; selLinkKey = null; hoverLinkKey = null; changed(); },
    saveHtml: function () { return saveSelf("bb-architecture-map.html"); }
  };
  // The grid and the adjacency table need settled positions, so they are built
  // once the layout reports done and rebuilt if it is still running when the first
  // frame is painted.
  buildAdjacency();
  function ensureIndexes() { if (!grid) buildGrid(); }
  if (lay && lay.done()) ensureIndexes();
  else if (progressEl) {
    var waited = 0;
    var idxTimer = setInterval(function () {
      waited += 120;
      if (!lay || lay.done()) { ensureIndexes(); clearInterval(idxTimer) }
      else if (waited > 30000) { ensureIndexes(); clearInterval(idxTimer) }
    }, 120);
  }
  window.addEventListener("resize", function () { resize(); if (!userMoved) fitAll(); else draw(); notify(); });
  resize(); draw();
  notify();
  if (N.length === 0) {
    var emptyEl = document.getElementById("shown");
    if (emptyEl) { emptyEl.style.display = "block"; emptyEl.textContent = "no nodes in this slice"; }
  }
})();
`]);
function renderDocument(opts) {
  const css = opts.css ?? MAP_CSS;
  const body = opts.body ?? MAP_BODY;
  const script = opts.script ?? MAP_SCRIPT;
  const layout = opts.layout === "force" ? "force" : "regions";
  const payload = opts.payload.replace(/</g, "\\u003c");
  const doc = [
    "<!DOCTYPE html>",
    `<html lang="en" data-bb-view="graph" data-bb-layout="${layout}">`,
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>",
    opts.title,
    "</title>",
    "<style>",
    css,
    "</style>",
    "</head>",
    "<body>",
    body,
    '<script id="bb-graph-data" type="application/json">',
    payload,
    "</script>",
    "<script>",
    script,
    "</script>",
    "</body>",
    "</html>"
  ].join("\n");
  return doc;
}
function assertRendererParses(script) {
  try {
    new Function(script);
  } catch (e) {
    throw new Error(
      "bb_visualize: the map renderer failed to compile (" + String(e) + "). This is a bug in the renderer source, not in the data."
    );
  }
}

// src/ast/dependency-graph-visualizer.ts
var log = create({ service: "dependency-graph-visualizer" });
var DependencyGraphVisualizer;
((DependencyGraphVisualizer2) => {
  function noiseRule(options = {}) {
    const DEFAULT_EXCLUDE_SEGMENTS = [
      "node_modules",
      ".git",
      ".next",
      ".turbo",
      ".cache",
      "coverage",
      "dist",
      "build",
      "out",
      "target",
      "vendor",
      "__pycache__"
    ];
    const DEFAULT_EXCLUDE_SUFFIXES = [".d.ts", ".min.js", ".map"];
    const TEST_SEGMENTS = ["test", "tests", "spec", "specs", "__tests__", "testdata"];
    const excludeSegments = options?.excludePatterns ? options.excludePatterns.map((p) => p.toLowerCase()) : DEFAULT_EXCLUDE_SEGMENTS;
    const includeTestFiles = options?.includeTests !== false;
    const removalFor = (candidate) => {
      const parts = candidate.toLowerCase().split("/").filter(Boolean);
      for (const seg of excludeSegments) {
        if (parts.includes(seg)) return { kind: "segment", name: seg };
      }
      const leaf = parts.length > 0 ? parts[parts.length - 1] : "";
      for (const suffix of DEFAULT_EXCLUDE_SUFFIXES) {
        if (leaf.endsWith(suffix)) return { kind: "suffix", name: suffix };
      }
      if (!includeTestFiles) {
        for (const seg of TEST_SEGMENTS) {
          if (parts.includes(seg)) return { kind: "tests", name: "test-sources" };
        }
        if (/(?:^|[._-])(?:test|spec)\.[a-z0-9]+$/.test(leaf)) return { kind: "tests", name: "test-sources" };
      }
      return null;
    };
    return { removalFor, patterns: excludeSegments, suffixes: DEFAULT_EXCLUDE_SUFFIXES, includesTestFiles: includeTestFiles };
  }
  DependencyGraphVisualizer2.noiseRule = noiseRule;
  function generateGraphData(symbols, relationships, options = {}) {
    log.info("\u{1F310} Generating Polyglot Dependency Graph Data...");
    const linkCount = {};
    for (const rel of relationships) {
      if (!rel.source_id || !rel.target_id) continue;
      linkCount[rel.source_id] = (linkCount[rel.source_id] || 0) + 1;
      linkCount[rel.target_id] = (linkCount[rel.target_id] || 0) + 1;
    }
    const DEFAULT_EXCLUDE_SEGMENTS = [
      "node_modules",
      ".git",
      ".next",
      ".turbo",
      ".cache",
      "coverage",
      "dist",
      "build",
      "out",
      "target",
      "vendor",
      "__pycache__"
    ];
    const DEFAULT_EXCLUDE_SUFFIXES = [".d.ts", ".min.js", ".map"];
    const excludeSegments = options?.excludePatterns ? options.excludePatterns.map((p) => p.toLowerCase()) : DEFAULT_EXCLUDE_SEGMENTS;
    const includeTestFiles = options?.includeTests !== false;
    const TEST_SEGMENTS = ["test", "tests", "spec", "specs", "__tests__", "testdata"];
    const exclusionRule = (candidate) => {
      const parts = candidate.toLowerCase().split("/").filter(Boolean);
      for (const seg of excludeSegments) {
        if (parts.includes(seg)) return { kind: "segment", name: seg };
      }
      const leaf = parts.length > 0 ? parts[parts.length - 1] : "";
      for (const suffix of DEFAULT_EXCLUDE_SUFFIXES) {
        if (leaf.endsWith(suffix)) return { kind: "suffix", name: suffix };
      }
      if (!includeTestFiles) {
        for (const seg of TEST_SEGMENTS) {
          if (parts.includes(seg)) return { kind: "tests", name: "test-sources" };
        }
        if (/(?:^|[._-])(?:test|spec)\.[a-z0-9]+$/.test(leaf)) return { kind: "tests", name: "test-sources" };
      }
      return null;
    };
    let validNodes = [];
    let excludedCount = 0;
    const excludedByPattern = /* @__PURE__ */ new Map();
    const excludedByRule = /* @__PURE__ */ new Map();
    for (const sym of symbols) {
      const filePath = sym.file || sym.filePath || "";
      const id = sym.id || "";
      const removal = exclusionRule(filePath) ?? exclusionRule(id);
      if (removal) {
        excludedCount++;
        if (removal.kind === "segment") {
          excludedByPattern.set(removal.name, (excludedByPattern.get(removal.name) ?? 0) + 1);
        } else {
          const key = removal.kind === "suffix" ? `build-suffix ${removal.name}` : removal.name;
          excludedByRule.set(key, (excludedByRule.get(key) ?? 0) + 1);
        }
        continue;
      }
      if (sym.symbol_type === "local" || sym.symbol_type === "variable") {
        const drawable = sym.has_edges == null ? Boolean(linkCount[id]) : Number(sym.has_edges) === 1;
        if (!drawable) continue;
      }
      validNodes.push({
        id: sym.id,
        name: sym.name || "unknown",
        group: sym.language || "unknown",
        val: 1 + (linkCount[id] || 0) * 0.5,
        // Scale node size by connections
        type: sym.symbol_type || "unknown",
        filePath: filePath || "unknown",
        // Carried straight from the index rather than recomputed, so the graph
        // keeps the same notion of importance and position the editor uses.
        ...sym.line_start != null ? { line: Number(sym.line_start) } : {},
        ...sym.line_end != null ? { lineEnd: Number(sym.line_end) } : {},
        ...sym.qualified_name ? { qualifiedName: String(sym.qualified_name) } : {},
        ...sym.gravity_score != null ? { gravity: Number(sym.gravity_score) } : {}
      });
    }
    const validNodeIds = new Set(validNodes.map((n) => n.id));
    const uniqueNodes = [];
    const seenNodes = /* @__PURE__ */ new Set();
    for (const node of validNodes) {
      if (!seenNodes.has(node.id)) {
        seenNodes.add(node.id);
        uniqueNodes.push(node);
      }
    }
    validNodes = uniqueNodes;
    const links = [];
    const seenLinks = /* @__PURE__ */ new Map();
    for (const rel of relationships) {
      if (!rel.source_id || !rel.target_id) continue;
      if (seenNodes.has(rel.source_id) && seenNodes.has(rel.target_id)) {
        const relType = rel.relationship_type || rel.type || "dependency";
        const linkKey = `${rel.source_id}->${rel.target_id}::${relType}`;
        const existing = seenLinks.get(linkKey);
        if (existing) {
          existing.occurrences = (existing.occurrences ?? 1) + 1;
          if (rel.row_id != null) (existing.rowIds ??= []).push(String(rel.row_id));
          if (rel.owner_cascade) existing.ownerCascade = true;
          if (rel.matched_member != null) (existing.matchedMembers ??= []).push(String(rel.matched_member));
        } else {
          seenLinks.set(linkKey, null);
          const link = {
            source: rel.source_id,
            target: rel.target_id,
            type: relType,
            color: getRelationshipColor(relType),
            label: relType
          };
          if (rel.row_id != null) link.rowId = String(rel.row_id);
          if (rel.id != null && rel.row_id == null) link.rowId = String(rel.id);
          if (rel.owner_cascade) link.ownerCascade = true;
          if (rel.matched_member != null) link.matchedMembers = [String(rel.matched_member)];
          if (rel.confidence != null) link.confidence = Number(rel.confidence);
          if (rel.evidence_tier != null) link.evidenceTier = String(rel.evidence_tier);
          if (rel.line_number != null) link.line = Number(rel.line_number);
          if (rel.is_cross_language != null) link.crossLanguage = Number(rel.is_cross_language) === 1;
          if (rel.is_cross_file != null) link.crossFile = Number(rel.is_cross_file) === 1;
          if (rel.bridge_mechanism != null) link.bridge = String(rel.bridge_mechanism);
          link.occurrences = 1;
          link.rowIds = link.rowId != null ? [link.rowId] : [];
          links.push(link);
          seenLinks.set(linkKey, link);
        }
      }
    }
    log.info(`\u2705 Graph Data Generated: ${validNodes.length} nodes, ${links.length} links`);
    return {
      nodes: validNodes,
      links,
      excluded: {
        symbols: excludedCount,
        byPattern: Object.fromEntries([...excludedByPattern.entries()].sort((a, b) => b[1] - a[1])),
        byRule: Object.fromEntries([...excludedByRule.entries()].sort((a, b) => b[1] - a[1])),
        suffixes: DEFAULT_EXCLUDE_SUFFIXES,
        patterns: excludeSegments,
        includesTestFiles: includeTestFiles
      }
    };
  }
  DependencyGraphVisualizer2.generateGraphData = generateGraphData;
  function generateHTML(graphData, options) {
    assertRendererParses(MAP_SCRIPT);
    const script = MAP_SCRIPT;
    return renderDocument({
      payload: JSON.stringify(graphData),
      title: options?.title ?? "Backbencher Architecture Map",
      viewLabel: options?.viewLabel ?? "Architecture Map",
      script,
      // The layout is written onto the document itself, like its view, so the file
      // declares how it is drawn wherever it is opened. A document that describes
      // itself is described correctly by whatever mounts it.
      layout: options?.layout ?? "regions"
    });
  }
  DependencyGraphVisualizer2.generateHTML = generateHTML;
  function getRelationshipColor(type) {
    switch (type) {
      case "calls":
        return "#5eead4";
      case "uses":
        return "#60a5fa";
      case "contains":
        return "#a78bfa";
      case "extends":
        return "#f472b6";
      case "implements":
        return "#34d399";
      case "instantiates":
        return "#fbbf24";
      case "imports":
      case "exports":
        return "#94a3b8";
      case "references":
        return "#fb923c";
      default:
        return "#64748b";
    }
  }
})(DependencyGraphVisualizer || (DependencyGraphVisualizer = {}));

// src/ast/visualization/studio-renderer.ts
var STUDIO_CSS = `
  :root {
    color-scheme: dark;
    --bg: #0b0c0f;
    --side: #121419;
    --ink: #f2efe9;
    --muted: #a9a49b;
    --faint: #7c776d;
    --line: rgba(242, 239, 233, .10);
    --line-2: rgba(242, 239, 233, .20);
    --accent: #e7b56a;
    --accent-soft: rgba(231, 181, 106, .12);
    --warn: #e7b56a;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; background: var(--bg); color: var(--ink);
    font: 12.5px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    overflow: hidden; -webkit-font-smoothing: antialiased; }
  #workbench { display: grid; grid-template-columns: 336px minmax(0, 1fr); height: 100%; }
  #side { border-right: 1px solid var(--line); background: linear-gradient(180deg, #14161c, #0e1015);
    overflow-y: auto; overscroll-behavior: contain; padding: 22px 20px 18px; }
  #content { position: relative; min-width: 0; }
  #view { width: 100%; height: 100%; border: 0; display: block; background: var(--bg); }

  /* \u2500\u2500 brand \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
  #brand { padding-bottom: 16px; }
  #brand .mark { color: var(--accent); font-size: 10px; letter-spacing: .22em; font-weight: 700; }
  #brand h1 { margin: 9px 0 3px; font-size: 17px; font-weight: 600; letter-spacing: -.01em; }
  #brand p { margin: 0; color: var(--faint); font-size: 11px; }

  /* \u2500\u2500 sections \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
  .sec { padding: 14px 0; border-top: 1px solid var(--line); }
  .secLabel { margin: 0 0 10px; font-size: 10px; font-weight: 600; letter-spacing: .17em;
    text-transform: uppercase; color: var(--faint); }
  .hide { display: none !important; }

  /* \u2500\u2500 mode \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
  #modes { display: grid; grid-template-columns: 1fr; gap: 6px; }
  .mode { display: flex; align-items: center; justify-content: center; gap: 6px; cursor: pointer;
    font: inherit; font-size: 11.5px; color: var(--muted); background: transparent;
    border: 1px solid var(--line); border-radius: 9px; padding: 9px 6px; }
  .mode:hover { color: var(--ink); border-color: var(--line-2); }
  .mode.active { color: var(--ink); border-color: rgba(231, 181, 106, .5); background: var(--accent-soft); }
  .mode .glyph { color: var(--accent); font-size: 12px; }

  /* \u2500\u2500 layout choice \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
  /* The graph has two arrangements, and which one a reader wants is their call:
     the region map names the project's parts, and the plain force graph is the honest
     shape when those parts do not fall along directory lines. Both are here. */
  #layouts { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .lay { font: inherit; font-size: 11.5px; color: var(--muted); cursor: pointer; text-align: center;
    background: transparent; border: 1px solid var(--line); border-radius: 9px; padding: 9px 6px; }
  .lay:hover { color: var(--ink); border-color: var(--line-2); }
  .lay.active { color: var(--ink); border-color: rgba(231, 181, 106, .5); background: var(--accent-soft); }
  .layHint { margin: 9px 0 0; color: var(--faint); font-size: 10.5px; line-height: 1.5; }

  /* \u2500\u2500 live state \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
  .live { color: var(--muted); font-variant-numeric: tabular-nums; }
  .live b { color: var(--ink); font-weight: 600; }
  .live .sep { color: var(--faint); padding: 0 5px; }
  /* A caveat the view marked as one, and an explanation that belongs in the same breath as
     the counts around it. Neither may be as loud as a headline number. */
  .live .warn { color: var(--warn); }
  .live .plain { color: var(--muted); }

  /* \u2500\u2500 census \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
  .kv { display: grid; gap: 3px; font-variant-numeric: tabular-nums; }
  .kv .row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
  .kv .v { font-weight: 600; }
  .kv .k { color: var(--muted); text-align: right; }
  .kv .warn .v { color: var(--warn); }
  .note { margin: 10px 0 0; color: var(--faint); font-size: 11px; line-height: 1.5; }

  /* \u2500\u2500 filters \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
  .fgroup + .fgroup { margin-top: 14px; }
  .fhead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 7px; }
  .flab { color: var(--ink); font-size: 12px; }
  .fclear { font: inherit; font-size: 11px; color: var(--faint); background: none; border: 0;
    border-bottom: 1px dashed var(--line-2); cursor: pointer; padding: 0 0 1px; }
  .fclear:hover { color: var(--accent); border-bottom-color: var(--accent); }
  .fopts { display: flex; flex-wrap: wrap; gap: 5px; }
  .fopt { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; font: inherit;
    font-size: 11px; color: var(--ink); background: rgba(255, 255, 255, .03);
    border: 1px solid var(--line); border-radius: 999px; padding: 4px 9px; }
  .fopt:hover { border-color: var(--line-2); }
  .fopt .sw { width: 8px; height: 8px; border-radius: 50%; background: var(--faint); flex: none; }
  .fopt .sw.line { width: 16px; height: 0; border-top: 2px solid currentColor; border-radius: 0; }
  .fopt .sw.dashed { border-top-style: dashed; }
  .fopt .ct { color: var(--faint); font-variant-numeric: tabular-nums; }
  .fopt.off { color: var(--faint); background: none; }
  .fopt.off .sw { opacity: .3; }
  .fopt.off .ct { opacity: .5; }

  /* \u2500\u2500 encoding key \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
  .key { display: grid; gap: 6px; }
  .krow { display: flex; align-items: center; gap: 9px; color: var(--muted); font-size: 11.5px; }
  .krow .dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
  .krow .ring { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid; background: none; flex: none; }
  .krow .bar { width: 22px; height: 0; border-top-width: 2px; border-top-style: solid; flex: none; }
  .krow .langs { width: 14px; height: 9px; border-radius: 3px; flex: none;
    background: conic-gradient(#5eead4 0 25%, #a78bfa 0 50%, #fbbf24 0 75%, #60a5fa 0); }

  /* \u2500\u2500 actions \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
  .actions { display: flex; gap: 6px; }
  .act { flex: 1; font: inherit; font-size: 11.5px; color: var(--ink); cursor: pointer;
    background: rgba(255, 255, 255, .03); border: 1px solid var(--line); border-radius: 8px; padding: 8px 6px; }
  .act:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
  .act:disabled { color: var(--faint); cursor: default; opacity: .5; }

  /* \u2500\u2500 downloads \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
  .dls { display: grid; gap: 6px; }
  .dl { display: block; width: 100%; text-align: left; font: inherit; cursor: pointer;
    background: rgba(255, 255, 255, .03); border: 1px solid var(--line); border-radius: 9px;
    padding: 8px 10px; color: var(--ink); }
  .dl b { display: block; font-size: 11.5px; font-weight: 600; }
  .dl span { display: block; color: var(--faint); font-size: 10.5px; margin-top: 1px; }
  .dl:hover:not(:disabled) { border-color: var(--accent); }
  .dl:hover:not(:disabled) b { color: var(--accent); }
  .dl:disabled { opacity: .38; cursor: default; }

  #status { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--line);
    color: var(--faint); font-size: 10.5px; }
  #status.flash { color: var(--accent); }

  @media (max-width: 900px) {
    #workbench { grid-template-columns: 1fr; grid-template-rows: minmax(200px, 42vh) minmax(0, 1fr); }
    #side { border-right: 0; border-bottom: 1px solid var(--line); }

  }
`;
function escapeScript(value) {
  return value.replace(/</g, "\\u003c");
}
function renderVisualizationStudio(documents) {
  const payload = escapeScript(JSON.stringify({ graph: documents.graph }));
  const script = `
    (function () {
      var docs = JSON.parse(document.getElementById("bb-studio-data").textContent);
      var frame = document.getElementById("view");
      var modesEl = document.getElementById("modes");
      var buttons = Array.prototype.slice.call(document.querySelectorAll(".mode"));
      var titleEl = document.getElementById("viewTitle");
      var subEl = document.getElementById("viewSub");
      var liveEl = document.getElementById("live");
      var censusEl = document.getElementById("census");
      var noteEl = document.getElementById("note");
      var viewNoteEl = document.getElementById("viewNote");
      var fallbackEl = document.getElementById("fallback");
      var filtersEl = document.getElementById("filters");
      var encodingEl = document.getElementById("encoding");
      var filterSection = document.getElementById("filterSection");
      var encodingSection = document.getElementById("encodingSection");
      var actionSection = document.getElementById("actionSection");
      var layoutSection = document.getElementById("layoutSection");
      var layoutsEl = document.getElementById("layouts");
      var layoutHintEl = document.getElementById("layoutHint");
      var fitBtn = document.getElementById("fit");
      var clearBtn = document.getElementById("clear");
      var statusEl = document.getElementById("status");
      var dlButtons = Array.prototype.slice.call(document.querySelectorAll(".dl"));
      var labels = { graph: "Graph" };
      var liveTimer = 0;
      // The arrangement the READER picked, held by the page rather than by the mount. The
      // documents are static strings, so without this a trip to another mode and back
      // would hand them the layout the file was generated with and quietly undo their
      // choice -- a switch that forgets is a switch the reader has to work twice.
      var chosenLayout = null;

      // WHICH DOCUMENT IS IN THE FRAME, read from the document itself.
      //
      // The sidebar used to key its geometry off the SLOT it had mounted, and the two
      // can disagree the moment a document arrives in the wrong slot. Every renderer
      // declares data-bb-view on its own <html>, and the panel reads that first, so a
      // document that describes itself is described correctly wherever it lands.
      function documentView() {
        var doc = frame.contentDocument;
        var declared = doc && doc.documentElement && doc.documentElement.getAttribute("data-bb-view");
        return declared || frame.dataset.mode;
      }
      /** The mounted view's published API, or null for a view that has none yet. */
      function api() {
        try {
          var win = frame.contentWindow;
          return (win && win.__bbView) || null;
        } catch (e) { return null; }
      }
      function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }
      function span(cls, text) { var s = document.createElement("span"); s.className = cls; if (text != null) s.textContent = text; return s; }

      // \u2500\u2500 the live line: what the view actually holds right now \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      // \u2500\u2500 the live line: what the VIEW says is on screen right now \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      //
      // The rows come from the view, in the view's own words. The line used to be composed
      // HERE, out of st.visibleNodes, st.visibleEdges and st.regionLinks, so the shell had to
      // know what a region link was. A view publishes state(); it can publish what to print
      // with it.
      function updateLive() {
        var view = api();
        if (!view || !view.state) { liveEl.textContent = "\\u2014"; return; }
        var rows = view.state().onScreen || [];
        clear(liveEl);
        if (!rows.length) { liveEl.textContent = "\\u2014"; return; }
        rows.forEach(function (r, i) {
          if (i) liveEl.appendChild(span("sep", "\\u00b7"));
          // Three tones, because the view distinguishes them: a headline count (label, bold
          // value), an explanation that belongs in the same breath (plain), and a caveat the
          // reader should notice (warn). A row marked as a caveat must not be the loudest
          // thing in the line.
          var cls = r.warn ? "warn" : r.tone === "plain" ? "plain" : "";
          if (r.label) liveEl.appendChild(span(cls, r.label + " "));
          if (cls) liveEl.appendChild(span(cls, String(r.value)));
          else liveEl.appendChild(bold(r.value));
        });
      }
      function bold(text) { var b = document.createElement("b"); b.textContent = text; return b; }

      // \u2500\u2500 the census and the exclusion note, straight from the view \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      function renderData(view) {
        clear(censusEl);
        clear(noteEl);
        if (!view || !view.census) { censusEl.className = "kv"; return; }
        censusEl.className = "kv";
        (view.census() || []).forEach(function (row) {
          var el = document.createElement("div");
          el.className = "row" + (row.warn ? " warn" : "");
          var v = span("v", String(row.value));
          var k = span("k", row.label);
          el.appendChild(v); el.appendChild(k);
          censusEl.appendChild(el);
        });
        if (view.note) noteEl.textContent = view.note();
      }

      // \u2500\u2500 filters: this is the "other instructions like relationship types" the
      //    reader asked to keep beside the graph rather than in a corner of it \u2500\u2500
      function renderFilters(view) {
        clear(filtersEl);
        var list = (view && view.filters && view.filters()) || [];
        list.forEach(function (f) {
          var group = document.createElement("div");
          group.className = "fgroup";
          var head = document.createElement("div");
          head.className = "fhead";
          head.appendChild(span("flab", f.label));
          var all = document.createElement("button");
          all.type = "button";
          all.className = "fclear";
          all.textContent = "all";
          all.addEventListener("click", function () {
            f.options.forEach(function (o) { if (f.hidden(o.value)) f.set(o.value, true); });
            renderFilters(view); updateLive();
          });
          head.appendChild(all);
          group.appendChild(head);
          var opts = document.createElement("div");
          opts.className = "fopts";
          f.options.forEach(function (o) {
            var hidden = f.hidden(o.value);
            var b = document.createElement("button");
            b.type = "button";
            b.className = "fopt" + (hidden ? " off" : "");
            b.setAttribute("aria-pressed", hidden ? "false" : "true");
            b.title = hidden ? o.value + " is hidden \\u2014 click to show" : o.value + " \\u2014 click to hide";
            var sw = span("sw" + (o.dash === "dashed" ? " dashed" : ""));
            if (o.color) sw.style.background = o.color;
            b.appendChild(sw);
            b.appendChild(span("fl", o.value));
            b.appendChild(span("ct", String(o.count)));
            b.addEventListener("click", function () {
              f.set(o.value, f.hidden(o.value));
              renderFilters(view);
              updateLive();
            });
            opts.appendChild(b);
          });
          group.appendChild(opts);
          filtersEl.appendChild(group);
        });
        filterSection.classList.toggle("hide", !list.length);
      }

      // \u2500\u2500 the layout choice: the graph view's own arrangement, offered where the
      //    reader is already looking. A view that publishes no layouts hides this
      //    section entirely, because a switch that switches nothing is a lie.
      function renderLayouts(view) {
        clear(layoutsEl);
        var list = (view && view.layouts && view.layouts()) || [];
        layoutSection.classList.toggle("hide", !list.length);
        if (!list.length) { layoutHintEl.textContent = ""; return; }
        var current = (view.layout && view.layout()) || "regions";
        list.forEach(function (l) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "lay" + (l.value === current ? " active" : "");
          b.textContent = l.label;
          b.setAttribute("aria-pressed", l.value === current ? "true" : "false");
          b.title = l.hint || l.label;
          b.addEventListener("click", function () {
            var v = api();
            chosenLayout = l.value;
            if (v && v.setLayout) v.setLayout(l.value);
            refresh();
            flash("layout: " + l.label);
          });
          layoutsEl.appendChild(b);
        });
        var active = list.filter(function (l) { return l.value === current; })[0] || list[0];
        layoutHintEl.textContent = active && active.hint ? active.hint : "";
      }

      // \u2500\u2500 the encoding key \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      function renderEncoding(view) {
        clear(encodingEl);
        var rows = (view && view.encoding && view.encoding()) || [];
        rows.forEach(function (r) {
          var row = document.createElement("div");
          row.className = "krow";
          var sw;
          if (r.color === "lang") sw = span("langs");
          else if (r.swatch === "ring") { sw = span("ring"); sw.style.borderColor = r.color; }
          else if (r.swatch === "line") { sw = span("bar"); sw.style.borderTopColor = r.color; }
          else { sw = span("dot"); sw.style.background = r.color; }
          row.appendChild(sw);
          row.appendChild(span("", r.text));
          encodingEl.appendChild(row);
        });
        encodingSection.classList.toggle("hide", !rows.length);
      }

      // \u2500\u2500 downloads \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      function download(name, text, mime) {
        try {
          var blob = new Blob([text], { type: mime });
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url;
          a.download = name;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
          flash("saved " + name);
        } catch (e) {
          flash("this frame refused the download \\u2014 use the browser Save command");
        }
      }
      function csvCell(value) {
        var s = value == null ? "" : String(value);
        return /[",\\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }
      function csv(headers, rows) {
        return headers.join(",") + "\\n" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\\n") + "\\n";
      }
      function downloadData(kind) {
        var view = api();
        var data = view && view.data ? view.data() : null;
        if (!data) { flash("this view has no data port yet \\u2014 its sidebar pass is next"); return; }
        if (kind === "json") { download("bb-visualize-data.json", JSON.stringify(data, null, 2), "application/json"); return; }
        if (kind === "nodes") {
          download("bb-visualize-nodes.csv", csv(
            ["id", "name", "type", "language", "file", "line", "lineEnd", "qualifiedName", "gravity", "stale"],
            (data.nodes || []).map(function (n) { return [n.id, n.name, n.type, n.group, n.filePath, n.line, n.lineEnd, n.qualifiedName, n.gravity, n.stale === true]; }),
          ), "text/csv");
          return;
        }
        download("bb-visualize-edges.csv", csv(
          ["source", "target", "type", "occurrences", "confidence", "evidenceTier", "crossLanguage", "stale", "rowId"],
          (data.links || []).map(function (l) { return [l.source, l.target, l.type, l.occurrences, l.confidence, l.evidenceTier, l.crossLanguage === true, l.stale === true, l.rowId]; }),
        ), "text/csv");
      }
      /** Which download ports the mounted view actually has.
       *
       *  Empty is not the same as absent: a view with no edges is asked for its links and
       *  answers with an empty list, which means "there is nothing to download", while a view
       *  with no data port at all means "this is not built yet". The two are reported
       *  differently on the buttons. */
      function dataPorts(view) {
        try {
          var d = view.data();
          return { json: !!d, nodes: !!(d && d.nodes && d.nodes.length), edges: !!(d && d.links && d.links.length) };
        } catch (e) { return null; }
      }
      function flash(message) {
        statusEl.textContent = message;
        statusEl.classList.add("flash");
        setTimeout(function () { statusEl.classList.remove("flash"); statusEl.textContent = labels[frame.dataset.mode] + " view loaded"; }, 3200);
      }

      // \u2500\u2500 rebuild everything the sidebar shows for the mounted document \u2500\u2500\u2500\u2500
      function refresh() {
        var view = api();
        var declared = documentView();
        var label = labels[declared] || "View";
        titleEl.textContent = (view && view.title) || label;
        subEl.textContent = (view && view.subtitle) || "bb_visualize \\u00b7 self-contained \\u00b7 no network";
        renderData(view);
        renderFilters(view);
        renderLayouts(view);
        // A mount that came back in the other arrangement is corrected here, and the
        // switch is re-rendered so the active chip is the one actually drawing.
        if (declared === "graph" && chosenLayout && view && view.layout && view.setLayout && view.layout() !== chosenLayout) {
          view.setLayout(chosenLayout);
          renderLayouts(api());
        }
        renderEncoding(view);
        // The downloads are per PORT, not per view: a control that downloads an empty file
        // is a control that lies, so the port decides, and the title names which one is
        // missing and why.
        var ports = view && view.data ? dataPorts(view) : null;
        dlButtons.forEach(function (b) {
          var kind = b.dataset.dl;
          b.disabled = kind !== "page" && !(ports && ports[kind]);
          b.title = !b.disabled ? ""
            : !ports ? "this view publishes no data port yet"
            : kind === "edges" ? "this view draws no edges"
            : "this view has no " + kind + " port";
        });
        fitBtn.disabled = !(view && view.fit);
        clearBtn.disabled = !(view && view.reset);
        // The instruction line belongs to the VIEW, published as its hint port, for the same
        // reason the rows above do: the shell never holds a sentence about the drawing.
        viewNoteEl.textContent = (view && view.hint) || "";
        fallbackEl.hidden = !!view;
        if (!view) {
          // Accurate about what is on screen: with no API there is no census to print and no
          // data port to download, so the sections are EMPTY and the downloads disabled rather
          // than filled with another view's numbers.
          fallbackEl.textContent = label + " does not publish a sidebar API yet, so the census, the filters, the encoding key and the data downloads below are disabled rather than filled with another view's numbers \\u2014 they arrive in its own pass. The drawing and its own controls are in the frame.";
        }
        updateLive();
      }

      function mount(next) {
        frame.dataset.mode = next;
        frame.addEventListener("load", refresh, { once: true });
        frame.srcdoc = docs[next];
        buttons.forEach(function (button) {
          button.classList.toggle("active", button.dataset.mode === next);
          button.setAttribute("aria-selected", button.dataset.mode === next ? "true" : "false");
        });
        statusEl.textContent = labels[next] + " view loaded";
        if (liveTimer) clearInterval(liveTimer);
        liveTimer = setInterval(updateLive, 700);
      }

      buttons.forEach(function (button) {
        button.addEventListener("click", function () { mount(button.dataset.mode); });
      });
      fitBtn.addEventListener("click", function () { var v = api(); if (v && v.fit) v.fit(); });
      clearBtn.addEventListener("click", function () {
        var v = api();
        if (v && v.reset) v.reset();
        refresh();
      });
      dlButtons.forEach(function (button) {
        button.addEventListener("click", function () {
          var kind = button.dataset.dl;
          if (kind === "page") { download("bb-visualize.html", "<!DOCTYPE html>\\n" + document.documentElement.outerHTML, "text/html"); return; }
          downloadData(kind);
        });
      });
      mount("graph");
    }());
  `;
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Backbencher Visualizer</title>",
    "<style>",
    STUDIO_CSS,
    "</style>",
    "</head>",
    "<body>",
    '<main id="workbench">',
    '<aside id="side" aria-label="Visualization panel">',
    '<header id="brand">',
    '<div class="mark">BB / VISUALIZE</div>',
    '<h1 id="viewTitle">Graph</h1>',
    '<p id="viewSub">bb_visualize &middot; self-contained &middot; no network</p>',
    "</header>",
    '<section class="sec" id="modeSection">',
    '<h2 class="secLabel">Mode</h2>',
    '<div id="modes" role="tablist" aria-label="Visualization mode">',
    '<button class="mode active" type="button" role="tab" data-mode="graph" aria-selected="true"><span class="glyph">&#9678;</span>Graph</button>',
    "</div>",
    "</section>",
    // The layout choice sits directly under the mode, because it shapes the picture the
    // same way the mode does: which arrangement of the same facts is on screen. Its body
    // is built from the mounted view's own API, so a view with one arrangement (or none)
    // shows no switch.
    '<section class="sec" id="layoutSection">',
    '<h2 class="secLabel">Layout</h2>',
    '<div id="layouts"></div>',
    '<p class="layHint" id="layoutHint"></p>',
    "</section>",
    '<section class="sec" id="liveSection">',
    '<h2 class="secLabel">On screen</h2>',
    '<div id="live" class="live">&mdash;</div>',
    "</section>",
    '<section class="sec" id="dataSection">',
    '<h2 class="secLabel">Data</h2>',
    '<div id="census" class="kv"></div>',
    '<p id="note" class="note"></p>',
    '<p id="fallback" class="note" hidden></p>',
    "</section>",
    '<section class="sec" id="filterSection">',
    '<h2 class="secLabel">Filters</h2>',
    '<div id="filters"></div>',
    "</section>",
    '<section class="sec" id="encodingSection">',
    '<h2 class="secLabel">Encoding</h2>',
    '<div id="encoding" class="key"></div>',
    "</section>",
    '<section class="sec" id="actionSection">',
    '<h2 class="secLabel">View</h2>',
    '<div class="actions">',
    '<button class="act" id="fit" type="button">fit all</button>',
    '<button class="act" id="clear" type="button">show everything</button>',
    "</div>",
    // The whole instruction line lives HERE rather than drawn over the canvas. The view
    // ships the same sentence as a first-run hint that fades on the first gesture; the
    // reader asked for the screen to hold the drawing, the search and what changes, and
    // a permanent banner of instructions is none of those.
    '<p class="note" id="viewNote"></p>',
    "</section>",
    '<section class="sec" id="downloadSection">',
    '<h2 class="secLabel">Download</h2>',
    '<div class="dls">',
    '<button class="dl" type="button" data-dl="page"><b>page &middot; html</b><span>the whole viewer, offline</span></button>',
    '<button class="dl" type="button" data-dl="json"><b>data &middot; json</b><span>everything behind this picture</span></button>',
    '<button class="dl" type="button" data-dl="nodes"><b>nodes &middot; csv</b><span>one row per node or symbol</span></button>',
    '<button class="dl" type="button" data-dl="edges"><b>edges &middot; csv</b><span>one row per stored edge</span></button>',
    "</div>",
    "</section>",
    '<footer id="status" aria-live="polite">Graph view loaded</footer>',
    "</aside>",
    '<div id="content"><iframe id="view" title="Backbencher visualization"></iframe></div>',
    "</main>",
    '<script id="bb-studio-data" type="application/json">',
    payload,
    "</script>",
    "<script>",
    script,
    "</script>",
    "</body>",
    "</html>"
  ].join("\n");
}

// src/intelligence/visualization/visualization-engine.ts
var VIEW_NOTE = {
  graph: "the force-directed dependency map \u2014 nodes are symbols, sized by the index's own gravity"
};
var LAYOUT_NOTE = {
  regions: "nodes grouped into the DIRECTORY they live in, each region anchored, outlined and named, and an edge between two regions summarised as one dotted region link per pair (the reader can switch this at runtime in the generated page)",
  force: "no directories: one force layout, no region pods and no region links \u2014 every stored edge drawn as itself, capped at a zoom-dependent count with the readout naming the cap"
};
var LIKE_ESCAPE_CHAR = "\\";
function escapeLike3(value) {
  let escaped = "";
  for (const character of value) {
    if (character === LIKE_ESCAPE_CHAR || character === "%" || character === "_") escaped += LIKE_ESCAPE_CHAR;
    escaped += character;
  }
  return escaped;
}
function withoutTrailingSlash(value) {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}
var LIKE_ESCAPE = " ESCAPE '\\'";
function segmentPrefix(value) {
  return `${escapeLike3(value)}/%`;
}
function applyBound(label, value, fallback, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return { value: fallback, adjusted: null };
  const asked = Math.floor(n);
  const applied = Math.max(1, Math.min(max, asked));
  if (applied === asked) return { value: applied, adjusted: null };
  return {
    value: applied,
    adjusted: asked < 1 ? `${label}: ${asked} is below the accepted minimum 1 \u2014 applied ${applied} (accepted range 1..${max})` : `${label}: ${asked} is above the accepted ceiling ${max} \u2014 applied ${applied} (accepted range 1..${max})`
  };
}
function languageClause(request) {
  const wanted = request.languages?.filter((l) => typeof l === "string" && l.length > 0) ?? [];
  if (wanted.length === 0) return { where: "", params: [] };
  return {
    where: ` AND f.language IN (${wanted.map(() => "?").join(",")})`,
    params: wanted
  };
}
function kindClause(request) {
  const wanted = request.symbolKinds?.filter((kind) => typeof kind === "string" && kind.length > 0) ?? [];
  if (wanted.length === 0) return { where: "", params: [] };
  return {
    where: ` AND s.symbol_type IN (${wanted.map(() => "?").join(",")})`,
    params: wanted
  };
}
function edgesColumn() {
  return "EXISTS(SELECT 1 FROM brain_relationship r WHERE r.source_symbol_id=s.id) OR EXISTS(SELECT 1 FROM brain_relationship r WHERE r.target_symbol_id=s.id)";
}
function drawableClause() {
  return ` AND (s.symbol_type NOT IN ('local','variable') OR (${edgesColumn()}))`;
}
function countAvailableSymbols(raw, projectId, scope, target, request) {
  const stripped = withoutTrailingSlash(target);
  let where = "1=1";
  const params = [];
  if (scope === "file") {
    where = "(f.relative_path=? OR f.path=? OR f.relative_path LIKE ?" + LIKE_ESCAPE + ")";
    params.push(target, target, segmentPrefix(stripped));
  } else if (scope === "module") {
    where = "(f.relative_path LIKE ?" + LIKE_ESCAPE + " OR f.relative_path LIKE ?" + LIKE_ESCAPE + ")";
    params.push(segmentPrefix(stripped), segmentPrefix(stripped.split("/").pop() ?? stripped));
  } else if (scope === "symbol") {
    where = "(s.name=? OR s.qualified_name=?)";
    params.push(target, target);
  } else if (scope === "feature") {
    const needle = `%${escapeLike3(target.toLowerCase())}%`;
    where = "(lower(s.name) LIKE ?" + LIKE_ESCAPE + " OR lower(COALESCE(s.docstring,'')) LIKE ?" + LIKE_ESCAPE + ")";
    params.push(needle, needle);
  }
  const lang = languageClause(request);
  const kind = kindClause(request);
  const drawable = drawableClause();
  const needsFile = where !== "1=1" || lang.params.length > 0;
  const row = needsFile ? raw.prepare(
    `SELECT COUNT(*) AS c FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
            WHERE s.project_id = ? AND ${where}${lang.where}${kind.where}${drawable}`
  ).get(projectId, ...params, ...lang.params, ...kind.params) : raw.prepare(`SELECT COUNT(*) AS c FROM brain_symbol s WHERE s.project_id = ?${kind.where}${drawable}`).get(projectId, ...kind.params);
  return Number(row?.c ?? 0);
}
var CLASS_LIKE_TYPES = /* @__PURE__ */ new Set([
  "class",
  "struct",
  "interface",
  "enum",
  "trait",
  "type",
  "protocol",
  "object"
]);
function importanceOrder() {
  return "s.gravity_score DESC, s.line_start, s.id";
}
function scopedOrder(base) {
  return `${base}, s.id`;
}
function countNoiseExcludedSymbols(raw, projectId, scope, target, request) {
  const rule = DependencyGraphVisualizer.noiseRule({ excludePatterns: request.excludePatterns, includeTests: request.includeTests });
  const stripped = withoutTrailingSlash(target);
  let where = "1=1";
  const params = [];
  if (scope === "file") {
    where = "(f.relative_path=? OR f.path=? OR f.relative_path LIKE ?" + LIKE_ESCAPE + ")";
    params.push(target, target, segmentPrefix(stripped));
  } else if (scope === "module") {
    where = "(f.relative_path LIKE ?" + LIKE_ESCAPE + " OR f.relative_path LIKE ?" + LIKE_ESCAPE + ")";
    params.push(segmentPrefix(stripped), segmentPrefix(stripped.split("/").pop() ?? stripped));
  } else if (scope === "symbol") {
    where = "(s.name=? OR s.qualified_name=?)";
    params.push(target, target);
  } else if (scope === "feature") {
    const needle = `%${escapeLike3(target.toLowerCase())}%`;
    where = "(lower(s.name) LIKE ?" + LIKE_ESCAPE + " OR lower(COALESCE(s.docstring,'')) LIKE ?" + LIKE_ESCAPE + ")";
    params.push(needle, needle);
  }
  const lang = languageClause(request);
  const kind = kindClause(request);
  const rows = raw.prepare(
    `SELECT f.relative_path AS path, COUNT(*) AS symbols
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND ${where}${lang.where}${kind.where}
        GROUP BY f.relative_path`
  ).all(projectId, ...lang.params, ...kind.params, ...params);
  const byRule = {};
  let removed = 0;
  for (const row of rows) {
    const removal = rule.removalFor(String(row.path ?? ""));
    if (!removal) continue;
    const key = removal.kind === "segment" ? removal.name : removal.kind === "suffix" ? `build-suffix ${removal.name}` : removal.name;
    byRule[key] = (byRule[key] ?? 0) + Number(row.symbols);
    removed += Number(row.symbols);
  }
  return { removed, byRule, paths: rows.length };
}
async function visualizeProject(projectId, request = {}) {
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  const scope = request.scope ?? "project";
  const target = String(request.target ?? "");
  const nodeBound = applyBound("maxNodes", request.maxNodes, 200, 2e3);
  const linkBound = applyBound("maxLinks", request.maxLinks, 5e3, 2e4);
  const maxNodes = nodeBound.value;
  const maxLinks = linkBound.value;
  const requestedOffset = request.offset;
  const offset = typeof requestedOffset === "number" && Number.isInteger(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0;
  const offsetNote = requestedOffset != null && offset !== requestedOffset ? `offset ${JSON.stringify(requestedOffset)} is not a non-negative whole number; 0 applied` : null;
  const boundsAdjusted = [nodeBound.adjusted, linkBound.adjusted, offsetNote].filter((note) => note !== null);
  const fetchLimit = maxNodes * 2;
  const lang = languageClause(request);
  const kind = kindClause(request);
  const drawable = drawableClause();
  const hasEdges = `(${edgesColumn()})`;
  let symbols;
  const stripped = withoutTrailingSlash(target);
  const leaf = stripped.split("/").pop() ?? stripped;
  const needle = `%${escapeLike3(target.toLowerCase())}%`;
  if (scope === "file") symbols = raw.prepare(`SELECT s.id,s.name,s.qualified_name,s.symbol_type,s.line_start,s.line_end,s.gravity_score,f.language,f.relative_path AS file, (${edgesColumn()}) AS has_edges FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=?${lang.where}${kind.where}${drawable} AND (f.relative_path=? OR f.path=? OR f.relative_path LIKE ?${LIKE_ESCAPE}) ORDER BY ${scopedOrder("s.line_start")} LIMIT ? OFFSET ?`).all(projectId, ...lang.params, ...kind.params, target, target, segmentPrefix(stripped), fetchLimit, offset);
  else if (scope === "module") symbols = raw.prepare(`SELECT s.id,s.name,s.qualified_name,s.symbol_type,s.line_start,s.line_end,s.gravity_score,f.language,f.relative_path AS file, (${edgesColumn()}) AS has_edges FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=?${lang.where}${kind.where}${drawable} AND (f.relative_path LIKE ?${LIKE_ESCAPE} OR f.relative_path LIKE ?${LIKE_ESCAPE}) ORDER BY ${scopedOrder("f.relative_path,s.line_start")} LIMIT ? OFFSET ?`).all(projectId, ...lang.params, ...kind.params, segmentPrefix(stripped), segmentPrefix(leaf), fetchLimit, offset);
  else if (scope === "symbol") symbols = raw.prepare(`SELECT s.id,s.name,s.qualified_name,s.symbol_type,s.line_start,s.line_end,s.gravity_score,f.language,f.relative_path AS file, (${edgesColumn()}) AS has_edges FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=?${lang.where}${kind.where}${drawable} AND (s.name=? OR s.qualified_name=?) ORDER BY ${scopedOrder("s.line_start")} LIMIT ? OFFSET ?`).all(projectId, ...lang.params, ...kind.params, target, target, fetchLimit, offset);
  else if (scope === "feature") symbols = raw.prepare(`SELECT s.id,s.name,s.qualified_name,s.symbol_type,s.line_start,s.line_end,s.gravity_score,f.language,f.relative_path AS file, (${edgesColumn()}) AS has_edges FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=?${lang.where}${kind.where}${drawable} AND (lower(s.name) LIKE ?${LIKE_ESCAPE} OR lower(COALESCE(s.docstring,'')) LIKE ?${LIKE_ESCAPE}) ORDER BY ${importanceOrder()} LIMIT ? OFFSET ?`).all(projectId, ...lang.params, ...kind.params, needle, needle, fetchLimit, offset);
  else symbols = raw.prepare(`SELECT s.id,s.name,s.qualified_name,s.symbol_type,s.line_start,s.line_end,s.gravity_score,f.language,f.relative_path AS file, (${edgesColumn()}) AS has_edges FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=?${lang.where}${kind.where}${drawable} ORDER BY ${importanceOrder()} LIMIT ? OFFSET ?`).all(projectId, ...lang.params, ...kind.params, fetchLimit, offset);
  const ids = new Set(symbols.map((symbol) => symbol.id));
  let relationships;
  if (ids.size === 0) {
    relationships = [];
  } else {
    const idList = [...ids];
    const RELATIONSHIP_FETCH_CHUNK = 100;
    const targetPlaceholders = idList.map(() => "?").join(",");
    relationships = [];
    for (let start = 0; start < idList.length; start += RELATIONSHIP_FETCH_CHUNK) {
      const chunk2 = idList.slice(start, start + RELATIONSHIP_FETCH_CHUNK);
      relationships.push(
        ...raw.prepare(
          `SELECT id AS row_id,source_symbol_id AS source_id,target_symbol_id AS target_id,relationship_type,confidence,is_cross_language,is_cross_file,bridge_mechanism,line_number
               FROM brain_relationship
              WHERE project_id = ?
                AND source_symbol_id IN (${chunk2.map(() => "?").join(",")})
                AND target_symbol_id IN (${targetPlaceholders})`
        ).all(projectId, ...chunk2, ...idList)
      );
    }
  }
  let ownerCascade = { applied: false, owners: 0, membersScanned: 0, rowsFolded: 0, nodesAdded: 0, nodesDropped: 0, nodesFiltered: 0, foldedRowsWithoutDrawableCounterpart: 0, capped: false };
  const cascadeNodeIds = /* @__PURE__ */ new Set();
  const classOwners = ids.size === 0 ? [] : symbols.filter((symbol) => CLASS_LIKE_TYPES.has(String(symbol.symbol_type))).map((symbol) => symbol.id);
  const OWNER_SCAN_CAP = 500;
  const ownersCapped = classOwners.length > OWNER_SCAN_CAP;
  const ownersToScan = ownersCapped ? classOwners.slice(0, OWNER_SCAN_CAP) : classOwners;
  if (ownersToScan.length > 0) {
    const MEMBER_CAP = 3e3;
    const ownerPlaceholders = ownersToScan.map(() => "?").join(",");
    const selectedPlaceholders = [...ids].map(() => "?").join(",");
    const memberRows = raw.prepare(
      `SELECT r.source_symbol_id AS owner_id, r.target_symbol_id AS member_id, child.name AS member_name, child.symbol_type AS member_type
           FROM brain_relationship r JOIN brain_symbol child ON child.id = r.target_symbol_id
          WHERE r.project_id = ? AND r.relationship_type = 'contains'
            AND r.source_symbol_id IN (${ownerPlaceholders})
            AND r.target_symbol_id NOT IN (${selectedPlaceholders})
          LIMIT ?`
    ).all(projectId, ...ownersToScan, ...ids, MEMBER_CAP);
    const memberOwner = /* @__PURE__ */ new Map();
    for (const row of memberRows) {
      if (!memberOwner.has(String(row.member_id))) {
        memberOwner.set(String(row.member_id), { owner: String(row.owner_id), name: String(row.member_name), type: String(row.member_type) });
      }
    }
    let rowsFolded = 0;
    let capped = memberRows.length >= MEMBER_CAP || ownersCapped;
    let foldedRelationships = [];
    const counterpartIds = /* @__PURE__ */ new Set();
    if (memberOwner.size > 0) {
      const CASCADE_CAP = 2e4;
      const memberIds = [...memberOwner.keys()];
      const rowsOnMemberMap = /* @__PURE__ */ new Map();
      const MEMBER_ROW_CHUNK = 100;
      const selectRows = "SELECT id AS row_id,source_symbol_id AS source_id,target_symbol_id AS target_id,relationship_type,confidence,is_cross_language,is_cross_file,bridge_mechanism,line_number FROM brain_relationship WHERE project_id = ? AND relationship_type <> 'contains'";
      for (let start = 0; start < memberIds.length && rowsOnMemberMap.size < CASCADE_CAP; start += MEMBER_ROW_CHUNK) {
        const chunk2 = memberIds.slice(start, start + MEMBER_ROW_CHUNK);
        const placeholders2 = chunk2.map(() => "?").join(",");
        for (const row of raw.prepare(`${selectRows} AND source_symbol_id IN (${placeholders2})`).all(projectId, ...chunk2)) {
          if (rowsOnMemberMap.size >= CASCADE_CAP) break;
          rowsOnMemberMap.set(String(row.row_id), row);
        }
        for (const row of raw.prepare(`${selectRows} AND target_symbol_id IN (${placeholders2})`).all(projectId, ...chunk2)) {
          if (rowsOnMemberMap.size >= CASCADE_CAP) break;
          rowsOnMemberMap.set(String(row.row_id), row);
        }
      }
      const rowsOnMembers = [...rowsOnMemberMap.values()];
      const resolved = (id) => {
        const key = String(id);
        if (ids.has(key)) return { owner: key, member: null };
        const viaMember = memberOwner.get(key);
        return viaMember ? { owner: viaMember.owner, member: viaMember } : { owner: null, member: null };
      };
      const folded = [];
      for (const row of rowsOnMembers) {
        const source = resolved(row.source_id);
        const target2 = resolved(row.target_id);
        if (source.owner === null && target2.owner === null) continue;
        const foldedSource = source.owner ?? String(row.source_id);
        const foldedTarget = target2.owner ?? String(row.target_id);
        if (foldedSource === foldedTarget) continue;
        const via = source.member ?? target2.member;
        if (source.owner === null) counterpartIds.add(String(row.source_id));
        if (target2.owner === null) counterpartIds.add(String(row.target_id));
        folded.push({ ...row, source_id: foldedSource, target_id: foldedTarget, owner_cascade: 1, matched_member: via ? `${via.name}:${via.type}` : null });
      }
      foldedRelationships = folded;
      capped = capped || rowsOnMemberMap.size >= CASCADE_CAP;
    }
    let nodesAdded = 0;
    let nodesFiltered = 0;
    const budget = Math.max(0, fetchLimit - symbols.length);
    const wanted = [...counterpartIds].filter((id) => !ids.has(id));
    const chosen = wanted.slice(0, budget);
    if (wanted.length > chosen.length) capped = true;
    const allowedKinds = request.symbolKinds?.length ? new Set(request.symbolKinds.map((kind2) => kind2.toLowerCase())) : null;
    const allowedLanguages = request.languages?.length ? new Set(request.languages.map((language) => language.toLowerCase())) : null;
    const drawnCounterparts = /* @__PURE__ */ new Set();
    if (chosen.length > 0) {
      const chosenPlaceholders = chosen.map(() => "?").join(",");
      const extra = raw.prepare(
        `SELECT s.id,s.name,s.qualified_name,s.symbol_type,s.line_start,s.line_end,s.gravity_score,f.language,f.relative_path AS file
             FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
            WHERE s.project_id=?
              AND s.id IN (${chosenPlaceholders})`
      ).all(projectId, ...chosen);
      const kept = extra.filter((node) => (!allowedKinds || allowedKinds.has(String(node.symbol_type).toLowerCase())) && (!allowedLanguages || allowedLanguages.has(String(node.language ?? "").toLowerCase())));
      nodesFiltered = extra.length - kept.length;
      if (kept.length > 0) {
        symbols = symbols.concat(kept);
        for (const node of kept) {
          cascadeNodeIds.add(String(node.id));
          drawnCounterparts.add(String(node.id));
        }
        nodesAdded = kept.length;
      }
    }
    const foldedDrawable = foldedRelationships.filter((row) => (ids.has(String(row.source_id)) || drawnCounterparts.has(String(row.source_id))) && (ids.has(String(row.target_id)) || drawnCounterparts.has(String(row.target_id))));
    const foldedUndrawable = foldedRelationships.length - foldedDrawable.length;
    relationships = relationships.concat(foldedDrawable);
    rowsFolded = foldedDrawable.length;
    ownerCascade = { applied: true, owners: classOwners.length, membersScanned: memberOwner.size, rowsFolded, nodesAdded, nodesDropped: 0, nodesFiltered, foldedRowsWithoutDrawableCounterpart: foldedUndrawable, capped };
  }
  const filteredRelationships = relationships.filter((relationship) => !request.relationshipTypes?.length || request.relationshipTypes.includes(relationship.relationship_type));
  const graph = DependencyGraphVisualizer.generateGraphData(symbols, filteredRelationships, { excludePatterns: request.excludePatterns, includeTests: request.includeTests });
  const originalNodes = graph.nodes.length;
  const originalLinks = graph.links.length;
  const nodes = graph.nodes.slice(0, maxNodes);
  const nodeIds = new Set(nodes.map((node) => node.id));
  if (cascadeNodeIds.size > 0) {
    ownerCascade = { ...ownerCascade, nodesDropped: [...cascadeNodeIds].filter((id) => !nodeIds.has(id)).length };
  }
  const censusBy = (pick) => {
    const counts = {};
    for (const node of nodes) {
      const key = pick(node);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]));
  };
  const kindCensus = censusBy((node) => String(node.type ?? "unknown"));
  const languageCensus = censusBy((node) => String(node.group ?? "unknown"));
  const linksAmongReturnedNodes = graph.links.filter((link) => nodeIds.has(link.source) && nodeIds.has(link.target));
  const links = linksAmongReturnedNodes.slice(0, maxLinks);
  const relationshipsBetweenSelectedNodes = filteredRelationships.filter(
    (relationship) => nodeIds.has(relationship.source_id) && nodeIds.has(relationship.target_id)
  ).length;
  const scopeMatchTotal = countAvailableSymbols(raw, projectId, scope, target, request);
  const noiseExcluded = countNoiseExcludedSymbols(raw, projectId, scope, target, request);
  const totalNodesAvailable = Math.max(0, scopeMatchTotal - noiseExcluded.removed);
  let nodeSelectionNote = "every symbol matching the scope, in source order";
  if (scope === "project" || scope === "feature") {
    nodeSelectionNote = "the highest-gravity symbols first, so the graph is the project's busiest core rather than a sample";
  } else if (scope === "file") {
    nodeSelectionNote = "every symbol in the file, in source order";
  } else if (scope === "module") {
    nodeSelectionNote = "every symbol under the module directory, in source order";
  } else {
    nodeSelectionNote = `every symbol named ${target}, in source order`;
  }
  if (ownerCascade.nodesAdded > 0) {
    nodeSelectionNote += `, plus the ${ownerCascade.nodesAdded} symbol(s) the folded member rows connect to, added so those edges have two ends to draw`;
  }
  const linksOmittedWithNodeCut = graph.links.length - linksAmongReturnedNodes.length;
  const linksOmittedByBudget = linksAmongReturnedNodes.length - links.length;
  const relationshipSetTruncated = linksOmittedByBudget > 0;
  const truncated = originalNodes > nodes.length || originalLinks > links.length;
  const declaredAbsent = nodes.length === 0;
  const absenceNote = declaredAbsent ? totalNodesAvailable === 0 ? `no indexed symbol matches scope=${scope}${target ? ` target="${target}"` : ""}${request.languages?.length ? ` languages=[${request.languages.join(",")}]` : ""}${request.relationshipTypes?.length ? ` relationshipTypes=[${request.relationshipTypes.join(",")}]` : ""}${request.symbolKinds?.length ? ` symbolKinds=[${request.symbolKinds.join(",")}]` : ""} \u2014 absence declared, never guessed` : offset > 0 ? `offset ${offset} holds no drawable symbol, and the fetch had no rows of its own left to offer \u2014 this is an empty PAGE, not an empty project: ${totalNodesAvailable} symbol(s) match, so restart at an offset below ${totalNodesAvailable}` : `${totalNodesAvailable} symbol(s) match this query but none survived the projection \u2014 absence declared, never guessed` : null;
  const moreRowsExist = nodes.length > 0;
  const cursor = offset + nodes.length;
  const nextOffset = moreRowsExist && nodes.length > 0 && cursor < totalNodesAvailable ? cursor : null;
  const annotationOverlay = (() => {
    const names = [...new Set(nodes.map((node) => String(node.name ?? "")).filter((name) => name.length > 0))];
    const empty = { notes: 0, nodes: 0, notesOnOtherPaths: 0, items: [], capped: false, rule: "notes are matched to a returned symbol by NAME and PATH, never by name alone: a note whose path matches no returned symbol is counted on notesOnOtherPaths instead of being attached to a same-named symbol elsewhere" };
    if (names.length === 0) return empty;
    const placeholders2 = names.map(() => "?").join(",");
    const rows = raw.prepare(`SELECT symbol_name, symbol_path, author_class, body, time_updated FROM brain_annotation WHERE project_id = ? AND symbol_name IN (${placeholders2}) ORDER BY time_updated DESC`).all(projectId, ...names);
    if (rows.length === 0) return empty;
    const byName = /* @__PURE__ */ new Map();
    for (const node of nodes) {
      const key = String(node.name ?? "");
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(node);
    }
    const items = [];
    const hitNodes = /* @__PURE__ */ new Set();
    let notes = 0;
    let notesOnOtherPaths = 0;
    for (const row of rows) {
      const candidates = byName.get(String(row.symbol_name ?? "")) ?? [];
      const wantPath = row.symbol_path == null ? null : String(row.symbol_path);
      const target2 = candidates.find((node) => wantPath == null || String(node.filePath ?? "") === wantPath || String(node.filePath ?? "").endsWith(`/${wantPath}`));
      if (!target2) {
        notesOnOtherPaths++;
        continue;
      }
      notes++;
      hitNodes.add(String(target2.id));
      if (items.length < 50) {
        items.push({
          node: String(target2.id),
          name: String(target2.name ?? ""),
          author: String(row.author_class ?? "unknown"),
          body: String(row.body ?? "").slice(0, 280),
          updated: new Date(Number(row.time_updated ?? 0)).toISOString()
        });
      }
    }
    return { notes, nodes: hitNodes.size, notesOnOtherPaths, items, capped: notes > items.length, rule: empty.rule };
  })();
  const alignedToPage = maxNodes > 0 && offset % maxNodes === 0;
  const pageNumberDerivable = alignedToPage;
  const pagesTotal = maxNodes > 0 ? Math.ceil(totalNodesAvailable / maxNodes) : null;
  const page = {
    offset,
    limit: maxNodes,
    returned: nodes.length,
    total: totalNodesAvailable,
    totalBasis: "symbols matching this scope and these filters AFTER the noise filter \u2014 the set the pages walk \u2014 counted before every output bound (maxNodes, maxLinks, the transport byte budget); a page can be shorter than `limit` and the numbers need not divide",
    /** The subtraction that makes `total` true, so a reader can audit it rather than
     *  trust it: `scopeMatches` is what the scope and the caller's filters match in SQL,
     *  and `noiseRemoved` is how many of those the PROJECTION's noise rule (the same one
     *  that produces `excluded`) can never draw. `total = scopeMatches - noiseRemoved`. */
    totalReconciliation: {
      scopeMatches: scopeMatchTotal,
      noiseRemoved: noiseExcluded.removed,
      noiseRemovedByRule: noiseExcluded.byRule,
      rule: "total = scopeMatches - noiseRemoved; both counted over the same scope predicate, and noiseRemoved is produced by the projection's own noiseRule, not a second copy of it"
    },
    /** The 1-based page number, or `null` when it cannot be derived from this answer
     *  alone. See `numberBasis` for which it is and why. */
    number: pageNumberDerivable ? Math.floor(offset / maxNodes) + 1 : null,
    numberBasis: pageNumberDerivable ? `exact: the offset ${offset} is a whole multiple of the page limit ${maxNodes}, so the pages before this one each held exactly ${maxNodes} rows` : `NOT DERIVABLE from this answer alone: offset ${offset} is not a multiple of the page limit ${maxNodes}, which is what happens when an earlier page was shortened (the transport byte budget cuts pages, so nextOffset advances by the rows DELIVERED, not by the limit) \u2014 a page number computed from the offset would be wrong, and measured five such pages all claimed to be page 1`,
    /** How many pages this scope divides into AT THIS LIMIT. Exact for a uniform walk;
     *  more pages are needed in practice whenever the byte budget shortens one. */
    pagesAtThisLimit: pagesTotal,
    nextOffset,
    rule: `the same total order the ranking uses \u2014 ${nodeSelectionNote}${offset > 0 ? `, after the first ${offset}` : ", from the first"}`
  };
  return { scope, target: target || null, format: request.format ?? "text", view: request.view ?? "graph", layout: request.layout === "force" ? "force" : "regions", nodes, links, excluded: graph.excluded, declaredAbsent, absenceNote, totalNodesAvailable, provenance: { source: "stored-symbol-and-relationship-rows", indexedProject: projectId, linksOmittedWithNodeCut, linksOmittedByBudget }, considered: { relationshipsBetweenSelectedNodes, relationshipSelection: `every relationship connecting two of the ${nodeIds.size} returned nodes \u2014 complete for this node set, not a slice of the relationship table${ownerCascade.rowsFolded > 0 ? `, including ${ownerCascade.rowsFolded} row(s) stored on members of selected classes and folded onto the owner (marked ownerCascade)` : ""}`, relationshipSetTruncated, nodeSelection: nodeSelectionNote, languagesConsidered: request.languages?.length ? request.languages : null, relationshipTypesConsidered: request.relationshipTypes?.length ? request.relationshipTypes : null, symbolKindsConsidered: request.symbolKinds?.length ? request.symbolKinds : null, kindCensus, languageCensus, page, overlays: { annotations: annotationOverlay }, ownerCascade: { ...ownerCascade, rule: "a relationship stored on a member of a SELECTED class-like symbol is attributed to that symbol; the edge is marked ownerCascade with the member it came through (matchedMembers), the member itself keeps its exact edge when it is also in the node set, and the symbol at the other end is added to the node set so the folded edge can be drawn at all \u2014 the stored row is never modified" } }, truncation: { truncated, originalNodes, originalLinks, maxNodes, maxLinks, reason: truncated ? "output limits" : null, totalNodesAvailable, offset, nextOffset: page.nextOffset, ...boundsAdjusted.length ? { boundsAdjusted } : {} } };
}
function formatVisualization(result) {
  if (result.format === "json") return JSON.stringify(result, null, 2);
  if (result.format === "html") {
    const declared = {
      totalNodesAvailable: result.totalNodesAvailable,
      originalNodes: result.truncation.originalNodes,
      originalLinks: result.truncation.originalLinks,
      maxNodes: result.truncation.maxNodes,
      maxLinks: result.truncation.maxLinks,
      truncated: result.truncation.truncated,
      offset: result.truncation.offset,
      nextOffset: result.truncation.nextOffset,
      returnedNodes: result.nodes.length,
      returnedLinks: result.links.length,
      scope: result.scope,
      target: result.target,
      layout: result.layout,
      page: result.considered?.page ?? null,
      ownerCascade: result.considered?.ownerCascade ?? null,
      freshness: result.freshness ?? null,
      rule: "the artifact carries the same declared bounds as the text and JSON formats: totalNodesAvailable (what the scope and filters match), originalNodes (what reached the projection) and returnedNodes (what was drawn), so a short page cannot be read as a whole set"
    };
    const graphData = { nodes: result.nodes, links: result.links, excluded: result.excluded, declared };
    return DependencyGraphVisualizer.generateHTML(graphData, { layout: result.layout });
  }
  const lines = [];
  lines.push(`graph: ${result.nodes.length} nodes, ${result.links.length} links`);
  lines.push(`scope: ${result.scope}${result.target ? ` (${result.target})` : ""}`);
  lines.push(`view: ${result.view} \u2014 ${VIEW_NOTE[result.view]}`);
  lines.push(`layout: ${result.layout} \u2014 ${LAYOUT_NOTE[result.layout]}`);
  if (result.declaredAbsent) {
    lines.push(`absent: ${result.absenceNote ?? "this query matches nothing"}`);
  } else {
    lines.push(
      `available: ${result.totalNodesAvailable} symbol(s) match, ${result.truncation.originalNodes} reached the projection, ${result.nodes.length} returned \u2014 limits ${result.truncation.maxNodes} nodes / ${result.truncation.maxLinks} links`
    );
  }
  if (result.considered?.page) {
    const p = result.considered.page;
    lines.push(
      p.returned > 0 ? `page: symbols ${p.offset + 1}-${p.offset + p.returned} (offset ${p.offset}, limit ${p.limit}, ${p.number == null ? "page number not derivable \u2014 an earlier page was shortened, so follow nextOffset" : `page ${p.number} of ~${p.pagesAtThisLimit}`}; ${p.total} symbol(s) match this scope)${p.nextOffset != null ? ` \u2014 next page: offset=${p.nextOffset}` : " \u2014 this is the LAST page"}` : `page: offset ${p.offset} holds no drawable symbol \u2014 ${p.total} symbol(s) match this scope, so this is an empty PAGE, not an empty project`
    );
  }
  if (result.considered) {
    lines.push(
      `edges: ${result.considered.relationshipsBetweenSelectedNodes} relationship(s) connect the selected symbols \u2014 complete for this node set${result.considered.relationshipSetTruncated ? `, then cut by maxLinks (${result.provenance.linksOmittedByBudget} withdrawn)` : ""}${result.provenance.linksOmittedWithNodeCut > 0 ? `; ${result.provenance.linksOmittedWithNodeCut} more attached only to nodes the node cut removed` : ""}`
    );
    lines.push(`node selection: ${result.considered.nodeSelection}`);
    const kinds = Object.entries(result.considered.kindCensus ?? {});
    const languages = Object.entries(result.considered.languageCensus ?? {});
    if (kinds.length) {
      lines.push(
        `returned kinds: ${kinds.map(([kind, n]) => `${kind} ${n}`).join(", ")}${result.considered.symbolKindsConsidered?.length ? ` (filtered by symbolKinds=[${result.considered.symbolKindsConsidered.join(",")}])` : " \u2014 no kind filter was passed, so this is the composition the index's own ranking produced"}`
      );
    }
    if (languages.length) {
      lines.push(`returned languages: ${languages.map(([language, n]) => `${language} ${n}`).join(", ")}`);
    }
    if (result.considered.overlays?.annotations) {
      const a = result.considered.overlays.annotations;
      lines.push(
        a.notes > 0 ? `annotations: ${a.notes} agent note(s) on ${a.nodes} of the returned symbols, matched by name AND path${a.notesOnOtherPaths > 0 ? ` (${a.notesOnOtherPaths} note(s) name a symbol of this scope at another path and are NOT attached)` : ""}${a.capped ? `, ${a.items.length} carried` : ""}` : `annotations: none on the returned symbols${a.notesOnOtherPaths > 0 ? ` (${a.notesOnOtherPaths} note(s) name a symbol of this scope at another path and are NOT attached)` : ""} \u2014 the index's agent notes were read, and none matches this page`
      );
    }
    if (result.considered.ownerCascade?.rowsFolded) {
      const c = result.considered.ownerCascade;
      lines.push(`owner cascade: ${c.rowsFolded} relationship(s) stored on members of selected classes are attributed to the class (marked ownerCascade${c.nodesAdded ? `, ${c.nodesAdded} connected symbol(s) drawn so the folded edges have ends` : ""}${c.nodesDropped ? `, ${c.nodesDropped} of them fell outside the node budget` : ""}${c.capped ? ", capped" : ""})`);
    }
    if (result.considered.languagesConsidered?.length) {
      lines.push(`language filter: ${result.considered.languagesConsidered.join(", ")} (applied before the limit)`);
    }
    if (result.considered.relationshipTypesConsidered?.length) {
      lines.push(`relationship filter: ${result.considered.relationshipTypesConsidered.join(", ")} \u2014 the edge set above is what this filter left`);
    }
  }
  if (result.excluded) {
    const byPattern = Object.entries(result.excluded.byPattern).map(([pattern, n]) => `${pattern} (${n})`).join(", ");
    const wholeProject = result.scope === "project" && result.truncation.truncated === false && result.truncation.offset === 0 && result.excluded.symbols === 0;
    lines.push(
      result.excluded.symbols > 0 ? `excluded: ${result.excluded.symbols} symbol(s) as noise by ${byPattern}${result.excluded.includesTestFiles ? "" : " (test sources excluded)"} \u2014 noise was filtered, so this graph is not the complete project` : wholeProject ? "excluded: nothing \u2014 no symbol was filtered as build/VCS noise (test sources included), so this graph is the whole project" : "excluded: nothing \u2014 no symbol was filtered as build/VCS noise (test sources included)"
    );
  }
  if (result.scope !== "project" || result.truncation.truncated || result.truncation.offset > 0) {
    lines.push(
      `completeness: this ${result.scope} page holds ${result.nodes.length} of ${result.totalNodesAvailable} matching symbol(s) \u2014 not the whole project`
    );
  }
  if (result.truncation.truncated) {
    lines.push(
      `truncated: yes \u2014 ${result.truncation.originalNodes} nodes and ${result.truncation.originalLinks} links reached the projection, the limits kept fewer`
    );
  }
  lines.push(
    `provenance: ${result.provenance.source} links-omitted-by-node-cut=${result.provenance.linksOmittedWithNodeCut} links-omitted-by-budget=${result.provenance.linksOmittedByBudget}`
  );
  if (result.truncation.boundsAdjusted?.length) {
    lines.push(`bounds adjusted: ${result.truncation.boundsAdjusted.join("; ")}`);
  }
  return lines.join("\n");
}

// src/mcp/tools/bb_visualize/handler.ts
var SCOPES = ["project", "file", "module", "symbol", "feature"];
var VIZ_MAX_NODES = 2e3;
var VIZ_MAX_LINKS = 2e4;
var VOCABULARY_SQL = {
  languages: "SELECT DISTINCT language AS v FROM brain_file WHERE project_id=? AND language IS NOT NULL AND language<>'' ORDER BY v",
  relationshipTypes: "SELECT DISTINCT relationship_type AS v FROM brain_relationship WHERE project_id=? AND relationship_type IS NOT NULL AND relationship_type<>'' ORDER BY v",
  symbolKinds: "SELECT DISTINCT symbol_type AS v FROM brain_symbol WHERE project_id=? AND symbol_type IS NOT NULL AND symbol_type<>'' ORDER BY v"
};
var handler7 = async (args, { projectId }) => {
  const scope = String(args.scope ?? "project");
  if (!SCOPES.includes(scope)) return textResult(`bb_visualize: unknown scope: ${scope}`, true);
  if (scope !== "project" && !args.target) return textResult(`bb_visualize scope=${scope} requires a target`, true);
  const boundRefusal = (name, raw2, ceiling, fallback) => {
    if (raw2 == null) return null;
    const asked = Number(raw2);
    if (!Number.isInteger(asked) || asked < 1 || asked > ceiling) {
      return `bb_visualize: ${name} must be an integer between 1 and ${ceiling} (received ${JSON.stringify(raw2)}) \u2014 a returned page must mean the page that was asked for, so an out-of-range budget is refused rather than clamped; omit ${name} for the default ${fallback}`;
    }
    return null;
  };
  const nodeRefusal = boundRefusal("maxNodes", args.maxNodes, VIZ_MAX_NODES, 200);
  if (nodeRefusal) return textResult(nodeRefusal, true);
  const linkRefusal = boundRefusal("maxLinks", args.maxLinks, VIZ_MAX_LINKS, 5e3);
  if (linkRefusal) return textResult(linkRefusal, true);
  if (args.offset != null) {
    const asked = Number(args.offset);
    if (!Number.isInteger(asked) || asked < 0) {
      return textResult(`bb_visualize: offset must be a whole number >= 0 (received ${JSON.stringify(args.offset)}) \u2014 a page must mean the page that was asked for; omit offset to start at the first symbol`, true);
    }
  }
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  const storedVocabulary = (key) => raw.prepare(VOCABULARY_SQL[key]).all(projectId).map((row) => String(row.v));
  const storedLanguages = storedVocabulary("languages");
  const storedRelationshipTypes = storedVocabulary("relationshipTypes");
  const storedSymbolKinds = storedVocabulary("symbolKinds");
  const foldFilter = (label, values, stored) => {
    if (!Array.isArray(values) || values.length === 0) return {};
    const storedByLower = new Map(stored.map((value) => [value.toLowerCase(), value]));
    const folded = [];
    const unknown = [];
    for (const asked of values.map(String)) {
      const storedForm = storedByLower.get(asked.toLowerCase());
      if (!storedForm) unknown.push(asked);
      else if (!folded.includes(storedForm)) folded.push(storedForm);
    }
    if (unknown.length > 0) {
      return {
        refusal: `bb_visualize: unknown ${label}: ${unknown.join(", ")} \u2014 this index stores ${stored.length > 0 ? stored.join(", ") : "(no values recorded yet; index the project first)"}. ${label} are matched case-insensitively, and a value the index does not contain is reported as an error rather than as zero results.`
      };
    }
    return { folded };
  };
  const languageFilter = foldFilter("languages", args.languages, storedLanguages);
  if (languageFilter.refusal) return textResult(languageFilter.refusal, true);
  const relationshipFilter = foldFilter("relationshipTypes", args.relationshipTypes, storedRelationshipTypes);
  if (relationshipFilter.refusal) return textResult(relationshipFilter.refusal, true);
  const symbolKindFilter = foldFilter("symbolKinds", args.symbolKinds, storedSymbolKinds);
  if (symbolKindFilter.refusal) return textResult(symbolKindFilter.refusal, true);
  if (args.view != null && String(args.view) !== "graph") {
    return textResult(`bb_visualize draws only the dependency graph: unknown view ${JSON.stringify(String(args.view))}. Omit view or pass view "graph".`, true);
  }
  const request = {
    scope,
    target: args.target ? String(args.target) : void 0,
    format: ["text", "json", "html"].includes(String(args.format)) ? args.format : "text",
    view: "graph",
    layout: ["regions", "force"].includes(String(args.layout)) ? String(args.layout) : "regions",
    maxNodes: args.maxNodes == null ? void 0 : Number(args.maxNodes),
    maxLinks: args.maxLinks == null ? void 0 : Number(args.maxLinks),
    offset: args.offset == null ? void 0 : Number(args.offset),
    relationshipTypes: relationshipFilter.folded,
    languages: languageFilter.folded,
    symbolKinds: symbolKindFilter.folded,
    excludePatterns: Array.isArray(args.excludePatterns) ? args.excludePatterns.map(String) : void 0,
    includeTests: typeof args.includeTests === "boolean" ? args.includeTests : void 0
  };
  const result = await visualizeProject(projectId, request);
  const freshnessRaw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  const graphFiles = [...new Set(result.nodes.map((node) => node.filePath).filter((file) => typeof file === "string" && file.length > 0 && file !== "unknown"))];
  const relToId = /* @__PURE__ */ new Map();
  if (graphFiles.length) {
    for (const row of freshnessRaw.prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ? AND relative_path IN (${graphFiles.map(() => "?").join(",")})`).all(projectId, ...graphFiles)) {
      relToId.set(row.relative_path, row.id);
    }
  }
  const freshnessRows = graphFiles.map((file) => ({ fileId: relToId.get(file) ?? null }));
  const freshnessDetail = freshnessRows.length ? resolveRowsFreshnessDetailed(freshnessRaw, projectId, freshnessRows) : null;
  const statuses = freshnessDetail?.statuses ?? /* @__PURE__ */ new Map();
  const statusOf = (relativePath) => relativePath ? statuses.get(relToId.get(relativePath) ?? "") ?? "missing" : "missing";
  const freshnessSummary = {
    fresh: freshnessRows.filter((row) => statuses.get(row.fileId ?? "") === "fresh").length,
    stale: freshnessRows.filter((row) => statuses.get(row.fileId ?? "") === "stale").length,
    missing: freshnessRows.filter((row) => statuses.get(row.fileId ?? "") !== "fresh" && statuses.get(row.fileId ?? "") !== "stale").length
  };
  for (const node of result.nodes) node.stale = statusOf(node.filePath) === "stale";
  const nodeById = new Map(result.nodes.map((node) => [node.id, node]));
  for (const link of result.links) {
    const source = nodeById.get(link.source);
    const target = nodeById.get(link.target);
    link.stale = !!source && statusOf(source.filePath) === "stale" || !!target && statusOf(target.filePath) === "stale";
  }
  const envelopeSource = { ...freshnessSummary, staleRatio: freshnessRows.length ? (freshnessSummary.stale + freshnessSummary.missing) / freshnessRows.length : 0, freshnessMode: "complete" };
  const envelopeScope = scope === "file" ? { kind: "file", path: request.target, autoRefresh: false } : { kind: "dir", autoRefresh: false };
  const envelope = buildStalenessEnvelope(envelopeSource, envelopeScope);
  if (request.format === "json") {
    const parsed = JSON.parse(formatVisualization(result));
    parsed.freshness = envelope;
    const page = result.considered?.page ?? null;
    const summary = {
      truncated: result.truncation.truncated,
      truncationReason: result.truncation.truncated ? result.truncation.reason ?? "output limits" : null,
      truncationReasons: result.truncation.truncated && result.truncation.reason ? [result.truncation.reason] : [],
      scope: result.scope,
      target: result.target ?? null,
      view: result.view,
      layout: result.layout,
      declaredAbsent: result.declaredAbsent,
      totalNodesAvailable: result.totalNodesAvailable,
      originalNodes: result.truncation.originalNodes,
      originalLinks: result.truncation.originalLinks,
      returnedNodes: result.nodes.length,
      returnedLinks: result.links.length,
      maxNodes: result.truncation.maxNodes,
      maxLinks: result.truncation.maxLinks,
      offset: result.truncation.offset,
      nextOffset: result.truncation.nextOffset,
      page,
      freshness: envelope
    };
    return boundedResult(summary, parsed, {
      onTruncate: (data, dropped) => {
        const keptNodes = Array.isArray(data.nodes) ? data.nodes.length : 0;
        const keptLinks = Array.isArray(data.links) ? data.links.length : 0;
        const nodesDropped = dropped.nodes ?? 0;
        const deliveredThrough = result.truncation.offset + keptNodes;
        const resumeAt = nodesDropped > 0 ? deliveredThrough < result.totalNodesAvailable ? deliveredThrough : null : result.truncation.nextOffset;
        const deliveredPage = result.considered?.page ? { ...result.considered.page, returned: keptNodes, nextOffset: resumeAt } : null;
        const patchedData = result.considered && deliveredPage ? { ...data, considered: { ...result.considered, page: deliveredPage } } : data;
        return {
          data: patchedData,
          summary: {
            returnedNodes: keptNodes,
            returnedLinks: keptLinks,
            nextOffset: resumeAt,
            page: deliveredPage,
            // Named separately from the byte cut so the two are not confused: the BYTE
            // budget shortened this page, the OUTPUT budget shortened the scope.
            deliveredLessThanPlanned: nodesDropped > 0 || (dropped.links ?? 0) > 0
          }
        };
      }
    });
  }
  if (request.format === "html") {
    ;
    result.freshness = envelope;
    return textResult(renderVisualizationStudio({ graph: formatVisualization(result) }));
  }
  const text = formatVisualization(result);
  const footer = freshnessSummary.stale + freshnessSummary.missing > 0 ? `

${freshnessSummary.stale} stale, ${freshnessSummary.missing} missing of ${freshnessRows.length} graph files \u2014 ${scope === "file" ? FRESHNESS_REMEDIATION_MANUAL_ONLY.file.replace("<file>", request.target ?? "this file") : FRESHNESS_REMEDIATION_MANUAL_ONLY.dir}` : "";
  return textResult(text + footer);
};

// src/mcp/tools/bb_migrate/handler.ts
import path2 from "path";

// src/ast/cross-language-migration-assistant.ts
var log2 = create({ service: "cross-language-migration" });
var CrossLanguageMigrationAssistant;
((CrossLanguageMigrationAssistant2) => {
  const BASE_POLYGLOT_LIBRARY_DICTIONARY = {
    typescript: {
      python: {
        express: { target: "fastapi", notes: "Use FastAPI for async, type-safe route handling." },
        nestjs: { target: "fastapi", notes: "Consider FastAPI + Dependency Injector." },
        "drizzle-orm": { target: "sqlalchemy", notes: "SQLAlchemy 2.0 provides similar type-safe ORM capabilities." },
        typeorm: { target: "sqlalchemy", notes: "SQLAlchemy is the pythonic equivalent." },
        jest: { target: "pytest", notes: "Standard python testing framework. Use unittest.mock for mocking." },
        axios: { target: "requests", notes: "Or httpx if async is required." },
        react: { target: "dash/streamlit", notes: "For web UI in Python, though architecture differs heavily." }
      },
      go: {
        express: { target: "gin / fiber", notes: "Gin is a fast, similar unopinionated router." },
        nestjs: { target: "go-kit", notes: "Microservice toolkit." },
        "drizzle-orm": { target: "gorm / ent", notes: "GORM is the most popular Go ORM." },
        jest: { target: "testing", notes: "Use Go's built-in testing package." },
        axios: { target: "net/http", notes: "Use the standard library." }
      },
      // A TYPESCRIPT file imports npm PACKAGES, so every key here is the
      // specifier `canonicalPackageName` produces for one — never a display name
      // and never a Dart package. This block used to hold the Dart keys, and the
      // `dart -> typescript` block held these: the pair's entire table was
      // inverted, so a real TypeScript→Dart port reported axios/zod/prisma as
      // `unknown-library` while the rows for them sat one table over under a
      // source language that cannot import them. The direction is now asserted
      // through the production planner in
      // script/m20/verify-migration-dictionary.ts (M4).
      dart: {
        "react-native": { target: "flutter", notes: "Flutter is the Dart-native cross-platform framework." },
        expo: { target: "flutter", notes: "Expo \u2192 Flutter for cross-platform development." },
        zustand: { target: "cubit / bloc", notes: "Zustand stores \u2192 Cubit for state management." },
        "redux toolkit": { target: "bloc", notes: "Redux \u2192 BLoC pattern with streams." },
        zod: { target: "equatable / freezed", notes: "Schema validation \u2192 Equatable + Freezed." },
        axios: { target: "dio", notes: "HTTP client \u2192 Dio package." },
        react: { target: "provider / inherited_widget", notes: "React Context API \u2192 Provider/InheritedWidget." },
        tailwindcss: { target: "flutter/material", notes: "Utility CSS \u2192 Material Design widgets." },
        "shadcn/ui": { target: "flutter/material", notes: "Component library \u2192 Material/Cupertino widgets." },
        prisma: { target: "drift / floor", notes: "ORM \u2192 Drift (SQLite) or Floor." },
        "drizzle-orm": { target: "drift", notes: "Type-safe SQL \u2192 Drift for Dart." },
        next: { target: "flutter web", notes: "Web framework \u2192 Flutter Web." }
      },
      javascript: {
        express: { target: "express", notes: "Same framework; remove type annotations." },
        "drizzle-orm": { target: "drizzle-orm", notes: "Drizzle works in JS; use JSDoc for types." },
        jest: { target: "jest", notes: "Jest works without TypeScript." },
        axios: { target: "axios", notes: "Axios works in plain JS." },
        prisma: { target: "prisma", notes: "Prisma works with JS; use JSDoc." },
        next: { target: "next", notes: "Next.js supports plain JS." }
      }
    },
    dart: {
      // A DART file imports `package:` PACKAGES, so every key here is a pub
      // package name. The clean split with the block above is what makes the two
      // directions testable: `bloc` can only be reached by a Dart import
      // (`package:bloc/bloc.dart`), `axios` only by an npm import.
      typescript: {
        flutter: { target: "react-native", notes: "React Native + Expo is the closest cross-platform equivalent." },
        "flutter/material": { target: "@radix-ui/react + tailwind", notes: "Material \u2192 shadcn/ui component library." },
        bloc: { target: "zustand / redux toolkit", notes: "Zustand is the closest lightweight state manager to Cubit." },
        cubit: { target: "zustand store", notes: "Zustand stores map closest to Cubit pattern." },
        equatable: { target: "zod", notes: "Zod provides value equality + schema validation." },
        freezed: { target: "zod + immer", notes: "Freezed's immutable data classes \u2192 Zod schemas + Immer." },
        dio: { target: "axios / fetch", notes: "Dio HTTP client maps to Axios or native fetch." },
        provider: { target: "react context + hooks", notes: "Provider pattern \u2192 React Context + useReducer." },
        get_it: { target: "tsyringe / inversify", notes: "Service locator \u2192 DI container." },
        mockito: { target: "jest mocks / vitest", notes: "Standard JS testing mocks." }
      },
      python: {
        flutter: { target: "dash / streamlit / flet", notes: "Flet is the closest Flutter-like Python framework." },
        "flutter/material": { target: "nicegui / textual", notes: "Material \u2192 NiceGUI or Textual for rich UI." },
        bloc: { target: "dependency_injector + streams", notes: "Use DI + asyncio streams for BLoC pattern." },
        cubit: { target: "pydantic + asyncio", notes: "Pydantic models + async state management." },
        equatable: { target: "pydantic", notes: "Pydantic provides value equality + validation like Equatable." },
        freezed: { target: "pydantic + dataclasses", notes: "Pydantic dataclasses match Freezed's immutable data." },
        dio: { target: "httpx / aiohttp", notes: "httpx is the modern async HTTP client for Python." },
        provider: { target: "fastapi dependencies", notes: "FastAPI DI system \u2248 Provider pattern." },
        get_it: { target: "dependency_injector", notes: "Service locator \u2192 Dependency Injector." },
        mockito: { target: "pytest-mock / unittest.mock", notes: "Standard Python mocking." },
        drift: { target: "sqlalchemy / sqlmodel", notes: "Drift \u2192 SQLAlchemy + SQLModel for type safety." },
        shelf: { target: "flask / fastapi", notes: "Shelf \u2192 Flask or FastAPI for HTTP servers." }
      },
      go: {
        flutter: { target: "fyne / gio", notes: "Fyne or Gio for cross-platform UI in Go." },
        bloc: { target: "go-kit + channels", notes: "Go-kit services + channels for BLoC-like streams." },
        dio: { target: "net/http + resty", notes: "Resty is a clean HTTP client for Go." },
        equatable: { target: "cmpopts / go-cmp", notes: "go-cmp for deep equality comparison." },
        shelf: { target: "gin / chi", notes: "Gin or Chi for HTTP servers in Go." },
        drift: { target: "gorm / ent", notes: "GORM or Ent for type-safe database access." },
        provider: { target: "wire", notes: "Google Wire for compile-time DI." },
        mockito: { target: "gomock / testify", notes: "Testify mock for Go testing." }
      },
      javascript: {
        flutter: { target: "react + react-native", notes: "React/React Native is the JS cross-platform equivalent." },
        "flutter/material": { target: "@mui/material / shadcn/ui", notes: "Material \u2192 MUI or shadcn/ui components." },
        bloc: { target: "redux / zustand", notes: "Redux or Zustand for state management." },
        cubit: { target: "zustand", notes: "Zustand stores are the closest JS equivalent to Cubits." },
        dio: { target: "axios / fetch", notes: "Axios or native fetch for HTTP." },
        equatable: { target: "lodash.isEqual / fast-deep-equal", notes: "Deep equality utilities." },
        drift: { target: "knex / drizzle-orm", notes: "Knex or Drizzle for type-safe SQL." },
        shelf: { target: "express", notes: "Express is the standard JS HTTP server." },
        provider: { target: "react context", notes: "React Context provides similar dependency injection." },
        mockito: { target: "jest mocks / sinon", notes: "Jest or Sinon for mocking." },
        freezed: { target: "immer + zod", notes: "Immer for immutability, Zod for validation." },
        get_it: { target: "tsyringe / awilix", notes: "Service locator \u2192 DI container." },
        go_router: { target: "react-router / next.js", notes: "GoRouter \u2192 React Router or Next.js routing." },
        riverpod: { target: "tanstack query / zustand", notes: "Riverpod \u2192 TanStack Query or Zustand." },
        hive: { target: "localforage / idb-keyval", notes: "Hive \u2192 localforage or IndexedDB." },
        shared_preferences: { target: "localStorage / zustand persist", notes: "SharedPreferences \u2192 localStorage." },
        flutter_secure_storage: { target: "node:crypto / keytar", notes: "Secure storage \u2192 crypto or keytar." },
        intl: { target: "date-fns / dayjs / Intl", notes: "intl \u2192 date-fns, dayjs, or native Intl API." },
        // Flutter widget → React/HTML mappings (from real SampleApp call data)
        Text: { target: "<Text> / <p>", notes: "Flutter Text \u2192 React Native Text or HTML <p>." },
        Column: { target: "flexDirection: column", notes: "Flutter Column \u2192 flexbox column layout." },
        Row: { target: "flexDirection: row", notes: "Flutter Row \u2192 flexbox row layout." },
        Container: { target: "<View> / <div>", notes: "Container \u2192 View (RN) or div (web)." },
        Scaffold: { target: "SafeAreaView + NavigationContainer", notes: "Scaffold \u2192 navigation structure." },
        setState: { target: "useState / setState", notes: "setState \u2192 useState hook or store update." },
        MaterialApp: { target: "<NavigationContainer>", notes: "MaterialApp \u2192 React Navigation container." },
        emit: { target: "store.dispatch / emit", notes: "Bloc emit \u2192 Redux dispatch or event emitter." },
        Padding: { target: "padding style", notes: "Padding \u2192 CSS padding or RN style." },
        Expanded: { target: "flex: 1", notes: "Expanded \u2192 flex: 1 in flexbox." },
        Icon: { target: "<Icon> / lucide-react", notes: "Flutter Icon \u2192 React Native Icon or lucide-react." },
        Center: { target: "justifyContent/alignItems center", notes: "Center \u2192 flexbox centering." },
        BoxDecoration: { target: "borderRadius + boxShadow", notes: "BoxDecoration \u2192 CSS border/box-shadow." },
        SizedBox: { target: "width/height style", notes: "SizedBox \u2192 fixed dimensions in CSS/RN." },
        Card: { target: "<Card> / <Paper>", notes: "Flutter Card \u2192 MUI Card or Paper component." },
        ListView: { target: "<FlatList> / overflow-y", notes: "ListView \u2192 FlatList (RN) or scrollable div." },
        GestureDetector: { target: "onClick / onPress", notes: "GestureDetector \u2192 click/touch handlers." },
        CircularProgressIndicator: { target: "<ActivityIndicator> / spinner", notes: "Progress \u2192 ActivityIndicator or CSS spinner." }
      }
    },
    python: {
      typescript: {
        fastapi: { target: "nestjs / express", notes: "NestJS for similar decorator-driven DI, Express for minimal." },
        flask: { target: "express", notes: "Express is the closest minimal equivalent." },
        sqlalchemy: { target: "drizzle-orm / prisma", notes: "Drizzle provides excellent type safety." },
        requests: { target: "axios / fetch", notes: "Native fetch is recommended in modern TS." },
        pytest: { target: "jest / vitest", notes: "Vitest for fast, native TS execution." }
      },
      dart: {
        fastapi: { target: "shelf + shelf_router", notes: "Shelf with routers for FastAPI-like patterns." },
        flask: { target: "shelf", notes: "Shelf is the minimal Dart HTTP server." },
        sqlalchemy: { target: "drift / floor", notes: "Drift is the type-safe SQLite ORM for Dart." },
        requests: { target: "dio / http", notes: "Dio is the standard Dart HTTP client." },
        pytest: { target: "test / flutter_test", notes: "Dart's built-in test package." },
        pydantic: { target: "equatable / freezed", notes: "Equatable for value equality, Freezed for data classes." },
        celery: { target: "flutter_isolate / workmanager", notes: "Background task processing in Dart." },
        django: { target: "serverpod / shelf + ORM", notes: "Serverpod is a modern full-stack Dart server framework." },
        numpy: { target: "ml_linalg / scidart", notes: "SciDart for numerical computing in Dart." },
        pandas: { target: "dataframe / quiver", notes: "Quiver data structures for data manipulation." }
      },
      go: {
        fastapi: { target: "gin / fiber", notes: "Gin with middleware for FastAPI-like patterns." },
        flask: { target: "gin / echo", notes: "Gin or Echo for minimal HTTP servers." },
        sqlalchemy: { target: "gorm / ent", notes: "GORM is the standard Go ORM." },
        requests: { target: "net/http + resty", notes: "Resty wraps net/http with a clean API." },
        pytest: { target: "testing + testify", notes: "Go's built-in testing with testify assertions." },
        pydantic: { target: "go-playground/validator", notes: "Struct tag validation in Go." },
        django: { target: "beego / buffalo", notes: "Beego or Buffalo for full-stack Go web." },
        numpy: { target: "gonum", notes: "Gonum for numerical computing in Go." },
        pandas: { target: "gota / dataframe", notes: "Gota provides DataFrame operations in Go." }
      },
      javascript: {
        fastapi: { target: "express + joi", notes: "Express with Joi validation for FastAPI-like patterns." },
        flask: { target: "express", notes: "Express is the standard JS minimal server." },
        sqlalchemy: { target: "knex / sequelize", notes: "Knex or Sequelize for database ORM." },
        requests: { target: "axios / node-fetch", notes: "Axios for HTTP requests." },
        pytest: { target: "jest / mocha", notes: "Jest is the standard JS testing framework." },
        pydantic: { target: "joi / yup", notes: "Joi or Yup for schema validation." },
        django: { target: "nestjs / adonis", notes: "NestJS or Adonis for full-stack JS frameworks." },
        numpy: { target: "math.js / ndarray", notes: "math.js for numerical computing." },
        pandas: { target: "danfo.js / arquero", notes: "Danfo.js provides DataFrame operations." }
      }
    },
    go: {
      typescript: {
        gin: { target: "express / fastify", notes: "Express or Fastify for HTTP servers." },
        echo: { target: "express", notes: "Echo \u2192 Express for minimal routing." },
        gorm: { target: "drizzle-orm / prisma", notes: "Drizzle for type-safe database access." },
        "net/http": { target: "express / hono", notes: "Standard lib \u2192 Express or Hono." },
        "testing": { target: "jest / vitest", notes: "Go testing \u2192 Jest or Vitest." },
        testify: { target: "jest + chai", notes: "Testify \u2192 Jest with Chai assertions." },
        ent: { target: "prisma", notes: "Ent \u2192 Prisma for code-first ORM." },
        wire: { target: "tsyringe / inversify", notes: "Wire \u2192 Tsyringe for compile-time DI." },
        fyne: { target: "react + electron", notes: "Fyne \u2192 Electron + React for desktop." },
        gonum: { target: "math.js / tensorflow.js", notes: "Gonum \u2192 math.js for numeric computing." }
      },
      python: {
        gin: { target: "fastapi / flask", notes: "Gin \u2192 FastAPI for similar performance." },
        gorm: { target: "sqlalchemy / sqlmodel", notes: "GORM \u2192 SQLAlchemy 2.0." },
        "net/http": { target: "requests / httpx", notes: "Standard lib \u2192 httpx." },
        testify: { target: "pytest", notes: "Testify \u2192 pytest." },
        wire: { target: "dependency_injector", notes: "Wire \u2192 Dependency Injector." },
        fyne: { target: "flet / tkinter", notes: "Fyne \u2192 Flet for cross-platform UI." },
        gonum: { target: "numpy / scipy", notes: "Gonum \u2192 NumPy for numeric computing." },
        ent: { target: "sqlalchemy", notes: "Ent \u2192 SQLAlchemy for code-first ORM." }
      },
      dart: {
        gin: { target: "shelf", notes: "Gin \u2192 Shelf for HTTP servers in Dart." },
        gorm: { target: "drift / floor", notes: "GORM \u2192 Drift for type-safe SQLite." },
        "net/http": { target: "dio / http", notes: "Standard lib \u2192 Dio HTTP client." },
        testify: { target: "test / flutter_test", notes: "Testify \u2192 Dart test package." },
        wire: { target: "get_it / injectable", notes: "Wire \u2192 get_it with injectable." },
        fyne: { target: "flutter", notes: "Fyne \u2192 Flutter for cross-platform UI." },
        gonum: { target: "scidart / ml_linalg", notes: "Gonum \u2192 SciDart for numeric computing." },
        ent: { target: "drift", notes: "Ent \u2192 Drift for code-first database." }
      },
      javascript: {
        gin: { target: "express / fastify", notes: "Gin \u2192 Express or Fastify." },
        gorm: { target: "knex / sequelize", notes: "GORM \u2192 Knex or Sequelize." },
        "net/http": { target: "express / node:http", notes: "Standard lib \u2192 Express or native http." },
        testify: { target: "jest / mocha", notes: "Testify \u2192 Jest." },
        wire: { target: "tsyringe / awilix", notes: "Wire \u2192 Awilix or Tsyringe." },
        fyne: { target: "electron + react", notes: "Fyne \u2192 Electron for desktop apps." },
        gonum: { target: "math.js / ml.js", notes: "Gonum \u2192 math.js." },
        ent: { target: "prisma / objection", notes: "Ent \u2192 Prisma or Objection.js." }
      }
    },
    javascript: {
      typescript: {
        express: { target: "express + @types/express", notes: "Add type definitions for Express middleware." },
        lodash: { target: "lodash + @types/lodash / native", notes: "Add types or use native Array methods." },
        moment: { target: "date-fns / luxon", notes: "Modern date libraries with native TS support." },
        axios: { target: "axios / native fetch", notes: "Axios has TS types; native fetch is built-in." },
        jest: { target: "jest / vitest", notes: "Jest works with ts-jest; Vitest is faster for ESM." },
        dotenv: { target: "dotenv", notes: "Use dotenv with process.env typing." },
        cors: { target: "cors + @types/cors", notes: "Add type definitions for CORS middleware." },
        firebase: { target: "firebase-admin", notes: "Firebase Admin SDK has full TS support." },
        uuid: { target: "uuid + @types/uuid / crypto.randomUUID", notes: "Native crypto.randomUUID() in modern TS." },
        stripe: { target: "stripe + @types/stripe", notes: "Stripe SDK has full TS types." }
      },
      dart: {
        firebase: { target: "firebase_dart / cloud_firestore", notes: "Firebase has first-class Dart/Flutter SDKs." },
        stripe: { target: "flutter_stripe / stripe_sdk", notes: "Stripe has official Flutter/Dart packages." },
        axios: { target: "dio / http", notes: "Dio is the most popular Dart HTTP client." },
        lodash: { target: "collection / quiver", notes: "Use dart:collection or Quiver for utility functions." },
        moment: { target: "intl / jiffy", notes: "Jiffy is a Dart date library inspired by Moment.js." },
        jest: { target: "flutter_test / test", notes: "Use Flutter's test framework or the test package." },
        dotenv: { target: "flutter_dotenv", notes: "flutter_dotenv loads .env files in Dart/Flutter." },
        cors: { target: "shelf_cors", notes: "shelf_cors middleware for Dart Shelf servers." },
        uuid: { target: "uuid / crypto", notes: "Use the uuid package or dart:math Random." },
        bcrypt: { target: "bcrypt / crypto", notes: "Use bcrypt package or dart:convert for hashing." },
        jsonwebtoken: { target: "dart_jsonwebtoken / jose", notes: "JOSE package for JWT in Dart." },
        // Node.js/Express → Dart Shelf/Serverpod mappings (from real SampleApp JS call data)
        request: { target: "dio.get / shelf.Request", notes: "supertest request \u2192 Dio or Shelf Request." },
        "pool.query": { target: "drift / postgres", notes: "pg Pool \u2192 Drift (SQLite) or postgres package." },
        "jest.fn": { target: "Mockito / mocktail", notes: "Jest mocks \u2192 Mockito or mocktail." },
        "logger.error": { target: "logging / logger", notes: "Winston/console \u2192 Dart logging package." },
        "res.status().json": { target: "shelf.Response.ok()", notes: "Express response \u2192 Shelf Response." },
        "JSON.stringify": { target: "jsonEncode", notes: "JSON.stringify \u2192 dart:convert jsonEncode." },
        "Date.now": { target: "DateTime.now()", notes: "Date.now \u2192 DateTime.now()." },
        passport: { target: "firebase_auth / supabase_auth", notes: "Passport \u2192 Firebase Auth or Supabase Auth." },
        multer: { target: "shelf_multipart / file_picker", notes: "Multer \u2192 shelf_multipart or file_picker." },
        "socket.io": { target: "web_socket_channel", notes: "Socket.io \u2192 web_socket_channel." },
        bull: { target: "flutter_isolate / workmanager", notes: "Bull \u2192 background isolates." },
        winston: { target: "logging", notes: "Winston \u2192 Dart logging." },
        helmet: { target: "shelf_security", notes: "Helmet \u2192 shelf_security headers." },
        nodemailer: { target: "mailer / flutter_email_sender", notes: "Nodemailer \u2192 mailer package." },
        express: { target: "shelf + shelf_router", notes: "Full Express \u2192 Shelf + shelf_router + middleware." }
      },
      python: {
        express: { target: "fastapi / flask", notes: "FastAPI for async, Flask for minimal HTTP servers." },
        axios: { target: "requests / httpx", notes: "Requests for sync, httpx for async HTTP." },
        lodash: { target: "builtins / toolz", notes: "Python's itertools + toolz for functional utilities." },
        moment: { target: "arrow / pendulum", notes: "Arrow or Pendulum for date handling." },
        jest: { target: "pytest + pytest-mock", notes: "Pytest with mock for testing." },
        dotenv: { target: "python-dotenv", notes: "python-dotenv loads .env files." },
        firebase: { target: "firebase-admin-python", notes: "Firebase Admin SDK for Python." },
        stripe: { target: "stripe-python", notes: "Official Stripe Python SDK." },
        uuid: { target: "uuid / secrets", notes: "uuid module or secrets.token_hex()." },
        bcrypt: { target: "bcrypt / passlib", notes: "Passlib for password hashing." },
        jsonwebtoken: { target: "pyjwt / authlib", notes: "PyJWT or Authlib for JWT." },
        cors: { target: "flask-cors / fastapi middleware", notes: "Built-in CORS middleware in FastAPI/Flask." }
      },
      go: {
        express: { target: "gin / echo", notes: "Gin or Echo for HTTP servers." },
        axios: { target: "net/http + resty", notes: "Resty wraps net/http with a clean API." },
        lodash: { target: "samber/lo / thx", notes: "lo is a Lodash-style Go utility library." },
        moment: { target: "now / carbon", notes: "Carbon for date/time in Go." },
        jest: { target: "testing + testify", notes: "Go's built-in testing with testify." },
        dotenv: { target: "godotenv / viper", notes: "godotenv or Viper for env config." },
        firebase: { target: "firebase-admin-go", notes: "Firebase Admin SDK for Go." },
        stripe: { target: "stripe-go", notes: "Official Stripe Go SDK." },
        uuid: { target: "google/uuid", notes: "Google's UUID package for Go." },
        bcrypt: { target: "golang.org/x/crypto/bcrypt", notes: "Standard bcrypt in x/crypto." },
        jsonwebtoken: { target: "golang-jwt/jwt", notes: "JWT package for Go." },
        cors: { target: "gin-cors / rs/cors", notes: "CORS middleware for Go." }
      }
    },
    kotlin: {
      typescript: {
        ktor: { target: "express / fastify", notes: "Ktor \u2192 Express or Fastify for HTTP servers." },
        "android jetpack": { target: "react-native / expo", notes: "Jetpack \u2192 React Native for cross-platform." },
        room: { target: "drizzle-orm / prisma", notes: "Room DB \u2192 Drizzle or Prisma." },
        coroutines: { target: "async/await + rxjs", notes: "Coroutines \u2192 native async/await + RxJS." },
        retrofit: { target: "axios / fetch", notes: "Retrofit \u2192 Axios or native fetch." },
        dagger: { target: "tsyringe / inversify", notes: "Dagger \u2192 Tsyringe for DI." },
        compose: { target: "react + tailwind", notes: "Jetpack Compose \u2192 React + Tailwind CSS." },
        mockk: { target: "jest mocks / sinon", notes: "MockK \u2192 Jest mocks." }
      },
      python: { ktor: { target: "fastapi", notes: "Ktor \u2192 FastAPI." }, compose: { target: "flet", notes: "Flet for cross-platform." } },
      dart: { ktor: { target: "shelf", notes: "Ktor \u2192 Shelf." }, compose: { target: "flutter", notes: "Compose \u2192 Flutter." }, room: { target: "drift", notes: "Room \u2192 Drift." } },
      go: { ktor: { target: "gin", notes: "Ktor \u2192 Gin." }, coroutines: { target: "goroutines", notes: "Coroutines \u2192 goroutines." } },
      javascript: { ktor: { target: "express", notes: "Ktor \u2192 Express." } },
      swift: { compose: { target: "swiftui", notes: "Compose \u2192 SwiftUI." }, ktor: { target: "vapor", notes: "Ktor \u2192 Vapor." }, room: { target: "coredata", notes: "Room \u2192 CoreData." }, coroutines: { target: "swift concurrency", notes: "Coroutines \u2192 async/await." } },
      java: { ktor: { target: "spring boot", notes: "Ktor \u2192 Spring Boot." }, compose: { target: "javafx", notes: "Compose \u2192 JavaFX." } },
      rust: { ktor: { target: "actix", notes: "Ktor \u2192 Actix." } }
    },
    swift: {
      typescript: {
        vapor: { target: "express / fastify", notes: "Vapor \u2192 Express or Fastify." },
        swiftui: { target: "react + tailwind", notes: "SwiftUI \u2192 React + Tailwind." },
        coredata: { target: "drizzle-orm / prisma", notes: "CoreData \u2192 type-safe ORM." },
        combine: { target: "rxjs / signals", notes: "Combine \u2192 RxJS or Preact signals." },
        alamofire: { target: "axios / fetch", notes: "Alamofire \u2192 Axios or fetch." },
        swiftlint: { target: "eslint + prettier", notes: "SwiftLint \u2192 ESLint + Prettier." }
      },
      python: { swiftui: { target: "flet", notes: "Flet." }, vapor: { target: "fastapi", notes: "Vapor \u2192 FastAPI." } },
      dart: { swiftui: { target: "flutter", notes: "SwiftUI \u2192 Flutter." }, vapor: { target: "shelf", notes: "Vapor \u2192 Shelf." } },
      go: { vapor: { target: "gin", notes: "Vapor \u2192 Gin." } },
      javascript: { vapor: { target: "express", notes: "Vapor \u2192 Express." } },
      kotlin: { swiftui: { target: "compose", notes: "SwiftUI \u2192 Compose." } }
    },
    rust: {
      typescript: {
        actix: { target: "express / fastify", notes: "Actix \u2192 Express or Fastify." },
        diesel: { target: "drizzle-orm / prisma", notes: "Diesel \u2192 Drizzle or Prisma." },
        tokio: { target: "async/await + rxjs", notes: "Tokio \u2192 native async + RxJS." },
        serde: { target: "zod + class-transformer", notes: "Serde \u2192 Zod + class-transformer." },
        reqwest: { target: "axios / fetch", notes: "Reqwest \u2192 Axios or fetch." },
        clap: { target: "commander / yargs", notes: "Clap \u2192 Commander or Yargs." },
        yew: { target: "react + tailwind", notes: "Yew \u2192 React + Tailwind." }
      },
      python: { actix: { target: "fastapi", notes: "Actix \u2192 FastAPI." }, diesel: { target: "sqlalchemy", notes: "Diesel \u2192 SQLAlchemy." } },
      dart: { actix: { target: "shelf", notes: "Actix \u2192 Shelf." }, yew: { target: "flutter", notes: "Yew \u2192 Flutter." } },
      go: { actix: { target: "gin", notes: "Actix \u2192 Gin." } },
      javascript: { actix: { target: "express", notes: "Actix \u2192 Express." } }
    },
    ruby: {
      typescript: {
        rails: { target: "nestjs / next.js", notes: "Rails \u2192 NestJS for API, Next.js for full-stack." },
        rspec: { target: "jest / vitest", notes: "RSpec \u2192 Jest or Vitest." },
        devise: { target: "next-auth / clerk", notes: "Devise \u2192 NextAuth or Clerk." },
        sidekiq: { target: "bullmq / temporal", notes: "Sidekiq \u2192 BullMQ or Temporal." },
        activerecord: { target: "drizzle-orm / prisma", notes: "ActiveRecord \u2192 Drizzle or Prisma." },
        puma: { target: "express / fastify", notes: "Puma \u2192 Express or Fastify." }
      },
      python: { rails: { target: "django / fastapi", notes: "Rails \u2192 Django or FastAPI." } },
      dart: { rails: { target: "serverpod / shelf", notes: "Rails \u2192 Serverpod or Shelf + ORM." } },
      go: { rails: { target: "beego / buffalo", notes: "Rails \u2192 Beego." } },
      javascript: { rails: { target: "nestjs / adonis", notes: "Rails \u2192 NestJS or Adonis." } }
    },
    csharp: {
      typescript: {
        "asp.net": { target: "nestjs / express", notes: "ASP.NET \u2192 NestJS or Express." },
        "entity framework": { target: "drizzle-orm / prisma", notes: "EF Core \u2192 Drizzle or Prisma." },
        linq: { target: "lodash / rxjs operators", notes: "LINQ \u2192 Lodash chains or RxJS operators." },
        xunit: { target: "jest / vitest", notes: "xUnit \u2192 Jest or Vitest." },
        blazor: { target: "next.js + react", notes: "Blazor \u2192 Next.js + React." },
        mediatr: { target: "nestjs cqrs / ts-pattern", notes: "MediatR \u2192 NestJS CQRS." }
      },
      python: { "asp.net": { target: "fastapi", notes: "ASP.NET \u2192 FastAPI." } },
      dart: { "asp.net": { target: "shelf", notes: "ASP.NET \u2192 Shelf." }, blazor: { target: "flutter", notes: "Blazor \u2192 Flutter." } },
      go: { "asp.net": { target: "gin", notes: "ASP.NET \u2192 Gin." } },
      javascript: { "asp.net": { target: "express", notes: "ASP.NET \u2192 Express." } }
    },
    php: {
      typescript: {
        laravel: { target: "nestjs / adonis", notes: "Laravel \u2192 NestJS or AdonisJS." },
        symfony: { target: "nestjs / express", notes: "Symfony \u2192 NestJS or Express." },
        eloquent: { target: "drizzle-orm / prisma", notes: "Eloquent \u2192 Drizzle or Prisma." },
        phpunit: { target: "jest / vitest", notes: "PHPUnit \u2192 Jest or Vitest." },
        composer: { target: "npm / yarn / pnpm", notes: "Composer \u2192 npm/yarn/pnpm." },
        artisan: { target: "nestjs cli / nx", notes: "Artisan \u2192 NestJS CLI or Nx." }
      },
      python: { laravel: { target: "django", notes: "Laravel \u2192 Django." } },
      dart: { laravel: { target: "serverpod / shelf", notes: "Laravel \u2192 Serverpod or Shelf." } },
      go: { laravel: { target: "beego", notes: "Laravel \u2192 Beego." } },
      javascript: { laravel: { target: "adonis / nestjs", notes: "Laravel \u2192 AdonisJS." } }
    },
    java: {
      typescript: {
        spring: { target: "nestjs", notes: "Spring Boot \u2192 NestJS with decorators." },
        hibernate: { target: "drizzle-orm / prisma", notes: "Hibernate \u2192 Drizzle or Prisma." },
        maven: { target: "npm / yarn", notes: "Maven \u2192 npm/yarn." },
        junit: { target: "jest / vitest", notes: "JUnit \u2192 Jest or Vitest." },
        jackson: { target: "zod + class-transformer", notes: "Jackson \u2192 Zod serialization." },
        lombok: { target: "typescript decorators", notes: "Lombok \u2192 TS decorators + compiler options." },
        javafx: { target: "electron + react", notes: "JavaFX \u2192 Electron + React." },
        rxjava: { target: "rxjs", notes: "RxJava \u2192 RxJS." }
      },
      kotlin: { spring: { target: "spring boot + kotlin", notes: "Native Kotlin Spring." } },
      dart: { spring: { target: "serverpod / shelf", notes: "Spring \u2192 Serverpod or Shelf." } },
      python: { spring: { target: "django / fastapi", notes: "Spring \u2192 Django or FastAPI." } },
      go: { spring: { target: "go-kit / beego", notes: "Spring \u2192 Go-kit." } }
    },
    scala: {
      typescript: {
        akka: { target: "nestjs + rxjs", notes: "Akka \u2192 NestJS + RxJS for actor model." },
        play: { target: "express / fastify", notes: "Play Framework \u2192 Express or Fastify." },
        slick: { target: "drizzle-orm", notes: "Slick \u2192 Drizzle for type-safe DB." },
        scalatest: { target: "jest", notes: "ScalaTest \u2192 Jest." },
        cats: { target: "fp-ts / effect", notes: "Cats \u2192 fp-ts or Effect-TS." },
        zio: { target: "effect", notes: "ZIO \u2192 Effect-TS." }
      },
      java: { akka: { target: "spring + reactor", notes: "Akka \u2192 Spring WebFlux." } },
      kotlin: { akka: { target: "ktor + coroutines", notes: "Akka \u2192 Ktor + coroutines." } },
      dart: { play: { target: "shelf", notes: "Play \u2192 Shelf." } }
    },
    elixir: {
      typescript: {
        phoenix: { target: "nestjs + socket.io", notes: "Phoenix \u2192 NestJS + WebSockets." },
        ecto: { target: "drizzle-orm", notes: "Ecto \u2192 Drizzle for type-safe queries." },
        exunit: { target: "jest", notes: "ExUnit \u2192 Jest." },
        plug: { target: "express middleware", notes: "Plug \u2192 Express middleware." },
        absinthe: { target: "apollo-server / graphql-yoga", notes: "Absinthe \u2192 Apollo Server." }
      },
      dart: { phoenix: { target: "shelf + web_socket_channel", notes: "Phoenix \u2192 Shelf + WebSockets." } },
      go: { phoenix: { target: "gin + gorilla", notes: "Phoenix \u2192 Gin + Gorilla WebSocket." } },
      python: { phoenix: { target: "fastapi + websockets", notes: "Phoenix \u2192 FastAPI + websockets." } }
    },
    haskell: {
      typescript: {
        yesod: { target: "express + zod", notes: "Yesod \u2192 Express + Zod for type safety." },
        persistent: { target: "drizzle-orm", notes: "Persistent \u2192 Drizzle." },
        hspec: { target: "jest", notes: "HSpec \u2192 Jest." },
        warp: { target: "express / fastify", notes: "Warp \u2192 Express or Fastify." },
        lens: { target: "immer / optics-ts", notes: "Lens \u2192 Immer or optics-ts." }
      },
      scala: { yesod: { target: "http4s", notes: "Yesod \u2192 http4s." } },
      rust: { warp: { target: "actix / warp", notes: "Warp \u2192 Actix or Rust warp." } }
    },
    clojure: {
      typescript: {
        ring: { target: "express", notes: "Ring \u2192 Express middleware." },
        pedestal: { target: "nestjs", notes: "Pedestal \u2192 NestJS." },
        "core.async": { target: "rxjs", notes: "core.async \u2192 RxJS." },
        spec: { target: "zod", notes: "clojure.spec \u2192 Zod." },
        reagent: { target: "react", notes: "Reagent \u2192 React." }
      },
      dart: { ring: { target: "shelf", notes: "Ring \u2192 Shelf." } }
    },
    erlang: {
      typescript: {
        cowboy: { target: "express / fastify", notes: "Cowboy \u2192 Express or Fastify." },
        otp: { target: "nestjs microservices", notes: "OTP \u2192 NestJS microservices." },
        eunit: { target: "jest", notes: "EUnit \u2192 Jest." },
        rebar3: { target: "npm / yarn", notes: "Rebar3 \u2192 npm." }
      },
      elixir: { cowboy: { target: "phoenix", notes: "Cowboy \u2192 Phoenix." } },
      go: { otp: { target: "go-kit + goroutines", notes: "OTP \u2192 Go-kit + goroutines." } }
    },
    groovy: {
      typescript: {
        grails: { target: "nestjs", notes: "Grails \u2192 NestJS." },
        spock: { target: "jest", notes: "Spock \u2192 Jest." },
        gradle: { target: "npm / yarn", notes: "Gradle \u2192 npm." }
      },
      java: { grails: { target: "spring boot", notes: "Grails \u2192 Spring Boot." } },
      kotlin: { grails: { target: "ktor", notes: "Grails \u2192 Ktor." } }
    },
    lua: {
      typescript: {
        luvit: { target: "node.js", notes: "Luvit \u2192 Node.js." },
        busted: { target: "jest", notes: "Busted \u2192 Jest." },
        luasocket: { target: "net / ws", notes: "LuaSocket \u2192 Node net/ws." },
        torch: { target: "tensorflow.js", notes: "Torch \u2192 TensorFlow.js." }
      },
      python: { torch: { target: "pytorch", notes: "Torch \u2192 PyTorch." } }
    },
    perl: {
      typescript: {
        mojolicious: { target: "express", notes: "Mojolicious \u2192 Express." },
        dancer: { target: "express", notes: "Dancer \u2192 Express." },
        dbix: { target: "drizzle-orm", notes: "DBIx \u2192 Drizzle." },
        testmore: { target: "jest", notes: "Test::More \u2192 Jest." },
        cpan: { target: "npm", notes: "CPAN \u2192 npm." }
      },
      python: { mojolicious: { target: "flask", notes: "Mojolicious \u2192 Flask." } }
    },
    r: {
      typescript: {
        shiny: { target: "next.js + react", notes: "Shiny \u2192 Next.js + React." },
        ggplot2: { target: "d3.js / observable plot", notes: "ggplot2 \u2192 D3.js or Observable Plot." },
        dplyr: { target: "arquero / danfo.js", notes: "dplyr \u2192 Arquero or Danfo.js." },
        caret: { target: "tensorflow.js / ml.js", notes: "caret \u2192 TensorFlow.js." },
        plumber: { target: "express", notes: "Plumber \u2192 Express." }
      },
      python: { tidyverse: { target: "pandas + plotly", notes: "Tidyverse \u2192 Pandas + Plotly." } }
    },
    zig: {
      typescript: {
        zap: { target: "express / fastify", notes: "Zap \u2192 Express or Fastify." },
        "std.http": { target: "express", notes: "std.http \u2192 Express." },
        zigtest: { target: "jest", notes: "Zig test \u2192 Jest." }
      },
      c: { zap: { target: "libuv + http-parser", notes: "Zap \u2192 libuv + http-parser." } },
      rust: { zig: { target: "rust", notes: "Zig \u2192 Rust for similar systems focus." } }
    },
    c: {
      typescript: {
        libuv: { target: "node.js native addon", notes: "libuv \u2192 Node.js native modules." },
        openssl: { target: "node:crypto", notes: "OpenSSL \u2192 Node crypto module." },
        "pthread": { target: "worker_threads", notes: "pthreads \u2192 Worker Threads." },
        cmake: { target: "tsup / esbuild", notes: "CMake \u2192 tsup/esbuild for builds." },
        gtk: { target: "electron + react", notes: "GTK \u2192 Electron + React." }
      },
      cpp: { gtk: { target: "qt / gtkmm", notes: "GTK \u2192 Qt or gtkmm." } },
      rust: { gtk: { target: "gtk-rs", notes: "GTK \u2192 gtk-rs." } }
    },
    cpp: {
      typescript: {
        qt: { target: "electron + react", notes: "Qt \u2192 Electron + React." },
        boost: { target: "lodash + rxjs", notes: "Boost \u2192 Lodash + RxJS." },
        catch2: { target: "jest", notes: "Catch2 \u2192 Jest." },
        cmake: { target: "tsup / nx", notes: "CMake \u2192 tsup/Nx for builds." },
        grpc: { target: "grpc-js", notes: "gRPC \u2192 @grpc/grpc-js." },
        protobuf: { target: "protobuf-ts", notes: "Protobuf \u2192 protobuf-ts." }
      },
      c: { qt: { target: "gtk", notes: "Qt \u2192 GTK." } },
      rust: { qt: { target: "tauri + gtk-rs", notes: "Qt \u2192 Tauri or gtk-rs." } }
    },
    fsharp: {
      typescript: {
        giraffe: { target: "express", notes: "Giraffe \u2192 Express." },
        saturn: { target: "nestjs", notes: "Saturn \u2192 NestJS." },
        "type providers": { target: "zod + codegen", notes: "Type Providers \u2192 Zod + code generation." },
        expecto: { target: "jest", notes: "Expecto \u2192 Jest." },
        fable: { target: "typescript", notes: "Fable compiles F# to JS \u2014 can stay in same ecosystem." }
      },
      csharp: { giraffe: { target: "asp.net", notes: "Giraffe \u2192 ASP.NET." } }
    },
    objectivec: {
      typescript: {
        cocoa: { target: "electron + react", notes: "Cocoa \u2192 Electron + React." },
        coredata: { target: "prisma / drizzle", notes: "CoreData \u2192 Prisma." },
        afnetworking: { target: "axios", notes: "AFNetworking \u2192 Axios." },
        xctest: { target: "jest", notes: "XCTest \u2192 Jest." }
      },
      swift: { cocoa: { target: "swiftui", notes: "Cocoa \u2192 SwiftUI." } },
      cpp: { cocoa: { target: "qt", notes: "Cocoa \u2192 Qt." } }
    },
    bash: {
      typescript: {
        awk: { target: "lodash / streams", notes: "awk \u2192 Lodash chains or Node streams." },
        sed: { target: "replace-in-file / regex", notes: "sed \u2192 String.replace or replace-in-file." },
        grep: { target: "grep-url / ripgrep npm", notes: "grep \u2192 ripgrep npm package." },
        curl: { target: "axios / node-fetch", notes: "curl \u2192 Axios or fetch." },
        jq: { target: "zod + JSON.parse", notes: "jq \u2192 Zod + JSON.parse for JSON processing." }
      },
      python: { awk: { target: "pandas", notes: "awk \u2192 Pandas for data processing." } }
    },
    powershell: {
      typescript: {
        "invoke-webrequest": { target: "axios / fetch", notes: "Invoke-WebRequest \u2192 Axios." },
        "export-csv": { target: "papaparse / json2csv", notes: "Export-CSV \u2192 PapaParse." },
        pester: { target: "jest", notes: "Pester \u2192 Jest." },
        psreadline: { target: "readline / inquirer", notes: "PSReadLine \u2192 Readline or Inquirer." }
      },
      bash: { "invoke-webrequest": { target: "curl", notes: "Invoke-WebRequest \u2192 curl." } }
    },
    svelte: {
      typescript: {
        svelte: { target: "react + zustand", notes: "Svelte stores \u2192 Zustand." },
        sveltekit: { target: "next.js", notes: "SvelteKit \u2192 Next.js." },
        "svelte motion": { target: "framer-motion", notes: "Svelte Motion \u2192 Framer Motion." }
      },
      vue: { svelte: { target: "vue + pinia", notes: "Svelte \u2192 Vue + Pinia." } }
    },
    vue: {
      typescript: {
        vue: { target: "react", notes: "Vue \u2192 React." },
        pinia: { target: "zustand", notes: "Pinia \u2192 Zustand." },
        nuxt: { target: "next.js", notes: "Nuxt \u2192 Next.js." },
        vuetify: { target: "mui / shadcn/ui", notes: "Vuetify \u2192 MUI or shadcn/ui." }
      },
      svelte: { vue: { target: "svelte", notes: "Vue \u2192 Svelte." } }
    }
  };
  const DIRECT_POLYGLOT_LIBRARY_DICTIONARY = {
    swift: {
      kotlin: { swiftui: { target: "compose", notes: "SwiftUI \u2192 Compose." }, vapor: { target: "ktor", notes: "Vapor \u2192 Ktor." }, coredata: { target: "room", notes: "CoreData \u2192 Room." }, combine: { target: "coroutines flow", notes: "Combine \u2192 Kotlin Flow." } },
      go: { vapor: { target: "gin", notes: "Vapor \u2192 Gin." } },
      rust: { vapor: { target: "actix", notes: "Vapor \u2192 Actix." } }
    },
    go: {
      rust: { gin: { target: "actix", notes: "Gin \u2192 Actix." }, gorm: { target: "diesel / sqlx", notes: "GORM \u2192 Diesel or SQLx." }, goroutines: { target: "tokio tasks", notes: "goroutines \u2192 Tokio tasks." }, "net/http": { target: "actix / warp", notes: "net/http \u2192 Actix or Warp." } },
      java: { gin: { target: "spring boot", notes: "Gin \u2192 Spring Boot." } },
      elixir: { gin: { target: "phoenix", notes: "Gin \u2192 Phoenix." }, goroutines: { target: "otp processes", notes: "Goroutines \u2192 OTP processes." } },
      swift: { gin: { target: "vapor", notes: "Gin \u2192 Vapor." } }
    },
    rust: {
      go: { actix: { target: "gin", notes: "Actix \u2192 Gin." }, diesel: { target: "gorm", notes: "Diesel \u2192 GORM." }, tokio: { target: "goroutines", notes: "Tokio \u2192 goroutines." } },
      cpp: { actix: { target: "boost.asio + beast", notes: "Actix \u2192 Boost.ASIO + Beast." }, cargo: { target: "cmake + conan", notes: "Cargo \u2192 CMake + Conan." } },
      java: { actix: { target: "spring webflux", notes: "Actix \u2192 Spring WebFlux." } }
    },
    ruby: {
      python: { rails: { target: "django", notes: "Rails \u2192 Django." }, rspec: { target: "pytest", notes: "RSpec \u2192 pytest." }, activerecord: { target: "sqlalchemy", notes: "ActiveRecord \u2192 SQLAlchemy." }, sidekiq: { target: "celery", notes: "Sidekiq \u2192 Celery." }, devise: { target: "django-allauth", notes: "Devise \u2192 django-allauth." } },
      go: { rails: { target: "beego / buffalo", notes: "Rails \u2192 Beego or Buffalo." } },
      elixir: { rails: { target: "phoenix", notes: "Rails \u2192 Phoenix." } }
    },
    php: {
      java: { laravel: { target: "spring boot", notes: "Laravel \u2192 Spring Boot." }, symfony: { target: "spring", notes: "Symfony \u2192 Spring." }, eloquent: { target: "hibernate / jpa", notes: "Eloquent \u2192 Hibernate/JPA." }, composer: { target: "maven / gradle", notes: "Composer \u2192 Maven/Gradle." } },
      go: { laravel: { target: "beego", notes: "Laravel \u2192 Beego." } },
      python: { laravel: { target: "django", notes: "Laravel \u2192 Django." } }
    },
    cpp: {
      rust: { qt: { target: "tauri + egui", notes: "Qt \u2192 Tauri or egui." }, boost: { target: "tokio + serde", notes: "Boost \u2192 Tokio + Serde." }, cmake: { target: "cargo", notes: "CMake \u2192 Cargo." }, catch2: { target: "cargo test", notes: "Catch2 \u2192 cargo test." } },
      go: { qt: { target: "fyne", notes: "Qt \u2192 Fyne." } },
      java: { qt: { target: "javafx", notes: "Qt \u2192 JavaFX." } },
      c: { cpp: { target: "c", notes: "C++ \u2192 C; remove classes, use structs + function pointers." } }
    },
    c: {
      rust: { gtk: { target: "gtk-rs", notes: "GTK \u2192 gtk-rs." }, makefile: { target: "cargo", notes: "Make \u2192 Cargo." }, libuv: { target: "tokio", notes: "libuv \u2192 Tokio." } },
      go: { libuv: { target: "goroutines + net", notes: "libuv \u2192 goroutines + net." } },
      zig: { gtk: { target: "zig-gtk / capy", notes: "GTK \u2192 Zig GTK bindings or Capy." }, makefile: { target: "zig build", notes: "Make \u2192 zig build." } }
    },
    java: {
      kotlin: { spring: { target: "spring boot + kotlin", notes: "Spring \u2192 Kotlin Spring." }, hibernate: { target: "exposed / ktorm", notes: "Hibernate \u2192 Exposed or KtORM." }, maven: { target: "gradle.kts", notes: "Maven \u2192 Gradle Kotlin DSL." }, javafx: { target: "compose desktop", notes: "JavaFX \u2192 Compose Desktop." } },
      scala: { spring: { target: "play / akka", notes: "Spring \u2192 Play or Akka." } },
      go: { spring: { target: "go-kit", notes: "Spring \u2192 Go-kit." } },
      csharp: { spring: { target: "asp.net", notes: "Spring \u2192 ASP.NET." } }
    },
    scala: {
      kotlin: { akka: { target: "ktor + coroutines", notes: "Akka \u2192 Ktor + coroutines." }, cats: { target: "arrow-kt", notes: "Cats \u2192 Arrow-kt." }, zio: { target: "kotlinx.coroutines", notes: "ZIO \u2192 kotlinx.coroutines." }, play: { target: "ktor", notes: "Play \u2192 Ktor." } },
      java: { akka: { target: "spring webflux", notes: "Akka \u2192 Spring WebFlux." } },
      haskell: { cats: { target: "cats", notes: "Scala Cats \u2192 Haskell base/foundation." }, zio: { target: "effectful / polysemy", notes: "ZIO \u2192 effectful." } }
    },
    haskell: {
      rust: { warp: { target: "warp / actix", notes: "Warp \u2192 Rust warp or Actix." }, persistent: { target: "diesel / sqlx", notes: "Persistent \u2192 Diesel." }, hspec: { target: "cargo test", notes: "HSpec \u2192 cargo test." }, lens: { target: "serde + derive", notes: "Lens \u2192 Serde derives." } },
      scala: { yesod: { target: "http4s", notes: "Yesod \u2192 http4s." } },
      elixir: { yesod: { target: "phoenix", notes: "Yesod \u2192 Phoenix." } }
    },
    elixir: {
      go: { phoenix: { target: "gin + channels", notes: "Phoenix \u2192 Gin + Go channels." }, ecto: { target: "gorm", notes: "Ecto \u2192 GORM." }, otp: { target: "go-kit + goroutines", notes: "OTP \u2192 Go-kit + goroutines." } },
      rust: { phoenix: { target: "actix + tokio", notes: "Phoenix \u2192 Actix + Tokio." } },
      ruby: { phoenix: { target: "rails + actioncable", notes: "Phoenix \u2192 Rails + ActionCable." } }
    },
    zig: {
      c: { zig: { target: "c", notes: "Zig \u2192 C (zig cc produces C-compatible output)." }, "std.http": { target: "libuv + http-parser", notes: "std.http \u2192 libuv." } },
      rust: { zig: { target: "rust", notes: "Zig \u2192 Rust for stronger safety guarantees." } }
    },
    r: {
      python: { tidyverse: { target: "pandas + plotly", notes: "Tidyverse \u2192 Pandas + Plotly." }, shiny: { target: "dash / streamlit", notes: "Shiny \u2192 Dash or Streamlit." }, caret: { target: "scikit-learn", notes: "caret \u2192 scikit-learn." }, ggplot2: { target: "plotly / seaborn", notes: "ggplot2 \u2192 Plotly or Seaborn." } },
      julia: { tidyverse: { target: "dataframes.jl", notes: "Tidyverse \u2192 DataFrames.jl." } }
    }
  };
  const MIGRATION_LANGUAGE_ALIASES = {
    ts: "typescript",
    typescript: "typescript",
    tsx: "typescript",
    "typescriptreact": "typescript",
    js: "javascript",
    javascript: "javascript",
    jsx: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    py: "python",
    python: "python",
    pyw: "python",
    pyi: "python",
    rb: "ruby",
    ruby: "ruby",
    erlang: "erlang",
    elixir: "elixir",
    ex: "elixir",
    exs: "elixir",
    cs: "csharp",
    csharp: "csharp",
    c_sharp: "csharp",
    "c#": "csharp",
    objc: "objectivec",
    "objective-c": "objectivec",
    objectivec: "objectivec",
    "objective_c": "objectivec",
    "objective_cpp": "objectivec",
    "objective-c++": "objectivec",
    fs: "fsharp",
    fsharp: "fsharp",
    "f#": "fsharp",
    fsi: "fsharp",
    fsx: "fsharp",
    ps: "powershell",
    powershell: "powershell",
    ps1: "powershell",
    c: "c",
    h: "c",
    cpp: "cpp",
    cc: "cpp",
    cxx: "cpp",
    "c++": "cpp",
    hpp: "cpp",
    hxx: "cpp",
    rs: "rust",
    rust: "rust",
    go: "go",
    golang: "go",
    zig: "zig",
    nim: "nim",
    java: "java",
    kt: "kotlin",
    kotlin: "kotlin",
    kts: "kotlin",
    scala: "scala",
    sc: "scala",
    groovy: "groovy",
    gradle: "groovy",
    swift: "swift",
    dart: "dart",
    php: "php",
    lua: "lua",
    pl: "perl",
    perl: "perl",
    hs: "haskell",
    haskell: "haskell",
    clj: "clojure",
    clojure: "clojure",
    cljs: "clojure",
    sh: "bash",
    bash: "bash",
    zsh: "bash",
    shell: "bash",
    shellcheck: "bash",
    // Markup, config, query and schema languages. They carry no importable
    // library surface, so they are recognized (a plan must not claim the
    // component is in an unknown language) but they resolve to no mappings and
    // are refused below, with the refusal naming them as non-migratable.
    html: "html",
    xml: "xml",
    css: "css",
    scss: "css",
    sass: "css",
    less: "css",
    vue: "vue",
    svelte: "svelte",
    json: "json",
    jsonc: "json",
    yaml: "yaml",
    yml: "yaml",
    toml: "toml",
    hcl: "hcl",
    tf: "hcl",
    tfvars: "hcl",
    markdown: "markdown",
    md: "markdown",
    sql: "sql",
    proto: "protobuf",
    protobuf: "protobuf",
    "protocol_buffer": "protobuf",
    "protocol-buffer": "protobuf",
    "protocol buffer": "protobuf",
    make: "make",
    mk: "make",
    makefile: "make",
    clean: "clean",
    // `vb` and `vbnet` are recognized so the refusal is precise, but this file
    // holds no VB rows; see the non-migratable set below.
    vb: "vb",
    vbnet: "vb"
  };
  const SUPPORTED_MIGRATION_LANGUAGES = new Set([
    ...Object.keys(BASE_POLYGLOT_LIBRARY_DICTIONARY),
    ...Object.keys(DIRECT_POLYGLOT_LIBRARY_DICTIONARY)
  ].map((language) => language.toLowerCase()));
  const NON_MIGRATABLE_LANGUAGES = {
    html: "an HTML document, not migratable program logic",
    xml: "an XML document, not migratable program logic",
    css: "a stylesheet, not migratable program logic",
    json: "a JSON document, not migratable program logic",
    yaml: "a YAML document, not migratable program logic",
    toml: "a TOML document, not migratable program logic",
    hcl: "an HCL configuration, not migratable program logic",
    markdown: "a Markdown document, not migratable program logic",
    make: "a makefile, not migratable program logic",
    sql: "a SQL script, not migratable program logic",
    protobuf: "an IDL schema, not migratable program logic",
    clean: "a Clean function, not migratable program logic",
    vb: "Visual Basic, which holds no library-equivalence rows in this tool",
    nim: "Nim, which holds no library-equivalence rows in this tool",
    proto: "an IDL schema, not migratable program logic"
  };
  function foldLanguageSeparators(input) {
    const raw = String(input ?? "").trim().toLowerCase();
    let folded = "";
    let pendingSeparator = false;
    for (const character of raw) {
      if (character === "-" || character.trim() === "") {
        pendingSeparator = true;
        continue;
      }
      if (pendingSeparator) folded += "_";
      pendingSeparator = false;
      folded += character;
    }
    return pendingSeparator ? `${folded}_` : folded;
  }
  function stripWrappingQuotes(input) {
    let start = 0;
    let end = input.length;
    if (end > start && (input[0] === '"' || input[0] === "'")) start = 1;
    if (end > start && (input[end - 1] === '"' || input[end - 1] === "'")) end -= 1;
    return input.slice(start, end);
  }
  function isAsciiWord(value) {
    if (!value) return false;
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      const digit = code >= 48 && code <= 57;
      const upper = code >= 65 && code <= 90;
      const lower = code >= 97 && code <= 122;
      if (!digit && !upper && !lower) return false;
    }
    return true;
  }
  function isMajorVersionSegment(segment) {
    if (!segment.startsWith("v") || segment.length < 2) return false;
    for (let i = 1; i < segment.length; i++) {
      const code = segment.charCodeAt(i);
      if (code < 48 || code > 57) return false;
    }
    return true;
  }
  const TEST_DIRECTORY_SEGMENTS = /* @__PURE__ */ new Set(["test", "tests", "spec", "specs", "__tests__", "testing"]);
  const TEST_FILE_SUFFIXES = ["_test", "_tests", "_spec", ".test", ".spec", "Test", "Tests", "Spec"];
  function isTestShapedPath(filePath) {
    const segments = filePath.split("/");
    for (let i = 0; i < segments.length - 1; i++) {
      if (TEST_DIRECTORY_SEGMENTS.has(segments[i])) return true;
    }
    const fileName = segments[segments.length - 1] ?? "";
    const dot = fileName.lastIndexOf(".");
    if (dot < 1 || dot === fileName.length - 1) return false;
    const extension = fileName.slice(dot + 1);
    if (!isAsciiWord(extension)) return false;
    const stem = fileName.slice(0, dot);
    return TEST_FILE_SUFFIXES.some((suffix) => stem.endsWith(suffix));
  }
  const DATA_SHAPED_NAME_TOKENS = /* @__PURE__ */ new Set(["table", "schema", "migration", "migrate", "entity", "model", "dao", "repository", "repo"]);
  const DATA_SHAPED_TYPE_PARTS = ["class", "struct", "interface", "type", "table", "enum"];
  function isDataShapedComponent(symbolType, name) {
    if (symbolType === "database_entity") return true;
    if (!DATA_SHAPED_TYPE_PARTS.some((part) => symbolType.includes(part))) return false;
    const lowered = String(name ?? "").toLowerCase();
    const tokens = [];
    let current = "";
    for (const character of lowered) {
      if (character === "_" || character === "-" || character === ".") {
        if (current) tokens.push(current);
        current = "";
        continue;
      }
      current += character;
    }
    if (current) tokens.push(current);
    return tokens.some((token) => DATA_SHAPED_NAME_TOKENS.has(token));
  }
  function normalizeMigrationLanguage(language) {
    const raw = String(language ?? "").trim().toLowerCase();
    if (!raw) return null;
    const folded = foldLanguageSeparators(raw);
    for (const candidate of [folded, raw, folded.split("_").join("")]) {
      const canonical2 = MIGRATION_LANGUAGE_ALIASES[candidate];
      if (canonical2) return canonical2;
    }
    const canonical = MIGRATION_LANGUAGE_ALIASES[folded] ?? folded.split("_").join("");
    return SUPPORTED_MIGRATION_LANGUAGES.has(canonical) ? canonical : null;
  }
  function resolveSourceLanguage(label) {
    const raw = String(label ?? "").trim();
    const canonical = normalizeMigrationLanguage(raw);
    if (canonical) {
      const nonMigratable2 = NON_MIGRATABLE_LANGUAGES[canonical];
      if (nonMigratable2) return { language: null, label: raw, reason: `source language "${raw}" is ${nonMigratable2}` };
      return { language: canonical, label: raw, reason: null };
    }
    const folded = foldLanguageSeparators(raw);
    const nonMigratable = NON_MIGRATABLE_LANGUAGES[folded] ?? NON_MIGRATABLE_LANGUAGES[folded.split("_").join("")];
    return {
      language: null,
      label: raw,
      reason: nonMigratable ? `source language "${raw}" is ${nonMigratable}` : `no library-equivalence data is registered for source language "${raw}"`
    };
  }
  CrossLanguageMigrationAssistant2.resolveSourceLanguage = resolveSourceLanguage;
  const POLYGLOT_LIBRARY_DICTIONARY = Object.fromEntries(
    [.../* @__PURE__ */ new Set([...Object.keys(BASE_POLYGLOT_LIBRARY_DICTIONARY), ...Object.keys(DIRECT_POLYGLOT_LIBRARY_DICTIONARY)])].map(
      (sourceLanguage) => {
        const baseTargets = BASE_POLYGLOT_LIBRARY_DICTIONARY[sourceLanguage] ?? {};
        const directTargets = DIRECT_POLYGLOT_LIBRARY_DICTIONARY[sourceLanguage] ?? {};
        const targets = Object.fromEntries(
          [.../* @__PURE__ */ new Set([...Object.keys(baseTargets), ...Object.keys(directTargets)])].map((targetLanguage) => [
            targetLanguage,
            { ...baseTargets[targetLanguage] ?? {}, ...directTargets[targetLanguage] ?? {} }
          ])
        );
        return [sourceLanguage, targets];
      }
    )
  );
  function resolveMigrationName(symbolName, symbols) {
    const requested = String(symbolName ?? "").trim();
    const wanted = requested.toLowerCase();
    const matches = symbols.filter((symbol) => String(symbol.name).toLowerCase() === wanted);
    if (matches.length === 0) {
      return { ok: false, refusal: { reason: "missing-symbol", detail: `no indexed symbol named "${symbolName}"` } };
    }
    if (matches.length > 1) {
      const files = new Set(matches.map((symbol) => symbol.file));
      const exact = matches.filter((symbol) => symbol.name === requested);
      if (files.size === 1 && exact.length === 1) return { ok: true, symbol: exact[0] };
      const candidates = matches.map((symbol) => ({ id: symbol.id, name: symbol.name, language: symbol.language, file: symbol.file }));
      return {
        ok: false,
        refusal: {
          reason: "ambiguous-symbol",
          detail: files.size === 1 ? `"${symbolName}" matches ${matches.length} indexed symbols in one file (${candidates.map((c) => c.name).join(", ")}); none matches the requested spelling exactly, so this is a genuine collision \u2014 re-run against the exact spelling` : `"${symbolName}" matches ${matches.length} indexed symbols (${candidates.map((c) => c.file).join(", ")}); pass symbolIds with the id you mean, or restrict the request to one file with paths, or rename to disambiguate`,
          candidates
        }
      };
    }
    return { ok: true, symbol: matches[0] };
  }
  CrossLanguageMigrationAssistant2.resolveMigrationName = resolveMigrationName;
  function migrationSourceFromAnalysis(analysis) {
    const nameById = /* @__PURE__ */ new Map();
    const fileById = /* @__PURE__ */ new Map();
    const symbols = (analysis?.crossLanguageSymbols ?? []).map((s) => {
      nameById.set(s.id, s.name);
      fileById.set(s.id, s.definitions?.[0]?.filePath ?? "unknown");
      return {
        id: s.id,
        name: s.name,
        type: s.type,
        language: String(s.languages?.[0] ?? "unknown"),
        file: s.definitions?.[0]?.filePath ?? "unknown",
        metadata: s.metadata
      };
    });
    const relationships = (analysis?.crossLanguageRelationships ?? []).map((r) => ({
      id: r.id,
      sourceSymbolId: r.source?.symbolId ?? null,
      targetSymbolId: r.target?.symbolId ?? null,
      type: String(r.type),
      confidence: Number.isFinite(r.strength) ? r.strength : null,
      line: null,
      isCrossLanguage: false,
      bridgeMechanism: null,
      isCrossFile: (r.source?.filePath ?? "") !== (r.target?.filePath ?? ""),
      sourceFile: r.source?.filePath,
      targetFile: r.target?.filePath
    }));
    return { symbols, relationships, nameById, fileById };
  }
  CrossLanguageMigrationAssistant2.migrationSourceFromAnalysis = migrationSourceFromAnalysis;
  const GO_MODULE_HOSTS = [
    { host: "github.com", repoAt: (r) => 1, layout: "github.com/<org>/<repo>[/<subpkg>...]" },
    { host: "gitlab.com", repoAt: (r) => 1, layout: "gitlab.com/<org>/<repo>[/<subpkg>...]" },
    { host: "bitbucket.org", repoAt: (r) => 1, layout: "bitbucket.org/<org>/<repo>[/<subpkg>...]" },
    { host: "codeberg.org", repoAt: (r) => 1, layout: "codeberg.org/<owner>/<repo>[/<subpkg>...]" },
    { host: "gitea.com", repoAt: (r) => 1, layout: "gitea.com/<owner>/<repo>[/<subpkg>...]" },
    { host: "sourceforge.net", repoAt: (r) => 1, layout: "sourceforge.net/<project>/<repo>[/<subpkg>...]" },
    // `golang.org/x/<repo>` is a vanity import of a GitHub repository; any other
    // `golang.org/<name>` path is the module itself.
    { host: "golang.org", repoAt: (r) => r[0] === "x" ? 1 : 0, layout: "golang.org/x/<repo> | golang.org/<repo>" },
    { host: "k8s.io", repoAt: () => 0, layout: "k8s.io/<module>[/<pkg>...]" },
    { host: "google.golang.org", repoAt: () => 0, layout: "google.golang.org/<repo>[/<pkg>...]" },
    { host: "cloud.google.com", repoAt: (r) => r[0] === "go" ? 1 : 0, layout: "cloud.google.com/go/<repo> | cloud.google.com/<repo>" },
    { host: "go.uber.org", repoAt: () => 0, layout: "go.uber.org/<repo>[/<pkg>...]" },
    { host: "go.opentelemetry.io", repoAt: () => 0, layout: "go.opentelemetry.io/<repo>[/<pkg>...]" },
    { host: "gonum.org", repoAt: () => 0, layout: "gonum.org/vN/<repo>[/<pkg>...]" },
    { host: "nhooyr.io", repoAt: () => 0, layout: "nhooyr.io/<repo>[/<pkg>...]" },
    // `gopkg.in/<user>/<repo>` and `gopkg.in/<repo>` are both in use. The last segment
    // is the repository in the two-segment form, which is the common one.
    { host: "gopkg.in", repoAt: (r) => Math.max(0, r.length - 1), layout: "gopkg.in/<repo>[.vN] | gopkg.in/<user>/<repo>" }
  ];
  const PATH_NAMED_LANGUAGES = /* @__PURE__ */ new Set([
    "go",
    "rust",
    "java",
    "csharp",
    "php",
    "ruby",
    "perl",
    "swift",
    "kotlin",
    "cpp",
    "c",
    // Clojure namespaces are dotted paths, not modules: `(require '[core.async])`
    // names `core.async` in full. Taking the first segment turned it into `core`,
    // which is not a namespace and matches no row.
    "clojure"
  ]);
  const DOTTED_MODULE_LANGUAGES = /* @__PURE__ */ new Set([
    "python",
    "r",
    "elixir",
    "haskell",
    "scala",
    "erlang",
    "julia",
    "lua"
  ]);
  const JAVA_FQN_PREFIXES = ["java.", "javax.", "com.", "org.", "net.", "io."];
  function canonicalPackageName(specifier, language) {
    let raw = stripWrappingQuotes(String(specifier ?? "").trim());
    if (!raw) return { name: null, excluded: "malformed" };
    if (raw.startsWith("node:")) return { name: null, excluded: "node-builtin" };
    if (raw.startsWith(".") || raw.startsWith("./") || raw.startsWith("../")) return { name: null, excluded: "relative" };
    if (raw.startsWith("/")) return { name: null, excluded: "absolute" };
    if (raw.startsWith("package:")) raw = raw.slice("package:".length);
    const lang = normalizeMigrationLanguage(language ?? "") ?? "javascript";
    if (lang === "dart") {
      const first = raw.split("/")[0];
      return first ? { name: first } : { name: null, excluded: "malformed" };
    }
    if (PATH_NAMED_LANGUAGES.has(lang)) {
      const withoutExt = raw;
      if (lang === "go") {
        const segments2 = withoutExt.split("/").filter(Boolean);
        if (segments2.length === 0) return { name: null, excluded: "malformed" };
        if (segments2.length === 1) return { name: withoutExt };
        const hasHost = segments2[0].includes(".");
        if (!hasHost) {
          return { name: withoutExt };
        }
        const host = segments2[0].toLowerCase();
        const rest = segments2.slice(1);
        const withoutMajor = rest.filter((segment) => !isMajorVersionSegment(segment));
        const rule = GO_MODULE_HOSTS.find((entry) => entry.host === host);
        if (rule) {
          const index = rule.repoAt(withoutMajor);
          const repo = index >= 0 && index < withoutMajor.length ? withoutMajor[index] : void 0;
          if (repo) return { name: repo, hostRule: "declared" };
        }
        const trimmed = withoutMajor.slice();
        const fallback = trimmed[trimmed.length - 1];
        if (!fallback) return { name: null, excluded: "malformed" };
        return { name: fallback, hostRule: "fallback" };
      }
      if (JAVA_FQN_PREFIXES.some((prefix) => withoutExt.startsWith(prefix))) {
        const dot = withoutExt.indexOf(".");
        const slash = withoutExt.indexOf("/");
        const end = dot === -1 ? slash : slash === -1 ? dot : Math.min(dot, slash);
        const first = end === -1 ? withoutExt : withoutExt.slice(0, end);
        return first ? { name: first } : { name: null, excluded: "malformed" };
      }
      return withoutExt ? { name: withoutExt } : { name: null, excluded: "malformed" };
    }
    if (DOTTED_MODULE_LANGUAGES.has(lang)) {
      const first = raw.split(".")[0];
      return first ? { name: first } : { name: null, excluded: "malformed" };
    }
    if (raw.startsWith("@types/")) return { name: null, excluded: "type-only" };
    const segments = raw.split("/");
    if (raw.startsWith("@")) {
      if (segments.length < 2 || !segments[0] || !segments[1]) return { name: null, excluded: "malformed" };
      const scope = segments[0].slice(1);
      if (scope === "types" || scope.startsWith("types-")) return { name: null, excluded: "type-only" };
      return { name: scope };
    }
    const name = segments[0];
    if (!name) return { name: null, excluded: "malformed" };
    return { name };
  }
  CrossLanguageMigrationAssistant2.canonicalPackageName = canonicalPackageName;
  function packageFromNodeModulesPath(filePath, language) {
    const marker = "node_modules/";
    const at = String(filePath ?? "").indexOf(marker);
    if (at === -1) return { name: null, excluded: "malformed" };
    const rest = String(filePath).slice(at + marker.length);
    const segments = rest.split("/");
    const first = segments[0] ?? "";
    if (!first) return { name: null, excluded: "malformed" };
    const scoped = first.startsWith("@") ? [`${first}/${segments[1] ?? ""}`] : [first];
    const packagePath = scoped[0].endsWith("/") ? scoped[0].slice(0, -1) : scoped[0];
    if (!packagePath || packagePath === "@") return { name: null, excluded: "malformed" };
    return canonicalPackageName(packagePath, language ?? "javascript");
  }
  CrossLanguageMigrationAssistant2.packageFromNodeModulesPath = packageFromNodeModulesPath;
  function isTestPath(filePath) {
    const p = String(filePath ?? "");
    if (!p || p === "unknown") return false;
    return isTestShapedPath(p);
  }
  CrossLanguageMigrationAssistant2.isTestPath = isTestPath;
  const STRUCTURAL_RELATIONSHIP_TYPES = /* @__PURE__ */ new Set(["contains", "exports"]);
  function isStructuralRelationship(relationshipType) {
    return STRUCTURAL_RELATIONSHIP_TYPES.has(String(relationshipType ?? "").trim().toLowerCase());
  }
  CrossLanguageMigrationAssistant2.isStructuralRelationship = isStructuralRelationship;
  async function planMigration(symbolName, targetLanguage, source) {
    log2.debug(`planMigration: '${symbolName}' -> '${targetLanguage}'`);
    const resolution = resolveMigrationName(symbolName, source.symbols);
    if (!resolution.ok) return { ok: false, refusal: resolution.refusal };
    return buildPlan(resolution.symbol, targetLanguage, source);
  }
  CrossLanguageMigrationAssistant2.planMigration = planMigration;
  async function planMigrationById(symbolId, targetLanguage, source) {
    const wanted = String(symbolId ?? "").trim();
    log2.debug(`planMigrationById: '${wanted}' -> '${targetLanguage}'`);
    if (!wanted) return { ok: false, refusal: { reason: "missing-symbol", detail: "no symbol id was given" } };
    const match = source.symbols.find((s) => String(s.id) === wanted);
    if (!match) {
      return { ok: false, refusal: { reason: "missing-symbol", detail: `no indexed symbol with id "${wanted}" is part of this request` } };
    }
    return buildPlan(match, targetLanguage, source);
  }
  CrossLanguageMigrationAssistant2.planMigrationById = planMigrationById;
  function buildPlan(symbol, targetLanguage, source) {
    const resolvedSource = resolveSourceLanguage(symbol.language);
    if (!resolvedSource.language) {
      return { ok: false, refusal: { reason: "unsupported-source", detail: resolvedSource.reason ?? "unsupported source language" } };
    }
    const sourceLanguage = resolvedSource.language;
    const normalizedTargetLanguage = normalizeMigrationLanguage(targetLanguage);
    if (!normalizedTargetLanguage) {
      return { ok: false, refusal: { reason: "unsupported-target", detail: `no migration data is registered for target language "${String(targetLanguage ?? "").trim()}"` } };
    }
    if (sourceLanguage === normalizedTargetLanguage) {
      return { ok: false, refusal: { reason: "same-language", detail: `source and target are both ${sourceLanguage}` } };
    }
    const nameById = source.nameById ?? /* @__PURE__ */ new Map();
    const fileById = source.fileById ?? /* @__PURE__ */ new Map();
    const relationshipEvidence = [...new Map(
      source.relationships.filter((r) => r.sourceSymbolId === symbol.id || r.targetSymbolId === symbol.id).map((r) => {
        const sourceFile = r.sourceFile ?? (r.sourceSymbolId ? fileById.get(r.sourceSymbolId) : void 0) ?? "unknown";
        const targetFile = r.targetFile ?? (r.targetSymbolId ? fileById.get(r.targetSymbolId) : void 0) ?? "unknown";
        const id = String(r.id || [r.sourceSymbolId ?? "", r.targetSymbolId ?? "", r.type, sourceFile, targetFile].join("|"));
        const endpointsResolved = Boolean(r.sourceSymbolId) && Boolean(r.targetSymbolId);
        const entry = {
          id,
          relationshipType: String(r.type),
          sourceSymbolId: r.sourceSymbolId ?? null,
          targetSymbolId: r.targetSymbolId ?? null,
          sourceExternal: r.sourceExternal ?? null,
          targetExternal: r.targetExternal ?? null,
          sourceFile,
          targetFile,
          line: typeof r.line === "number" ? r.line : null,
          confidence: typeof r.confidence === "number" ? r.confidence : null,
          isCrossLanguage: r.isCrossLanguage === true,
          bridgeMechanism: r.bridgeMechanism ?? null,
          // L-3: the LOCAL endpoints are the truth and the stored column is a claim.
          //
          // This was `r.isCrossFile ?? (sourceFile !== targetFile)`, which reads as a
          // safety net and can never fire: `brain_relationship.is_cross_file` is
          // `NOT NULL DEFAULT 0`, so a row that was never bound still stores `false`
          // and the `??` fallback is unreachable. Measured on the live store: 583,115
          // of 784k rows are unresolved and every one of them claims
          // `is_cross_file = 0` — a fact about nothing, since there is no second file
          // to compare against.
          //
          // The right precedence is the opposite one: `sourceFile` and `targetFile` are
          // derived HERE from the resolved symbol ids (and read "unknown" when they do
          // not resolve), so they answer the question from evidence in hand. The stored
          // column adds nothing this can not compute, and on an unresolved row it is
          // simply wrong.
          isCrossFile: sourceFile !== "unknown" && targetFile !== "unknown" ? sourceFile !== targetFile : Boolean(r.isCrossFile),
          endpointsResolved,
          isIntegrationPoint: !isStructuralRelationship(r.type),
          isTestEvidence: isTestPath(sourceFile) || isTestPath(targetFile)
        };
        return [id, entry];
      })
    ).values()].sort((a, b) => a.id.localeCompare(b.id));
    const { evidenced, evidencedClass, inferred, evidenceAvailable, importEvidence } = extractSourceDependencies(symbol, relationshipEvidence, normalizedTargetLanguage, source.selfImports ?? null);
    const dependencies = evidenced.map((lib) => toEquivalence(lib, sourceLanguage, normalizedTargetLanguage, "indexed-import", evidencedClass[lib] ?? null));
    const inferredDependencies = inferred.map((lib) => toEquivalence(lib, sourceLanguage, normalizedTargetLanguage, "name-heuristic"));
    const structural = relationshipEvidence.filter((e) => !e.isIntegrationPoint);
    const integration = relationshipEvidence.filter((e) => e.isIntegrationPoint);
    const charged = integration.filter((e) => e.endpointsResolved);
    const breakdown = {
      total: relationshipEvidence.length,
      production: charged.filter((e) => !e.isTestEvidence).length,
      test: charged.filter((e) => e.isTestEvidence).length,
      // Within the INTEGRATION points only. This used to be
      // `total - integration.length`, which is the structural count — so
      // `unresolvable` and `structural` always reported the same number and the
      // breakdown double-counted. The corpus suite caught it; the visible symptom
      // was "2 structural, 2 unresolvable" on a plan with one of each.
      unresolvable: integration.length - charged.length,
      structural: structural.length,
      crossLanguage: relationshipEvidence.filter((e) => e.isCrossLanguage).length,
      withLine: charged.filter((e) => e.line != null).length,
      withConfidence: charged.filter((e) => e.confidence != null).length
    };
    const measuredUnmapped = importEvidence.unmappedLibraries.length;
    const missingMappings = typeof importEvidence.unmappedLibraries === "object" ? measuredUnmapped : dependencies.filter((d) => d.confidence < 0.5).length;
    let effortEstimateHours = 4;
    effortEstimateHours += charged.length * 2;
    effortEstimateHours += missingMappings * 6;
    const riskFactors = [];
    let riskLevel = "Low";
    let complexityScore = 2;
    if (charged.length > 5) {
      riskFactors.push(`High coupling: ${charged.length} resolvable integration points (${breakdown.production} production, ${breakdown.test} test).`);
      complexityScore += 3;
      riskLevel = "High";
    }
    if (missingMappings > 0) {
      riskFactors.push(`${missingMappings} third-party librar${missingMappings === 1 ? "y has" : "ies have"} no registered equivalence to ${normalizedTargetLanguage}${measuredUnmapped > 0 ? ` (${importEvidence.unmappedLibraries.join(", ") || "unclassified"})` : ""}; each needs its own research.`);
      complexityScore += 2;
      if (riskLevel === "Low") riskLevel = "Medium";
    }
    if (breakdown.crossLanguage > 0) {
      const mechanisms = [...new Set(relationshipEvidence.filter((e) => e.isCrossLanguage).map((e) => e.bridgeMechanism).filter(Boolean))];
      riskFactors.push(`${breakdown.crossLanguage} integration point${breakdown.crossLanguage === 1 ? "" : "s"} cross a language boundary${mechanisms.length ? ` (bridged by ${mechanisms.join(", ")})` : ""}; each must keep working after the port.`);
      complexityScore += 1;
      if (riskLevel === "Low") riskLevel = "Medium";
    }
    if (breakdown.structural > 0) {
      riskFactors.push(`${breakdown.structural} structural relationship${breakdown.structural === 1 ? "" : "s"} (containment or export) recorded but not charged; only integration points are billed.`);
    }
    if (breakdown.unresolvable > 0) {
      riskFactors.push(
        breakdown.unresolvable === 1 ? "1 indexed relationship has an endpoint that is not an indexed symbol, so the port cannot be scoped from it." : `${breakdown.unresolvable} indexed relationships have an endpoint that is not an indexed symbol, so the port cannot be scoped from them.`
      );
    }
    if (!evidenceAvailable) {
      riskFactors.push("Library dependencies are UNKNOWN, not empty: the index does not record the imports this component performs. Resolve them before estimating.");
    }
    const symbolType = String(symbol.type ?? "").toLowerCase();
    const isDataCarrier = isDataShapedComponent(symbolType, String(symbol.name ?? ""));
    if (isDataCarrier) {
      riskFactors.push(`Data-shaped component (${symbolType} "${symbol.name}"): schema and stored-state migration are likely in scope.`);
      complexityScore += 4;
      riskLevel = "Critical";
    }
    if (riskFactors.length === 0) {
      riskFactors.push("Standard component migration with well-understood bounds.");
    }
    const strategySteps = [
      `Step 1: Scaffold new ${normalizedTargetLanguage} module/package for ${symbol.name}.`,
      dependencies.some((d) => d.confidence > 0.5) ? `Step 2: Install target equivalent dependencies: ${dependencies.filter((d) => d.confidence > 0.5).map((d) => d.target).join(", ")}.` : evidenceAvailable ? "Step 2: No indexed import maps to a registered target equivalent \u2014 resolve the library substitutions before scaffolding." : "Step 2: The index carries no import evidence for this component \u2014 read its imports and resolve library substitutions before scaffolding.",
      `Step 3: Port the core domain logic from ${sourceLanguage} to ${normalizedTargetLanguage}.`,
      breakdown.production > 0 ? `Step 4: Update ${breakdown.production} production call site${breakdown.production === 1 ? "" : "s"} to the new implementation.` : "Step 4: No production call sites are indexed for this component.",
      breakdown.test > 0 ? `Step 5: Update ${breakdown.test} test call site${breakdown.test === 1 ? "" : "s"} and confirm coverage.` : "Step 5: No test call sites are indexed for this component.",
      `Step 6: Deprecate and remove the original ${sourceLanguage} implementation.`
    ];
    const hasRoute = hasMigrationRoute(sourceLanguage, normalizedTargetLanguage);
    if (!hasRoute) {
      riskFactors.push(
        `no library-equivalence data is registered for ${sourceLanguage} \u2192 ${normalizedTargetLanguage}, so this plan carries NO library mappings: every library will need its target-language equivalent chosen by a human`
      );
    }
    log2.debug(`buildPlan: produced plan for '${symbol.name}' -> ${normalizedTargetLanguage}`);
    return {
      ok: true,
      plan: {
        componentName: symbol.name,
        symbolId: symbol.id,
        sourceFile: symbol.file,
        /**
         * Where the component starts, as the index stored it. Null when the index
         * has no line for it, which is stated rather than invented — and it is
         * what tells two same-named components in ONE FILE apart.
         */
        sourceLine: symbol.line ?? null,
        sourceLanguage,
        targetLanguage: normalizedTargetLanguage,
        dependencies,
        inferredDependencies,
        dependencyProvenance: {
          indexedImports: evidenced.length,
          nameHeuristics: inferred.length,
          importEvidence: evidenceAvailable ? "available" : "unavailable",
          imports: importEvidence,
          // Both reasons, or neither: the pair may have no mapping data AND the
          // index may hold no import evidence. Reporting one while implying the
          // other is covered is how "empty" comes to mean "none".
          note: [
            evidenceAvailable ? importEvidence.unmapped > 0 ? `\`dependencies\` comes from the ${importEvidence.declared} external import(s) ${symbol.file ?? "this file"} declares: ${importEvidence.standardLibrary} standard library, ${importEvidence.thirdParty} third-party, ${importEvidence.localCrate} local crate${importEvidence.unclassified ? `, ${importEvidence.unclassified} not classifiable for ${sourceLanguage}` : ""}. ${importEvidence.mapped} third-party librar${importEvidence.mapped === 1 ? "y has" : "ies have"} a registered mapping; ${importEvidence.unmapped} ${importEvidence.unmapped === 1 ? "does" : "do"} NOT (${importEvidence.unmappedLibraries.join(", ") || "none named"}), and each needs its target-language equivalent chosen by a human.${importEvidence.stdlibWithoutRow > 0 ? ` ${importEvidence.stdlibWithoutRow} standard-library name${importEvidence.stdlibWithoutRow === 1 ? "" : "s"} also ${importEvidence.stdlibWithoutRow === 1 ? "has" : "have"} no row (${importEvidence.stdlibWithoutRowLibraries.join(", ")}); those are not libraries to research and are not charged.` : ""}${importEvidence.unclassifiedWithoutRow > 0 ? ` ${importEvidence.unclassifiedWithoutRow} further name${importEvidence.unclassifiedWithoutRow === 1 ? "" : "s"} cannot be classified for ${sourceLanguage} at all (${importEvidence.unclassifiedWithoutRowLibraries.join(", ")}); they have no row and are NOT charged, because a name this tool cannot place may be a real dependency or may be standard library, and charging it would assert the second.` : ""}` : importEvidence.thirdParty === 0 ? `\`dependencies\` holds no LIBRARY: all ${importEvidence.declared} import(s) ${symbol.file ?? "this file"} declares are standard library or local crate${importEvidence.stdlibWithoutRow > 0 ? ` (${importEvidence.stdlibWithoutRow} standard-library name${importEvidence.stdlibWithoutRow === 1 ? "" : "s"} such as ${importEvidence.stdlibWithoutRowLibraries.join(", ")} have no registered row, and a standard-library name is not a library to research)` : ""}${importEvidence.unclassifiedWithoutRow > 0 ? ` and ${importEvidence.unclassifiedWithoutRow} more (${importEvidence.unclassifiedWithoutRowLibraries.join(", ")}) could not be classified for ${sourceLanguage}, so they are neither charged nor claimed to be standard library` : ""}. A MEASURED zero, not missing evidence.` : `\`dependencies\` comes from indexed imports: ${importEvidence.mapped} third-party librar${importEvidence.mapped === 1 ? "y has" : "ies have"} a registered mapping.` : "The index holds no external import rows for this file, so its library dependencies are UNKNOWN rather than empty. A file indexed before per-file import recording began looks exactly like this.",
            hasRoute ? `Library mappings for ${sourceLanguage} \u2192 ${normalizedTargetLanguage} come from the registered dictionary.` : `This tool registers no library-equivalence data for ${sourceLanguage} \u2192 ${normalizedTargetLanguage}, so no mapping can be offered for any library. That is MISSING DATA, not an absence of libraries.`,
            "`inferredDependencies` holds name-based guesses that are NOT evidence and do not affect effort or risk.",
            // Only when there is something to say: a plan with no self imports
            // must not grow a sentence about them, because a note that is always
            // present stops being read.
            ...importEvidence.selfImports > 0 ? [`${importEvidence.selfImports} import(s) are this project's OWN package (${importEvidence.selfImportIdentity.join("; ")}), read from its manifest and classified LOCAL rather than third-party: ${importEvidence.selfImportLibraries.join(", ")}.`] : []
          ].join(" ")
        },
        relationshipEvidence,
        evidenceBreakdown: breakdown,
        effortEstimateHours,
        complexityScore: Math.min(10, complexityScore),
        riskAssessment: { level: riskLevel, factors: riskFactors },
        strategySteps
      }
    };
  }
  async function generateMigrationPlan(symbolName, targetLanguage, input) {
    const source = Array.isArray(input?.symbols) ? input : migrationSourceFromAnalysis(input);
    const outcome = await planMigration(symbolName, targetLanguage, source);
    return outcome.ok ? outcome.plan : null;
  }
  CrossLanguageMigrationAssistant2.generateMigrationPlan = generateMigrationPlan;
  const JS_BUILTINS = /* @__PURE__ */ new Set([
    "assert",
    "buffer",
    "child_process",
    "cluster",
    "console",
    "constants",
    "crypto",
    "dgram",
    "dns",
    "domain",
    "events",
    "fs",
    "http",
    "http2",
    "https",
    "module",
    "net",
    "os",
    "path",
    "perf_hooks",
    "process",
    "punycode",
    "querystring",
    "readline",
    "repl",
    "stream",
    "string_decoder",
    "sys",
    "timers",
    "tls",
    "trace_events",
    "tty",
    "url",
    "util",
    "v8",
    "vm",
    "wasi",
    "worker_threads",
    "zlib"
  ]);
  const RUST_STDLIB = /* @__PURE__ */ new Set(["std", "core", "alloc"]);
  const RUST_LOCAL = /* @__PURE__ */ new Set(["crate", "self", "super"]);
  const PYTHON_STDLIB = /* @__PURE__ */ new Set([
    "__future__",
    "abc",
    "argparse",
    "array",
    "ast",
    "asynchat",
    "asyncio",
    "asyncore",
    "atexit",
    "audioop",
    "base64",
    "bdb",
    "binascii",
    "bisect",
    "builtins",
    "bz2",
    "cProfile",
    "calendar",
    "cgi",
    "cgitb",
    "chunk",
    "cmath",
    "cmd",
    "code",
    "codecs",
    "codeop",
    "collections",
    "colorsys",
    "compileall",
    "concurrent",
    "configparser",
    "contextlib",
    "contextvars",
    "copy",
    "copyreg",
    "crypt",
    "csv",
    "ctypes",
    "curses",
    "dataclasses",
    "datetime",
    "dbm",
    "decimal",
    "difflib",
    "dis",
    "distutils",
    "doctest",
    "email",
    "encodings",
    "ensurepip",
    "enum",
    "errno",
    "faulthandler",
    "fcntl",
    "filecmp",
    "fileinput",
    "fnmatch",
    "formatter",
    "fractions",
    "ftplib",
    "functools",
    "gc",
    "getopt",
    "getpass",
    "gettext",
    "glob",
    "graphlib",
    "grp",
    "gzip",
    "hashlib",
    "heapq",
    "hmac",
    "html",
    "http",
    "idlelib",
    "imaplib",
    "imghdr",
    "imp",
    "importlib",
    "inspect",
    "io",
    "ipaddress",
    "itertools",
    "json",
    "keyword",
    "lib2to3",
    "linecache",
    "locale",
    "logging",
    "lzma",
    "mailbox",
    "mailcap",
    "marshal",
    "math",
    "mimetypes",
    "mmap",
    "modulefinder",
    "msilib",
    "msvcrt",
    "multiprocessing",
    "netrc",
    "nis",
    "nntplib",
    "ntpath",
    "numbers",
    "operator",
    "optparse",
    "os",
    "ossaudiodev",
    "pathlib",
    "pdb",
    "pickle",
    "pickletools",
    "pipes",
    "pkgutil",
    "platform",
    "plistlib",
    "poplib",
    "posix",
    "posixpath",
    "pprint",
    "profile",
    "pstats",
    "pty",
    "pwd",
    "py_compile",
    "pyclbr",
    "pydoc",
    "queue",
    "quopri",
    "random",
    "re",
    "readline",
    "reprlib",
    "resource",
    "rlcompleter",
    "runpy",
    "sched",
    "secrets",
    "select",
    "selectors",
    "shelve",
    "shlex",
    "shutil",
    "signal",
    "site",
    "smtpd",
    "smtplib",
    "sndhdr",
    "socket",
    "socketserver",
    "spwd",
    "sqlite3",
    "sre_compile",
    "sre_constants",
    "sre_parse",
    "ssl",
    "stat",
    "statistics",
    "string",
    "stringprep",
    "struct",
    "subprocess",
    "sunau",
    "symtable",
    "sys",
    "sysconfig",
    "syslog",
    "tabnanny",
    "tarfile",
    "telnetlib",
    "tempfile",
    "termios",
    "test",
    "textwrap",
    "threading",
    "time",
    "timeit",
    "tkinter",
    "token",
    "tokenize",
    "tomllib",
    "trace",
    "traceback",
    "tracemalloc",
    "tty",
    "turtle",
    "turtledemo",
    "types",
    "typing",
    "unicodedata",
    "unittest",
    "urllib",
    "uu",
    "uuid",
    "venv",
    "warnings",
    "wave",
    "weakref",
    "webbrowser",
    "winreg",
    "winsound",
    "wsgiref",
    "xdrlib",
    "xml",
    "xmlrpc",
    "zipapp",
    "zipfile",
    "zipimport",
    "zlib",
    "zoneinfo"
  ]);
  function classifyImport(specifier, language) {
    const raw = stripWrappingQuotes(String(specifier ?? "").trim());
    if (!raw) return null;
    const lang = normalizeMigrationLanguage(String(language ?? "").toLowerCase());
    if (lang === "go") {
      const first = raw.split("/")[0];
      return first.includes(".") ? "third-party" : "standard-library";
    }
    if (lang === "rust") {
      const first = raw.split("::")[0].trim();
      if (RUST_LOCAL.has(first)) return "local-crate";
      if (RUST_STDLIB.has(first)) return "standard-library";
      return "third-party";
    }
    if (lang === "javascript" || lang === "typescript") {
      if (raw.startsWith("node:")) return "standard-library";
      return JS_BUILTINS.has((raw.startsWith("node:") ? raw.slice("node:".length) : raw).split("/")[0]) ? "standard-library" : "third-party";
    }
    if (lang === "python") {
      if (raw.startsWith(".")) return "local-crate";
      const first = raw.split(".")[0];
      return PYTHON_STDLIB.has(first) ? "standard-library" : "third-party";
    }
    if (lang === "dart") {
      if (raw.startsWith("dart:")) return "standard-library";
      if (raw.startsWith("./") || raw.startsWith("../")) return "local-crate";
      if (raw.startsWith("package:")) return "third-party";
      return null;
    }
    return null;
  }
  CrossLanguageMigrationAssistant2.classifyImport = classifyImport;
  function isSelfImport(specifier, language, self) {
    if (!self) return false;
    const raw = stripWrappingQuotes(String(specifier ?? "").trim());
    if (!raw) return false;
    const lang = normalizeMigrationLanguage(String(language ?? "").toLowerCase());
    if (lang === "dart") return !!self.dartPackage && raw.startsWith(`package:${self.dartPackage}/`);
    if (lang === "python") return !!self.pythonImport && raw.split(".")[0] === self.pythonImport;
    if (lang === "go") return !!self.goModule && (raw === self.goModule || raw.startsWith(`${self.goModule}/`));
    if (lang === "typescript" || lang === "javascript") return !!self.npmPackage && (raw === self.npmPackage || raw.startsWith(`${self.npmPackage}/`));
    if (lang === "rust") return !!self.rustCrate && raw.split("::")[0].trim() === self.rustCrate;
    return false;
  }
  CrossLanguageMigrationAssistant2.isSelfImport = isSelfImport;
  function extractSourceDependencies(symbol, relationships, targetLanguage, selfIdentity) {
    const evidenced = /* @__PURE__ */ new Set();
    const evidencedClass = {};
    const selfImportLibraries = /* @__PURE__ */ new Set();
    const inferred = /* @__PURE__ */ new Set();
    const unmappedLibraries = /* @__PURE__ */ new Set();
    const stdlibWithoutRowLibraries = /* @__PURE__ */ new Set();
    const fallbackHostLibraries = /* @__PURE__ */ new Set();
    const unclassifiedLibraries = /* @__PURE__ */ new Set();
    const unclassifiedWithoutRowLibraries = /* @__PURE__ */ new Set();
    const indexed = Array.isArray(symbol?.imports) ? symbol.imports : [];
    const supplied = Array.isArray(symbol?.metadata?.imports) ? symbol.metadata.imports : [];
    const declared = [.../* @__PURE__ */ new Set([...indexed.map((x) => String(x).trim()).filter(Boolean), ...supplied.map((x) => String(x).trim()).filter(Boolean)])];
    const suppliedOnly = declared.filter((specifier) => !indexed.some((row) => String(row).trim() === specifier));
    const importCounts = { standardLibrary: 0, thirdParty: 0, localCrate: 0, selfImports: 0, unclassified: 0, mapped: 0, unmapped: 0, stdlibWithoutRow: 0, unclassifiedWithoutRow: 0, fallbackHostNames: 0 };
    const sourceLang = normalizeMigrationLanguage(String(symbol?.language ?? ""));
    const targetLang = normalizeMigrationLanguage(String(targetLanguage ?? ""));
    for (const entry of declared) {
      const specifier = String(entry ?? "").trim();
      if (!specifier) continue;
      const self = isSelfImport(specifier, symbol?.language, selfIdentity);
      const klass = self ? "local-crate" : classifyImport(specifier, symbol?.language);
      if (self) {
        importCounts.selfImports++;
        selfImportLibraries.add(specifier);
      }
      if (klass === "standard-library") importCounts.standardLibrary++;
      else if (klass === "local-crate") importCounts.localCrate++;
      else if (klass === "third-party") importCounts.thirdParty++;
      else importCounts.unclassified++;
      const isLibrary = klass === "third-party";
      if (klass === null) unclassifiedLibraries.add(specifier);
      if (klass === "local-crate") continue;
      const { name, excluded, hostRule } = canonicalPackageName(specifier, symbol?.language);
      if (hostRule === "fallback") {
        importCounts.fallbackHostNames++;
        fallbackHostLibraries.add(name ?? specifier);
      }
      if (!name) {
        if (excluded) log2.debug(`canonicalPackageName: excluded import "${specifier}" (${excluded})`);
        importCounts.unmapped++;
        continue;
      }
      const mapping = sourceLang && targetLang ? lookupEquivalence(sourceLang, targetLang, name) : null;
      evidenced.add(name);
      evidencedClass[name] = klass;
      if (mapping) {
        importCounts.mapped++;
      } else if (isLibrary) {
        importCounts.unmapped++;
        unmappedLibraries.add(name);
      } else if (klass === "standard-library") {
        importCounts.stdlibWithoutRow++;
        stdlibWithoutRowLibraries.add(name);
      } else {
        importCounts.unclassifiedWithoutRow++;
        unclassifiedWithoutRowLibraries.add(name);
      }
    }
    for (const relationship of relationships) {
      for (const side of [relationship.sourceFile, relationship.targetFile]) {
        const { name } = packageFromNodeModulesPath(side, symbol?.language);
        if (name) {
          evidenced.add(name);
          evidencedClass[name] ??= "third-party";
        }
      }
    }
    const sourceLanguage = normalizeMigrationLanguage(symbol?.language ?? "");
    const typeStr = String(symbol?.type ?? "").toLowerCase();
    const nameStr = String(symbol?.name ?? "").toLowerCase();
    if (sourceLanguage === "typescript" || sourceLanguage === "javascript") {
      if (typeStr.includes("api") || nameStr.includes("controller") || nameStr.includes("router")) inferred.add("express");
      if (typeStr.includes("entity") || typeStr.includes("model") || nameStr.includes("repo")) inferred.add("drizzle-orm");
      if (nameStr.includes("client") || nameStr.includes("fetch")) inferred.add("axios");
    } else if (sourceLanguage === "python") {
      if (typeStr.includes("api") || nameStr.includes("api") || nameStr.includes("route")) inferred.add("fastapi");
      if (typeStr.includes("entity") || typeStr.includes("model")) inferred.add("sqlalchemy");
    }
    return {
      evidenced: [...evidenced],
      evidencedClass,
      inferred: [...inferred].filter((name) => !evidenced.has(name)),
      // "Available" now means the index WAS READ and its rows classified — not that
      // a mapping happened to be found. Those are different facts and conflating
      // them is how a file with ten standard-library imports came to report
      // "unavailable".
      evidenceAvailable: declared.length > 0,
      importEvidence: {
        declared: declared.length,
        fromIndex: indexed.length,
        suppliedByCaller: suppliedOnly.length,
        standardLibrary: importCounts.standardLibrary,
        thirdParty: importCounts.thirdParty,
        localCrate: importCounts.localCrate,
        selfImports: importCounts.selfImports,
        selfImportLibraries: [...selfImportLibraries].sort(),
        selfImportIdentity: selfIdentity?.evidence ?? [],
        unclassified: importCounts.unclassified,
        /**
         * Imports whose class could not be determined because no rule is declared for
         * the language (Kotlin, Java, C#, Swift, Ruby, PHP, …). Named, LISTED in
         * `dependencies`, and deliberately NOT charged: a rule that cannot tell a
         * standard-library module from a distribution must not guess in the
         * direction that invents work.
         */
        unclassifiedLibraries: [...unclassifiedLibraries].sort(),
        mapped: importCounts.mapped,
        unmapped: importCounts.unmapped,
        unmappedLibraries: [...unmappedLibraries].sort(),
        stdlibWithoutRow: importCounts.stdlibWithoutRow,
        stdlibWithoutRowLibraries: [...stdlibWithoutRowLibraries].sort(),
        unclassifiedWithoutRow: importCounts.unclassifiedWithoutRow,
        unclassifiedWithoutRowLibraries: [...unclassifiedWithoutRowLibraries].sort(),
        fallbackHostNames: importCounts.fallbackHostNames,
        fallbackHostLibraries: [...fallbackHostLibraries].sort(),
        // No rule declared for this language, so the split cannot be trusted.
        classification: importCounts.unclassified > 0 && importCounts.thirdParty + importCounts.standardLibrary + importCounts.localCrate === 0 ? "unavailable" : "available"
      }
    };
  }
  function toEquivalence(lib, sourceLang, targetLang, provenance, klass = null) {
    const mapping = lookupEquivalence(sourceLang, targetLang, lib);
    if (provenance === "name-heuristic") {
      return {
        source: lib,
        target: mapping?.target ?? null,
        confidence: 0,
        status: "uncertain",
        provenance,
        unsupportedReason: mapping ? "ambiguous-mapping" : "unknown-library",
        notes: mapping ? `Name-based guess, not an observed import. If this component really uses ${lib}, the registered ${targetLang} equivalent is ${mapping.target}${mapping.notes ? ` (${mapping.notes})` : ""} \u2014 unverified.` : "Name-based guess, not an observed import; no equivalence is claimed and this does not contribute to effort or risk."
      };
    }
    if (mapping) {
      return { source: lib, target: mapping.target, confidence: 0.9, status: "supported", provenance, notes: mapping.notes };
    }
    if (klass === "standard-library") {
      return {
        source: lib,
        target: null,
        confidence: 0,
        status: "uncertain",
        provenance,
        unsupportedReason: "unknown-library",
        notes: "Standard-library import: there is no package to install or research, so this is listed for visibility only and is not charged effort."
      };
    }
    return {
      source: lib,
      target: null,
      confidence: 0,
      status: "uncertain",
      provenance,
      unsupportedReason: "unknown-library",
      notes: "No evidence-backed equivalence is registered; custom research is required."
    };
  }
  function migrationDictionaryRows() {
    const out = [];
    for (const [sourceLanguage, targetMap] of Object.entries(POLYGLOT_LIBRARY_DICTIONARY)) {
      for (const [targetLanguage, libraryMap] of Object.entries(targetMap ?? {})) {
        for (const [library, entry] of Object.entries(libraryMap ?? {})) {
          out.push({
            sourceLanguage,
            targetLanguage,
            library,
            target: entry.target,
            notes: entry.notes
          });
        }
      }
    }
    return out.sort(
      (a, b) => `${a.sourceLanguage}|${a.targetLanguage}|${a.library}`.localeCompare(`${b.sourceLanguage}|${b.targetLanguage}|${b.library}`)
    );
  }
  CrossLanguageMigrationAssistant2.migrationDictionaryRows = migrationDictionaryRows;
  function hasMigrationRoute(sourceLanguage, targetLanguage) {
    const targets = POLYGLOT_LIBRARY_DICTIONARY[String(sourceLanguage ?? "").toLowerCase()];
    return !!targets && Object.prototype.hasOwnProperty.call(targets, String(targetLanguage ?? "").toLowerCase());
  }
  CrossLanguageMigrationAssistant2.hasMigrationRoute = hasMigrationRoute;
  function lookupEquivalence(sourceLang, targetLang, libName) {
    const sl = sourceLang.toLowerCase();
    const tl = targetLang.toLowerCase();
    const dict = POLYGLOT_LIBRARY_DICTIONARY[sl];
    if (dict && dict[tl] && dict[tl][libName.toLowerCase()]) {
      return dict[tl][libName.toLowerCase()];
    }
    return null;
  }
})(CrossLanguageMigrationAssistant || (CrossLanguageMigrationAssistant = {}));

// src/intelligence/migration/migration-source.ts
function chunk(items, size = 400) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
var placeholders = (n) => new Array(n).fill("?").join(",");
function normalizeProjectPath(input) {
  let value = String(input ?? "").trim();
  const slashed = value.split("\\").join("/");
  value = slashed;
  while (value.startsWith("./")) value = value.slice(2);
  while (value.length > 1 && value.endsWith("/")) value = value.slice(0, -1);
  return value;
}
function escapeLikePrefix(input) {
  let escaped = "";
  for (const character of input) escaped += character === "%" || character === "_" ? `\\${character}` : character;
  return escaped;
}
async function loadMigrationSymbolsByPath(projectId, paths) {
  const empty = { symbols: [], unmatched: [], files: [] };
  const cleaned = [...new Set(paths.map((p) => normalizeProjectPath(p)))].filter(Boolean);
  if (cleaned.length === 0) return empty;
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  const symbols = [];
  const matchedFiles = /* @__PURE__ */ new Set();
  const unmatched = [];
  for (const path5 of cleaned) {
    const isProjectRoot = path5 === "." || path5 === "./" || path5 === "/";
    const prefix = escapeLikePrefix(path5);
    const rows = raw.prepare(
      `SELECT s.id AS id, s.name AS name, s.symbol_type AS type, s.line_start AS line,
                COALESCE(f.language, 'unknown') AS language,
                COALESCE(f.relative_path, 'unknown') AS file
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
         WHERE s.project_id = ?
           ${isProjectRoot ? "" : "AND (f.relative_path = ? OR f.relative_path LIKE ? ESCAPE '\\')"}
         ORDER BY f.relative_path, s.line_start, s.name`
    ).all(...isProjectRoot ? [projectId] : [projectId, path5, `${prefix}/%`]);
    if (rows.length === 0) {
      unmatched.push(path5);
      continue;
    }
    for (const r of rows) {
      matchedFiles.add(r.file);
      symbols.push({ id: r.id, name: r.name, type: r.type, language: r.language, file: r.file, line: toLine(r.line), imports: [] });
    }
  }
  const unique = [...new Map(symbols.map((s) => [s.id, s])).values()];
  return { symbols: unique, unmatched, files: [...matchedFiles].sort() };
}
async function attachFileImports(raw, projectId, symbols) {
  for (const symbol of symbols) symbol.imports = [];
  const byFile = /* @__PURE__ */ new Map();
  for (const symbol of symbols) {
    const file = String(symbol.file ?? "");
    if (!file || file === "unknown") continue;
    byFile.set(file, [...byFile.get(file) ?? [], symbol]);
  }
  for (const [file, owners] of byFile) {
    let specifiers = [];
    try {
      const rows = raw.prepare(
        `SELECT DISTINCT i.import_path AS path
           FROM brain_import i
           JOIN brain_file f ON f.id = i.file_id
           WHERE f.project_id = ? AND f.relative_path = ? AND i.is_external = 1 AND i.import_path IS NOT NULL
           ORDER BY i.import_path`
      ).all(projectId, file);
      specifiers = rows.map((row) => String(row.path).trim()).filter(Boolean);
    } catch (error) {
      void error;
    }
    for (const owner of owners) owner.imports = specifiers;
  }
}
function toLine(value) {
  if (value === null || value === void 0 || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function dedupeById(symbols) {
  const seen = /* @__PURE__ */ new Map();
  for (const symbol of symbols) seen.set(symbol.id, symbol);
  return [...seen.values()];
}
async function loadMigrationSymbolsById(projectId, ids) {
  if (ids.length === 0) return { symbols: [], unmatched: [] };
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  const symbols = [];
  const found = /* @__PURE__ */ new Set();
  for (const group of chunk(ids)) {
    const rows = raw.prepare(
      `SELECT s.id AS id, s.name AS name, s.symbol_type AS type,
                COALESCE(f.language, 'unknown') AS language,
                COALESCE(f.relative_path, 'unknown') AS file,
                s.line_start AS line
         FROM brain_symbol s
         LEFT JOIN brain_file f ON f.id = s.file_id
         WHERE s.project_id = ? AND s.id IN (${placeholders(group.length)})
         ORDER BY s.id`
    ).all(projectId, ...group);
    for (const row of rows) {
      found.add(row.id);
      symbols.push({ id: row.id, name: row.name, type: row.type, language: row.language, file: row.file, line: toLine(row.line), imports: [] });
    }
  }
  return { symbols, unmatched: ids.filter((id) => !found.has(id)) };
}
async function resolveMigrationSymbols(projectId, requestedNames, requestedPaths = [], requestedIds = []) {
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  const names = [...new Set(requestedNames.map((name) => String(name).trim().toLowerCase()).filter(Boolean))];
  const ids = [...new Set(requestedIds.map((id) => String(id).trim()).filter(Boolean))];
  const fromPaths = await loadMigrationSymbolsByPath(projectId, requestedPaths);
  const pathResolution = {
    paths: requestedPaths.map((p) => String(p ?? "").trim()).filter(Boolean),
    matched: fromPaths.symbols.length,
    unmatched: fromPaths.unmatched,
    files: fromPaths.files
  };
  const byId = await loadMigrationSymbolsById(projectId, ids);
  const symbolsById = byId.symbols;
  const idsUnmatched = byId.unmatched;
  if (names.length === 0) {
    const all2 = dedupeById([...fromPaths.symbols, ...symbolsById]);
    return { symbols: all2, symbolsFromPaths: fromPaths.symbols, symbolsById, idsUnmatched, pathResolution };
  }
  const symbols = [];
  for (const group of chunk(names)) {
    const rows = raw.prepare(
      `SELECT s.id AS id, s.name AS name, s.symbol_type AS type,
                COALESCE(f.language, 'unknown') AS language,
                COALESCE(f.relative_path, 'unknown') AS file,
                s.line_start AS line
         FROM brain_symbol s
         LEFT JOIN brain_file f ON f.id = s.file_id
         WHERE s.project_id = ? AND lower(s.name) IN (${placeholders(group.length)})
         ORDER BY s.name, s.file_id`
    ).all(projectId, ...group);
    symbols.push(...rows);
  }
  const all = dedupeById([...fromPaths.symbols, ...symbolsById, ...symbols]);
  return {
    symbols: all.sort((a, b) => a.file.localeCompare(b.file) || a.name.localeCompare(b.name)),
    // Tracked SEPARATELY from the union: a symbol named explicitly AND covered
    // by a path is contributed by the path, and a name-only request must report
    // zero path symbols. Reading provenance off the union cannot tell those
    // apart, which is why `symbolsFromPaths` exists.
    symbolsFromPaths: fromPaths.symbols,
    symbolsById,
    idsUnmatched,
    pathResolution
  };
}
async function loadMigrationContextForSymbols(projectId, dedupedSymbols, pathResolution) {
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  const nameById = /* @__PURE__ */ new Map();
  const fileById = /* @__PURE__ */ new Map();
  for (const symbol of dedupedSymbols) {
    nameById.set(symbol.id, symbol.name);
    fileById.set(symbol.id, symbol.file);
  }
  await attachFileImports(raw, projectId, dedupedSymbols);
  const requestedIds = [...new Set(dedupedSymbols.map((s) => s.id))];
  const relationships = [];
  const seen = /* @__PURE__ */ new Set();
  for (const group of chunk(requestedIds)) {
    const rows = raw.prepare(
      `SELECT id, source_symbol_id, target_symbol_id, source_external, target_external,
                relationship_type, confidence, line_number, is_cross_language,
                bridge_mechanism, is_cross_file
         FROM brain_relationship
         WHERE project_id = ?
           AND (source_symbol_id IN (${placeholders(group.length)})
                OR target_symbol_id IN (${placeholders(group.length)}))
         ORDER BY id`
    ).all(projectId, ...group, ...group);
    for (const r of rows) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      relationships.push({
        id: r.id,
        sourceSymbolId: r.source_symbol_id ?? null,
        targetSymbolId: r.target_symbol_id ?? null,
        sourceExternal: r.source_external ?? null,
        targetExternal: r.target_external ?? null,
        type: r.relationship_type,
        confidence: typeof r.confidence === "number" ? r.confidence : null,
        line: typeof r.line_number === "number" ? r.line_number : null,
        isCrossLanguage: r.is_cross_language === 1 || r.is_cross_language === true,
        bridgeMechanism: r.bridge_mechanism ?? null,
        isCrossFile: r.is_cross_file === 1 || r.is_cross_file === true
      });
    }
  }
  const endpointIds = /* @__PURE__ */ new Set();
  for (const r of relationships) {
    for (const id of [r.sourceSymbolId, r.targetSymbolId]) if (id && !nameById.has(id)) endpointIds.add(id);
  }
  for (const group of chunk([...endpointIds])) {
    if (!group.length) continue;
    for (const r of raw.prepare(
      `SELECT s.id AS id, s.name AS name, COALESCE(f.relative_path, 'unknown') AS file
         FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id
         WHERE s.project_id = ? AND s.id IN (${placeholders(group.length)})`
    ).all(projectId, ...group)) {
      nameById.set(r.id, r.name);
      fileById.set(r.id, r.file);
    }
  }
  const scale = raw.prepare(
    `SELECT (SELECT COUNT(*) FROM brain_symbol WHERE project_id = ?) AS symbols,
              (SELECT COUNT(*) FROM brain_relationship WHERE project_id = ?) AS relationships`
  ).get(projectId, projectId);
  return {
    requestedSymbols: dedupedSymbols,
    relationships,
    nameById,
    fileById,
    pathResolution: pathResolution ?? { paths: [], matched: 0, unmatched: [], files: [] },
    projectScale: { symbols: Number(scale?.symbols ?? 0), relationships: Number(scale?.relationships ?? 0) },
    work: { symbolsLoaded: dedupedSymbols.length, relationshipsLoaded: relationships.length }
  };
}

// src/intelligence/migration/migration-engine.ts
var RATES = Object.freeze({
  baseHoursPerComponent: 4,
  relationshipHoursPerEdge: 2,
  hoursPerUnmappedLibrary: 6
});
function calculateMigrationMethodology(plans) {
  const relationshipIds = /* @__PURE__ */ new Set();
  const chargedByKind = /* @__PURE__ */ new Map();
  const missingMappingKeys = /* @__PURE__ */ new Set();
  let missingMappingCount = 0;
  for (const plan of plans) {
    for (const relationship of plan.relationshipEvidence ?? []) {
      if (relationship.endpointsResolved === false) continue;
      if (relationship.isIntegrationPoint === false) continue;
      const identity = relationship.id || [relationship.sourceSymbolId ?? "", relationship.targetSymbolId ?? "", relationship.relationshipType].join("|");
      relationshipIds.add(identity);
      const kind = relationship.relationshipType || "unknown";
      const bucket = chargedByKind.get(kind) ?? /* @__PURE__ */ new Set();
      bucket.add(identity);
      chargedByKind.set(kind, bucket);
    }
    const measuredUnmapped = plan.dependencyProvenance?.imports?.unmappedLibraries;
    if (Array.isArray(measuredUnmapped)) {
      const file = String(plan.sourceFile ?? "");
      for (const library of measuredUnmapped) {
        const key = file ? `${file}::${library}` : `@${plans.indexOf(plan)}::${library}`;
        if (!missingMappingKeys.has(key)) {
          missingMappingKeys.add(key);
          missingMappingCount++;
        }
      }
    } else {
      missingMappingCount += (plan.dependencies ?? []).filter((dependency) => (dependency.confidence ?? 0) < 0.5).length;
    }
  }
  const relationshipHours = relationshipIds.size * RATES.relationshipHoursPerEdge;
  const relationshipByKind = [...chargedByKind.entries()].map(([kind, ids]) => ({
    kind,
    edges: ids.size,
    hours: ids.size * RATES.relationshipHoursPerEdge,
    // Share of the relationship budget, so a reader sees how much of the number
    // rests on this kind rather than having to divide it out themselves.
    shareOfRelationshipHours: relationshipHours ? ids.size * RATES.relationshipHoursPerEdge / relationshipHours : 0
  })).sort((a, b) => b.hours - a.hours || a.kind.localeCompare(b.kind));
  return {
    baseHours: plans.length * RATES.baseHoursPerComponent,
    relationshipHours,
    relationshipCount: relationshipIds.size,
    missingMappingHours: missingMappingCount * RATES.hoursPerUnmappedLibrary,
    missingMappingCount,
    /**
     * The constants, as numbers with units, so the total is arithmetic a reader can
     * check rather than prose they must trust. They are declared METHODOLOGY and are
     * not fitted against any completed migration.
     */
    rates: RATES,
    relationshipByKind,
    /**
     * The rate is FLAT across edge kinds, which is an assumption and not a
     * measurement: porting a `calls` edge means rewriting an invocation and its
     * arguments, while porting a `references` edge usually means changing a type
     * annotation or an import. Those are materially different amounts of work and
     * nothing here can say by how much, because the 2h is uncalibrated.
     *
     * What CAN be said — and is, because it is measured — is how much of the
     * relationship budget rests on that equivalence. On cobra's `command.go` cohort
     * the answer inverts the intuition: `references` is the largest single share and
     * `calls` is a minority of it.
     */
    relationshipRateNote: "One flat rate is applied to every charged edge kind. Porting a `calls` edge is not the same work as porting a `references` edge, so the split by kind below is how much of this total rests on that equivalence. The rate itself is uncalibrated methodology, not a measurement.",
    ordering: "dependency-first",
    deduplication: "relationship-id-or-structural-identity"
  };
}
function computeDependencyOrder(symbolNames, relationships) {
  const names = [...new Set(symbolNames)].filter(Boolean);
  const nameSet = new Set(names);
  const edges = [...new Map(
    relationships.filter((edge) => nameSet.has(edge.dependent) && nameSet.has(edge.dependency) && edge.dependent !== edge.dependency).map((edge) => [`${edge.dependent}|${edge.dependency}|${edge.relationshipType}`, edge])
  ).values()].sort((a, b) => `${a.dependent}|${a.dependency}|${a.relationshipType}`.localeCompare(`${b.dependent}|${b.dependency}|${b.relationshipType}`));
  const unresolvedMap = /* @__PURE__ */ new Map();
  for (const edge of relationships) {
    if (!nameSet.has(edge.dependent) || nameSet.has(edge.dependency)) continue;
    const key = `${edge.dependent}|${edge.dependency}|${edge.relationshipType}`;
    const seen = unresolvedMap.get(key);
    if (seen) seen.count++;
    else unresolvedMap.set(key, { ...edge, count: 1 });
  }
  const unresolvedDependencies = [...unresolvedMap.values()].sort(
    (a, b) => `${a.dependent}|${a.dependency}|${a.relationshipType}`.localeCompare(`${b.dependent}|${b.dependency}|${b.relationshipType}`)
  );
  const unresolvedSites = unresolvedDependencies.reduce((n, d) => n + d.count, 0);
  const outgoing = new Map(names.map((name) => [name, /* @__PURE__ */ new Set()]));
  const indegree = new Map(names.map((name) => [name, 0]));
  for (const edge of edges) {
    const dependents = outgoing.get(edge.dependency);
    if (dependents.has(edge.dependent)) continue;
    dependents.add(edge.dependent);
    indegree.set(edge.dependent, (indegree.get(edge.dependent) ?? 0) + 1);
  }
  const ready = names.filter((name) => indegree.get(name) === 0).sort();
  const order = [];
  while (ready.length) {
    const current = ready.shift();
    order.push(current);
    for (const dependent of [...outgoing.get(current) ?? []].sort()) {
      const next = (indegree.get(dependent) ?? 0) - 1;
      indegree.set(dependent, next);
      if (next === 0) {
        ready.push(dependent);
        ready.sort();
      }
    }
  }
  const cycles = [];
  const state = new Map(names.map((name) => [name, "unvisited"]));
  const stack = [];
  const seenCycles = /* @__PURE__ */ new Set();
  const visit = (name) => {
    state.set(name, "active");
    stack.push(name);
    for (const dependent of [...outgoing.get(name) ?? []].sort()) {
      if (state.get(dependent) === "unvisited") visit(dependent);
      else if (state.get(dependent) === "active") {
        const start = stack.indexOf(dependent);
        const cycle = stack.slice(start);
        const key = [...cycle].sort().join("|");
        if (!seenCycles.has(key)) {
          seenCycles.add(key);
          cycles.push([...cycle].sort());
        }
      }
    }
    stack.pop();
    state.set(name, "done");
  };
  for (const name of names.sort()) if (state.get(name) === "unvisited") visit(name);
  cycles.sort((a, b) => a.join("|").localeCompare(b.join("|")));
  const orderingStatus = cycles.length ? "cyclic" : edges.length === 0 && unresolvedDependencies.length === 0 ? "no-edges" : unresolvedDependencies.length || order.length !== names.length ? "partial" : "complete";
  const placed = new Set(order);
  const cycleMember = new Set(cycles.flat());
  const blockedBy = /* @__PURE__ */ new Map();
  const unplaceable = new Set(cycleMember);
  let grew = true;
  while (grew) {
    grew = false;
    for (const edge of edges) {
      if (!unplaceable.has(edge.dependency)) continue;
      if (unplaceable.has(edge.dependent)) continue;
      unplaceable.add(edge.dependent);
      grew = true;
    }
  }
  for (const name of names) {
    if (placed.has(name)) continue;
    const blockers = [];
    for (const edge of edges) {
      if (edge.dependent !== name) continue;
      if (!unplaceable.has(edge.dependency) || edge.dependency === name) continue;
      const cycle = cycles.find((c) => c.includes(edge.dependency));
      const label = cycle ? `cycle[${cycle.join(", ")}]` : edge.dependency;
      if (!blockers.includes(label)) blockers.push(label);
    }
    blockedBy.set(name, blockers.sort());
  }
  const omittedFromOrder = names.filter((name) => !placed.has(name)).map((name) => ({
    name,
    reason: cycleMember.has(name) ? "cycle-member" : "blocked-by-cycle",
    blockedBy: blockedBy.get(name) ?? []
  }));
  const orderStatement = omittedFromOrder.length === 0 ? `every one of the ${names.length} requested component(s) appears in dependencyOrder` : `dependencyOrder places ${order.length} of ${names.length} requested component(s); the other ${omittedFromOrder.length} cannot be ordered because ${cycles.length ? `${omittedFromOrder.filter((o) => o.reason === "cycle-member").length} sit in a dependency cycle and ${omittedFromOrder.filter((o) => o.reason === "blocked-by-cycle").length} depend on something that does` : "of a dependency cycle"} \u2014 they are named in dependencyGraph.omittedFromOrder and scheduled in the trailing wave, which is the only order a cycle permits`;
  return {
    order,
    graph: { edges, unresolvedDependencies, cycles, orderingStatus, omittedFromOrder, orderStatement }
  };
}
function computeMigrationWaves(order, relationships) {
  const position = /* @__PURE__ */ new Map();
  order.forEach((name, index) => position.set(name, index));
  const depth = /* @__PURE__ */ new Map();
  for (const name of order) {
    let d = 0;
    for (const edge of relationships) {
      if (edge.dependent !== name) continue;
      if (!position.has(edge.dependency)) continue;
      d = Math.max(d, (depth.get(edge.dependency) ?? 0) + 1);
    }
    depth.set(name, d);
  }
  const waves = [];
  for (const name of order) {
    const d = depth.get(name) ?? 0;
    while (waves.length <= d) waves.push([]);
    waves[d].push(name);
  }
  return waves;
}
async function generateMigrationPlans(projectId, request) {
  const requestedPaths = (request.paths ?? []).map((p) => String(p).trim()).filter(Boolean);
  const requestedNames = request.symbolNames.map((name) => String(name).trim()).filter(Boolean);
  const requestedSymbolIds = (request.symbolIds ?? []).map((id) => String(id).trim()).filter(Boolean);
  const resolved = await resolveMigrationSymbols(projectId, requestedNames, requestedPaths, requestedSymbolIds);
  const cohortIds = new Set(resolved.symbolsFromPaths.map((symbol) => symbol.id));
  const cohortNames = new Set(resolved.symbolsFromPaths.map((symbol) => String(symbol.name).toLowerCase()));
  const namesCoveredByCohort = (name) => {
    const wanted = name.toLowerCase();
    const matches = resolved.symbols.filter((symbol) => String(symbol.name).toLowerCase() === wanted);
    return matches.length > 0 && matches.every((symbol) => cohortIds.has(symbol.id));
  };
  const nameEntries = requestedNames.filter((name) => !namesCoveredByCohort(name)).map((name) => ({ kind: "name", name }));
  const symbolEntries = [
    ...resolved.symbolsFromPaths,
    ...resolved.symbolsById.filter((symbol) => !cohortIds.has(symbol.id))
  ].map((symbol) => ({ kind: "symbol", id: symbol.id, name: symbol.name, file: symbol.file }));
  const requestedEntries = [...nameEntries, ...symbolEntries];
  const entries = requestedEntries.slice(0, 100);
  const names = entries.map((entry) => entry.name);
  const normalizedTargetLanguage = String(request.targetLanguage ?? "").trim().toLowerCase();
  const selections = entries.map((entry) => {
    if (entry.kind === "symbol") return { entry, symbolId: entry.id ?? null, resolutionRefusal: null };
    const resolution = CrossLanguageMigrationAssistant.resolveMigrationName(entry.name, resolved.symbols);
    return resolution.ok ? { entry, symbolId: resolution.symbol.id, resolutionRefusal: null } : { entry, symbolId: null, resolutionRefusal: resolution.refusal };
  });
  const selectedSymbolIds = new Set(selections.map((selection) => selection.symbolId).filter((id) => !!id));
  const loadedSymbols = resolved.symbols.filter((symbol) => selectedSymbolIds.has(symbol.id));
  const context = await loadMigrationContextForSymbols(projectId, loadedSymbols, resolved.pathResolution);
  const analysis = {
    symbols: context.requestedSymbols,
    relationships: context.relationships,
    nameById: context.nameById,
    fileById: context.fileById
  };
  const plans = [];
  const unsupported = [];
  const refusalSamples = [];
  const symbolById = new Map(resolved.symbols.map((symbol) => [symbol.id, symbol]));
  const seenPlanned = /* @__PURE__ */ new Set();
  const seenRefusals = /* @__PURE__ */ new Set();
  let deduplicated = 0;
  const recordRefusal = (entry, refusal2, symbolId) => {
    const key = `${refusal2.reason}|${entry.name}`;
    if (seenRefusals.has(key)) {
      deduplicated++;
      return;
    }
    seenRefusals.add(key);
    const record = { symbolName: entry.name, reason: refusal2.detail, unsupportedReason: refusal2.reason };
    if (refusal2.candidates) record.candidates = refusal2.candidates;
    unsupported.push(record);
    const language = symbolId ? symbolById.get(symbolId)?.language ?? null : refusal2.candidates?.[0]?.language ?? null;
    refusalSamples.push({ reason: refusal2.reason, language });
  };
  for (const selection of selections) {
    if (selection.resolutionRefusal) {
      recordRefusal(selection.entry, selection.resolutionRefusal, null);
      continue;
    }
    if (!selection.symbolId) continue;
    if (seenPlanned.has(selection.symbolId)) {
      deduplicated++;
      continue;
    }
    const outcome = await CrossLanguageMigrationAssistant.planMigrationById(selection.symbolId, request.targetLanguage, analysis);
    if (outcome.ok) {
      plans.push(outcome.plan);
      seenPlanned.add(selection.symbolId);
      continue;
    }
    recordRefusal(selection.entry, outcome.refusal, selection.symbolId);
  }
  for (const id of resolved.idsUnmatched) {
    unsupported.push({
      symbolName: id,
      reason: `no indexed symbol carries the id "${id}"`,
      unsupportedReason: "missing-symbol"
    });
  }
  const planNames = plans.map((plan) => plan.componentName);
  const nameById = context.nameById;
  const plannedIds = /* @__PURE__ */ new Set();
  for (const plan of plans) {
    if (plan.symbolId) plannedIds.add(plan.symbolId);
    for (const evidence of plan.relationshipEvidence ?? []) {
      if (evidence.sourceSymbolId) plannedIds.add(evidence.sourceSymbolId);
      if (evidence.targetSymbolId) plannedIds.add(evidence.targetSymbolId);
    }
  }
  const graphRelationships = [];
  const externalName = (external, symbolId) => {
    if (symbolId) return nameById.get(symbolId) ?? null;
    const named = String(external ?? "").trim();
    return named ? named : null;
  };
  for (const relationship of context.relationships) {
    const sourceId = relationship.sourceSymbolId;
    const targetId = relationship.targetSymbolId;
    if (!plannedIds.has(sourceId ?? "") && !plannedIds.has(targetId ?? "")) continue;
    const dependent = externalName(relationship.sourceExternal, sourceId);
    const dependency = externalName(relationship.targetExternal, targetId);
    if (dependent && dependency) {
      if (dependent !== dependency) graphRelationships.push({ dependent, dependency, relationshipType: relationship.type });
      continue;
    }
    if (dependent && !dependency) {
      const endpoint = String(relationship.targetExternal ?? targetId ?? "").trim();
      if (endpoint) graphRelationships.push({ dependent, dependency: endpoint, relationshipType: relationship.type });
    } else if (dependency && !dependent) {
      const endpoint = String(relationship.sourceExternal ?? sourceId ?? "").trim();
      if (endpoint) graphRelationships.push({ dependent: endpoint, dependency, relationshipType: relationship.type });
    }
  }
  const { order: dependencyOrder, graph: dependencyGraph } = computeDependencyOrder(planNames, graphRelationships);
  const methodology = calculateMigrationMethodology(plans);
  const perPlanSumHours = plans.reduce((sum, plan) => sum + (Number(plan.effortEstimateHours) || 0), 0);
  const totalHours = methodology.baseHours + methodology.relationshipHours + methodology.missingMappingHours;
  const sharedRelationshipHours = perPlanSumHours - totalHours;
  const capped = requestedEntries.length - entries.length;
  const processedNames = new Set(names);
  const resolvedFromPaths = resolved.symbolsFromPaths.filter((symbol) => processedNames.has(symbol.name)).length;
  const scopePlannedIds = new Set(plans.map((plan) => plan.symbolId));
  let scopeIntegrationPoints = 0;
  let scopeInScope = 0;
  let scopeUnresolvable = 0;
  for (const plan of plans) {
    for (const edge of plan.relationshipEvidence ?? []) {
      if (edge.isIntegrationPoint === false) continue;
      scopeIntegrationPoints++;
      if (edge.endpointsResolved !== true) {
        scopeUnresolvable++;
        continue;
      }
      const other = edge.sourceSymbolId === plan.symbolId ? edge.targetSymbolId : edge.sourceSymbolId;
      if (other && scopePlannedIds.has(other)) scopeInScope++;
    }
  }
  const scopeOutOfScope = scopeIntegrationPoints - scopeInScope;
  const completeness = scopeIntegrationPoints ? scopeInScope / scopeIntegrationPoints : null;
  const scopeStatement = scopeIntegrationPoints === 0 ? "no integration points are indexed for these components, so this request covers no known integration surface" : completeness !== null && completeness < 0.5 ? `${scopeInScope} of ${scopeIntegrationPoints} integration points (${(completeness * 100).toFixed(1)}%) are inside this request; ${scopeOutOfScope} belong to components that were not asked for, so these plans alone are NOT a complete migration` : `${scopeInScope} of ${scopeIntegrationPoints} integration points (${((completeness ?? 0) * 100).toFixed(1)}%) are inside this request`;
  const baseWaves = computeMigrationWaves(dependencyOrder, graphRelationships) ?? [];
  const waveOf = /* @__PURE__ */ new Map();
  baseWaves.forEach((wave, index) => {
    for (const name of wave) waveOf.set(name, index);
  });
  const cyclicPeers = [...new Set(plans.map((p) => String(p.componentName)).filter((name) => !waveOf.has(name)))].sort();
  const waves = cyclicPeers.length ? [...baseWaves, cyclicPeers] : baseWaves;
  for (const name of cyclicPeers) waveOf.set(name, waves.length - 1);
  const renderName = (name) => {
    const withName = plans.filter((plan) => String(plan.componentName) === name);
    if (withName.length < 2) return [name];
    const byFile = /* @__PURE__ */ new Map();
    for (const plan of withName) {
      const file = String(plan.sourceFile ?? "unknown");
      byFile.set(file, [...byFile.get(file) ?? [], plan]);
    }
    if ([...byFile.values()].every((group) => group.length === 1)) {
      return [...byFile.keys()].sort().map((file) => `${name} (${file})`);
    }
    return withName.map((plan) => `${name} (${String(plan.sourceFile ?? "unknown")}:${plan.sourceLine ?? "?"})`).sort();
  };
  const waveLabels = waves.map((wave) => wave.flatMap(renderName));
  const wavePlan = waves.map((wave, index) => ({
    wave: index,
    symbols: plans.filter((plan) => waveOf.get(String(plan.componentName)) === index).map((plan) => ({ symbolId: plan.symbolId, name: String(plan.componentName), file: String(plan.sourceFile ?? "unknown"), line: plan.sourceLine ?? null }))
  }));
  const fileGroups = /* @__PURE__ */ new Map();
  for (const plan of plans) {
    const file = String(plan.sourceFile ?? "unknown");
    const group = fileGroups.get(file) ?? { file, symbols: 0, perPlanSumHours: 0, productionIntegrationPoints: 0, testIntegrationPoints: 0 };
    group.symbols++;
    group.perPlanSumHours += Number(plan.effortEstimateHours) || 0;
    group.productionIntegrationPoints += plan.evidenceBreakdown?.production ?? 0;
    group.testIntegrationPoints += plan.evidenceBreakdown?.test ?? 0;
    fileGroups.set(file, group);
  }
  const waveGroups = /* @__PURE__ */ new Map();
  for (const plan of plans) {
    const name = String(plan.componentName);
    const wave = waveOf.get(name);
    if (wave === void 0) continue;
    const group = waveGroups.get(wave) ?? { wave, symbols: 0, perPlanSumHours: 0 };
    group.symbols++;
    group.perPlanSumHours += Number(plan.effortEstimateHours) || 0;
    waveGroups.set(wave, group);
  }
  const languageBuckets = /* @__PURE__ */ new Map();
  const bucketFor = (language) => {
    const key = String(language ?? "unknown");
    const bucket = languageBuckets.get(key) ?? { language: key, symbols: 0, processed: 0, planned: 0, refused: 0 };
    languageBuckets.set(key, bucket);
    return bucket;
  };
  for (const symbol of resolved.symbols) bucketFor(symbol.language).symbols++;
  const identifiedLanguage = /* @__PURE__ */ new Map();
  for (const selection of selections) {
    if (!selection.symbolId) continue;
    const language = symbolById.get(selection.symbolId)?.language;
    if (language) identifiedLanguage.set(selection.symbolId, language);
  }
  for (const language of identifiedLanguage.values()) bucketFor(language).processed++;
  for (const plan of plans) {
    const language = plan.symbolId ? symbolById.get(plan.symbolId)?.language : null;
    if (language) bucketFor(language).planned++;
  }
  for (const sample of refusalSamples) if (sample.language) bucketFor(sample.language).refused++;
  const refusedBuckets = /* @__PURE__ */ new Map();
  for (const entry of unsupported) {
    const bucket = refusedBuckets.get(entry.unsupportedReason) ?? { reason: entry.unsupportedReason, count: 0, example: String(entry.symbolName) };
    bucket.count++;
    refusedBuckets.set(entry.unsupportedReason, bucket);
  }
  const cohort = {
    symbolsResolved: resolved.symbols.length,
    pathsRequested: resolved.pathResolution.paths,
    pathsUnmatched: resolved.pathResolution.unmatched,
    filesCovered: new Set(plans.map((p) => p.sourceFile)).size,
    work: {
      symbolsLoaded: context.work.symbolsLoaded,
      relationshipsLoaded: context.work.relationshipsLoaded,
      projectSymbols: context.projectScale.symbols,
      projectRelationships: context.projectScale.relationships
    },
    byFile: [...fileGroups.values()].sort((a, b) => b.perPlanSumHours - a.perPlanSumHours || a.file.localeCompare(b.file)),
    byWave: [...waveGroups.values()].sort((a, b) => a.wave - b.wave),
    wavePlan,
    byLanguage: [...languageBuckets.values()].sort((a, b) => b.symbols - a.symbols || a.language.localeCompare(b.language)),
    refusedByReason: [...refusedBuckets.values()].sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    statement: plans.length === 0 && unsupported.length > 0 ? `NO PLANS: all ${unsupported.length} resolved component(s) were refused \u2014 ${[...refusedBuckets.values()].map((b) => `${b.count} ${b.reason} (e.g. "${b.example}")`).join(", ")}. The cohort's language mix is ${[...languageBuckets.values()].map((b) => `${b.symbols} ${b.language}`).join(", ") || "empty (no symbols resolved)"}; the ${entries.length} entr${entries.length === 1 ? "y" : "ies"} the cap let through identified ${identifiedLanguage.size} component(s) (${[...languageBuckets.values()].filter((b) => b.processed).map((b) => `${b.processed} ${b.language}`).join(", ") || "none"}).` + // Scoping advice only when scoping is what failed: a target-language
    // refusal is not fixed by narrowing the paths, and telling the caller it
    // is would send them to re-run the same request.
    (resolved.pathResolution.paths.length > 0 || unsupported.some((entry) => entry.unsupportedReason === "unsupported-source") ? " Scope paths to the code you mean." : "") : resolved.pathResolution.paths.length > 0 ? `${resolved.symbols.length} indexed symbol(s) under ${resolved.pathResolution.paths.length} path(s), covering ${new Set(plans.map((p) => p.sourceFile)).size} file(s) in the plans returned${capped > 0 ? ` (${capped} of ${requestedEntries.length} resolved components were dropped by the 100-component cap; see truncation.cappedNames)` : ""}${resolved.pathResolution.unmatched.length ? `; ${resolved.pathResolution.unmatched.length} requested path(s) matched no indexed file: ${resolved.pathResolution.unmatched.join(", ")}` : ""}` : `${plans.length} plan(s) across ${new Set(plans.map((p) => p.sourceFile)).size} file(s)`
  };
  const evidenceTotals = plans.reduce(
    (acc, plan) => {
      const b = plan.evidenceBreakdown;
      if (!b) return acc;
      acc.production += b.production ?? 0;
      acc.test += b.test ?? 0;
      acc.unresolvable += b.unresolvable ?? 0;
      acc.structural += b.structural ?? 0;
      acc.crossLanguage += b.crossLanguage ?? 0;
      acc.withLine += b.withLine ?? 0;
      acc.withConfidence += b.withConfidence ?? 0;
      return acc;
    },
    { production: 0, test: 0, unresolvable: 0, structural: 0, crossLanguage: 0, withLine: 0, withConfidence: 0 }
  );
  const notGraphed = (() => {
    const u = dependencyGraph?.unresolvedDependencies;
    if (!Array.isArray(u) || u.length === 0) return { distinct: 0, sites: 0 };
    return {
      distinct: u.length,
      sites: u.reduce((n, d) => n + (typeof d?.count === "number" ? d.count : 1), 0)
    };
  })();
  return {
    targetLanguage: normalizedTargetLanguage,
    // W23 — the order keyed by identity. Built from the plans themselves, so an
    // entry can only name a component that exists. ONE ENTRY PER PLAN, not per
    // name: a name carried by four components yields four entries in that name's
    // position, so the sequence stays a valid order while every step is
    // actionable. `nameMatches` states the collision instead of hiding it.
    dependencyOrderPlan: dependencyOrder.flatMap(
      (name) => plans.filter((plan) => String(plan.componentName) === name).sort((a, b) => String(a.sourceFile).localeCompare(String(b.sourceFile)) || (a.sourceLine ?? 0) - (b.sourceLine ?? 0)).map((plan) => ({
        symbolId: String(plan.symbolId ?? ""),
        name,
        file: String(plan.sourceFile ?? "unknown"),
        line: plan.sourceLine ?? null,
        nameMatches: plans.filter((other) => String(other.componentName) === name).length
      }))
    ),
    plans,
    evidenceTotals,
    cohort,
    dependencyOrder,
    waves: waveLabels,
    scope: {
      integrationPoints: scopeIntegrationPoints,
      inScope: scopeInScope,
      outOfScope: scopeOutOfScope,
      unresolvable: scopeUnresolvable,
      completeness,
      statement: scopeStatement
    },
    dependencyGraph,
    unsupported,
    methodology,
    effort: {
      totalHours,
      perPlanSumHours,
      sharedRelationshipHours,
      reconciliation: sharedRelationshipHours === 0 ? "per-plan effort sums to the methodology total" : sharedRelationshipHours > 0 ? `per-plan effort sums to ${perPlanSumHours}h; ${sharedRelationshipHours}h of that is relationship time on edges cited by more than one plan, counted once in the ${totalHours}h methodology total` : (
        // Defensive: a NEGATIVE gap means the two views disagree, which is a
        // defect in the chargeability rule rather than a fact about the
        // request. Say so instead of printing "minus 4h of shared time".
        `INTERNAL MISMATCH: per-plan effort sums to ${perPlanSumHours}h but the methodology total is ${totalHours}h; the two views disagree and the total is not trustworthy`
      )
    },
    truncation: {
      truncated: deduplicated > 0 || capped > 0,
      requested: requestedEntries.length,
      returned: entries.length,
      deduplicated,
      capped,
      /** How many of the resolved symbols came from a `paths` cohort. */
      pathSymbols: resolvedFromPaths,
      /**
       * The order the cap applied. Resolution is sorted by file path then
       * symbol name, so the cap keeps the FIRST N in that order and the dropped
       * set is a property of the project layout rather than of a query plan.
       */
      selection: "first N resolved symbols by project-relative file path, then symbol name",
      // The dropped entries are the tail of the resolved request, in the
      // deterministic resolution order, and a same-named symbol is named WITH
      // its file so the caller can tell two `String`s apart.
      cappedNames: requestedEntries.slice(100).map((entry) => entry.kind === "symbol" ? `${entry.name} (${entry.file})` : entry.name),
      // W21: measured from the assembled graph rather than restated, so these cannot drift
      // from the payload they describe.
      dependenciesNotGraphed: notGraphed.distinct,
      dependencySitesNotGraphed: notGraphed.sites,
      graphIncompleteness: notGraphed.distinct === 0 ? null : `${notGraphed.distinct} distinct dependency name(s) (${notGraphed.sites} call site(s)) were derived from the evidence but could not be placed as edges, because their endpoint is not an indexed symbol. The dependency ORDER above is therefore partial for those names: they are named in dependencyGraph.unresolvedDependencies and absent from dependencyGraph.edges, which is not the same as there being no dependency.`
    }
  };
}
function formatMigrationPlans(result, format = "text") {
  if (format === "json") return JSON.stringify(result, null, 2);
  const lines = [
    `migration target: ${result.targetLanguage}`,
    `dependency order: ${result.dependencyOrder.join(" -> ") || "none"} (${result.dependencyGraph.orderingStatus})`,
    // The order's COVERAGE, on the line next to the order itself. A reader who
    // scans `dependency order:` and stops must not come away believing the list
    // is the whole plan — on a cyclic cohort it is often barely half of it.
    `order coverage: ${result.dependencyGraph.orderStatement}`,
    ...result.dependencyGraph.omittedFromOrder.length ? [
      `not placed in the order: ${result.dependencyGraph.omittedFromOrder.slice(0, 12).map((o) => `${o.name} (${o.reason}${o.blockedBy.length ? ` via ${o.blockedBy[0]}` : ""})`).join(", ")}${result.dependencyGraph.omittedFromOrder.length > 12 ? `, \u2026 and ${result.dependencyGraph.omittedFromOrder.length - 12} more` : ""}`
    ] : [],
    `methodology: base=${result.methodology.baseHours}h relationships=${result.methodology.relationshipHours}h missing-mappings=${result.methodology.missingMappingHours}h` + (result.methodology.missingMappingCount > 0 ? `  (${result.methodology.missingMappingCount} third-party librar${result.methodology.missingMappingCount === 1 ? "y has" : "ies have"} no registered mapping; each needs a target-language equivalent chosen by a human)` : ""),
    // The rate is one number, so which edges it is being applied to is part of the
    // number. Printing only the total let a reader assume it was mostly call sites
    // to port, and measured, it usually is not.
    //
    // The caveat is a CONDITION and not a sentence: a note that appears on every
    // result is a note the reader learns to skip, which is the one outcome that makes
    // it worse than printing nothing.
    ...(() => {
      const byKind = result.methodology.relationshipByKind ?? [];
      if (byKind.length === 0) return [];
      const top = byKind[0];
      const split = `  charged edges by kind (one flat ${result.methodology.rates.relationshipHoursPerEdge}h rate, uncalibrated): ` + byKind.map((k) => `${k.kind} ${k.edges}=${k.hours}h (${(k.shareOfRelationshipHours * 100).toFixed(0)}%)`).join(", ");
      if (top.kind === "calls" || top.shareOfRelationshipHours <= 0.25) return [split];
      return [
        split,
        `  note: the largest share is \`${top.kind}\` (${(top.shareOfRelationshipHours * 100).toFixed(0)}%), not \`calls\`. A \`calls\` edge is an invocation to rewrite; a \`${top.kind}\` edge usually is not. The same rate is applied to both and nothing here can say by how much they differ.`
      ];
    })(),
    // The authoritative figure, with the arithmetic that reconciles it against
    // the per-plan numbers printed below. Previously the header and the per-plan
    // `effort=` lines were both presented as totals and differed by 8h on a
    // two-symbol mutual-call request, with nothing explaining why.
    `total effort: ${result.effort.totalHours}h (${result.effort.reconciliation})`,
    // The scope line goes near the TOP, not in a footnote: a total effort number
    // read without it is the number most likely to be quoted in a plan and acted
    // on. Measured on cobra, this line is the difference between "328h" and
    // "328h, for 0.2% of the surface".
    `cohort: ${result.cohort.statement}`,
    `scope: ${result.scope.statement}`,
    ...result.cohort.byFile.length ? [`per file: ${result.cohort.byFile.slice(0, 10).map((f) => `${f.file} (${f.symbols} sym, ${f.perPlanSumHours}h)`).join("; ")}${result.cohort.byFile.length > 10 ? `; \u2026 and ${result.cohort.byFile.length - 10} more` : ""}`] : [],
    ...result.cohort.byWave.length ? [`per wave: ${result.cohort.byWave.map((w) => `wave ${w.wave + 1} = ${w.symbols} sym, ${w.perPlanSumHours}h`).join("; ")}`] : [],
    ...result.waves.length ? [
      `waves: ${result.waves.map((wave, i) => `${i + 1}[${wave.join(", ")}]`).join(" -> ")}` + // Say it once, where the numbers are, when a label carries a file —
      // otherwise `3[Foo (a.ts), Foo (b.ts)]` is the reader's only clue.
      (result.cohort.wavePlan.some((w) => w.symbols.length !== new Set(w.symbols.map((x) => x.name)).size) ? `  (a name shared by two components is labelled once per component; ${result.plans.length} plans are in ${result.cohort.wavePlan.length} waves \u2014 index them by cohort.wavePlan, not by name)` : "")
    ] : [],
    ...result.unsupported.length ? [
      `refused: ${result.unsupported.length} of ${result.truncation.returned} requested component(s) produced no plan \u2014 ${result.cohort.refusedByReason.map((r) => `${r.count} ${r.reason}`).join(", ")}; the reasons are listed under "unsupported" below` + (result.plans.length === 0 ? "  NO PLANS WERE PRODUCED" : "")
    ] : [],
    ...result.cohort.byLanguage.length ? [
      `cohort languages: ${result.cohort.byLanguage.slice(0, 8).map((b) => `${b.symbols} ${b.language}${b.processed ? ` [${b.processed} processed: ${b.planned} planned${b.refused ? `, ${b.refused} refused` : ""}]` : ""}`).join("; ")}`
    ] : [],
    `truncated: ${result.truncation.truncated} (${result.truncation.returned}/${result.truncation.requested}; ${result.truncation.deduplicated} duplicate, ${result.truncation.capped} over the 100-symbol cap)` + (result.truncation.cappedNames.length ? `
dropped by the cap, NOT planned: ${result.truncation.cappedNames.slice(0, 20).join(", ")}${result.truncation.cappedNames.length > 20 ? `, \u2026 and ${result.truncation.cappedNames.length - 20} more` : ""}` : "")
  ];
  const totals = result.evidenceTotals;
  if (totals && (totals.production || totals.test || totals.unresolvable || totals.structural || totals.crossLanguage)) {
    lines.push(
      `evidence: ${totals.production} production integration point(s), ${totals.test} test, ${totals.crossLanguage} crossing a language boundary` + (totals.structural ? `, ${totals.structural} structural (containment/export, not charged)` : "") + (totals.unresolvable ? `, ${totals.unresolvable} with an unresolvable endpoint (not charged)` : "") + (totals.withLine ? `; ${totals.withLine} carry a line` : "; no edge carries a line")
    );
  }
  if (result.dependencyGraph.unresolvedDependencies.length) lines.push(`unresolved dependencies: ${result.dependencyGraph.unresolvedDependencies.map((edge) => `${edge.dependent} -> ${edge.dependency}`).join(", ")}`);
  if (result.dependencyGraph.cycles.length) lines.push(`dependency cycles: ${result.dependencyGraph.cycles.map((cycle) => cycle.join(" -> ")).join("; ")}`);
  for (const plan of result.plans) {
    lines.push(
      `
${plan.componentName}: ${plan.sourceLanguage} -> ${plan.targetLanguage}  [${plan.sourceFile}]`,
      `effort=${plan.effortEstimateHours}h complexity=${plan.complexityScore}/10 risk=${plan.riskAssessment?.level}`
    );
    for (const factor of plan.riskAssessment?.factors ?? []) lines.push(`  why: ${factor}`);
    for (const dependency of plan.dependencies ?? []) {
      lines.push(`  ${dependency.source} -> ${dependency.target} (${Math.round((dependency.confidence ?? 0) * 100)}%, indexed import)`);
    }
    for (const guess of plan.inferredDependencies ?? []) {
      lines.push(`  ${guess.source} -> (${guess.target ?? "no registered equivalence"}) \u2014 name-based guess, not an observed import; excluded from effort and risk`);
    }
    if (!(plan.dependencies ?? []).length && !(plan.inferredDependencies ?? []).length) {
      lines.push(
        plan.dependencyProvenance?.importEvidence === "unavailable" ? "  library dependencies UNKNOWN: the index holds no external import rows for this file (not the same as 'none')" : "  no library dependency: every import this file declares is standard library or local crate"
      );
    }
    const b = plan.evidenceBreakdown;
    if (b) {
      const cross = b.crossLanguage > 0 ? `, ${b.crossLanguage} cross-language` : "";
      const structural = b.structural ? `, ${b.structural} structural` : "";
      lines.push(`  evidence: ${b.production} production + ${b.test} test integration points${cross}${structural}${b.unresolvable ? `, ${b.unresolvable} unresolvable` : ""}`);
    }
  }
  if (result.unsupported.length) {
    lines.push("\nunsupported:");
    for (const item of result.unsupported) {
      lines.push(`  ${item.symbolName}: ${item.reason}`);
      for (const candidate of item.candidates ?? []) lines.push(`    candidate: ${candidate.name} (${candidate.language}) in ${candidate.file}`);
    }
  }
  return lines.join("\n");
}

// src/mcp/tools/bb_migrate/handler.ts
function nonBlankEntries(option, value) {
  if (value === void 0 || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`bb_migrate: ${option} must be an array of strings`);
  const entries = value.map((item) => String(item ?? ""));
  const blank = entries.map((entry, index) => entry.trim() ? null : index).filter((index) => index !== null);
  if (blank.length > 0) {
    throw new Error(
      `bb_migrate: ${option} contains ${blank.length} blank entr${blank.length === 1 ? "y" : "ies"} (position${blank.length === 1 ? "" : "s"} ${blank.join(", ")}) \u2014 a blank entry names no component and would silently narrow the request; remove it or pass the component you mean`
    );
  }
  return entries.map((entry) => entry.trim());
}
var handler8 = async (args, { projectId, projectPath }) => {
  let symbolNames;
  let symbolIds;
  let cohortPaths;
  try {
    const modern = nonBlankEntries("symbolNames", args.symbolNames);
    if (args.symbolName !== void 0 && typeof args.symbolName !== "string") throw new Error("bb_migrate: symbolName must be a string");
    const legacy = typeof args.symbolName === "string" && args.symbolName.trim() ? [args.symbolName.trim()] : [];
    if (typeof args.symbolName === "string" && args.symbolName && !args.symbolName.trim()) throw new Error("bb_migrate: symbolName is blank \u2014 a blank name names no component");
    symbolNames = [.../* @__PURE__ */ new Set([...modern, ...legacy])];
    symbolIds = nonBlankEntries("symbolIds", args.symbolIds);
    const paths = nonBlankEntries("paths", args.paths);
    const projectRoot = path2.resolve(String(projectPath ?? "."));
    cohortPaths = paths.map((raw2) => {
      const value = String(raw2 ?? "").trim().split("\\").join("/");
      if (!value) return value;
      const absolute = path2.isAbsolute(value) ? path2.resolve(value) : path2.resolve(projectRoot, value);
      const relative2 = path2.relative(projectRoot, absolute).split("\\").join("/");
      return relative2 === "" ? "." : relative2.startsWith("..") ? value : relative2;
    });
  } catch (error) {
    return textResult(error instanceof Error ? error.message : String(error), true);
  }
  const targetLanguage = String(args.targetLanguage ?? "").trim();
  if (!targetLanguage) {
    return textResult("bb_migrate: targetLanguage must be a non-empty language name (for example rust, go, python)", true);
  }
  if (!symbolNames.length && !symbolIds.length && !cohortPaths.length) {
    return textResult("bb_migrate requires one of symbolNames (or symbolName), symbolIds, or paths, and targetLanguage", true);
  }
  const result = await generateMigrationPlans(projectId, { symbolNames, symbolIds, paths: cohortPaths, targetLanguage });
  const unmatchedIds = (result.unsupported ?? []).filter((entry) => entry.unsupportedReason === "missing-symbol").map((entry) => entry.symbolName);
  if (symbolIds.length && unmatchedIds.length > 0) {
    return textResult(`bb_migrate: no indexed symbol carries the id(s) ${unmatchedIds.map((id) => `"${id}"`).join(", ")}. Ids come from an earlier result's plans or from an ambiguity refusal's candidates.`, true);
  }
  if (cohortPaths.length && result.cohort?.pathsUnmatched?.length) {
    return textResult(`bb_migrate: no indexed file matches ${result.cohort.pathsUnmatched.map((file) => `"${file}"`).join(", ")}. Paths are project-relative; check the spelling against the project root.`, true);
  }
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  const planFiles = /* @__PURE__ */ new Set();
  for (const plan of result.plans) {
    const file = typeof plan.sourceFile === "string" ? plan.sourceFile : "";
    if (file && file !== "unknown") planFiles.add(file);
  }
  const migrationFiles = [...planFiles];
  const relativeToId = /* @__PURE__ */ new Map();
  if (migrationFiles.length) {
    for (const row of raw.prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ? AND relative_path IN (${migrationFiles.map(() => "?").join(",")})`).all(projectId, ...migrationFiles)) {
      relativeToId.set(row.relative_path, row.id);
    }
  }
  const freshnessRows = migrationFiles.map((file) => ({ fileId: relativeToId.get(file) ?? null }));
  const freshnessDetail = freshnessRows.length ? resolveRowsFreshnessDetailed(raw, projectId, freshnessRows) : null;
  const statuses = freshnessDetail?.statuses ?? /* @__PURE__ */ new Map();
  const statusOf = (relative2) => relative2 ? statuses.get(relativeToId.get(relative2) ?? "") ?? "missing" : "missing";
  for (const plan of result.plans) {
    plan.stale = statusOf(typeof plan.sourceFile === "string" ? plan.sourceFile : void 0) === "stale";
  }
  const unresolvedPlans = result.plans.filter((plan) => !plan.sourceFile || plan.sourceFile === "unknown").length;
  const summary = {
    fresh: freshnessRows.filter((row) => statuses.get(row.fileId ?? "") === "fresh").length,
    stale: freshnessRows.filter((row) => statuses.get(row.fileId ?? "") === "stale").length,
    missing: freshnessRows.filter((row) => statuses.get(row.fileId ?? "") !== "fresh" && statuses.get(row.fileId ?? "") !== "stale").length + unresolvedPlans
  };
  const envelopeSource = { ...summary, staleRatio: freshnessRows.length ? (summary.stale + summary.missing) / freshnessRows.length : 0, freshnessMode: "complete" };
  const stalePlans = result.plans.filter((plan) => plan.stale).length;
  if (args.format === "json") {
    const parsed = JSON.parse(formatMigrationPlans(result, "json"));
    parsed.freshness = buildStalenessEnvelope(envelopeSource, { kind: "dir", autoRefresh: false });
    return textResult(JSON.stringify(parsed, null, 2));
  }
  const text = formatMigrationPlans(result, "text");
  const notice = stalePlans > 0 ? `\u26A0 ${stalePlans} of ${result.plans.length} plans reference files changed since the last index \u2014 reindex before acting on these plans.

` : "";
  const staleish = summary.stale + summary.missing;
  const footer = staleish > 0 ? `

${summary.stale} stale, ${summary.missing} missing of ${freshnessRows.length} plan files \u2014 ${FRESHNESS_REMEDIATION_MANUAL_ONLY.dir}` : "";
  return textResult(notice + text + footer);
};

// src/intelligence/documentation/doc-engine.ts
import { createHash } from "crypto";
import { readFileSync as readFileSync3 } from "fs";
import path3 from "path";
var DocRequestError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "DocRequestError";
  }
};
var DEFAULT_EVIDENCE_LIMIT = 20;
var MAX_EVIDENCE_LIMIT = 100;
var DEFAULT_TOKEN_BUDGET = 8e3;
var MAX_TOKEN_BUDGET = 16e3;
var RELATIONSHIP_FETCH_CAP = 40;
var IMPORT_FETCH_CAP = 40;
var SCOPE_FILE_CAP = 500;
function clamp(value, fallback, max) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(1, Math.min(max, Math.floor(n))) : fallback;
}
function resolveTokenBudget(requested) {
  const n = Number(requested);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_TOKEN_BUDGET;
  return Math.max(1, Math.min(MAX_TOKEN_BUDGET, Math.floor(n)));
}
var PROSE_NAME_LANGUAGES = /* @__PURE__ */ new Set(["markdown"]);
var proseExtensionCache = null;
function proseNameExtensions() {
  if (proseExtensionCache) return proseExtensionCache.prose;
  const prose = /* @__PURE__ */ new Set();
  for (const [extension, language] of languageExtensionEntries()) {
    if (PROSE_NAME_LANGUAGES.has(language)) prose.add(extension);
  }
  proseExtensionCache = { prose };
  return prose;
}
function isProseNameFile(filePath) {
  if (typeof filePath !== "string" || filePath.length === 0) return false;
  const slash = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
  const dot = filePath.lastIndexOf(".");
  if (dot < slash + 1) return false;
  const ext = filePath.slice(dot + 1).toLowerCase();
  if (!ext) return false;
  const cached = proseNameExtensions();
  return cached.has(ext);
}
function factsPerSection(detail, limit) {
  if (detail === "brief") return Math.max(1, Math.min(5, limit));
  if (detail === "deep") return limit * 3;
  return limit;
}
function quote(value) {
  return String(value ?? "").split("`").join("'");
}
function collapse(value) {
  const text = String(value ?? "");
  let out = "";
  let pendingSpace = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === " " || ch === "	" || ch === "\n" || ch === "\r" || ch === "\v" || ch === "\f") {
      if (out.length > 0) pendingSpace = true;
      continue;
    }
    if (pendingSpace) {
      out += " ";
      pendingSpace = false;
    }
    out += ch;
  }
  return out;
}
function splitLines(text) {
  const parts = text.split("\n");
  for (let i = 0; i < parts.length; i++) if (parts[i].endsWith("\r")) parts[i] = parts[i].slice(0, -1);
  return parts;
}
function splitOnChars(text, chars) {
  const parts = [];
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (chars.includes(ch)) {
      if (current.length > 0) parts.push(current);
      current = "";
    } else current += ch;
  }
  if (current.length > 0) parts.push(current);
  return parts;
}
function stripCommentMarker(line) {
  let body = line;
  if (body.startsWith("/**")) body = body.slice(3);
  else if (body.startsWith("/*")) body = body.slice(2);
  if (body.startsWith(" ")) body = body.slice(1);
  if (body.endsWith("*/")) body = body.slice(0, -2).trimEnd();
  if (body.startsWith("*")) {
    body = body.slice(1);
    if (body.startsWith(" ")) body = body.slice(1);
  } else if (body.startsWith("//")) {
    body = body.slice(2);
    if (body.startsWith(" ")) body = body.slice(1);
  }
  return body;
}
function stripExtension(name) {
  const slash = name.lastIndexOf("/");
  const dot = name.lastIndexOf(".");
  return dot > slash + 1 ? name.slice(0, dot) : name;
}
function dirOf(relPath) {
  const slash = relPath.lastIndexOf("/");
  return slash < 0 ? "" : relPath.slice(0, slash + 1);
}
function baseOf(relPath) {
  const slash = relPath.lastIndexOf("/");
  return slash < 0 ? relPath : relPath.slice(slash + 1);
}
function sanitizeIdPart(value) {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    const keep = code >= 48 && code <= 57 || code >= 65 && code <= 90 || code >= 97 && code <= 122 || code === 45 || code === 46 || code === 47 || code === 95 || code === 58;
    out += keep ? value[i] : "_";
  }
  return out;
}
function makeCitationId(parts) {
  return parts.map((part) => sanitizeIdPart(part === void 0 || part === null ? "" : String(part))).filter((part) => part.length > 0).join(":");
}
var FreshnessResolver = class {
  statuses;
  constructor(raw, projectId, fileIds) {
    this.statuses = /* @__PURE__ */ new Map();
    const unique = [...new Set(fileIds.filter(Boolean))];
    if (!unique.length) return;
    const resolved = resolveRowsFreshnessDetailed(raw, projectId, unique.map((fileId) => ({ fileId })));
    for (const [fileId, status] of resolved.statuses) this.statuses.set(fileId, status);
  }
  /** Unknown when the id was not among the files this generation resolved. */
  of(fileId) {
    if (!fileId) return "unknown";
    return this.statuses.get(fileId) ?? "unknown";
  }
};
var CAP_BY_CLASSIFICATION = {
  extracted: 1,
  inferred: 0.85,
  generated: 0.85,
  unknown: 0
};
var CAP_BY_FRESHNESS = {
  fresh: 1,
  unknown: 0.7,
  stale: 0.5,
  missing: 0.3
};
function deriveConfidence(classification, citations) {
  if (classification === "unknown") return null;
  let cap = CAP_BY_CLASSIFICATION[classification];
  for (const citation of citations) {
    const freshnessCap = CAP_BY_FRESHNESS[citation.freshness];
    if (freshnessCap < cap) cap = freshnessCap;
  }
  return Math.round(cap * 100) / 100;
}
function addCitation(citations, spec, resolver) {
  const base = makeCitationId([spec.kind, ...spec.idParts]);
  let id = base;
  let ordinal = 2;
  while (citations.some((citation) => citation.id === id)) id = `${base}#${ordinal++}`;
  const freshness = spec.fileId ? resolver.of(spec.fileId) : spec.indexScoped ? "fresh" : "unknown";
  citations.push({
    id,
    kind: spec.kind,
    path: spec.relPath,
    symbol: spec.symbol || void 0,
    symbolId: spec.symbolId || void 0,
    lineStart: spec.lineStart || void 0,
    lineEnd: spec.lineEnd || void 0,
    relationshipType: spec.relationshipType,
    evidence: spec.evidence,
    freshness,
    confidence: Math.round(CAP_BY_FRESHNESS[freshness] * 100) / 100
  });
  return id;
}
function fact(classification, statement, citationIds, citations) {
  const cited = citationIds.map((id) => citations.find((citation) => citation.id === id)).filter((c) => Boolean(c));
  return { classification, statement, confidence: deriveConfidence(classification, cited), citationIds };
}
function queryRows(raw, sql, ...params) {
  return raw.prepare(sql).all(...params).map((row) => ({ ...row, __raw: raw }));
}
var SourceReader = class {
  lines = /* @__PURE__ */ new Map();
  docstrings = /* @__PURE__ */ new Map();
  readLines(absPath) {
    if (this.lines.has(absPath)) return this.lines.get(absPath) ?? null;
    let value = null;
    try {
      value = splitLines(readFileSync3(absPath, "utf8"));
    } catch {
      value = null;
    }
    this.lines.set(absPath, value);
    return value;
  }
  /** The comment block immediately above `lineStart`, or null when there is none. */
  docstring(absPath, lineStart) {
    if (!absPath || !lineStart) return null;
    if (isProseNameFile(absPath)) return null;
    const key = `${absPath}:${lineStart}`;
    if (this.docstrings.has(key)) return this.docstrings.get(key) ?? null;
    const fileLines = this.readLines(absPath);
    let result = null;
    if (fileLines) {
      const before = fileLines.slice(0, Math.max(0, lineStart - 1)).reverse();
      const comments = [];
      for (const line of before) {
        const trimmed = line.trim();
        if (!trimmed) {
          if (comments.length) break;
          continue;
        }
        const isBlock = trimmed.startsWith("/**");
        if (isBlock || trimmed.startsWith("*") || trimmed.startsWith("//")) {
          comments.unshift(stripCommentMarker(trimmed));
          if (isBlock) break;
        } else break;
      }
      const text = collapse(comments.join(" "));
      result = text.length ? text : null;
    }
    this.docstrings.set(key, result);
    return result;
  }
  /** The whole file as text, for the test-reference scan. Read once. */
  text(absPath) {
    const fileLines = this.readLines(absPath);
    return fileLines ? fileLines.join("\n") : null;
  }
  /** Line count, or null when the file cannot be read. Memoised per path. */
  lineCount(absPath) {
    const fileLines = this.readLines(absPath);
    return fileLines ? fileLines.length : null;
  }
  exists(absPath) {
    return this.readLines(absPath) !== null;
  }
};
function normalizeTarget(raw) {
  let value = raw.trim();
  while (value.startsWith("./")) value = value.slice(2);
  while (value.startsWith("/")) value = value.slice(1);
  while (value.endsWith("/")) value = value.slice(0, -1);
  return value;
}
function resolveFileTarget(raw, projectId, projectPath, target, cap) {
  const normalized = normalizeTarget(target);
  if (!normalized) return [];
  const absolute = path3.isAbsolute(target) ? target : path3.resolve(projectPath, target);
  const exact = queryRows(
    raw,
    "SELECT * FROM brain_file WHERE project_id=? AND (relative_path=? OR relative_path=? OR path=? OR path=?) ORDER BY relative_path LIMIT ?",
    projectId,
    target,
    normalized,
    target,
    absolute,
    cap
  );
  if (exact.length) return exact;
  const byDirectory = queryRows(
    raw,
    "SELECT * FROM brain_file WHERE project_id=? AND relative_path LIKE ? ORDER BY relative_path LIMIT ?",
    projectId,
    `${normalized}/%`,
    cap
  );
  if (byDirectory.length) return byDirectory;
  const candidates = queryRows(
    raw,
    "SELECT * FROM brain_file WHERE project_id=? AND instr(relative_path, ?) > 0 ORDER BY relative_path LIMIT ?",
    projectId,
    normalized,
    Math.max(cap * 10, 200)
  );
  const stem = stripExtension(baseOf(normalized));
  return candidates.filter((row) => {
    const base = baseOf(String(row.relative_path ?? ""));
    return base === normalized || base === `${normalized}` || stripExtension(base) === stem;
  }).slice(0, cap);
}
function targetFiles(raw, projectId, projectPath, request, scopeCap) {
  const target = request.target ? String(request.target) : "";
  const normalized = normalizeTarget(target);
  if (request.mode === "file") return { files: resolveFileTarget(raw, projectId, projectPath, target, scopeCap), truncated: 0 };
  if (request.mode === "module") {
    if (!normalized) return { files: [], truncated: 0 };
    const total = Number(queryRows(raw, "SELECT count(*) AS c FROM brain_file WHERE project_id=? AND (relative_path LIKE ? OR relative_path LIKE ?)", projectId, `${normalized}/%`, `${normalized}%`)[0]?.c ?? 0);
    const files = queryRows(raw, "SELECT * FROM brain_file WHERE project_id=? AND (relative_path LIKE ? OR relative_path LIKE ?) ORDER BY relative_path LIMIT ?", projectId, `${normalized}/%`, `${normalized}%`, scopeCap);
    return { files, truncated: Math.max(0, total - files.length) };
  }
  if (request.mode === "coverage") {
    const clause = normalized ? "AND (relative_path LIKE ? OR relative_path LIKE ?)" : "";
    const params = normalized ? [projectId, `${normalized}/%`, `${normalized}%`, scopeCap] : [projectId, scopeCap];
    const total = Number(queryRows(raw, `SELECT count(*) AS c FROM brain_file WHERE project_id=? ${clause}`, ...params.slice(0, -1))[0]?.c ?? 0);
    const files = queryRows(raw, `SELECT * FROM brain_file WHERE project_id=? ${clause} ORDER BY relative_path LIMIT ?`, ...params);
    return { files, truncated: Math.max(0, total - files.length) };
  }
  if (request.mode === "project" || request.mode === "api") {
    const total = Number(queryRows(raw, "SELECT count(*) AS c FROM brain_file WHERE project_id=?", projectId)[0]?.c ?? 0);
    const poolSize = Math.min(SCOPE_FILE_CAP * 2, Math.max(total, scopeCap));
    const candidates = queryRows(raw, "SELECT * FROM brain_file WHERE project_id=? ORDER BY relative_path LIMIT ?", projectId, poolSize);
    const counts = /* @__PURE__ */ new Map();
    const ids = candidates.map((row) => String(row.id));
    for (let i = 0; i < ids.length; i += 400) {
      const slice = ids.slice(i, i + 400);
      for (const row of queryRows(raw, `SELECT file_id, count(*) AS c FROM brain_symbol WHERE project_id=? AND file_id IN (${slice.map(() => "?").join(",")}) GROUP BY file_id`, projectId, ...slice)) {
        counts.set(String(row.file_id), Number(row.c ?? 0));
      }
    }
    const ranked = [...candidates].sort((a, b) => {
      const configA = Number(a.is_config_file ?? 0), configB = Number(b.is_config_file ?? 0);
      if (configA !== configB) return configA - configB;
      const dotA = String(a.relative_path ?? "").startsWith(".") ? 1 : 0;
      const dotB = String(b.relative_path ?? "").startsWith(".") ? 1 : 0;
      if (dotA !== dotB) return dotA - dotB;
      const mdA = String(a.relative_path ?? "").endsWith(".md") ? 1 : 0;
      const mdB = String(b.relative_path ?? "").endsWith(".md") ? 1 : 0;
      if (mdA !== mdB) return mdA - mdB;
      const countA = counts.get(String(a.id)) ?? 0;
      const countB = counts.get(String(b.id)) ?? 0;
      if (countA !== countB) return countB - countA;
      return String(a.relative_path ?? "") < String(b.relative_path ?? "") ? -1 : 1;
    });
    const files = ranked.slice(0, scopeCap);
    return { files, truncated: Math.max(0, total - files.length) };
  }
  return { files: [], truncated: 0 };
}
async function discoverFeatureSymbols(raw, projectId, request, limit) {
  const started = Date.now();
  const target = String(request.target ?? "").toLowerCase();
  const lexical = queryRows(
    raw,
    `SELECT s.*, f.path, f.relative_path, f.language AS file_language, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
     WHERE s.project_id=? AND (lower(s.name) LIKE ? OR lower(COALESCE(s.docstring,'')) LIKE ? OR lower(COALESCE(s.qualified_name,'')) LIKE ?)
     ORDER BY s.gravity_score DESC, s.line_start LIMIT ?`,
    projectId,
    `%${target}%`,
    `%${target}%`,
    `%${target}%`,
    limit
  );
  const out = { symbols: lexical, lexical: lexical.length, semantic: 0, semanticError: null, lexicalOnly: request.detail !== "deep", ms: 0 };
  if (request.detail !== "deep") {
    out.ms = Date.now() - started;
    return out;
  }
  try {
    const discovered = await semanticVectorSearch(projectId, String(request.target ?? ""), { maxResults: limit });
    const already = new Set(lexical.map((row) => row.id));
    const ids = discovered.results.map((result) => result.entityId).filter((id) => Boolean(id) && !already.has(id));
    out.semantic = ids.length;
    if (ids.length) {
      const semantic = queryRows(
        raw,
        `SELECT s.*, f.path, f.relative_path, f.language AS file_language, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
         WHERE s.project_id=? AND s.id IN (${ids.map(() => "?").join(",")}) ORDER BY s.gravity_score DESC, s.line_start LIMIT ?`,
        projectId,
        ...ids,
        limit
      );
      out.symbols = [...lexical, ...semantic].slice(0, limit);
    }
  } catch (error) {
    out.semanticError = collapse(error?.message ?? String(error)) || "semantic discovery failed";
  }
  out.ms = Date.now() - started;
  return out;
}
var DECLARATION_KINDS = /* @__PURE__ */ new Set([
  "class",
  "struct",
  "interface",
  "enum",
  "type",
  "trait",
  "function",
  "method",
  "module",
  "namespace",
  "protocol",
  "record",
  "union",
  "object",
  "actor",
  "delegate"
]);
var RESOLUTION_CAP = 200;
function isDeclarationKind(kind) {
  return DECLARATION_KINDS.has(String(kind ?? "").toLowerCase());
}
function qualifierHint(target) {
  const sep2 = target.includes("::") ? "::" : ".";
  const parts = target.split(sep2).filter(Boolean);
  return parts.length < 2 ? null : parts[parts.length - 2] ?? null;
}
function pathMatchesQualifier(relativePath, hint) {
  const parts = relativePath.split("\\").join("/").split("/").filter(Boolean);
  if (!parts.length) return false;
  const dirs = parts.slice(0, -1);
  if (dirs.includes(hint)) return true;
  const file = parts[parts.length - 1] ?? "";
  if (file.replace(/\.[^.]+$/, "") === hint) return true;
  return dirs.some((_, index) => dirs.slice(index).join(".") === hint);
}
function resolveSymbolSubject(raw, projectId, target) {
  const columns = "SELECT s.*, f.path, f.relative_path, f.language AS file_language, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id";
  const sep2 = target.includes("::") ? "::" : ".";
  const parts = target.split(sep2).filter((part) => part.length > 0);
  const leaf = parts.length ? parts[parts.length - 1] : target;
  const hint = qualifierHint(target);
  const byName = (name) => queryRows(raw, `${columns} WHERE s.project_id=? AND s.name=? ORDER BY s.line_start LIMIT ?`, projectId, name, RESOLUTION_CAP);
  let matches = leaf !== target ? byName(leaf) : byName(target);
  if (!matches.length && leaf !== target) matches = byName(target);
  const copiesCapped = matches.length >= RESOLUTION_CAP;
  const dedupe = /* @__PURE__ */ new Map();
  for (const row of matches) dedupe.set(String(row.id ?? `${row.relative_path}:${row.line_start}:${row.name}`), row);
  const copies = [...dedupe.values()];
  const totalCopies = copies.length;
  let candidates = copies;
  let resolvedBy = totalCopies === 1 ? "single-name" : "name-only";
  if (hint !== null && copies.length) {
    const exactQualified = copies.filter((row) => String(row.qualified_name ?? "") === target);
    const byPath = copies.filter((row) => pathMatchesQualifier(String(row.relative_path ?? ""), hint));
    const selected = exactQualified.length ? exactQualified : byPath;
    if (selected.length) {
      candidates = selected;
      resolvedBy = exactQualified.length ? "qualified-name" : "qualified-path";
    }
  }
  const declarations = candidates.filter((row) => isDeclarationKind(row.symbol_type));
  const preferred = declarations.length ? declarations : candidates;
  if (hint === null && declarations.length && declarations.length < candidates.length) resolvedBy = "declaration-kind";
  const ordered = [...preferred].sort((left, right) => {
    const byPath = String(left.relative_path ?? "").localeCompare(String(right.relative_path ?? ""));
    return byPath !== 0 ? byPath : Number(left.line_start ?? 0) - Number(right.line_start ?? 0);
  });
  const primary = ordered.length === 1 ? ordered[0] : null;
  const subject = {
    declared: ordered.length > 1 ? "union" : "single",
    subjects: ordered.length,
    copies: totalCopies,
    copiesCapped,
    resolvedBy,
    symbolIds: ordered.map((row) => String(row.id ?? "")).filter(Boolean),
    primary: primary ? { name: String(primary.name ?? ""), symbolType: String(primary.symbol_type ?? ""), relativePath: String(primary.relative_path ?? ""), lineStart: primary.line_start == null ? null : Number(primary.line_start) } : null
  };
  return { symbols: ordered, subject };
}
async function targetSymbols(raw, projectId, request, files, limit) {
  const target = request.target ? String(request.target) : "";
  if (request.mode === "symbol") {
    const resolved = resolveSymbolSubject(raw, projectId, target);
    return { symbols: resolved.symbols, feature: null, subject: resolved.subject };
  }
  if (request.mode === "api") {
    const columns = "SELECT s.*, f.path, f.relative_path, f.language AS file_language, f.id AS source_file_id, f.framework_type FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id";
    const placeholders2 = HTTP_FRAMEWORK_TYPES.map(() => "?").join(",");
    const frameworkFiles = queryRows(raw, `SELECT id, relative_path, framework_type FROM brain_file WHERE project_id=? AND framework_type IN (${placeholders2})`, projectId, ...HTTP_FRAMEWORK_TYPES);
    const frameworkById = new Map(frameworkFiles.map((row) => [String(row.id), row]));
    const byFile = frameworkFiles.length ? queryRows(raw, `${columns} WHERE s.project_id=? AND s.file_id IN (${frameworkFiles.map(() => "?").join(",")}) AND s.visibility IN ('export','public') LIMIT ?`, projectId, ...frameworkFiles.map((row) => String(row.id)), limit * 4).filter((row) => ["function", "method"].includes(String(row.symbol_type).toLowerCase())) : [];
    const byType = queryRows(raw, `${columns} WHERE s.project_id=? AND s.symbol_type IN ('route','endpoint','controller') AND s.visibility IN ('export','public') LIMIT ?`, projectId, limit * 4);
    const contracts = queryRows(raw, `${columns} WHERE s.project_id=? AND s.api_contract_path IS NOT NULL LIMIT ?`, projectId, limit * 4);
    const merged = [];
    const seen = /* @__PURE__ */ new Set();
    for (const row of [...contracts, ...byType, ...byFile]) {
      const id = String(row.id ?? "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      merged.push(row);
    }
    const normalized = normalizeTarget(target);
    const filtered = target ? merged.filter((row) => String(row.api_contract_path ?? "") === target || String(row.relative_path ?? "") === target || String(row.relative_path ?? "").startsWith(`${normalized}/`)) : merged;
    filtered.sort((a, b) => String(a.relative_path ?? "") < String(b.relative_path ?? "") ? -1 : String(a.relative_path ?? "") > String(b.relative_path ?? "") ? 1 : Number(a.line_start ?? 0) - Number(b.line_start ?? 0));
    return { symbols: filtered.slice(0, limit).map((row) => {
      const file = frameworkById.get(String(row.file_id ?? ""));
      return file && !row.framework_type ? { ...row, framework_type: file.framework_type } : row;
    }), feature: null };
  }
  if (request.mode === "feature") {
    const feature = await discoverFeatureSymbols(raw, projectId, request, limit);
    return { symbols: feature.symbols, feature };
  }
  if (files.length) {
    return {
      symbols: queryRows(
        raw,
        `SELECT s.*, f.path, f.relative_path, f.language AS file_language, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
         WHERE s.project_id=? AND s.file_id IN (${files.map(() => "?").join(",")}) ORDER BY f.relative_path, s.line_start LIMIT ?`,
        projectId,
        ...files.map((file) => file.id),
        limit * 2
      ),
      feature: null
    };
  }
  return { symbols: [], feature: null };
}
function localPathIndex(raw, projectId) {
  const rows = queryRows(raw, "SELECT relative_path FROM brain_file WHERE project_id=?", projectId);
  const paths = /* @__PURE__ */ new Set();
  const stems = /* @__PURE__ */ new Set();
  for (const row of rows) {
    const rel = String(row.relative_path ?? "");
    if (!rel) continue;
    paths.add(rel);
    paths.add(stripExtension(rel));
    stems.add(baseOf(rel));
    stems.add(stripExtension(baseOf(rel)));
  }
  return { paths, stems };
}
function addFileFacts(raw, resolver, files, citations, unknowns) {
  const facts = [];
  for (const file of files) {
    const rel = String(file.relative_path ?? "");
    const id = addCitation(citations, {
      kind: "file",
      idParts: [rel],
      relPath: rel,
      lineStart: Number(file.line_start ?? 0) || void 0,
      evidence: `Indexed file ${rel}`,
      fileId: String(file.id)
    }, resolver);
    facts.push(fact("extracted", `${rel} is an indexed ${file.language ?? "unknown-language"} file with ${file.line_count ?? "unknown"} lines.`, [id], citations));
    if (file.has_syntax_errors) {
      unknowns.push({ statement: `Syntax validity for ${rel} is unknown because the index recorded parser errors, so its symbols and byte bounds may be wrong.`, reason: "not-observed", affectedSection: concern("syntax") });
    }
    const freshness = resolver.of(String(file.id));
    if (freshness === "stale") {
      unknowns.push({ statement: `Current source for ${rel} cannot be confirmed: the file changed after indexing.`, reason: "stale-evidence", affectedSection: concern("freshness") });
    } else if (freshness === "missing") {
      unknowns.push({ statement: `${rel} is indexed but no longer exists on disk.`, reason: "not-indexed", affectedSection: concern("freshness") });
    }
  }
  return facts;
}
function symbolTypesWithParameters(raw, projectId, symbolTypes) {
  try {
    const probe = raw.prepare(
      `SELECT 1 AS hit FROM brain_symbol
       WHERE project_id=? AND symbol_type=? AND parameters IS NOT NULL AND parameters<>'' LIMIT 1`
    );
    const withParameters = /* @__PURE__ */ new Set();
    for (const symbolType of symbolTypes) {
      const kind = String(symbolType ?? "");
      if (withParameters.has(kind.toLowerCase())) continue;
      if (probe.get(projectId, kind)) withParameters.add(kind.toLowerCase());
    }
    return withParameters;
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function storedParameters(raw) {
  const text = raw === null || raw === void 0 ? "" : collapse(raw);
  return text === "" ? null : text;
}
function renderSignature2(kind, name, rawParameters, language) {
  return renderSignature({ name, symbol_type: kind, parameters: storedParameters(rawParameters) }, language);
}
function formatParameters(raw, language) {
  const rendered = renderParameterList(storedParameters(raw), language);
  return rendered === UNKNOWN_PARAMETER_LIST || rendered === "" ? null : rendered;
}
var testCandidateCache = /* @__PURE__ */ new WeakMap();
function testFileCandidates(raw, projectId) {
  let byProject = testCandidateCache.get(raw);
  if (!byProject) {
    byProject = /* @__PURE__ */ new Map();
    testCandidateCache.set(raw, byProject);
  }
  const hit = byProject.get(projectId);
  if (hit) return hit;
  const rows = queryRows(raw, "SELECT * FROM brain_file WHERE project_id=? AND is_test_file=1 ORDER BY relative_path LIMIT 50", projectId);
  byProject.set(projectId, rows);
  return rows;
}
function addSymbolFacts(raw, reader, resolver, symbols, citations, unknowns, includeTests, includeLimitations, typesWithParameters) {
  const api = [];
  const behavior = [];
  const tests = [];
  const limitations = [];
  const syntaxErrorFiles = includeLimitations ? new Map(queryRows(raw, "SELECT id, relative_path, error_report FROM brain_file WHERE project_id=? AND has_syntax_errors=1", symbols[0]?.project_id ?? "").map((row) => [String(row.id), row])) : /* @__PURE__ */ new Map();
  for (const symbol of symbols) {
    const rel = String(symbol.relative_path ?? "");
    const start = Number(symbol.line_start ?? 0);
    const end = Number(symbol.line_end ?? start);
    const id = addCitation(citations, {
      kind: "symbol",
      idParts: [rel, symbol.name, `${start}-${end}`],
      relPath: rel,
      symbol: String(symbol.name ?? ""),
      symbolId: String(symbol.id ?? ""),
      lineStart: start || void 0,
      lineEnd: end || void 0,
      evidence: `Indexed ${symbol.symbol_type} ${symbol.name}`,
      fileId: String(symbol.source_file_id ?? "")
    }, resolver);
    const language = symbol.file_language == null ? null : String(symbol.file_language);
    const parameters = formatParameters(symbol.parameters, language);
    const signature = renderSignature2(String(symbol.symbol_type), String(symbol.name), symbol.parameters, language);
    const returns = symbol.return_type ? `: ${collapse(symbol.return_type)}` : "";
    const noArgs = parameters === null && typesWithParameters.has(String(symbol.symbol_type).toLowerCase()) ? "; the index records no parameter list for it, so its arguments are not described here" : "";
    api.push(fact("extracted", `${signature}${returns} is defined in ${rel} at lines ${start}-${end}${noArgs}.`, [id], citations));
    if (symbol.api_contract_path) api.push(fact("extracted", `${symbol.name} is bound to the API contract ${symbol.api_contract_path}.`, [id], citations));
    if (symbol.visibility) api.push(fact("extracted", `${symbol.name} is declared ${symbol.visibility}.`, [id], citations));
    const takes = parameters ? `, takes ${parameters}` : "";
    behavior.push(fact("extracted", `${symbol.name} is defined in ${rel} at line ${start}${takes}${symbol.return_type ? ` and returns ${collapse(symbol.return_type)}` : ""}.`, [id], citations));
    const docstring = symbol.docstring || reader.docstring(symbol.path, start);
    if (docstring) {
      const from = symbol.docstring ? "the index" : "the source file on disk";
      behavior.push(fact("extracted", `Its documentation (${from}) says: ${collapse(docstring)}`, [id], citations));
    } else {
      unknowns.push({ statement: `No docstring was indexed for ${symbol.name} and none is present in the comment style this tool reads.`, reason: "not-observed", affectedSection: concern("docstring") });
      if (includeLimitations) {
        const language2 = String(symbol.language ?? "").toLowerCase();
        const marker = UNREADABLE_COMMENT_MARKERS[language2];
        limitations.push(marker === void 0 ? fact("extracted", `${symbol.name} has no indexed docstring, and ${language2 || "this language"} uses a comment marker this tool's source reader does read, so the absence of documentation is a finding about the code.`, [id], citations) : fact("extracted", `${symbol.name} has no indexed docstring, but ${language2} documentation is written with "${marker}" and this tool's source reader reads only ${READABLE_COMMENT_MARKERS.join(", ")} \u2014 whether it is documented is unverified, not absent.`, [id], citations));
      }
    }
    if (includeLimitations) {
      const freshness = resolver.of(String(symbol.source_file_id ?? ""));
      if (freshness !== "fresh") {
        limitations.push(fact("extracted", `${rel} is ${freshness === "stale" ? "changed on disk since it was indexed" : freshness === "missing" ? "indexed but no longer present on disk" : "not among the files whose freshness could be resolved"}, so every statement about ${symbol.name} here describes the indexed state rather than the current source.`, [id], citations));
      }
      const broken = syntaxErrorFiles.get(String(symbol.source_file_id ?? ""));
      if (broken) {
        const brokenId = addCitation(citations, {
          kind: "file",
          idParts: [String(broken.relative_path ?? "")],
          relPath: String(broken.relative_path ?? ""),
          evidence: `Indexed with parser errors: ${String(broken.error_report ?? "errors recorded")}`.slice(0, 300),
          fileId: String(broken.id ?? "")
        }, resolver);
        limitations.push(fact("extracted", `${rel} is indexed with parser errors, so ${symbol.name}'s symbol bounds and any relationship touching it may be wrong.`, [brokenId], citations));
      }
    }
    if (symbol.complexity != null) behavior.push(fact("extracted", `${symbol.name} has a measured complexity of ${symbol.complexity}.`, [id], citations));
    if (symbol.is_async) behavior.push(fact("extracted", `${symbol.name} is asynchronous.`, [id], citations));
    if (includeTests) {
      const indexed = queryRows(
        raw,
        "SELECT DISTINCT f.* FROM brain_relationship r JOIN brain_symbol ts ON ts.id=r.source_symbol_id JOIN brain_file f ON f.id=ts.file_id WHERE r.project_id=? AND r.target_symbol_id=? AND f.is_test_file=1 LIMIT 10",
        symbol.project_id,
        symbol.id
      );
      if (indexed.length) {
        const testId = addCitation(citations, {
          kind: "test",
          idParts: [String(indexed[0].relative_path)],
          relPath: String(indexed[0].relative_path),
          lineStart: Number(indexed[0].line_start ?? 0) || void 0,
          evidence: `Test file references ${symbol.name}`,
          fileId: String(indexed[0].id)
        }, resolver);
        tests.push(fact("extracted", `${symbol.name} has indexed test evidence in ${indexed.map((test) => test.relative_path).join(", ")}.`, [testId], citations));
      } else {
        const testFiles = testFileCandidates(raw, symbol.project_id);
        const referencing = isProseNameFile(symbol.path) ? void 0 : testFiles.find((test) => {
          const text = reader.text(String(test.path));
          return text !== null && text.includes(String(symbol.name));
        });
        if (referencing) {
          const testId = addCitation(citations, {
            kind: "test",
            idParts: [String(referencing.relative_path)],
            relPath: String(referencing.relative_path),
            lineStart: Number(referencing.line_start ?? 0) || void 0,
            evidence: `Test source references ${symbol.name}`,
            fileId: String(referencing.id)
          }, resolver);
          tests.push(fact("inferred", `${symbol.name} is named in the test source ${referencing.relative_path}, but no indexed relationship connects them.`, [testId], citations));
        } else {
          unknowns.push({
            statement: testFiles.length ? `No indexed test relationship for ${symbol.name}, and no indexed test file names it.` : `No test files are indexed in this project, so ${symbol.name} cannot be checked for test coverage.`,
            reason: "not-observed",
            affectedSection: concern("tests")
          });
          if (includeLimitations) {
            limitations.push(fact("extracted", testFiles.length ? `${testFiles.length} test file(s) are indexed in this project and none names ${symbol.name}, so its test coverage is unestablished rather than absent.` : `No test file is indexed in this project, so ${symbol.name} cannot be checked for test coverage at all.`, [id], citations));
          }
        }
      }
    }
  }
  return { api, behavior, tests, limitations };
}
function addEndpointFacts(symbols, citations, resolver, typesWithParameters) {
  const facts = [];
  for (const symbol of symbols) {
    const rel = String(symbol.relative_path ?? "");
    const start = Number(symbol.line_start ?? 0);
    const end = Number(symbol.line_end ?? start);
    const language = symbol.file_language == null ? null : String(symbol.file_language);
    const parameters = formatParameters(symbol.parameters, language);
    const signature = renderSignature2(String(symbol.symbol_type), String(symbol.name), symbol.parameters, language);
    const framework = String(symbol.framework_type ?? "");
    const id = addCitation(citations, {
      kind: "symbol",
      idParts: [rel, symbol.name, `${start}-${end}`],
      relPath: rel,
      symbol: String(symbol.name ?? ""),
      symbolId: String(symbol.id ?? ""),
      lineStart: start || void 0,
      lineEnd: end || void 0,
      evidence: `${symbol.symbol_type} ${symbol.name} in ${rel}${framework ? ` (index framework: ${framework})` : ""}`,
      fileId: String(symbol.source_file_id ?? "")
    }, resolver);
    if (symbol.api_contract_path) {
      facts.push(fact("extracted", `${signature} is defined in ${rel} at lines ${start}-${end} and is bound to the API contract ${symbol.api_contract_path}.`, [id], citations));
      continue;
    }
    if (framework) {
      const noArgs = parameters === null && typesWithParameters.has(String(symbol.symbol_type).toLowerCase()) ? " The index records no parameter list for it either, so the inputs this endpoint accepts are not described." : "";
      facts.push(fact("extracted", `${signature} is defined in ${rel} at lines ${start}-${end}, in a file the index attributes to the HTTP framework ${framework}. The index records no method, path or route for it, so the endpoint it answers cannot be named.${noArgs}`, [id], citations));
      continue;
    }
    facts.push(fact("extracted", `${signature} is defined in ${rel} at lines ${start}-${end} and the index types it ${String(symbol.symbol_type)}, one of the types it records for a route-bearing symbol. No method or path is recorded for it.`, [id], citations));
  }
  return facts;
}
function addPublicSymbolFacts(raw, resolver, symbols, citations) {
  const facts = [];
  for (const symbol of symbols) {
    const exported = symbol.visibility === "export" || symbol.visibility === "public";
    if (!exported) continue;
    const rel = String(symbol.relative_path ?? "");
    const start = Number(symbol.line_start ?? 0);
    const end = Number(symbol.line_end ?? start);
    const id = addCitation(citations, {
      kind: "symbol",
      idParts: [rel, symbol.name, `${start}-${end}`],
      relPath: rel,
      symbol: String(symbol.name ?? ""),
      lineStart: start || void 0,
      lineEnd: end && end !== start ? end : void 0,
      evidence: `Public ${symbol.symbol_type} ${symbol.name}`,
      fileId: String(symbol.source_file_id ?? "")
    }, resolver);
    facts.push(fact("extracted", `${symbol.symbol_type} ${quote(symbol.name)} is public in ${rel} at line ${start}.`, [id], citations));
  }
  return facts;
}
function addRelationshipFacts(raw, resolver, symbols, citations) {
  const facts = [];
  let unresolved = 0;
  if (!symbols.length) return { facts, unresolved };
  const SYMBOL_DIRECTED = /* @__PURE__ */ new Set(["calls", "uses", "references", "overrides", "extends", "implements", "inherits", "throws", "returns", "awaits"]);
  const symbolIds = [...new Set(symbols.map((symbol) => String(symbol.id)))];
  const inList = symbolIds.map(() => "?").join(",");
  const cap = RELATIONSHIP_FETCH_CAP * Math.max(1, Math.min(symbolIds.length, 8));
  const columns = `SELECT r.*, ss.name AS source_name, sf.relative_path AS source_path, ts.name AS target_name, ts.qualified_name AS target_qualified,
            tf.relative_path AS target_file
       FROM brain_relationship r
       LEFT JOIN brain_symbol ss ON ss.id=r.source_symbol_id
       LEFT JOIN brain_file sf ON sf.id=ss.file_id
       LEFT JOIN brain_symbol ts ON ts.id=r.target_symbol_id
       LEFT JOIN brain_file tf ON tf.id=ts.file_id`;
  const sourceSide = queryRows(raw, `${columns} WHERE r.project_id=? AND r.source_symbol_id IN (${inList}) LIMIT ?`, projectId_(symbols), ...symbolIds, cap);
  const targetSide = queryRows(raw, `${columns} WHERE r.project_id=? AND r.target_symbol_id IN (${inList}) LIMIT ?`, projectId_(symbols), ...symbolIds, cap);
  const merged = /* @__PURE__ */ new Map();
  for (const row of [...sourceSide, ...targetSide]) {
    const key = String(row.id ?? `${row.source_symbol_id}|${row.target_symbol_id}|${row.relationship_type}|${row.line_number}`);
    if (!merged.has(key)) merged.set(key, row);
  }
  const relationships = [...merged.values()].sort((a, b) => Number(a.line_number ?? 0) - Number(b.line_number ?? 0)).slice(0, cap);
  const byId = new Map(symbols.map((symbol) => [String(symbol.id), symbol]));
  const seen = /* @__PURE__ */ new Set();
  const fileIdByPath = /* @__PURE__ */ new Map();
  for (const relationship of relationships) {
    const sourceId = String(relationship.source_symbol_id ?? "");
    const targetId = String(relationship.target_symbol_id ?? "");
    for (const [ownId, otherId] of [[sourceId, targetId], [targetId, sourceId]]) {
      const symbol = byId.get(ownId);
      if (!symbol) continue;
      const outbound = ownId === sourceId;
      const neighbourName = outbound ? relationship.target_name ?? relationship.target_qualified : relationship.source_name ?? relationship.qualified_name ?? null;
      const neighbourExternal = outbound ? relationship.target_external : relationship.source_external;
      const documentedName = String(symbol.name ?? "");
      const subject = outbound ? documentedName : neighbourName ?? neighbourExternal ?? "an unresolved source";
      const other = outbound ? neighbourName ?? neighbourExternal ?? relationship.target_file ?? "an unresolved target" : documentedName;
      const type = String(relationship.relationship_type ?? "relates to");
      const statement = `${subject} ${type} ${other}.`;
      if (seen.has(statement)) continue;
      seen.add(statement);
      if (!neighbourName && !neighbourExternal && SYMBOL_DIRECTED.has(type)) unresolved++;
      const callSiteRel = String(relationship.source_path ?? symbol.relative_path ?? "");
      const line = Number(relationship.line_number ?? 0);
      const callSiteKnown = Boolean(relationship.source_path);
      if (!callSiteKnown) {
        const id2 = addCitation(citations, {
          kind: "relationship",
          idParts: [type, line, subject, other],
          evidence: `${type} edge between ${subject} and ${other}; the index holds no symbol row for its source end (${String(relationship.source_external ?? "unnamed")}), so it has no citable call site`,
          indexScoped: true
        }, resolver);
        facts.push(fact("inferred", statement, [id2], citations));
        continue;
      }
      let edgeFileId = String(symbol.source_file_id ?? "");
      if (!outbound) {
        const cached = fileIdByPath.get(callSiteRel);
        if (cached !== void 0) edgeFileId = cached;
        else {
          const row = queryRows(raw, "SELECT id FROM brain_file WHERE project_id=? AND relative_path=?", String(symbol.project_id), callSiteRel)[0];
          edgeFileId = String(row?.id ?? "");
          fileIdByPath.set(callSiteRel, edgeFileId);
        }
      }
      const id = addCitation(citations, {
        kind: "relationship",
        idParts: [callSiteRel, type, line, subject, other],
        relPath: callSiteRel || void 0,
        lineStart: line || void 0,
        relationshipType: type,
        evidence: `${type} edge between ${subject} and ${other}`,
        fileId: edgeFileId || void 0
      }, resolver);
      const neighbourFile = outbound ? relationship.target_file : relationship.source_path;
      const classification = neighbourName || neighbourExternal || neighbourFile ? "extracted" : "inferred";
      facts.push(fact(classification, statement, [id], citations));
    }
  }
  return { facts, unresolved };
}
function projectId_(symbols) {
  return String(symbols[0]?.project_id ?? "");
}
function addImportFacts(raw, resolver, files, citations, local) {
  const facts = [];
  const byStatement = /* @__PURE__ */ new Map();
  for (const file of files) {
    const rel = String(file.relative_path ?? "");
    const dir = dirOf(rel);
    const imports = queryRows(raw, "SELECT * FROM brain_import WHERE project_id=? AND file_id=? ORDER BY line_number LIMIT ?", file.project_id, file.id, IMPORT_FETCH_CAP);
    for (const item of imports) {
      const spec = String(item.import_path ?? "");
      if (!spec) continue;
      const bare = spec.startsWith("./") ? spec.slice(2) : spec;
      const stem = stripExtension(bare);
      const localHit = local.paths.has(bare) || local.paths.has(stem) || local.paths.has(dir + bare) || local.paths.has(dir + stem) || local.stems.has(baseOf(bare));
      const id = addCitation(citations, {
        kind: "import",
        idParts: [rel, spec, Number(item.line_number ?? 0)],
        relPath: rel,
        lineStart: Number(item.line_number ?? 0) || void 0,
        evidence: `Import ${spec}`,
        fileId: String(file.id)
      }, resolver);
      const statement = localHit ? `${rel} imports ${spec}, which is a file this project indexes.` : `${rel} imports ${spec}${item.is_external ? " as an external dependency" : ""}.`;
      const existing = byStatement.get(statement);
      if (existing) {
        existing.citationIds.push(id);
        continue;
      }
      const built = fact("extracted", statement, [id], citations);
      byStatement.set(statement, built);
      facts.push(built);
    }
  }
  return facts;
}
function addFindingFacts(raw, resolver, projectId, files, citations, unknowns, projectWideRisks) {
  const rows = queryRows(
    raw,
    `SELECT f.*, o.location FROM brain_analysis_finding f
       LEFT JOIN brain_analysis_occurrence o ON o.finding_id = f.id AND o.state = f.state
     WHERE f.project_id=? AND f.state NOT IN ('resolved','suppressed')
     ORDER BY CASE f.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, f.last_seen_at DESC LIMIT 20`,
    projectId
  );
  const brokenFiles = Number(queryRows(raw, "SELECT count(*) AS c FROM brain_file WHERE project_id=? AND has_syntax_errors=1", projectId)[0]?.c ?? 0);
  const complexityFacts = [];
  if (rows.length === 0 && brokenFiles === 0) {
    unknowns.push({ statement: "No open analysis finding, no recorded parser error and no complexity outlier is indexed for this project, so no risk is asserted here \u2014 the absence of evidence is not evidence of absence.", reason: "not-indexed", affectedSection: concern("risk") });
  }
  if (brokenFiles > 0) {
    const healthId = addCitation(citations, {
      kind: "health",
      idParts: ["risk", "syntax-errors"],
      indexScoped: true,
      evidence: `${brokenFiles} file(s) carry recorded parser errors`
    }, resolver);
    complexityFacts.push(fact("extracted", `${brokenFiles} indexed file(s) carry recorded parser errors, so the symbols and byte bounds bb_doc cites from them may be wrong.`, [healthId], citations));
    const worst = queryRows(raw, "SELECT relative_path, line_count FROM brain_file WHERE project_id=? AND has_syntax_errors=1 ORDER BY line_count DESC LIMIT 10", projectId);
    for (const row of worst) {
      const id = addCitation(citations, {
        kind: "file",
        idParts: [String(row.relative_path)],
        relPath: String(row.relative_path),
        evidence: `File with recorded parser errors`,
        fileId: String(queryRows(raw, "SELECT id FROM brain_file WHERE project_id=? AND relative_path=?", projectId, row.relative_path)[0]?.id ?? "")
      }, resolver);
      complexityFacts.push(fact("extracted", `${row.relative_path} carries a recorded parser error.`, [id], citations));
    }
  }
  const COMPLEXITY_OUTLIER = 15;
  const scopeIds = projectWideRisks ? [] : files.map((file) => String(file.id));
  const outliers = scopeIds.length ? queryRows(
    raw,
    `SELECT s.name, s.complexity, s.line_start, s.line_end, f.relative_path, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.file_id IN (${scopeIds.map(() => "?").join(",")}) AND s.complexity >= ? ORDER BY s.complexity DESC, s.name LIMIT 20`,
    projectId,
    ...scopeIds,
    COMPLEXITY_OUTLIER
  ) : queryRows(
    raw,
    "SELECT s.name, s.complexity, s.line_start, s.line_end, f.relative_path, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.complexity >= ? ORDER BY s.complexity DESC, s.name LIMIT 20",
    projectId,
    COMPLEXITY_OUTLIER
  );
  if (outliers.length) {
    const healthId = addCitation(citations, {
      kind: "health",
      idParts: ["risk", "complexity", String(COMPLEXITY_OUTLIER)],
      indexScoped: true,
      evidence: `${outliers.length} symbol(s) at measured complexity >= ${COMPLEXITY_OUTLIER}`
    }, resolver);
    complexityFacts.push(fact("extracted", `${outliers.length} symbol(s) carry a measured complexity of ${COMPLEXITY_OUTLIER} or more; the ${outliers.length} highest are listed below.`, [healthId], citations));
    for (const row of outliers) {
      const id = addCitation(citations, {
        kind: "symbol",
        idParts: [String(row.relative_path), String(row.name), `${row.line_start}-${row.line_end}`],
        relPath: String(row.relative_path),
        symbol: String(row.name),
        lineStart: Number(row.line_start) || void 0,
        lineEnd: Number(row.line_end) || void 0,
        evidence: `Symbol with measured complexity ${row.complexity}`,
        fileId: String(row.source_file_id)
      }, resolver);
      complexityFacts.push(fact("extracted", `${row.name} in ${row.relative_path} has a measured complexity of ${row.complexity}.`, [id], citations));
    }
  }
  if (!rows.length) return complexityFacts;
  const scope = new Set(files.map((file) => String(file.relative_path ?? "")));
  const facts = [];
  for (const finding of rows) {
    const location = typeof finding.location === "string" ? finding.location : "";
    const colon = location.lastIndexOf(":");
    const locPath = colon > 0 ? location.slice(0, colon) : location;
    const locLine = colon > 0 ? Number(location.slice(colon + 1)) || 0 : 0;
    const fileId = locPath ? String(queryRows(raw, "SELECT id FROM brain_file WHERE project_id=? AND relative_path=?", projectId, locPath)[0]?.id ?? "") : "";
    const id = addCitation(citations, {
      kind: "finding",
      idParts: [finding.fingerprint ?? finding.id],
      relPath: locPath || void 0,
      lineStart: locLine || void 0,
      evidence: `${finding.severity} finding: ${finding.title}`,
      fileId: fileId || void 0
    }, resolver);
    const inScope = !scope.size || scope.has(locPath);
    facts.push(fact("extracted", `Finding ${finding.title} is open at ${finding.severity} severity${locPath ? ` in ${locPath}${locLine ? `:${locLine}` : ""}` : ""}${inScope && files.length ? "" : " (outside the documented scope)"}.`, [id], citations));
  }
  return [...facts, ...complexityFacts];
}
function addInventoryFacts(raw, resolver, projectId, files, citations) {
  const facts = [];
  const totals = queryRows(
    raw,
    `SELECT (SELECT count(*) FROM brain_file WHERE project_id=?) AS files,
            (SELECT count(*) FROM brain_symbol WHERE project_id=?) AS symbols,
            (SELECT count(*) FROM brain_relationship WHERE project_id=?) AS relationships,
            (SELECT count(*) FROM brain_import WHERE project_id=?) AS imports,
            (SELECT count(*) FROM brain_file WHERE project_id=? AND has_syntax_errors=1) AS syntax_error_files`,
    projectId,
    projectId,
    projectId,
    projectId,
    projectId
  )[0] ?? {};
  const healthId = addCitation(citations, {
    kind: "health",
    idParts: ["index-totals"],
    indexScoped: true,
    evidence: `Indexed totals: ${totals.files} files, ${totals.symbols} symbols, ${totals.relationships} relationships`
  }, resolver);
  facts.push(fact("extracted", `The index holds ${totals.files} files, ${totals.symbols} symbols, ${totals.relationships} relationships and ${totals.imports} imports.`, [healthId], citations));
  if (Number(totals.syntax_error_files ?? 0) > 0) {
    facts.push(fact("extracted", `${totals.syntax_error_files} files carry recorded parser errors, so their symbols and bounds may be wrong.`, [healthId], citations));
  }
  const filesPerLanguage = /* @__PURE__ */ new Map();
  for (const row of queryRows(raw, "SELECT language, count(*) AS files FROM brain_file WHERE project_id=? AND language IS NOT NULL GROUP BY language", projectId)) {
    filesPerLanguage.set(String(row.language), Number(row.files ?? 0));
  }
  const symbolsPerLanguage = /* @__PURE__ */ new Map();
  for (const row of queryRows(raw, "SELECT f.language AS language, count(*) AS symbols FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? GROUP BY f.language", projectId)) {
    symbolsPerLanguage.set(String(row.language), Number(row.symbols ?? 0));
  }
  const languages = [.../* @__PURE__ */ new Set([...filesPerLanguage.keys(), ...symbolsPerLanguage.keys()])].map((language) => ({ language, files: filesPerLanguage.get(language) ?? 0, symbols: symbolsPerLanguage.get(language) ?? 0 })).sort((a, b) => b.symbols - a.symbols || b.files - a.files || (a.language < b.language ? -1 : 1)).slice(0, 12);
  for (const row of languages) {
    const id = addCitation(citations, {
      kind: "health",
      idParts: ["language", row.language],
      indexScoped: true,
      evidence: `${row.files} ${row.language} files holding ${row.symbols} symbols`
    }, resolver);
    facts.push(fact("extracted", `${row.language}: ${row.files} files, ${row.symbols} symbols.`, [id], citations));
  }
  return { facts, languages };
}
function addEntryPointFacts(raw, resolver, projectId, citations) {
  const rows = queryRows(
    raw,
    `SELECT s.name, s.symbol_type, s.line_start, s.line_end, s.visibility, s.api_contract_path, s.gravity_score, f.relative_path, f.id AS source_file_id
       FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
      WHERE s.project_id=? AND s.visibility IN ('export','public') AND s.line_start > 0
      ORDER BY s.gravity_score DESC, s.name LIMIT 20`,
    projectId
  );
  const facts = [];
  for (const row of rows) {
    const rel = String(row.relative_path ?? "");
    const start = Number(row.line_start ?? 0);
    const id = addCitation(citations, {
      kind: "symbol",
      idParts: [rel, row.name, `${start}-${Number(row.line_end ?? start)}`],
      relPath: rel,
      symbol: String(row.name ?? ""),
      lineStart: start || void 0,
      lineEnd: Number(row.line_end ?? start) || void 0,
      evidence: `Exported ${row.symbol_type} ${row.name}`,
      fileId: String(row.source_file_id ?? "")
    }, resolver);
    facts.push(fact("extracted", `${row.symbol_type} ${quote(row.name)} is exported from ${rel} at line ${start}${row.api_contract_path ? ` and bound to contract ${row.api_contract_path}` : ""}.`, [id], citations));
  }
  return facts;
}
function addOptionalUnknowns(request, unknowns) {
  if (request.includeExamples === true) {
    unknowns.push({ statement: "No example was emitted: an example requires a cited source snippet or a verified API contract, and neither was available in this scope.", reason: "not-observed", affectedSection: concern("examples") });
  }
  if (request.includeDiagrams === true) {
    unknowns.push({ statement: "No diagram was emitted: a diagram requires cited graph nodes and links, and this implementation does not resolve them.", reason: "not-observed", affectedSection: concern("diagrams") });
  }
}
function explainEmptyRequiredSections(sections, drafts, unknowns, explaining) {
  for (const draft of drafts) {
    if (!draft.required) continue;
    const section = sections.find((item) => item.id === draft.id);
    if (!section || section.facts.length > 0) continue;
    const reasons = explaining?.get(section.id);
    if (reasons && [...reasons].some((reason) => reason === "declared" || EMPTINESS_EXPLAINING.has(reason))) continue;
    if (explaining === void 0 && unknowns.some((unknown) => unknown.affectedSection === section.id)) continue;
    if (draft.emptyExplanation === void 0) {
      throw new Error(`bb_doc: required section "${draft.id}" can render empty and declares no emptyExplanation, so it would ship unexplained. Every required section must state what would have filled it.`);
    }
    unknowns.push({ statement: draft.emptyExplanation, reason: "not-indexed", affectedSection: section.id });
  }
}
var READABLE_COMMENT_MARKERS = ["/**", "*", "//"];
var UNREADABLE_COMMENT_MARKERS = {
  python: "#",
  ruby: "#",
  bash: "#",
  shell: "#",
  yaml: "#",
  toml: "#",
  perl: "#",
  r: "#",
  lua: "--",
  sql: "--",
  haskell: "--",
  ada: "--",
  vhdl: "--",
  clojure: ";",
  lisp: ";",
  assembly: ";",
  vb: "'",
  erlang: "%",
  tex: "%"
};
function unsupportedFacts(symbols, files, reader, citations, resolver) {
  const facts = [];
  const broken = files.filter((row) => Boolean(row.has_syntax_errors));
  for (const row of broken.slice(0, 3)) {
    const rel = String(row.relative_path ?? "");
    const id = addCitation(citations, {
      kind: "file",
      idParts: [rel],
      relPath: rel,
      evidence: `Indexed with parser errors: ${String(row.error_report ?? "errors recorded")}`.slice(0, 300),
      fileId: String(row.id ?? "")
    }, resolver);
    facts.push(fact("extracted", `${rel} is indexed with parser errors (${String(row.error_report ?? "no report stored").slice(0, 120)}), so its symbols and byte bounds may be wrong and its documentation verdict is unreliable.`, [id], citations));
  }
  if (broken.length > 3) {
    facts.push(fact("extracted", `${broken.length - 3} further file(s) in this scope are indexed with parser errors and are not listed here.`, facts.map((item) => item.citationIds[0]).filter(Boolean), citations));
  }
  const unverifiable = /* @__PURE__ */ new Map();
  for (const symbol of symbols) {
    if (symbol.docstring) continue;
    const start = Number(symbol.line_start ?? 0);
    if (start > 0 && reader.docstring(symbol.path, start)) continue;
    const language = String(symbol.language ?? files.find((row) => row.id === symbol.file_id)?.language ?? "").toLowerCase();
    const marker = UNREADABLE_COMMENT_MARKERS[language];
    if (marker === void 0) continue;
    const group = unverifiable.get(marker) ?? { symbols: 0, citations: [] };
    group.symbols += 1;
    if (group.citations.length < 3) group.citations.push(coverageCitation(symbol, citations, resolver));
    unverifiable.set(marker, group);
  }
  for (const [marker, group] of [...unverifiable].sort((a, b) => b[1].symbols - a[1].symbols)) {
    facts.push(fact("extracted", `${group.symbols} symbol(s) counted as undocumented are in a language whose comment marker is "${marker}", which this tool's source reader does not read (it reads ${READABLE_COMMENT_MARKERS.join(", ")}). Their documentation verdict is unverified rather than absent.`, group.citations, citations));
  }
  return facts;
}
var HTTP_FRAMEWORK_TYPES = ["net_http"];
function apiSurfaceIndex(raw, projectId) {
  const placeholders2 = HTTP_FRAMEWORK_TYPES.map(() => "?").join(",");
  const counts = (sql, ...params) => {
    try {
      return Number(raw.prepare(sql).get(projectId, ...params)?.c ?? 0);
    } catch {
      return 0;
    }
  };
  return {
    placeholders: HTTP_FRAMEWORK_TYPES.map(String),
    files: counts("SELECT count(*) c FROM brain_file WHERE project_id=? AND framework_type IN (" + placeholders2 + ")", ...HTTP_FRAMEWORK_TYPES),
    contracts: counts("SELECT count(*) c FROM brain_symbol WHERE project_id=? AND api_contract_path IS NOT NULL"),
    routes: counts("SELECT count(*) c FROM brain_symbol WHERE project_id=? AND lower(symbol_type) IN ('route','endpoint','controller')"),
    callables: counts(
      `SELECT count(*) c FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
       WHERE s.project_id=? AND f.framework_type IN (${placeholders2}) AND s.visibility IN ('export','public')
         AND s.line_start>0 AND lower(s.symbol_type) IN ('function','method')`,
      ...HTTP_FRAMEWORK_TYPES
    )
  };
}
function counted(n, singular, plural = `${singular}s`) {
  return `${n} ${n === 1 ? singular : plural}`;
}
function kindsNamed(citations, ids) {
  const order = ["symbol", "file", "relationship", "import", "test", "finding", "embedding", "health"];
  const present = order.filter((kind) => ids.some((id) => citations.find((c) => c.id === id)?.kind === kind));
  if (present.length === 0) return "no source";
  if (present.length === 1) return `1 ${present[0] === "symbol" ? "symbol" : present[0]}`;
  const head = present.slice(0, -1).map((k) => k === "symbol" ? "symbol" : k).join(", ");
  return `${head} and ${present[present.length - 1]}`;
}
function buildProse(draft, citations, unknowns) {
  if (draft.facts.length === 0) {
    const forSection = unknowns.find((unknown) => unknown.affectedSection === draft.id && unknown.reason !== "output-budget");
    if (forSection) return `${forSection.statement}${draft.lead ? ` ${draft.lead}` : ""}`;
    return `No indexed evidence was found for ${draft.heading.toLowerCase()}.`;
  }
  const citationIds = [...new Set(draft.facts.flatMap((f) => f.citationIds))];
  const how = [];
  const extracted = draft.facts.filter((f) => f.classification === "extracted").length;
  const inferred = draft.facts.filter((f) => f.classification === "inferred").length;
  const unknownClass = draft.facts.filter((f) => f.classification === "unknown").length;
  if (extracted > 0) how.push(`${extracted} read directly from the index`);
  if (inferred > 0) how.push(`${inferred} inferred because the index did not resolve the target`);
  if (unknownClass > 0) how.push(`${unknownClass} recorded as unknown rather than established`);
  const obtained = how.length > 0 ? how.join("; ") : `${draft.facts.length} recorded`;
  const rests = `resting on ${counted(citationIds.length, "source")} (${kindsNamed(citations, citationIds)})`;
  return `${counted(draft.facts.length, "claim")}, ${obtained}, ${rests}.${draft.lead ? ` ${draft.lead}` : ""}`;
}
function assembleSection(draft, citations, unknowns) {
  const citationIds = [...new Set(draft.facts.flatMap((f) => f.citationIds))];
  return { id: draft.id, heading: draft.heading, prose: buildProse(draft, citations, unknowns), facts: draft.facts, citations: citationIds };
}
async function generateDocumentation(projectId, projectPath, request) {
  const mode = request.mode;
  const detail = request.detail ?? "standard";
  const audience = request.audience ?? "developer";
  const limit = clamp(request.limit, DEFAULT_EVIDENCE_LIMIT, MAX_EVIDENCE_LIMIT);
  const perSection = factsPerSection(detail, limit);
  const scopeCap = Math.min(limit * 5, SCOPE_FILE_CAP);
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  const reader = new SourceReader();
  const scope = targetFiles(raw, projectId, projectPath, request, scopeCap);
  let files = scope.files;
  const selected = await targetSymbols(raw, projectId, request, files, limit);
  let symbols = selected.symbols;
  const feature = selected.feature;
  const subject = selected.subject;
  if (!files.length && symbols.length) {
    const fileIds = [...new Set(symbols.map((symbol) => symbol.source_file_id).filter(Boolean))];
    if (fileIds.length) {
      files = queryRows(raw, `SELECT * FROM brain_file WHERE project_id=? AND id IN (${fileIds.map(() => "?").join(",")}) ORDER BY relative_path`, projectId, ...fileIds);
    }
  }
  if (mode === "module") {
    const forms = normalizeTarget(String(request.target ?? ""));
    const matched = scope.files.length;
    if (matched === 0) {
      throw new DocRequestError(
        `bb_doc module mode: no indexed file matches the module "${forms || String(request.target ?? "")}" \u2014 tried the repository-relative directory prefix "${forms}/" and the path prefix "${forms}". Pass a repository-relative directory that the index holds (e.g. "src/lib"), or use mode "file" for a single file.`
      );
    }
  }
  const citations = [];
  const unknowns = [];
  const includeTests = request.includeTests === void 0 ? mode === "symbol" || mode === "feature" || mode === "coverage" : request.includeTests === true;
  const local = localPathIndex(raw, projectId);
  if (scope.truncated > 0) {
    unknowns.push({ statement: `The scope contains more indexed files than the evidence limit allows; ${scope.truncated} file(s) were not examined.`, reason: "output-budget", affectedSection: concern("scope") });
  }
  if (subject?.copiesCapped) {
    unknowns.push({ statement: `The target has at least ${RESOLUTION_CAP} indexed symbols with this name; resolution examined that many and may not have seen the whole copy set.`, reason: "output-budget", affectedSection: concern("scope") });
  }
  if (feature?.semanticError) {
    unknowns.push({ statement: `Semantic candidate discovery did not run: ${feature.semanticError}. Only lexical candidates are used, so feature recall is lower than the mode's ceiling.`, reason: "not-observed", affectedSection: concern("semantic") });
  }
  if (feature?.lexicalOnly) {
    unknowns.push({ statement: 'Semantic candidate expansion was not requested (detail is not "deep"), so feature candidates are lexically discovered only. Pass detail: "deep" to add semantic candidates \u2014 it is an order of magnitude slower.', reason: "not-observed", affectedSection: concern("semantic") });
  }
  const resolver = new FreshnessResolver(raw, projectId, [
    ...files.map((file) => String(file.id)),
    ...symbols.map((symbol) => String(symbol.source_file_id ?? ""))
  ]);
  if (mode === "project" || mode === "module" || mode === "coverage" || mode === "file") {
    const scopeFileIds = files.map((file) => String(file.id));
    const totalSymbols = scopeFileIds.length ? Number(queryRows(raw, `SELECT count(*) AS c FROM brain_symbol WHERE project_id=? AND file_id IN (${scopeFileIds.map(() => "?").join(",")})`, projectId, ...scopeFileIds)[0]?.c ?? 0) : 0;
    if (totalSymbols > symbols.length) {
      unknowns.push({
        statement: `The evidence limit selected ${symbols.length} of ${totalSymbols} indexed symbol(s) in this scope (at most twice the limit); the document describes the selection, not the whole set. Raise limit or narrow the target to widen it.`,
        reason: "output-budget",
        affectedSection: concern("scope")
      });
    }
  }
  const fileFacts = addFileFacts(raw, resolver, files, citations, unknowns);
  const usesSymbolFacts = mode === "symbol" || mode === "feature" || mode === "api";
  const typesWithParameters = usesSymbolFacts ? symbolTypesWithParameters(raw, projectId, symbols.map((symbol) => String(symbol.symbol_type ?? ""))) : /* @__PURE__ */ new Set();
  const symbolParts = usesSymbolFacts ? addSymbolFacts(raw, reader, resolver, symbols, citations, unknowns, includeTests, mode === "symbol", typesWithParameters) : { api: [], behavior: [], tests: [], limitations: [] };
  const apiSurface = mode === "api" ? apiSurfaceIndex(raw, projectId) : null;
  const relationshipParts = addRelationshipFacts(raw, resolver, symbols, citations);
  const importFacts = addImportFacts(raw, resolver, files, citations, local);
  const inventory = mode === "project" || mode === "module" ? addInventoryFacts(raw, resolver, projectId, files, citations) : { facts: [], languages: [] };
  const findingFacts = mode === "file" || mode === "project" || mode === "module" ? addFindingFacts(raw, resolver, projectId, files, citations, unknowns, mode === "project") : [];
  const entryPointFacts = mode === "project" || mode === "module" ? addEntryPointFacts(raw, resolver, projectId, citations) : [];
  if (relationshipParts.unresolved > 0) {
    unknowns.push({ statement: `${relationshipParts.unresolved} relationship(s) name a target the index did not resolve to a symbol; those edges are reported as inferred, not extracted.`, reason: "not-indexed", affectedSection: concern("graph") });
  }
  const drafts = [];
  const push = (draft) => {
    drafts.push(draft);
  };
  if (mode === "symbol") {
    push({ id: "api", heading: "API", required: true, audience: "all", facts: symbolParts.api, emptyExplanation: "No declaration with a return type or parameter list is indexed for this symbol, so its API shape is not described here." });
    push({ id: "behavior", heading: "Behavior", required: true, audience: "all", facts: symbolParts.behavior, lead: "Read from the index and, where the index has none, from the comment block above the definition on disk.", emptyExplanation: "No docstring is indexed for this symbol and none is present in the comment styles this tool reads, and no relationship or import describes what it does." });
    push({ id: "dependencies", heading: "Dependencies", required: true, audience: "all", facts: [...relationshipParts.facts, ...importFacts], lead: "Edges are read from the graph; an edge whose target the index did not resolve is marked inferred.", emptyExplanation: "No indexed relationship or import names this symbol, so it has no dependency edge to report." });
    push({ id: "tests", heading: "Tests", required: true, audience: "all", facts: symbolParts.tests, emptyExplanation: "No indexed test file names this symbol and no indexed relationship reaches it from a test, so its test coverage is not established." });
    push({ id: "limitations", heading: "Limitations", required: true, audience: ["maintainer", "website"], facts: symbolParts.limitations, lead: "What this document cannot say is stated here rather than filled in.", emptyExplanation: "None of the measured limits applies to this symbol: its docstring, test, relationship and source-freshness checks all returned a result." });
  } else if (mode === "file") {
    push({ id: "overview", heading: "Overview", required: true, audience: "all", facts: fileFacts, emptyExplanation: `No indexed file matched this target. The four forms tried were: an exact repository-relative path, an absolute path, a directory prefix, and a bare file name with or without its extension.` });
    push({ id: "public-symbols", heading: "Public symbols", required: true, audience: "all", facts: addPublicSymbolFacts(raw, resolver, symbols, citations), emptyExplanation: "No exported or public symbol is indexed in this file." });
    push({ id: "dependencies", heading: "Dependencies", required: true, audience: "all", facts: [...importFacts, ...relationshipParts.facts], emptyExplanation: "No import of this file and no relationship out of it is indexed, so its dependency edge is not established." });
    push({ id: "risks", heading: "Risks", required: true, audience: "all", facts: findingFacts, emptyExplanation: "No analysis finding, parser error or complexity outlier is indexed for this file, so no risk is asserted \u2014 the absence of evidence is not evidence of absence." });
  } else if (mode === "module") {
    push({ id: "purpose", heading: "Purpose", required: true, audience: "all", facts: fileFacts, lead: "The files this module is made of, as the index sees them.", emptyExplanation: "No indexed file lies under this module, so its composition is not established." });
    push({ id: "entry-points", heading: "Entry points", required: true, audience: "all", facts: entryPointFacts, emptyExplanation: "No indexed file in this module is marked as an entry point, and no exported symbol is reachable from the module root without passing through another module." });
    push({ id: "public-surface", heading: "Public surface", required: true, audience: "all", facts: addPublicSymbolFacts(raw, resolver, symbols, citations), emptyExplanation: "No exported or public symbol is indexed in this module." });
    push({ id: "module-graph", heading: "Module graph", required: true, audience: "all", facts: [...importFacts, ...relationshipParts.facts, ...inventory.facts], emptyExplanation: "No import between the files of this module, and no relationship or inventory row, is indexed for it." });
  } else if (mode === "feature") {
    push({ id: "entry-points", heading: "Entry points", required: true, audience: "all", facts: symbolParts.api, emptyExplanation: "No declaration with a return type or parameter list was found among this feature's candidates, so no entry point is described." });
    push({ id: "flow", heading: "Flow", required: true, audience: "all", facts: relationshipParts.facts, lead: feature ? `Candidates came from ${feature.lexical} lexical and ${feature.semantic} semantic match(es).` : void 0, emptyExplanation: "No indexed relationship connects this feature's candidates, so no flow is described." });
    push({ id: "components", heading: "Components", required: true, audience: "all", facts: [...fileFacts, ...symbolParts.behavior], emptyExplanation: "No indexed file and no described behaviour was resolved for this feature, so no component is listed." });
    push({ id: "test-coverage", heading: "Test coverage", required: true, audience: "all", facts: symbolParts.tests, emptyExplanation: "No indexed test file names a candidate of this feature and no indexed relationship reaches one from a test, so its test coverage is not established." });
  } else if (mode === "api") {
    const surface = apiSurface ?? { files: 0, placeholders: [], contracts: 0, routes: 0, callables: 0 };
    push({ id: "endpoints", heading: "Endpoints", required: true, audience: "all", facts: addEndpointFacts(symbols, citations, resolver, typesWithParameters), lead: symbols.length === 0 ? `No HTTP surface is indexed for this project: ${surface.contracts} API contract path(s), ${surface.routes} route/endpoint/controller symbol(s), and ${surface.files} file(s) attributed to an HTTP framework holding ${surface.callables} callable exported symbol(s). This tool will not infer an endpoint from a function's name.` : `The index attributes ${surface.files} file(s) to an HTTP framework and holds ${surface.callables} callable exported symbol(s) in them. Framework attribution is a property of the FILE, so it places a symbol on an HTTP surface; it does not say which request the symbol answers, and no method or path is recorded.`, emptyExplanation: `No endpoint is indexed. This tool looked for an API contract path, a route, endpoint or controller symbol, and a callable symbol in a file the index attributes to an HTTP framework; the index holds ${surface.contracts} contract path(s), ${surface.routes} route-ish symbol type(s), and ${surface.files} HTTP-attributed file(s) with ${surface.callables} callable exported symbol(s). It will not infer an endpoint from a function's name.` });
    push({ id: "inputs-outputs", heading: "Inputs and outputs", required: true, audience: "all", facts: symbolParts.behavior, emptyExplanation: "No endpoint is indexed, so there is no signature whose parameters or return type could be reported." });
    push({ id: "errors", heading: "Errors", required: true, audience: ["developer", "maintainer", "website"], facts: [], lead: "No error surface is asserted: an endpoint's failures are not inferable from its signature, and the index does not record them.", emptyExplanation: "The index has no table, column or symbol type that records a thrown, raised or returned error, so no error surface can be reported for any endpoint. This is a limit of what is indexed, not a finding that the code cannot fail." });
    push({ id: "examples", heading: "Examples", required: true, audience: "all", facts: [], emptyExplanation: "No endpoint carries a docstring containing a call to itself and no indexed test names one, so no usage example can be quoted from cited source." });
  } else if (mode === "project") {
    push({ id: "architecture", heading: "Architecture", required: true, audience: "all", facts: inventory.facts, lead: "Counts and language mix as measured in the index.", emptyExplanation: "The index holds no file row for this project, so no architecture is measured." });
    push({ id: "inventory", heading: "Inventory", required: true, audience: "all", facts: [...entryPointFacts, ...fileFacts], emptyExplanation: "No indexed file and no entry point is recorded for this project." });
    push({ id: "risks", heading: "Risks", required: true, audience: "all", facts: findingFacts, emptyExplanation: "No analysis finding, parser error or complexity outlier is indexed for this project, so no risk is asserted \u2014 the absence of evidence is not evidence of absence." });
    push({ id: "documentation-map", heading: "Documentation map", required: true, audience: "all", facts: coverageFacts(symbols, reader, resolver, citations), emptyExplanation: "No symbol is indexed for this project, so its documentation state cannot be mapped." });
  } else {
    const documented = symbols.filter((symbol) => Boolean(symbol.docstring || reader.docstring(symbol.path, Number(symbol.line_start ?? 0))));
    const undocumented = symbols.filter((symbol) => !documented.includes(symbol));
    const staleSymbols = symbols.filter((symbol) => resolver.of(String(symbol.source_file_id ?? "")) !== "fresh");
    const documentedFacts = documented.map((symbol) => fact("extracted", coverageStatement(symbol, true), [coverageCitation(symbol, citations, resolver)], citations));
    const undocumentedFacts = undocumented.map((symbol) => fact("unknown", coverageStatement(symbol, false), [coverageCitation(symbol, citations, resolver)], citations));
    const staleFacts = staleSymbols.map((symbol) => fact("extracted", `${symbol.name} is in a file that changed after indexing.`, [coverageCitation(symbol, citations, resolver)], citations));
    const documentedCitations = documentedFacts.flatMap((item) => item.citationIds);
    const staleCitations = staleFacts.flatMap((item) => item.citationIds);
    const verifiedFreshCitations = files.filter((row) => resolver.of(String(row.id ?? "")) === "fresh").slice(0, 3).map((row) => addCitation(citations, { kind: "file", idParts: [String(row.relative_path ?? "")], relPath: String(row.relative_path ?? ""), evidence: `Source freshness verified against disk: ${row.relative_path}`, fileId: String(row.id ?? "") }, resolver));
    if (documented.length > 0 && undocumented.length === 0) {
      undocumentedFacts.push(fact("extracted", `All ${documented.length} indexed symbol(s) in this scope carry a docstring, so no symbol is listed as undocumented.`, documentedCitations.slice(0, 3), citations));
    }
    if (symbols.length > 0 && staleSymbols.length === 0 && verifiedFreshCitations.length > 0) {
      staleFacts.push(fact("extracted", `No cited source in this scope changed after indexing: the on-disk hash and mtime of all ${files.length} file(s) examined still match the index.`, verifiedFreshCitations, citations));
    }
    push({ id: "documented", heading: "Documented", required: true, audience: "all", facts: documentedFacts, emptyExplanation: "No symbol is indexed in this scope, so its documentation state cannot be measured." });
    push({ id: "undocumented", heading: "Undocumented", required: true, audience: "all", facts: undocumentedFacts, emptyExplanation: "No symbol is indexed in this scope, so nothing can be listed as undocumented." });
    push({ id: "stale", heading: "Stale", required: true, audience: "all", facts: staleFacts, emptyExplanation: "No symbol is indexed in this scope, so no citation can be stale." });
    push({ id: "unsupported", heading: "Unsupported", required: true, audience: ["maintainer", "website"], facts: unsupportedFacts(symbols, files, reader, citations, resolver), lead: "What this tool could not measure about the scope, so the verdicts above are read with it in hand.", emptyExplanation: "Every file in this scope parsed without error and is in a language whose comment style this tool reads, so nothing in the documentation verdicts above is unmeasured." });
  }
  const optional = [];
  if (mode === "project" || mode === "api") {
    optional.push({ id: "dependencies", heading: "Dependencies", required: false, audience: "all", optional: true, facts: [...relationshipParts.facts, ...importFacts], lead: "Edges are read from the graph; an edge whose target the index did not resolve is marked inferred." });
  }
  if (audience === "maintainer" || audience === "website") {
    optional.push({ id: "evidence-index", heading: "Evidence index", required: false, audience: "all", optional: true, facts: [], lead: "Every citation this result rests on, grouped by kind." });
  }
  if (detail === "deep") {
    optional.push({ id: "all-edges", heading: "All edges", required: false, audience: "all", optional: true, facts: relationshipParts.facts });
  }
  const selectedDrafts = [...drafts, ...optional].filter((draft) => {
    if (draft.required) return true;
    if (draft.optional && detail === "brief") return false;
    return draft.audience === "all" || draft.audience.includes(audience);
  });
  const sections = [];
  const cappedOut = [];
  for (const draft of selectedDrafts) {
    const capped = draft.facts.slice(0, perSection);
    if (capped.length < draft.facts.length) {
      cappedOut.push({ id: draft.id, heading: draft.heading, emitted: capped.length, available: draft.facts.length });
    }
    sections.push(assembleSection({ ...draft, facts: capped }, citations, unknowns));
  }
  if (!files.length && !symbols.length) {
    unknowns.push({ statement: `No indexed evidence matched ${request.target ?? mode}.`, reason: "not-indexed", affectedSection: concern("evidence") });
  }
  addOptionalUnknowns(request, unknowns);
  for (const record of cappedOut) {
    unknowns.push({
      statement: `The per-section evidence cap is ${perSection} at detail "${detail}", so ${record.available - record.emitted} of ${record.available} ${record.heading.toLowerCase()} items were not selected. The output budget may have shortened this further; it reports its own count.`,
      reason: "output-budget",
      affectedSection: record.id
    });
  }
  const explaining = resolveUnknownSections(sections, unknowns);
  explainEmptyRequiredSections(sections, selectedDrafts, unknowns, explaining);
  for (const section of sections) {
    if (section.facts.length > 0) continue;
    const draft = selectedDrafts.find((item) => item.id === section.id);
    if (!draft) continue;
    section.prose = buildProse({ ...draft, facts: [] }, citations, unknowns);
  }
  const distinctUnknowns = [];
  const seenUnknown = /* @__PURE__ */ new Set();
  for (const unknown of unknowns) {
    const key = `${unknown.reason}|${unknown.affectedSection}|${unknown.statement}`;
    if (seenUnknown.has(key)) continue;
    seenUnknown.add(key);
    distinctUnknowns.push(unknown);
  }
  return makeResult({
    __raw: raw,
    reader,
    projectId,
    projectPath,
    request,
    mode,
    detail,
    audience,
    files,
    symbols,
    sections,
    citations,
    unknowns: distinctUnknowns,
    inventory,
    subject,
    // The per-section cap is a bound of its own, announced where the cap is
    // applied, so the two bounds never recount the same facts.
    cappedOut,
    perSection,
    availableCounts: selectedDrafts.map((draft) => ({ id: draft.id, available: draft.facts.length }))
  });
}
function coverageStatement(symbol, documented) {
  const start = Number(symbol.line_start ?? 0);
  const end = Number(symbol.line_end ?? start);
  const where = start ? ` at line${end && end !== start ? "s" : ""} ${start}${end && end !== start ? `-${end}` : ""}` : "";
  return `${symbol.symbol_type} ${symbol.name} in ${symbol.relative_path}${where} is ${documented ? "documented" : "undocumented"}.`;
}
function coverageCitation(symbol, citations, resolver) {
  const rel = String(symbol.relative_path ?? "");
  const existing = citations.find((citation) => citation.kind === "symbol" && citation.symbol === String(symbol.name ?? "") && citation.path === rel && citation.lineStart === Number(symbol.line_start ?? 0));
  if (existing) return existing.id;
  return addCitation(citations, {
    kind: "symbol",
    idParts: [rel, symbol.name, `${Number(symbol.line_start ?? 0)}-${Number(symbol.line_end ?? 0)}`],
    relPath: rel,
    symbol: String(symbol.name ?? ""),
    lineStart: Number(symbol.line_start ?? 0) || void 0,
    lineEnd: Number(symbol.line_end ?? 0) || void 0,
    evidence: `Indexed ${symbol.symbol_type} ${symbol.name}`,
    fileId: String(symbol.source_file_id ?? "")
  }, resolver);
}
function coverageFacts(symbols, reader, resolver, citations) {
  return symbols.map((symbol) => fact("extracted", coverageStatement(symbol, Boolean(symbol.docstring || reader.docstring(symbol.path, Number(symbol.line_start ?? 0)))), [coverageCitation(symbol, citations, resolver)], citations));
}
function citationBroken(projectPath, reader, citation) {
  if (!["file", "symbol", "import", "relationship", "test"].includes(citation.kind)) return false;
  if (!citation.path) return false;
  const abs = path3.isAbsolute(citation.path) ? citation.path : path3.join(projectPath, citation.path);
  const lines = reader.lineCount(abs);
  if (lines === null) return true;
  return Boolean(citation.lineStart && citation.lineStart > lines);
}
var HASH_FIELD_SEPARATOR = "\0";
function indexSnapshotId(raw, projectId) {
  const rows = raw.prepare("SELECT file_hash FROM brain_file WHERE project_id=? ORDER BY relative_path").all(projectId);
  const hash = createHash("sha256");
  hash.update(String(rows.length));
  for (const row of rows) {
    hash.update(HASH_FIELD_SEPARATOR);
    hash.update(String(row.file_hash ?? ""));
  }
  return hash.digest("hex").slice(0, 32);
}
function indexVersions(raw, projectId) {
  try {
    const schema = raw.prepare("SELECT version FROM brain_schema_version ORDER BY version DESC LIMIT 1").get();
    const schemaVersion = schema?.version == null ? null : Number(schema.version);
    const row = raw.prepare("SELECT indexing_version, total_files, indexed_files FROM brain_index_status WHERE project_id=? LIMIT 1").get(projectId);
    if (!row || row.indexed_files == null) return { index: null, schema: schemaVersion };
    return { index: row.indexing_version ?? null, schema: schemaVersion };
  } catch {
    return { index: null, schema: null };
  }
}
function estimateTokens(value) {
  return Math.ceil(JSON.stringify(value ?? null).length / 4);
}
function makeResult(args) {
  const { projectId, projectPath, request, mode, audience, detail, sections, citations, unknowns } = args;
  const maxTokens = resolveTokenBudget(request.maxTokens);
  const quotedMaxTokens = resolveTokenBudget(request.requestedMaxTokens ?? request.maxTokens);
  const collectedStale = citations.filter((citation) => citation.freshness === "stale").length;
  const collectedMissing = citations.filter((citation) => citation.freshness === "missing").length;
  const uncitedClaims = sections.flatMap((section) => section.facts).filter((item) => item.citationIds.length === 0 && item.classification !== "generated").length;
  const facts = sections.flatMap((section) => section.facts);
  const snapshotId = args.__raw ? indexSnapshotId(args.__raw, projectId) : `${projectId}:unavailable`;
  const versions = args.__raw ? indexVersions(args.__raw, projectId) : { index: null, schema: null };
  const hasEvidence = facts.length > 0;
  const expected = REQUIRED_SECTION_IDS[mode].length;
  const sourceLanguage = args.inventory.languages[0]?.language ?? (args.files[0]?.language ?? args.symbols[0]?.language ?? null);
  const canonicalPath = request.target ? normalizeTarget(String(request.target)) : mode;
  const slugParts = splitOnChars(String(request.target ?? ""), "\\/.: ").map((part) => part.trim()).filter(Boolean).slice(0, 4);
  const generatedAt = (/* @__PURE__ */ new Date()).toISOString();
  const baseTitle = request.target ? `${mode}: ${request.target}` : `${mode} documentation`;
  const title = mode === "symbol" && args.subject && args.subject.declared === "union" ? `${baseTitle} (union of ${args.subject.subjects} indexed symbols)` : baseTitle;
  const baseSummary = summarize(mode, args.files.length, args.symbols.length, sections, citations.length);
  const summary = mode === "symbol" && args.subject ? `${symbolSubjectSentence(args.subject, String(request.target ?? ""))}${baseSummary}` : baseSummary;
  const result = {
    schemaVersion: "1",
    mode,
    title,
    summary,
    sections,
    // Replaced by the surviving set below; the provisional list keeps the
    // object well-formed for the first measurement.
    citations: [],
    unknowns,
    quality: {
      passed: false,
      scope: { declared: "not-applicable", passed: false, subjects: 0, copies: 0, copiesCapped: false, resolvedBy: "not-applicable" },
      factuality: { passed: false, uncitedClaims, unsupportedClaims: 0 },
      references: { passed: false, broken: 0, stale: 0, missing: 0, collectedStale, collectedMissing },
      completeness: { passed: false, covered: 0, expected, unknown: unknowns.length },
      freshness: { passed: false, snapshot: snapshotId, staleClaims: collectedStale },
      budget: { passed: false, estimatedTokens: 0, maxTokens },
      // The real figures are written once the budget pass has finished trimming;
      // this placeholder exists only so that pass can measure the payload.
      bounds: { perSection: 0, sections: [] },
      warnings: []
    },
    reference: {
      projectId,
      projectPath,
      snapshotId,
      generatedAt,
      indexVersion: versions.index,
      schemaVersion: versions.schema,
      sourceLanguage,
      canonicalPath,
      slugs: [mode, ...slugParts],
      tags: [mode, audience, detail],
      relatedReferences: [],
      diagrams: []
    }
  };
  const keptByReference = () => {
    const referenced = new Set(result.sections.flatMap((section) => section.facts).flatMap((item) => item.citationIds));
    return citations.filter((citation) => referenced.has(citation.id));
  };
  const ESTIMATE_PLACEHOLDER = 999999;
  const measure = () => {
    result.quality.budget.estimatedTokens = ESTIMATE_PLACEHOLDER;
    return estimateTokens(result);
  };
  const writeQuality = (estimated) => {
    keptCitations = keptByReference();
    result.citations = keptCitations;
    const droppedCitations = citations.length - keptCitations.length;
    const stale = keptCitations.filter((citation) => citation.freshness === "stale").length;
    const missing = keptCitations.filter((citation) => citation.freshness === "missing").length;
    const brokenCitations = keptCitations.filter((citation) => citationBroken(projectPath, args.reader, citation));
    const broken = brokenCitations.length;
    const budgetPassed = estimated <= maxTokens;
    const covered = REQUIRED_SECTION_IDS[mode].filter((id) => result.sections.some((section) => section.id === id)).length;
    const factualityPassed = uncitedClaims === 0 && hasEvidence;
    const referencesPassed = missing === 0 && broken === 0;
    const subjectIds = mode === "symbol" && args.subject ? args.subject.symbolIds : [];
    const citedSubjectIds = new Set(keptCitations.filter((citation) => citation.kind === "symbol" && citation.symbolId).map((citation) => String(citation.symbolId)));
    const scopePassed = mode !== "symbol" || !args.subject ? true : args.subject.declared === "single" ? subjectIds.length === 1 && citedSubjectIds.has(subjectIds[0]) : subjectIds.length > 1 && subjectIds.every((id) => citedSubjectIds.has(id));
    const warnings = [];
    if (stale) warnings.push(`${stale} of the listed source(s) are stale: the file changed after indexing`);
    if (missing) warnings.push(`${missing} of the listed source(s) point at a file that no longer exists`);
    if (broken) warnings.push(`${broken} listed source(s) could not be resolved on disk`);
    if (trimmedSections) warnings.push(`${trimmedSections} section(s) were trimmed to stay inside the output budget`);
    if (droppedCitations) warnings.push(`${droppedCitations} collected citation(s) were not emitted because no fact referred to them`);
    if (!hasEvidence) warnings.push("no cited claim was produced: this result documents nothing, and the unknowns above say why");
    result.quality = {
      // The spec's failure conditions and nothing else: an uncited claim or a
      // result with no evidence at all, a broken or missing reference, an
      // over-budget output, and a missing required section. Stale evidence is a
      // warning here — the spec makes it a failure only for current-behavior
      // claims, which this result does not make.
      passed: factualityPassed && referencesPassed && budgetPassed && covered === expected && scopePassed,
      scope: {
        declared: mode === "symbol" && args.subject ? args.subject.declared : "not-applicable",
        passed: scopePassed,
        subjects: mode === "symbol" && args.subject ? args.subject.subjects : 0,
        copies: mode === "symbol" && args.subject ? args.subject.copies : 0,
        copiesCapped: mode === "symbol" && args.subject ? args.subject.copiesCapped : false,
        resolvedBy: mode === "symbol" && args.subject ? args.subject.resolvedBy : "not-applicable"
      },
      factuality: { passed: factualityPassed, uncitedClaims, unsupportedClaims: 0 },
      references: { passed: referencesPassed, broken, stale, missing, collectedStale, collectedMissing },
      completeness: { passed: covered === expected, covered, expected, unknown: result.unknowns.length },
      // Freshness is judged on every citation the document COLLECTED, because a
      // dropped citation cannot make the answer fresher; the reader-facing
      // stale/missing counts above are the emitted ones.
      freshness: { passed: collectedStale === 0 && collectedMissing === 0, snapshot: snapshotId, staleClaims: collectedStale },
      budget: { passed: budgetPassed, estimatedTokens: estimated, maxTokens },
      bounds: result.quality.bounds,
      warnings
    };
  };
  let keptCitations = keptByReference();
  let trimmedSections = 0;
  const droppedPerSection = /* @__PURE__ */ new Map();
  const rebuildBudgetNotes = () => {
    for (let i = result.unknowns.length - 1; i >= 0; i--) {
      const unknown = result.unknowns[i];
      if (unknown.reason === "output-budget" && unknown.statement.includes("item(s) were dropped to stay inside")) result.unknowns.splice(i, 1);
    }
    for (const [id, record] of droppedPerSection) {
      result.unknowns.push({ statement: `${record.dropped} more ${record.heading.toLowerCase()} item(s) were dropped to stay inside the ${quotedMaxTokens}-token budget.`, reason: "output-budget", affectedSection: id });
    }
  };
  const availableById = new Map(args.availableCounts.map((record) => [record.id, record.available]));
  const rebuildBounds = () => {
    result.quality.bounds = {
      perSection: args.perSection,
      sections: result.sections.map((section) => {
        const available = availableById.get(section.id) ?? section.facts.length;
        const capped = Math.min(available, args.perSection);
        const droppedForBudget = droppedPerSection.get(section.id)?.dropped ?? 0;
        return { id: section.id, available, capped, droppedForBudget, emitted: section.facts.length };
      })
    };
  };
  const snapshot = result.sections.map((section) => ({ facts: section.facts.slice(), prose: section.prose }));
  const sizes = snapshot.map((section) => section.facts.length);
  const totalFacts = sizes.reduce((a, b) => a + b, 0);
  const applyCapacity = (room) => {
    const kept = new Array(sizes.length).fill(0);
    let remaining = Math.max(0, Math.min(room, totalFacts));
    let progressed = true;
    while (remaining > 0 && progressed) {
      progressed = false;
      for (let i = 0; i < sizes.length && remaining > 0; i++) {
        if (kept[i] < sizes[i]) {
          kept[i]++;
          remaining--;
          progressed = true;
        }
      }
    }
    result.sections.forEach((section, i) => {
      section.facts = snapshot[i].facts.slice(0, kept[i]);
      section.citations = [...new Set(section.facts.flatMap((item) => item.citationIds))];
      section.prose = buildProse({ id: section.id, heading: section.heading, required: true, audience: "all", facts: section.facts, lead: snapshot[i].prose.includes("Read from the index") ? "Read from the index and, where the index has none, from the comment block above the definition on disk." : void 0 }, citations, result.unknowns);
    });
    droppedPerSection.clear();
    result.sections.forEach((section, i) => {
      const dropped = sizes[i] - section.facts.length;
      if (dropped > 0) droppedPerSection.set(section.id, { heading: section.heading, dropped });
    });
  };
  const measureAt = (room) => {
    applyCapacity(room);
    rebuildBudgetNotes();
    rebuildBounds();
    writeQuality(ESTIMATE_PLACEHOLDER);
    const estimated = measure();
    writeQuality(estimated);
    return estimated;
  };
  {
    const RESERVE_TOKENS = 120;
    const TOKENS_PER_FACT = 300;
    const capacity = Math.max(1, Math.floor((maxTokens - RESERVE_TOKENS) / TOKENS_PER_FACT));
    if (totalFacts > capacity) measureAt(capacity);
  }
  trimmedSections = droppedPerSection.size;
  rebuildBudgetNotes();
  rebuildBounds();
  writeQuality(ESTIMATE_PLACEHOLDER);
  writeQuality(measure());
  rebuildBudgetNotes();
  if (!result.quality.budget.passed) {
    result.unknowns.push({ statement: `The required sections cannot fit inside ${quotedMaxTokens} tokens: the smallest honest rendering is ${result.quality.budget.estimatedTokens} tokens. Raise maxTokens (hard maximum ${MAX_TOKEN_BUDGET}) or narrow the target.`, reason: "output-budget", affectedSection: result.sections[0].id });
  }
  rebuildBounds();
  const miscounted = result.quality.bounds.sections.filter((row) => row.emitted + row.droppedForBudget !== row.capped);
  if (miscounted.length > 0) {
    throw new Error(`bb_doc: evidence bounds do not account for every fact in ${miscounted.length} section(s), first "${miscounted[0].id}": ${miscounted[0].emitted} emitted + ${miscounted[0].droppedForBudget} dropped != ${miscounted[0].capped} capped of ${miscounted[0].available} available`);
  }
  writeQuality(ESTIMATE_PLACEHOLDER);
  writeQuality(measure());
  assertUnknownsNameRenderedSections(result);
  return result;
}
var REQUIRED_SECTION_IDS = {
  symbol: ["api", "behavior", "dependencies", "tests", "limitations"],
  file: ["overview", "public-symbols", "dependencies", "risks"],
  module: ["purpose", "entry-points", "public-surface", "module-graph"],
  feature: ["entry-points", "flow", "components", "test-coverage"],
  api: ["endpoints", "inputs-outputs", "errors", "examples"],
  project: ["architecture", "inventory", "risks", "documentation-map"],
  coverage: ["documented", "undocumented", "stale", "unsupported"]
};
var CONCERN_PREFIX = "@concern:";
var CONCERN_SECTION_PREFERENCE = {
  // `symbol` renders `tests`; `feature` renders `test-coverage`; no other mode
  // builds test facts at all.
  tests: ["tests", "test-coverage"],
  // Where the edge facts themselves are rendered.
  graph: ["dependencies", "module-graph", "flow", "endpoints"],
  // Truncation removes evidence from the whole document, so it belongs on
  // whichever section enumerates the scope, and otherwise on the document lead.
  scope: ["overview", "purpose", "inventory", "documented"],
  risk: ["risks", "overview", "purpose", "inventory"],
  examples: ["examples", "api"],
  // No mode has a `diagrams` section: a diagram is only ever emitted into the
  // examples or API surface, so those are the only honest targets.
  diagrams: ["examples", "api"],
  semantic: ["entry-points", "flow", "components"],
  freshness: ["stale", "overview", "purpose", "inventory", "api", "components", "endpoints", "architecture", "documented", "public-symbols"],
  docstring: ["behavior", "components", "inputs-outputs", "public-surface", "documented"],
  syntax: ["overview", "purpose", "inventory", "stale", "architecture", "public-symbols", "components", "api", "entry-points", "documented"],
  // Both of these describe the document as a whole, so they take the lead.
  evidence: [],
  budget: []
};
function concern(about) {
  return `${CONCERN_PREFIX}${about}`;
}
function resolveUnknownSections(sections, unknowns) {
  const rendered = sections.map((section) => section.id);
  const bySection = /* @__PURE__ */ new Map();
  const note = (id, about) => {
    const set = bySection.get(id) ?? /* @__PURE__ */ new Set();
    set.add(about);
    bySection.set(id, set);
  };
  const aimed = /* @__PURE__ */ new Map();
  const lead = rendered[0];
  if (lead === void 0) return bySection;
  for (const unknown of unknowns) {
    if (!unknown.affectedSection.startsWith(CONCERN_PREFIX)) {
      note(unknown.affectedSection, "declared");
      continue;
    }
    const about = unknown.affectedSection.slice(CONCERN_PREFIX.length);
    const preference = CONCERN_SECTION_PREFERENCE[about];
    if (preference === void 0) {
      throw new Error(`bb_doc: unknown concerns cannot be resolved: ${about}`);
    }
    const chosen = preference.find((id) => rendered.includes(id));
    unknown.affectedSection = chosen ?? lead;
    aimed.set(`${unknown.affectedSection}|${about}`, chosen !== void 0);
    note(unknown.affectedSection, about);
  }
  for (const [id, set] of bySection) {
    for (const about of set) {
      if (about === "declared") continue;
      if (!EMPTINESS_EXPLAINING.has(about)) continue;
      if (aimed.get(`${id}|${about}`) !== true) set.delete(about);
    }
  }
  return bySection;
}
var EMPTINESS_EXPLAINING = /* @__PURE__ */ new Set([
  "tests",
  "graph",
  "scope",
  "risk",
  "examples",
  "diagrams",
  "semantic",
  "docstring",
  "evidence"
]);
function assertUnknownsNameRenderedSections(result) {
  const rendered = new Set(result.sections.map((section) => section.id));
  const dangling = result.unknowns.filter((unknown) => !rendered.has(unknown.affectedSection));
  if (dangling.length > 0) {
    throw new Error(`bb_doc: ${dangling.length} note(s) name a section that is not rendered, first: ${dangling[0].affectedSection} in ${result.mode} (rendered: ${[...rendered].join(", ")})`);
  }
}
function symbolSubjectSentence(subject, target) {
  if (subject.declared === "union") {
    return `Union: ${subject.subjects} indexed symbols named "${target}" are documented together; their claims are not interchangeable. `;
  }
  if (subject.copies <= 1 || !subject.primary) return "";
  const primary = subject.primary;
  const selection = subject.resolvedBy === "qualified-name" ? "matched by qualified name" : subject.resolvedBy === "qualified-path" ? "matched by namespace path" : subject.resolvedBy === "declaration-kind" ? "declaration preferred over fields/variables sharing the name" : "only declaration in the name set";
  return `Subject: ${primary.symbolType} ${primary.name} in ${primary.relativePath}:${primary.lineStart ?? "?"} (selected from ${subject.copies} indexed symbols of that name; ${selection}). `;
}
function summarize(mode, fileCount, symbolCount, sections, citationCount) {
  const factCount = sections.reduce((count, section) => count + section.facts.length, 0);
  const emptySections = sections.filter((section) => section.facts.length === 0).map((section) => section.heading);
  const base = `${fileCount} file(s) and ${symbolCount} symbol(s) in scope, ${factCount} cited claim(s) across ${sections.length} section(s) from ${citationCount} source(s).`;
  return emptySections.length ? `${base} No indexed evidence was found for: ${emptySections.join(", ")}.` : base;
}
function formatDocumentation(result, format = "markdown") {
  if (format === "json") return JSON.stringify(result, null, 2);
  const fileCitations = result.citations.filter((citation) => Boolean(citation.path));
  const indexCitations = result.citations.filter((citation) => !citation.path);
  const numberOf = new Map(fileCitations.map((citation, index) => [citation.id, index + 1]));
  const indexNumberOf = new Map(indexCitations.map((citation, index) => [citation.id, `i${index + 1}`]));
  const markerFor = (id) => {
    const n = numberOf.get(id);
    if (typeof n === "number") return `[${n}]`;
    return `[^${indexNumberOf.get(id) ?? "?"}]`;
  };
  const link = (citation) => {
    const n = numberOf.get(citation.id);
    if (!n || !citation.path) return markerFor(citation.id);
    const span = citation.lineStart ? `#L${citation.lineStart}${citation.lineEnd && citation.lineEnd !== citation.lineStart ? `-L${citation.lineEnd}` : ""}` : "";
    const stale = citation.freshness === "stale" || citation.freshness === "missing" ? ` (${citation.freshness})` : "";
    return `[${n}](${encodeURI(citation.path)}${span})${stale}`;
  };
  const lines = [`# ${result.title}`, "", result.summary, ""];
  const escapeMarkdown = (text) => {
    let out = "";
    for (const ch of text) {
      if (ch === "\\" || ch === "*" || ch === "_" || ch === "`" || ch === "[" || ch === "]" || ch === "<" || ch === ">") out += "\\";
      out += ch;
    }
    return out;
  };
  for (const section of result.sections) {
    lines.push(`## ${section.heading}`, "", section.prose, "");
    for (const item of section.facts) {
      const cites = item.citationIds.map(markerFor).join("");
      const confidence = item.confidence == null ? "" : ` _(${Math.round(item.confidence * 100)}%)_ `;
      lines.push(`- ${confidence}${escapeMarkdown(item.statement)}${cites}`);
    }
    lines.push("");
  }
  if (result.unknowns.length) {
    lines.push("## Unknowns", "");
    for (const unknown of result.unknowns) lines.push(`- ${escapeMarkdown(unknown.statement)} _(${unknown.reason}, affects: ${unknown.affectedSection})_`);
    lines.push("");
  }
  const q = result.quality;
  lines.push(
    "## Quality",
    "",
    `- passed: ${q.passed}`,
    `- factuality: ${q.factuality.passed} (${q.factuality.uncitedClaims} uncited claim(s))`,
    `- references: ${q.references.passed} (${q.references.broken} broken, ${q.references.stale} stale, ${q.references.missing} missing)`,
    `- completeness: ${q.completeness.passed} (${q.completeness.covered}/${q.completeness.expected} required sections, ${q.completeness.unknown} unknown(s))`,
    `- scope: ${q.scope.declared === "not-applicable" ? "not-applicable" : `${q.scope.declared} (${q.scope.subjects} subject(s) of ${q.scope.copies} indexed symbol(s), resolved by ${q.scope.resolvedBy}; passed: ${q.scope.passed})`}`,
    `- budget: ${q.budget.passed} (${q.budget.estimatedTokens}/${q.budget.maxTokens} tokens)`,
    `- snapshot: \`${q.freshness.snapshot}\``,
    ""
  );
  if (fileCitations.length) {
    lines.push("## Sources", "");
    for (const citation of fileCitations) {
      const kind = citation.relationshipType ? ` ${citation.relationshipType}` : "";
      const fresh = citation.freshness === "fresh" ? "" : ` \u2014 ${citation.freshness}`;
      lines.push(`- ${link(citation)} \u2014 ${citation.kind}${kind}: ${citation.evidence}${fresh}`);
    }
    lines.push("");
  }
  if (indexCitations.length) {
    lines.push("## Index", "", "_Index-scoped evidence: it names the index, not a file, so it carries no link._", "");
    for (const citation of indexCitations) {
      const fresh = citation.freshness === "fresh" ? "" : ` \u2014 ${citation.freshness}`;
      lines.push(`- [^${indexNumberOf.get(citation.id) ?? "?"}] \`${citation.id}\` \u2014 ${citation.kind}: ${citation.evidence}${fresh}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

// src/mcp/tools/bb_doc/handler.ts
var MODES = ["symbol", "file", "module", "feature", "api", "project", "coverage"];
var TEST_MODES = ["symbol", "feature"];
var MAX_REPAIR_ROUNDS = 2;
var PLACEHOLDER_TOKENS = 999999;
function citedFiles(result) {
  const paths = (result.citations ?? []).map((citation) => citation.path).filter((p) => typeof p === "string" && p.length > 0);
  return [...new Set(paths)];
}
function derivedRows(raw, projectId, relPaths) {
  const relToId = /* @__PURE__ */ new Map();
  if (relPaths.length) {
    try {
      for (const row of raw.prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ? AND relative_path IN (${relPaths.map(() => "?").join(",")})`).all(projectId, ...relPaths)) {
        relToId.set(row.relative_path, row.id);
      }
    } catch {
    }
  }
  return relPaths.map((relPath) => ({ fileId: relToId.get(relPath) ?? null }));
}
function derivedStatuses(raw, projectId, rows) {
  if (rows.length === 0) return /* @__PURE__ */ new Map();
  return resolveRowsFreshnessDetailed(raw, projectId, rows).statuses;
}
var handler9 = async (args, { projectId, projectPath }) => {
  const mode = String(args.mode ?? "");
  if (!MODES.includes(mode)) return textResult(`bb_doc requires mode: ${MODES.join("|")}`, true);
  if (["symbol", "file", "module", "feature"].includes(mode) && !args.target) return textResult(`bb_doc ${mode} mode requires target`, true);
  const limitGiven = args.limit !== void 0 && args.limit !== null;
  const limit = limitGiven ? Number(args.limit) : void 0;
  if (limitGiven && (!Number.isInteger(limit) || limit < 1 || limit > MAX_EVIDENCE_LIMIT)) {
    return textResult(`bb_doc limit must be a whole number between 1 and ${MAX_EVIDENCE_LIMIT} (default 20) \u2014 got ${String(args.limit)}. It is refused rather than clamped because the document would not be the one requested.`, true);
  }
  const maxTokensGiven = args.maxTokens !== void 0 && args.maxTokens !== null;
  const requestedMaxTokens = maxTokensGiven ? Number(args.maxTokens) : DEFAULT_TOKEN_BUDGET;
  if (maxTokensGiven && (!Number.isInteger(requestedMaxTokens) || requestedMaxTokens < 1 || requestedMaxTokens > MAX_TOKEN_BUDGET)) {
    return textResult(`bb_doc maxTokens must be a whole number between 1 and ${MAX_TOKEN_BUDGET} (default ${DEFAULT_TOKEN_BUDGET}) \u2014 got ${String(args.maxTokens)}. Raise it or narrow the target; there is no larger ceiling.`, true);
  }
  if (args.includeTests !== void 0 && !TEST_MODES.includes(mode)) {
    return textResult(`bb_doc includeTests is accepted for ${TEST_MODES.join(" and ")} modes only \u2014 ${mode} mode renders no test evidence, so the option would do nothing.`, true);
  }
  const request = {
    mode,
    target: args.target ? String(args.target) : void 0,
    format: args.format === "json" ? "json" : "markdown",
    audience: args.audience,
    detail: args.detail,
    includeExamples: args.includeExamples === true,
    includeDiagrams: args.includeDiagrams === true,
    // Tri-state: omit when the caller did not pass it, so the engine applies the
    // mode's own default instead of the handler flattening it to false.
    includeTests: args.includeTests === void 0 ? void 0 : args.includeTests === true,
    limit,
    maxTokens: requestedMaxTokens
  };
  const generate = async (engineBudget2, allowRepair) => {
    let result = await generateDocumentation(projectId, projectPath, { ...request, maxTokens: engineBudget2, requestedMaxTokens });
    const rawDb = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    let derived = derivedStaleness(rawDb, projectId, citedFiles(result));
    let rows = derivedRows(rawDb, projectId, citedFiles(result));
    let statuses = derivedStatuses(rawDb, projectId, rows);
    const lines = [];
    for (let round = 0; allowRepair && round < MAX_REPAIR_ROUNDS; round++) {
      const stale = collectStaleFiles(await BrainDatabase.getRawInstance(projectId, { readonly: true }), rows, statuses);
      if (stale.length === 0) break;
      const decision = await maybeAutoRefresh(projectId, projectPath, stale, { perCallOptOut: args.refresh === false });
      const line = autoRefreshLine(decision);
      if (line) lines.push(line);
      if (decision.action !== "refreshed") break;
      result = await generateDocumentation(projectId, projectPath, { ...request, maxTokens: engineBudget2, requestedMaxTokens });
      derived = derivedStaleness(rawDb, projectId, citedFiles(result));
      rows = derivedRows(rawDb, projectId, citedFiles(result));
      statuses = derivedStatuses(rawDb, projectId, rows);
    }
    return { result, derived, rows, statuses, autoRefreshLine: lines.length ? lines.join("; ") : void 0 };
  };
  const envelope = (generated2) => {
    const files = citedFiles(generated2.result);
    const built = files.length === 1 ? buildStalenessEnvelope(generated2.derived.summary, { kind: "file", path: files[0] }) : buildStalenessEnvelope(generated2.derived.summary, { kind: "dir" });
    return { ...built, passed: built.stale === 0 && built.missing === 0 };
  };
  const stalenessFooter2 = (generated2) => {
    const summary = generated2.derived.summary;
    const staleish = summary.stale + summary.missing;
    if (staleish === 0) return "";
    const files = citedFiles(generated2.result);
    const declinedDisabled = (generated2.autoRefreshLine ?? "").startsWith("auto-refresh disabled");
    const remediation = files.length === 1 ? (declinedDisabled ? FRESHNESS_REMEDIATION_MANUAL_ONLY.file : FRESHNESS_REMEDIATION.file).replace("<file>", files[0]) : declinedDisabled ? FRESHNESS_REMEDIATION_MANUAL_ONLY.dir : FRESHNESS_REMEDIATION.dir;
    return `${summary.stale} stale, ${summary.missing} missing of ${summary.fresh + staleish} cited file(s) \u2014 ${remediation}`;
  };
  const render = (generated2, budget) => {
    const result = generated2.result;
    result.quality.budget = budget;
    if (request.format === "json") {
      const parsed = JSON.parse(formatDocumentation(result, "json"));
      parsed.freshness = envelope(generated2);
      if (generated2.autoRefreshLine) parsed.autoRefresh = generated2.autoRefreshLine;
      return JSON.stringify(parsed, null, 2);
    }
    const parts = [formatDocumentation(result, request.format)];
    if (generated2.autoRefreshLine) parts.push(generated2.autoRefreshLine);
    if (generated2.rows.length === 0) parts.push("Freshness not applicable: this document cites no file, so there is no source to be stale.");
    else {
      const footer = stalenessFooter2(generated2);
      if (footer) parts.push(`---
${footer}`);
    }
    return parts.join("\n\n");
  };
  let generated;
  const DECORATION_RATIO = 1.35;
  const engineBudget = Math.max(1, Math.floor(requestedMaxTokens / DECORATION_RATIO));
  try {
    generated = await generate(engineBudget, true);
  } catch (error) {
    if (error instanceof DocRequestError) return textResult(error.message, true);
    throw error;
  }
  let text = render(generated, { passed: true, estimatedTokens: PLACEHOLDER_TOKENS, maxTokens: requestedMaxTokens });
  let measuredLast = Math.ceil(text.length / 4);
  let finalTokens = Math.max(measuredLast, Math.ceil(text.length / 4));
  let passed = finalTokens <= requestedMaxTokens;
  text = render(generated, { passed, estimatedTokens: finalTokens, maxTokens: requestedMaxTokens });
  const rewritten = Math.ceil(text.length / 4);
  if (rewritten > finalTokens) {
    finalTokens = rewritten;
    passed = finalTokens <= requestedMaxTokens;
    text = render(generated, { passed, estimatedTokens: finalTokens, maxTokens: requestedMaxTokens });
  }
  return textResult(text);
};

// src/mcp/tools/bb_edit/handler.ts
var handler10 = async (args, { projectId, projectPath }) => {
  const request = args;
  if (!["write", "update", "insert", "delete", "refactor", "batch"].includes(request.mode)) {
    return textResult("bb_edit requires mode: write|update|insert|delete|refactor|batch", true);
  }
  try {
    const result = await executeEdit(projectPath, projectId, request);
    return textResult(JSON.stringify(result, null, 2));
  } catch (e) {
    const rollbackFailures = Array.isArray(e?.rollbackFailures) ? e.rollbackFailures : [];
    return textResult(JSON.stringify({
      ok: false,
      mode: request.mode,
      error: e?.message ?? String(e),
      rolledBack: rollbackFailures.length === 0,
      ...rollbackFailures.length > 0 ? { rollbackFailures } : {},
      // The per-file answer to "is my working tree back?", measured from disk
      // after the restore loop. A plan-stage refusal attaches the empty envelope
      // and says so; a commit-stage failure attaches the real one.
      ...e?.envelope ? { envelope: e.envelope } : {},
      ...e?.refusedBeforeWriting === true ? { refusedBeforeWriting: true } : {}
    }, null, 2), true);
  }
};

// src/mcp/tools/bb_index/handler.ts
import { existsSync as existsSync3, realpathSync as realpathSync2, statSync as statSync2 } from "fs";
import path4 from "path";
var MODES2 = ["auto", "file", "dir", "post"];
function isInsideProject(projectPath, absolutePath) {
  const rootReal = realpathSync2(projectPath);
  const absReal = realpathSync2(absolutePath);
  const rel = path4.relative(rootReal, absReal);
  return rel === "" || !rel.startsWith("..") && !path4.isAbsolute(rel);
}
function outsideRefusal(raw, absolutePath, projectPath, where) {
  const rootReal = realpathSync2(projectPath);
  const absReal = realpathSync2(absolutePath);
  return `bb_index ${where}: refusing a path outside the project. "${raw}" resolves to ${absReal}, which is not inside ${rootReal}. bb_index indexes THIS project's files; an out-of-tree path would be stored with a "project-relative" path that is not relative to anything, and every scoped query, file name and freshness check in the index would then be wrong for it.`;
}
function fileOutcome(r) {
  if (r.indexed > 0 || r.deleted > 0 || r.errors > 0) return { outcome: r.errors > 0 ? "partial" : "indexed" };
  if (r.unchanged > 0) {
    return { outcome: "no-op", reason: `nothing changed: ${r.unchanged} file(s) already match the index (mtime, size and sha256 agree)` };
  }
  if (r.declined > 0) {
    return { outcome: "no-op", reason: `${r.declined} file(s) hold nothing the indexer extracts (the extension is not one this indexer parses)` };
  }
  if (r.skipped > 0) {
    return { outcome: "no-op", reason: r.skippedReason ?? `${r.skipped} file(s) hold nothing the indexer extracts` };
  }
  return { outcome: "no-op", reason: "nothing changed: the file's content already matches the index" };
}
var handler11 = async (args, { projectId, projectPath }) => {
  const raw = String(args.path ?? "");
  if (!raw) return textResult("bb_index requires path", true);
  const mode = String(args.mode ?? "auto");
  if (!MODES2.includes(mode)) {
    return textResult(`bb_index: unknown mode: ${mode} (expected ${MODES2.join("|")})`, true);
  }
  if (mode === "post") {
    const postAbs = path4.isAbsolute(raw) ? raw : path4.resolve(projectPath, raw);
    if (!existsSync3(postAbs)) {
      return textResult(
        `bb_index mode=post: no such path: ${postAbs} \u2014 mode=post re-derives the phases of THIS project, and the required \`path\` must name it (pass the project root or ".").`,
        true
      );
    }
    if (!isInsideProject(projectPath, postAbs)) return textResult(outsideRefusal(raw, postAbs, projectPath, "mode=post"), true);
    if (statSync2(postAbs).isFile()) {
      return textResult(
        `bb_index mode=post: ${postAbs} is a file \u2014 mode=post re-derives the phases of the PROJECT, so \`path\` must be the project root or a directory inside it (pass the project path or ".").`,
        true
      );
    }
    const { runPostProcessing } = await import("./parallel-indexer-BXACLMWQ.js");
    try {
      const post = await runPostProcessing(projectId, { logger: { log: () => {
      }, write: () => {
      } } });
      return textResult(JSON.stringify({ mode: "post", path: raw, phases: post.phases, totalMs: post.totalMs, integrityHealth: post.integrityHealth }, null, 2));
    } catch (e) {
      return textResult(`bb_index mode=post failed: ${e?.message}`, true);
    }
  }
  const abs = path4.isAbsolute(raw) ? raw : path4.resolve(projectPath, raw);
  if (!existsSync3(abs)) return textResult(`bb_index: no such path: ${abs}`, true);
  if (!isInsideProject(projectPath, abs)) return textResult(outsideRefusal(raw, abs, projectPath, ""), true);
  const isDir = statSync2(abs).isDirectory();
  const effective = mode === "auto" ? isDir ? "dir" : "file" : mode;
  if (effective === "file" && isDir) return textResult("bb_index mode=file requires a file path", true);
  if (effective === "dir" && !isDir) return textResult("bb_index mode=dir requires a directory path", true);
  if (effective === "file") {
    try {
      const r = await reindexFilesParallel(projectId, projectPath, [{ path: abs, type: "modified" }]);
      const { outcome, reason } = fileOutcome(r);
      return textResult(
        JSON.stringify(
          {
            mode: "file",
            path: raw,
            indexed: r.indexed,
            deleted: r.deleted,
            errors: r.errors,
            unchanged: r.unchanged,
            declined: r.declined,
            skipped: r.skipped,
            ...r.errors > 0 ? { errorDetail: r.errorDetail ?? [] } : {},
            outcome,
            ...reason ? { reason } : {},
            walCheckpointed: r.walCheckpointed,
            derived: r.derived ?? { pass: "deferred", phases: [], repairedInEdges: 0, touchedSymbols: 0 }
          },
          null,
          2
        )
      );
    } catch (e) {
      return textResult(`bb_index mode=file refused: ${e?.message}`, true);
    }
  }
  try {
    const { collectDirChanges } = await import("./parallel-indexer-BXACLMWQ.js");
    const changes = await collectDirChanges(projectId, projectPath, abs);
    if (changes.length === 0) {
      return textResult(
        JSON.stringify(
          {
            mode: "dir",
            path: raw,
            candidates: 0,
            processed: 0,
            deleted: 0,
            errors: 0,
            unchanged: true,
            outcome: "no-op",
            reason: "no change detected under the requested directory (mtime+size comparison; the walk applies the indexer's own skip rules)"
          },
          null,
          2
        )
      );
    }
    const r = await reindexFilesParallel(projectId, projectPath, changes);
    const outcome = r.errors > 0 ? "partial" : r.indexed > 0 || r.deleted > 0 ? "indexed" : "no-op";
    return textResult(
      JSON.stringify(
        {
          mode: "dir",
          path: raw,
          candidates: changes.length,
          processed: r.indexed,
          deleted: r.deleted,
          errors: r.errors,
          unchanged: r.unchanged,
          declined: r.declined,
          skipped: r.skipped,
          ...r.errors > 0 ? { errorDetail: r.errorDetail ?? [] } : {},
          outcome,
          ...outcome === "no-op" ? { reason: "every candidate was already current in the index" } : {},
          walCheckpointed: r.walCheckpointed,
          // IDX-009: file mode published the bounded derived-pass outcome and
          // dir mode — which runs the SAME pass through the same
          // `reindexFilesParallel` call — dropped it. A caller using dir mode
          // therefore could not tell whether relationships were re-derived
          // ("bounded") or left to go stale ("deferred"), which is exactly the
          // distinction `mode:"post"` exists to remediate. Same shape as file
          // mode's field, including its declared "deferred" default, so the two
          // answers describe the same work in the same vocabulary.
          derived: r.derived ?? { pass: "deferred", phases: [], repairedInEdges: 0, touchedSymbols: 0 }
        },
        null,
        2
      )
    );
  } catch (e) {
    return textResult(`bb_index mode=dir refused: ${e?.message}`, true);
  }
};

// src/mcp/tools/bb_graph/handler.ts
var DEFAULT_MAX_DEPTH = 5;
var MAX_DEPTH = 10;
var MAX_EDGE_LIMIT = 5e3;
var MAX_EDGES = 5e3;
function wholeNumber(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}
var HEX_DIGITS = "0123456789abcdef";
function isFortyLowerHex(value) {
  if (value.length !== 40) return false;
  for (let i = 0; i < value.length; i++) {
    if (!HEX_DIGITS.includes(value[i])) return false;
  }
  return true;
}
function compactId(id) {
  if (typeof id !== "string" || id.length <= 41) return id;
  const at = id.indexOf(":");
  if (at !== 40 || !isFortyLowerHex(id.slice(0, at))) return id;
  return id.slice(at + 1);
}
function compactRowId(rowId) {
  if (typeof rowId !== "string" || rowId.length === 0) return null;
  const marker = ":rel:";
  const at = rowId.indexOf(marker);
  if (at <= 0) return rowId;
  const projectHash = rowId.slice(0, at);
  const rest = rowId.slice(at + marker.length);
  if (!rest.startsWith(projectHash + ":")) return rowId;
  return rest;
}
var handler12 = async (args, { projectId }) => {
  const symbol = String(args.symbol ?? "").trim();
  if (!symbol) return textResult("bb_graph requires symbol", true);
  const maxDepth = args.maxDepth === void 0 ? DEFAULT_MAX_DEPTH : Number(args.maxDepth);
  if (!wholeNumber(maxDepth, 1, MAX_DEPTH)) {
    return textResult(`bb_graph maxDepth must be a whole number between 1 and ${MAX_DEPTH}`, true);
  }
  const edgeLimitArg = args.edgeLimit === void 0 ? void 0 : Number(args.edgeLimit);
  if (edgeLimitArg !== void 0 && !wholeNumber(edgeLimitArg, 1, MAX_EDGE_LIMIT)) {
    return textResult(`bb_graph edgeLimit must be a whole number between 1 and ${MAX_EDGE_LIMIT}`, true);
  }
  const directionArg = args.direction === void 0 ? void 0 : String(args.direction);
  if (directionArg !== void 0 && directionArg !== "callers" && directionArg !== "callees" && directionArg !== "both") {
    return textResult("bb_graph direction must be one of: callers, callees, both", true);
  }
  const relTypesArg = args.relationshipTypes === void 0 ? void 0 : args.relationshipTypes.map((t) => String(t));
  if (relTypesArg !== void 0 && relTypesArg.length === 0) {
    return textResult("bb_graph relationshipTypes must name at least one relationship kind", true);
  }
  const crossLangArg = args.includeCrossLanguage === void 0 ? void 0 : args.includeCrossLanguage !== false;
  const timeBudgetArg = args.timeBudgetMs === void 0 ? void 0 : Number(args.timeBudgetMs);
  if (timeBudgetArg !== void 0 && (!Number.isFinite(timeBudgetArg) || timeBudgetArg < 0)) {
    return textResult("bb_graph timeBudgetMs must be a non-negative number (0 disables the bound)", true);
  }
  const maxEdgesArg = args.maxEdges === void 0 ? void 0 : Number(args.maxEdges);
  if (maxEdgesArg !== void 0 && !wholeNumber(maxEdgesArg, 1, MAX_EDGES)) {
    return textResult(`bb_graph maxEdges must be a whole number between 1 and ${MAX_EDGES}`, true);
  }
  let result;
  try {
    result = await graphTraversal(projectId, symbol, {
      rootFile: typeof args.file === "string" ? args.file.trim() || void 0 : void 0,
      maxDepth,
      edgeLimit: edgeLimitArg,
      maxEdges: maxEdgesArg,
      timeBudgetMs: timeBudgetArg,
      direction: directionArg,
      relationshipTypes: relTypesArg,
      includeCrossLanguage: crossLangArg
    });
  } catch (error) {
    return textResult(`bb_graph: ${error instanceof Error ? error.message : String(error)}`, true);
  }
  const STORED_TIER_CLAIM = /* @__PURE__ */ new Set(["structural", "import_based", "usage_contextual", "reference_qualified", "inferred"]);
  const tierFor = (e) => classifyTier({
    relationshipType: e.relationshipType,
    confidence: e.confidence ?? null,
    evidenceClass: e.metadata?.evidenceClass ?? null,
    // The two inputs the rule needs and this call used to omit. Undefined is
    // "not stored", which is what `classifyTier` is written to accept.
    bindingBasis: e.metadata?.bindingBasis ?? null,
    bridgeMechanism: e.bridgeMechanism ?? null
  });
  const nodesById = {};
  const describeId = (id) => {
    const n = result.nodes?.[id];
    if (!n) return null;
    const compact = compactId(n.id);
    if (!nodesById[compact]) nodesById[compact] = { name: n.name, symbolType: n.symbolType, file: n.file, line: n.line, isExternal: n.isExternal === true };
    return compact;
  };
  const edgesOf = (list, direction) => list.map((e) => ({
    direction,
    from: describeId(e.from),
    to: describeId(e.to),
    relationshipType: e.relationshipType,
    confidence: e.confidence,
    tier: tierFor(e),
    // The stored classification when the index made one. Null means the tier
    // above was DERIVED from the stored kind and confidence — a reader can
    // tell a stored claim from a derivation without a second query.
    evidenceClass: e.metadata?.evidenceClass ?? null,
    // ── GRPH-006: WHICH STEP DECIDED THE TIER, so the tier is auditable ──
    //
    // `classifyTier` has four inputs and a precedence order; a bare tier
    // string does not say which one won. These three say:
    //   storedTierClaim   the stored evidenceClass, but only when it IS a
    //                     member of the declared vocabulary (a legacy
    //                     `indexed` label is not a tier claim and this is
    //                     null for it, matching the derivation).
    //   bindingBasis      the stored P0-2 basis; `name-only` is why a row
    //                     floors to `inferred` whatever else it carries.
    //   resolutionBasis   the stored resolution basis of the endpoint this
    //                     direction is about (the descriptor's "resolution
    //                     basis behind each tier"), read from the row.
    ...e.metadata?.evidenceClass && STORED_TIER_CLAIM.has(e.metadata.evidenceClass) ? { storedTierClaim: e.metadata.evidenceClass } : { storedTierClaim: null },
    bindingBasis: e.metadata?.bindingBasis ?? null,
    resolutionBasis: e.targetBasis ?? null,
    // The mechanism that PROVED the bridge when one did, which is the input
    // that outranks everything else in the ladder and was invisible before.
    tierMechanism: e.bridge ?? e.bridgeMechanism ?? null,
    // The stored enrichment "why" (role, pattern, layerFlow, criticality,
    // frequency and the inferredAt marker), nested exactly as the graph engine
    // parsed it. Absent when the row carries no enrichment; nothing is inferred
    // at read time.
    ...e.metadata?.enrichment ? { enrichment: e.metadata.enrichment } : {},
    ...e.metadata?.method === "regex" ? { extractionMethod: "regex" } : {},
    isCrossLanguage: e.isCrossLanguage === true,
    bridgeMechanism: e.bridge ?? e.bridgeMechanism ?? null,
    depth: e.depth,
    callSite: e.callSite ?? null,
    ...e.metadata?.callSiteStartIndex !== void 0 ? { callSiteStartIndex: e.metadata.callSiteStartIndex } : {},
    // Whether the edge is about the symbol that was asked for, or about one of
    // its members folded on by the owner cascade. `matchedMember` names the
    // member the stored row actually referenced, which is what makes the
    // documented superset reducible to the exact set.
    match: e.targetMatch ?? e.sourceMatch ?? null,
    matchedMember: e.matchedMember ?? null,
    // Why the target may claim this identity, from the stored row:
    // `symbol` = a stored declaration, `external`/`unresolved` = a name the
    // index could not attach. Never inferred here.
    targetBasis: e.targetBasis ?? null,
    // The stored brain_relationship row this edge traces to, so every claim is
    // auditable against the index.
    rowId: compactRowId(e.rowId)
  }));
  const callerEdges = edgesOf(result.callers, "caller");
  const calleeEdges = edgesOf(result.callees, "callee");
  const root = {
    id: result.root?.id,
    name: result.root?.name,
    symbolType: result.root?.symbolType ?? null,
    file: result.root?.file ?? null,
    line: result.root?.line ?? null,
    filePath: result.root?.filePath ?? null,
    // How many stored symbols this name resolved among. A name is not a unique
    // identifier, and when this is > 1 the graph below is about ONE of them.
    candidates: result.rootCandidates ?? 1,
    // WHICH step resolved the name: `containment` means the answer is about a
    // symbol whose name CONTAINS the one asked for, so the name was not itself
    // a symbol.
    match: result.rootMatch ?? null
  };
  const summary = {
    // ── GRPH-007 (SYS-010): WHICH SYMBOL THIS ANSWER IS ABOUT ─────────────
    //
    // Every count below describes ONE stored symbol. Measured on the
    // SampleApp index before this row: `{symbol:"dispose"}` answered
    // `totalCallers: 242` for one of **222** stored symbols named `dispose`,
    // with no field anywhere saying so — while `bb_impact` on the same index
    // published `nameMatches: 222` and `bb_doc` said "union of 199 indexed
    // symbols: their claims are not interchangeable".
    //
    // `rootMatch` uses `bb_impact`'s vocabulary (`requested`/`via`/
    // `nameMatches`) rather than inventing a second one: two tools answering
    // "which symbol did this name mean?" must answer in the same words. It
    // adds `picked` (which copy, so the answer is auditable and re-askable
    // with `file`) and `disambiguatedBy` (whether the request or the
    // ranking made the choice).
    //
    // `scope` names the aggregation rule, so "242" is never read as the
    // name's total. `crossCopy` gives the denominator across copies: the
    // number the answer was silently a fraction of. Neither unions the other
    // copies' edges into `callers`/`callees` — 222 unrelated `dispose`
    // methods are not one dependent set, and summing them would present a
    // symbol that does not exist.
    rootMatch: result.rootResolution ?? null,
    // RETURNED counts; `truncated`, `edgeLimit` and `callersIfUncapped` are
    // what tell a reader whether they hold the whole set.
    totalCallers: result.summary?.totalCallers ?? result.callers.length,
    totalCallees: result.summary?.totalCallees ?? result.callees.length,
    // What the walk actually reached, beside the cap it was allowed. A leaf
    // with no edges did not reach depth 3 just because 3 was permitted.
    maxDepthReached: result.summary?.maxDepthReached ?? null,
    maxDepth: result.summary?.maxDepth ?? null,
    // SYS-004/GRPH-001 — the engine computed this and the projection DROPPED
    // it, so a `maxDepth:1` answer could not say "the store goes deeper".
    // It is the property of the QUESTION, not of the answer's completeness:
    // nothing inside the requested scope was withheld, so it is published
    // beside `maxDepth`/`maxDepthReached` and never as `truncated`.
    // Measured on SampleApp: 54 callers at maxDepth:1 vs 195 at maxDepth:3,
    // both answering `truncated:false` with no way to tell which was capped.
    depthCapped: result.summary?.depthCapped === true,
    crossLanguageEdges: result.summary?.crossLanguageEdges ?? 0,
    // Rows removed by the noise policy and by the includeCrossLanguage request.
    // Filters, not bounds: they leave a number so an empty set beside a
    // non-zero count is read as a policy or a request, never as an empty store.
    noiseFiltered: result.summary?.noiseFiltered ?? { callers: 0, callees: 0 },
    // Rows that NAME this symbol but carry no source symbol, so no traversal
    // can show them in either direction. `null` = not counted, never zero.
    unattributed: result.summary?.unattributed ?? null,
    crossLanguageExcluded: result.summary?.crossLanguageExcluded ?? { callers: 0, callees: 0 },
    // A DECLARED BOUND bit only: a filter is a request and reports through
    // filterNarrowed/filterReason below, never here.
    truncated: result.summary?.truncated === true,
    truncationReason: result.summary?.truncationReason ?? null,
    truncationReasons: result.summary?.truncationReasons ?? [],
    filterNarrowed: result.summary?.filterNarrowed === true,
    filterReason: result.summary?.filterReason ?? null,
    // The per-query site limit and the whole-answer limit in force, and which
    // fired. A requested maxEdges below edgeLimit is honored, not raised.
    edgeLimit: result.summary?.edgeLimit ?? null,
    maxEdges: result.summary?.maxEdges ?? null,
    // The walk-time bound and whether it fired: the one bound whose result can
    // legitimately differ between two identical calls.
    timeBudgetMs: result.summary?.timeBudgetMs ?? null,
    timeBudgetExhausted: result.summary?.timeBudgetExhausted === true,
    totalEdgeLimitReached: result.summary?.totalEdgeLimitReached === true,
    cappedQueries: result.summary?.cappedQueries ?? 0,
    callersIfUncapped: result.summary?.callersIfUncapped ?? null,
    calleesIfUncapped: result.summary?.calleesIfUncapped ?? null,
    totalsAreLowerBounds: result.summary?.totalsAreLowerBounds === true,
    // DEPTH 0 only: how much of the answer is about the symbol that was asked
    // for, and how much the owner cascade folded in from its members. Edges at
    // depth >= 1 are about discovered symbols and are counted as `deeper*`, so
    // exact + cascaded + deeper is the edges returned for that direction.
    exactCallers: result.summary?.exactCallers ?? 0,
    cascadedCallers: result.summary?.cascadedCallers ?? 0,
    exactCallees: result.summary?.exactCallees ?? 0,
    cascadedCallees: result.summary?.cascadedCallees ?? 0,
    deeperCallers: result.summary?.deeperCallers ?? 0,
    deeperCallees: result.summary?.deeperCallees ?? 0,
    // The fan-out bound in force and whether it bit.
    callerBudget: result.summary?.callerBudget ?? 0,
    calleeBudget: result.summary?.calleeBudget ?? 0,
    callerBudgetExhausted: result.summary?.callerBudgetExhausted === true,
    calleeBudgetExhausted: result.summary?.calleeBudgetExhausted === true,
    // Rows present in BOTH lists: one relationship seen from two ends, so
    // totalCallers + totalCallees overstates distinct rows by exactly this.
    edgesInBothDirections: result.summary?.edgesInBothDirections ?? 0,
    // The composition of the returned edges, the order kinds survive a cap in,
    // and — through scope below — the kinds actually searched.
    edgesByType: result.summary?.edgesByType ?? {},
    edgeKindPriority: result.summary?.edgeKindPriority ?? [],
    dedupedAtToolLayer: result.summary?.dedupedAtToolLayer ?? { cascadeRepeatsCollapsed: 0, spellingVariantsCollapsed: 0 },
    scope: {
      direction: directionArg ?? "both",
      // The engine's RESOLVED list, not a copy of a default kept here.
      relationshipTypes: result.summary?.relationshipTypesUsed ?? [],
      includeCrossLanguage: crossLangArg !== false,
      // GRPH-007: WHOSE edges these are, and how much of the name they cover.
      // `aggregation` names the rule (`single-copy` = the picked root's own
      // edge sets; the copies are counted, never unioned), and
      // `ambiguousCrossCopies` says whether the name had more than one
      // stored symbol. A reader that sees `true` knows every total here is
      // one copy's before reading any of them.
      aggregation: result.summary?.scope?.aggregation ?? "single-copy",
      ambiguousCrossCopies: result.summary?.scope?.ambiguousCrossCopies === true
    },
    // The denominator: what the other copies hold, over the same kinds and
    // the same depth-0 rule. A COUNT, never a union.
    crossCopy: result.summary?.crossCopy ?? null
  };
  Object.assign(summary, {
    // ── W20: WHICH COUNT IS WHICH, DECLARED ─────────────────────────────
    //
    // `totalCallers` used to be `callerEdges.length` — the RETURNED edges after
    // dedup and pruning — while `exactCallers`/`cascadedCallers`/`deeperCallers`
    // came from the engine's emission loop. The contract in contracts.ts
    // promised `exact + cascaded + deeper === totalCallers` and the payload
    // broke it: bb_graph on UniversalSymbol returned totalCallers 117 beside
    // exactCallers 200 and deeperCallers 800.
    //
    // The engine now publishes the sum it actually counted, and it wins. The
    // returned-edge count keeps its own honest name, because it is a different
    // and also useful number: how many rows THIS answer carries.
    totalCallers: result.summary?.totalCallers ?? callerEdges.length,
    totalCallees: result.summary?.totalCallees ?? calleeEdges.length,
    returnedCallers: callerEdges.length,
    returnedCallees: calleeEdges.length,
    returnedEdges: callerEdges.length + calleeEdges.length,
    nodes: Object.keys(nodesById).length
  });
  const nodes = {};
  for (const edge of [...callerEdges, ...calleeEdges]) {
    for (const endpoint of [edge.from, edge.to]) {
      if (typeof endpoint === "string" && nodesById[endpoint] && !nodes[endpoint]) nodes[endpoint] = nodesById[endpoint];
    }
  }
  let freshness = null;
  let staleEdges = 0;
  try {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
    const files = /* @__PURE__ */ new Map();
    for (const node of Object.values(nodesById)) {
      const p = node.file;
      if (!p) continue;
      if (!files.has(p)) files.set(p, null);
    }
    const paths = [...files.keys()];
    if (paths.length > 0) {
      const rows = raw.prepare(
        // BOTH spellings are matched, because the graph engine's nodes carry the
        // RELATIVE path (`src/util.ts`) while `brain_file` keys `path` as an
        // ABSOLUTE one. Matching only `path` marked every touched file "missing"
        // — measured on a 2-file fixture: freshness said `missing: 2, staleRatio:
        // 1` for a freshly indexed project. A staleness block that says everything
        // is missing on a clean index is worse than no block: it trains the reader
        // to ignore it.
        `SELECT id, path, relative_path FROM brain_file WHERE project_id = ? AND (path IN (${paths.map(() => "?").join(",")}) OR relative_path IN (${paths.map(() => "?").join(",")}))`
      ).all(projectId, ...paths, ...paths);
      const idByPath = /* @__PURE__ */ new Map();
      for (const r of rows) {
        idByPath.set(r.path, r.id);
        idByPath.set(r.relative_path, r.id);
      }
      const fileRows = paths.map((p) => ({ fileId: idByPath.get(p) ?? null, filePath: p }));
      const detail = resolveRowsFreshnessDetailed(raw, projectId, fileRows);
      freshness = buildStalenessEnvelope(detail.summary, { kind: "dir" });
      const stalePaths = new Set(paths.filter((p) => {
        const id = idByPath.get(p);
        return id ? detail.statuses.get(id) !== "fresh" : true;
      }));
      const flag = (list) => {
        for (const e of list) {
          const toFile = (id) => id ? nodesById[id]?.file ?? null : null;
          const touched = [toFile(e.from), toFile(e.to)].filter(Boolean);
          e.stale = touched.length > 0 ? touched.some((f) => stalePaths.has(f)) : null;
          if (e.stale === true) staleEdges++;
        }
      };
      flag(callerEdges);
      flag(calleeEdges);
    }
  } catch {
    freshness = null;
  }
  ;
  summary.freshness = freshness;
  summary.staleEdges = staleEdges;
  return boundedResult(summary, { root, callers: callerEdges, callees: calleeEdges, nodes, provenance: result.provenance ?? null }, {
    onTruncate: (data) => {
      const kept = [...data.callers ?? [], ...data.callees ?? []];
      const keepIds = /* @__PURE__ */ new Set();
      for (const edge of kept) {
        if (typeof edge.from === "string") keepIds.add(edge.from);
        if (typeof edge.to === "string") keepIds.add(edge.to);
      }
      const pruned = {};
      for (const id of keepIds) if (data.nodes?.[id]) pruned[id] = data.nodes[id];
      const keptCallers = (data.callers ?? []).length;
      const keptCallees = (data.callees ?? []).length;
      return {
        data: { ...data, nodes: pruned },
        summary: {
          totalCallers: summary?.totalCallers ?? keptCallers,
          totalCallees: summary?.totalCallees ?? keptCallees,
          exactCallers: summary?.exactCallers,
          cascadedCallers: summary?.cascadedCallers,
          deeperCallers: summary?.deeperCallers,
          exactCallees: summary?.exactCallees,
          cascadedCallees: summary?.cascadedCallees,
          deeperCallees: summary?.deeperCallees,
          returnedCallers: keptCallers,
          returnedCallees: keptCallees,
          returnedEdges: keptCallers + keptCallees,
          nodes: Object.keys(pruned).length
        }
      };
    }
  });
};

// src/mcp/tools/bb_impact/handler.ts
var handler13 = async (args, { projectId, projectPath }) => {
  const symbol = String(args.symbol ?? "");
  if (!symbol) return textResult("bb_impact requires symbol", true);
  const relationshipTypes = Array.isArray(args.relationshipTypes) ? args.relationshipTypes.map((t) => String(t)) : void 0;
  const memberFile = typeof args.file === "string" && args.file.trim().length > 0 ? args.file : void 0;
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  try {
    const idByPath = /* @__PURE__ */ new Map();
    for (const f of raw.prepare("SELECT id, path, COALESCE(relative_path,'') AS rel FROM brain_file WHERE project_id = ?").all(projectId)) {
      idByPath.set(f.path, f.id);
      if (f.rel.length > 0) idByPath.set(f.rel, f.id);
    }
    const runPass = async () => {
      const impact2 = await computeImpact(raw, projectId, symbol, {}, memberFile, relationshipTypes ? { relationshipTypes } : {});
      const rows = [
        ...impact2.impact.map((d) => ({ fileId: idByPath.get(d.filePath || d.file) ?? null, filePath: d.filePath || d.file || null })),
        { fileId: idByPath.get(impact2.root.filePath || impact2.root.file) ?? null, filePath: impact2.root.filePath || impact2.root.file || null }
      ];
      return { impact: impact2, detail: resolveRowsFreshnessDetailed(raw, projectId, rows), rows };
    };
    const first = await runPass();
    const staleFiles = collectStaleFiles(raw, first.rows, first.detail.statuses);
    let autoRefreshText = "";
    let pass = first;
    if (staleFiles.length > 0) {
      const decision = await maybeAutoRefresh(projectId, projectPath, staleFiles, { perCallOptOut: args.refresh === false });
      autoRefreshText = autoRefreshLine(decision);
      if (decision.action === "refreshed") {
        pass = await runPass();
      }
    }
    const impact = pass.impact;
    const detail = pass.detail;
    const dependents = impact.impact;
    const rootRow = { fileId: idByPath.get(impact.root.filePath || impact.root.file) ?? null, filePath: impact.root.filePath || impact.root.file || null };
    for (let i = 0; i < dependents.length; i++) {
      const id = idByPath.get(dependents[i].filePath || dependents[i].file) ?? null;
      dependents[i].stale = id ? detail.statuses.get(id) !== "fresh" : null;
    }
    const rootStatus = rootRow.fileId ? detail.statuses.get(rootRow.fileId) ?? "missing" : null;
    const rootIsStale = rootStatus !== null && rootStatus !== "fresh";
    const { returnedCallers: engineCallerRows, ...traversalRest } = impact.traversal;
    const summary = {
      truncated: impact.truncated,
      truncationReason: impact.truncationReason,
      truncationReasons: impact.truncated && impact.truncationReason ? [impact.truncationReason] : [],
      symbol,
      shownCount: impact.shownCount,
      directCount: impact.directCount,
      totalCountIfKnown: impact.totalCountIfKnown,
      budget: {
        ...impact.budget,
        nodeBudgetMeans: "bounds the dependent NODES in data.impact[] \u2014 NOT the graph engine's caller rows (summary.traversal.engineCallerRows)"
      },
      traversal: { ...traversalRest, engineCallerRows },
      cascade: impact.cascade,
      // L5: the WHY behind an empty set. The component computes it; without this
      // line the handler's summary is a WHITELIST and the declaration died at the
      // boundary — measured: a detached-edge fixture returned an empty set with
      // `absenceDeclaration` present on the component result and ABSENT from the
      // payload. A declaration that no caller receives is not a declaration.
      absenceDeclaration: impact.absenceDeclaration,
      // L6: what the per-edge `confidence` number means, plus the size of this
      // answer's population in the class with the measured 96.9% error rate.
      // Same boundary trap as L5 above: the component computes it, and a
      // whitelist that does not forward it publishes nothing.
      confidenceCalibration: impact.confidenceCalibration,
      countVerification: impact.countVerification,
      // IMP-003: the scope this answer CANNOT see, published where the
      // bounds live rather than at the end of the payload.
      //
      // The same boundary trap as L5/L6 above, and this one bites hardest:
      // the component computes `crossCopy` and the summary is a WHITELIST, so
      // without this line the declaration dies at the boundary. Measured with
      // it absent: 691 multi-copy names answered with `declaresCrossCopy:
      // false`, 8,948 real dependents invisible, 60% of names losing more
      // than half their true dependents — and no field an agent could read.
      //
      // It sits immediately after `totalCountIfKnown` and before `budget`
      // because that is the order the reader's question goes: "how many are
      // there / how many of THOSE is this answer allowed to be about / what
      // bound cut it". A disclosure that arrives after the reader has already
      // quoted `directCount` is honest and useless.
      crossCopy: impact.crossCopy,
      // A one-line statement of the same fact for a caller that reads text
      // before it reads structure. `countsOneCopyOnly` is the boolean an
      // agent can BRANCH on; the sentence is what makes it legible.
      scope: {
        // The same vocabulary `bb_graph` publishes for the same fact.
        aggregation: "single-copy",
        ambiguousCrossCopies: impact.crossCopy !== null,
        pickedDependents: impact.crossCopy !== null ? impact.crossCopy.pickedDependents : impact.shownCount,
        dependentsOnOtherCopies: impact.crossCopy !== null ? impact.crossCopy.dependentsOnOtherCopies : 0
      },
      // IMP-012: `rule.noisePolicy` names a policy; this is its COUNT, so the
      // reader can tell "3 dependents exist" from "3 survived hiding 45".
      // A filter, not a bound — the rows are excluded by policy — so it is
      // published beside the counts rather than in `truncated`.
      noisePolicy: {
        policy: impact.rule.noisePolicy,
        filteredCallerRows: impact.traversal.noiseFilteredCallers,
        statement: impact.traversal.noiseFilteredCallers === null ? "the count of rows removed by the noise policy was NOT reported, so this answer cannot say whether any were removed \u2014 it is not zero" : impact.traversal.noiseFilteredCallers === 0 ? "no stored caller row was removed by the noise policy" : `${impact.traversal.noiseFilteredCallers} stored caller row(s) were removed because they live in a generated, vendored, fixture or build path, or carry a generated name. They are excluded by POLICY, not absent: an empty set here does not mean nothing references this symbol, and a small set does not mean these are all.`
      },
      // The same fact as a SENTENCE, in the summary, above the row list.
      //
      // This answer is JSON, so there is no prose channel to fall back on —
      // which is exactly why the declaration has to be one of the summary's
      // own top-level fields rather than a note attached to a row. An agent
      // that quotes `directCount` reads this field in the same object, and it
      // is phrased as the sentence the tool would have said: "this counts N
      // dependents of ONE of M symbols named X; K others depend on the other
      // copies". `null` for a unique name, so the field's presence is itself
      // the signal and it never cries wolf.
      scopeStatement: impact.crossCopy === null ? null : `this counts ${impact.crossCopy.pickedDependents} dependent(s) of ONE of ${impact.crossCopy.nameMatches} symbols named "${symbol}" (${impact.root.file}:${impact.root.line}); ${impact.crossCopy.dependentsOnOtherCopies} other stored row(s) depend on the OTHER copies and are NOT in this answer \u2014 the copies are separate declarations and their dependents are not interchangeable. Re-ask with \`file\` to name another copy.`,
      reproducible: impact.reproducible,
      freshness: buildStalenessEnvelope(detail.summary, { kind: "dir" })
    };
    const data = {
      root: impact.root,
      rootStale: rootIsStale ? rootStatus : false,
      rootMatch: impact.rootMatch,
      resolution: impact.resolution,
      rule: impact.rule,
      ...autoRefreshText ? { autoRefresh: autoRefreshText } : {},
      impact: dependents.map(({ tracedId: _internal, ...declared }) => declared)
    };
    return boundedResult(summary, data);
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : String(error);
    const message = rawMessage.startsWith("bb/impact:") ? rawMessage.slice("bb/impact:".length).trimStart() : rawMessage;
    return textResult(`bb_impact: ${message}`, true);
  }
};

// src/mcp/tools/bb_cross_language/handler.ts
function refusal(message) {
  return textResult(`bb_cross_language: ${message}`, true);
}
function boundaryGapDeclaration(raw, projectId, symbol) {
  try {
    const symbolGap = symbolBoundaryGap(raw, projectId, symbol);
    const unmechanised = symbolGap ? symbolGap.unmechanisedBoundaryEdges : null;
    const flaggedConflictRow = raw.prepare(
      `SELECT COUNT(*) AS c
           FROM brain_relationship r
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_file sf   ON sf.id = ss.file_id
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file tf   ON tf.id = ts.file_id
          WHERE r.project_id = ?
            AND r.is_cross_language = 1
            AND sf.language IS NOT NULL AND tf.language IS NOT NULL
            AND ${LANGUAGE_FAMILY_EXPR("sf")} <> ${LANGUAGE_FAMILY_EXPR("tf")}`
    ).get(projectId);
    const flaggedConflicts = Number(flaggedConflictRow?.c ?? 0);
    const phase = readCrossLanguagePhaseOutcome(raw, projectId);
    const totalConflicts = phase?.languageConflicts ?? null;
    const projectBoundary = totalConflicts === null ? null : Math.max(0, totalConflicts - flaggedConflicts);
    const projectBoundarySource = totalConflicts === null ? "unrecorded: this store's phase record predates the language-conflict census, so the project-wide denominator is NOT established for this call (re-deriving it costs a project-wide scan of the relationship table, measured 12.6-26.4 s, which this read will not spend on a per-symbol question)." : `phase record (last_cross_language_phase): ${totalConflicts} family-conflicting edge(s) project-wide, minus ${flaggedConflicts} that carry a recorded bridge mechanism = ${projectBoundary} unflagged.`;
    if (unmechanised === null) {
      return {
        unmechanisedBoundaryEdges: null,
        projectBoundaryEdges: projectBoundary,
        projectBoundarySource,
        note: `the unmechanised boundary population could not be measured for this call, so "no facts" is NOT established as "no boundary edges".`
      };
    }
    if (unmechanised === 0) {
      return {
        unmechanisedBoundaryEdges: 0,
        projectBoundaryEdges: projectBoundary,
        projectBoundarySource,
        note: projectBoundary !== null && projectBoundary > 0 ? `none of the ${projectBoundary} unflagged file-language boundary edge(s) in this project touch '${symbol}' \u2014 so the empty result here is about this symbol, not about a phase that never ran.` : null
      };
    }
    return {
      unmechanisedBoundaryEdges: unmechanised,
      projectBoundaryEdges: projectBoundary,
      projectBoundarySource,
      note: `${unmechanised} stored edge(s) touching '${symbol}' cross a FILE-LANGUAGE-FAMILY boundary but carry no recorded bridge mechanism, so they are NOT in this answer and are not facts` + (projectBoundary === null ? ` (the project-wide denominator is not established for this store; see projectBoundarySource).` : ` (${projectBoundary} such edge(s) project-wide).`) + ` The cross-language column only records a mechanism that a stored record names (import-path / include-chain / ffi / subprocess / http-contract / generated-code); a bare-name binding across languages is a spelling collision, not a bridge, and is deliberately not marked. Treat this count as the size of the UNEXPLAINED boundary population, not as missing evidence you can rely on.`
    };
  } catch {
    return null;
  }
}
var handler14 = async (args, { projectId }) => {
  const symbolArgument = args.symbol;
  if (typeof symbolArgument !== "string" || symbolArgument.trim() === "") {
    return refusal("requires a non-empty symbol name");
  }
  const symbol = symbolArgument.trim();
  const limitArgument = args.limit;
  const limit = limitArgument === void 0 || limitArgument === null ? CROSS_LANGUAGE_DEFAULT_LIMIT : limitArgument;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > CROSS_LANGUAGE_MAX_LIMIT) {
    return refusal(`limit must be a whole number between 1 and ${CROSS_LANGUAGE_MAX_LIMIT}`);
  }
  const raw = await BrainDatabase.getRawInstance(projectId);
  const resolution = resolveCrossLanguageName(raw, projectId, symbol);
  if (resolution === null) {
    return textResult(
      `bb_cross_language: symbol '${symbol}' not found \u2014 declared error, not an empty set. Accepted name forms, each tried in this order: the stored bare name (exact), the same spelling in any case, a stored qualified name ('Owner.member' or 'module.Symbol'), 'Owner.member' resolved through a stored ownership edge, and finally a containment match on the stored name. A name that misses all five is absent.`,
      true
    );
  }
  const symbolName = resolution.resolved;
  const resolutionFields = {
    resolvedName: symbolName,
    resolution: {
      match: resolution.match,
      approximate: resolution.approximate,
      candidates: resolution.candidates,
      ...resolution.otherNames.length > 0 ? { otherNames: resolution.otherNames } : {}
    }
  };
  const answerName = symbolName === symbol ? `'${symbol}'` : `'${symbolName}' (asked as '${symbol}')`;
  const result = storedCrossLanguageFactsByName(raw, projectId, symbolName);
  const totalFacts = result.facts.length + result.memberFacts.length;
  const ownShown = result.facts.slice(0, limit);
  const remaining = Math.max(0, limit - ownShown.length);
  const memberShown = result.memberFacts.slice(0, remaining);
  const shownCount = ownShown.length + memberShown.length;
  const shownFacts = [...ownShown, ...memberShown];
  const pairCount = new Set(shownFacts.map((f) => f.pair)).size;
  const signatureCount = new Set(shownFacts.map((f) => `${f.pair}|${f.direction}|${f.bridge}|${f.tier}`)).size;
  const language = result.languages.length === 1 ? result.languages[0] : null;
  const declaredAbsent = result.storedRowCount === 0;
  const phase = readCrossLanguagePhaseOutcome(raw, projectId);
  const storeFlagged = Number(
    raw.prepare("SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1").get(projectId)?.n ?? 0
  );
  const storeWriteRow = raw.prepare("SELECT MAX(time_updated) AS t FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1").get(projectId);
  const observedStoreWriteAt = typeof storeWriteRow?.t === "number" ? storeWriteRow.t : null;
  const availability = phase === null ? {
    status: "unrecorded",
    reason: "no cross-language phase outcome has been recorded for this project",
    at: null,
    flaggedEdges: storeFlagged,
    phaseRecordFlaggedEdges: null
  } : {
    status: phase.outcome,
    reason: phase.reason,
    at: phase.at,
    flaggedEdges: storeFlagged,
    phaseRecordFlaggedEdges: phase.totalFlagged
  };
  const phaseDisagrees = availability.phaseRecordFlaggedEdges !== null && availability.phaseRecordFlaggedEdges !== storeFlagged;
  const absenceIsUninterpretable = availability.status === "failed" || availability.status === "skipped" || availability.status === "unrecorded";
  const boundaryGap = boundaryGapDeclaration(raw, projectId, symbolName);
  return textResult(JSON.stringify({
    symbol,
    // XLNG-002: the spelling the fact list is about, and the ladder rung that
    // produced it. `symbol` above is what was asked; these say what was answered.
    ...resolutionFields,
    language,
    languages: result.languages,
    copies: result.copies,
    copyCount: result.copyCount,
    copiesTruncated: result.copiesTruncated,
    copiesCap: result.copiesCap,
    copiesNote: result.copiesTruncated ? `copies is the first ${result.copies.length} of ${result.copyCount} indexed symbols named ${answerName} (cap ${result.copiesCap}); the EDGES are unaffected, because every copy holding a cross-language row is reported in facts regardless of where it sits in that list` : null,
    ambiguous: result.ambiguous,
    ambiguityNote: result.ambiguous ? `${result.copyCount} indexed symbols are named ${answerName} across ${new Set(result.copies.map((c) => c.file)).size} file(s); the facts below are the union over all of them, and every fact names the copy it came from` : null,
    // Rows on the copies themselves.
    facts: ownShown,
    ownFactCount: ownShown.length,
    ownFactsTruncated: result.facts.length > ownShown.length,
    // Rows on the MEMBERS of the copies. A member fact's `self` is the member the
    // stored row names, `owner` is the copy of the asked name it was attributed
    // through, and `pair` is exactly `self.language → other.language`. These are the
    // MEMBER's edges, never the owner's, which is why they are a separate section.
    memberFacts: memberShown,
    memberFactCount: memberShown.length,
    memberFactsTruncated: result.memberFacts.length > memberShown.length,
    memberCount: result.memberCount,
    memberNote: result.memberCount > 0 ? `${result.memberCount} member symbol(s) of ${answerName} hold cross-language rows of their own. They are reported under memberFacts, marked match "owner-cascade" with matchedMember naming the member and owner naming the copy it was attributed through \u2014 they are the MEMBER's edges, not ${answerName}s. bb_graph's cascaded count for the same symbol is larger, because its cascade is a lexical id-prefix range rather than the store's owner_symbol_id; both are declared rather than reconciled.` : null,
    factCount: shownCount,
    pairCount,
    signatureCount,
    storedRowCount: result.storedRowCount,
    unpairableRowCount: result.unpairableRowCount,
    // The two exclusions the engine applies. They were COMPUTED but never surfaced,
    // so a symbol with 722 stored rows answered factCount 0 with no field explaining
    // why — the caller had no way to tell "this symbol is unconnected" from "the
    // surface dropped the rows". Declared, so the emptiness is accountable.
    nameOnlyCandidateCount: result.nameOnlyCandidateCount,
    excludedAssetRowCount: result.excludedAssetRowCount,
    collapsedRowCount: result.collapsedRowCount,
    limit,
    truncated: totalFacts > shownCount,
    truncationReason: totalFacts > shownCount ? `declared limit of ${limit} facts; ${totalFacts} facts exist for this name (${result.facts.length} on the symbol itself, ${result.memberFacts.length} on its members)` : null,
    totalCountIfKnown: totalFacts,
    declaredAbsent,
    // I7: what the WRITER of these columns says about its own last run. A
    // `flaggedEdges: 0` beside `status: "ok"` means "computed, none exist"; the
    // same zero beside `status: "failed"` means "could not compute".
    availability: {
      status: availability.status,
      reason: availability.reason,
      at: availability.at,
      /** Cross-language rows the STORE holds for this project — the reconciled
       *  count, not the phase record's memory of it (XLNG-005). */
      projectFlaggedEdges: availability.flaggedEdges,
      /** What the phase RECORD claims it flagged, kept beside the store's count so
       *  a disagreement is visible instead of being silently resolved in favour of
       *  one of them. Null when no phase outcome is recorded. */
      phaseRecordFlaggedEdges: availability.phaseRecordFlaggedEdges,
      /** True when the phase record and the store disagree. */
      phaseRecordDisagrees: phaseDisagrees,
      reconciliation: phaseDisagrees ? `the phase record claims ${availability.phaseRecordFlaggedEdges} flagged edge(s) but the store holds ${availability.flaggedEdges}; projectFlaggedEdges reports the STORE, because that is what the facts above are drawn from. The phase record describes an earlier or different run.` : `projectFlaggedEdges is the store's own count (${availability.flaggedEdges}), which agrees with the phase record.`,
      /** True when `declaredAbsent` cannot be read as "none exist". */
      absenceUninterpretable: absenceIsUninterpretable
    },
    // XLNG-006: the consistency of THIS read, declared rather than assumed.
    consistency: {
      readTransaction: "single connection, no write of this tool's own between the counts",
      observedStoreWriteAt,
      note: observedStoreWriteAt === null ? "no flagged rows are stored, so there is no write moment to report" : `the counts describe the store as of its last write to a flagged row (${new Date(observedStoreWriteAt).toISOString()}); a concurrent indexer may have changed it since, and re-asking is how to see the newer state.`
    },
    // L7: the language-boundary population this answer CANNOT contain. Null only
    // when the probe could not run, which is "not established" rather than zero.
    unmechanisedBoundaryEdges: boundaryGap ? boundaryGap.unmechanisedBoundaryEdges : null,
    projectBoundaryEdges: boundaryGap ? boundaryGap.projectBoundaryEdges : null,
    /** Where the project-wide denominator came from, so a null cannot be read as
     *  "measured zero". XLNG-012: it is the phase record's census, not a
     *  per-call project-wide scan. */
    projectBoundarySource: boundaryGap ? boundaryGap.projectBoundarySource : null,
    boundaryGapNote: boundaryGap ? boundaryGap.note : `the unmechanised boundary population could not be measured for this call, so "no facts" is NOT established as "no boundary edges"`,
    deeperDescendantRowCount: result.deeperDescendantRowCount,
    deeperDescendantNote: result.deeperDescendantRowCount > 0 ? `${result.deeperDescendantRowCount} stored cross-language row(s) sit on descendants of ${answerName} at depth 2 or deeper (either direction). They are NOT cascaded into the facts above \u2014 they are the descendants' edges, not ${answerName}s \u2014 and bb_graph reports none of them either, so both doors are silent about them. Ask about the member directly to see them.` : null,
    // No stored row on the copies or their direct members: absence for this project.
    //
    // The wording depends on whether the phase that WRITES such rows could run.
    // "No stored cross-language rows" is a fact about an index; "the phase that
    // writes them did not run" is a fact about the instrument. Reporting the
    // first when the second is true is the defect, so the note says which one it
    // is and the availability block carries the machine-readable form.
    absenceNote: declaredAbsent ? availability.status === "failed" ? `NO CROSS-LANGUAGE EVIDENCE FOR THIS PROJECT IS AVAILABLE: ${availability.reason ?? "the cross-language phase failed"}. The empty result is NOT a claim that none exist \u2014 the phase that derives cross-language facts did not complete, so absence is UNKNOWN, not declared. Reindex (or bb index --post) to recompute.` : availability.status === "unrecorded" ? `NO CROSS-LANGUAGE PHASE OUTCOME IS RECORDED for this project, so the empty result is UNVERIFIED: it may mean no stored cross-language rows exist, or that no run has ever derived them. Reindex to record the phase outcome.${result.deeperDescendantRowCount > 0 ? ` (${result.deeperDescendantRowCount} row(s) do sit on descendants at depth 2 or deeper.)` : ""}` : availability.status === "skipped" ? `the last derived pass SKIPPED cross-language evidence (${availability.reason ?? "no reason recorded"}), so this empty result describes an earlier run and is UNVERIFIED.` : result.deeperDescendantRowCount > 0 ? `no stored cross-language rows anywhere in THIS PROJECT's index for ${answerName} or for any of its DIRECT members \u2014 but ${result.deeperDescendantRowCount} row(s) sit on descendants at depth 2 or deeper (deeperDescendantRowCount), which are the descendants' edges and are deliberately not cascaded. Absence at this level declared, never guessed; this is not the same as the symbol being unconnected.` : `no stored cross-language rows anywhere in THIS PROJECT's index for ${answerName}, for any of its members, or on any deeper descendant \u2014 absence declared, never guessed (the cross-language phase ran and recorded its outcome).` : null,
    // A stored row exists but none of them were emitted. The previous note claimed
    // the rows "cannot name a language pair" while reporting unpairableRowCount 0 in
    // the same payload — it named the wrong cause and contradicted its own counts.
    // The three exclusions are now reported separately, and the note describes
    // whichever actually fired.
    pairlessRowNote: !declaredAbsent && shownCount === 0 ? (() => {
      const reasons = [];
      if (result.unpairableRowCount > 0) {
        reasons.push(`${result.unpairableRowCount} cannot name a language pair (an endpoint file with no detected language, or two endpoint languages that are equal) \u2014 see unpairableRowCount`);
      }
      if (result.nameOnlyCandidateCount > 0) {
        reasons.push(`${result.nameOnlyCandidateCount} are name-only bindings with no stored call site \u2014 a spelling collision, not a resolved edge (nameOnlyCandidateCount)`);
      }
      if (result.excludedAssetRowCount > 0) {
        reasons.push(`${result.excludedAssetRowCount} point into a minified or vendor asset (excludedAssetRowCount)`);
      }
      return reasons.length > 0 ? `${result.storedRowCount} stored cross-language row(s) matched this name, and none could be reported as a fact: ${reasons.join("; ")}. The rows exist; each exclusion is counted in its own field.` : `${result.storedRowCount} stored cross-language row(s) matched this name but none were emitted as facts. The rows exist; see the counts alongside this note.`;
    })() : null,
    // ── THE MACHINE-READABLE ABSENCE DECLARATION (XLNG-013) ──────────────────
    //
    // `declaredAbsent` is a boolean and `absenceNote` is prose. Neither is something
    // a caller can branch on: this tool answered `facts: []` with NO `absence` field
    // at all, while `bb_impact` publishes `absenceDeclaration {declaredAbsent,
    // reason, detail}` and `bb_annotations` publishes a declared-absence shape. The
    // registry description for this tool promises "declared absent when none", so a
    // consumer that looked for a machine-readable cause found nothing and had to
    // infer it from an empty array — the exact conflation `bb_annotations` was fixed
    // for.
    //
    // `reason` names WHICH empty this is, because they are different facts:
    //   no-stored-rows            the store was searched and holds no row (measured)
    //   excluded-by-row-filters   rows DO exist, none could be emitted as a fact
    //   phase-failed              the phase that WRITES such rows failed → unknown
    //   phase-unrecorded          no phase outcome was ever recorded → unverified
    //   phase-skipped             the last derived pass skipped the phase → stale
    //   probe-failed              the store could not be queried at all → unknown
    //
    // `absence` is ALWAYS present (never omitted) when nothing was emitted, so
    // "declared absent" is a property of the payload rather than of its wording.
    absence: shownCount > 0 ? null : (() => {
      if (availability.status === "failed") {
        return {
          declaredAbsent: false,
          reason: "phase-failed",
          detail: `the cross-language phase that derives these rows failed (${availability.reason ?? "no reason recorded"}), so an empty fact list is NOT a measurement that no bridge exists. Reindex (or bb index --post) and ask again.`,
          storeSearched: true,
          rowsFound: result.storedRowCount
        };
      }
      if (!declaredAbsent) {
        const causes = [];
        if (result.unpairableRowCount > 0) causes.push(`${result.unpairableRowCount} unpairable (unpairableRowCount)`);
        if (result.nameOnlyCandidateCount > 0) causes.push(`${result.nameOnlyCandidateCount} name-only candidates with no call site (nameOnlyCandidateCount)`);
        if (result.excludedAssetRowCount > 0) causes.push(`${result.excludedAssetRowCount} pointing into a minified/vendor asset (excludedAssetRowCount)`);
        return { declaredAbsent: false, reason: "excluded-by-row-filters", detail: `${result.storedRowCount} stored cross-language row(s) name ${answerName}, and none could be emitted as a fact: ${causes.join("; ") || "see the row counters"}. The rows exist; they are excluded by the rules named, not missing.`, storeSearched: true, rowsFound: result.storedRowCount };
      }
      const caveat = availability.status === "unrecorded" ? "No cross-language phase outcome is recorded for this project, so while the store genuinely holds no row for this name, whether a run has ever derived such rows here is UNVERIFIED. `availability.status` carries that separately." : availability.status === "skipped" ? `The last derived pass SKIPPED cross-language evidence (${availability.reason ?? "no reason recorded"}), so this empty list describes an earlier run.` : null;
      return {
        declaredAbsent: true,
        reason: "no-stored-rows",
        detail: `the store was searched for ${answerName}, for every indexed copy of it and for each copy's direct members, and holds no cross-language row: absence is a measurement here, not a guess.${result.deeperDescendantRowCount > 0 ? ` ${result.deeperDescendantRowCount} row(s) do sit on descendants at depth 2 or deeper and are deliberately not cascaded (deeperDescendantRowCount).` : ""}`,
        caveat,
        storeSearched: true,
        rowsFound: 0
      };
    })(),
    // The symbol is silent and its members are not. A caller reading only
    // declaredAbsent would otherwise assume the symbol itself is the connected one.
    silentItselfButNotItsMembers: ownShown.length === 0 && memberShown.length > 0
  }, null, 2));
};

// src/brain/annotation-store.ts
import { createHash as createHash2 } from "crypto";
function encodeLocation(location) {
  return [location.projectId, location.symbol, location.path ?? "", location.authorClass].map((field) => `${Buffer.byteLength(field, "utf8")}:${field}`).join("");
}
function annotationId(location) {
  return `bbann-${createHash2("sha256").update(encodeLocation(location)).digest("hex")}`;
}
function annotationReachability(raw, projectId, name) {
  const asName = raw.prepare("SELECT DISTINCT name FROM brain_symbol WHERE project_id = ? AND name = ?").all(projectId, name);
  const asQualified = raw.prepare("SELECT DISTINCT qualified_name FROM brain_symbol WHERE project_id = ? AND qualified_name = ?").all(projectId, name);
  const matchedNames = [];
  const matchedAs = [];
  if (asName.length > 0) {
    matchedAs.push("name");
    matchedNames.push(...asName.map((r) => r.name));
  }
  if (asQualified.length > 0) {
    matchedAs.push("qualifiedName");
    matchedNames.push(...asQualified.map((r) => r.qualified_name));
  }
  const both = matchedAs.length === 2;
  const statement = matchedAs.length === 0 ? `no indexed symbol carries the name '${name}' as either a name or a qualified name, so NO editor surface will show this note \u2014 it is stored and readable through bb_annotations only. Re-index the project, or annotate a name the index publishes.` : both ? `'${name}' matches ${asName.length} indexed symbol name(s) and ${asQualified.length} qualified name(s), so this note renders in the editor hover section and graph badge.` : matchedAs[0] === "name" ? `'${name}' matches ${asName.length} indexed symbol name(s), so this note renders in the editor hover section and graph badge.` : `'${name}' matches ${asQualified.length} indexed qualified name(s) and no plain name, so this note renders for a symbol that carries it as a qualified name.`;
  return { surfaced: matchedAs.length > 0, matchedAs, matchedNames: [...new Set(matchedNames)], statement };
}
function canonicalFilePath(raw, projectId, given) {
  if (given === null) return { path: "", matched: false };
  const direct = raw.prepare("SELECT relative_path FROM brain_file WHERE project_id = ? AND (relative_path = ? OR path = ?) LIMIT 1").get(projectId, given, given);
  if (direct) return { path: direct.relative_path, matched: true };
  if (given.startsWith("./")) {
    const stripped = raw.prepare("SELECT relative_path FROM brain_file WHERE project_id = ? AND (relative_path = ? OR path = ?) LIMIT 1").get(projectId, given.slice(2), given);
    if (stripped) return { path: stripped.relative_path, matched: true };
  }
  return { path: given, matched: false };
}

// src/mcp/tools/bb_annotate/handler.ts
var MAX_BODY_CHARS = 2e3;
var MAX_TOOL_IDENTITY_CHARS = 200;
var MAX_SYMBOL_CHARS = 500;
var MAX_PATH_CHARS = 1024;
function codePointLength(text) {
  return [...text].length;
}
function hasControlCharacter(text) {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}
function fileDeclaresSymbol(raw, projectId, relativePath, name) {
  const row = raw.prepare(
    "SELECT COUNT(*) AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND f.project_id = ? AND f.relative_path = ? AND (s.name = ? OR s.qualified_name = ?)"
  ).get(projectId, projectId, relativePath, name, name);
  return (row?.n ?? 0) > 0;
}
var handler15 = async (args, { projectId }) => {
  const symbol = String(args.symbol ?? "").trim();
  const body = String(args.body ?? "");
  const givenPath = args.path === void 0 || args.path === null || String(args.path).trim() === "" ? null : String(args.path).trim();
  const toolIdentity = String(args.toolIdentity ?? "bb_annotate(mcp)");
  if (!symbol) return textResult("bb_annotate requires symbol", true);
  if (!body.trim()) return textResult("bb_annotate requires a non-empty body \u2014 an empty note is a refusal, not a silent no-op", true);
  const bodyChars = codePointLength(body);
  if (bodyChars > MAX_BODY_CHARS) {
    return textResult(`bb_annotate: body exceeds the declared limit of ${MAX_BODY_CHARS} chars (got ${bodyChars}) \u2014 declared refusal, not silent truncation`, true);
  }
  const symbolChars = codePointLength(symbol);
  if (symbolChars > MAX_SYMBOL_CHARS) {
    return textResult(`bb_annotate: symbol exceeds the declared limit of ${MAX_SYMBOL_CHARS} chars (got ${symbolChars}) \u2014 declared refusal, not silent truncation`, true);
  }
  if (givenPath !== null) {
    const pathChars = codePointLength(givenPath);
    if (pathChars > MAX_PATH_CHARS) {
      return textResult(`bb_annotate: path exceeds the declared limit of ${MAX_PATH_CHARS} chars (got ${pathChars}) \u2014 declared refusal, not silent truncation`, true);
    }
  }
  const identityChars = codePointLength(toolIdentity);
  if (identityChars > MAX_TOOL_IDENTITY_CHARS) {
    return textResult(`bb_annotate: toolIdentity exceeds the declared limit of ${MAX_TOOL_IDENTITY_CHARS} chars (got ${identityChars}) \u2014 declared refusal`, true);
  }
  for (const [field, value] of [["symbol", symbol], ["path", givenPath], ["toolIdentity", toolIdentity]]) {
    if (value !== null && hasControlCharacter(value)) {
      return textResult(`bb_annotate: ${field} must not contain control characters or line breaks \u2014 it is a name, not a document (declared refusal)`, true);
    }
  }
  const now = Date.now();
  const raw = await BrainDatabase.getRawInstance(projectId);
  const canonical = canonicalFilePath(raw, projectId, givenPath);
  const annotationPath = givenPath === null ? null : canonical.path;
  const reach = annotationReachability(raw, projectId, symbol);
  const pathKnown = givenPath === null || canonical.matched;
  const fileMatched = givenPath === null ? null : canonical.matched ? fileDeclaresSymbol(raw, projectId, canonical.path, symbol) : false;
  const editorSurfaced = reach.surfaced && pathKnown && (fileMatched === null || fileMatched);
  const statement = !reach.surfaced ? reach.statement : givenPath !== null && !canonical.matched ? `'${symbol}' matches ${reach.matchedNames.length} indexed symbol name(s), but no indexed file matches the path '${givenPath}', so NO editor surface will show this note: the hover scopes notes to the file under the cursor. It is stored under that spelling and readable through bb_annotations.` : fileMatched === false ? `'${symbol}' matches ${reach.matchedNames.length} indexed symbol name(s), but none of them is declared in the indexed file '${canonical.path}', so NO editor surface will show this note: the hover and graph badge select notes by the file under the cursor. It is stored under that spelling and readable through bb_annotations.` : reach.statement;
  const id = annotationId({ projectId, symbol, path: annotationPath, authorClass: "agent" });
  const prior = raw.prepare(
    "SELECT author_class, tool_identity, body, time_created, time_updated FROM brain_annotation WHERE project_id = ? AND symbol_name = ? AND author_class = 'agent' AND COALESCE(symbol_path, '') = COALESCE(?, '')"
  ).get(projectId, symbol, annotationPath);
  const identityChanged = prior != null && prior.tool_identity !== toolIdentity;
  const isReplacement = prior != null && (prior.body !== body || identityChanged);
  raw.prepare(
    `INSERT INTO brain_annotation (id, project_id, symbol_name, symbol_path, author_class, tool_identity, body, time_created, time_updated)
       VALUES (?, ?, ?, ?, 'agent', ?, ?, ?, ?)
       ON CONFLICT(project_id, symbol_name, author_class, COALESCE(symbol_path, '')) DO UPDATE
         SET body = excluded.body, tool_identity = excluded.tool_identity, time_updated = excluded.time_updated`
  ).run(id, projectId, symbol, annotationPath, toolIdentity, body, now, now);
  const updated = raw.prepare(
    "SELECT id, symbol_name, symbol_path, author_class, tool_identity, body, time_created, time_updated FROM brain_annotation WHERE project_id = ? AND symbol_name = ? AND author_class = 'agent' AND COALESCE(symbol_path, '') = COALESCE(?, '')"
  ).get(projectId, symbol, annotationPath);
  return textResult(
    JSON.stringify(
      {
        stored: true,
        annotation: updated,
        provenance: "author_class is enforced 'agent' for tool writes \u2014 recorded, not claimed. tool_identity is the caller's own label: recorded verbatim, never verified.",
        ...isReplacement ? {
          replaced: {
            authorClass: prior.author_class,
            toolIdentity: prior.tool_identity,
            previousBody: prior.body,
            previousCreatedAt: prior.time_created,
            previousUpdatedAt: prior.time_updated,
            identityChanged,
            note: identityChanged ? `this location already held a note written by '${prior.tool_identity}'; '${toolIdentity}' has now written it. The previous author's attribution has been replaced \u2014 read it above and merge if both matter, because only one note is kept per location by design.` : `this location already held a note written by '${prior.tool_identity}'; it has been replaced. Read it above and merge if both matter \u2014 only one note is kept per location by design.`
          }
        } : {},
        surfacing: {
          editor: editorSurfaced,
          nameMatched: reach.surfaced,
          pathMatched: pathKnown,
          fileMatched,
          matchedAs: reach.matchedAs,
          matchedNames: reach.matchedNames,
          statement,
          ...givenPath === null ? { pathNote: "no path given \u2014 a NAME-level note, shown for the symbol wherever it appears" } : canonical.matched ? { pathNote: `path resolved to the indexed spelling '${canonical.path}'` } : { pathWarning: `no indexed file matches '${givenPath}', so no editor surface will scope this note to a file; it is stored under that spelling and readable through bb_annotations` }
        }
      },
      null,
      2
    )
  );
};

// src/mcp/tools/bb_annotations/handler.ts
var DEFAULT_LIMIT2 = 50;
var MAX_LIMIT2 = 200;
function resolveAnnotationNames(raw, projectId, symbol) {
  const rows = raw.prepare(
    `SELECT name AS n FROM brain_symbol WHERE project_id = ? AND (name = ? OR qualified_name = ?)
     UNION
     SELECT qualified_name AS n FROM brain_symbol WHERE project_id = ? AND (name = ? OR qualified_name = ?) AND qualified_name IS NOT NULL`
  ).all(projectId, symbol, symbol, projectId, symbol, symbol);
  const names = [...new Set(rows.map((row) => row.n).filter((name) => typeof name === "string" && name.length > 0))];
  return names.length > 0 ? { names, indexed: true } : { names: [symbol], indexed: false };
}
function truncationReason(limit, totalCountIfKnown) {
  const next = limit >= MAX_LIMIT2 ? `the limit is already the declared cap (${MAX_LIMIT2}), so narrow the filter (symbol or path) to read the rest` : `raise limit (max ${MAX_LIMIT2}) or narrow the filter`;
  return `limit ${limit} reached; ${totalCountIfKnown} annotations match this query \u2014 ${next}.`;
}
function absenceResult(shape) {
  const annotations = [];
  const totalCountIfKnown = 0;
  const truncated = totalCountIfKnown > annotations.length;
  return textResult(JSON.stringify({
    symbol: shape.symbol,
    path: shape.path,
    pathResolved: shape.pathResolved,
    includeNameLevel: shape.includeNameLevel,
    nameLevelIncluded: shape.nameLevelIncluded,
    storeAbsent: shape.storeAbsent,
    symbolIndexed: null,
    annotations,
    count: annotations.length,
    totalCountIfKnown,
    truncated,
    truncationReason: truncated ? truncationReason(0, totalCountIfKnown) : null,
    declaredAbsent: annotations.length === 0,
    absenceNote: shape.absenceNote
  }, null, 2));
}
var handler16 = async (args, { projectId }) => {
  const symbol = args.symbol === void 0 || args.symbol === null || String(args.symbol).trim() === "" ? null : String(args.symbol).trim();
  const givenPath = args.path === void 0 || args.path === null || String(args.path).trim() === "" ? null : String(args.path).trim();
  const includeNameLevel = args.includeNameLevel === true;
  const limitRaw = args.limit === void 0 || args.limit === null ? DEFAULT_LIMIT2 : Number(args.limit);
  if (!Number.isFinite(limitRaw) || limitRaw < 1 || limitRaw > MAX_LIMIT2) return textResult(`bb_annotations: limit must be a number between 1 and ${MAX_LIMIT2}`, true);
  const limit = Math.floor(limitRaw);
  const nameLevelIncluded = symbol !== null || includeNameLevel;
  const label = symbol !== null && givenPath !== null ? `'${symbol}' in '${givenPath}'` : symbol !== null ? `'${symbol}'` : givenPath !== null ? `'${givenPath}'` : null;
  let raw;
  try {
    raw = await BrainDatabase.getRawInstance(projectId, { readonly: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const storeMissing = message.startsWith("no index found for project") || message.startsWith("index not initialised for project");
    if (!storeMissing) throw error;
    return absenceResult({
      symbol,
      path: givenPath,
      // There is no index to resolve the path against, so the honest answer is
      // "not checked", never "resolved" and never "unknown".
      pathResolved: givenPath === null ? null : null,
      includeNameLevel,
      nameLevelIncluded,
      storeAbsent: true,
      absenceNote: label !== null ? `no annotation store exists for this project yet, so no annotations are stored for ${label} \u2014 absence declared; nothing was created by this read` : "no annotation store exists for this project yet \u2014 nothing has been written, and this read created nothing"
    });
  }
  const hasAnnotationTable = raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='brain_annotation'").get();
  if (!hasAnnotationTable) {
    return absenceResult({
      symbol,
      path: givenPath,
      pathResolved: givenPath === null ? null : null,
      includeNameLevel,
      nameLevelIncluded,
      storeAbsent: true,
      absenceNote: label !== null ? `this project's store has no annotation table yet, so no annotations are stored for ${label} \u2014 absence declared; this read created no schema` : "this project's store has no annotation table yet \u2014 nothing has been written, and this read created no schema"
    });
  }
  const canonical = givenPath === null ? null : canonicalFilePath(raw, projectId, givenPath);
  const canonicalPath = canonical === null ? null : canonical.path;
  const pathResolved = canonical === null ? null : canonical.matched;
  const resolved = symbol === null ? null : resolveAnnotationNames(raw, projectId, symbol);
  const namePredicate = resolved === null ? null : `symbol_name IN (${resolved.names.map(() => "?").join(",")})`;
  const nameParams = resolved === null ? [] : [...resolved.names];
  const COLUMNS = "id, symbol_name, symbol_path, author_class, tool_identity, body, time_created, time_updated";
  const ORDER = "ORDER BY time_updated DESC, id";
  const pathOnlyClause = includeNameLevel ? "(symbol_path = ? OR symbol_path IS NULL)" : "symbol_path = ?";
  const symbolPathClause = "(symbol_path = ? OR symbol_path IS NULL)";
  let where;
  let params;
  if (symbol && canonicalPath !== null) {
    where = `project_id = ? AND ${namePredicate} AND ${symbolPathClause}`;
    params = [projectId, ...nameParams, canonicalPath];
  } else if (symbol) {
    where = `project_id = ? AND ${namePredicate}`;
    params = [projectId, ...nameParams];
  } else if (canonicalPath !== null) {
    where = `project_id = ? AND ${pathOnlyClause}`;
    params = [projectId, canonicalPath];
  } else {
    where = `project_id = ?`;
    params = [projectId];
  }
  const rows = raw.prepare(`SELECT ${COLUMNS} FROM brain_annotation WHERE ${where} ${ORDER} LIMIT ?`).all(...params, limit);
  const totalCountIfKnown = raw.prepare(`SELECT COUNT(*) AS c FROM brain_annotation WHERE ${where}`).get(...params).c;
  const truncated = totalCountIfKnown > rows.length;
  const pageNames = [...new Set(rows.map((row) => String(row.symbol_name)).filter((name) => name.length > 0))];
  const indexedNames = /* @__PURE__ */ new Set();
  if (pageNames.length > 0) {
    const placeholders2 = pageNames.map(() => "?").join(",");
    const indexedRows = raw.prepare(
      `SELECT name AS n FROM brain_symbol WHERE project_id = ? AND name IN (${placeholders2})
       UNION
       SELECT qualified_name AS n FROM brain_symbol WHERE project_id = ? AND qualified_name IN (${placeholders2})`
    ).all(projectId, ...pageNames, projectId, ...pageNames);
    for (const row of indexedRows) if (typeof row.n === "string" && row.n.length > 0) indexedNames.add(row.n);
  }
  const annotations = rows.map((row) => ({ ...row, symbolIndexed: indexedNames.has(String(row.symbol_name)) }));
  const orphanedCount = annotations.filter((row) => row.symbolIndexed === false).length;
  return textResult(JSON.stringify({
    symbol,
    path: canonicalPath,
    pathResolved,
    includeNameLevel,
    nameLevelIncluded,
    storeAbsent: false,
    symbolIndexed: resolved === null ? null : resolved.indexed,
    annotations,
    count: annotations.length,
    totalCountIfKnown,
    truncated,
    truncationReason: truncated ? truncationReason(limit, totalCountIfKnown) : null,
    declaredAbsent: annotations.length === 0,
    // An orphan is a note whose symbol the index no longer publishes. Counting it
    // makes the listing say what it is showing instead of leaving the reader to
    // infer it from a per-row boolean.
    orphanedCount,
    absenceNote: annotations.length === 0 ? symbol && canonicalPath !== null ? `no annotations stored for '${symbol}' in '${canonicalPath}'${pathResolved === false ? ` \u2014 the path '${givenPath}' resolved to NO indexed file, so it was UNCHECKED against the index rather than shown to be empty` : ""} \u2014 absence declared, never guessed` : symbol ? `no annotations stored for '${symbol}' \u2014 absence declared, never guessed` : canonicalPath !== null ? pathResolved === false ? `no indexed file matches the path '${givenPath}', so no annotations could be scoped to it \u2014 the path was UNCHECKED against the index rather than shown to be empty; a note is stored under the index's own relative spelling, so pass a path the index publishes` : `no annotations stored for '${canonicalPath}' \u2014 absence declared, never guessed` : "no annotations stored for this project yet" : null,
    // Stated only when it is FALSE, so the common case carries no noise: a path
    // the index does not know cannot be filtered against the store's own
    // spelling, and saying so is the difference between "we looked" and "we did
    // not know where to look".
    pathWarning: pathResolved === false ? `no indexed file matches the path '${givenPath}', so this read could not resolve it to the store's own spelling \u2014 the result is UNCHECKED for that path, not a finding that the file has no notes. Use a path the index publishes (see any row's symbol_path).` : null
  }, null, 2));
};

// src/mcp/tool-handlers.ts
var handlers = {
  bb_search: handler,
  bb_ask: handler2,
  bb_analyze: handler3,
  bb_health: handler4,
  bb_patterns: handler5,
  bb_security: handler6,
  bb_visualize: handler7,
  bb_migrate: handler8,
  bb_doc: handler9,
  bb_edit: handler10,
  bb_index: handler11,
  bb_graph: handler12,
  bb_impact: handler13,
  bb_cross_language: handler14,
  bb_annotate: handler15,
  bb_annotations: handler16
};
function createToolHandlers() {
  const registeredNames = new Set(TOOL_DESCRIPTORS.map((descriptor) => descriptor.name));
  for (const name of registeredNames) if (!handlers[name]) throw new Error(`missing handler for registered tool: ${name}`);
  for (const name of Object.keys(handlers)) if (!registeredNames.has(name)) throw new Error(`handler has no registered tool: ${name}`);
  return handlers;
}

export {
  derivedStaleness,
  SECURITY_FINDINGS_WINDOW,
  SECURITY_SUSPICIOUS_WINDOW,
  SECURITY_SCAN_CAP,
  SECURITY_RECORD_RUN_CENSUS_CAP,
  ANALYZE_GRAPH_WALK_CEILING_MS,
  textResult,
  PAYLOAD_BUDGET_BYTES,
  payloadBudgetBytes,
  boundedResult,
  autoRefreshFile,
  readSnippet,
  resolveProjectPath,
  ensureWithinProject,
  resolveSafeReadPath,
  readIndexedFile,
  describeUnknownFilters,
  canonicalImpactReport,
  createToolHandlers
};
