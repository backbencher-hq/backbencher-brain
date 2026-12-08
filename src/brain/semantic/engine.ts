
import * as Log from "../../tool/brain-log"
import { createHash } from "crypto"
import * as fs from "fs"
import * as path from "path"
import { Config } from "../../config/config"
import { Provider } from "../../provider/provider"
// The local-embed module used to be imported here for its word-vector embedder.
// Nothing on the read or write path may construct a local-space vector any more,
// so this file imports NOTHING from it: the removal is visible as the absence of
// the import, which is the one form a reviewer cannot misread.
import { isEmbeddingConfigured, getEmbeddingConfig, embedOpenAICompatible } from "./openai-embed"
import { readRuntimeOptions } from "./embedding-config"


const log = Log.create({ service: "brain-semantic-engine" })
import { resolveEmbeddingConfig } from "../../config/config"

function loadConfigWorkerFallback(): Record<string, unknown> {
  try {
    const bbJsonPath = process.env.BB_CONFIG_FILE
      ? path.resolve(process.env.BB_CONFIG_FILE)
      : path.join(process.cwd(), "bb.json")
    if (fs.existsSync(bbJsonPath)) {
      return JSON.parse(fs.readFileSync(bbJsonPath, "utf8"))
    }
  } catch (_) {}
  return {}
}

export namespace SemanticEngine {
  // Cache embedding availability so we only check once per process
  let _embeddingAvailable: boolean | null = null
  /** Last provider failure message, for callers that need to report WHY a batch failed. */
  let _lastEmbeddingError: string | null = null
  let _checked = false
  // Canonical label for offline word-vector embeddings — LEGACY ONLY.
  //
  // This space is no longer produced, no longer read, and no longer advertised.
  // `local-word-vectors-v3` (50 dims) held 367 of 214,235 symbols = 0.17%
  // coverage, and semantic-search.ts used it as the answer whenever the provider
  // exceeded the read path's 2 s ceiling (measured provider latency on this
  // machine: 425 ms / 4,304 ms / 700 ms — roughly half of queries). The ranking
  // it produced looked exactly like a semantic answer computed over almost
  // nothing. Removing it is a REPLACEMENT, not a loss: `keywordFallback()` over
  // brain_symbol_content_fts covers 214,122 symbols = 99.9%.
  //
  // The string is kept because old indexes still HOLD rows under it, and the
  // model-consistency guard must be able to NAME them (as foreign, unusable
  // vectors awaiting a configured-model backfill) instead of comparing them.
  // The version suffix is load-bearing: v2 tokenized identifiers, v3 derives a
  // word's vector from the word itself, so a v1/v2 vector and a v3 vector are
  // points in different spaces even at the same width. Nothing writes a new one.
  let _lastModel: string | null = null
  export const LEGACY_LOCAL_MODEL_LABEL = "local-word-vectors-v3"
  /**
   * @deprecated The local space was removed (wave 2). This name survives only so
   * importers keep compiling; new code must treat it as a LEGACY ROW LABEL to be
   * refused, never as a space a query can be embedded into. Use
   * `LEGACY_LOCAL_MODEL_LABEL`, which says what it is.
   */
  export const LOCAL_MODEL_LABEL = LEGACY_LOCAL_MODEL_LABEL

  /**
   * Asymmetric embedding models need different `input_type` on the two sides.
   * NVIDIA NIM's Nemotron 3.5 embedding family is asymmetric and returns 400
   * without it; other OpenAI-compatible endpoints we support do not take the field,
   * so it is sent only for NIM's asymmetric set (and only to NIM's own endpoint).
   */
  export function embeddingInputType(
    cfg: { baseURL: string; model: string },
    kind: "query" | "passage",
  ): "query" | "passage" | undefined {
    if (!/integrate\.api\.nvidia\.com/i.test(cfg.baseURL)) return undefined
    if (/nemotron-3\.5-embed|llama-nemotron-embed|embed-qa|nv-embedqa/i.test(cfg.model)) return kind
    return undefined
  }

  /**
   * Jina's REST API spells the asymmetry `task`, not `input_type`, and SILENTLY IGNORES
   * `input_type`: measured on jina-embeddings-v5-omni-small, sending
   * `input_type: "passage"` returns the same vector as sending nothing at all
   * (mean abs diff 0.017953), while `task: "retrieval.passage"` vs `"retrieval.query"`
   * really does move the vector (0.014046). So a Jina index built through the generic
   * path would embed queries and passages identically and lose the asymmetric gain
   * while LOOKING configured correctly.
   *
   * Only the retrieval family takes `retrieval.*`; the omni model also accepts them, and
   * that is the family we benchmark (126.7 symbols/sec, 1024-dim).
   */
  export function embeddingTask(
    cfg: { baseURL: string; model: string },
    kind: "query" | "passage",
  ): string | undefined {
    if (!/api\.jina\.ai/i.test(cfg.baseURL)) return undefined
    return kind === "query" ? "retrieval.query" : "retrieval.passage"
  }

  /** Model name that produced the most recent embedding (API model, or
   *  "none" when no embedding has succeeded in this process). */
  export function lastEmbeddingError(): string | null {
    return _lastEmbeddingError
  }

