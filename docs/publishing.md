# Publishing a release

Do these in order. The plugins and the registry entry both point at the npm
package, so npm has to come first.

1. **npm.** Check out this code, then `npm ci`, `npm login` and `npm publish`.
   Confirm with `npx -y desckribe@1.2.0 upgrade --help`.
2. **Plugins.** Merge to `main`. That is the whole release for plugins installed
   from GitHub: the manifests are `plugin.json`, `.claude-plugin/` and
   `.github/plugin/`, and the skill is in `skills/`. Merging before step 1 would
   hand users a skill that cannot run.
3. **MCP Registry** (in preview). Install
   [`mcp-publisher`](https://modelcontextprotocol.io/registry/quickstart), then
   run `mcp-publisher login github` and `mcp-publisher publish` from the
   repository root. It reads `server.json`.
4. **Plugin directories** (optional). Each vendor has its own submission form and
   review. Nothing here submits to them.

For later releases, change the version in `package.json`, `plugin.json`,
`.claude-plugin/plugin.json`, both `marketplace.json` files, `server.json` and
the skill. `npm test` fails if they disagree.
