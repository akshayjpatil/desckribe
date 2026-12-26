import path from 'node:path';
import { DesckribeError } from '../engine/errors.js';
import type { Deps } from '../engine/types.js';
import {
  checkUpgrade,
  planUpgrade,
  readProject,
  savePlan,
  scanProject,
  startUpgrade,
  type CheckResult,
  type Plan,
} from '../upgrade/index.js';

export interface UpgradeDeps extends Deps {
  print(line: string): void;
}

export const UPGRADE_HELP = `desckribe upgrade - upgrade a dependency of the project in this folder

  desckribe upgrade scan              List outdated dependencies
  desckribe upgrade plan <package>    Versions, release notes and affected files
  desckribe upgrade start <package>   New branch, run checks, install new versions
  desckribe upgrade check             Run the checks again and compare

Options:
  --to <version>   Target version or range, for example 18 or ^15.1 (plan, start)
  --dir <path>     Project folder (default: current folder)
  --json           Machine-readable output

No AI key is needed. Desckribe never commits, merges or pushes.`;

interface UpgradeArgs {
  action: string;
  pkg?: string;
  to?: string;
  dir: string;
  json: boolean;
}

function parse(argv: string[]): UpgradeArgs {
  const args: UpgradeArgs = { action: '', dir: '.', json: false };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === '--json') args.json = true;
    else if (arg === '--help' || arg === '-h') args.action = 'help';
    else if (arg === '--to' || arg === '--dir') {
      const value = argv[++i];

      if (!value) throw new DesckribeError(`${arg} needs a value`);
      args[arg === '--to' ? 'to' : 'dir'] = value;
    } else if (arg.startsWith('-')) {
      throw new DesckribeError(`Unknown option: ${arg}`);
    } else if (!args.action) args.action = arg;
    else if (!args.pkg) args.pkg = arg;
    else throw new DesckribeError(`Unexpected argument: ${arg}`);
  }

  return args;
}

/** Release notes are written to a file; printing them would flood the output. */
function summary(plan: Plan) {
  return {
    ...plan,
    packages: plan.packages.map(({ notes, ...p }) => ({
      ...p,
      notes: {
        source: notes.source,
        versions: notes.notes.length,
        problems: notes.problems,
      },
    })),
  };
}

function describe(plan: Plan, print: (line: string) => void): void {
  for (const p of plan.packages) {
    print(`${p.name} ${p.from} -> ${p.to} (${p.reason})`);
    print(
      p.name.startsWith('@types/')
        ? '  type definitions only; they publish no release notes'
        : `  ${p.notes.notes.length} release notes, imported in ${p.usages.length} place(s)`
    );
    for (const problem of p.notes.source === 'none' ? p.notes.problems : []) {
      print(`  no notes: ${problem}`);
    }
  }
  for (const warning of plan.warnings) print(`Warning: ${warning}`);
  print(
    plan.checks.length > 0
      ? `Checks: ${plan.checks.join(', ')}`
      : 'Checks: none found, so the upgrade cannot be verified automatically'
  );
}

function outputs(
  label: string,
  results: CheckResult[],
  print: (line: string) => void
) {
  for (const r of results) {
    print(`\n--- ${label}: ${r.command} ---\n${r.output.trim()}`);
  }
}

export async function runUpgrade(
  argv: string[],
  deps: UpgradeDeps
): Promise<number> {
  const args = parse(argv);
  const print = (line: string) => deps.print(line);
  const json = (value: unknown) => print(JSON.stringify(value, null, 2));
  const dir = path.resolve(args.dir);
  const needsPackage = () => {
    if (!args.pkg) {
      throw new DesckribeError(`Name a package: upgrade ${args.action} <pkg>`);
    }

    return args.pkg;
  };

  switch (args.action) {
    case 'scan': {
      const scan = await scanProject(await readProject(dir), deps.fetch);

      if (args.json) json(scan);
      else {
        for (const o of scan.outdated) {
          print(`${o.change.padEnd(5)} ${o.name} ${o.current} -> ${o.latest}`);
        }
        if (scan.outdated.length === 0)
          print('No outdated dependencies found.');
        for (const s of scan.skipped) {
          print(`skipped ${s.name}: ${s.reason}`);
        }
      }

      return 0;
    }
    case 'plan': {
      const pkg = needsPackage();
      const project = await readProject(dir);
      const plan = await planUpgrade(project, pkg, args.to, deps);
      const report = await savePlan(project.dir, plan);

      if (args.json) json({ report, ...summary(plan) });
      else {
        describe(plan, print);
        print(`Full plan with release notes: ${report}`);
      }

      return 0;
    }
    case 'start': {
      const started = await startUpgrade(dir, needsPackage(), args.to, deps);
      const failing = started.baseline.filter((r) => !r.passed);

      if (args.json) {
        json({ ...started, plan: summary(started.plan) });
      } else {
        print(`New versions installed on branch ${started.branch}`);
        describe(started.plan, print);
        print(`Full plan with release notes: ${started.report}`);
        for (const guide of started.guides) print(`Guide: ${guide}`);
        if (started.guides.length === 0) {
          print('Guides: the new versions ship none');
        }
        for (const r of failing) {
          print(`Already failing before the upgrade: ${r.command}`);
        }
      }

      return 0;
    }
    case 'check': {
      const checked = await checkUpgrade(dir);

      if (args.json) json(checked);
      else {
        print(`Result: ${checked.status}`);
        if (checked.passed.length > 0) {
          print(`Passed: ${checked.passed.join(', ')}`);
        }
        for (const warning of checked.warnings) print(`Warning: ${warning}`);
        outputs('NEW failure', checked.newFailures, print);
        outputs('failed before too', checked.stillFailing, print);
      }

      return checked.status === 'passed' ? 0 : 1;
    }
    case '':
    case 'help':
      print(UPGRADE_HELP);

      return 0;
    default:
      throw new DesckribeError(`Unknown upgrade command: ${args.action}`);
  }
}
