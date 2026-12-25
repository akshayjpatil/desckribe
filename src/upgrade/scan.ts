import semver from 'semver';
import { fetchPackument } from './packument.js';
import type { Dependency, Project } from './project.js';

export interface Outdated {
  name: string;
  current: string;
  latest: string;
  change: 'major' | 'minor' | 'patch';
  type: Dependency['type'];
}

export interface Scan {
  outdated: Outdated[];
  /** Packages that could not be checked, with the reason. */
  skipped: { name: string; reason: string }[];
}

export function currentVersion(dep: Dependency): string | null {
  if (dep.installed) return dep.installed;

  return semver.validRange(dep.range)
    ? (semver.minVersion(dep.range)?.version ?? null)
    : null;
}

export async function scanProject(
  project: Project,
  fetcher: typeof fetch
): Promise<Scan> {
  const scan: Scan = { outdated: [], skipped: [] };
  const queue = [...project.dependencies];

  const worker = async () => {
    for (let dep = queue.shift(); dep; dep = queue.shift()) {
      const { name, type } = dep;
      const current = currentVersion(dep);

      // Links, workspaces, git URLs and aliases do not come from npm.
      if (/^[a-z+]+:|\//i.test(dep.range) || !current) {
        scan.skipped.push({ name, reason: `not a registry range` });
        continue;
      }
      try {
        const latest = (await fetchPackument(name, fetcher))['dist-tags']
          .latest;

        if (semver.gt(latest, current)) {
          const major = semver.major(latest) !== semver.major(current);
          const minor = semver.minor(latest) !== semver.minor(current);
          // Below 1.0 a minor release is allowed to break.
          const change =
            major || (minor && semver.major(current) === 0)
              ? 'major'
              : minor
                ? 'minor'
                : 'patch';
          scan.outdated.push({ name, current, latest, change, type });
        }
      } catch (error) {
        scan.skipped.push({ name, reason: (error as Error).message });
      }
    }
  };

  await Promise.all(Array.from({ length: 8 }, worker));
  const rank = { major: 0, minor: 1, patch: 2 };
  scan.outdated.sort(
    (a, b) => rank[a.change] - rank[b.change] || a.name.localeCompare(b.name)
  );

  return scan;
}
