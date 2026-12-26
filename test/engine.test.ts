import { describe, expect, it } from 'vitest';
import {
  combineReleaseNotes,
  getLatestRelease,
  getReleasesBetween,
  getUsage,
  parseGitHubRepo,
  resolvePackage,
  writeMigrationGuide,
} from '../src/engine/index.js';
import { fakeDeps, release } from './helpers.js';

describe('parseGitHubRepo', () => {
  it.each([
    'git+https://github.com/chalk/chalk.git',
    'git://github.com/chalk/chalk.git',
    'git+ssh://git@github.com/chalk/chalk.git',
    'git@github.com:chalk/chalk.git',
    'https://github.com/chalk/chalk#readme',
    'https://github.com/chalk/chalk/',
    'github:chalk/chalk',
    'chalk/chalk',
  ])('reads %s', (url) => {
    expect(parseGitHubRepo(url)).toEqual({ owner: 'chalk', repo: 'chalk' });
  });

  it.each(['https://gitlab.com/a/b.git', 'https://notgithub.com/a/b', ''])(
    'rejects "%s"',
    (url) => {
      expect(parseGitHubRepo(url)).toBeNull();
    }
  );
});

describe('resolvePackage', () => {
  it('encodes scoped names in the registry URL', async () => {
    const deps = fakeDeps();
    await resolvePackage('@scope/pkg', deps);
    expect(deps.urls).toEqual(['https://registry.npmjs.org/@scope%2Fpkg']);
  });

  it('explains a package that does not exist', async () => {
    const deps = fakeDeps({ status: 404 });
    await expect(resolvePackage('nope', deps)).rejects.toThrow(
      'Package "nope" was not found on npm'
    );
  });
});

describe('getReleasesBetween', () => {
  const tags = (list: { tag_name: string }[]) => list.map((r) => r.tag_name);

  it('returns only releases in the range, oldest first', async () => {
    const deps = fakeDeps({
      releases: ['v5.1.0', 'v5.0.0', 'v4.1.0', 'v4.0.0', 'v3.0.0'].map((t) =>
        release(t)
      ),
    });
    const found = await getReleasesBetween('chalk', '4.0.0', '5.0.0', deps);
    expect(tags(found)).toEqual(['v4.0.0', 'v4.1.0', 'v5.0.0']);
    expect(deps.listed).toEqual([{ owner: 'chalk', repo: 'chalk' }]);
  });

  it('skips drafts, prereleases and other packages of a monorepo', async () => {
    const deps = fakeDeps({
      releases: [
        release('chalk@5.0.0'),
        release('other@4.5.0'),
        release('v5.0.0-beta.1'),
        release('v4.9.0', { draft: true }),
        release('nightly'),
      ],
    });
    const found = await getReleasesBetween('chalk', '4.0.0', '5.0.0', deps);
    expect(tags(found)).toEqual(['chalk@5.0.0']);
  });

  it.each([
    ['abc', '5.0.0', '"abc" is not a valid version'],
    ['5.0.0', '4.0.0', '5.0.0 is newer than 4.0.0'],
    ['8.0.0', '9.0.0', 'No releases found between 8.0.0 and 9.0.0'],
  ])('rejects %s to %s', async (from, to, message) => {
    const deps = fakeDeps({ releases: [release('v1.0.0')] });
    await expect(getReleasesBetween('chalk', from, to, deps)).rejects.toThrow(
      message
    );
  });

  it('explains a package with no GitHub repository', async () => {
    const deps = fakeDeps({ repository: undefined });
    await expect(getLatestRelease('chalk', deps)).rejects.toThrow(
      'does not link to a GitHub repository'
    );
  });
});

describe('getUsage', () => {
  it('prefers the GitHub README', async () => {
    const usage = await getUsage('chalk', fakeDeps());
    expect(usage.readme).toBe('# from github');
    expect(usage.latestRelease?.tag_name).toBe('v5.0.0');
  });

  it('falls back to the npm README when there is no GitHub repo', async () => {
    const usage = await getUsage('chalk', fakeDeps({ repository: undefined }));
    expect(usage).toEqual({ readme: '# from npm', latestRelease: null });
  });

  it('still returns the README when there are no releases', async () => {
    const usage = await getUsage('chalk', fakeDeps({ releases: [] }));
    expect(usage.latestRelease).toBeNull();
  });
});

describe('writeMigrationGuide', () => {
  it('leaves out empty or repeated release names', () => {
    const notes = combineReleaseNotes([
      release('v1.0.0', { name: '' }),
      release('v2.0.0'),
      release('v3.0.0', { name: 'Big one' }),
    ]);
    expect(notes).toContain('## v1.0.0\n');
    expect(notes).toContain('## v2.0.0\n');
    expect(notes).toContain('## v3.0.0 (Big one)');
  });

  it('sends the range and every release note to the model', async () => {
    const prompts: string[] = [];
    const guide = await writeMigrationGuide(
      async (_system, user) => {
        prompts.push(user);

        return 'guide';
      },
      'chalk',
      [release('v4.0.0'), release('v5.0.0')],
      { from: '4.0.0', to: '5.0.0' }
    );
    expect(guide).toBe('guide');
    expect(prompts[0]).toContain('between versions 4.0.0 and 5.0.0');
    expect(prompts[0]).toContain('notes for v4.0.0');
    expect(prompts[0]).toContain('notes for v5.0.0');
  });
});
