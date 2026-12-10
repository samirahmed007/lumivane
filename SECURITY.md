# Security policy

## Supported versions

| Version | Supported |
|---|---|
| 2.6.x | ✅ |
| < 2.6 | ❌ |

## Reporting a vulnerability

**Please do not open a public GitHub issue for a security problem.**

Report it privately to the maintainer (Samir Uddin Ahmed, repository owner) with:

- a short description of the issue and its impact,
- the steps to reproduce it,
- the affected version and, if relevant, a deployment URL,
- any proof‑of‑concept code.

You will get an acknowledgement within a few days, a fix or a mitigation plan shortly after, and a credit in the release notes unless you prefer to stay anonymous.

## Things worth knowing before you report

Lumivane is a **single‑tenant control centre**. By default an instance has **no access code**: anyone who can reach the URL can use the app, including creating API keys for the `/v1` gateway. That is intentional for the public demo instance.

For a private or production deployment you should:

1. set `LUMIVANE_ACCESS_CODE` to a long random phrase (the visitor is asked for it once),
2. put the instance behind TLS (a reverse proxy or HTTPS),
3. keep provider keys out of the repository — `.env.local` is git‑ignored,
4. use PostgreSQL and a private media store for anything that matters,
5. keep the default `LUMIVANE_DATA` folder (`~/.lumivane`) out of shared or world‑readable locations.

## Scope

In scope: authentication and access‑code handling, path traversal in file and workspace operations, command execution in the agent and terminal, injection in the gateway, and secrets leaking into responses, logs or exports.

Out of scope: vulnerabilities in the upstream model providers, in the Next.js/Node/Electron stack that have no workaround in Lumivane, and reports against the public demo instance that rely on it being deliberately open.
