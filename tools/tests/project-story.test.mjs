import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const source = stripTypeScriptTypes(
  readFileSync(new URL("../../web/scripts/project-story.ts", import.meta.url), "utf8")
    .replace(/^import .*;\n/gm, "")
    .replace("export const initializeProjectStories", "globalThis.initializeProjectStories"),
);
const folioSource = stripTypeScriptTypes(
  readFileSync(new URL("../../web/scripts/folio-glyphs.ts", import.meta.url), "utf8")
    .replace("export const cycleFolioGlyphs", "const cycleFolioGlyphs"),
);

const createNote = ({ mobile = false, hash = "", entrance = null } = {}) => {
  const frames = [];
  const intervals = new Map();
  const viewport = Object.assign(new EventTarget(), {
    scrollTop: 0, clientHeight: 900, scrollHeight: 2400,
    getBoundingClientRect: () => ({ top: 0 }),
    scrollTo({ top }) { this.scrollTop = top; },
  });
  const sections = ["context", "practice"].map((key, index) => ({
    id: `project-demo-${key}`,
    dataset: { projectSection: key },
    getBoundingClientRect: () => ({ top: 350 + index * 1900 - viewport.scrollTop }),
    focus(options) { this.focusOptions = options; },
  }));
  const links = sections.map((section) => Object.assign(new EventTarget(), {
    hash: `#${section.id}`, dataset: { projectAnchor: section.dataset.projectSection },
    attributes: new Map(),
    setAttribute(key, value) { this.attributes.set(key, value); },
    removeAttribute(key) { this.attributes.delete(key); },
  }));
  const box = { getBoundingClientRect: () => ({ height: 54 }) };
  const page = { style: { setProperty() {} }, querySelector: () => box };
  const story = {
    closest: (selector) => selector === ".project-page" ? page : viewport,
    querySelector: (selector) => selector === ".project-content__entrance" ? entrance : box,
    querySelectorAll: (selector) => selector === "[data-project-anchor]" ? links : sections,
  };
  const preference = Object.assign(new EventTarget(), { matches: mobile });
  const window = Object.assign(new EventTarget(), {
    location: { hash }, scrollY: 0, innerHeight: 900,
    matchMedia: () => preference,
    setInterval(callback) { intervals.set(1, callback); return 1; },
    clearInterval(id) { intervals.delete(id); },
    requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
    history: { pushState(_state, _title, nextHash) { window.location.hash = nextHash; } },
  });
  const scope = {
    window,
    document: { querySelectorAll: () => [story], documentElement: { scrollHeight: 2400 } },
    getComputedStyle: () => ({ scrollMarginTop: "94px" }),
    ResizeObserver: class { observe() {} },
  };
  runInNewContext(folioSource + source, scope);
  scope.initializeProjectStories();
  return {
    links, sections, viewport, window, intervals, header: box,
    flush() { const pending = frames.splice(0); pending.forEach((callback) => callback()); },
  };
};

test("the entrance glyphs keep cycling through fixed rows until the overlay ends", async () => {
  const rows = ["A", "B C D", "E"].map((textContent) => ({ textContent }));
  let finish;
  const finished = new Promise((resolve) => { finish = resolve; });
  const entrance = { getAnimations: () => [{ finished }], querySelector: () => ({ querySelectorAll: () => rows }) };
  const { intervals } = createNote({ entrance });
  const tick = intervals.get(1);
  tick();
  assert.deepEqual(rows.map((row) => row.textContent), ["E", "C D A", "B"]);
  for (let count = 0; count < 4; count++) tick();
  assert.deepEqual(rows.map((row) => row.textContent), ["A", "B C D", "E"]);
  tick();
  assert.deepEqual(rows.map((row) => row.textContent), ["E", "C D A", "B"]);
  finish();
  await finished;
  assert.equal(intervals.size, 0);
});

const click = (link, modifiers = {}) => {
  const event = Object.assign(new Event("click", { cancelable: true }), { button: 0, ...modifiers });
  link.dispatchEvent(event);
  return event;
};

test("last-section navigation moves only the desktop reading viewport and clamps at its end", () => {
  const note = createNote();
  assert.equal(click(note.links[1]).defaultPrevented, true);
  assert.equal(note.viewport.scrollTop, 1500);
  assert.equal(note.window.scrollY, 0);
  assert.equal(note.sections[1].focusOptions.preventScroll, true);
  assert.equal(note.window.location.hash, "#project-demo-practice");
  note.flush();
  assert.equal(note.links[1].attributes.get("aria-current"), "location");
  click(note.links[0]);
  assert.equal(note.viewport.scrollTop, 256);
  assert.equal(note.sections[0].getBoundingClientRect().top, note.header.getBoundingClientRect().height + 40);
});

test("desktop deep links and history navigation restore the reading viewport", () => {
  const note = createNote({ hash: "#project-demo-practice" });
  assert.equal(note.viewport.scrollTop, 1500);
  note.window.location.hash = "#project-demo-context";
  note.window.dispatchEvent(new Event("popstate"));
  assert.equal(note.viewport.scrollTop, 256);
});

test("mobile and modified clicks preserve native anchor behavior", () => {
  const mobile = createNote({ mobile: true });
  assert.equal(click(mobile.links[1]).defaultPrevented, false);
  assert.equal(mobile.viewport.scrollTop, 0);
  assert.equal(mobile.viewport.tabIndex, -1);
  const desktop = createNote();
  assert.equal(click(desktop.links[1], { ctrlKey: true }).defaultPrevented, false);
  assert.equal(desktop.viewport.scrollTop, 0);
});
