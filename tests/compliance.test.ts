import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir, symlink, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { getDocStatus, validateProject, addEntryToSection, syncSectionAcrossDocs, extractSection } from '../src/validator.js';
import { generateDefaultConfig, updateConfigSection } from '../src/config.js';
const repo = resolve(import.meta.dirname, '..');
const python = join(repo, 'scripts/verify-docs.py');
const installer = join(repo, 'scripts/install-hook.sh');
const day = new Date();
const today = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
const section = (date = today, n = 11) => `## ${n}. Implementation Status (Last Updated: ${date})\n\n### Recently Completed\n\n- Existing\n`;
async function fixture(t: any) { const root = await mkdtemp(join(tmpdir(), 'agent-protocol-test-')); t.after(() => rm(root, { recursive: true, force: true })); return root; }
async function setup(root: string) {
    await writeFile(join(root, '.agent-config.json'), JSON.stringify(generateDefaultConfig('test')));
    for (const f of ['AGENTS.md', 'GEMINI.md'])
        await writeFile(join(root, f), section());
}
function git(root: string, ...args: string[]) { const p = spawnSync('git', args, { cwd: root, encoding: 'utf8' }); assert.equal(p.status, 0, p.stderr); return p.stdout.trim(); }
function pyStatus(path: string, n: number) { const p = spawnSync('python3', ['-c', 'import runpy,json,sys; m=runpy.run_path(sys.argv[1]); print(json.dumps(m["get_doc_status"](sys.argv[2],int(sys.argv[3]))))', python, path, String(n)], { encoding: 'utf8' }); assert.equal(p.status, 0, p.stderr); return JSON.parse(p.stdout); }
const cases = JSON.parse(await readFile(join(repo, 'tests/fixtures/status-cases.json'), 'utf8'));
for (const c of cases)
    test(`shared policy: ${c.name}`, async (t) => { const root = await fixture(t); const path = join(root, 'AGENTS.md'); await writeFile(path, c.content.replaceAll('{today}', today)); const ts = await getDocStatus(path, c.number); const py = pyStatus(path, c.number); assert.equal(ts.hasSection, c.hasSection); assert.equal(ts.isToday, c.isToday); assert.equal(py.has_section, c.hasSection); assert.equal(py.is_today, c.isToday); });
