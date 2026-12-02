const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const assets = process.env.MAGPIE_ASSETS || path.resolve(__dirname, "../upstream/internal/gui/assets");
const scripts = ["i18n.js", "workbuddy-i18n.js"].map((name) =>
  new vm.Script(fs.readFileSync(path.join(assets, name), "utf8"), { filename: name }));

function translations(custom) {
  const window = { bootPrefs: { workbuddyReleaseChannel: custom } };
  const context = vm.createContext({ window });
  for (const script of scripts) script.runInContext(context);
  return context;
}

test("Windows labels show the core version while update data keeps the full tag", () => {
  const windows = translations(true);
  const regular = translations(false);
  const version = "v0.1.4288-workbuddy.9";
  const values = Object.freeze({ v: version, cur: "0.1.4262-workbuddy.8" });
  assert.equal(windows.t("Updating {cur} to {v}", values), "Updating 0.1.4262 to v0.1.4288");
  assert.equal(windows.updateVersionText(version), "v0.1.4288");
  assert.equal(values.v, version);
  assert.equal(regular.t("{v} is out", values), `${version} is out`);
  assert.equal(windows.t("{v} is out", { v: "v2.0.0-beta.1" }), "v2.0.0-beta.1 is out");
});

test("Migration notice explains existing sign-ins in English and Chinese", () => {
  const context = translations(true);
  const notice = "Nothing serves them until they move. Moving keeps your accounts, models and agents as they are.";
  assert.match(context.t(notice), /existing sign-ins/);
  vm.runInContext('locale = "zh"', context);
  assert.match(context.t(notice), /已有登录记录/);
  assert.match(context.t("Nothing serves them until they move: {error}", { error: "fixture error" }), /fixture error/);
});

test("release notes keep upstream grouping and show clean Windows versions", async () => {
  const context = translations(true);
  const make = (tag, cls, text = "") => ({ tag, cls, text, children: [],
    append(...children) { this.children.push(...children); },
    focus() {} });
  const version = "0.1.5417-workbuddy.14";
  const release = Object.freeze({ version, notes: "fixture notes" });
  const update = Object.freeze({ latest: version, current: "0.1.5309-workbuddy.13" });
  let dialog, grouped = 0;
  Object.assign(context, {
    el: make, setTimeout: () => 0, NO_SCROLL: {},
    $: () => ({ hidden: true, classList: { add() {} } }),
    api: async () => ({ releases: [release], latest: version }),
    updatePath: x => x, openModal: e => { dialog = e; },
    cancelAsk() {}, closeConfirmAsk() {},
  });
  new vm.Script(fs.readFileSync(path.join(assets, "whatsnew.js"), "utf8")).runInContext(context);
  Object.assign(context, {
    wnTies: async () => "fixture relevance", noteBlocks: x => make("notes", "", x),
    wnFocus: (box, tie) => { assert.equal(tie, "fixture relevance"); grouped++; return box; },
  });
  await context.window.wnConfirm(update, () => {});
  const texts = e => typeof e === "string" ? e : [e.text, ...e.children.map(texts)].join(" ");
  assert.match(texts(dialog), /v0\.1\.5417/);
  assert.match(texts(dialog), /v0\.1\.5309/);
  assert.doesNotMatch(texts(dialog), /workbuddy/i);
  assert.equal(grouped, 1);
  assert.equal(release.version, version);
  assert.equal(update.latest, version);
});
