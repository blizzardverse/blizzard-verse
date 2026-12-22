# Security policy

## Reporting a vulnerability

Please report security problems privately. **Do not open a public issue.**

- **Preferred:** GitHub private vulnerability reporting. Use the repository's **Security → Report a vulnerability** tab
  (the maintainer must enable it under Settings → Code security).
- **Email:** `<SECURITY CONTACT NOT CONFIGURED — maintainer: replace this line with a monitored security address>`

> **Maintainer action required:** replace the placeholder above with a real, monitored address. Also publish the same
> contact at `https://<your-domain>/.well-known/security.txt` (RFC 9116, with `Contact:` and `Expires:`). Until you do,
> GitHub private reporting is the only channel.

Please include:
- the affected URL, endpoint or file, and the version/commit if known;
- steps to reproduce or a proof of concept;
- the impact as you understand it.

## What to expect

| Step | Target |
|---|---|
| Acknowledgement | within 3 business days |
| Initial assessment (validity, severity) | within 7 business days |
| Fix for critical/high issues | as fast as possible, normally within 30 days |
| Public disclosure | coordinated with you after a fix is deployed (default 90 days from the report) |

We will keep you informed, and with your permission we will credit you in the release notes.

## Scope

In scope: the BlizzardVerse web application (public site, `/api/**`, `/admin`), the game and media CDN origins, the game SDK and
sandbox, the upload pipeline, and this repository's CI/CD and infrastructure code.

Out of scope: denial-of-service or volumetric tests, social engineering, physical attacks, findings in third-party platforms
(Vercel, MongoDB Atlas, Cloudflare, GitHub) that should go to those vendors, and reports from automated scanners without a demonstrated impact.

## Safe harbour

We will not pursue legal action for good-faith research that follows this policy, avoids privacy violations and data
destruction, uses only test accounts or your own data, does not degrade the service, and gives us reasonable time to fix
the issue before disclosure.

## Supported versions

Only the current production deployment (the `main` branch) receives security fixes.

Security architecture: [`docs/SECURITY.md`](docs/SECURITY.md) · Controls: [`docs/security/CONTROLS.md`](docs/security/CONTROLS.md)
