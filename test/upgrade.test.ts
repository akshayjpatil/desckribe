import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getReleasesBetween } from '../src/engine/index.js';
import { runUpgrade } from '../src/cli/upgrade.js';
import {
  checkCommands,
  checkUpgrade,
  collectNotes,
  exec,
  findUsages,
  installCommands,
  isRelevantGuide,
  parseChangelog,
  peerWarnings,
  planUpgrade,
  readProject,
  resolveUpgrade,
  scanProject,
  startUpgrade,
  type Exec,
  type Project,
  type VersionInfo,
} from '../src/upgrade/index.js';
import { fakeDeps, release } from './helpers.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'desckribe-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function write(file: string, content: string | object) {
  await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
  await writeFile(
    path.join(dir, file),
    typeof content === 'string' ? content : JSON.stringify(content)
  );
}

async function install(name: string, version: string) {
  await write(`node_modules/${name}/package.json`, { name, version });
}

type Registry = Record<string, Record<string, VersionInfo>>;

/** Answers registry requests; "latest" is the last version listed. */
function registry(packages: Registry): typeof fetch {
  return async (url) => {
    const name = decodeURIComponent(
      String(url).replace('https://registry.npmjs.org/', '')
    );
    const versions = packages[name];

    if (!versions) return new Response('', { status: 404 });

    return new Response(
      JSON.stringify({
        'dist-tags': { latest: Object.keys(versions).at(-1) },
        versions,
        repository: { url: 'git+https://github.com/o/r.git' },
      })
    );
  };
}

const peers = (needed: Record<string, string>): VersionInfo => ({
  peerDependencies: needed,
});

const REACT: Registry = {
  react: { '18.2.0': {}, '19.0.0': {}, '19.1.0': {} },
  'react-dom': {
    '18.2.0': peers({ react: '^18.2.0' }),
    '19.1.0': peers({ react: '^19.1.0' }),
  },
  '@types/react': { '18.2.0': {}, '19.1.2': {} },
  'ui-kit': {
    '1.0.0': peers({ react: '^18' }),
    '2.0.0': peers({ react: '^18 || ^19' }),
  },
  stuck: { '1.0.0': peers({ react: '^18' }) },
};

function project(deps: Record<string, string>): Project {
  return {
    dir,
    packageManager: 'npm',
    scripts: {},
    dependencies: Object.entries(deps).map(([name, installed]) => ({
      name,
      range: `^${installed}`,
      type: name.startsWith('@types/') ? 'devDependencies' : 'dependencies',
      installed,
    })),
  };
}

describe('reading a project', () => {
  it('finds installed versions and the package manager', async () => {
    await write('package.json', { devDependencies: { react: '^18.0.0' } });
    await write('pnpm-lock.yaml', '');
    await install('react', '18.2.0');

    await expect(readProject(dir)).resolves.toMatchObject({
      packageManager: 'pnpm',
      dependencies: [{ name: 'react', installed: '18.2.0' }],
    });
  });

  it('explains a folder without package.json', async () => {
    await expect(readProject(dir)).rejects.toThrow('No package.json');
  });
});

describe('scan', () => {
  it('lists outdated packages, majors first, and reports the rest', async () => {
    const scan = await scanProject(
      {
        ...project({ 'ui-kit': '1.0.0', react: '19.0.0', gone: '1.0.0' }),
      },
      registry(REACT)
    );

    expect(scan.outdated.map((o) => [o.name, o.change])).toEqual([
      ['ui-kit', 'major'],
      ['react', 'minor'],
    ]);
    expect(scan.skipped.map((s) => s.name)).toEqual(['gone']);
  });
});

