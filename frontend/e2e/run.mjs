// Runs the built app in a real browser: npm run e2e
// Two halves run side by side, each with its own server and temporary library, using
// the Edge or Chrome already on this computer.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const part = process.argv[2];
if (!part) {
  const run = (name) =>
    new Promise((done) => {
      const child = spawn(process.execPath, [import.meta.filename, name], { stdio: "inherit" });
      child.once("exit", done);
    });
  const codes = await Promise.all(["sync", "pdf"].map(run));
  process.exit(codes.some(Boolean) ? 1 : 0);
}

const root = resolve(import.meta.dirname, "../..");
const python = join(root, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const work = mkdtempSync(join(tmpdir(), "booktracker-e2e-"));
const shots = process.env.SHOTS;
const PORT = part === "sync" ? "8124" : "8125";
let dataFolder = "data";
const base = `http://127.0.0.1:${PORT}`;
const epub = join(work, "Desert - Ann Author.epub");
execFileSync(python, [join(import.meta.dirname, "fixtures.py"), work]);

let server;
async function startServer() {
  server = spawn(python, ["-m", "booktracker"], {
    cwd: join(root, "backend"),
    env: { ...process.env, BOOKTRACKER_PORT: PORT, BOOKTRACKER_DATA: join(work, dataFolder) },
    stdio: "ignore",
  });
  for (let tries = 0; tries < 100; tries += 1) {
    if (await fetch(`${base}/api/moon`).then((reply) => reply.ok, () => false)) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error("The server didn't start");
}
const stopServer = () =>
  new Promise((done) => {
    server.once("exit", done);
    server.kill();
  });

// Windows can hold files open for a moment after a program ends.
const remove = (path) => rmSync(path, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });

const channel = process.env.BROWSER ?? (process.platform === "win32" ? "msedge" : "chrome");
const browser = await chromium.launch({ channel });
const errors = [];
let failures = 0;

async function device(options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());
  return page;
}

