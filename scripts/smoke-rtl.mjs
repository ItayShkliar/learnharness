/** Real-browser proof that Hebrew (right-to-left) prose with math lays out
 * right (owner, 2026-12-02; src/core/bidi.ts, components/md-bidi.ts).
 *
 * Run: npm run build && node scripts/smoke-rtl.mjs [--out <dir>]
 *
 * - Starts `next start` on the existing production build (it never builds)
 *   with disposable copies of tests/fixtures/golden-data plus one seeded chat:
 *   a Hebrew learner message and a Hebrew teacher reply mixing formulas and
 *   bare math, followed by an English paragraph. Stops only its own server.
 * - Drives headless Chrome (CHROME_PATH overrides the installed channel).
 * - Checks: Hebrew paragraphs, list items and the learner's Hebrew line end
 *   at the right edge; every formula and bare-math run reads left-to-right
 *   in its authored order (5, -, 3, =, 2 — never 2 = 3 - 5) and sits where
 *   the Hebrew sentence puts it; the English paragraph is unchanged.
 * - Evidence (screenshot + results.json) stays in the out dir.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = path.resolve(import.meta.dirname, "..");
const outArg = process.argv.indexOf("--out");
const out = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), "lh-rtl-"));
const home = fs.mkdtempSync(path.join(os.tmpdir(), "lh-rtl-home-"));
const FIXTURE_CHAT = "chat_mv27rrra_feff23b6";
const RTL_CHAT = "chat_smokertl_hebrewmath";

const USER_TEXT = "נקבל 5 - 3 = 2 ולכן x^2 - 4 = 0";
const BRACKETS_LINE = "ונוכיח אותו (משפט 2.3 בסיכום, עמ' 6–7). מהמונוטוניות (J מוכלת ב-[0,1]) מקבלים:";
const STARRED_LINE = 'm* של כל קבוצה היא אינפימום. ניתן לקבוצה ה-n "מרווח טעות" של ε (שוב הטור).';
/** What a right-to-left reader meets, right to left: the logical text with
 *  each left-to-right stretch reversed (brackets are mirrored glyphs, so the
 *  characters themselves stay put). Whitespace is ignored. */
const READING = {
	brackets: "ונוכיח אותו (משפט 3.2 בסיכום, עמ' 7–6). מהמונוטוניות (J מוכלת ב-]1,0[) מקבלים:",
	starred: '*m של כל קבוצה היא אינפימום. ניתן לקבוצה ה-n "מרווח טעות" של ε (שוב הטור).',
};

const REPLY = [
	"בוא נפתור את המשוואה $x^2 - 4 = 0$ צעד אחר צעד.",
	"",
	"נקבל 5 - 3 = 2 ולכן $x$ = 2 הוא הפתרון.",
	"",
	"- ראשון: $a + b$",
	"- שני: 7 × 8 = 56",
	"",
	"Let's check in English: 5 - 3 = 2.",
	"",
	// Real lines the owner saw broken (2026-12-02): brackets that close a
	// Hebrew aside after a number, and a paragraph opening with m*.
	BRACKETS_LINE,
	"",
	STARRED_LINE.replace("*", "\\*"),
].join("\n");

const results = [];
const failures = [];
const consoleErrors = [];
let server;
let serverLogs = "";

function record(label, ok, detail) {
	results.push({ label, ok, detail });
	if (!ok) failures.push({ label, detail });
	console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `: ${JSON.stringify(detail)}`}`);
}

async function freePort() {
	const listener = net.createServer();
	listener.listen(0, "127.0.0.1");
	await once(listener, "listening");
	const port = listener.address().port;
	await new Promise((resolve) => listener.close(resolve));
	return port;
}

function seedData() {
	const data = path.join(home, "data");
	fs.cpSync(path.join(root, "tests/fixtures/golden-data"), data, { recursive: true });
	const chat = JSON.parse(fs.readFileSync(path.join(data, "chats", `${FIXTURE_CHAT}.json`), "utf8"));
	const user = chat.messages.find((m) => m.role === "user");
	const assistant = chat.messages.find((m) => m.role === "assistant" && m.content?.some((p) => p.type === "text"));
	assert.ok(user && assistant, "fixture has a user message and an assistant text message to copy");
	chat.messages = [
		{ ...user, id: "msg_smokertl_user", content: USER_TEXT },
		{ ...assistant, id: "msg_smokertl_reply", content: [{ type: "text", text: REPLY }], stopReason: "stop", rawStopReason: "stop", timestamp: user.timestamp + 1 },
	];
	chat.turns = [];
	delete chat.tree;
	chat.id = RTL_CHAT;
	chat.title = "RTL math smoke";
	fs.writeFileSync(path.join(data, "chats", `${RTL_CHAT}.json`), JSON.stringify(chat));
	return data;
}

async function startServer(data) {
	if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) throw new Error("No production build: run `npm run build` first.");
	const port = await freePort();
	const env = { ...process.env, NODE_ENV: "production", LH_DATA_DIR: data, LH_AUTH_FILE: path.join(home, "auth.json"), LH_IGNORE_ENV_KEYS: "1", NEXT_TELEMETRY_DISABLED: "1" };
	server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
	server.stdout.on("data", (d) => (serverLogs += d));
	server.stderr.on("data", (d) => (serverLogs += d));
	const origin = `http://127.0.0.1:${port}`;
	const deadline = Date.now() + 90_000;
	for (;;) {
		if (server.exitCode !== null) throw new Error(`Server exited: ${serverLogs}`);
		try {
			if ((await fetch(`${origin}/api/chats`)).ok) return origin;
		} catch {}
		if (Date.now() > deadline) throw new Error(`Server never answered: ${serverLogs}`);
		await new Promise((r) => setTimeout(r, 500));
	}
}