  /**
   * The model that produced the most recent embedding.
   *
   * It used to default to the local label, which meant "no provider embedding
   * ever succeeded" read as "the local model produced this" — and the read path
   * would then filter the embedding table to the local space and rank over its
   * 0.17%. There is no local fallback any more, so the absence of a model is
   * reported as `"none"` and every consumer must treat that as NO VECTOR SPACE,
   * not as a space named "none".
   */
  export function getLastEmbeddingModel(): string {
    return _lastModel || "none"
  }

  export async function isEmbeddingAvailable(): Promise<boolean> {
    if (_checked) return _embeddingAvailable === true
    _checked = true
    // The provider is the ONLY source of a query vector now. The local word-vector
    // space was removed (see LEGACY_LOCAL_MODEL_LABEL), so this reports
    // availability only when a remote provider is configured. A false answer is
    // not an error: it is the supported keyword-only mode, and the caller declares
    // it as such.
    try {
      const config = await loadConfig()
      if (!isEmbeddingConfigured(config)) { _embeddingAvailable = false; return false }
      _embeddingAvailable = true
      return true
    } catch {
      _embeddingAvailable = false
      return false
    }
  }

  export async function getEmbeddingModel(configModel?: string): Promise<string> {
    if (configModel) return configModel

    // If an OpenAI-compatible API is configured, its raw model name is the
    // canonical label — it must match what embed()/embedMany() record.
    try {
      const cfg = await getEmbeddingConfig()
      if (cfg) return cfg.model
    } catch {}

    try {
      const providers = await Provider.list()
      const providerMap: Record<string, { id?: string; models?: Record<string, { id: string }> }> = providers as any

      if (providerMap["openai"]?.models?.["text-embedding-3-small"]) return "openai/text-embedding-3-small"
      if (providerMap["azure"]?.models?.["text-embedding-3-small"]) return "azure/text-embedding-3-small"
      if (providerMap["mistral"]?.models?.["mistral-embed"]) return "mistral/mistral-embed"
      if (providerMap["google"]?.models?.["text-embedding-004"]) return "google/text-embedding-004"
      if (providerMap["google-vertex"]?.models?.["text-embedding-004"]) return "google-vertex/text-embedding-004"
      if (providerMap["cohere"]?.models?.["embed-english-v3.0"]) return "cohere/embed-english-v3.0"
      if (providerMap["nvidia"]?.models?.["nvidia/nv-embedqa-e5-v5"]) return "nvidia/nvidia/nv-embedqa-e5-v5"
      if (providerMap["cloudflare-workers-ai"]?.models?.["@cf/baai/bge-small-en-v1.5"])
        return "cloudflare-workers-ai/@cf/baai/bge-small-en-v1.5"

      if (providerMap["opencode"]?.models?.["text-embedding-3-small"]) return "opencode/text-embedding-3-small"

      for (const p of Object.values(providerMap)) {
        for (const m of Object.values(p.models || {})) {
          if (m.id.toLowerCase().includes("embed")) return `${p.id}/${m.id}`
        }
      }
    } catch (e) {
      log.debug("Failed to list providers for embedding model", { error: e })
    }

    log.debug("No embedding model configured — defaulting to opencode/text-embedding-3-small")
    return "opencode/text-embedding-3-small"
  }

  async function loadConfig(): Promise<Record<string, unknown>> {
    // Check for config injected by brain.ts (bypasses Config system for compiled binary)
    if ((SemanticEngine as any).__config) {
      return (SemanticEngine as any).__config
    }
    // Try bb.json first (project-level config)
    const bbJson = loadConfigWorkerFallback()
    if (bbJson && (bbJson.embedding_model || bbJson.provider)) {
      // M40.A8: precedence (env BB_EMBEDDING_* > config file > default) lives
      // in ONE function — src/config/config.ts resolveEmbeddingConfig(). The
      // old hand-rolled merge here duplicated it and could drift.
      const eff = resolveEmbeddingConfig(bbJson)
      const merged = { ...bbJson }
      if (eff.configured) {
        merged.embedding_base_url = eff.baseURL
        merged.embedding_model = eff.model
        merged.embedding_api_key = eff.apiKey
      }
      return merged
    }
    // Fall back to global Config
    try {
      return (await Config.get()) as Record<string, unknown>
    } catch (_) {
      return bbJson
    }
  }

  // ══ M50.A2 (#764): bounded query-embedding cache ════════════════════════════
  // A1 convicted bb_ask at 4.8s: the provider round-trip for the QUERY text was
  // the dominant irreducible cost inside the call (measured 0.65-1.27s of the
  // 1.1s that remained after the vector-blob fix). Agents re-ask identical
  // questions constantly — retries, warm-ups, follow-ups, "what changed?" — so
  // the same text is embedded over and over.
  //
  // Rules (a cache must never be able to change an answer):
  //  - key includes the effective model AND the endpoint, so a config change
  //    can never serve a vector from a different embedding space;
  //  - only successful, non-empty dense vectors are stored — a failure is
  //    never cached as a failure, nor as an empty vector;
  //  - entries are copied in and copied out, so no caller can mutate the cache;
  //  - LRU-bounded (default 128 texts) — memory stays a few MB at 2048 dims.
  const EMBED_CACHE_MAX = Number(process.env.BB_EMBEDDING_CACHE_MAX || 128)
  const _embedCache = new Map<string, number[]>()
  let _embedCacheHits = 0
  let _embedCacheMisses = 0

