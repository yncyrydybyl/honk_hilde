# Deploying Honk, Hilde!

Target: **https://honk-hilde.widgets.datanauten.de/**, deployed exactly like Antastic: a Helm release in
namespace `marcade` on the Datanauten Astra OpenShift cluster (`https://api.astra.dtn10.de:6443`),
on-cluster binary Docker build, nginx-unprivileged, cert-manager edge TLS on the Route
(`*.widgets.datanauten.de` → `lb.astra.dtn10.de`).

```bash
oc login --web https://api.astra.dtn10.de:6443   # once, human step
deploy/deploy.sh                                  # npm ci + build, helm, oc start-build, rollout, verify
```

Options: `SKIP_BUILD=1` (reuse `apps/widget/dist`), `SKIP_HELM=1` (only a new image), `NAMESPACE=`, `HOST=`, `RELEASE=`.
Rollback: `oc -n marcade rollout undo deploy/honk-hilde`.

| File | What |
|---|---|
| `Dockerfile` | alpine stage precompresses `dist/` (gzip + brotli), `nginx-unprivileged` serves it on :8080 |
| `nginx/default.conf.template` | CSP, cache rules, SPA fallback, `/healthz`; envsubst `HONK_CONNECT_SRC`, `HONK_FRAME_ANCESTORS` |
| `helm/honk-hilde/` | BuildConfig + ImageStream + Deployment (ImageChange trigger) + Service + Route |
| `deploy.sh` | the one command |

Headers: `index.html` no-cache; `/assets/*` immutable with br/gzip; no `X-Frame-Options`
(framing via CSP `frame-ancestors … *`, Element Desktop frames from `vector://vector`);
`connect-src 'self'` because the game needs no network (room traffic is widget-API postMessage);
`script-src 'self'` without `'wasm-unsafe-eval'`, because the game ships no WASM. The build's
`<meta>` CSP (`apps/widget/vite.config.ts`) matches, so the APK (which serves `dist/` from its
assets, without this nginx) gets the same policy.

Local image check (no cluster): stage `ctx/{Dockerfile,nginx/,dist/}` as `deploy.sh` does, then
`podman build -t honk-hilde ctx && podman run --rm -p 18081:8080 honk-hilde` and expect 200 from
`/` and `/healthz`.
