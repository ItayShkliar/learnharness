import type { Element, ElementContent, Root, Text } from "hast";
import { firstStrongDir, hasRtl, MATH_ATOM, mathRuns, type TextDir } from "@/src/core";

/**
 * Right-to-left prose with math (owner, 2026-12-02; helpers in
 * src/core/bidi.ts). Two jobs, both only where right-to-left letters occur —
 * English-only markdown comes out exactly as before:
 *
 *  1. Direction per block. Every paragraph, heading, list, list item, quote,
 *     table and cell holding RTL letters gets `dir` from its first strong
 *     letter, formulas skipped ("$x$ הוא חיובי" is RTL). A block inside an
 *     RTL block gets an explicit `dir` too, so an English item in a Hebrew
 *     list stays left-to-right.
 *  2. Bare math stays in order. In those blocks each stretch of bare math
 *     ("5 - 3 = 2", "$x$ = 2") is wrapped in `span.lh-math-run[dir=ltr]` —
 *     an isolate — so the bidi algorithm cannot reorder its pieces.
 *     Formulas and inline code are isolated by CSS (globals.css).
 *
 * Runs in Streamdown's rehype list after the punctuation glue and BEFORE
 * rehype-katex (appended after the list), so inline math is still a
 * `code.math-inline` element here; KaTeX renders it in place, inside any
 * run that holds it.
 */
export const MATH_RUN_CLASS = "lh-math-run";

/** Blocks that take their own direction. */
const BLOCKS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "ul", "ol", "blockquote", "table", "th", "td", "dt", "dd"]);
/** Blocks whose direct children are inline content (runs are wrapped there). */
const INLINE_HOLDERS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "th", "td", "dt", "dd"]);
/** Containers that only group blocks (their text is whitespace). */
const STRUCTURE = new Set(["thead", "tbody", "tfoot", "tr", "dl"]);

function classes(node: Element): unknown[] {
	const cls = node.properties?.className;
	return Array.isArray(cls) ? cls : [];
}

/** Inline formula, inline code, or a glued group holding one: already an
 *  LTR isolate (CSS) — one opaque atom of a run. */
function isAtom(node: Element): boolean {
	if (node.tagName === "code") return true;
	const cls = classes(node);
	return cls.includes("math-inline") || cls.includes("katex") || cls.includes("lh-nobreak") || cls.includes(MATH_RUN_CLASS);
}

/** A GitHub alert marker ("> [!IMPORTANT]", md-blocks.tsx) is syntax, not
 *  math or prose: never wrapped, never deciding a direction. */
const ALERT_MARKER = /\[!(?:note|tip|important|warning|caution)\]/gi;
const isAlertMarker = (text: string) => /^\[!(?:note|tip|important|warning|caution)\]$/i.test(text);

const isBreak = (node: Element) => node.tagName === "br" || node.tagName === "pre" || node.tagName === "img" || BLOCKS.has(node.tagName) || STRUCTURE.has(node.tagName);

/** The text a node contributes: atoms as MATH_ATOM, breaks as newlines. */
function flatten(node: ElementContent): string {
	if (node.type === "text") return node.value;
	if (node.type !== "element") return "";
	if (isAtom(node)) return MATH_ATOM;
	const inner = node.children.map(flatten).join("");
	return isBreak(node) ? `\n${inner}\n` : inner;
}

/** Wrap the bare-math runs among `parent`'s direct children, then descend
 *  into inline children (emphasis, links) not swallowed by a run. A run
 *  whose edge falls inside a non-text child is left alone at this level. */
function wrapRuns(parent: Element) {
	const kids = parent.children;
	const parts = kids.map(flatten);
	const offsets: number[] = [];
	let total = 0;
	for (const part of parts) {
		offsets.push(total);
		total += part.length;
	}
	const text = parts.join("");
	const locate = (pos: number) => {
		let i = offsets.length - 1;
		while (i > 0 && offsets[i]! > pos) i--;
		return i;
	};
	const wrapped = new Set<ElementContent>();
	// Last run first: splitting a node never moves an earlier run's nodes.
	for (const { start, end } of mathRuns(text).filter((run) => !isAlertMarker(text.slice(run.start, run.end))).reverse()) {
		const first = locate(start);
		const last = locate(end - 1);
		const startNode = kids[first]!;
		const endNode = kids[last]!;
		const startAt = start - offsets[first]!;
		const endAt = end - offsets[last]!;
		if (startNode.type !== "text" && startAt !== 0) continue;
		if (endNode.type !== "text" && endAt !== parts[last]!.length) continue;
		// A lone formula/code element is already isolated by CSS.
		if (first === last && startNode.type !== "text") continue;
		const before = startNode.type === "text" ? startNode.value.slice(0, startAt) : "";
		const after = endNode.type === "text" ? endNode.value.slice(endAt) : "";
		const inner: ElementContent[] = [];
		for (let i = first; i <= last; i++) {
			const node = kids[i]!;
			if (node.type !== "text") {
				inner.push(node);
				continue;
			}
			const from = i === first ? startAt : 0;
			const to = i === last ? endAt : node.value.length;
			inner.push({ type: "text", value: node.value.slice(from, to) } satisfies Text);
		}
		const span: Element = { type: "element", tagName: "span", properties: { dir: "ltr", className: [MATH_RUN_CLASS] }, children: inner };
		wrapped.add(span);
		const replacement: ElementContent[] = [
			...(before ? [{ type: "text", value: before } satisfies Text] : []),
			span,
			...(after ? [{ type: "text", value: after } satisfies Text] : []),
		];
		kids.splice(first, last - first + 1, ...replacement);
	}
	for (const child of kids) {
		if (child.type !== "element" || wrapped.has(child) || isAtom(child) || isBreak(child)) continue;
		wrapRuns(child);
	}
}

function walk(node: Root | Element, inherited: TextDir | null) {
	for (const child of node.children) {
		if (child.type !== "element") continue;
		if (child.tagName === "pre" || isAtom(child)) continue;
		if (!BLOCKS.has(child.tagName)) {
			walk(child, inherited);
			continue;
		}
		const text = child.children.map(flatten).join("").replace(ALERT_MARKER, "");
		const rtl = hasRtl(text);
		const dir = firstStrongDir(text);
		if (dir && (rtl || inherited === "rtl")) child.properties = { ...child.properties, dir };
		if (rtl && INLINE_HOLDERS.has(child.tagName)) wrapRuns(child);
		walk(child, (child.properties?.dir as TextDir | undefined) ?? inherited);
	}
}

/** The rehype plugin (unified attacher). */
export function rehypeBidi() {
	return (tree: Root) => walk(tree, null);
}
