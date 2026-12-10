# Contributing to Lumivane

Thanks for taking the time to improve Lumivane. This guide explains how the project is put together and what a good change looks like.

## Getting started

```bash
git clone https://github.com/samirahmed007/lumivane.git
cd lumivane
npm install
npm run dev            # http://localhost:3000
```

Nothing else is needed — the app seeds its providers, models, skills and MCP catalogue on the first start.

## Before you open a pull request

```bash
npm run typecheck      # TypeScript, no emit
npm run lint           # ESLint — must stay at 0 errors
npm run build          # production build
```

Three rules that keep the project healthy:

1. **One topic per pull request.** Small, focused changes are reviewed in minutes.
2. **Never commit secrets.** Keys live in `.env.local` (which is git‑ignored); the repository ships `.env.example` instead.
3. **Keep the version in one place.** `src/lib/version.ts` holds `APP_VERSION` and the changelog. When you add a user‑visible feature, add a changelog entry there — the About page and the README are generated from it.

## Project layout

| Path | What lives there |
|---|---|
| `src/app` | Next.js App Router: pages, the `/api` router and the `/v1` gateway |
| `src/components` | React components (pages, playground, shared UI) |
| `src/lib` | The engine: providers, LLM routing, agent runner, media, storage, MCP, skills |
| `desktop` | Electron shell (system tray) and the installer configuration |
| `scripts` | Build, verification and release helpers |
| `skills` | The bundled skill catalogue |

## Coding style

- TypeScript with strict types; no `any` unless there is no way around it.
- Tailwind utility classes, following the existing spacing and colour tokens (`--surface`, `--text`, `--border`, …) so every theme works.
- Comments explain *why*, not *what*.
- Keep server‑only code on the server: anything that touches `node:fs`, the environment or a provider key belongs in `src/lib`, never in a client component.

## Storage rules

Lumivane runs on a laptop, on a server and on Vercel. Two rules keep that working:

- **Records** go through `src/lib/store.ts` (embedded store or PostgreSQL).
- **Assets** go through `src/lib/blob.ts` (local disk or Vercel Blob).

Never write to the file system directly from a route handler, and never assume the file system exists — the cloud deployment has none.

## Reporting bugs

Use the **Bug report** template. A good report contains the app version (bottom right of the window), what you did, what you expected, what happened, and the relevant part of the log panel at the bottom of the app.

## Reporting security issues

Please do **not** open a public issue for a vulnerability — read [SECURITY.md](SECURITY.md) instead.

## Code of conduct

Be respectful and constructive. Assume good intent, keep discussions focused on the code, and help newcomers get their first change merged.

Happy hacking! — *Samir Uddin Ahmed*
