# Independent Windows stable-release scheduler

This Worker checks `yetone/magpie-releases` every five minutes independently
of GitHub's scheduled-event system. When a newer official version exists,
it dispatches `follow-official.yml` on `Xiaofoong/magpie-windows` main.
The normal release checks, account tests, installers and hash verification
still decide whether a release can be published. Dispatching is not a
successful build or publication. Runner availability can still delay builds.

The existing GitHub cron remains a fallback. An active workflow suppresses
another dispatch. An attempt for the same official version and main commit
is retried no more than hourly; a new official version or fix on main can
be attempted immediately. API errors never become an empty or outdated state.

## Deployment prerequisites

Use an authorized Cloudflare account with permission to deploy Workers and
edit Cron Triggers. Stay on the existing free plan; do not enable paid
products for this scheduler. No KV, database, custom domain or HTTP route is
required. The schedule makes 288 invocations per day.

Create a GitHub fine-grained token restricted to **Xiaofoong/magpie-windows**:
Actions read/write, Contents read-only, Metadata read-only. Store it as the
Worker's encrypted **GITHUB_TOKEN** secret. Never put its value in source,
wrangler.jsonc, chat, logs, or a public repository. Expiring or revoked
credentials must be renewed before the scheduler can trigger builds.

Deploy worker.mjs with module mode and the bindings preserved. Add the secret
in Cloudflare's Worker Settings / Variables and Secrets. Only after the
secret is configured and permissions are verified, enable `*/5 * * * *`.
Confirm at least one real scheduled execution in Cloudflare logs, then verify
its GitHub run (if a new official version exists) and the final published
assets. Cron changes can take up to 15 minutes to propagate initially.

The Worker has no public build-trigger endpoint. workers_dev is disabled.
Its scheduled handler can be invoked through Cloudflare's authenticated
Cron test controls for a live check. A local test fixture is not proof that
the deployed schedule is active.

## Validation

`node --test scheduler/worker.test.mjs`

Tests use fake HTTP responses and no live credentials. They cover version
ordering, duplicate suppression, failed-attempt throttling, API errors,
unstable/malformed releases, both dispatch response formats, missing secrets,
and the disabled public trigger surface.
