import { readFile, access } from 'node:fs/promises';
import type { AgentConfig, ConfigUpdateOptions } from './types.js';
import { atomicWrite, documentName, safeProjectPath } from './files.js';

export function findConfigPath(projectPath: string): string { return `${projectPath}/.agent-config.json`; }

export async function configExists(projectPath: string): Promise<boolean> {
  const path = await safeProjectPath(projectPath, '.agent-config.json', true);
  try { await access(path); return true; } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateConfig(value: unknown): AgentConfig {
  if (!record(value) || typeof value.projectName !== 'string' || !value.projectName.trim() || /[\r\n]/.test(value.projectName)) throw new Error('Invalid config: projectName must be a nonempty single-line string');
  const d = value.documentation;
  if (!record(d)) throw new Error('Invalid config: documentation must be an object');
  documentName(d.primary); documentName(d.secondary);
  if (!Array.isArray(d.additional)) throw new Error('Invalid config: documentation.additional must be an array');
  d.additional.forEach(documentName);
  if (!Number.isSafeInteger(d.enforceSection) || Number(d.enforceSection) < 1) throw new Error('Invalid config: enforceSection must be a positive integer');
  if (!record(value.sectionMapping)) throw new Error('Invalid config: sectionMapping must be an object');
  for (const [key, mapping] of Object.entries(value.sectionMapping)) {
    if (!key.trim() || !record(mapping) || !Array.isArray(mapping.sections) || mapping.sections.some(n => !Number.isSafeInteger(n) || n < 1) || typeof mapping.description !== 'string') {
      throw new Error(`Invalid config: invalid sectionMapping entry ${key}`);
    }
  }
  return value as unknown as AgentConfig;
}

export async function validateConfigPaths(projectPath: string, config: AgentConfig): Promise<void> {
  for (const name of new Set([config.documentation.primary, config.documentation.secondary, ...config.documentation.additional])) await safeProjectPath(projectPath, name);
}

export async function loadConfig(projectPath: string): Promise<AgentConfig> {
  try {
    const path = await safeProjectPath(projectPath, '.agent-config.json', true);
    const config = validateConfig(JSON.parse(await readFile(path, 'utf8')));
    await validateConfigPaths(projectPath, config);
    return config;
  } catch (error) { throw new Error(`Invalid config (.agent-config.json): ${(error as Error).message}`); }
}

export async function updateConfigSection(projectPath: string, options: ConfigUpdateOptions): Promise<AgentConfig> {
  const config = await loadConfig(projectPath);
  if (options.enforceSection !== undefined) config.documentation.enforceSection = options.enforceSection;
  if (options.additional) {
    const docs = new Set(config.documentation.additional);
    for (const name of options.additional.add ?? []) docs.add(name);
    for (const name of options.additional.remove ?? []) docs.delete(name);
    config.documentation.additional = [...docs];
  }
  if (options.sectionMapping) config.sectionMapping = { ...config.sectionMapping, ...options.sectionMapping };
  validateConfig(config);
  await validateConfigPaths(projectPath, config);
  await atomicWrite(await safeProjectPath(projectPath, '.agent-config.json', true), JSON.stringify(config, null, 2) + '\n');
  return config;
}

export function generateDefaultConfig(projectName: string, primary = 'AGENTS.md', secondary = 'GEMINI.md'): AgentConfig {
  return {
    projectName,
    documentation: {
      primary,
      secondary,
      additional: [],
      enforceSection: 11,
    },
    sectionMapping: {
      newFeature: {
        sections: [2, 3, 4],
        description: 'New feature additions (components, APIs, commands)',
      },
      aiStrategy: {
        sections: [6],
        description: 'Changes to AI behavior, prompting, or model configuration',
      },
      uiChange: {
        sections: [5],
        description: 'UI/UX modifications or new interface elements',
      },
      toolCommand: {
        sections: [8],
        description: 'New or modified CLI commands, scripts, or tools',
      },
      architecture: {
        sections: [9],
        description: 'Architectural decisions, patterns, or structural changes',
      },
    },
  };
}
