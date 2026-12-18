/**
 * The suggested fix for a broken link to the site's own page: the working
 * page whose address reads most like the broken one, to redirect it to or to
 * link instead. Plain word matching on the address, so it costs nothing and
 * gives the same answer every time. No suggestion beats a wrong one, so a
 * weak match gives none.
 */

/** Words that say nothing about which page it is. */
const STOP_WORDS = new Set(["a", "an", "and", "the", "of", "to", "for", "in", "on", "with", "html", "htm", "php", "page", "www"]);
/** Share of words the two addresses must have in common. */
const MIN_SCORE = 0.5;

function segments(url: string): string[] {
  try {
    return new URL(url).pathname
      .toLowerCase()
      .split("/")
      .filter((part) => part !== "");
  } catch {
    return [];
  }
}

function words(parts: readonly string[]): Set<string> {
  return new Set(parts.flatMap((part) => part.split(/[-_.]+/)).filter((word) => word.length > 1 && !STOP_WORDS.has(word)));
}

/** 0–1: how alike two addresses read. The same last part (the page's own name) counts as a full match. */
export function addressSimilarity(a: string, b: string): number {
  const left = segments(a);
  const right = segments(b);
  const lastLeft = left.at(-1);
  if (lastLeft && lastLeft === right.at(-1) && words([lastLeft]).size > 0) return 1;
  const x = words(left);
  const y = words(right);
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  for (const word of x) if (y.has(word)) shared += 1;
  return shared / (x.size + y.size - shared);
}

const pathLength = (url: string) => segments(url).join("/").length;

/** The best working page for `broken` among `pages`, or null when none is close enough. */
export function suggestTarget(broken: string, pages: readonly string[]): string | null {
  let best: { url: string; score: number } | null = null;
  for (const url of pages) {
    if (url === broken) continue;
    const score = addressSimilarity(broken, url);
    if (score < MIN_SCORE) continue;
    // Ties go to the shorter address: the section page rather than a deep child.
    if (!best || score > best.score || (score === best.score && pathLength(url) < pathLength(best.url))) best = { url, score };
  }
  return best?.url ?? null;
}
