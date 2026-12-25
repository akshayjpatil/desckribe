import semver from 'semver';
import { DesckribeError } from '../engine/errors.js';

export interface VersionInfo {
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  deprecated?: string;
}

export interface Packument {
  'dist-tags': { latest: string };
  versions: Record<string, VersionInfo>;
}

export async function fetchPackument(
  name: string,
  fetcher: typeof fetch
): Promise<Packument> {
  const res = await fetcher(
    `https://registry.npmjs.org/${name.replace('/', '%2F')}`,
    // The abbreviated document; the full one can be tens of megabytes.
    { headers: { accept: 'application/vnd.npm.install-v1+json' } }
  );

  if (res.status === 404) {
    throw new DesckribeError(`Package "${name}" was not found on npm`);
  }
  if (!res.ok) {
    throw new DesckribeError(`npm registry request failed (${res.status})`);
  }

  return (await res.json()) as Packument;
}

/** Stable versions matching `range`, newest first. */
export function stableVersions(doc: Packument, range = '*'): string[] {
  return semver.rsort(Object.keys(doc.versions)).filter(
    (v) =>
      !semver.prerelease(v) &&
      !doc.versions[v].deprecated &&
      semver.satisfies(v, range) &&
      // Versions above "latest" are not meant to be picked up yet.
      semver.lte(v, doc['dist-tags'].latest)
  );
}
