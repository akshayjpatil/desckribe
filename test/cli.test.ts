import { mkdtemp, readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run, type CliDeps } from '../src/cli/run.js';
import { loadApiKey, saveApiKey } from '../src/cli/config.js';
import { fakeDeps, release } from './helpers.js';

function cli(overrides: Partial<CliDeps> = {}) {
  const out: string[] = [];
  const asked: string[] = [];
  const saved: string[] = [];
  const deps: CliDeps = {
    ...fakeDeps({ releases: [release('v5.0.0'), release('v4.0.0')] }),
    version: '9.9.9',
    env: {},
    print: (line) => out.push(line),
    render: (markdown) => markdown,
    loadKey: async () => 'raw',
    saveKey: async (key) => void saved.push(key),
    clearKey: async () => void saved.push('cleared'),
    askForKey: async () => {
      asked.push('asked');

      return { key: 'raw', save: true };
    },
    summarizer: (key) => async () => `AI guide using ${key}`,
    ...overrides,
  };

  return {
    out,
    asked,
    saved,
    run: (...args: string[]) => run(args, deps),
    text: () => out.join('\n'),
  };
}

describe('desckribe', () => {
  it('lists only options that exist in --help', async () => {
    const c = cli();
    expect(await c.run('--help')).toBe(0);
    const options = [...c.text().matchAll(/--[a-z][a-z-]*/g)].map((m) => m[0]);
    expect(new Set(options)).toEqual(
      new Set([
        '--migrate',
        '--set-ai-token',
        '--clear-ai-token',
        '--help',
        '--version',
      ])
    );
  });

  it('prints the version', async () => {
    const c = cli();
    expect(await c.run('-v')).toBe(0);
    expect(c.text()).toContain('v9.9.9');
  });

  it('shows usage when no package is given', async () => {
    const c = cli();
    expect(await c.run()).toBe(1);
    expect(c.text()).toContain('Usage:');
  });

  it('rejects an unknown option', async () => {
    const c = cli();
    expect(await c.run('chalk', '--release')).toBe(1);
    expect(c.text()).toContain('Unknown option: --release');
  });

  it('warns with correct grammar in raw mode', async () => {
    const c = cli();
    expect(await c.run('chalk')).toBe(0);
    expect(c.text()).toContain('Your AI assistant is not configured');
    expect(c.text()).toContain('# from github');
  });

  it('prints the notes for a version range', async () => {
    const c = cli();
    expect(await c.run('chalk', '--migrate', '4.0.0', '5.0.0')).toBe(0);
    expect(c.text()).toContain('notes for v4.0.0');
    expect(c.text()).toContain('notes for v5.0.0');
  });

  it('prints one version when only that version is given', async () => {
    const c = cli();
    expect(await c.run('chalk', '--migrate', '4.0.0')).toBe(0);
    expect(c.text()).toContain('notes for v4.0.0');
    expect(c.text()).not.toContain('notes for v5.0.0');
  });

  it('prints the latest notes in raw mode without calling a model', async () => {
    const c = cli({
      summarizer: () => {
        throw new Error('model must not be used');
      },
    });
    expect(await c.run('chalk', '--migrate')).toBe(0);
    expect(c.text()).toContain('notes for v5.0.0');
  });

  it('uses OPENAI_API_KEY ahead of the saved setting', async () => {
    const c = cli({ env: { OPENAI_API_KEY: 'sk-env' } });
    expect(await c.run('chalk', '--migrate', '4.0.0', '5.0.0')).toBe(0);
    expect(c.text()).toContain('AI guide using sk-env');
  });

  it('uses a key the user chose not to save', async () => {
    const c = cli({
      loadKey: async () => null,
      askForKey: async () => ({ key: 'sk-once', save: false }),
    });
    expect(await c.run('chalk')).toBe(0);
    expect(c.text()).toContain('AI guide using sk-once');
    expect(c.saved).toEqual([]);
  });

  it('rejects a key that does not look like an OpenAI key', async () => {
    const c = cli({
      loadKey: async () => null,
      askForKey: async () => ({ key: 'nope', save: true }),
    });
    expect(await c.run('chalk')).toBe(1);
    expect(c.saved).toEqual([]);
  });

  it('stops quietly when the key prompt is cancelled', async () => {
    const c = cli({ loadKey: async () => null, askForKey: async () => null });
    expect(await c.run('chalk')).toBe(0);
    expect(c.text()).toContain('Cancelled');
  });

  it('sets and clears the AI token', async () => {
    const c = cli({
      askForKey: async () => ({ key: 'sk-new', save: true }),
    });
    expect(await c.run('--set-ai-token')).toBe(0);
    expect(c.text()).not.toContain('will not generate');
    expect(await c.run('--clear-ai-token')).toBe(0);
    expect(c.saved).toEqual(['sk-new', 'cleared']);
  });

  it('reports errors without a stack trace', async () => {
    const c = cli({ fetch: fakeDeps({ status: 404 }).fetch });
    expect(await c.run('nope')).toBe(1);
    expect(c.text()).toContain('Error: Package "nope" was not found on npm');
  });
});

describe('GitHub errors', () => {
  it('names GITHUB_TOKEN when GitHub rejects it', async () => {
    const github = fakeDeps().github;
    github.listReleases = async () => {
      throw Object.assign(new Error('Bad credentials'), { status: 401 });
    };
    const c = cli({ github });
    expect(await c.run('chalk', '--migrate', '4.0.0', '5.0.0')).toBe(1);
    expect(c.text()).toContain('GITHUB_TOKEN');
  });
});

describe('config file', () => {
  it('saves the key so only the owner can read it', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'desckribe-'));
    const file = path.join(dir, '.desckriberc');
    expect(await loadApiKey(file)).toBeNull();
    await saveApiKey('sk-x', file);
    expect(await loadApiKey(file)).toBe('sk-x');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      OPENAI_API_KEY: 'sk-x',
    });
  });
});
