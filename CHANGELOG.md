# Changelog

All notable changes to this project will be documented in this file. See [commit-and-tag-version](https://github.com/absolute-version/commit-and-tag-version) for commit guidelines.

## 1.0.0 (2026-11-28)

### Features

- Local stdio MCP server (`@gi4nks/cato`) with 7 tools (`init_project`, `validate_docs`, `check_status`, `add_entry`, `sync_section`, `list_sections`, `update_config`).
- Standalone Python validator (`scripts/verify-docs.py`) and idempotent `pre-commit` Git hook installer (`scripts/install-hook.sh`) with staged blob validation and custom `hooksPath`/worktree support.
- Semantic versioning setup (`commit-and-tag-version`, `.versionrc.json`) and GitHub Actions CI & Release workflows.
