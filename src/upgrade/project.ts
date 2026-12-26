import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DesckribeError } from '../engine/errors.js';

export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';
export type DependencyType =
  | 'dependencies'
  | 'devDependencies'
  | 'optionalDependencies';

export interface Dependency {
  name: string;
  /** The range written in package.json. */
  range: string;
  type: DependencyType;
  /** Version found in node_modules, or null if not installed. */
  installed: string | null;
}

export interface Project {
  dir: string;
  packageManager: PackageManager;
  scripts: Record<string, string>;
  dependencies: Dependency[];
}

const LOCKFILES: [string, PackageManager][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
];

/** `dir` and its parents, nearest first. */
function ancestors(dir: string): string[] {
  const dirs = [path.resolve(dir)];

  while (path.dirname(dirs[dirs.length - 1]) !== dirs[dirs.length - 1]) {
    dirs.push(path.dirname(dirs[dirs.length - 1]));
  }

  return dirs;
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new DesckribeError(`Could not read ${file}: ${String(error)}`);
  }
}

async function detectPackageManager(dir: string): Promise<PackageManager> {
  for (const parent of ancestors(dir)) {
    const pkg = await readJson(path.join(parent, 'package.json'));
    const declared = /^(npm|pnpm|yarn|bun)@/.exec(
      String(pkg?.packageManager ?? '')
    );

    if (declared) return declared[1] as PackageManager;

    const lock = LOCKFILES.find(([file]) =>
      existsSync(path.join(parent, file))
    );

    if (lock) return lock[1];
  }

  return 'npm';
}

export async function installedVersion(
  dir: string,
  name: string
): Promise<string | null> {
  for (const parent of ancestors(dir)) {
    const pkg = await readJson(
      path.join(parent, 'node_modules', name, 'package.json')
    );

    if (pkg) return String(pkg.version);
  }

  return null;
}

export async function readProject(dir: string): Promise<Project> {
  const root = path.resolve(dir);
  const pkg = await readJson(path.join(root, 'package.json'));

  if (!pkg) throw new DesckribeError(`No package.json in ${root}`);

  const types: DependencyType[] = [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
  ];
  const listed = types.flatMap((type) =>
    Object.entries((pkg[type] ?? {}) as Record<string, string>).map(
      ([name, range]) => ({ name, range, type })
    )
  );

  return {
    dir: root,
    packageManager: await detectPackageManager(root),
    scripts: (pkg.scripts ?? {}) as Record<string, string>,
    dependencies: await Promise.all(
      listed.map(async (d) => ({
        ...d,
        installed: await installedVersion(root, d.name),
      }))
    ),
  };
}
