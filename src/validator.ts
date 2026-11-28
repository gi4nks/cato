import { readFile, lstat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { AgentConfig, ValidationResult, ValidationCheck, DocStatus, MutationOutcome } from './types.js';
import { loadConfig } from './config.js';
import { atomicWrite, safeProjectPath } from './files.js';
import { parseSection, sectionHeaders, today, validDate } from './sections.js';

export async function getDocStatus(docPath: string, sectionNumber: number): Promise<DocStatus> {
  try {
    const info = await lstat(docPath);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('Document must be a regular file');
    const section = parseSection(await readFile(docPath, 'utf8'), sectionNumber);
    return { file: docPath, exists: true, hasSection: !!section, sectionHeader: section?.header, lastUpdated: section?.date, isToday: section?.date === today() };
  } catch (error) {
    return { file: docPath, exists: (error as NodeJS.ErrnoException).code !== 'ENOENT', hasSection: false, isToday: false, error: (error as Error).message };
  }
}

export async function validateProject(projectPath: string): Promise<ValidationResult> {
  const checks: ValidationCheck[] = [];
  let config: AgentConfig;
  try { config = await loadConfig(projectPath); } catch (error) {
    return { pass: false, checks: [{ name: 'config-valid', pass: false, message: (error as Error).message }], summary: `FAIL: ${(error as Error).message}` };
  }
  checks.push({ name: 'config-valid', pass: true, message: '.agent-config.json is valid' });
  for (const name of configuredNames(config)) {
    const status = await getDocStatus(await safeProjectPath(projectPath, name), config.documentation.enforceSection);
    checks.push({ name: `doc-exists:${name}`, pass: status.exists && !status.error, message: status.error ?? (status.exists ? `Found: ${name}` : `Missing: ${name}`) });
    checks.push({ name: `section:${name}`, pass: status.hasSection, message: `Section ${config.documentation.enforceSection} ${status.hasSection ? 'found' : 'missing or ambiguous'} in ${name}` });
    checks.push({ name: `date:${name}`, pass: status.isToday, message: `${name}: last updated ${status.lastUpdated ?? 'never'}; expected ${today()}` });
  }
  const failed = checks.filter(c => !c.pass);
  return { pass: failed.length === 0, checks, summary: failed.length ? `FAIL: ${failed.length} checks failed` : 'PASS: All documentation is compliant' };
}

export function configuredNames(config: AgentConfig): string[] {
  return [...new Set([config.documentation.primary, config.documentation.secondary, ...config.documentation.additional])];
}

export async function checkStatus(projectPath: string) {
  const config = await loadConfig(projectPath);
  const docFiles = configuredNames(config);
  const statuses = await Promise.all(docFiles.map(async f => getDocStatus(await safeProjectPath(projectPath, f), config.documentation.enforceSection)));
  return { configured: true, docFiles, statuses, config };
}

export async function getDocFiles(projectPath: string): Promise<string[]> {
  const config = await loadConfig(projectPath);
  return Promise.all(configuredNames(config).map(f => safeProjectPath(projectPath, f)));
}

export function extractSection(content: string, sectionNumber: number): { header: string; body: string } | null {
  const section = parseSection(content, sectionNumber);
  return section ? { header: section.header, body: section.body } : null;
}

export function replaceSection(content: string, sectionNumber: number, newSection: string): string {
  const section = parseSection(content, sectionNumber);
  if (!section) throw new Error(`Section ${sectionNumber} missing or ambiguous`);
  return content.slice(0, section.start) + newSection.trimEnd() + '\n\n' + content.slice(section.end);
}

export async function addEntryToSection(docPath: string, sectionNumber: number, entry: string, date = today()): Promise<MutationOutcome> {
  if (typeof entry !== 'string' || !entry.trim() || /[\r\n\x00]/.test(entry)) throw new Error('Entry must be a nonempty single line');
  if (!validDate(date)) throw new Error('Date must be a valid YYYY-MM-DD calendar date');
  const content = await readFile(docPath, 'utf8');
  const section = parseSection(content, sectionNumber);
  if (!section) throw new Error(`Section ${sectionNumber} missing or ambiguous in ${basename(docPath)}`);
  const header = section.header.replace(/[ \t]*\(Last[ \t]+Updated:[^)]*\)/gi, '').trimEnd() + ` (Last Updated: ${date})`;
  const bullet = `- ${entry.trim()}`;
  const start = /^###[ \t]+(?:✅[ \t]*)?Recently[ \t]+Completed[^\n]*(?:\n|$)/im.exec(section.body);
  let body = section.body;
  if (start) {
    const restStart = start.index + start[0].length;
    const next = /^###[ \t]+/m.exec(body.slice(restStart));
    const end = next ? restStart + next.index : body.length;
    body = body.slice(0, end).trimEnd() + '\n' + bullet + '\n\n' + body.slice(end);
  } else body = body.trimEnd() + '\n\n### Recently Completed\n\n' + bullet;
  await atomicWrite(docPath, replaceSection(content, sectionNumber, `${header}\n\n${body}`));
  return { file: basename(docPath), status: 'updated', message: 'Entry added' };
}

export async function syncSectionAcrossDocs(projectPath: string, sourceFile: string, sectionNumber: number): Promise<MutationOutcome[]> {
  const config = await loadConfig(projectPath);
  const names = configuredNames(config);
  if (!names.includes(sourceFile)) throw new Error('Source must be a configured document');
  const source = await safeProjectPath(projectPath, sourceFile);
  const section = parseSection(await readFile(source, 'utf8'), sectionNumber);
  if (!section) throw new Error(`Section ${sectionNumber} missing or ambiguous in source ${sourceFile}`);
  const outcomes: MutationOutcome[] = [];
  for (const name of names.filter(n => n !== sourceFile)) {
    try {
      const path = await safeProjectPath(projectPath, name);
      const content = await readFile(path, 'utf8');
      const target = parseSection(content, sectionNumber);
      if (!target) throw new Error(`Section ${sectionNumber} missing or ambiguous`);
      if (target.header === section.header && target.body === section.body) outcomes.push({ file: name, status: 'unchanged', message: 'Already up to date' });
      else {
        await atomicWrite(path, replaceSection(content, sectionNumber, `${section.header}\n\n${section.body}`));
        outcomes.push({ file: name, status: 'updated', message: 'Section synced' });
      }
    } catch (error) { outcomes.push({ file: name, status: 'failed', message: (error as Error).message }); }
  }
  return outcomes;
}

export async function listDocSections(projectPath: string, docFile?: string): Promise<Record<string, string[]>> {
  const config = await loadConfig(projectPath);
  const names = docFile ? [docFile] : configuredNames(config);
  const result: Record<string, string[]> = {};
  for (const name of names) {
    const path = await safeProjectPath(projectPath, name);
    result[name] = sectionHeaders(await readFile(path, 'utf8')).map(h => h.header.replace(/^##\s+/, ''));
  }
  return result;
}