async function step(name, page, action) {
  try {
    await action();
    console.log(`ok    ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${name}\n      ${String(error.message).split("\n").slice(0, 6).join("\n      ")}`);
    if (shots && page) await page.screenshot({ path: join(shots, `fail-${part}-${failures}.png`) });
  }
}
const shot = async (page, name) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${name}.png`) });
};
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const foot = (page) => page.locator(".reader-foot").innerText();
const percent = async (page) => Number.parseInt((await foot(page)).match(/(\d+)%/)[1], 10);
const opened = (page) => page.locator(".reader-foot", { hasText: "%" }).waitFor();
const synced = (page) => page.getByRole("link", { name: /^Synced/ }).waitFor();

/** Select text inside the book, as a finger or mouse would. */
const select = (page, selector) =>
  page.evaluate((wanted) => {
    const document = globalThis.document.querySelector(".reader-stage iframe").contentDocument;
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(wanted).firstChild);
    const selection = document.defaultView.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }, selector);

async function syncPart() {
  const laptop = await device({ viewport: { width: 1280, height: 800 } });
  const phone = await device({
    viewport: { width: 390, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  let bookUrl, readUrl;

  await step("an empty library says how to start", laptop, async () => {
    await laptop.goto(base);
    await laptop.getByText("Your library is empty").waitFor();
  });
  await step("adding an EPUB makes a book", laptop, async () => {
    await laptop.goto(`${base}/add`);
    await laptop.getByLabel("EPUB or PDF files").setInputFiles(epub);
    await laptop.getByRole("heading", { name: "Desert", exact: true }).waitFor();
    bookUrl = laptop.url();
  });
  await step("Moon+ notes attach to it", laptop, async () => {
    await laptop.goto(`${base}/settings`);
    await laptop.getByLabel("Moon+ files").setInputFiles(join(work, "desert.mrexpt"));
    await laptop.getByText("2 added").waitFor();
  });
  await step("Goodreads books import", laptop, async () => {
    await laptop.getByLabel("Goodreads CSV file").setInputFiles(join(work, "goodreads.csv"));
    await laptop.getByRole("button", { name: "Import books" }).click();
    await laptop.getByText("5 added").waitFor();
  });
  await step("the book opens, and its scripts don't run", laptop, async () => {
    await laptop.goto(bookUrl);
    await laptop.getByRole("link", { name: "Read", exact: true }).click();
    await opened(laptop);
    readUrl = laptop.url();
    await laptop.getByText("Placed 1 of 2 imported highlights").waitFor();
    await shot(laptop, "reader");
    assert.equal(await laptop.title(), "Book Tracker");
  });
  await step("keys and taps turn pages", laptop, async () => {
    const start = await percent(laptop);
    for (let times = 0; times < 3; times += 1) {
      await laptop.keyboard.press("ArrowRight");
      await pause(250);
    }
    const middle = await percent(laptop);
    assert.ok(middle > start, `${middle} > ${start}`);
    await laptop.mouse.click(1220, 400);
    await pause(400);
    assert.ok((await percent(laptop)) > middle);
  });
  await step("the chapter name is right when chapters share a file", laptop, async () => {
    for (const name of ["Chapter 4", "Chapter 4b"]) {
      await laptop.mouse.click(640, 400);
      await laptop.getByRole("button", { name: "Contents" }).click();
      await laptop.locator(".panel-list").getByText(name, { exact: true }).click();
      await laptop.locator(".reader-foot span").first().getByText(name, { exact: true }).waitFor();
    }
  });
  await step("contents jump to a chapter", laptop, async () => {
    await laptop.mouse.click(640, 400);
    await laptop.getByRole("button", { name: "Contents" }).click();
    await laptop.locator(".panel-list").getByText("Chapter 1", { exact: true }).click();
    await laptop.locator(".reader-foot", { hasText: "Chapter 1" }).waitFor();
    assert.equal(await percent(laptop), 0);
  });
  await step("selected text can be highlighted", laptop, async () => {
    await select(laptop, "i");
    await laptop.getByRole("button", { name: "Highlight green" }).click();
    await laptop.locator(".reader-stage svg rect").first().waitFor({ state: "attached" });
    await shot(laptop, "highlight");
  });
  await step("search finds text despite curly quotes", laptop, async () => {
    await laptop.mouse.click(640, 700);
    await laptop.getByRole("button", { name: "Search", exact: true }).click();
    await laptop.getByLabel("Search for").fill("\"Don't stop");
    await laptop.locator(".reader-panel").getByRole("button", { name: "Search" }).click();
    await laptop.locator(".panel-list button").first().click();
    await laptop.locator(".reader-foot", { hasText: "Chapter 3" }).waitFor();
  });
  await step("the imported highlight is in place, with its note", laptop, async () => {
    await pause(500);
    const box = await laptop.locator(".reader-stage svg rect").first().boundingBox();
    const words = await laptop.evaluate(() => {
      const frame = globalThis.document.querySelector(".reader-stage iframe");
      const paragraph = [...frame.contentDocument.querySelectorAll("p")].find((element) =>
        element.textContent.includes("garden gate"),
      );
      const [a, b] = [frame.getBoundingClientRect(), paragraph.getBoundingClientRect()];
      return { x: a.x + b.x, y: a.y + b.y };
    });
    assert.ok(box.x > words.x && box.x < words.x + 90, "the highlight starts after “He said”");
    assert.ok(Math.abs(box.y - words.y) < 8, "the highlight is on the right line");
    await laptop.mouse.click(box.x + 15, box.y + box.height / 2);
    await laptop.getByRole("dialog", { name: "Highlight" }).waitFor();
    assert.equal(await laptop.getByLabel("Note").inputValue(), "lovely");
    await laptop.getByRole("button", { name: "Done" }).click();
  });
  await step("changing text size keeps the place", laptop, async () => {
    await laptop.mouse.click(640, 760);
    await laptop.getByRole("button", { name: "Display" }).click();
    await laptop.getByRole("button", { name: "Night" }).click();
    for (let times = 0; times < 4; times += 1) {
      await laptop.getByRole("button", { name: "Text size: more" }).click();
      await pause(150);
    }
    await laptop.getByRole("button", { name: "Close panel" }).click();
    await pause(500);
    await shot(laptop, "night");
    const text = await laptop.locator(".reader-bottom").innerText();
    assert.match(text, /Chapter 3/);
  });
  await step("closing saves progress", laptop, async () => {
    await laptop.getByRole("button", { name: "Bookmark this page" }).click();
    await laptop.getByRole("button", { name: "Close book" }).click();
    const heading = await laptop.getByRole("heading", { name: /^Progress/ }).innerText();
    const value = Number.parseInt(heading.match(/\d+/)[0], 10);
    assert.ok(value > 40 && value < 65, heading);
    await shot(laptop, "book");
  });
  await step("recommendations follow ratings", laptop, async () => {
    await laptop.goto(`${base}/discover`);
    await laptop.getByText("Based on 5 books").waitFor();
    const first = laptop.locator(".suggestion").first();
    const title = await first.locator(".book-title").innerText();
    await first.getByRole("button", { name: "Not interested" }).click();
    await pause(200);
    assert.notEqual(await first.locator(".book-title").innerText(), title);
    await pause(800);
    await shot(laptop, "discover");
  });

  await step("the phone receives the library and place", phone, async () => {
    await phone.goto(base);
    await phone.getByRole("link", { name: "Continue" }).waitFor();
    await shot(phone, "phone-home");
    await phone.getByRole("link", { name: "Continue" }).click();
    await opened(phone);
    assert.match(await foot(phone), /Chapter 3/);
    await shot(phone, "phone-reader");
  });
  await step("swiping turns pages on the phone", phone, async () => {
    // Touches go through the browser itself, as a real finger's would.
    const client = await phone.context().newCDPSession(phone);
    const before = await phone.locator(".reader-stage .epub-container").evaluate((e) => e.scrollLeft);
    const touch = (type, x) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y: 400 }],
      });
    await touch("touchStart", 320);
    await touch("touchMove", 200);
    await touch("touchMove", 90);
    await touch("touchEnd");
    await pause(600);
    const after = await phone.locator(".reader-stage .epub-container").evaluate((e) => e.scrollLeft);
    assert.notEqual(after, before);
  });
  await step("no page scrolls sideways on the phone", phone, async () => {
    await synced(phone).catch(() => {});
    for (const path of ["/", "/library", new URL(bookUrl).pathname, "/notes", "/discover", "/stats", "/add", "/settings"]) {
      await phone.goto(base + path);
      await pause(350);
      const extra = await phone.evaluate(
        () => globalThis.document.documentElement.scrollWidth - globalThis.document.documentElement.clientWidth,
      );
      await shot(phone, `phone${path.split("/")[1] ? `-${path.split("/")[1]}` : ""}`);
      assert.ok(extra <= 0, `${path} is ${extra}px too wide`);
    }
  });

  await step("with the computer off, the phone still opens and edits", phone, async () => {
    await phone.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await phone.goto(bookUrl);
    await laptop.goto(bookUrl);
    await synced(laptop);
    await stopServer();
    await phone.goto(bookUrl);
    await phone.getByLabel("Rating").selectOption("4.5");
    await phone.getByLabel("Review").fill("Written on the phone");
    await phone.getByLabel("Review").blur();
    await phone.goto(readUrl);
    await opened(phone);
    await phone.goto(bookUrl);
    assert.equal(await phone.getByLabel("Rating").inputValue(), "4.5");
    await phone.getByRole("link", { name: /waiting/ }).waitFor();
    // Meanwhile, a different review on the laptop.
    await laptop.getByLabel("Review").fill("Written on the laptop");
    await laptop.getByLabel("Review").blur();
    await laptop.getByLabel("Shelf").selectOption("read");
  });
  await step("when it's back, both sets of edits meet", phone, async () => {
    await startServer();
    for (const page of [phone, laptop, phone]) {
      await page.goto(`${base}/settings`);
      await page.getByRole("button", { name: "Sync now" }).click();
      await page.getByText("Everything is synced").waitFor();
    }
    for (const page of [phone, laptop]) {
      await page.getByText("Edited on two devices").waitFor();
      const versions = await page.locator(".versions").innerText();
      assert.match(versions, /Written on the phone/);
      assert.match(versions, /Written on the laptop/);
      await page.goto(bookUrl);
      assert.equal(await page.getByLabel("Rating").inputValue(), "4.5");
      assert.equal(await page.getByLabel("Shelf").inputValue(), "read");
    }
  });
  await step("choosing a version settles it on both", laptop, async () => {
    await laptop.goto(`${base}/settings`);
    await laptop.locator(".versions > div", { hasText: "phone" }).getByRole("button").click();
    await laptop.getByText("Edited on two devices").waitFor({ state: "detached" });
    await synced(laptop);
    await phone.goto(`${base}/settings`);
    await phone.getByText("Everything is synced").waitFor();
    assert.equal(await phone.getByText("Edited on two devices").count(), 0);
    await phone.goto(bookUrl);
    assert.equal(await phone.getByLabel("Review").inputValue(), "Written on the phone");
  });

  await step("a lost library is rebuilt from the devices", laptop, async () => {
    await stopServer();
    dataFolder = "new-data";
    await startServer();
    await laptop.goto(`${base}/settings`);
    await laptop.getByText("Everything is synced").waitFor();
    const saved = await (await fetch(`${base}/api/export`)).json();
    assert.equal(saved.book.length, 6);
    assert.equal(saved.book.find((book) => book.title === "Desert").review, "Written on the phone");
    assert.ok(saved.annotation.length >= 4);
  });
}

async function pdfPart() {
  const laptop = await device({ viewport: { width: 1280, height: 800 } });
  await step("a PDF opens, turns and searches", laptop, async () => {
    await laptop.goto(`${base}/add`);
    await laptop.getByLabel("EPUB or PDF files").setInputFiles(join(work, "Test Paper.pdf"));
    await laptop.getByRole("link", { name: "Read", exact: true }).click();
    await opened(laptop);
    await laptop.getByText("Page number 1 of").waitFor();
    await laptop.keyboard.press("ArrowRight");
    await laptop.getByText("Page number 2 of").waitFor();
    await laptop.mouse.click(640, 700);
    await laptop.getByRole("button", { name: "Search", exact: true }).click();
    await laptop.getByLabel("Search for").fill("over dog 305");
    await laptop.locator(".reader-panel").getByRole("button", { name: "Search" }).click();
    await laptop.locator(".panel-list button").first().click();
    await laptop.getByText("Page number 3 of").waitFor();
  });
  await step("PDF text can be highlighted, and stays put when zoomed", laptop, async () => {
    const line = laptop.locator(".textLayer span", { hasText: "Line 4:" }).first();
    await line.evaluate((element) => {
      const range = globalThis.document.createRange();
      range.selectNodeContents(element);
      const selection = globalThis.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await laptop.getByRole("button", { name: "Highlight blue" }).click();
    const mark = laptop.locator(".pdf-marks > div").first();
    const near = async () => {
      const [a, b] = [await mark.boundingBox(), await line.boundingBox()];
      assert.ok(Math.abs(a.x - b.x) < 3 && Math.abs(a.y - b.y) < 6, JSON.stringify([a, b]));
    };
    await near();
    await laptop.mouse.click(640, 760);
    await laptop.getByRole("button", { name: "Display" }).click();
    await laptop.getByRole("button", { name: "Zoom: more" }).click();
    await pause(500);
    await near();
    await shot(laptop, "pdf");
  });
}

try {
  await startServer();
  await (part === "sync" ? syncPart() : pdfPart());
  await step(`no page threw an error (${part})`, null, () => assert.deepEqual([...new Set(errors)], []));
} finally {
  await browser.close();
  if (server && !server.killed) await stopServer();
  try {
    remove(work);
  } catch {
    console.log(`Couldn't delete ${work}`);
  }
}
console.log(`${part}: ${failures ? `${failures} failed` : "everything passed"}`);
process.exitCode = failures ? 1 : 0;
