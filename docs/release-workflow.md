# Release Workflow

Semantic versioning setup per **Cato** (`@gi4nks/cato`).

## Strumento

[`commit-and-tag-version`](https://github.com/absolute-version/commit-and-tag-version) — fork mantenuto di `standard-version`. Funziona localmente, senza CI. Legge i Conventional Commits dall'ultimo tag per determinare il bump SemVer e aggiornare `CHANGELOG.md`.

## Setup configurato in `cato/`

1. **`package.json`** — script `release`, `release:minor`, `release:major`, `release:dry`, `postrelease` (`git push --follow-tags origin main`)
2. **`devDependencies`** — `commit-and-tag-version: ^12.0.0`
3. **`.versionrc.json`** — mapping dei tipi Conventional Commit alle sezioni del changelog
4. **`CHANGELOG.md`** — generato con `--first-release`, tag iniziale `v1.0.0`

## Come rilasciare

```bash
cd cato

# Dry-run — mostra bump e modifiche a CHANGELOG.md senza scrivere nulla
npm run release:dry

# Bump automatico in base ai commit (patch per fix/docs/chore, minor per feat)
npm run release

# Forza bump minor (nuova feature)
npm run release:minor

# Forza bump major (breaking change)
npm run release:major
```

Ogni rilascio:
1. Legge i commit dall'ultimo tag (`v1.0.0` in poi)
2. Determina il bump (`patch` / `minor` / `major`) dal Conventional Commit più significativo
3. Aggiorna `version` in `package.json` (e `package-lock.json`)
4. Aggiorna `CHANGELOG.md`
5. Crea il commit di release e il tag Git `vX.Y.Z`
6. Esegue `postrelease`: `git push --follow-tags origin main`

## Conventional Commit format

```text
<type>: <descrizione>

[optional body]

[optional footer]
```

Tipi riconosciuti in [`.versionrc.json`](../.versionrc.json):

| Tipo | Sezione changelog | Bump |
|------|-------------------|------|
| `feat` | Features | **minor** |
| `fix` | Bug Fixes | **patch** |
| `perf` | Performance Improvements | **patch** |
| `revert` | Reverts | **patch** |
| `docs` | Documentation | **patch** |
| `style` | Styles | **patch** |
| `refactor` | Refactoring | **patch** |
| `test` | Tests | **patch** |
| `build` | Build System | **patch** |
| `ci` | CI | **patch** |
| `chore` | Chores | **patch** |

Breaking change: aggiungere `!` dopo il tipo (`feat!:`) o `BREAKING CHANGE:` nel footer → bump **major**.

## Stato del progetto

| Progetto | Package | Path | Versione | Branch | Tag iniziale |
|----------|---------|------|----------|--------|--------------|
| **cato** | `@gi4nks/cato` | `cato/` | 1.0.0 | `main` | `v1.0.0` |

## GitHub Actions

Sono configurati due workflow in `.github/workflows/`:

- **`ci.yml`** — su `push` (`main`, tag `v*`) e `pull_request`: `npm ci --ignore-scripts`, `npm audit --audit-level=high`, `npm run typecheck`, `npm test`, `npm run build`, `npm pack --dry-run`.
- **`release.yml`** — su tag `vX.Y.Z` o esecuzione manuale (`workflow_dispatch` con scelta `auto` / `patch` / `minor` / `major`): esegue la suite completa, crea il tarball `.tgz` + `.sha256` e pubblica la GitHub Release.

## Note

- Prima di lanciare `npm run release`, assicurati che i test passino (`npm run typecheck && npm test && npm run build`) e che il working tree sia pulito.
- Per pushare su GitHub usa `git push github main --follow-tags` (o lancia il workflow `Release` da GitHub Actions).