describe('choosing versions', () => {
  const installed = {
    react: '18.2.0',
    'react-dom': '18.2.0',
    '@types/react': '18.2.0',
    'ui-kit': '1.0.0',
    stuck: '1.0.0',
  };

  it('moves the family, types and blocked peers together', async () => {
    const result = await resolveUpgrade(
      project(installed),
      'react',
      undefined,
      registry(REACT)
    );

    expect(result.changes.map((c) => `${c.name}@${c.to}`)).toEqual([
      'react@19.1.0',
      'react-dom@19.1.0',
      '@types/react@19.1.2',
      'ui-kit@2.0.0',
    ]);
    expect(result.warnings).toEqual([expect.stringContaining('stuck 1.0.0')]);
  });

  it('takes React along with a new major of Next', async () => {
    const result = await resolveUpgrade(
      project({ next: '14.0.0', react: '18.2.0' }),
      'next',
      undefined,
      registry({
        ...REACT,
        next: { '14.0.0': {}, '16.0.0': peers({ react: '^18 || ^19' }) },
      })
    );

    expect(result.changes.map((c) => `${c.name}@${c.to}`)).toEqual([
      'next@16.0.0',
      'react@19.1.0',
    ]);
  });

  it('moves a blocked dependency no further than it has to', async () => {
    const result = await resolveUpgrade(
      project({
        react: '18.2.0',
        icons: '0.3.0',
        book: '8.0.0',
        core: '8.0.0',
      }),
      'react',
      undefined,
      registry({
        ...REACT,
        // A release in the current major accepts React 19, so stay there.
        book: {
          '8.0.0': peers({ react: '^18' }),
          '8.6.0': peers({ react: '^18 || ^19', core: '^8.6.0' }),
          '9.0.0': peers({ react: '^19' }),
        },
        // What the moved package itself requires has to follow.
        core: { '8.0.0': {}, '8.6.0': {}, '9.0.0': {} },
        // Nothing in the current major does, so take the next one, not the last.
        icons: {
          '0.3.0': peers({ react: '^18' }),
          '1.0.0': peers({ react: '^19' }),
          '2.0.0': peers({ react: '^19' }),
        },
      })
    );
    const moved = result.changes.map((c) => `${c.name}@${c.to}`).sort();

    expect(moved).toEqual([
      'book@8.6.0',
      'core@8.6.0',
      'icons@1.0.0',
      'react@19.1.0',
    ]);
  });

  it('keeps the Storybook packages on one minor version', async () => {
    const result = await resolveUpgrade(
      project({
        react: '18.2.0',
        '@storybook/react': '8.0.0',
        '@storybook/addon-essentials': '8.0.0',
        storybook: '8.0.0',
      }),
      'react',
      undefined,
      registry({
        ...REACT,
        '@storybook/react': {
          '8.0.0': peers({ react: '^18' }),
          '8.6.1': peers({ react: '^18 || ^19' }),
        },
        '@storybook/addon-essentials': { '8.0.0': {}, '8.6.0': {} },
        storybook: { '8.0.0': {}, '8.6.1': {}, '9.0.0': {} },
      })
    );
    const moved = result.changes.map((c) => `${c.name}@${c.to}`).sort();

    expect(moved).toEqual([
      '@storybook/addon-essentials@8.6.0',
      '@storybook/react@8.6.1',
      'react@19.1.0',
      'storybook@8.6.1',
    ]);
  });

  it('also moves what only accepts an older version of an added peer', async () => {
    const result = await resolveUpgrade(
      project({ react: '18.2.0', router: '1.0.0', plugin: '1.0.0' }),
      'react',
      undefined,
      registry({
        react: { '18.2.0': {}, '19.1.0': peers({ router: '^2' }) },
        router: { '1.0.0': {}, '2.0.0': {} },
        plugin: {
          '1.0.0': peers({ router: '^1' }),
          '2.0.0': peers({ router: '^2' }),
        },
      })
    );
    const moved = result.changes.map((c) => `${c.name}@${c.to}`);

    expect(moved).toEqual(['react@19.1.0', 'router@2.0.0', 'plugin@2.0.0']);
  });

  it('warns about a peer that the new version newly requires', async () => {
    const result = await resolveUpgrade(
      project({ react: '18.2.0', rtl: '15.0.0' }),
      'react',
      undefined,
      registry({
        ...REACT,
        rtl: {
          '15.0.0': peers({ react: '^18' }),
          '16.0.0': {
            peerDependencies: { react: '^19', dom: '^10', extra: '*' },
            peerDependenciesMeta: { extra: { optional: true } },
          },
        },
      })
    );

    expect(result.warnings).toEqual([
      expect.stringContaining('rtl 16.0.0 now needs dom ^10'),
    ]);
  });

  it('refuses a package that is absent or already current', async () => {
    const fetch = registry(REACT);

    await expect(
      resolveUpgrade(project({}), 'react', undefined, fetch)
    ).rejects.toThrow('not a dependency');
    await expect(
      resolveUpgrade(project({ react: '19.1.0' }), 'react', undefined, fetch)
    ).rejects.toThrow('already at 19.1.0');
  });
});

