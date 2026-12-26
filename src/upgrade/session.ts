import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DesckribeError } from '../engine/errors.js';
import type { Deps } from '../engine/types.js';
import { planMarkdown, planUpgrade, type Plan } from './plan.js';
import { readProject, type Project } from './project.js';
import {
  exec,
  runChecks,
  TAIL,
  type CheckResult,
  type Exec,
} from './verify.js';

/** Desckribe's working folder inside the project. It ignores itself in git. */
const FOLDER = '.desckribe';

interface Session {
  branch: string;
  base: string;
  target: Plan['target'];
  scripts: Record<string, string>;
  baseline: CheckResult[];
}

export interface Started {
  branch: string;
  plan: Plan;
  report: string;
  baseline: CheckResult[];
  /** Upgrade guides and changelogs shipped inside the new versions. */
  guides: string[];
}

export interface Checked {
  status: 'passed' | 'failed' | 'unverified';
  newFailures: CheckResult[];
  /** Failed before the upgrade and still do. */
  stillFailing: CheckResult[];
  passed: string[];
  warnings: string[];
}

async function git(run: Exec, dir: string, ...args: string[]): Promise<string> {
  const { code, output } = await run(['git', ...args], dir);

  if (code !== 0) {
    throw new DesckribeError(`git ${args[0]} failed: ${output.trim()}`);
  }

  return output.trim();
}

async function writeWork(dir: string, file: string, content: string) {
  await mkdir(path.join(dir, FOLDER), { recursive: true });
  await writeFile(path.join(dir, FOLDER, '.gitignore'), '*\n');
  await writeFile(path.join(dir, FOLDER, file), content);

  return path.join(FOLDER, file);
}

export async function savePlan(dir: string, plan: Plan): Promise<string> {
  const slug = plan.target.name.replace(/[^\w.-]+/g, '-');

  return writeWork(dir, `${slug}-${plan.target.to}.md`, planMarkdown(plan));
}

export function installCommands(project: Project, plan: Plan): string[][] {
  const { packageManager: pm } = project;
  const flags = {
    dependencies: [],
    devDependencies: [pm === 'npm' ? '--save-dev' : '--dev'],
    optionalDependencies: [pm === 'npm' ? '--save-optional' : '--optional'],
  };

  // npm resolves peers across the whole command, so it gets everything at once
  // and keeps each package in the section it is already in.
  const specs = plan.packages.map((p) => {
    const { range, type } = project.dependencies.find(
      (d) => d.name === p.name
    )!;
    // Asking for an exact version would turn "^18.3.1" into a pin.
    const prefix = /^[\^~]/.exec(range)?.[0] ?? '';

    return { spec: `${p.name}@${prefix}${p.to}`, type };
  });

  if (pm === 'npm') return [['npm', 'install', ...specs.map((s) => s.spec)]];

  return (Object.keys(flags) as (keyof typeof flags)[]).flatMap((type) => {
    const group = specs.filter((s) => s.type === type).map((s) => s.spec);

    return group.length > 0 ? [[pm, 'add', ...flags[type], ...group]] : [];
  });
}

const GUIDE =
  /(?:upgrad|migrat|changelog)[^/\\]*\.mdx?$|upgrading[/\\][^/\\]+\.mdx?$/i;

/** Guides named after a major version matter only if the upgrade crosses it. */
export function isRelevantGuide(
  file: string,
  from: string,
  to: string
): boolean {
  if (file.includes('node_modules') || !GUIDE.test(file)) return false;
  const version = /version-(\d+)/.exec(file);

  if (!version) return true;
  const major = Number(version[1]);

  return major > parseInt(from, 10) && major <= parseInt(to, 10);
}

/** Next ships guides for two routers; keep those for the one in use. */
function otherRouter(dir: string): RegExp | null {
  const has = (name: string) =>
    existsSync(path.join(dir, name)) || existsSync(path.join(dir, 'src', name));

  if (has('app') === has('pages')) return null;

  return has('app') ? /[/\\]pages[/\\]/ : /[/\\]app[/\\]/;
}

async function findGuides(dir: string, plan: Plan): Promise<string[]> {
  const guides: string[] = [];
  const other = otherRouter(dir);

  for (const { name, from, to } of plan.packages) {
    for (let folder = dir; ; folder = path.dirname(folder)) {
      const root = path.join(folder, 'node_modules', name);

      try {
        const files = await readdir(root, { recursive: true });
        guides.push(
          ...files
            .filter(
              (file) =>
                isRelevantGuide(file, from, to) &&
                !(name === 'next' && other?.test(`/${file}`))
            )
            .map((file) => path.relative(dir, path.join(root, file)))
            // Version-by-version guides are the ones to read first.
            .sort(
              (a, b) =>
                Number(/version-\d/.test(b)) - Number(/version-\d/.test(a)) ||
                a.localeCompare(b)
            )
        );
        break;
      } catch {
        if (path.dirname(folder) === folder) break;
      }
    }
  }

  return guides;
}

/** What the package manager said about unmet peer dependencies. */
export function peerWarnings(output: string): string[] {
  const lines = output
    .split('\n')
    .filter((line) =>
      /(?:unmet|incorrect|missing|invalid) peer|peer dep.*(?:missing|unmet)/i.test(
        line
      )
    );

  return [...new Set(lines.map((line) => line.trim()))].slice(0, 30);
}

