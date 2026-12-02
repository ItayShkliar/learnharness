/**
 * Right-to-left text with math (owner, 2026-12-02): Hebrew lessons mix RTL
 * prose with formulas. The Unicode bidi algorithm reorders the pieces of a
 * bare formula sitting in RTL prose ("5 - 3 = 2" shows as "2 = 3 - 5"), and
 * a paragraph's direction must come from its prose, not its formulas.
 *
 * Pure helpers shared by the markdown renderer (components/md-bidi.ts), the
 * plain learner text (PathText) and a few labels:
 *
 *  - `hasRtl`: does the text hold any right-to-left letter?
 *  - `mathRuns`: the stretches of bare math to keep left-to-right as one
 *    unit (callers wrap each in an LTR isolate).
 *  - `firstStrongDir`: a paragraph's direction from its first strong letter,
 *    skipping formulas.
 *
 * MATH_ATOM (U+FFFC) stands in for an already-isolated inline formula or
 * code span when a caller flattens rich content to text: a run may extend
 * across it ("$x$ = 2"), but it is neither prose nor evidence of math.
 */

export type TextDir = "rtl" | "ltr";
export interface TextRange { start: number; end: number }

export const MATH_ATOM = "￼";

const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const LETTER = /\p{L}/u;
const MATH_LETTER = /[\p{Script=Latin}\p{Script=Greek}]/u;
const DIGIT = /[0-9]/;
const OPEN = "([{⟨";
const CLOSE = ")]}⟩";
const SIGNS = "+-−±∓";
/** Operators: their presence makes a stretch math, not an English phrase. */
const OPERATORS = "+-−–×÷*/=≠<>≤≥≈≡≅∼~^_·±∓√∞|∈∉⊂⊆∪∩→←↔⇒⇔∑∏∫∂∆∇°";
/** Allowed inside a run but not evidence of math, and never at its edges
 *  (except the closing ones listed in END_MARKS). */
const INNER_PUNCT = ".,:;'′″!%";
/** Punctuation that, followed by a space outside brackets, separates two
 *  things in the prose ("1, 2 ו-3", "x = 2. y = 3") — it ends a run. */
const SEPARATORS = ".,:;";
const SPACES = " \t ";
const START_MARKS = "√∑∏∫∂∆∇∞|";
/** Postfix marks a formula may end with: factorial, percent, primes, the
 *  starred symbols of measure theory (m*, A*), degrees, norms. */
const END_MARKS = "!%′″'°∞|*";
const PLAIN_NUMBER = /^[0-9][0-9.,]*$/;

const isAllowed = (ch: string) =>
	ch === MATH_ATOM || MATH_LETTER.test(ch) || DIGIT.test(ch) || OPEN.includes(ch) || CLOSE.includes(ch) ||
	OPERATORS.includes(ch) || INNER_PUNCT.includes(ch) || SPACES.includes(ch);

/** Any right-to-left letter (Hebrew, Arabic and the other RTL scripts). */
export function hasRtl(text: string): boolean {
	return RTL.test(text);
}

function validStart(text: string, i: number): boolean {
	const ch = text[i]!;
	if (ch === MATH_ATOM || MATH_LETTER.test(ch) || DIGIT.test(ch) || OPEN.includes(ch) || START_MARKS.includes(ch)) return true;
	// A sign opens a run only when it is not glued to the word before it:
	// "-5" is negative five, but "ב-5" is the Hebrew prefix's own hyphen.
	return SIGNS.includes(ch) && (i === 0 || !LETTER.test(text[i - 1]!));
}

function validEnd(ch: string): boolean {
	return ch === MATH_ATOM || MATH_LETTER.test(ch) || DIGIT.test(ch) || CLOSE.includes(ch) || END_MARKS.includes(ch);
}

/** Split the text into candidate stretches of math-capable characters. */
function candidates(text: string): TextRange[] {
	const out: TextRange[] = [];
	let start = -1;
	let depth = 0;
	const close = (end: number) => {
		if (start >= 0) out.push({ start, end });
		start = -1;
		depth = 0;
	};
	for (let i = 0; i < text.length; i++) {
		const ch = text[i]!;
		if (!isAllowed(ch)) {
			close(i);
			continue;
		}
		if (start < 0) start = i;
		if (OPEN.includes(ch)) depth++;
		else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
		else if (depth === 0 && SEPARATORS.includes(ch) && SPACES.includes(text[i + 1] ?? "")) close(i);
	}
	close(text.length);
	return out;
}

