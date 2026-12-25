#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { config } from 'dotenv';
import { marked } from 'marked';
import { markedTerminal } from 'marked-terminal';
import ora from 'ora';
import { githubSource, openAiSummarizer } from '../engine/index.js';
import { clearApiKey, loadApiKey, saveApiKey } from './config.js';
import { askForKey } from './prompt.js';
import { run } from './run.js';

// Stdout carries the protocol in `desckribe mcp`, so dotenv must stay silent.
config({ quiet: true });
marked.use(markedTerminal());

const pkgJson = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
);

if (process.argv[2] === 'mcp') {
  // Loaded on demand: the other commands do not need the MCP SDK.
  const { startMcpServer } = await import('../mcp/server.js');

  await startMcpServer({
    version: pkgJson.version,
    fetch,
    github: githubSource(process.env.GITHUB_TOKEN),
  });
} else {
  process.exitCode = await run(process.argv.slice(2), {
    version: pkgJson.version,
    env: process.env,
    fetch,
    github: githubSource(process.env.GITHUB_TOKEN),
    print: (line) => console.log(line),
    render: (markdown) => marked.parse(markdown, { async: false }),
    loadKey: () => loadApiKey(),
    saveKey: (key) => saveApiKey(key),
    clearKey: () => clearApiKey(),
    askForKey,
    summarizer: openAiSummarizer,
    async progress(label, work) {
      const spinner = ora(label).start();

      try {
        return await work();
      } finally {
        spinner.stop();
      }
    },
  });
}