export async function startUpgrade(
  dir: string,
  pkg: string,
  wanted: string | undefined,
  deps: Deps,
  run: Exec = exec
): Promise<Started> {
  const project = await readProject(dir);
  const inside = await run(['git', 'rev-parse', '--git-dir'], project.dir);

  if (inside.code !== 0) {
    throw new DesckribeError(
      'This folder is not a git repository. Commit your project to git first so the upgrade can be reviewed and undone.'
    );
  }

  const dirty = await git(run, project.dir, 'status', '--porcelain', '--', '.');

  if (dirty) {
    throw new DesckribeError(
      `Commit or stash your changes before upgrading:\n${dirty}`
    );
  }
  const missing = project.dependencies.filter(
    (d) => !d.installed && d.type !== 'optionalDependencies'
  );

  if (missing.length > 0) {
    throw new DesckribeError(
      `Install the project's dependencies first (${project.packageManager} install), so there is a before state to compare with.`
    );
  }

  const plan = await planUpgrade(project, pkg, wanted, deps);
  const branch = `desckribe/${plan.target.name.replace(/^@/, '').replace(/[^\w.-]+/g, '-')}-${plan.target.to}`;
  const exists = await run(
    ['git', 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`],
    project.dir
  );

  if (exists.code === 0) {
    throw new DesckribeError(
      `Branch ${branch} already exists from an earlier attempt. Switch to it, or delete it to start over.`
    );
  }
  const base = await git(run, project.dir, 'rev-parse', 'HEAD');
  const baseline = await runChecks(project, run);

  // The checks may have written files; those are not part of the upgrade.
  const left = await git(run, project.dir, 'status', '--porcelain', '--', '.');

  await git(run, project.dir, 'switch', '-c', branch);
  const report = await savePlan(project.dir, plan);
  const session: Session = {
    branch,
    base,
    target: plan.target,
    scripts: project.scripts,
    baseline,
  };
  await writeWork(
    project.dir,
    'session.json',
    `${JSON.stringify(session, null, 2)}\n`
  );

  // Only the last install sees the finished set of versions.
  let installed = '';

  for (const argv of installCommands(project, plan)) {
    const { code, output } = await run(argv, project.dir);

    if (code !== 0) {
      throw new DesckribeError(
        `"${argv.join(' ')}" failed on branch ${branch}. Do not force it; read the error, then adjust versions.\n${output.slice(-TAIL)}`
      );
    }
    installed = output;
  }
  plan.warnings.push(...peerWarnings(installed));
  if (left) {
    plan.warnings.push(
      `The checks left files behind before the upgrade: ${left}`
    );
  }

  return {
    branch,
    plan,
    report,
    baseline,
    guides: await findGuides(project.dir, plan),
  };
}

export async function checkUpgrade(
  dir: string,
  run: Exec = exec
): Promise<Checked> {
  const project = await readProject(dir);
  let session: Session;

  try {
    session = JSON.parse(
      await readFile(path.join(project.dir, FOLDER, 'session.json'), 'utf8')
    );
  } catch {
    throw new DesckribeError(
      'No upgrade in progress here. Run "desckribe upgrade start <package>" first.'
    );
  }

  const branch = await git(run, project.dir, 'branch', '--show-current');

  if (branch !== session.branch) {
    throw new DesckribeError(
      `The upgrade is on branch ${session.branch}, but ${branch || 'no branch'} is checked out.`
    );
  }

  // Run what ran before, so an edited script cannot turn a failure into a pass.
  const results: CheckResult[] = [];

  for (const before of session.baseline) {
    const { code, output } = await run(before.command.split(' '), project.dir);
    results.push({
      ...before,
      passed: code === 0,
      output: output.slice(-TAIL),
    });
  }

  const failedBefore = new Set(
    session.baseline.filter((r) => !r.passed).map((r) => r.name)
  );
  const newFailures = results.filter(
    (r) => !r.passed && !failedBefore.has(r.name)
  );
  const stillFailing = results.filter(
    (r) => !r.passed && failedBefore.has(r.name)
  );
  const warnings: string[] = [];

  for (const [name, script] of Object.entries(session.scripts)) {
    if (project.scripts[name] !== script) {
      warnings.push(
        `The "${name}" script changed from "${script}" to "${project.scripts[name] ?? '(removed)'}"`
      );
    }
  }
  const deleted = await git(
    run,
    project.dir,
    'diff',
    '--name-only',
    '--diff-filter=D',
    session.base,
    '--',
    '.'
  );
  const tests = deleted
    .split('\n')
    .filter((file) =>
      /(?:\.(?:test|spec)\.|__tests__|(?:^|\/)tests?\/)/.test(file)
    );

  if (tests.length > 0)
    warnings.push(`Test files deleted: ${tests.join(', ')}`);
  if (stillFailing.length > 0) {
    warnings.push(
      `${stillFailing.map((r) => r.name).join(', ')} failed before the upgrade too. Compare the output for new errors.`
    );
  }

  const passed = results.filter((r) => r.passed).map((r) => r.name);
  const status =
    newFailures.length > 0
      ? 'failed'
      : passed.length === 0
        ? 'unverified'
        : 'passed';

  return { status, newFailures, stillFailing, passed, warnings };
}
