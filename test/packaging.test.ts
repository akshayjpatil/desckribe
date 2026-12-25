import { readFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { createMcpServer } from '../src/mcp/server.js';
import { fakeDeps } from './helpers.js';

const json = async (file: string) =>
  JSON.parse(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'));

describe('manifests', () => {
  it('agree on name and version', async () => {
    const pkg = await json('package.json');
    const portable = await json('plugin.json');
    const claude = await json('.claude-plugin/plugin.json');
    const server = await json('server.json');
    const markets = [
      await json('.claude-plugin/marketplace.json'),
      await json('.github/plugin/marketplace.json'),
    ];

    for (const plugin of [portable, claude]) {
      expect(plugin).toMatchObject({ name: 'desckribe', version: pkg.version });
    }
    for (const market of markets) {
      expect(market.plugins[0].version).toBe(pkg.version);
    }
    expect(server.name).toBe(pkg.mcpName);
    expect(server.version).toBe(pkg.version);
    expect(server.packages[0].version).toBe(pkg.version);
    // The registry rejects longer descriptions.
    expect(server.description.length).toBeLessThanOrEqual(100);
  });

  it('make the skill ask for a release that has the upgrade command', async () => {
    const { version } = await json('package.json');
    const skill = await readFile(
      new URL('../skills/upgrade-npm-package/SKILL.md', import.meta.url),
      'utf8'
    );
    const [major, minor] = version.split('.');
    const commands = skill.match(/npx [^`]*upgrade/g) ?? [];

    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) {
      expect(command).toContain(`desckribe@^${major}.${minor}.0 upgrade`);
    }
  });
});

describe('MCP server', () => {
  async function connect() {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '1' });

    await createMcpServer({ ...fakeDeps(), version: '1.2.0' }).connect(a);
    await client.connect(b);

    return client;
  }

  it('lists the four upgrade tools', async () => {
    const { tools } = await (await connect()).listTools();

    expect(tools.map((tool) => tool.name)).toEqual([
      'upgrade_scan',
      'upgrade_plan',
      'upgrade_start',
      'upgrade_check',
    ]);
  });

  it('reports problems as tool errors', async () => {
    const client = await connect();
    const relative = await client.callTool({
      name: 'upgrade_scan',
      arguments: { dir: '.' },
    });
    const missing = await client.callTool({
      name: 'upgrade_check',
      arguments: { dir: '/nonexistent-desckribe' },
    });

    expect(relative.isError).toBe(true);
    expect(missing.isError).toBe(true);
  });
});