  function embedCacheKey(space: string, text: string): string {
    return `${space}\u0000${createHash("sha1").update(text).digest("hex")}`
  }

  function embedCacheGet(key: string): number[] | null {
    const hit = _embedCache.get(key)
    if (!hit) {
      _embedCacheMisses++
      return null
    }
    _embedCacheHits++
    // LRU touch: re-insert so the oldest key is genuinely the least recent.
    _embedCache.delete(key)
    _embedCache.set(key, hit)
    return hit.slice()
  }

  function embedCachePut(key: string, vec: number[]): void {
    if (!Array.isArray(vec) || vec.length === 0) return
    if (!Number.isFinite(EMBED_CACHE_MAX) || EMBED_CACHE_MAX <= 0) return
    if (_embedCache.has(key)) _embedCache.delete(key)
    _embedCache.set(key, vec.slice())
    while (_embedCache.size > EMBED_CACHE_MAX) {
      const oldest = _embedCache.keys().next().value
      if (oldest === undefined) break
      _embedCache.delete(oldest)
    }
  }

  /** Observability for probes/gates: cache size and hit/miss counters. */
  export function embeddingCacheStats(): { size: number; max: number; hits: number; misses: number } {
    return { size: _embedCache.size, max: EMBED_CACHE_MAX, hits: _embedCacheHits, misses: _embedCacheMisses }
  }

  /** Test seam: drop cached query vectors (e.g. between gate phases). */
  export function clearEmbeddingCache(): void {
    _embedCache.clear()
    _embedCacheHits = 0
    _embedCacheMisses = 0
  }

  // ══ IN-RUN EMBEDDING DEDUPE — one provider call per distinct text per run ═══
  //
  // MEASURED DEFECT (validation/ab/EMBEDDING-CURE.md, EMBEDDING-SCALE-RESEARCH.md):
  // 318,412 of 420,675 symbols (75.7%) share their exact embedding text with
  // another symbol; 10.1M of 23.7M tokens are byte-identical repeats. bb already
  // HAD the mechanism — `_embedCache`, sha1-keyed by text — but
  // `EMBED_CACHE_MAX` defaults to 128 entries, tuned for repeated QUERY text.
  // Across a 420k-symbol indexing run it is evicted continuously and dedupes
  // nothing.
  //
  // WHY A SECOND MAP INSTEAD OF A BIGGER `_embedCache`:
  //
  //   - The two caches answer different questions. `_embedCache` exists so two
  //     people asking the same bb_ask question pay one provider round-trip; it is
  //     an LRU whose size bounds the memory a READ can hold. This map exists so an
  //     indexing RUN sends a text once; it is a run-scoped store whose size bounds
  //     the memory a WRITE holds.
  //   - Raising `EMBED_CACHE_MAX` to indexing scale (128 → ~130k entries) would
  //     leave a 420k-symbol dedupe map permanently resident in every process that
  //     ever runs a query — the query LRU would then be sized for a job it never
  //     does, and its hit-rate statistics would mix indexing traffic with query
  //     traffic, so neither number would mean what it says.
  //   - Keeping them separate makes the byte budget below the ONLY knob
  //     (`BB_EMBEDDING_RUN_CACHE_MAX_BYTES`), and lets `beginEmbeddingRun()` reset
  //     it without disturbing the query cache or its counters.
  //
  // THE HARD CONSTRAINT: dedupe shares a VECTOR, it never skips a SYMBOL. This map
  // is consulted inside `embedMany`, which always returns exactly one entry per
  // input text — a hit supplies the vector it already has, so every symbol still
  // reaches the caller with its own vector and its own brain_semantic_embedding
  // row. Nothing here can reduce coverage; the only thing it removes is the HTTP
  // round-trip for a text already embedded in this run.
  //
  // KEY = the text itself (not a digest). Two texts that collide under a digest
  // would then share a vector that is wrong for one of them; storing the text
  // makes a hit exact by construction, at the cost of holding the text — which the
  // indexer is already holding for its own batch, so the marginal cost is the text
  // plus the vector. Bounded in BYTES, not entries, because a 4,000-char snippet
  // and a 4-char key are wildly different costs and entries make the bound mean
  // nothing. LRU eviction, so the hottest repeated texts (the JSON keys embedded
  // 11,280 times) stay.
  //
  // DEFAULT BUDGET — 256 MB, measured on the reference store (420,675 symbols,
  // 1,024-dim jina space, 329,707 symbols pending a vector). Simulated against the
  // indexer's own 100-doc chunking:
  //
  //   | budget | provider inputs | saved   | hits within run |
  //   |      0 |         258,631 | 21.56%  |               0 |
  //   |   32 MB |         199,364 | 39.53%  |          59,267 |
  //   |   64 MB |         195,853 | 40.60%  |          62,778 |
  //   |  128 MB |         193,770 | 41.23%  |          64,861 |
  //   |  256 MB |         189,975 | 42.38%  |          68,656 |
  //   |  512 MB |         189,540 | 42.51%  |          69,091 |
  //
  // The curve flattens after ~64 MB: 256 MB buys 0.9% over 64 MB for 4x the memory,
  // and the 512 MB answer is the same within 0.15%. 64 MB is the knee and is the
  // default; `BB_EMBEDDING_RUN_CACHE_MAX_BYTES` raises it for an operator with head
  // room who wants the last 2%. 0 disables the run cache entirely (the in-chunk
  // dedupe below still applies, so a disabled run cache is never a regression
  // against today's behaviour).
  const RUN_CACHE_DEFAULT_BYTES = 64 * 1024 * 1024

