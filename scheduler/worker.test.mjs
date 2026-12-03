import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { checkStable } from "./worker.mjs";

const env = { GITHUB_TOKEN: "unit-test-token" };
const head = "1".repeat(40);
function fixture({ official = "v0.1.5418", desktop = "v0.1.5417-workbuddy.14", runs = [], failure, draft = false, dispatchStatus = 204 } = {}) {
  const calls = [];
  const request = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ path, ...init });
    assert.equal(init.headers.Authorization, "Bearer unit-test-token");
    assert.equal(init.redirect, "manual");
    if (failure && path.includes(failure)) return new Response("fixture failure", { status: 403 });
    let data;
    if (path.includes("yetone/")) data = { tag_name: official, draft, prerelease: false };
    else if (path.endsWith("/releases/latest")) data = { tag_name: desktop, draft: false, prerelease: false };
    else if (path.endsWith("/git/ref/heads/main")) data = { object: { sha: head } };
    else if (path.endsWith("/runs")) data = { workflow_runs: runs };
    else if (path.endsWith("/dispatches")) {
      assert.equal(init.method, "POST");
      assert.deepEqual(JSON.parse(init.body), { ref: "main", inputs: { external_core: official } });
      return dispatchStatus === 204 ? new Response(null, { status: 204 }) : Response.json({ workflow_run_id: 42 });
    } else throw new Error("Unexpected fixture request");
    return Response.json(data);
  };
  return { calls, request, now: Date.parse("2026-12-02T15:00:00Z") };
}

test("only newer stable releases dispatch the main workflow, with both API response formats", async () => {
  for (const dispatchStatus of [200, 204]) {
    const f = fixture({ dispatchStatus });
    assert.equal((await checkStable(env, f)).state, "dispatched");
    assert.equal(f.calls.filter(c => c.method === "POST").length, 1);
  }
});
test("equal or older official versions never dispatch", async () => {
  for (const official of ["v0.1.5417", "v0.1.5309"]) {
    const f = fixture({ official });
    assert.equal((await checkStable(env, f)).state, "up-to-date");
    assert.equal(f.calls.length, 2);
  }
});
test("queued, running and waiting builds suppress duplicates", async () => {
  for (const status of ["queued", "in_progress", "waiting", "pending", "requested"]) {
    const f = fixture({ runs: [{ status, head_sha: head }] });
    assert.equal((await checkStable(env, f)).state, "build-active");
    assert.equal(f.calls.some(c => c.method === "POST"), false);
  }
});
test("a recent failed dispatch is not retried every five minutes", async () => {
  const run = { status: "completed", conclusion: "failure", display_title: "External stable check v0.1.5418", head_sha: head, created_at: "2026-12-02T14:55:00Z" };
  const f = fixture({ runs: [run] });
  assert.equal((await checkStable(env, f)).state, "recent-attempt");
  for (const change of [{ head_sha: "2".repeat(40) }, { created_at: "2026-12-02T13:55:00Z" }]) {
    assert.equal((await checkStable(env, fixture({ runs: [{ ...run, ...change }] }))).state, "dispatched");
  }
});
test("unknown versions, unstable releases and failed API reads never dispatch", async () => {
  for (const options of [{ official: "dev" }, { desktop: "v0.1.5417" }, { draft: true }, { failure: "/runs" }]) {
    const f = fixture(options);
    await assert.rejects(checkStable(env, f));
    assert.equal(f.calls.some(c => c.method === "POST"), false);
  }
});
test("a missing token makes no requests", async () => {
  const f = fixture();
  await assert.rejects(checkStable({}, f), /not configured/);
  assert.equal(f.calls.length, 0);
});
test("the public HTTP surface cannot start builds", async () => {
  assert.equal((await worker.fetch(new Request("https://example.invalid/check", { method: "POST" }))).status, 405);
});

test("GitHub redirects fail closed before any further request or dispatch", async () => {
  let count = 0;
  const request = async (_url, init) => {
    count++;
    assert.equal(init.redirect, "manual");
    return new Response(null, { status: 302, headers: { Location: "https://example.invalid" } });
  };
  await assert.rejects(checkStable(env, { request }), /HTTP 302/);
  assert.equal(count, 1);
});
