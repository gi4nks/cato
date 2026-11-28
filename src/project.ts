import { access, realpath } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { configExists, generateDefaultConfig, loadConfig, validateConfig, validateConfigPaths } from './config.js';
import { atomicWrite, createDocument, safeProjectPath } from './files.js';
import { sectionTemplate } from './sections.js';
import { configuredNames } from './validator.js';
import type { InitOptions } from './types.js';
const run = promisify(execFile);

export async function initializeProject(options: InitOptions) {
  const root = await realpath(options.projectPath);
  const reused = await configExists(root);
  let config;
  if (reused) config = await loadConfig(root);
  else {
    let primary = options.primary;
    if (!primary) {
      primary = 'AGENTS.md';
      for (const candidate of ['AGENTS.md', 'CLAUDE.md']) {
        try { await access(await safeProjectPath(root, candidate)); primary = candidate; break; } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
    }
    config = generateDefaultConfig(options.projectName || basename(root), primary, options.secondary || 'GEMINI.md');
    config.documentation.additional = primary !== 'AGENTS.md' && config.documentation.secondary !== 'AGENTS.md' ? ['AGENTS.md'] : [];
    validateConfig(config);
    await validateConfigPaths(root, config);
    await atomicWrite(await safeProjectPath(root, '.agent-config.json', true), JSON.stringify(config, null, 2) + '\n');
  }
  const documents = [];
  for (const name of configuredNames(config)) {
    const created = await createDocument(root, name, sectionTemplate(config.projectName, config.documentation.enforceSection));
    documents.push({ file: name, status: created ? 'created' : 'preserved' });
  }
  let enforcement;
  try {
    const script = fileURLToPath(new URL('../scripts/verify-docs.py', import.meta.url));
    const { stdout } = await run('python3', [script, '--install-hook', root]);
    enforcement = JSON.parse(stdout);
  } catch (error) {
    enforcement = { status: 'failed', message: (error as Error).message };
  }
  return { projectPath: root, configReused: reused, documents, enforcement };
}
