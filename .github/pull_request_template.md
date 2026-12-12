## What and why

<!-- What changes, for whom, and why. -->

## Checklist

- [ ] Players' changelog: a fragment added to `.changes/` (see `.changes/README.md`), or no impact for players
- [ ] The fragment reads well to a player who knows nothing about code: what they can now see or do, in everyday French, no technical detail
- [ ] `npm run lint` and `npx vue-tsc --noEmit` are clean
- [ ] `npm run build` then `npm run test:e2e` pass
- [ ] `.agents/instructions.base.md` and `README.md` updated if the architecture or a feature changed (`npm run sync:rules`)
