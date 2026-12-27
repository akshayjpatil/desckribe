# Publishing a release

## One-time npm setup

Pushing a version tag runs `.github/workflows/publish.yml`, which publishes to
npm through [trusted publishing](https://docs.npmjs.com/trusted-publishers).
There is no npm token to store, but npm has to be told to trust the workflow:

1. Open the [package settings](https://www.npmjs.com/package/desckribe/access)
   on npm and find **Trusted Publisher**. Choose **GitHub Actions**.
2. Enter user `akshayjpatil`, repository `desckribe` and workflow filename
   `publish.yml`. Leave the environment empty.
3. Under allowed actions, allow `npm publish`. It is off by default, and the
   workflow fails without it.

Do this when you are ready to release: npm drops the setup if nothing is
published with it within two days.

## Each release

The plugins and the registry entry both point at the npm package, so publish to
npm as soon as the new version is on `main`.

1. **Version.** Change it in `package.json`, `package-lock.json`, `plugin.json`,
   `.claude-plugin/plugin.json`, both `marketplace.json` files, `server.json` and
   the skill. `npm test` fails if the manifests disagree. Merging to `main`
   releases the plugins installed from GitHub.
2. **npm.** Tag that commit on `main` and push the tag:

   ```
   git tag v1.2.0
   git push origin v1.2.0
   ```

   The workflow stops if the tag and `package.json` differ. Only plain
   `vX.Y.Z` tags publish. Confirm with `npx -y desckribe@1.2.0 upgrade --help`.

3. **MCP Registry** (in preview). Install
   [`mcp-publisher`](https://modelcontextprotocol.io/registry/quickstart), then
   run `mcp-publisher login github` and `mcp-publisher publish` from the
   repository root. It reads `server.json`.
4. **Plugin directories** (optional). Each vendor has its own submission form and
   review. Nothing here submits to them.
