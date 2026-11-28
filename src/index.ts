#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ErrorCode,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { validateProject, checkStatus, addEntryToSection, syncSectionAcrossDocs, listDocSections, configuredNames } from './validator.js';
import { loadConfig, configExists, updateConfigSection } from './config.js';
import { safeProjectPath } from './files.js';
import { initializeProject } from './project.js';
import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { ConfigUpdateOptions, MutationOutcome } from './types.js';
import { validDate } from './sections.js';
import { version } from './version.js';

const server = new Server(
  { name: 'cato', version },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'validate_docs',
      description: 'Validate that project documentation is compliant with Agent-Protocol. Checks that .agent-config.json exists, all configured doc files exist, the configured section is present, and the date is today.',
      inputSchema: {
        type: 'object',
        properties: {
          projectPath: {
            type: 'string',
            description: 'Path to the project root (defaults to current working directory)',
          },
        },
      },
    },
    {
      name: 'init_project',
      description: 'Initialize a project with Agent-Protocol. Creates missing configured docs and installs or repairs staged Git enforcement; reports actual installation state.',
      inputSchema: {
        type: 'object',
        properties: {
          projectPath: {
            type: 'string',
            description: 'Path to the project root (defaults to current working directory)',
          },
          projectName: {
            type: 'string',
            description: 'Name of the project (defaults to directory name)',
          },
          primary: {
            type: 'string',
            description: 'Primary documentation file (defaults to auto-detect: AGENTS.md > CLAUDE.md)',
          },
          secondary: {
            type: 'string',
            description: 'Secondary documentation file (defaults to GEMINI.md)',
          },
        },
      },
    },
    {
      name: 'check_status',
      description: 'Quick check of Agent-Protocol configuration and documentation status for a project.',
      inputSchema: {
        type: 'object',
        properties: {
          projectPath: {
            type: 'string',
            description: 'Path to the project root (defaults to current working directory)',
          },
        },
      },
    },
    {
      name: 'add_entry',
      description: 'Add a new entry to the Implementation Status section in all documentation files.',
      inputSchema: {
        type: 'object',
        properties: {
          projectPath: {
            type: 'string',
            description: 'Path to the project root (defaults to current working directory)',
          },
          entry: {
            type: 'string',
            description: 'The new changelog entry text (e.g. "Fixed login bug")',
          },
          date: {
            type: 'string',
            description: 'Date in YYYY-MM-DD format (defaults to today)',
          },
        },
        required: ['entry'],
      },
    },
    {
      name: 'sync_section',
      description: 'Sync the Implementation Status section from one doc file to all others.',
      inputSchema: {
        type: 'object',
        properties: {
          projectPath: {
            type: 'string',
            description: 'Path to the project root (defaults to current working directory)',
          },
          source: {
            type: 'string',
            description: 'Source doc file to copy section from (e.g. AGENTS.md)',
          },
        },
        required: ['source'],
      },
    },
    {
      name: 'list_sections',
      description: 'List all section headers from documentation files.',
      inputSchema: {
        type: 'object',
        properties: {
          projectPath: {
            type: 'string',
            description: 'Path to the project root (defaults to current working directory)',
          },
          doc: {
            type: 'string',
            description: 'Specific doc file to inspect (defaults to all configured docs)',
          },
        },
      },
    },
    {
      name: 'update_config',
      description: 'Update .agent-config.json settings (additional docs, section mapping, enforceSection).',
      inputSchema: {
        type: 'object',
        properties: {
          projectPath: {
            type: 'string',
            description: 'Path to the project root (defaults to current working directory)',
          },
          additional: {
            type: 'object',
            properties: {
              add: {
                type: 'array',
                items: { type: 'string' },
                description: 'Doc files to add (e.g. ["AGENTS.md", "CHANGELOG.md"])',
              },
              remove: {
                type: 'array',
                items: { type: 'string' },
                description: 'Doc files to remove',
              },
            },
            description: 'Modify additional documentation files',
          },
          enforceSection: {
            type: 'integer',
            minimum: 1,
            description: 'Section number to enforce for Implementation Status',
          },
          sectionMapping: {
            type: 'object',
            description: 'Key-value pairs of section name → { sections: number[], description: string }',
            additionalProperties: {
              type: 'object',
              properties: {
                sections: {
                  type: 'array',
                  items: { type: 'integer', minimum: 1 },
                },
                description: { type: 'string' },
              },
              required: ['sections', 'description'],
            },
          },
        },
      },
    },
  ],
}));

