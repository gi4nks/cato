import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { initializeProject } from '../src/project.js';
import { validateProject } from '../src/validator.js';
import { atomicWrite } from '../src/files.js';
const repo = resolve(import.meta.dirname, '..');
async function fixture(t: any) { const root = await mkdtemp(join(tmpdir(), 'ap-mcp-test-')); t.after(() => rm(root, { recursive: true, force: true })); return root; }
async function client(t: any) { const c = new Client({ name: 'regression', version: '1' }); await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(repo, 'dist/index.js')] })); t.after(() => c.close()); return c; }
function parse(r: any) { return JSON.parse(r.content[0].text); }
test('real MCP catalogue, complete onboarding, partial failure and concurrent entries', async (t) => {
    const root = await fixture(t), c = await client(t);
    assert.deepEqual((await c.listTools()).tools.map(x => x.name), ['validate_docs', 'init_project', 'check_status', 'add_entry', 'sync_section', 'list_sections', 'update_config']);
    const call = (name: string, args: Record<string, unknown> = {}) => c.callTool({ name, arguments: { projectPath: root, ...args } });
    const init = await call('init_project');
    assert.equal(init.isError, false);
    assert.equal(parse(init).enforcement.status, 'skipped');
    assert.equal((await call('validate_docs')).isError, false);
    await Promise.all(['first concurrent entry', 'second concurrent entry'].map(entry => call('add_entry', { entry })));
    for (const name of ['AGENTS.md', 'GEMINI.md']) {
        const text = await readFile(join(root, name), 'utf8');
        assert.match(text, /first concurrent entry/);
        assert.match(text, /second concurrent entry/);
    }
    assert.equal((await call('sync_section', { source: 'AGENTS.md' })).isError, false);
    assert.equal(parse(await call('list_sections'))['AGENTS.md'].length, 1);
    const before = await readFile(join(root, '.agent-config.json'), 'utf8');
    for (const [tool, args] of [['add_entry', { entry: '' }], ['add_entry', { entry: 'x', date: '2026-02-30' }], ['add_entry', { entry: 'x\n## injection' }], ['add_entry', {}], ['update_config', { enforceSection: -1 }], ['update_config', { additional: { add: 'A.md' } }], ['update_config', { additional: { add: ['../escape.md'] } }], ['update_config', { sectionMapping: { x: { sections: [] } } }], ['list_sections', { doc: '../outside.md' }], ['sync_section', { source: '../outside.md' }], ['check_status', { unknown: true }]] as const) {
        const result = await call(tool, args as Record<string, unknown>);
        assert.equal(result.isError, true, JSON.stringify({ tool, args, result }));
    }
    assert.equal(await readFile(join(root, '.agent-config.json'), 'utf8'), before);
    await writeFile(join(root, 'GEMINI.md'), '# No status\n');
    const sync = await call('sync_section', { source: 'AGENTS.md' });
    assert.equal(sync.isError, true);
    assert.equal(parse(sync).outcomes[0].status, 'failed');
    const add = await call('add_entry', { entry: 'Partial update' });
    assert.equal(add.isError, true);
    assert.deepEqual(parse(add).outcomes.map((x: any) => x.status), ['updated', 'failed']);
    assert.equal((await call('validate_docs')).isError, true);
});
test('initialization preserves AGENTS-first detection, existing docs and repairs enforcement', async (t) => {
    const root = await fixture(t);
    spawnSync('git', ['init', '-q', root]);
    await writeFile(join(root, 'CLAUDE.md'), '# Existing Claude documentation\n');
    const result = await initializeProject({ projectPath: root });
    assert.equal(result.enforcement.status, 'installed');
    assert.equal(await readFile(join(root, 'CLAUDE.md'), 'utf8'), '# Existing Claude documentation\n');
    const config = JSON.parse(await readFile(join(root, '.agent-config.json'), 'utf8'));
    assert.equal(config.documentation.primary, 'CLAUDE.md');
    assert.deepEqual(config.documentation.additional, ['AGENTS.md']);
    const again = await initializeProject({ projectPath: root });
    assert.equal(again.configReused, true);
    assert.equal(again.enforcement.status, 'installed');
    const other = await fixture(t);
    await writeFile(join(other, 'AGENTS.md'), '# Existing Agents\n');
    await writeFile(join(other, 'CLAUDE.md'), '# Existing Claude\n');
    await initializeProject({ projectPath: other });
    assert.equal(JSON.parse(await readFile(join(other, '.agent-config.json'), 'utf8')).documentation.primary, 'AGENTS.md');
});
test('symlink config, symlink docs and absolute document paths fail safely', async (t) => {
    const root = await fixture(t), outside = await fixture(t);
    await initializeProject({ projectPath: root });
    const original = await readFile(join(root, '.agent-config.json'), 'utf8');
    await writeFile(join(outside, 'config.json'), original);
    await rm(join(root, '.agent-config.json'));
    await symlink(join(outside, 'config.json'), join(root, '.agent-config.json'));
    assert.equal((await validateProject(root)).pass, false);
    assert.equal(await readFile(join(outside, 'config.json'), 'utf8'), original);
    await rm(join(root, '.agent-config.json'));
    await writeFile(join(root, '.agent-config.json'), original);
    await rm(join(root, 'AGENTS.md'));
    await symlink(join(outside, 'config.json'), join(root, 'AGENTS.md'));
    assert.equal((await validateProject(root)).pass, false);
    await assert.rejects(initializeProject({ projectPath: outside, primary: '/absolute.md' }));
});
test('atomic replacement preserves mode and rejects symlink targets', async (t) => {
    const root = await fixture(t);
    const file = join(root, 'doc.md');
    await writeFile(file, 'old', { mode: 0o600 });
    await atomicWrite(file, 'new');
    assert.equal(await readFile(file, 'utf8'), 'new');
    const { stat } = await import('node:fs/promises');
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    await symlink(file, join(root, 'alias.md'));
    await assert.rejects(atomicWrite(join(root, 'alias.md'), 'changed'));
    assert.equal(await readFile(file, 'utf8'), 'new');
});
test('initialization reports installation failures and supports repair without overwriting docs', async (t) => {
    const root = await fixture(t), outside = await fixture(t);
    spawnSync('git', ['init', '-q', root]);
    await symlink(outside, join(root, 'scripts'));
    const first = await initializeProject({ projectPath: root });
    assert.equal(first.enforcement.status, 'failed');
    const agents = await readFile(join(root, 'AGENTS.md'), 'utf8');
    await rm(join(root, 'scripts'));
    const second = await initializeProject({ projectPath: root });
    assert.equal(second.enforcement.status, 'installed');
    assert.equal(second.configReused, true);
    assert.equal(await readFile(join(root, 'AGENTS.md'), 'utf8'), agents);
});
