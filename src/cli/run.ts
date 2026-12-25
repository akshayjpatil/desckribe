import chalk from 'chalk';
import {
  DesckribeError,
  combineReleaseNotes,
  getLatestRelease,
  getReleasesBetween,
  getUsage,
  writeMigrationGuide,
  writeUsageGuide,
  type Deps,
  type Release,
  type Summarizer,
} from '../engine/index.js';
import { parseArgs } from './args.js';
import { helpText } from './help.js';
import { runUpgrade } from './upgrade.js';

export interface KeyChoice {
  /** An OpenAI key, or "raw" for no AI. */
  key: string;
  save: boolean;
}

export interface CliDeps extends Deps {
  version: string;
  env: Record<string, string | undefined>;
  print(line: string): void;
  render(markdown: string): string;
  loadKey(): Promise<string | null>;
  saveKey(key: string): Promise<void>;
  clearKey(): Promise<void>;
  /** Resolves to null when the user cancels. */
  askForKey(): Promise<KeyChoice | null>;
  summarizer(key: string): Summarizer;
  /** Wraps slow work, for example in a spinner. */
  progress?<T>(label: string, work: () => Promise<T>): Promise<T>;
}

async function chooseKey(deps: CliDeps): Promise<string | null> {
  const choice = await deps.askForKey();

  if (!choice) {
    deps.print(chalk.gray('Cancelled.'));

    return null;
  }
  if (choice.key !== 'raw' && !choice.key.startsWith('sk')) {
    throw new DesckribeError(
      'Please enter a valid OpenAI API key. You can create one at https://platform.openai.com/'
    );
  }
  if (choice.save) await deps.saveKey(choice.key);

  return choice.key;
}

function printRelease(release: Release, deps: CliDeps): void {
  deps.print(
    chalk.bold.green(
      `\nLatest Release: ${release.name ?? ''} (${release.tag_name})`
    )
  );
  if (release.published_at) {
    const date = new Date(release.published_at).toLocaleString();
    deps.print(chalk.gray(`Published on: ${date}`));
  }
  if (release.author) {
    deps.print(chalk.cyan(`\nAuthor: ${release.author.login}`));
  }
}

async function execute(argv: string[], deps: CliDeps): Promise<number> {
  if (argv[0] === 'upgrade') return runUpgrade(argv.slice(1), deps);

  const args = parseArgs(argv);
  const print = (line: string) => deps.print(line);
  const progress = <T>(label: string, work: () => Promise<T>) =>
    deps.progress ? deps.progress(label, work) : work();

  if (args.command === 'help') {
    print(helpText());

    return 0;
  }
  if (args.command === 'version') {
    print(chalk.bold(`v${deps.version}`));

    return 0;
  }
  if (args.command === 'clear-token') {
    await deps.clearKey();
    print(chalk.green('OpenAI API key cleared.'));

    return 0;
  }
  if (args.command === 'set-token') {
    const key = await chooseKey(deps);

    if (key === 'raw') {
      print(chalk.blue('Info: Desckribe will print raw notes without AI'));
    } else if (key) {
      print(chalk.green('AI assistant configured.'));
    }

    return 0;
  }

  const { pkg, migrate } = args;

  if (!pkg) {
    print('Usage: npx desckribe <package-name>');

    return 1;
  }

  const key =
    deps.env.OPENAI_API_KEY ||
    (await deps.loadKey()) ||
    (await chooseKey(deps));

  if (!key) return 0;

  const ai = key === 'raw' ? null : deps.summarizer(key);

  if (!ai) {
    print(chalk.yellow('WARN: Your AI assistant is not configured'));
    print(chalk.yellow("WARN: run '--set-ai-token' to set it up\n"));
  }

  const show = async (
    title: string,
    raw: string,
    generate: (summarize: Summarizer) => Promise<string>
  ) => {
    if (!ai) {
      print(deps.render(raw));

      return;
    }
    const output = await progress(`Generating ${title.toLowerCase()}...`, () =>
      generate(ai)
    );
    print(chalk.greenBright(`\n${title}:\n`));
    print(deps.render(output));
  };

  if (!migrate) {
    const usage = await progress(`Fetching usage guide for ${pkg}...`, () =>
      getUsage(pkg, deps)
    );

    if (usage.latestRelease) printRelease(usage.latestRelease, deps);
    if (!usage.readme) throw new DesckribeError(`${pkg} has no README`);
    await show('Usage Guide', usage.readme, (s) =>
      writeUsageGuide(s, pkg, usage.readme)
    );
  } else if (migrate.length === 2) {
    const [from, to] = migrate;
    const releases = await progress(
      `Fetching releases for ${pkg} from ${from} to ${to}...`,
      () => getReleasesBetween(pkg, from, to, deps)
    );
    await show('Migration Guide', combineReleaseNotes(releases), (s) =>
      writeMigrationGuide(s, pkg, releases, { from, to })
    );
  } else {
    const [only] = migrate;
    const releases = await progress(
      `Fetching release notes for ${pkg}...`,
      () =>
        only
          ? getReleasesBetween(pkg, only, only, deps)
          : getLatestRelease(pkg, deps).then((release) => [release])
    );

    if (!only) printRelease(releases[0], deps);
    await show('Migration Guide', combineReleaseNotes(releases), (s) =>
      writeMigrationGuide(s, pkg, releases)
    );
  }

  return 0;
}

export async function run(argv: string[], deps: CliDeps): Promise<number> {
  try {
    return await execute(argv, deps);
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);

    if (
      (error as { status?: number }).status === 401 &&
      /credentials/i.test(message)
    ) {
      message =
        'GitHub rejected GITHUB_TOKEN. Unset it or replace it with a valid token.';
    }
    deps.print(chalk.red(`\nError: ${message}`));

    return 1;
  }
}
