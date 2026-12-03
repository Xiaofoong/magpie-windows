const REPO = "Xiaofoong/magpie-windows";
const WORKFLOW = "follow-official.yml";
const API = "https://api.github.com";
const stable = /^v(\d+)\.(\d+)\.(\d+)$/;
const edition = /^v(\d+)\.(\d+)\.(\d+)-workbuddy\.([1-9]\d*)$/;

function version(tag, pattern) {
  const match = pattern.exec(tag || "");
  if (!match) throw new Error("Unexpected release version");
  return match.slice(1, 4).map(Number);
}
function newer(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}
function published(release) {
  if (release.draft || release.prerelease) throw new Error("Release is not stable");
  return release;
}

export async function checkStable(env, { request = fetch, now = Date.now() } = {}) {
  if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN secret is not configured");
  async function api(path, { method = "GET", body, publicRead = false } = {}) {
    const response = await request(API + path, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "magpie-windows-stable-check",
        "X-GitHub-Api-Version": "2026-03-10",
        ...(publicRead ? {} : { Authorization: "Bearer " + env.GITHUB_TOKEN }),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      // Return redirects without following them; reject all non-2xx responses below.
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
    });
    // Never log response bodies, credentials, or request headers.
    if (!response.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${response.status}`);
    return response.status === 204 ? null : response.json();
  }
  const official = published(await api("/repos/yetone/magpie-releases/releases/latest", { publicRead: true }));
  const desktop = published(await api(`/repos/${REPO}/releases/latest`));
  const target = version(official.tag_name, stable);
  const current = version(desktop.tag_name, edition);
  if (!newer(target, current)) return { state: "up-to-date", core: official.tag_name };
  const ref = await api(`/repos/${REPO}/git/ref/heads/main`);
  const sha = ref.object?.sha;
  if (!/^[a-f0-9]{40}$/.test(sha || "")) throw new Error("Invalid main branch response");
  const title = `External stable check ${official.tag_name}`;
  const runs = await api(`/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?branch=main&per_page=30`);
  if (!Array.isArray(runs.workflow_runs)) throw new Error("Invalid workflow list response");
  if (runs.workflow_runs.some(r => r.status !== "completed")) {
    return { state: "build-active", core: official.tag_name };
  }
  if (runs.workflow_runs.some(r => r.head_sha === sha && r.display_title === title &&
      Number.isFinite(Date.parse(r.created_at)) && now - Date.parse(r.created_at) < 60 * 60 * 1000)) {
    return { state: "recent-attempt", core: official.tag_name };
  }
  // Dispatch only main. release.py resolves the current official version itself.
  await api(`/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: "POST", body: { ref: "main", inputs: { external_core: official.tag_name } },
  });
  return { state: "dispatched", core: official.tag_name, head: sha };
}

export default {
  async scheduled(_controller, env) {
    const result = await checkStable(env);
    console.log(JSON.stringify(result));
  },
  async fetch(request) {
    // No public endpoint can start a build or reveal secret bindings.
    return new Response(request.method === "GET" ? "Magpie Windows stable scheduler" : "Method not allowed", {
      status: request.method === "GET" ? 200 : 405,
      headers: { "Cache-Control": "no-store" },
    });
  },
};
