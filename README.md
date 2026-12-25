# Desckribe [![NPM version](https://img.shields.io/npm/v/desckribe.svg?style=flat)](https://npmjs.com/package/desckribe) [![NPM downloads](https://img.shields.io/npm/dm/desckribe.svg?style=flat)](https://npmjs.com/package/desckribe)

Lightweight AI driven CLI tool to help you in understanding and upgrading NPM packages.

## Getting started

This is AI powered which is optional. You can use an OPENAI_API_KEY of your own to power this CLI tool. Node 18 or newer is required. Visit [here](https://platform.openai.com/) for more about OpenAI API keys. Either you can manually add one to the `~/.desckriberc` or just run this command and it will prompt you to enter an API key and it will automatically save it for you locally. While running it for the first time it will prompt you to choose if you want raw results or AI driven.

### Option 1: With npm

Install it globally:

```shell
npm install -g desckribe
```

Then you can run:

```shell
desckribe <package-name>
```

### Option 2: With npx

No need to install and can run as one time use:

```shell
npx desckribe <package-name>
```

# Features

| Command                 | Description                                   |
| ----------------------- | --------------------------------------------- |
| `<package>`             | Usage guide from the package README           |
| `--migrate`             | Release notes for the latest version          |
| `--migrate <version>`   | Release notes for that version                |
| `--migrate <from> <to>` | Migration guide for the range                 |
| `--set-ai-token`        | Choose AI results (OpenAI key) or raw results |
| `--clear-ai-token`      | Delete the saved setting and key              |
| `--help`, `-h`          | Show help                                     |
| `--version`, `-v`       | Show the installed version                    |

Release notes come from GitHub releases. Set `GITHUB_TOKEN` to raise GitHub's rate limit.

## Upgrade a dependency

Run these in your project folder. No AI key is needed.

| Command                             | Description                                       |
| ----------------------------------- | ------------------------------------------------- |
| `desckribe upgrade scan`            | List outdated dependencies                        |
| `desckribe upgrade plan <package>`  | Versions, release notes and affected files        |
| `desckribe upgrade start <package>` | New branch, run your checks, install new versions |
| `desckribe upgrade check`           | Run the checks again and compare with before      |

To have a coding assistant do the code changes too, give it
[`skills/upgrade-npm-package/SKILL.md`](skills/upgrade-npm-package/SKILL.md).
Desckribe never commits, merges or pushes.

`start` and `check` run your project's own scripts, so use them only on code you
trust.

## Use it in your coding assistant

The assistant does the code changes with its own AI model, so no OpenAI key is
needed. These need desckribe 1.2.0 or newer on npm.

- **Claude Code**: `claude plugin marketplace add akshayjpatil/desckribe`, then
  `claude plugin install desckribe@desckribe`.
- **GitHub Copilot CLI**: `copilot plugin marketplace add akshayjpatil/desckribe`,
  then `copilot plugin install desckribe@desckribe`.
- **Codex**: `codex plugin marketplace add akshayjpatil/desckribe`, then install
  Desckribe from the plugin directory.
- **VS Code**: run "Chat: Install Plugin from Source" and enter
  `https://github.com/akshayjpatil/desckribe`.
- **Kiro**: in Powers, add a custom power from that repository URL.
- **Any MCP client**: run the server with `npx -y desckribe@^1.2.0 mcp`. It has
  the tools `upgrade_scan`, `upgrade_plan`, `upgrade_start` and `upgrade_check`.
  `upgrade_start` runs your project's checks, which can take longer than some
  clients wait for a tool; use the command line if it times out.

Publishing steps for maintainers are in [docs/publishing.md](docs/publishing.md).

## Use as a library

```ts
import { getReleasesBetween, githubSource } from 'desckribe';

const releases = await getReleasesBetween('chalk', '4.0.0', '5.0.0', {
  fetch,
  github: githubSource(process.env.GITHUB_TOKEN),
});
```

## Development

```shell
npm install
npm test
npm run lint
npm run typecheck
npm run build
```

# Contributing

Check issues section for help wanted on new features and bugs. PRs and other issue reporting are welcomed.

# License

Desckribe is MIT licensed.
