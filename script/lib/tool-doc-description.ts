// script/lib/tool-doc-description.ts — read a generated tool page's description back, the way
// the generator WROTE it.
//
// WHY THIS EXISTS. Four M13 gates (`verify-{patterns,security,visualize,migrate}-docs.ts`)
// each asserted `firstLineAfterH1 === descriptor.description`. That was true when a page
// opened with one long paragraph. It stopped being true when `verify-tool-docs.ts` began
// splitting a description into paragraphs at sentence boundaries: the page now opens with
// the FIRST PARAGRAPH, while the gate still compared it to the WHOLE description. Measured
// on bb_patterns — the page's line is 275 chars, the descriptor's description is 775, and
// the page line is a strict PREFIX of it. The four gates were red for a rendering change,
// not for a documentation defect, and each had been "fixed" once before by chasing the
// line number.
//
// WHAT THE GATES ACTUALLY CARE ABOUT is that the page states the registry's contract, in
// the registry's words. So the comparison is:
//
//   · take every paragraph between the H1 and the `## Contract` heading,
//   · join them with single spaces (undoing exactly the whitespace the generator added),
//   · compare against the descriptor description with whitespace normalised.
//
// That is renderer-independent: it holds for one paragraph or twenty, and it still fails
// loudly if a single word of the description is dropped, reordered or edited — which is the
// honesty property these gates were written for.
//
// It deliberately does NOT compare the curated sections below `## Contract`; those have
// their own checks in each gate, and conflating them would let a changed Safety paragraph
// mask a truncated description.

/**
 * The description block of a generated tool page: every paragraph after the H1 up to the
 * next `## ` heading, joined by single spaces.
 *
 * Returns `null` when the page has no H1 for `toolName`, so a gate can report "heading
 * missing" distinctly from "text differs" instead of comparing against an empty string.
 */
export function docDescriptionBlock(doc: string, toolName: string): string | null {
  const lines = doc.split("\n")
  const start = lines.findIndex((line) => line.trim() === `# \`${toolName}\``)
  if (start < 0) return null
  const out: string[] = []
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith("## ")) break
    if (line.trim().length > 0) out.push(line.trim())
  }
  return out.join(" ")
}

/** Collapse runs of whitespace so a paragraph join cannot itself cause a mismatch. */
function normalise(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

/**
 * Does `doc` state `description` (the descriptor's own text) after its H1?
 *
 * `detail` is a short, human-readable difference for the gate's failure line: it names the
 * first divergence position rather than printing two 700-character strings.
 */
export function descriptionMatches(
  doc: string,
  toolName: string,
  description: string,
): { ok: boolean; detail: string } {
  const block = docDescriptionBlock(doc, toolName)
  if (block === null) return { ok: false, detail: `no \`# \\\`${toolName}\\\`\` heading in the page` }
  const got = normalise(block)
  const want = normalise(description)
  if (got === want) return { ok: true, detail: `${want.length} chars` }
  let at = 0
  while (at < got.length && at < want.length && got[at] === want[at]) at++
  const from = Math.max(0, at - 40)
  return {
    ok: false,
    detail:
      `page description differs from the registry at char ${at}: ` +
      `page=${JSON.stringify(got.slice(from, at + 60))} registry=${JSON.stringify(want.slice(from, at + 60))}` +
      ` (page ${got.length} chars, registry ${want.length})`,
  }
}
