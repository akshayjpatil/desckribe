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

config();
marked.use(markedTerminal());

const pkgJson = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
);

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
