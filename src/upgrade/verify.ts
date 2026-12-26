import { spawn } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import type { Project } from './project.js';

export interface CheckResult {
  name: string;
  command: string;
  passed: boolean;
  /** The end of the combined output. */
  output: string;
}

export interface Command {
  name: string;
  argv: string[];
}

export type Exec = (
  argv: string[],
  cwd: string
) => Promise<{ code: number; output: string }>;

const TIMEOUT_MS = 10 * 60 * 1000;
export const TAIL = 4000;
/** Install warnings come early in the output, so more than the tail is kept. */
const KEPT = 200_000;

export const exec: Exec = (argv, cwd) =>
  new Promise((resolve) => {
    const windows = process.platform === 'win32';
    // npm, pnpm and yarn are .cmd files on Windows and need a shell there.
    const child = spawn(argv[0], argv.slice(1), {
      cwd,
      shell: windows,
      detached: !windows,
      env: { ...process.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-KEPT);
    };
    const timer = setTimeout(() => {
      output += '\nTimed out after 10 minutes';
      // Stop the whole process group, not only the package manager.
      if (windows || !child.pid) child.kill();
      else process.kill(-child.pid, 'SIGKILL');
    }, TIMEOUT_MS);
    const done = (code: number) => {
      clearTimeout(timer);
      // Some tools colour their output even when told not to.
      resolve({ code, output: stripVTControlCharacters(output) });
    };

    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (error) => {
      output += error.message;
      done(1);
    });
    child.on('close', (code) => done(code ?? 1));
  });

/** The project's own checks, in the order to run them. */
export function checkCommands(project: Project): Command[] {
  const { scripts, packageManager, dependencies } = project;
  const run = (name: string): Command => ({
    name,
    argv: [packageManager, 'run', name],
  });
  const commands: Command[] = [];
  const typecheck = ['typecheck', 'type-check', 'check-types', 'tsc'].find(
    (name) => scripts[name]
  );

  if (typecheck) {
    commands.push(run(typecheck));
  } else if (dependencies.some((d) => d.name === 'typescript')) {
    const runner =
      packageManager === 'npm' ? ['npx', '--no'] : [packageManager];
    commands.push({ name: 'tsc', argv: [...runner, 'tsc', '--noEmit'] });
  }
  if (scripts.lint) commands.push(run('lint'));
  if (scripts.test && !scripts.test.includes('no test specified')) {
    commands.push(run('test'));
  }
  if (scripts.build) commands.push(run('build'));

  return commands;
}

export async function runChecks(
  project: Project,
  run: Exec = exec
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  for (const { name, argv } of checkCommands(project)) {
    const { code, output } = await run(argv, project.dir);
    results.push({
      name,
      command: argv.join(' '),
      passed: code === 0,
      output: output.slice(-TAIL),
    });
  }

  return results;
}