const pending = new Map<string, Promise<unknown>>();
async function withProject<T>(root: string, action: () => Promise<T>): Promise<T> {
  const previous = pending.get(root) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(action);
  pending.set(root, current);
  try { return await current; } finally { if (pending.get(root) === current) pending.delete(root); }
}

function validateArguments(name: string, value: unknown): Record<string, unknown> {
  const args = value ?? {};
  if (typeof args !== 'object' || Array.isArray(args)) throw new Error('Arguments must be an object');
  const a = args as Record<string, unknown>;
  const fields: Record<string, string[]> = {
    validate_docs: [], check_status: [], init_project: ['projectName', 'primary', 'secondary'],
    add_entry: ['entry', 'date'], sync_section: ['source'], list_sections: ['doc'],
    update_config: ['additional', 'enforceSection', 'sectionMapping'],
  };
  if (!fields[name]) throw new Error(`Unknown tool: ${name}`);
  for (const [key, value] of Object.entries(a)) {
    if (!['projectPath', ...fields[name]].includes(key)) throw new Error(`Unknown argument: ${key}`);
    if (!['additional', 'enforceSection', 'sectionMapping'].includes(key) && (typeof value !== 'string' || !value.trim() || /[\r\n\x00]/.test(value))) throw new Error(`${key} must be a nonempty single-line string`);
  }
  if (name === 'add_entry' && typeof a.entry !== 'string') throw new Error('entry is required');
  if (name === 'sync_section' && typeof a.source !== 'string') throw new Error('source is required');
  if (a.date !== undefined && !validDate(a.date as string)) throw new Error('Date must be a valid YYYY-MM-DD calendar date');
  if (a.enforceSection !== undefined && (!Number.isSafeInteger(a.enforceSection) || Number(a.enforceSection) < 1)) throw new Error('enforceSection must be a positive integer');
  if (a.additional !== undefined) {
    if (!a.additional || typeof a.additional !== 'object' || Array.isArray(a.additional)) throw new Error('additional must be an object');
    for (const [key, value] of Object.entries(a.additional)) {
      if (!['add', 'remove'].includes(key) || !Array.isArray(value) || value.some(v => typeof v !== 'string')) throw new Error('additional.add/remove must be string arrays');
    }
  }
  if (a.sectionMapping !== undefined && (!a.sectionMapping || typeof a.sectionMapping !== 'object' || Array.isArray(a.sectionMapping))) throw new Error('sectionMapping must be an object');
  return a;
}

function response(data: unknown, isError = false) {
  return { content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }], isError };
}

server.setRequestHandler(CallToolRequestSchema, async request => {
  try {
    const name = request.params.name;
    const args = validateArguments(name, request.params.arguments);
    const root = await realpath(resolve((args.projectPath as string | undefined) || process.env.CWD || process.cwd()));
    return await withProject(root, async () => {
      switch (name) {
        case 'validate_docs': {
          const result = await validateProject(root);
          return response(result, !result.pass);
        }
        case 'init_project': {
          const result = await initializeProject({ projectPath: root, projectName: args.projectName as string | undefined, primary: args.primary as string | undefined, secondary: args.secondary as string | undefined });
          return response(result, result.enforcement.status === 'failed');
        }
        case 'check_status': {
          if (!(await configExists(root))) return response({ configured: false, message: 'Call init_project to initialize this project' });
          return response(await checkStatus(root));
        }
        case 'add_entry': {
          const config = await loadConfig(root);
          const outcomes: MutationOutcome[] = [];
          for (const file of configuredNames(config)) {
            try {
              const outcome = await addEntryToSection(await safeProjectPath(root, file), config.documentation.enforceSection, args.entry as string, args.date as string | undefined);
              outcomes.push({ ...outcome, file });
            } catch (error) { outcomes.push({ file, status: 'failed', message: (error as Error).message }); }
          }
          return response({ outcomes }, outcomes.some(o => o.status === 'failed'));
        }
        case 'sync_section': {
          const config = await loadConfig(root);
          const outcomes = await syncSectionAcrossDocs(root, args.source as string, config.documentation.enforceSection);
          return response({ outcomes }, outcomes.some(o => o.status === 'failed'));
        }
        case 'list_sections': return response(await listDocSections(root, args.doc as string | undefined));
        case 'update_config': return response(await updateConfigSection(root, { additional: args.additional, enforceSection: args.enforceSection, sectionMapping: args.sectionMapping } as ConfigUpdateOptions));
        default: throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
      }
    });
  } catch (error) { return response({ error: (error as Error).message }, true); }
});

async function main() { await server.connect(new StdioServerTransport()); }
main().catch(error => { console.error(error); process.exitCode = 1; });
