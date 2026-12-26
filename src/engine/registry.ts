import { DesckribeError } from './errors.js';
import type { Deps, Repo } from './types.js';

export interface PackageInfo {
  name: string;
  repo: Repo | null;
  readme: string;
  /** The package's folder inside its repository, for monorepos. */
  directory?: string;
}

export function parseGitHubRepo(url: string): Repo | null {
  const match =
    /(?:^|\/\/|@)(?:www\.)?github\.com[:/]+([^/#?]+)\/([^/#?]+)/.exec(url) ??
    /^(?:github:)?([\w.-]+)\/([\w.-]+)(?:#.*)?$/.exec(url);

  return match
    ? { owner: match[1], repo: match[2].replace(/\.git$/, '') }
    : null;
}

export async function resolvePackage(
  name: string,
  deps: Pick<Deps, 'fetch'>
): Promise<PackageInfo> {
  const res = await deps.fetch(
    `https://registry.npmjs.org/${name.replace('/', '%2F')}`
  );

  if (res.status === 404) {
    throw new DesckribeError(`Package "${name}" was not found on npm`);
  }
  if (!res.ok) {
    throw new DesckribeError(`npm registry request failed (${res.status})`);
  }

  const data = (await res.json()) as {
    repository?: string | { url?: string; directory?: string };
    readme?: string;
  };
  const url =
    typeof data.repository === 'string'
      ? data.repository
      : data.repository?.url;

  return {
    name,
    repo: url ? parseGitHubRepo(url) : null,
    readme: data.readme ?? '',
    directory:
      typeof data.repository === 'object'
        ? data.repository.directory
        : undefined,
  };
}
