// ─────────────────────────────────────────────────────────────────────────────
// The SHARED TOKENIZER. That is all this file is now.
//
// WHAT WAS HERE. This module used to be the `local-word-vectors-v3` embedding
// space: a 50-dimensional hashed bag-of-words built from a 205-word base
// vocabulary plus the project's own symbol names. It was removed entirely in
// wave 2 at the owner's direction, because it was a fallback that answered with
// confidence it did not have:
//
//   · it held 367 of 214,235 indexed symbols = 0.17% coverage (measured against
//     ~/.bb/projects/<id>/brain.db: `SELECT embedding_model, COUNT(*) FROM
//     brain_semantic_embedding GROUP BY 1` → local-word-vectors-v3:50:367,
//     nvidia/nemotron-3.5-embed-8b:4096:212827);
//   · when the provider exceeded the read path's 2 s ceiling (measured latency
//     on this machine: 425 ms / 4,304 ms / 700 ms — roughly half of queries),
//     semantic-search.ts embedded the question into that space and returned a
//     ranked list over the 0.17%. The ranking looked exactly like a real
//     semantic answer, so the reader could not tell it was computed over almost
//     nothing;
//   · the honest alternative already existed in the same file:
//     semantic-search.ts `keywordFallback()` over brain_symbol_content_fts,
//     which covers 214,122 symbols (99.9%). Removing the local space REPLACES a
//     bad fallback with a better one; it does not remove a fallback.
//
// WHY THE TOKENIZER STAYS. `content-search.ts` — the FTS/keyword path that now
// receives every degraded query — imports `tokenizeForEmbedding` to split a
// question into the same terms the index is searched with. Deleting the whole
// module would delete the tokenizer the replacement fallback depends on, so the
// tokenizer, and only the tokenizer, is kept here.
//
// The constant `LOCAL_VECTOR_DIMENSION` is GONE with the space it described: a
// width is a property of a vector construction, and there is no construction
// left to describe. Old indexes may still hold rows labelled
// `local-word-vectors-v3`; those are detected by LABEL (see
// `engine.ts LEGACY_LOCAL_MODEL_LABEL`), never by width, and they are never
// compared — the model-consistency guard excludes them, and `bb doctor` reports
// them as a stale space to be replaced by the configured model's backfill.
// ─────────────────────────────────────────────────────────────────────────────

import * as Log from "../../tool/brain-log"

const log = Log.create({ service: "local-embed" })

const BASE_WORDS = [
  "function","class","return","import","export","const","let","var","async","await",
  "if","else","for","while","switch","case","break","continue","try","catch",
  "throw","new","this","super","extends","implements","interface","type","enum",
  "public","private","protected","static","abstract","final","override",
  "string","number","boolean","array","object","null","undefined","void",
  "true","false","map","filter","reduce","find","sort","push","pop","slice",
  "promise","callback","event","handler","listener","dispatch","subscribe",
  "module","package","dependency","require","default",
  "data","user","get","set","create","update","delete","fetch","load","save",
  "list","item","result","error","success","fail","check","validate","parse",
  "convert","format","render","display","show","hide","open","close","start",
  "stop","init","setup","config","option","param","value","key","id","name",
  "path","file","dir","read","write","send","receive","request","response",
  "query","select","insert","table","column","row","index","join",
  "api","http","url","server","client","host","port","connect","socket",
  "auth","token","login","logout","session","cookie","password","hash",
  "test","mock","stub","assert","expect","should","describe","before","after",
  "build","deploy","release","version","tag","branch","commit","merge",
  "payment","checkout","order","cart","product","price","customer","invoice",
  "subscription","refund","transaction","balance","charge","billing",
  "notification","message","email","template","report","dashboard","widget",
  "component","screen","page","view","layout","style","theme","color",
  "cache","store","database","repository","service","controller","model",
  "middleware","route","router","endpoint","schema","migration","seed",
  "state","context","provider","hook","effect","reducer","action",
]

/**
 * The ONE tokenizer, used by the vocabulary builder and by the keyword path.
 *
 * It is exported because `content-search.ts` builds its FTS query terms from the
 * same splitting rules the index was written with. Using a different splitter
 * there is not a cosmetic difference: it is how a query for `getUserById`
 * searches for a token the index never stored, and the answer comes back empty
 * while the symbol is present.
 *
 * NOTE ON THE BASE_WORDS LIST ABOVE. It no longer seeds any vector — nothing in
 * the product constructs a word vector. It is retained ONLY as the stopword /
 * common-identifier set that `contentQueryTerms` consults, so a query made
 * entirely of framework words (`function`, `return`, `class`) does not search
 * the whole corpus on words that distinguish nothing. If that use is ever
 * removed, this list goes with it.
 */
export function tokenizeForEmbedding(text: string): string[] {
  const out: string[] = []
  // Split on everything that is not a letter or digit — INCLUDING underscore,
  // which is a word separator in snake_case and SCREAMING_SNAKE.
  for (const raw of String(text).split(/[^A-Za-z0-9]+/)) {
    if (!raw) continue
    // Split camelCase and PascalCase: `getUserById` -> get User By Id.
    for (const part of raw.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(" ")) {
      const word = part.toLowerCase()
      if (word.length >= 2 && word.length <= 30 && !/^\d+$/.test(word)) out.push(word)
    }
  }
  return out
}

/** The common-identifier words the keyword path declines to search on alone.
 *
 *  Read-only view of the list above, exported so a caller measures the SAME set
 *  the tokenizer was built around instead of hard-coding a second copy that can
 *  drift. Nothing here is an embedding any more — the name is kept because the
 *  two import sites already spell it this way. */
export function baseVocabulary(): Record<string, number> {
  const map: Record<string, number> = Object.create(null)
  for (const w of BASE_WORDS) map[w] = 0
  return map
}

/** Kept as a named re-export for the same reason `baseVocabulary` is: the
 *  vocabulary builder that used to consume it is gone, and a caller that still
 *  asks for "the project's vocabulary" must not silently get a different set. */
export function projectVocabulary(_rawDb: any, _projectId: string): Record<string, number> | null {
  return baseVocabulary()
}

/** Diagnostic seam retained for one purpose only: to make the ABSENCE of a local
 *  embedder measurable. A probe that wants to prove "no query is embedded
 *  locally" can call this and must get false — there is nothing to initialise.
 *
 *  It returns false rather than throwing so that a stale caller degrades to a
 *  declared keyword answer instead of crashing the read path. */
export async function initLocalModel(): Promise<boolean> {
  log.debug("local word-vector embeddings were removed in wave 2; keyword fallback is the declared degradation")
  return false
}