  /** Byte budget for the run-scoped dedupe map; 0 disables it. */
  function runCacheBudgetBytes(): number {
    const raw = process.env.BB_EMBEDDING_RUN_CACHE_MAX_BYTES
    if (raw === undefined || raw === "") return RUN_CACHE_DEFAULT_BYTES
    const n = Number(raw)
    if (!Number.isFinite(n) || n < 0) return RUN_CACHE_DEFAULT_BYTES
    return Math.floor(n)
  }

  const _runEmbedCache = new Map<string, number[]>()
  let _runCacheBytes = 0
  let _runCacheHits = 0
  let _runCacheMisses = 0
  let _runCacheEvictions = 0
  /**
   * Inputs collapsed by the IN-BATCH pass alone (a duplicate of a text that was
   * already present in the SAME call). Counted separately from run-map hits
   * because they are two different mechanisms with two different bounds: the
   * in-batch pass is exact and unbounded, the run map is approximate and
   * byte-bounded. Reported separately so the conservation law
   * (`symbols = sent + inBatch + runHits`) is checkable.
   */
  let _inBatchDeduped = 0
  /** Embedding space (`model|baseURL`) the run map currently holds, or null. */
  let _runCacheSpace: string | null = null

  /**
   * Enter an embedding space. A vector only means something inside the space that
   * produced it, so a run that switches model or endpoint must not answer from a
   * map filled by the other one — the query cache enforces the same rule by
   * folding the space into its key. A switch drops the map; a run that never
   * switches never pays for this check.
   */
  function runCacheEnterSpace(space: string): void {
    if (_runCacheSpace === space) return
    _runEmbedCache.clear()
    _runCacheBytes = 0
    _runCacheSpace = space
  }

  /** Bytes this text costs in the run map: the string plus its vector. */
  function runCacheEntryBytes(text: string, vec: number[]): number {
    return text.length * 2 + vec.length * 8
  }

  function runCacheGet(text: string): number[] | null {
    const hit = _runEmbedCache.get(text)
    if (!hit) {
      _runCacheMisses++
      return null
    }
    _runCacheHits++
    _runEmbedCache.delete(text)
    _runEmbedCache.set(text, hit)
    return hit.slice()
  }

  function runCachePut(text: string, vec: number[]): void {
    const budget = runCacheBudgetBytes()
    if (budget <= 0) return
    if (!Array.isArray(vec) || vec.length === 0) return
    const cost = runCacheEntryBytes(text, vec)
    // A single entry larger than the whole budget can never be retained without
    // evicting everything else, so it is not stored — it is still returned to its
    // own caller, so nothing is lost.
    if (cost > budget) return
    if (_runEmbedCache.has(text)) {
      _runCacheBytes -= runCacheEntryBytes(text, _runEmbedCache.get(text)!)
      _runEmbedCache.delete(text)
    }
    _runEmbedCache.set(text, vec.slice())
    _runCacheBytes += cost
    while (_runCacheBytes > budget) {
      const oldest = _runEmbedCache.keys().next().value
      if (oldest === undefined) break
      const evicted = _runEmbedCache.get(oldest)!
      _runCacheBytes -= runCacheEntryBytes(oldest, evicted)
      _runEmbedCache.delete(oldest)
      _runCacheEvictions++
    }
  }

  /**
   * Declare the start of a new embedding run: the per-run HIT/MISS counters are
   * reset so the summary reports what this run saved.
   *
   * The VECTOR MAP is deliberately NOT cleared here. It is space-guarded (a
   * model/endpoint change drops it) and byte-bounded (`runCachePut`), so keeping
   * it across runs is safe and strictly better: a repair pass that queues 250
   * symbols, flushes, then queues the next 250 would otherwise lose every hit
   * between batches, and that is the path that matters most — the reconcile pass
   * on a 420k-symbol store. The cost is a bounded residency: at most
   * `BB_EMBEDDING_RUN_CACHE_MAX_BYTES` (64 MB default) of the most recently
   * reused texts and their vectors. Declared, bounded, and self-evicting.
   */
  export function beginEmbeddingRun(): void {
    _runCacheHits = 0
    _runCacheMisses = 0
    _runCacheEvictions = 0
    _inBatchDeduped = 0
  }

