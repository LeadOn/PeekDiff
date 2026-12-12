# Changelog fragments

Every pull request that changes something a player can notice adds **one file per change** here. The
next release folds them into `changelog.json` (the "Quoi de neuf" dialog and the `/changelog` page)
and `CHANGELOG.md`, then deletes them. A pull request that players will not notice (refactoring,
tooling, tests, a fix to something nobody saw) adds none.

A change made in the GameOn API that players notice in PeekDiff (new data, a new stat, Premier…) is
written here too: the API has no changelog of its own.

## Who reads it

**A crew member who plays Valorant and knows nothing about code.** They open PeekDiff, a window
tells them what is new, and they read it in five seconds. Write for them:

- **Say what they can now see or do, and where**, not how it was built: "Votre profil affiche…",
  "Sur la page d'un match, vous pouvez…", "Le classement se met à jour…".
- **Everyday French**, addressing the player as "vous", like the rest of the interface. Valorant's
  own words are fine (RR, ACS, agent, manche, clutch, Premier); developer words are not.
- **No technical detail**: no component, file, function or field name, no API, cache, store,
  endpoint, refacto, PR number, data provider (HenrikDev), library or framework.
- **A fix says what was wrong from the player's side**: "Les égalités ne s'affichent plus comme des
  défaites", not "Fix du mapping de `recentFormValorant`".
- **One to three short sentences.** If it needs more, it is probably several changes, or not one a
  player will notice.

| Not this | But this |
|---|---|
| Refacto de `ProfileHero` et ajout du champ `recentResultsValorant`. | La forme récente de votre profil affiche maintenant les égalités. |
| Le endpoint `/val/home` est mis en cache 60 s côté SWR. | L'accueil s'affiche plus vite. |
| Fix #21 : `rrDelta` null sur les remakes. | Les parties annulées n'affichent plus de RR. |
| Import des données HenrikDev pour la heatmap. | Un nouvel onglet « Heatmap » montre où vous faites vos kills et où vous mourez, carte par carte. |

`npm run changelog:check` refuses the most common developer words, code formatting, names written
like code (`rrDelta`, `ProfileHero`, `last_change`), file paths and PR numbers. Passing it does not
make a text clear: reread it as a player would.

## Format

Any kebab-case name ending in `.md`, for example `.changes/filtre-par-saison.md`:

```markdown
---
kind: feature
scope: profil
---
Vos statistiques se filtrent maintenant par saison.
```

- `kind` (required): `feature` (Nouveautés), `improvement` (Améliorations) or `fix` (Corrections).
- `scope` (optional): where in PeekDiff, **shown to players as a small label**, so a word they know,
  lowercase (`a-z`, `0-9`, hyphens, 40 characters at most). Prefer one of: `accueil`, `classement`,
  `records`, `profil`, `match`, `recherche`, `compte`, `site`.
- The text: simple Markdown (`**gras**`, `*italique*`, links, `- ` lists), 1,000 characters at most.

## Commands

```bash
npm run changelog:check                          # validate every fragment
npm run changelog:check -- --base origin/main    # …and require one added by this branch
npm run changelog:check -- --base origin/main --allow-empty   # a change players will not notice
npm run changelog:notes -- 1.4.0                 # print a release's notes (Markdown)
```

`npm run changelog:release` runs by itself from `npm version` (see the README's "Releasing").
