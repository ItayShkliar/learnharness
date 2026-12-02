import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { firstStrongDir, hasRtl, MATH_ATOM, mathRuns, sourceDir } from "../src/core/bidi.ts";

const runs = (text: string) => mathRuns(text).map(({ start, end }) => text.slice(start, end));

describe("hasRtl", () => {
	it("detects Hebrew and Arabic, not Latin, CJK or digits", () => {
		assert.equal(hasRtl("נקבל"), true);
		assert.equal(hasRtl("مرحبا"), true);
		assert.equal(hasRtl("Hello 5 - 3 = 2"), false);
		assert.equal(hasRtl("이라고 하자 数学"), false);
	});
});

describe("mathRuns", () => {
	it("keeps a bare equation inside Hebrew as one run", () => {
		assert.deepEqual(runs("נקבל 5 - 3 = 2 ולכן"), ["5 - 3 = 2"]);
		assert.deepEqual(runs("הפתרון של x^2 - 4 = 0 הוא"), ["x^2 - 4 = 0"]);
	});

	it("takes function calls and bracketed tuples whole", () => {
		assert.deepEqual(runs("נגזור את f(x) עכשיו"), ["f(x)"]);
		assert.deepEqual(runs("הנקודה (1, 2) על הישר"), ["(1, 2)"]);
	});

	it("never takes a bracket that belongs to the Hebrew around it", () => {
		assert.deepEqual(runs("לקבוצות (שאלה 5 בתרגיל 1) ולמרחב"), []);
		assert.deepEqual(runs("כאן האיחוד ידוע (מידה 1), ולכן"), []);
		assert.deepEqual(runs("מהמונוטוניות (J מוכלת ב-[0,1]) מקבלים"), ["[0,1]"]);
		assert.deepEqual(runs("(x+1 הוא"), ["x+1"]);
		assert.deepEqual(runs("ברור כי היא ב-NP)"), []);
	});

	it("keeps balanced brackets, including half-open intervals", () => {
		assert.deepEqual(runs("בקטע [0,1) כלומר"), ["[0,1)"]);
		assert.deepEqual(runs("נחשב f(g(x)) עכשיו"), ["f(g(x))"]);
		assert.deepEqual(runs("(הערה: f(x) = 2)"), ["f(x) = 2"]);
	});

	it("leaves sentence punctuation outside the run", () => {
		assert.deepEqual(runs("ולכן x = 2."), ["x = 2"]);
		assert.deepEqual(runs("קיבלנו x = 2, ולכן"), ["x = 2"]);
		assert.deepEqual(runs("x = 2. y = 3"), ["x = 2", "y = 3"]);
	});

	it("does not join a comma-separated list of numbers outside brackets", () => {
		assert.deepEqual(runs("המספרים 1, 2 ו-3"), []);
	});

	it("keeps a Hebrew prefix's hyphen with the prefix but takes a free minus sign", () => {
		assert.deepEqual(runs("ב-5 צעדים"), []);
		assert.deepEqual(runs("ב-x+1 צעדים"), ["x+1"]);
		assert.deepEqual(runs("נקבל -3 בסוף"), ["-3"]);
		assert.deepEqual(runs("נקבל −3 בסוף"), ["−3"]);
	});

	it("skips plain numbers and plain English words", () => {
		assert.deepEqual(runs("בשנת 2026 למדנו"), []);
		assert.deepEqual(runs("המספר 3.14 קרוב"), []);
		assert.deepEqual(runs("The word שלום means hello"), []);
	});

	it("takes a starred symbol whole", () => {
		assert.deepEqual(runs("m* של כל קבוצה"), ["m*"]);
		assert.deepEqual(runs("המידה החיצונית m*(A) קטנה"), ["m*(A)"]);
	});

	it("takes percentages and factorials, which need their sign kept on the right side", () => {
		assert.deepEqual(runs("עלייה של 5% בשנה"), ["5%"]);
		assert.deepEqual(runs("נחשב 5! עכשיו"), ["5!"]);
	});

	it("extends a run across formula atoms but never makes one from atoms alone", () => {
		assert.deepEqual(runs(`${MATH_ATOM} = 2 הוא`), [`${MATH_ATOM} = 2`]);
		assert.deepEqual(runs(`${MATH_ATOM} + ${MATH_ATOM} שווה`), [`${MATH_ATOM} + ${MATH_ATOM}`]);
		assert.deepEqual(runs(`${MATH_ATOM}, ${MATH_ATOM} ו-${MATH_ATOM}`), []);
		assert.deepEqual(runs(`נקבל ${MATH_ATOM}.`), []);
	});

	it("never crosses a line break", () => {
		assert.deepEqual(runs("x = 2\ny = 3"), ["x = 2", "y = 3"]);
	});

	it("returns Greek-letter formulas", () => {
		assert.deepEqual(runs("הזווית α + β = 90° במשולש"), ["α + β = 90°"]);
	});
});

describe("firstStrongDir", () => {
	it("reads the direction from prose, skipping formulas", () => {
		assert.equal(firstStrongDir("נקבל 5 - 3 = 2"), "rtl");
		assert.equal(firstStrongDir("x = 2 הוא הפתרון"), "rtl");
		assert.equal(firstStrongDir(`${MATH_ATOM} הוא חיובי`), "rtl");
		assert.equal(firstStrongDir("The word שלום means hello"), "ltr");
		assert.equal(firstStrongDir("Let's check in English."), "ltr");
	});

	it("skips lone math letters, which are not words (owner, 2026-12-02)", () => {
		assert.equal(firstStrongDir("x הוא חיובי"), "rtl");
		assert.equal(firstStrongDir("J מוכלת ב-[0,1]"), "rtl");
		assert.equal(firstStrongDir("m* של כל קבוצה היא אינפימום"), "rtl");
		assert.equal(firstStrongDir("f' היא הנגזרת"), "rtl");
		assert.equal(firstStrongDir("x1 הוא האיבר הראשון"), "rtl");
		// English still starts with a real word.
		assert.equal(firstStrongDir("I think שלום is a word"), "ltr");
		assert.equal(firstStrongDir("a set A is open"), "ltr");
	});

	it("returns null when there is no prose letter", () => {
		assert.equal(firstStrongDir("5 - 3 = 2"), null);
		assert.equal(firstStrongDir(MATH_ATOM), null);
		assert.equal(firstStrongDir(""), null);
	});
});

describe("sourceDir", () => {
	it("is null for text without right-to-left letters", () => {
		assert.equal(sourceDir("The slope is $m = 2$."), null);
	});

	it("skips dollar, legacy-delimiter and code spans", () => {
		assert.equal(sourceDir("$x$ הוא חיובי"), "rtl");
		assert.equal(sourceDir("$$x^2$$ ולכן"), "rtl");
		assert.equal(sourceDir(String.raw`\(x\) הוא חיובי`), "rtl");
		assert.equal(sourceDir("`len` היא פונקציה"), "rtl");
		assert.equal(sourceDir("Note: המילה"), "ltr");
	});
});
