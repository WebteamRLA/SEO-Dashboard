/**
 * Keyword density: how often each word and phrase appears in a page's text.
 * Pure, so it runs the same on the server (every page, each day) and in the
 * browser (the "check your own text" box). Density is the share of the text's
 * words taken up by the phrase: count × words in the phrase ÷ total words.
 */

/** Words too common to be a keyword on their own; phrases may not start or end with one. */
const STOP_WORDS = new Set(
  (
    "a about above after again against all also am an and any are as at be because been before being below between both but by can " +
    "could did do does doing down during each even few for from further get got had has have having he her here hers him his how i if " +
    "in into is it its itself just let me more most much my no nor not now of off on once only or other our ours out over own same " +
    "she should so some such than that the their theirs them then there these they this those through to too under until up us very " +
    "was we were what when where which while who whom why will with would you your yours yourself yes one two get also via per may " +
    "us we'll we're it's don't can't you're they're that's"
  ).split(" "),
);

export interface KeywordTerm {
  phrase: string;
  count: number;
  /** Percent of all words, one decimal. */
  density: number;
}

export interface KeywordAnalysis {
  wordCount: number;
  /** Top single words, two-word and three-word phrases, most frequent first. */
  terms: { 1: KeywordTerm[]; 2: KeywordTerm[]; 3: KeywordTerm[] };
}

/** Lower-case words: letters and digits, with inner apostrophes and hyphens kept ("don't", "b2b", "e-commerce"). */
export function tokenize(text: string): string[] {
  return (text.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).map((word) => word.replace(/’/g, "'"));
}

const round1 = (value: number) => Math.round(value * 10) / 10;

function countNgrams(tokens: readonly string[], size: 1 | 2 | 3): Map<string, number> {
  const counts = new Map<string, number>();
  for (let i = 0; i + size <= tokens.length; i++) {
    const words = tokens.slice(i, i + size);
    if (STOP_WORDS.has(words[0]!) || STOP_WORDS.has(words[size - 1]!)) continue;
    // Bare numbers ("2024", "10") are rarely what a page is about.
    if (words.every((word) => /^\d+$/.test(word))) continue;
    if (size === 1 && words[0]!.length < 3) continue;
    const phrase = words.join(" ");
    counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
  }
  return counts;
}

function top(counts: Map<string, number>, size: number, wordCount: number, limit: number, minCount: number): KeywordTerm[] {
  return [...counts]
    .filter(([, count]) => count >= minCount)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([phrase, count]) => ({ phrase, count, density: wordCount === 0 ? 0 : round1(((count * size) / wordCount) * 100) }));
}

/** The words and phrases a text uses most. Phrases must appear at least twice to count. */
export function analyzeKeywords(text: string, limit = 15): KeywordAnalysis {
  const tokens = tokenize(text);
  const wordCount = tokens.length;
  return {
    wordCount,
    terms: {
      1: top(countNgrams(tokens, 1), 1, wordCount, limit, 1),
      2: top(countNgrams(tokens, 2), 2, wordCount, limit, 2),
      3: top(countNgrams(tokens, 3), 3, wordCount, limit, 2),
    },
  };
}

/** How many times `phrase` appears in `text`, word for word, ignoring case and punctuation. */
export function countPhrase(text: string | readonly string[], phrase: string): number {
  const tokens = typeof text === "string" ? tokenize(text) : text;
  const target = tokenize(phrase);
  if (target.length === 0) return 0;
  let count = 0;
  for (let i = 0; i + target.length <= tokens.length; i++) {
    if (target.every((word, j) => tokens[i + j] === word)) count += 1;
  }
  return count;
}

/** Percent of the text's words taken up by `count` uses of a phrase of `phraseWords` words, one decimal. */
export function densityOf(count: number, phraseWords: number, wordCount: number): number {
  return wordCount === 0 ? 0 : round1(((count * phraseWords) / wordCount) * 100);
}

/** "agencies" and "agency", "services" and "service" count as the same word. */
function singular(word: string): string {
  const base = word.replace(/'s$/, "");
  if (base.length > 4 && base.endsWith("ies")) return `${base.slice(0, -3)}y`;
  return base.length > 3 && base.endsWith("s") && !/(ss|us|is)$/.test(base) ? base.slice(0, -1) : base;
}

const looseWords = (text: string | readonly string[]) =>
  (typeof text === "string" ? tokenize(text) : text).flatMap((word) => word.split("-"));

/**
 * The share (0 to 1) of a search's meaningful words found in `text`, in any
 * order and singular or plural. Google matches this way, so a title with "SEO
 * Agencies for SaaS" covers the search "saas seo agency".
 */
export function phraseCoverage(text: string | readonly string[], phrase: string): number {
  const all = looseWords(phrase);
  const meaningful = all.filter((word) => !STOP_WORDS.has(word));
  const wanted = new Set((meaningful.length > 0 ? meaningful : all).map(singular));
  if (wanted.size === 0) return 0;
  const present = new Set(looseWords(text).map(singular));
  return [...wanted].filter((word) => present.has(word)).length / wanted.size;
}
