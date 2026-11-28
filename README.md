# Cato

Local MCP tools and Git hooks for keeping AI-assisted project documentation current (Agent-Protocol).
Cato checks **structural freshness**: configured documents, the exact
Implementation Status section, and today's local date in its heading. It does not
prove documentation accuracy or infer what changed in source code. Section mappings
are guidance for agents, not additional validation rules.

## How Cato fits with Harriet

- **Harriet** runs *in-session* on agent lifecycle events (`prompt`, `PreToolUse`, `Stop`) for safety gates, failure loop-breakers, test verification, and `spec-sync`.
- **Cato** runs *at commit time* (`pre-commit` / CI via `verify-docs.py --staged`) and over MCP (`add_entry`, `sync_section`, `validate_docs`) to guarantee `Implementation Status` freshness and multi-doc alignment (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`).

## Requirements and setup

- Node.js 22.20 or newer for the MCP server and development tooling.
- Python 3.10 or newer for the standalone validator and hook installation.
- Git and a POSIX shell for commit enforcement.

From this checkout:

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
```

Register a local MCP stdio server in your client using `node` as the command and
`/absolute/path/to/cato/dist/index.js` as its argument. Client configuration
formats differ; the server does not expose an HTTP endpoint. Always provide an
explicit absolute `projectPath` to tools. Otherwise the server uses `CWD`, then its
process working directory.

## MCP tools

| Tool | Purpose |
| --- | --- |
| `init_project` | Create missing configured docs and configuration; install or repair the hook |
| `validate_docs` | Validate working-tree documentation; failures have `isError: true` |
| `check_status` | Inspect config and per-document status |
| `add_entry` | Append a completed item and refresh or insert the date |
| `sync_section` | Mirror a configured source's status section to other configured docs |
| `list_sections` | List real level-two headings, ignoring fenced examples |
| `update_config` | Validate and atomically update settings |

Example MCP arguments (these are tool calls, not shell commands):

```text
init_project({"projectPath":"/absolute/path/to/project"})
add_entry({"projectPath":"/absolute/path/to/project","entry":"Implemented export and verified output"})
sync_section({"projectPath":"/absolute/path/to/project","source":"AGENTS.md"})
validate_docs({"projectPath":"/absolute/path/to/project"})
```

Initialization preserves existing documents, prefers `AGENTS.md` over `CLAUDE.md`,
defaults the secondary doc to `GEMINI.md`, and creates every missing referenced doc.
Existing docs without a status section must be updated manually. Existing config is
reused on retry, allowing enforcement repair. Installation returns `installed`,
`skipped` (no Git repository), or `failed`; skipped enforcement is not protection.

## Standalone enforcement

```sh
# From the target repository root, after initializing/copying the config and docs:
sh /absolute/path/to/cato/scripts/install-hook.sh /absolute/path/to/project
python3 scripts/verify-docs.py          # Working-tree validation
python3 scripts/verify-docs.py --staged # Git index validation; also used by the hook
```

The installer copies the validator, resolves the effective hook path through Git,
upgrades its own legacy generated hook, and preserves a prior third-party hook as `pre-commit.agent-protocol.previous`. An executable
prior hook runs first; its failure blocks the commit. Installation is idempotent
and supports linked worktrees and custom `core.hooksPath`.

Stage `.agent-config.json` and the configured documents before committing. A fresh
unstaged edit cannot mask stale staged documentation. Missing validator, missing
staged config/docs, and staged symlinks block the hook. Local hooks remain
bypassable and are not installed automatically when cloning. A CI job may run the
Python command from the checkout root; `--staged` requires a populated Git index.

## Boundaries

- Paths must be normalized project-relative paths; escapes, symlink components,
  `.git` components and the config file as a document are rejected.
- Mutations return per-file `updated`, `unchanged` or `failed` outcomes. Batch
  failures are explicit; successful earlier files are not rolled back.
- Replacements are atomic per file and preserve existing mode. The server
  serializes calls within one canonical project, **within one process**. It does
  not coordinate separate servers, editors or adversarial filesystem races.
- Freshness requires today's local date even when a code change did not occur.
  Agree on timezone when using agents and CI on different hosts.
- `cato` / `node dist/index.js` starts the MCP server. There is no
  `cato init` command; use the `init_project` tool.

## Release and semantic versioning

Cato uses [`commit-and-tag-version`](https://github.com/absolute-version/commit-and-tag-version) with [`.versionrc.json`](.versionrc.json) and Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`, etc.):

```sh
npm run release:dry     # Preview next version and CHANGELOG.md diff
npm run release         # Auto-bump from commits, update CHANGELOG.md, commit & tag vX.Y.Z
npm run release:minor   # Force minor bump
npm run release:major   # Force major bump
```

`postrelease` runs `git push --follow-tags origin main`. See [Release workflow](docs/release-workflow.md) for the full commit-to-tag mapping.

## Documentation

- [Documentation index](docs/README.md)
- [Usage guide](docs/GUIDE.md) — setup, `.agent-config.json`, `Implementation Status` format, and MCP tools
- [Architecture & troubleshooting](docs/ARCHITECTURE.md)
- [Release workflow](docs/release-workflow.md)
- [Agent workflow skill](SKILL.md)

Release scripts create commits/tags and push through `postrelease`; do not run them
as a verification step.