async function stopServer() {
	if (!server || server.exitCode !== null) return;
	const exited = once(server, "exit");
	server.kill("SIGTERM");
	const timer = setTimeout(() => server.kill("SIGKILL"), 5000);
	await exited;
	clearTimeout(timer);
}

/** Everything measured in one page pass (helpers must live in the page). */
async function measure(page) {
	return page.evaluate(() => {
		const SLACK = 2;
		/** Left x of every visible non-space character under `el`, DOM order. */
		const glyphs = (el) => {
			const xs = [];
			const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
			const range = document.createRange();
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				for (let i = 0; i < node.data.length; i++) {
					if (/\s|​/.test(node.data[i])) continue;
					range.setStart(node, i);
					range.setEnd(node, i + 1);
					const rect = [...range.getClientRects()].find((r) => r.width > 0);
					if (rect) xs.push({ ch: node.data[i], x: rect.left });
				}
			}
			return xs;
		};
		const increasing = (xs) => xs.every((g, i) => i === 0 || g.x > xs[i - 1].x - 0.5);
		/** Where the element's text ends relative to its content box. */
		const edges = (el) => {
			const range = document.createRange();
			range.selectNodeContents(el);
			const text = range.getBoundingClientRect();
			const box = el.getBoundingClientRect();
			const cs = getComputedStyle(el);
			return {
				leftGap: text.left - (box.left + parseFloat(cs.paddingLeft)),
				rightGap: box.right - parseFloat(cs.paddingRight) - text.right,
			};
		};
		const wordRect = (el, word) => {
			const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				const i = node.data.indexOf(word);
				if (i < 0) continue;
				const range = document.createRange();
				range.setStart(node, i);
				range.setEnd(node, i + word.length);
				return range.getBoundingClientRect();
			}
			return null;
		};

		/** The characters in right-to-left visual order (one line). */
		const reading = (el) => glyphs(el).sort((a, b) => b.x - a.x).map((g) => g.ch).join("");
		const reply = document.querySelector(".lh-source-passage");
		const paragraphs = [...reply.querySelectorAll("p")];
		const [intro, result, english, brackets, starred] = paragraphs;
		const introFormula = intro.querySelector(".katex-html");
		const resultRuns = [...result.querySelectorAll(".lh-math-run")];
		const bare = resultRuns.find((r) => r.textContent.includes("5 - 3 = 2"));
		const joined = resultRuns.find((r) => r.querySelector(".katex"));
		const items = [...reply.querySelectorAll("li")];
		const userText = document.querySelector("[data-testid=user-message] .lh-bidi-plain");
		const userRuns = [...userText.querySelectorAll(".lh-math-run")];
		const firstWord = wordRect(result, "נקבל");
		const userFirstWord = wordRect(userText, "נקבל");
		return {
			SLACK,
			intro: { dir: getComputedStyle(intro).direction, ...edges(intro), formula: glyphs(introFormula), formulaOrdered: increasing(glyphs(introFormula)) },
			result: {
				dir: getComputedStyle(result).direction, ...edges(result),
				bare: bare?.textContent, bareGlyphs: bare && glyphs(bare), bareOrdered: !!bare && increasing(glyphs(bare)),
				bareLeftOfFirstWord: !!bare && bare.getBoundingClientRect().right <= firstWord.left + SLACK,
				joined: joined?.textContent, joinedOrdered: !!joined && increasing(glyphs(joined)),
			},
			items: items.map((li) => ({ dir: getComputedStyle(li).direction, ...edges(li), ordered: [...li.querySelectorAll(".lh-math-run, .katex-html")].every((n) => increasing(glyphs(n))) })),
			brackets: { dir: brackets.getAttribute("dir"), reading: reading(brackets) },
			starred: { dir: starred.getAttribute("dir"), reading: reading(starred) },
			english: { dir: english.getAttribute("dir"), direction: getComputedStyle(english).direction, ...edges(english), runs: english.querySelectorAll(".lh-math-run").length, ordered: increasing(glyphs(english).filter((g) => /[0-9=-]/.test(g.ch))) },
			user: {
				unicodeBidi: getComputedStyle(userText).unicodeBidi, ...edges(userText),
				runs: userRuns.map((r) => ({ text: r.textContent, ordered: increasing(glyphs(r)) })),
				runsLeftOfFirstWord: userRuns.every((r) => r.getBoundingClientRect().right <= userFirstWord.left + SLACK),
			},
		};
	});
}

