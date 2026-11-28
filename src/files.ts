import { lstat, realpath, readFile, open, rename, unlink, mkdir } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

export function documentName(name: unknown): string {
  if (typeof name !== 'string' || !name.trim() || name !== name.trim() || /[\\\x00-\x1f\x7f:]/.test(name) || isAbsolute(name)) {
    throw new Error('Document path must be a nonempty project-relative path');
  }
  const parts = name.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || p.toLowerCase() === '.git') || name === '.agent-config.json') {
    throw new Error(`Unsafe document path: ${name}`);
  }
  return name;
}

export async function safeProjectPath(projectPath: string, name: string, config = false): Promise<string> {
  if (!config) documentName(name);
  const root = await realpath(projectPath);
  const dest = resolve(root, name);
  if (relative(root, dest).split(sep).includes('..') || dest === root) throw new Error(`Path escapes project: ${name}`);
  let current = root;
  for (const part of relative(root, dest).split(sep)) {
    current = resolve(current, part);
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink()) throw new Error(`Symlink paths are not allowed: ${name}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return dest;
}

export async function atomicWrite(path: string, content: string): Promise<void> {
  let mode = 0o644;
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Not a regular file: ${path}`);
    mode = info.mode & 0o777;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const temporary = resolve(dirname(path), `.agent-protocol-${randomUUID()}.tmp`);
  try {
    const file = await open(temporary, 'wx', mode);
    try { await file.writeFile(content, 'utf8'); await file.sync(); } finally { await file.close(); }
    await rename(temporary, path);
  } finally { await unlink(temporary).catch(() => {}); }
}

export async function createDocument(projectPath: string, name: string, content: string): Promise<boolean> {
  const path = await safeProjectPath(projectPath, name);
  await mkdir(dirname(path), { recursive: true });
  const checked = await safeProjectPath(projectPath, name);
  try { await readFile(checked); return false; } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const file = await open(checked, 'wx', 0o644);
  try { await file.writeFile(content, 'utf8'); } finally { await file.close(); }
  return true;
}
