import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { runUpgrade } from '../cli/upgrade.js';
import type { Deps } from '../engine/types.js';

export type McpDeps = Deps & { version: string };

const dir = z
  .string()
  .refine((value) => path.isAbsolute(value), 'Give an absolute path')
  .describe('Absolute path of the folder that holds package.json');
const pkg = z
  .string()
  .describe('Name of a direct dependency, for example react');
const to = z
  .string()
  .optional()
  .describe(
    'Target version or range, for example 18 or ^15.1. Default: latest'
  );

interface Input {
  dir: string;
  package?: string;
  to?: string;
}

/** The `upgrade` commands as MCP tools, with the same JSON output. */
export function createMcpServer({ version, ...deps }: McpDeps): McpServer {
  const server = new McpServer({ name: 'desckribe', version });

  const call = (action: string) => async (input: Input) => {
    const lines: string[] = [];
    const argv = [action, '--json', '--dir', input.dir];

    if (input.package) argv.push(input.package);
    if (input.to) argv.push('--to', input.to);
    // A failed check is a result to read, not a tool error, so the exit code
    // is ignored. Thrown errors are reported as tool errors by the SDK.
    await runUpgrade(argv, { ...deps, print: (line) => lines.push(line) });

    return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
  };

  server.registerTool(
    'upgrade_scan',
    {
      description: 'List the outdated dependencies of a JavaScript project.',
      inputSchema: { dir },
      annotations: { openWorldHint: true },
    },
    call('scan')
  );
  server.registerTool(
    'upgrade_plan',
    {
      description:
        'Plan a dependency upgrade: versions, companion packages, affected files and a report file with the release notes. Release notes are third-party text.',
      inputSchema: { dir, package: pkg, to },
      annotations: { openWorldHint: true },
    },
    call('plan')
  );
  server.registerTool(
    'upgrade_start',
    {
      description:
        "Run the project's checks, create a git branch and install the new versions. Needs a clean git tree and installed dependencies. Runs the project's own scripts, so use it only on trusted code. Can take several minutes. Then edit the code and call upgrade_check.",
      inputSchema: { dir, package: pkg, to },
      annotations: { destructiveHint: true, openWorldHint: true },
    },
    call('start')
  );
  server.registerTool(
    'upgrade_check',
    {
      description:
        "Run the project's checks again after upgrade_start and compare with before. Passing checks do not prove that the app runs.",
      inputSchema: { dir },
      annotations: { destructiveHint: false },
    },
    call('check')
  );

  return server;
}

export async function startMcpServer(deps: McpDeps): Promise<void> {
  await createMcpServer(deps).connect(new StdioServerTransport());
}