/** Split a candidate at every bracket without a partner inside it: such a
 *  bracket belongs to the prose around it ("(שאלה 5 בתרגיל 1)" — the ")"
 *  closes a Hebrew parenthetical), and inside an LTR run it would be drawn
 *  on the wrong side. Any opener pairs with any closer, so half-open
 *  intervals ("[0,1)") stay whole. */
function splitUnmatched(text: string, { start, end }: TextRange): TextRange[] {
	const unmatched: number[] = [];
	const open: number[] = [];
	for (let i = start; i < end; i++) {
		const ch = text[i]!;
		if (OPEN.includes(ch)) open.push(i);
		else if (CLOSE.includes(ch) && open.pop() === undefined) unmatched.push(i);
	}
	unmatched.push(...open);
	unmatched.sort((a, b) => a - b);
	const out: TextRange[] = [];
	let from = start;
	for (const at of unmatched) {
		out.push({ start: from, end: at });
		from = at + 1;
	}
	out.push({ start: from, end });
	return out;
}

/** The stretches of bare math in `text`, in order and non-overlapping, that
 *  must render left-to-right as one unit inside right-to-left prose. A
 *  stretch qualifies when it is made of Latin/Greek letters, digits,
 *  operators, brackets and spaces, carries at least one digit, operator or
 *  bracket (so plain English words keep ordinary bidi), and is not a lone
 *  plain number (which already renders correctly). */
export function mathRuns(text: string): TextRange[] {
	const runs: TextRange[] = [];
	for (const candidate of candidates(text).flatMap((range) => splitUnmatched(text, range))) {
		let { start, end } = candidate;
		while (start < end && !validStart(text, start)) start++;
		while (end > start && !validEnd(text[end - 1]!)) end--;
		if (start >= end) continue;
		const body = text.slice(start, end);
		const evidence = [...body].some((ch) => DIGIT.test(ch) || OPEN.includes(ch) || CLOSE.includes(ch) || OPERATORS.includes(ch));
		if (!evidence || PLAIN_NUMBER.test(body)) continue;
		runs.push({ start, end });
	}
	return runs;
}

/** The direction of a paragraph: its first strong letter outside `skip`
 *  (formulas, given as math runs) and outside MATH_ATOMs. Null when it has
 *  no such letter (only numbers, symbols or math). */
export function firstStrongDir(text: string, skip: readonly TextRange[] = mathRuns(text)): TextDir | null {
	let r = 0;
	for (let i = 0; i < text.length; i++) {
		while (r < skip.length && skip[r]!.end <= i) r++;
		if (r < skip.length && skip[r]!.start <= i) {
			i = skip[r]!.end - 1;
			continue;
		}
		const ch = text[i]!;
		if (ch === MATH_ATOM) continue;
		if (RTL.test(ch)) return "rtl";
		if (LETTER.test(ch) && !isLoneMathLetter(text, i)) return "ltr";
	}
	return null;
}

/** A Latin/Greek letter standing alone — "x", "J", "m*", "f'", "x1" — is a
 *  math symbol, not a word, so it never decides a paragraph's direction
 *  (owner, 2026-12-02: "x הוא חיובי" is Hebrew). English still opens with a
 *  real word ("I think…", "a set…" go on to "think", "set"). */
function isLoneMathLetter(text: string, i: number): boolean {
	return MATH_LETTER.test(text[i]!) && !LETTER.test(text[i - 1] ?? "") && !LETTER.test(text[i + 1] ?? "");
}

const SOURCE_MATH = /\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|`[^`\n]*`/g;

/** The direction of a markdown/LaTeX source string (e.g. a label beside
 *  rendered markdown): formulas and inline code count as atoms. Null unless
 *  the text holds right-to-left letters, so English stays untouched. */
export function sourceDir(source: string): TextDir | null {
	if (!hasRtl(source)) return null;
	return firstStrongDir(source.replace(SOURCE_MATH, MATH_ATOM));
}
