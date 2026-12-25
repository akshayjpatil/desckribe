import chalk from 'chalk';

export function helpText(): string {
  return `
${chalk.bold('desckribe')} - Instantly preview README or migration guide for any npm package
${chalk.bold('Usage:')}
  npx desckribe <package> [options]
${chalk.bold('Options:')}
  ${chalk.green('--migrate [from] [to]')}  Release notes for the latest version, for one version,
                         or a guide for a version range
  ${chalk.green('upgrade <command>')}      Upgrade a dependency of this project
                         (run 'desckribe upgrade' for details)
  ${chalk.green('--set-ai-token')}         Choose AI (OpenAI key) or raw results
  ${chalk.green('--clear-ai-token')}       Delete the saved setting and key
  ${chalk.green('--help, -h')}             Show this help menu
  ${chalk.green('--version, -v')}          Show the installed version
${chalk.bold('Examples:')}
  ${chalk.gray('# Usage guide from the README')}
  npx desckribe react
  ${chalk.gray('# Latest release notes')}
  npx desckribe react --migrate
  ${chalk.gray('# Migration guide between two versions')}
  npx desckribe react --migrate 17.0.0 18.0.0
${chalk.bold('Notes:')}
  • Without a saved choice you'll be asked for an OpenAI key or raw results.
  • A saved key is stored in ~/.desckriberc. OPENAI_API_KEY takes priority.
  • GITHUB_TOKEN, if set, raises GitHub's rate limit.
  • Release notes come from GitHub releases.
`;
}
