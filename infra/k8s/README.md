# Kubernetes / self-hosted path

This is the alternative to Vercel. Build the image with `.github/workflows/supply-chain.yml` and deploy it **by digest**.

| File | Control |
|---|---|
| `namespace.yaml` | Pod Security Admission `restricted` (enforced). Opts the namespace into Sigstore policy-controller. |
| `deployment.yaml` | Non-root UID 65532, `readOnlyRootFilesystem`, `allowPrivilegeEscalation: false`, drop ALL capabilities, seccomp `RuntimeDefault`. No service-account token, no service links. Writable `emptyDir` only for `/tmp` (memory) and `/app/.next/cache`. Startup/readiness probes on `/api/health`; liveness is TCP, so a DB outage does not restart-loop pods. Includes a PDB. |
| `networkpolicy.yaml` | Default-deny ingress + egress. Ingress only from the ingress controller. Egress only to DNS, Atlas (PrivateLink subnet), Redis and HTTPS on Cloudflare ranges (R2). |
| `cilium-egress.yaml` | Optional FQDN egress allowlist (`*.r2.cloudflarestorage.com`, `api.resend.com`, …), mirroring the app's `EGRESS_ALLOWLIST`. |
| `policy/sigstore-policy-controller.yaml` | **Binary authorization:** admits only `ghcr.io/OWNER/REPO` images signed keylessly by this repo's supply-chain workflow on `main`/`v*` tags, with a CycloneDX SBOM attestation. Images that match no policy are denied. |
| `policy/kyverno-verify-images.yaml` | The same policy for Kyverno, plus "digest-pinned images from our registry only". Use one of the two. |
| `falco/blizzardverse-rules.yaml` | Runtime threat detection: unexpected processes/shells, writes outside `/tmp` and the cache, dropped executables, unexpected egress ports, SA-token/metadata access, ptrace/memfd. |
| `falco/isolate-networkpolicy.yaml` | Auto-isolation target. A responder (Falco Talon or a Falcosidekick function) labels the pod `bv.security/quarantine=true` and removes its component label. The pod then loses all traffic and is replaced, and the quarantined pod is kept for forensics. |

## Before applying

1. Replace `OWNER/REPO` (lower case) in `deployment.yaml`, `kustomization.yaml` and `policy/*.yaml`.
2. Set the image digest from the workflow summary: `kustomize edit set image ghcr.io/OWNER/REPO=ghcr.io/<owner>/<repo>@sha256:…`.
3. Replace the `REPLACE` CIDRs in `networkpolicy.yaml` (Atlas PrivateLink endpoint subnet, Redis subnet) and the ingress namespace.
4. Create the `blizzardverse-env` Secret from your secret manager (External Secrets / CSI), separately per environment.
5. Run one-off jobs (`pnpm db:init`, `pnpm security:rotate-keys`) from the `migrate` image target with the **migration** identity
   (`MONGODB_ADMIN_URI`). Never run them from the web Deployment.

## Probes

```yaml
startupProbe:   GET /api/health  (period 5s, up to 2 min)
readinessProbe: GET /api/health  (200 = db + redis ok; 503 = degraded → removed from Service)
livenessProbe:  TCP :3000
```