  /**
   * Release the dedupe map entirely. Not required for correctness (the map is
   * bounded); this is the seam for a process that wants the memory back, and for
   * tests that need a cold map.
   */
  export function endEmbeddingRun(): void {
    _runEmbedCache.clear()
    _runCacheBytes = 0
    _runCacheHits = 0
    _runCacheMisses = 0
    _runCacheEvictions = 0
    _inBatchDeduped = 0
    _runCacheSpace = null
  }

  /**
   * Observability for probes and gates. `savedProviderInputs` is the number of
   * texts that were answered from the run map instead of being sent again — the
   * measured dedupe win, in the provider's own unit.
   */
  export function embeddingRunCacheStats(): {
    enabled: boolean
    budgetBytes: number
    usedBytes: number
    entries: number
    /** The `model|baseURL` space the map currently holds; null when empty. */
    space: string | null
    hits: number
    misses: number
    evictions: number
    savedProviderInputs: number
    /** Inputs collapsed by the in-batch pass (same call), separately from run hits. */
    inBatchDeduped: number
    /** Inputs never sent because their text was already available. */
    totalSaved: number
  } {
    return {
      enabled: runCacheBudgetBytes() > 0,
      budgetBytes: runCacheBudgetBytes(),
      usedBytes: _runCacheBytes,
      entries: _runEmbedCache.size,
      space: _runCacheSpace,
      hits: _runCacheHits,
      misses: _runCacheMisses,
      evictions: _runCacheEvictions,
      savedProviderInputs: _runCacheHits,
      inBatchDeduped: _inBatchDeduped,
      totalSaved: _runCacheHits + _inBatchDeduped,
    }
  }

  export async function embed(text: string, projectId?: string): Promise<number[]> {
    if (_checked && !_embeddingAvailable) return []
    // Layer 1: OpenAI-compatible embedding API (Google / NVIDIA NIM / any)
    const config = await loadConfig()
    if (isEmbeddingConfigured(config)) {
      try {
        const cfg = await getEmbeddingConfig()
        if (cfg) {
          const key = embedCacheKey(`${cfg.model}|${cfg.baseURL}`, text)
          const cached = embedCacheGet(key)
          if (cached) {
            _embeddingAvailable = true
            _checked = true
            _lastModel = cfg.model
            return cached
          }
          const res = await embedOpenAICompatible([text], cfg, undefined, {
            inputType: embeddingInputType(cfg, "query"),
            task: embeddingTask(cfg, "query"),
          })
          if (res.length > 0) {
            _embeddingAvailable = true
            _checked = true
            _lastModel = cfg.model
            embedCachePut(key, res[0])
            return res[0]
          }
        }
      } catch (e: any) {
        log.debug("API embedding failed", { error: e?.message?.slice(0, 80) })
      }
    }
    // LAYER 2 IS GONE. There used to be an offline word-vector fallback here
    // (`local-word-vectors-v3`, 50 dimensions, 367/214,235 symbols = 0.17%
    // coverage) that answered whenever the provider failed or exceeded the
    // caller's wait ceiling. It is removed entirely — see local-embed.ts header
    // for the measurement — because its rankings were presented as semantic
    // similarity while covering 0.17% of the index.
    //
    // Returning [] is the honest outcome: `embed` could not represent this text
    // in the configured model's space, so the caller declares a degradation. The
    // read path turns that into `keywordFallback()` over brain_symbol_content_fts
    // (214,122 symbols, 99.9%), which is a DECLARED lexical answer rather than a
    // similarity silently computed in a different space. `localQueryVector()` in
    // semantic-search.ts is gone for the same reason: no code path may construct
    // a query vector in a space this product no longer fills.
    return []
  }

  // Q1 rate-limit resilience: NO process-wide latch. A failed API batch
  // falls back to word vectors for THAT batch only; later batches retry the
  // API. On 429 we back off until the Retry-After window (bounded, with
  // jitter) instead of permanently degrading the run.
  let _apiRetryAt = 0 // epoch ms; API attempts are skipped until this time
  let _apiRetryAttempt = 0 // consecutive 429s; reset by a successful batch
  let _apiRetryDelayMs = 0 // the last backoff window (before jitter)
  export const API_BACKOFF_CAP_MS = 30_000 // declared cap for Retry-After AND growth
  export const API_BACKOFF_JITTER_MS = 500 // bounded jitter
  export const API_BACKOFF_BASE_MS = 5_000 // attempt 1 without Retry-After

  /**
   * Backoff for one 429. A provider-supplied Retry-After is honoured exactly (the
   * provider knows when its window closes). Without one, the wait GROWS per
   * consecutive 429 — 5s, 10s, 20s, then the 30s cap — so a free-tier window has
   * time to reopen instead of being hammered at a fixed cadence.
   */
  export function embeddingBackoffForAttempt(attempt: number, retryAfterSec?: number): number {
    const retryAfterMs = retryAfterSec && retryAfterSec > 0 ? retryAfterSec * 1000 : 0
    const base = retryAfterMs > 0 ? retryAfterMs : API_BACKOFF_BASE_MS
    const grown = retryAfterMs > 0 ? base : Math.min(base * 2 ** Math.max(0, Math.max(1, attempt) - 1), API_BACKOFF_CAP_MS)
    const capped = Math.min(grown, API_BACKOFF_CAP_MS)
    return capped + Math.floor(Math.random() * API_BACKOFF_JITTER_MS)
  }

