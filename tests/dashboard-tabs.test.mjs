import assert from "node:assert/strict";
import test from "node:test";
import { load, read } from "./support/assessment-fixture.mjs";

test("dashboard tab keys wrap among visible members of the current tablist and preserve local key handlers", () => {
  const { navigateDashboardTabs } = load(read("lib/dashboard-tabs.ts"));
  let selected, focused;
  const list = { getAttribute: () => "horizontal", querySelectorAll: () => tabs };
  const makeTab = (id, parent = list, visible = true) => ({
    closest: selector => selector.startsWith("button") ? tabs.find(t => t.id === id) : parent,
    getClientRects: () => visible ? [1] : [],
    getAttribute: () => selected === id ? "true" : "false",
    focus: () => { focused = id; }, click: () => { selected = id; }, id,
  });
  const tabs = [makeTab("first"), makeTab("hidden", list, false), makeTab("nested", {}), makeTab("last")];
  const style = globalThis.getComputedStyle;
  try {
    globalThis.getComputedStyle = () => ({ direction: "ltr" });
    const key = (target, key, defaultPrevented = false) => navigateDashboardTabs({target,key,defaultPrevented,preventDefault() {}});
    key(tabs[0],"ArrowRight"); assert.equal(focused,"last"); assert.equal(selected,"last");
    key(tabs[3],"ArrowRight"); assert.equal(selected,"first");
    key(tabs[0],"End",true); assert.equal(selected,"first");
    key(tabs[0],"End"); assert.equal(selected,"last");
    key(tabs[3],"Home"); assert.equal(selected,"first");
  } finally { if (style) globalThis.getComputedStyle=style; else delete globalThis.getComputedStyle; }
});

test("each family and staff profile section exposes its selected state", () => {
  for (const [file, group, keys] of [
    ["app/ParentWorkspace.tsx","Family portal sections",["summary","work","exams","leave","fees","contact"]],
    ["app/StaffDirectoryPanel.tsx","Staff profile sections",["profile","career","documents","transfers","financial","imported"]],
  ]) {
    const nav = read(file).split('aria-label="' + group + '"')[1].split('</nav>')[0];
    for (const key of keys) {
      const button = nav.match(new RegExp('<button[^<]*?setTab\\(["\']' + key + '["\']\\)[^<]*?>'));
      assert.ok(button, key);
      assert.match(button[0], new RegExp('aria-pressed=\\{tab===["\']' + key + '["\']\\}'));
    }
  }
});