test('append repairs absent date and targets only the configured number', async (t) => { const r = await fixture(t), p = join(r, 'A.md'); await writeFile(p, section('2000-01-01', 9) + '\n## 11. Implementation Status\n\n### Recently Completed\n\n## Next\nUnrelated\n'); await addEntryToSection(p, 11, 'Fixed regression'); const text = await readFile(p, 'utf8'); assert.match(text, /## 11\. Implementation Status \(Last Updated: /); assert.match(text, /Fixed regression/); assert.match(text, /## Next\nUnrelated/); assert.match(text, /## 9\. Implementation Status \(Last Updated: 2000-01-01\)/); });
test('sync missing target is a failure rather than unchanged', async (t) => { const r = await fixture(t); await setup(r); await writeFile(join(r, 'GEMINI.md'), '# Missing section\n'); const result = await syncSectionAcrossDocs(r, 'AGENTS.md', 11); assert.match(JSON.stringify(result), /missing|not found/i); assert.doesNotMatch(JSON.stringify(result), /already up to date/); assert.equal(await readFile(join(r, 'GEMINI.md'), 'utf8'), '# Missing section\n'); });
test('invalid config is a failed check without null dereference in both runtimes', async (t) => {
    const r = await fixture(t);
    for (const bad of ['{', '{}', JSON.stringify({ ...generateDefaultConfig('x'), documentation: { enforceSection: 0 } })]) {
        await writeFile(join(r, '.agent-config.json'), bad);
        const result = await validateProject(r);
        assert.equal(result.pass, false);
        assert.match(result.summary, /config/i);
        const py = spawnSync('python3', [python], { cwd: r, encoding: 'utf8' });
        assert.notEqual(py.status, 0);
        assert.doesNotMatch(py.stderr, /Traceback/);
    }
});
test('unsafe config update preserves config and rejects traversal and symlinks', async (t) => {
    const r = await fixture(t);
    await setup(r);
    const before = await readFile(join(r, '.agent-config.json'), 'utf8');
    for (const options of [{ additional: { add: ['../outside.md'] } }, { enforceSection: -1 }, { additional: { add: ['.git/config'] } }])
        await assert.rejects(updateConfigSection(r, options));
    assert.equal(await readFile(join(r, '.agent-config.json'), 'utf8'), before);
    await symlink(tmpdir(), join(r, 'linked'));
    await assert.rejects(updateConfigSection(r, { additional: { add: ['linked/outside.md'] } }));
});
test('invalid entry/date and missing section do not write', async (t) => {
    const r = await fixture(t), p = join(r, 'A.md');
    await writeFile(p, section());
    for (const [entry, date] of [['x', '2026-02-30'], ['x\n## Injected', today], ['', today]])
        await assert.rejects(addEntryToSection(p, 11, entry, date));
    assert.equal(await readFile(p, 'utf8'), section());
});
test('hook blocks absent validator, checks index and preserves existing hooks idempotently', async (t) => { const r = await fixture(t); git(r, 'init', '-q'); git(r, 'config', 'user.email', 'test@example.invalid'); git(r, 'config', 'user.name', 'Test'); await setup(r); const hooks = join(r, '.git/hooks'); await writeFile(join(hooks, 'pre-commit'), '#!/bin/sh\n# Agent-Protocol managed pre-commit v2\n[ ! -f BLOCK ]\n'); await chmod(join(hooks, 'pre-commit'), 0o755); let install = spawnSync('sh', [installer, r], { encoding: 'utf8' }); assert.equal(install.status, 0, install.stderr); install = spawnSync('sh', [installer, r], { encoding: 'utf8' }); assert.equal(install.status, 0, install.stderr); git(r, 'add', '.'); let commit = spawnSync('git', ['commit', '-qm', 'valid'], { cwd: r, encoding: 'utf8' }); assert.equal(commit.status, 0, commit.stdout + commit.stderr); await writeFile(join(r, 'BLOCK'), ''); commit = spawnSync('git', ['commit', '--allow-empty', '-qm', 'blocked prior hook'], { cwd: r, encoding: 'utf8' }); assert.notEqual(commit.status, 0); await rm(join(r, 'BLOCK')); await writeFile(join(r, 'AGENTS.md'), section('2000-01-01')); git(r, 'add', 'AGENTS.md'); await writeFile(join(r, 'AGENTS.md'), section()); commit = spawnSync('git', ['commit', '-qm', 'stale index'], { cwd: r, encoding: 'utf8' }); assert.notEqual(commit.status, 0); git(r, 'add', 'AGENTS.md'); await rm(join(r, 'scripts/verify-docs.py')); const hook = spawnSync('sh', [join(hooks, 'pre-commit')], { cwd: r, encoding: 'utf8' }); assert.notEqual(hook.status, 0); assert.match(hook.stdout + hook.stderr, /missing|not found/i); });
test('installer supports custom hooksPath and linked worktrees', async (t) => { const r = await fixture(t); git(r, 'init', '-q'); git(r, 'config', 'user.email', 'test@example.invalid'); git(r, 'config', 'user.name', 'Test'); await setup(r); git(r, 'add', '.'); git(r, 'commit', '-qm', 'seed'); git(r, 'config', 'core.hooksPath', '.custom-hooks'); let p = spawnSync('sh', [installer, r], { encoding: 'utf8' }); assert.equal(p.status, 0, p.stderr); assert.match(await readFile(join(r, '.custom-hooks/pre-commit'), 'utf8'), /Agent-Protocol/); const worktree = join(r, 'worktree'); git(r, 'worktree', 'add', '-qb', 'test-worktree', worktree); p = spawnSync('sh', [installer, worktree], { encoding: 'utf8' }); assert.equal(p.status, 0, p.stderr); assert.match(await readFile(join(worktree, '.custom-hooks/pre-commit'), 'utf8'), /Agent-Protocol/); });
test('staged missing documents and staged symlinks fail closed', async (t) => {
    const root = await fixture(t);
    git(root, 'init', '-q');
    await setup(root);
    git(root, 'add', '.agent-config.json', 'AGENTS.md');
    let p = spawnSync('python3', [python, '--staged'], { cwd: root, encoding: 'utf8' });
    assert.notEqual(p.status, 0);
    assert.match(p.stderr, /Missing.*staged file/i);
    await rm(join(root, 'GEMINI.md'));
    await symlink('AGENTS.md', join(root, 'GEMINI.md'));
    git(root, 'add', 'GEMINI.md');
    p = spawnSync('python3', [python, '--staged'], { cwd: root, encoding: 'utf8' });
    assert.notEqual(p.status, 0);
    assert.match(p.stderr, /Symlink|regular file/i);
});
test('missing section append is rejected and unrelated content is preserved', async (t) => {
    const root = await fixture(t), path = join(root, 'A.md');
    const original = '# Documentation\n\n```md\n' + section() + '```\n';
    await writeFile(path, original);
    await assert.rejects(addEntryToSection(path, 11, 'Must not create an entry in an example'), /missing|ambiguous/i);
    assert.equal(await readFile(path, 'utf8'), original);
});
test('integer-valued JSON numbers have the same config policy in both runtimes', async (t) => {
    const root = await fixture(t);
    await setup(root);
    const text = (await readFile(join(root, '.agent-config.json'), 'utf8')).replace('"enforceSection":11', '"enforceSection":11.0');
    await writeFile(join(root, '.agent-config.json'), text);
    assert.equal((await validateProject(root)).pass, true);
    const py = spawnSync('python3', [python], { cwd: root, encoding: 'utf8' });
    assert.equal(py.status, 0, py.stderr);
});
test('upgrading a legacy generated hook removes its obsolete working-tree check', async (t) => {
    const root = await fixture(t);
    git(root, 'init', '-q');
    git(root, 'config', 'user.email', 'test@example.invalid');
    git(root, 'config', 'user.name', 'Test');
    await setup(root);
    await writeFile(join(root, '.git/hooks/pre-commit'), '#!/bin/sh\n# Agent-Protocol pre-commit hook\n\nPYTHON_SCRIPT="$(git rev-parse --show-toplevel)/scripts/verify-docs.py"\nif [ -f "$PYTHON_SCRIPT" ]; then\n    python3 "$PYTHON_SCRIPT"\n    if [ $? -ne 0 ]; then\n        echo "❌ COMMIT BLOCKED by Agent-Protocol: Documentation not updated"\n        echo "Run: python3 scripts/verify-docs.py"\n        exit 1\n    fi\nfi\n');
    await chmod(join(root, '.git/hooks/pre-commit'), 0o755);
    const install = spawnSync('sh', [installer, root], { encoding: 'utf8' });
    assert.equal(install.status, 0, install.stderr);
    git(root, 'add', '.');
    await writeFile(join(root, 'AGENTS.md'), section('2000-01-01'));
    const commit = spawnSync('git', ['commit', '-qm', 'fresh staged documents'], { cwd: root, encoding: 'utf8' });
    assert.equal(commit.status, 0, commit.stdout + commit.stderr);
});