  export interface EmbeddingApiStatus {
    /** True while a 429 window is still closed. */
    rateLimited: boolean
    retryAt: number
    retryInMs: number
    /** Consecutive 429 count; 0 means the last attempt succeeded. */
    attempt: number
    delayMs: number
  }

  export function embeddingApiStatus(): EmbeddingApiStatus {
    const now = Date.now()
    const retryAt = _apiRetryAt
    return {
      rateLimited: retryAt > now,
      retryAt,
      retryInMs: retryAt > now ? retryAt - now : 0,
      attempt: _apiRetryAttempt,
      delayMs: _apiRetryDelayMs,
    }
  }

  /**
   * Embed texts while TOLERATING per-item content-safety rejection (HTTP 422).
   *
   * A 422 means the provider screened the INPUT and refused it — the offending text
   * is one item, but the API rejects the whole request, so a batch fails as a unit.
   * The reconcile pass (`bb index --changed`, allowLocalFallback:false) treated that
   * as a batch failure and kept the item's old vector; because the poison item is in
   * every retry of the same batch, the run made no progress: measured on 0.1.8,
   * "embedded 950 symbols, then hit 422 and stopped with 44,250 still pending".
   *
   * This bisects on 422 until it isolates the rejected item(s), then returns a
   * per-input slot: a vector, or null for a text the provider will never accept.
   * The caller stores the good vectors and counts the rejected ones, so one
   * unscreenable snippet cannot stall the remaining thousands.
   *
   * Deliberately NOT a silent skip: `rejectedIndexes` and `error` are returned so
   * the caller can report exactly how many were dropped and why.
   */
  /**
   * Isolate per-item content-safety rejections by bisection. PURE policy, no I/O:
   * `embedSlice` is supplied by the caller, so the algorithm is testable without a
   * provider, an HTTP server or config on disk.
   *
   * A 422 means the provider screened the INPUT and refused it. The offending text
   * is one item, but the API rejects the whole request, so a batch fails as a unit
   * and — because the same poison item is in every retry of that batch — the run
   * makes no progress. That is measured, not hypothetical: on 0.1.8 the reconcile
   * pass "embedded 950 symbols, then hit 422 ... and stopped with 44,250 still
   * pending".
   *
   * On a 422 this narrows the range until the refused text stands alone, then
   * records its index. Every other text still gets a vector. Only a 422 is treated
   * as per-item; 429/auth/transport are NOT, because those are not the input's
   * fault and the caller must decide whether to retry or keep the old row.
   */
  /**
   * Is this a provider RATE LIMIT? One predicate for both embed paths, so the
   * circuit-breaker rule cannot drift between them — and so a mutant of the rule
   * mutates one place, which is what the M30 mutant gate expects.
   */
  export function isRateLimitError(e: any): boolean {
    return e?.name === "EmbeddingApiError" && e?.status === 429
  }

  export async function bisectContentSafetyRejections(
    texts: string[],
    embedSlice: (slice: string[]) => Promise<number[][]>,
  ): Promise<{ vectors: Array<number[] | null>; rejectedIndexes: number[]; error: string | null }> {
    const vectors: Array<number[] | null> = new Array(texts.length).fill(null)
    const rejectedIndexes: number[] = []
    let error: string | null = null
    if (!texts || texts.length === 0) return { vectors, rejectedIndexes, error }

    const walk = async (lo: number, hi: number): Promise<void> => {
      if (hi <= lo) return
      const slice = texts.slice(lo, hi)
      try {
        const got = await embedSlice(slice)
        if (!got || got.length !== slice.length) {
          error = `provider returned ${got?.length ?? 0} vector(s) for ${slice.length} input(s)`
          return
        }
        for (let i = 0; i < got.length; i++) vectors[lo + i] = got[i]
      } catch (e: any) {
        error = e?.message ? String(e.message) : String(e)
        if (e?.status === 422) {
          if (slice.length > 1) {
            const mid = lo + Math.floor(slice.length / 2)
            await walk(lo, mid)
            await walk(mid, hi)
            return
          }
          rejectedIndexes.push(lo)
        }
        // Non-422 faults leave this range unembedded; the caller decides.
      }
    }

    await walk(0, texts.length)
    rejectedIndexes.sort((a, b) => a - b)
    return { vectors, rejectedIndexes, error }
  }