async function main() {
	fs.mkdirSync(out, { recursive: true });
	const origin = await startServer(seedData());
	const browser = await puppeteer.launch({
		headless: true,
		...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }),
		defaultViewport: { width: 1400, height: 1200 },
		args: process.platform === "linux" ? ["--no-sandbox"] : [],
	});
	try {
		const page = await browser.newPage();
		page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
		page.on("pageerror", (e) => consoleErrors.push(e.message));
		await page.goto(`${origin}/chat/${RTL_CHAT}`, { waitUntil: "load", timeout: 120_000 });
		await page.waitForSelector(".lh-source-passage .katex", { timeout: 60_000 });
		await page.waitForSelector("[data-testid=user-message]", { timeout: 60_000 });
		await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
		const m = await measure(page);
		const S = m.SLACK;

		record("Hebrew paragraph is RTL and ends at the right edge", m.intro.dir === "rtl" && m.intro.rightGap < S && m.intro.leftGap > 20, m.intro);
		record("formula inside Hebrew reads left-to-right (x² − 4 = 0)", m.intro.formulaOrdered && m.intro.formula.map((g) => g.ch).join("").startsWith("x2"), m.intro.formula);
		record("bare 5 - 3 = 2 stays in order", m.result.bare === "5 - 3 = 2" && m.result.bareOrdered, m.result.bareGlyphs);
		record("bare math sits after (left of) the sentence's first Hebrew word", m.result.bareLeftOfFirstWord, m.result);
		record("$x$ = 2 reads as one left-to-right unit", m.result.joinedOrdered && /x\s*=\s*2$/.test(m.result.joined ?? ""), m.result.joined);
		// list-inside: the bullet itself sits at the right edge, so the text
		// ends one marker-width (~22px) in from it — never out at the left.
		record("Hebrew list items are RTL, right-aligned, math in order", m.items.length === 2 && m.items.every((li) => li.dir === "rtl" && li.rightGap < 40 && li.leftGap > 200 && li.ordered), m.items);
		const flat = (text) => text.replace(/\s+/g, "");
		record("brackets closing a Hebrew aside stay with the aside", m.brackets.dir === "rtl" && m.brackets.reading === flat(READING.brackets), m.brackets);
		record("a paragraph opening with m* is Hebrew; its quotes stay with their words", m.starred.dir === "rtl" && m.starred.reading === flat(READING.starred), m.starred);
		record("English paragraph unchanged: no dir, left-aligned, no runs, in order", m.english.dir === null && m.english.direction === "ltr" && m.english.leftGap < S && m.english.runs === 0 && m.english.ordered, m.english);
		record("learner's Hebrew line takes its own direction and ends at the right edge", m.user.unicodeBidi === "plaintext" && m.user.rightGap < S && m.user.leftGap > 20, m.user);
		record("learner's bare math runs stay in order and inside the sentence", m.user.runs.map((r) => r.text).join("|") === "5 - 3 = 2|x^2 - 4 = 0" && m.user.runs.every((r) => r.ordered) && m.user.runsLeftOfFirstWord, m.user.runs);

		const hydration = consoleErrors.filter((e) => /hydrat|Minified React error #(418|419|421|422|423|425)\b/i.test(e));
		record("no hydration errors", hydration.length === 0, hydration);
		await page.screenshot({ path: path.join(out, "rtl-chat.png"), fullPage: true });
	} finally {
		await browser.close();
		await stopServer();
		fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ failures, results, consoleErrors }, null, 2));
		fs.rmSync(home, { recursive: true, force: true });
	}
	console.log(`\n${failures.length ? `FAILED: ${failures.length} checks` : "All RTL checks passed"}. Evidence: ${out}`);
	process.exitCode = failures.length ? 1 : 0;
}

main().catch(async (error) => {
	console.error(error);
	await stopServer();
	process.exitCode = 1;
});
