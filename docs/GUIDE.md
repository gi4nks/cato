# Cato Usage Guide

## 1. Build and Connect

Prerequisites: Node.js 22.20+, Python 3.10+, Git, and a POSIX shell.

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
```

Register `node /absolute/path/to/cato/dist/index.js` as a local stdio MCP server in your client. The binary starts an MCP server, not a subcommand CLI.

## 2. Initialize a Project

Call `init_project` with `{"projectPath":"/absolute/path/to/project"}`:
- Picks existing `AGENTS.md` over `CLAUDE.md` unless `primary` is explicit; defaults `secondary` to `GEMINI.md`.
- Preserves existing files and creates missing referenced docs.
- Reuses existing `.agent-config.json` on retry so you can repair hook installation without overwriting docs.
- Reports hook status: `installed`, `skipped` (not a Git repo), or `failed`.

You can also install the hook directly:

```sh
sh /absolute/path/to/cato/scripts/install-hook.sh /absolute/path/to/project
```

## 3. Configuration (`.agent-config.json`)

`.agent-config.json` lives at the project root. Every field below is required:

```json
{
  "projectName": "my-project",
  "documentation": {
    "primary": "AGENTS.md",
    "secondary": "GEMINI.md",
    "additional": [],
    "enforceSection": 11
  },
  "sectionMapping": {
    "architecture": {
      "sections": [9],
      "description": "Structural changes"
    }
  }
}
```

- `projectName`: nonempty single-line display name.
- `primary`, `secondary`, `additional`: normalized project-relative paths (duplicates deduplicated; `..`, `.`, absolute paths, symlinks, `.git`, and `.agent-config.json` are rejected).
- `enforceSection`: positive safe integer applied across TypeScript and Python validators.
- `sectionMapping`: advisory guidance for agents; not enforced by validators.

## 4. `Implementation Status` Format

Each configured document needs exactly one level-two heading matching `enforceSection` (default `11`) with today's local `YYYY-MM-DD` date:

```markdown
## 11. Implementation Status (Last Updated: 2026-11-28)

### Recently Completed

- Describe what changed and how it was verified.

### Current Architecture Snapshot

Describe the current structure.

### Known Active Areas

List ongoing work.

### Known Gaps / TODOs

Record remaining limitations.
```

Rules:
- The single date must be a valid `YYYY-MM-DD` calendar date in the heading (dates in the body do not count).
- Numbered level-two headings are matched case-insensitively (`## 11. Implementation Status` and `## Section 11: Implementation Status` are accepted).
- Fenced code examples are ignored; duplicate matching sections fail.

## 5. MCP Tools

All tools accept optional `projectPath` (always pass an explicit absolute path). Failures set `isError: true`.

| Tool | Other Arguments | Behavior |
| --- | --- | --- |
| `validate_docs` | — | Validates working-tree docs against `.agent-config.json` |
| `init_project` | `projectName?`, `primary?`, `secondary?` | Initializes config, missing docs, and Git hook |
| `check_status` | — | Returns config and per-file health (`configured: false` if missing) |
| `add_entry` | `entry` (required), `date?` | Appends item under `Recently Completed` and refreshes heading date |
| `sync_section` | `source` (required) | Mirrors the status block from `source` to all other configured docs |
| `list_sections` | `doc?` | Lists real level-two headings, ignoring fenced examples |
| `update_config` | `additional?`, `enforceSection?`, `sectionMapping?` | Validates and atomically updates `.agent-config.json` |

## 6. Daily Workflow

1. Implement and test your change.
2. Call `add_entry` (and `sync_section` if you track multiple docs), then `validate_docs`.
3. Stage source changes, `.agent-config.json`, and updated docs.
4. Run `python3 scripts/verify-docs.py --staged` (or commit directly; the hook validates staged blobs).
