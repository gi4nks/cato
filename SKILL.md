---
name: cato
description: >-
  Enforces documentation compliance by maintaining an Implementation Status
  section in project docs (Agent-Protocol). Always follow when working on
  projects with .agent-config.json or when AGENTS.md references cato or
  agent-protocol.
---

# Cato (Agent-Protocol)

When working on projects using Agent-Protocol, you MUST keep the documentation in sync with every code change.

## Workflow

After making changes to the codebase:

1. **Update Implementation Status** in all doc files
   - Open each file listed in `.agent-config.json` (primary, secondary, additional)
   - Find section `{enforceSection}` (default: 11)
   - Update `(Last Updated: YYYY-MM-DD)` to today's date
   - Add entries under `### Recently Completed` describing what changed

2. **Validate compliance**
   - Call the `validate_docs` MCP tool to check all files pass
   - If validation fails, fix the reported issues and re-validate

3. **Keep sections in sync**
   - Call `sync_section` MCP tool to mirror Implementation Status across all doc files
   - Or manually ensure consistency

## MCP Tools

| Tool | When to use |
|------|-------------|
| `validate_docs` | After every change session, before commit |
| `init_project` | First-time setup of a new project |
| `check_status` | Quick overview of config and doc health |
| `add_entry` | Append a new completed item |
| `sync_section` | Mirror section 11 across all doc files |
| `list_sections` | See all section headers |
| `update_config` | Modify `.agent-config.json` settings |

## Section Format

```markdown
## 11. Implementation Status (Last Updated: YYYY-MM-DD)

### Recently Completed

- Description of change

### Current Architecture Snapshot

<!-- AI: Update this section with current architectural state -->

### Known Active Areas

<!-- AI: List areas currently being worked on -->

### Known Gaps / TODOs

<!-- AI: List incomplete features or future improvements -->
```

## Change Type Mapping

The `.agent-config.json` defines which sections to update per change type:

| Change Type | Sections | Description |
|-------------|----------|-------------|
| `newFeature` | 2, 3, 4 | New components, APIs, commands |
| `aiStrategy` | 6 | AI behavior, model configuration |
| `uiChange` | 5 | UI/UX modifications |
| `toolCommand` | 8 | CLI commands, scripts |
| `architecture` | 9 | Structural changes |

## Example Session

```
User: "Add user login endpoint"
Agent:
  1. Implements the feature
  2. Calls add_entry("Added POST /api/auth/login endpoint")
  3. Calls validate_docs
  4. Reviews and stages the requested files; commits only when the user asks
```

## Reliability contract

- Validation proves structural freshness, not semantic accuracy. Section mappings are advisory.
- Use an explicit absolute projectPath and inspect MCP isError and all per-file outcomes.
- Stage config and documentation before committing: installed hooks validate Git index blobs.
- Missing target status sections must be created manually; sync_section reports them as failures.
- add_entry repairs a missing heading date but rejects absent/ambiguous sections.
- init_project reuses existing config to repair enforcement and reports installed/skipped/failed.
- Mutations are atomic per file; partial batches and separate server processes are not transactions.
