# Architecture & Troubleshooting

Cato exposes seven local stdio MCP tools and a standalone Python validator/hook. Persistence is project-local JSON/Markdown and Git hook files; no LLM provider or external service is required.

## Module Boundaries

```text
MCP client → src/index.ts (validation, per-project queue, MCP errors)
              ├─ src/project.ts (initialization and hook install outcomes)
              ├─ src/config.ts (config schema validation and atomic updates)
              └─ src/validator.ts (validation, append, sync, section listing)
                   ├─ src/sections.ts (numbered Markdown policy and local dates)
                   └─ src/files.ts (contained paths and atomic replacement)

init_project / install-hook.sh → verify-docs.py --install-hook PROJECT
Git pre-commit → preserved executable prior hook → verify-docs.py --staged
```

`src/version.ts` reads `package.json` for MCP server identity. Shared fixtures in `tests/fixtures/status-cases.json` enforce parity between TypeScript and `scripts/verify-docs.py`.

## Security & Atomicity Invariants

- **Path containment**: Document paths must be normalized project-relative paths. Traversal (`..`), `.`, backslashes, colons, `.git` components, symlinks, and `.agent-config.json` itself are rejected.
- **Atomic writes**: Replacements write to a sibling temporary file, fsync, and rename atomically while preserving file mode.
- **Per-project serialization**: Calls targeting the same canonical project path are serialized within a single server process. Separate processes or external editors are not locked.
- **Partial batches**: Multi-file operations (`add_entry`, `sync_section`) return per-file `updated`, `unchanged`, or `failed` outcomes; successful earlier files are not rolled back.
- **Staged enforcement**: `verify-docs.py --staged` reads Git index blobs (`git show :path`), so unstaged working-tree edits cannot mask stale staged documentation.

## Troubleshooting

- **Hook blocks commit with stale/missing doc**: Stage `.agent-config.json` and all configured docs updated with today's local date, then re-run `python3 scripts/verify-docs.py --staged`.
- **Prior hook blocks commit**: `install-hook.sh` preserves any existing executable hook as `pre-commit.agent-protocol.previous` and runs it first. Check that script if a commit fails before Cato's check.
- **Worktrees / custom `core.hooksPath`**: Installation resolves the effective hook path via `git rev-parse --git-path hooks/pre-commit`. Symlink hook paths are rejected.
- **MCP server hangs silently**: `node dist/index.js` is a stdio MCP server waiting for JSON-RPC messages. There is no `cato init` CLI command; invoke the `init_project` MCP tool instead.