  /**
   * Embed texts while TOLERATING per-item content-safety rejection (HTTP 422),
   * using the configured provider. A thin wrapper over
   * bisectContentSafetyRejections so the policy stays testable on its own.
   *
   * Deliberately NOT a silent skip: `rejectedIndexes` and `error` are returned so
   * the caller can report exactly how many were dropped and why.
   */
  export async function embedManyTolerant(
    texts: string[],
    projectId?: string,
    opts: { timeoutMs?: number } = {},
  ): Promise<{ vectors: Array<number[] | null>; rejectedIndexes: number[]; error: string | null }> {
    if (!texts || texts.length === 0) {
      return { vectors: [], rejectedIndexes: [], error: null }
    }
    const cfg = await getEmbeddingConfig()
    if (!cfg) return { vectors: new Array(texts.length).fill(null), rejectedIndexes: [], error: "no embedding provider configured" }
    const runtime = opts.timeoutMs !== undefined ? { ...readRuntimeOptions(), timeoutMs: opts.timeoutMs } : undefined
    void projectId
    // The rate-limit CIRCUIT BREAKER must survive this path. `embedMany` opens it on a
    // 429 and refuses to call the provider again until the backoff expires — that is
    // what bounds a reconcile run to two calls against a rate-limited provider. The
    // tolerant wrapper called the provider directly and bypassed the breaker, so a 429
    // became an unbounded call storm: a gate measured 6 calls where 2 is the ceiling.
    const result = await bisectContentSafetyRejections(texts, async (slice) => {
      if (Date.now() < _apiRetryAt) {
        const open: any = new Error(
          `embedding provider circuit breaker is open for another ${Math.max(0, Math.ceil((_apiRetryAt - Date.now()) / 1000))}s`,
        )
        open.status = 429
        throw open
      }
      try {
        return await embedOpenAICompatible(slice, cfg, runtime, { inputType: embeddingInputType(cfg, "passage"), task: embeddingTask(cfg, "passage") })
      } catch (e: any) {
        if (isRateLimitError(e)) {
          _apiRetryAttempt += 1
          _apiRetryDelayMs = embeddingBackoffForAttempt(_apiRetryAttempt, e?.retryAfterSec)
          _apiRetryAt = Date.now() + _apiRetryDelayMs
        }
        throw e
      }
    })
    // The caller labels every row it writes with `getLastEmbeddingModel()`, and the
    // engine's availability latch decides whether later batches even try. This path
    // bypasses embedMany, so it must reconcile BOTH itself — otherwise a successful
    // reconcile writes local-labelled rows under the configured model, or leaves the
    // batch marked unavailable after it just worked.
    if (result.vectors.some((v) => v !== null)) {
      _lastModel = cfg.model
      _embeddingAvailable = true
      _checked = true
      _lastEmbeddingError = result.error
      _apiRetryAt = 0
      _apiRetryAttempt = 0
      _apiRetryDelayMs = 0
    }
    return result
  }