describe('release notes', () => {
  it('leaves out the current version', async () => {
    const deps = fakeDeps({
      releases: [release('v2.0.0'), release('v1.0.0')],
    });
    const notes = await collectNotes('chalk', '1.0.0', '2.0.0', deps);

    expect(notes.notes.map((n) => n.version)).toEqual(['2.0.0']);
  });

  it('falls back to the changelog when GitHub refuses', async () => {
    const deps = fakeDeps();
    deps.github.listReleases = async () => {
      throw new Error('rate limited');
    };
    const registryFetch = deps.fetch;
    deps.fetch = async (url) =>
      String(url).includes('raw.githubusercontent.com')
        ? new Response('## 2.0.0\nBroke things\n## 1.0.0\nFirst')
        : registryFetch(url);
    const notes = await collectNotes('chalk', '1.0.0', '2.0.0', deps);

    expect(notes.source).toBe('changelog');
    expect(notes.notes).toEqual([{ version: '2.0.0', body: 'Broke things\n' }]);
    expect(notes.problems[0]).toContain('rate limited');
  });

  it('reads common changelog headings', () => {
    const versions = parseChangelog(
      '## [3.0.0](url) (2024)\n### 2.1.0\n# pkg@2.0.0\n## Unreleased'
    ).map((n) => n.version);

    expect(versions).toEqual(['3.0.0', '2.1.0', '2.0.0']);
  });

  it('stops paging once a whole page is older than the range', async () => {
    const deps = fakeDeps({ releases: [release('v5.0.0')] });
    let stop: ((page: ReturnType<typeof release>[]) => boolean) | undefined;
    deps.github.listReleases = async (_repo, isOld) => {
      stop = isOld;

      return [release('v5.0.0')];
    };
    await getReleasesBetween('chalk', '4.0.0', '5.0.0', deps);

    expect(stop!([release('v3.0.0'), release('v2.0.0')])).toBe(true);
    expect(stop!([release('v4.1.0'), release('v3.0.0')])).toBe(false);
    expect(stop!([release('other@1.0.0')])).toBe(false);
  });
});

describe('plan size', () => {
  it('leaves out notes for companions that stay in their major', async () => {
    await write('package.json', {});
    const deps = fakeDeps({ releases: [release('v19.1.0')] });
    deps.fetch = registry({
      ...REACT,
      helper: {
        '1.0.0': peers({ react: '^18' }),
        '1.1.0': peers({ react: '^19' }),
      },
    });
    const plan = await planUpgrade(
      project({ react: '18.2.0', helper: '1.0.0' }),
      'react',
      undefined,
      deps
    );
    const sources = plan.packages.map((p) => [p.name, p.notes.source]);

    expect(sources).toEqual([
      ['react', 'github-releases'],
      ['helper', 'none'],
    ]);
  });
});

describe('finding usages', () => {
  it('matches imports of the package and its subpaths only', async () => {
    await write(
      'src/a.tsx',
      "import React from 'react';\nimport x from 'react-dom';\nconst y = require('react/jsx-runtime');\nvi.mock('react');\n// react"
    );
    await write('node_modules/lib/index.js', "require('react')");
    const found = await findUsages(dir, 'react');

    expect(found.map((u) => u.line)).toEqual([1, 3, 4]);
  });
});

describe('checks', () => {
  it('uses the project scripts and skips the npm placeholder', () => {
    const commands = checkCommands({
      ...project({ typescript: '5.0.0' }),
      scripts: {
        build: 'x',
        lint: 'y',
        test: 'echo "Error: no test specified" && exit 1',
      },
    });

    expect(commands.map((c) => c.argv.join(' '))).toEqual([
      'npx --no tsc --noEmit',
      'npm run lint',
      'npm run build',
    ]);
  });

  it('keeps each dependency in its section when installing', () => {
    const plan = {
      target: { name: 'react', from: '18.2.0', to: '19.1.0' },
      warnings: [],
      checks: [],
      packages: ['react', '@types/react'].map((name) => ({
        name,
        from: '18.2.0',
        to: '19.1.0',
        reason: '',
        usages: [],
        notes: { source: 'none' as const, notes: [], problems: [] },
      })),
    };
    const deps = { react: '18.2.0', '@types/react': '18.2.0' };

    expect(installCommands(project(deps), plan)).toEqual([
      ['npm', 'install', 'react@^19.1.0', '@types/react@^19.1.0'],
    ]);
    expect(
      installCommands({ ...project(deps), packageManager: 'pnpm' }, plan)
    ).toEqual([
      ['pnpm', 'add', 'react@^19.1.0'],
      ['pnpm', 'add', '--dev', '@types/react@^19.1.0'],
    ]);
  });

  it('picks the peer complaints out of the install output', () => {
    expect(
      peerWarnings(
        'info ok\nwarning " > a@1" has unmet peer dependency "b@^2".\nwarning deprecated c\nwarning "d > e@1" has incorrect peer dependency "f@^1".'
      )
    ).toHaveLength(2);
  });

  it('picks guides for the majors being crossed', () => {
    const keep = (file: string) => isRelevantGuide(file, '14.2.0', '16.0.0');

    expect(keep('docs/upgrading/version-15.md')).toBe(true);
    expect(keep('docs/upgrading/version-16.md')).toBe(true);
    expect(keep('docs/upgrading/version-14.md')).toBe(false);
    expect(keep('MIGRATION.md')).toBe(true);
    expect(keep('README.md')).toBe(false);
  });
});

