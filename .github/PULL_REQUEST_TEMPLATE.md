## What does this change?

<!-- One or two sentences: what a user gets from this pull request. -->

## Type

- [ ] Bug fix
- [ ] New feature
- [ ] Improvement / refactor
- [ ] Documentation
- [ ] Build, release or CI

## How was it verified?

<!--
- The app you ran and what you clicked.
- The version (bottom right of the window).
- Paste the relevant part of the log panel if something failed.
-->

```bash
npm run typecheck
npm run lint
npm run build
```

## Checklist

- [ ] `npm run typecheck`, `npm run lint` and `npm run build` are green
- [ ] New user‑visible behaviour is listed in the changelog in `src/lib/version.ts`
- [ ] No secrets, keys or personal data are included
- [ ] The change works in the browser app **and** (where it applies) in the cloud deployment
