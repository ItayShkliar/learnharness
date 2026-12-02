import React from "react";
(globalThis as { React?: typeof React }).React = React;
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { MessageResponse, ToolContentResponse } from "../components/ai-elements/message.tsx";
import { PathText } from "../components/file-path-chip.tsx";
import { QuestionPreview } from "../components/question-preview.tsx";

const render = (element: React.ReactElement) =>
	parseHTML(`<html><body>${renderToStaticMarkup(element)}</body></html>`).document;
const md = (source: string) => render(<MessageResponse>{source}</MessageResponse>);
const runs = (root: ParentNode) => [...root.querySelectorAll(".lh-math-run")].map((node) => node.textContent);

describe("right-to-left markdown", () => {
	it("gives a Hebrew paragraph dir=rtl and leaves an English one untouched", () => {
		const document = md("בוא נפתור את המשוואה.\n\nLet's check in English.");
		const [hebrew, english] = [...document.querySelectorAll("p")];
		assert.equal(hebrew!.getAttribute("dir"), "rtl");
		assert.equal(english!.hasAttribute("dir"), false);
	});

	it("renders English-only markdown exactly as before (no dir, no runs)", () => {
		const document = md("# Title\n\n- a = 1\n- b\n\n> quote 5 - 3 = 2\n\n| x | y |\n|---|---|\n| 1 | f(x) |");
		assert.equal(document.querySelectorAll("[dir]").length, 0);
		assert.deepEqual(runs(document), []);
	});

	it("isolates a bare equation inside Hebrew prose", () => {
		const document = md("נקבל 5 - 3 = 2 ולכן x^2 - 4 = 0.");
		assert.deepEqual(runs(document), ["5 - 3 = 2", "x^2 - 4 = 0"]);
		for (const run of document.querySelectorAll(".lh-math-run")) assert.equal(run.getAttribute("dir"), "ltr");
		assert.equal(document.body.textContent.trim(), "נקבל 5 - 3 = 2 ולכן x^2 - 4 = 0.");
	});

	it("takes the direction from prose, skipping a leading formula", () => {
		const document = md("$x^2$ הוא תמיד חיובי");
		assert.equal(document.querySelector("p")!.getAttribute("dir"), "rtl");
		assert.ok(document.querySelector(".katex[data-tex]"));
		// A lone formula is isolated by CSS, not wrapped again.
		assert.deepEqual(runs(document), []);
	});

	it("reads a paragraph opening with a bare symbol as Hebrew (quotes stay with their words)", () => {
		const document = md('m\\* של כל קבוצה היא אינפימום. ניתן לקבוצה ה-n "מרווח טעות" של ε חלקי 2 בחזקת n (שוב הטור ההנדסי), ונבחר:');
		assert.equal(document.querySelector("p")!.getAttribute("dir"), "rtl");
		assert.deepEqual(runs(document), ["m*"]);
	});

	it("joins a formula and the bare math beside it into one run", () => {
		const document = md("$x$ = 2 הוא הפתרון");
		const run = document.querySelector(".lh-math-run")!;
		assert.ok(run.querySelector(".katex[data-tex='x']"));
		assert.ok(run.textContent.endsWith("= 2"));
	});

	it("flips lists, quotes and tables, keeping an English item left-to-right", () => {
		const document = md("- ראשון 1 + 1\n- English item\n\n> ציטוט\n\n| עמודה | ערך |\n|---|---|\n| א | 5 |");
		assert.equal(document.querySelector("ul")!.getAttribute("dir"), "rtl");
		const items = [...document.querySelectorAll("li")];
		assert.equal(items[0]!.getAttribute("dir"), "rtl");
		assert.equal(items[1]!.getAttribute("dir"), "ltr");
		assert.equal(document.querySelector("blockquote")!.getAttribute("dir"), "rtl");
		assert.equal(document.querySelector("table")!.getAttribute("dir"), "rtl");
		assert.equal(document.querySelector('[data-testid="md-table"]')!.getAttribute("dir"), "rtl");
		assert.deepEqual(runs(document), ["1 + 1"]);
	});

	it("leaves inline code and code blocks alone", () => {
		const document = md("השתמש ב-`len(x) + 1` כאן\n\n```\nx = 5 - 3\n```");
		assert.deepEqual(runs(document), []);
		assert.equal(document.querySelector("pre")!.hasAttribute("dir"), false);
	});

	it("keeps display math intact in a Hebrew message", () => {
		const document = md("הנוסחה היא:\n\n$$\nx = \\frac{-b}{2a}\n$$\n\nוזהו.");
		assert.ok(document.querySelector(".katex-display .katex[data-tex]"));
		assert.equal(document.querySelectorAll("p[dir=rtl]").length, 2);
	});

	it("applies to tool content (questions, Why) through the same pipeline", () => {
		const document = render(<ToolContentResponse>{"כמה זה 7 × 8?"}</ToolContentResponse>);
		assert.equal(document.querySelector("p")!.getAttribute("dir"), "rtl");
		assert.deepEqual(runs(document), ["7 × 8"]);
	});

	it("puts a right-to-left callout on the right", () => {
		const document = md("> [!IMPORTANT]\n> רעיון מרכזי");
		const callout = document.querySelector('[data-testid="md-callout"]')!;
		assert.equal(callout.getAttribute("dir"), "rtl");
		assert.ok(callout.className.includes("ml-auto"));
	});
});

describe("right-to-left question preview", () => {
	it("marks the teaser line and isolates its bare math", () => {
		const document = render(<QuestionPreview>{"כמה זה 5 - 3?"}</QuestionPreview>);
		assert.ok(document.querySelector('[dir="rtl"]'));
		assert.deepEqual(runs(document), ["5 - 3"]);
	});
});

describe("right-to-left learner text (PathText)", () => {
	it("isolates bare math when the text holds Hebrew", () => {
		const document = render(<p><PathText text={"נקבל 5 - 3 = 2 ולכן"} /></p>);
		assert.deepEqual(runs(document), ["5 - 3 = 2"]);
		assert.equal(document.body.textContent, "נקבל 5 - 3 = 2 ולכן");
	});

	it("leaves English text untouched", () => {
		const document = render(<p><PathText text={"we get 5 - 3 = 2"} /></p>);
		assert.deepEqual(runs(document), []);
		assert.equal(document.querySelector("p")!.innerHTML, "we get 5 - 3 = 2");
	});
});