  export async function embedMany(
    texts: string[],
    projectId?: string,
    opts: { allowLocalFallback?: boolean; timeoutMs?: number } = {},
  ): Promise<number[][]> {
    if (_checked && !_embeddingAvailable) return []
    if (!texts || texts.length === 0) return []

    // ══ IN-RUN DEDUPE (see `_runEmbedCache`) ═══════════════════════════════════
    //
    // Shape: [dedupe] -> [one provider call for the texts not yet seen] -> [expand].
    //
    // The EXPANSION is what makes the hard constraint hold. Dedupe changes how many
    // texts are SENT, never how many vectors are RETURNED: the answer is rebuilt to
    // exactly one slot per INPUT TEXT, in input order. A caller that writes one row
    // per returned vector therefore still writes one row per symbol, so coverage is
    // untouchable by this change.
    //
    // `distinct` keeps first-seen order; `positions` maps each distinct text back
    // to every input slot that asked for it.
    const distinct: string[] = []
    const positions = new Map<string, number[]>()
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i]
      const at = positions.get(t)
      if (at) at.push(i)
      else {
        positions.set(t, [i])
        distinct.push(t)
      }
    }

    _inBatchDeduped += texts.length - distinct.length

    /** One vector per input, in input order; a hole means "this text got none". */
    const expand = (answers: Map<string, number[]>): number[][] => {
      const out: number[][] = new Array(texts.length)
      for (const t of distinct) {
        const vec = answers.get(t)
        if (!vec || vec.length === 0) continue
        for (const slot of positions.get(t)!) out[slot] = vec.slice()
      }
      return out
    }

    // Layer 1: OpenAI-compatible embedding API (Google / NVIDIA NIM / any).
    // Direct fetch-based client — no provider SDK required.
    const config = await loadConfig()
    if (Date.now() >= _apiRetryAt && isEmbeddingConfigured(config)) {
      try {
        const cfg = await getEmbeddingConfig()
        if (cfg) {
          // The run map holds vectors of ONE space. A model/endpoint change makes
          // every entry unusable (the same rule the query cache follows), so a
          // changed space drops the map rather than serving a vector from another
          // embedding space.
          runCacheEnterSpace(`${cfg.model}|${cfg.baseURL}`)

          const answers = new Map<string, number[]>()
          const toSend: string[] = []
          for (const t of distinct) {
            const hit = runCacheGet(t)
            if (hit) answers.set(t, hit)
            else toSend.push(t)
          }

          if (toSend.length === 0) {
            // Every text in this batch was already embedded in this run: ZERO
            // provider calls. This is the dedupe win, and it is why the map is
            // worth holding — 75.7% of this corpus repeats text that appeared
            // earlier in the same run.
            _embeddingAvailable = true
            _checked = true
            _lastModel = cfg.model
            return expand(answers)
          }

          const embeddings = await embedOpenAICompatible(
            toSend,
            cfg,
            opts.timeoutMs !== undefined
              ? { ...readRuntimeOptions(), timeoutMs: opts.timeoutMs }
              : undefined,
            { inputType: embeddingInputType(cfg, "passage"), task: embeddingTask(cfg, "passage") },
          )
          // The provider answers `toSend` in order, so these indices line up with
          // the texts that were actually SENT — not with the caller's input array.
          if (embeddings.length > 0) {
            for (let i = 0; i < toSend.length && i < embeddings.length; i++) {
              const vec = embeddings[i]
              if (!Array.isArray(vec) || vec.length === 0) continue
              answers.set(toSend[i], vec)
              runCachePut(toSend[i], vec)
            }
            _apiRetryAt = 0
            _apiRetryAttempt = 0
            _apiRetryDelayMs = 0
            _embeddingAvailable = true
            _checked = true
            _lastEmbeddingError = null
            _lastModel = cfg.model
            // Expanded even when the provider answered short: the slots it did
            // fill are stored and the holes are counted as `missing` by the write
            // path, which is the honest accounting the old short-result path had.
            return expand(answers)
          }
        }
      } catch (e: any) {
        _lastEmbeddingError = e?.message ? String(e.message) : String(e)
        // Per-batch fallback: this batch degrades, the run does not.
        if (isRateLimitError(e)) {
          _apiRetryAttempt += 1
          _apiRetryDelayMs = embeddingBackoffForAttempt(_apiRetryAttempt, e?.retryAfterSec)
          _apiRetryAt = Date.now() + _apiRetryDelayMs
          // Visible, not debug: a rate-limited provider slows the run, and the user
          // must be told why instead of concluding the indexer is weak. The message
          // names the retry number and the growing wait window.
          log.warn(
            `embedding provider rate-limited — retry ${_apiRetryAttempt} in ${Math.max(1, Math.round(_apiRetryDelayMs / 1000))}s (backoff ${(Math.round(_apiRetryDelayMs / 100) / 10).toFixed(1)}s)`,
            { attempt: _apiRetryAttempt, delayMs: _apiRetryDelayMs, retryAfterSec: e?.retryAfterSec },
          )
        } else if (e?.status === 422 && opts.allowLocalFallback === false) {
          // CONTENT SAFETY (422) IN A PROVIDER-ONLY PASS. The provider screened the
          // input and refused the REQUEST, although the fault is one item. Swallowing
          // it here is what made the reconcile pass stall: the next line returns [],
          // the caller reads that as "no vectors", fails the batch, and then fails
          // every remaining batch on the same refused input — measured by the owner
          // as "backfill stops on repeated provider 422 (400 embedded, 55,185
          // missing)". Re-throw so the caller can isolate the refused input and skip
          // it. Scoped to allowLocalFallback:false, i.e. the reconcile pass; the
          // default path still degrades to the local model as before.
          throw e
        } else {
          log.debug("API embedding failed for this batch; next batch retries", { error: e?.message?.slice(0, 60) })
        }
      }
    }

    // A caller repairing an existing index must not replace a good provider vector
    // with a fallback vector just because the provider was rate-limited: the local
    // vector was a DIFFERENT space, so writing it under the old row would lose the
    // old model's vector and still not produce the new one. Such callers pass
    // allowLocalFallback:false and keep the old row until the provider succeeds.
    if (opts.allowLocalFallback === false) return []

    // LAYER 2 IS GONE — the offline word-vector space was removed entirely (see
    // the `embed()` note above and local-embed.ts's header for the 0.17%
    // measurement). Nothing below can produce a local-model vector.
    //
    // The consequence for a caller that DID allow the fallback: a failed batch
    // now returns [], which `drainBackgroundEmbeddings` already treats as a
    // provider failure and routes to the TF-IDF fallback (`tfidf-v1`, a sparse
    // token list, never fed to dense cosine) with honest `fallback`/`failed`
    // counters. So this removes a 0.17%-coverage DENSE space without removing
    // the index's ability to record a symbol lexically.
    return []
  }


  /**
   * Google AI Studio embedding via REST API.
   * Google's embedding endpoint is NOT OpenAI-compatible — uses its own REST format.
   */

  export function cosineSimilarity(vecA: number[], vecB: number[]): number {
    if (!vecA || !vecB || vecA.length !== vecB.length || vecA.length === 0) return 0
    let dotProduct = 0,
      normA = 0,
      normB = 0
    for (let i = 0; i < vecA.length; i++) {
      dotProduct += vecA[i] * vecB[i]
      normA += vecA[i] * vecA[i]
      normB += vecB[i] * vecB[i]
    }
    if (normA === 0 || normB === 0) return 0
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB))
  }

  export function hashContent(text: string): string {
    return createHash("md5").update(text).digest("hex")
  }
}
