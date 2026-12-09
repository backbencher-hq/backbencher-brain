  if (spacePlan && spacePlan.compareModel === null) {
    const underCovered = await measureCounts(raw, projectId, queryModel, dimension)
    const covered = (underCovered.comparableSymbols > 0 || underCovered.librarySymbols > 0)
      ? underCovered.comparableCoverage
      : 0
    return await keywordFallback(projectId, query, options, maxResults, "configured-space-under-covered", {
      comparison: underCovered,
      scan: emptyScan(),
      ...(embeddingBound ? { embeddingBound } : {}),
      extraUnknowns: [
        `The configured embedding space ${queryModel} covers ${underCovered.comparableEmbeddings} of ${underCovered.librarySymbols} indexed symbols ` +
          `(${(covered * 100).toFixed(3)}%), below the ${(MIN_CONFIGURED_SPACE_COVERAGE * 100).toFixed(0)}% floor at which a vector answer is presented as "the configured space". ` +
          `A scan over that share cannot rank the codebase — it would rank the ${underCovered.comparableEmbeddings} symbols that happen to be embedded — so it was not run and this answer is LEXICAL over the whole corpus. ` +
          `The cause is an unfinished backfill, not your question: \`bb index\` (or \`bb index --force\`) fills the space.`,
        ...(pendingBackfillNote ? [pendingBackfillNote] : []),
      ],
    })
  }