describe('an upgrade from start to check', () => {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  const deps = () => {
    const fake = fakeDeps({ releases: [release('v2.0.0')] });
    fake.fetch = registry({ lib: { '1.0.0': {}, '2.0.0': {} } });

    return fake;
  };
  // git is real; the package manager is faked. Tests pass while "ok" exists.
  const run: Exec = async (argv, cwd) => {
    if (argv[0] === 'git') return exec(argv, cwd);
    if (argv[1] === 'install') {
      await install('lib', '2.0.0');
      await write('package.json', {
        scripts: { test: 'node test.js', lint: 'lint' },
        dependencies: { lib: '^2.0.0' },
      });

      return { code: 0, output: '' };
    }
    const ok = await readFile(path.join(dir, 'ok'), 'utf8').catch(() => '');

    if (argv[2] === 'lint') return { code: 1, output: 'old lint error' };

    return { code: ok === 'yes' ? 0 : 1, output: ok };
  };

  beforeEach(async () => {
    await write('package.json', {
      scripts: { test: 'node test.js', lint: 'lint' },
      dependencies: { lib: '^1.0.0' },
    });
    await write('.gitignore', 'node_modules\n');
    await write('ok', 'yes');
    await write('test/a.test.js', '');
    await install('lib', '1.0.0');
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  });

  it('works on a branch and separates new failures from old ones', async () => {
    const started = await startUpgrade(dir, 'lib', undefined, deps(), run);

    expect(started.branch).toBe('desckribe/lib-2.0.0');
    expect(git('branch', '--show-current').trim()).toBe(started.branch);
    expect(git('status', '--porcelain')).not.toContain('.desckribe');

    await write('ok', 'broken');
    const broken = await checkUpgrade(dir, run);

    expect(broken.status).toBe('failed');
    expect(broken.newFailures.map((r) => r.name)).toEqual(['test']);
    expect(broken.stillFailing.map((r) => r.name)).toEqual(['lint']);

    await write('ok', 'yes');
    await expect(checkUpgrade(dir, run)).resolves.toMatchObject({
      status: 'passed',
      passed: ['test'],
    });
  });

  it('warns when tests are deleted or scripts edited', async () => {
    await startUpgrade(dir, 'lib', undefined, deps(), run);
    await rm(path.join(dir, 'test/a.test.js'));
    await write('package.json', { scripts: { test: 'true' } });
    const checked = await checkUpgrade(dir, run);

    expect(checked.warnings.join('\n')).toContain('"test" script changed');
    expect(checked.warnings.join('\n')).toContain('test/a.test.js');
  });

  it('will not start over uncommitted work', async () => {
    await write('ok', 'edited');

    await expect(
      startUpgrade(dir, 'lib', undefined, deps(), run)
    ).rejects.toThrow('Commit or stash');
    expect(git('branch', '--list', 'desckribe/*')).toBe('');
  });

  it('writes a plan from the command line', async () => {
    const lines: string[] = [];
    const code = await runUpgrade(['plan', 'lib', '--dir', dir, '--json'], {
      ...deps(),
      print: (line) => lines.push(line),
    });
    const out = JSON.parse(lines.join('\n'));

    expect(code).toBe(0);
    await expect(
      readFile(path.join(dir, out.report), 'utf8')
    ).resolves.toContain('notes for v2.0.0');
  });
});
