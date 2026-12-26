import semver from 'semver';
import { DesckribeError } from './errors.js';
import { resolvePackage } from './registry.js';
import type { Deps, Release, Repo } from './types.js';

async function requireRepo(pkg: string, deps: Deps): Promise<Repo> {
  const { repo } = await resolvePackage(pkg, deps);

  if (!repo) {
    throw new DesckribeError(
      `${pkg} does not link to a GitHub repository, so there are no release notes to read`
    );
  }

  return repo;
}

function toVersion(input: string): semver.SemVer {
  const version = semver.parse(input) ?? semver.coerce(input);

  if (!version) {
    throw new DesckribeError(`"${input}" is not a valid version`);
  }

  return version;
}

/** The version a release tag stands for, or null if it is not one of pkg's. */
function tagVersion(tag: string, pkg: string): semver.SemVer | null {
  // Monorepos tag releases as "name@1.2.3".
  const scoped = /^(.+)@(v?\d.*)$/.exec(tag);

  if (scoped && scoped[1] !== pkg) return null;
  const rest = scoped ? scoped[2] : tag;

  return semver.parse(rest) ?? semver.coerce(rest);
}

export async function getLatestRelease(
  pkg: string,
  deps: Deps
): Promise<Release> {
  const release = await deps.github.latestRelease(await requireRepo(pkg, deps));

  if (!release) {
    throw new DesckribeError(`${pkg} has no GitHub releases`);
  }

  return release;
}

/** Published releases from `from` to `to`, both included, oldest first. */
export async function getReleasesBetween(
  pkg: string,
  from: string,
  to: string,
  deps: Deps
): Promise<Release[]> {
  const low = toVersion(from);
  const high = toVersion(to);

  if (semver.gt(low, high)) {
    throw new DesckribeError(`${from} is newer than ${to}`);
  }

  const wantsPrereleases = low.prerelease.length + high.prerelease.length > 0;
  // Busy repositories have thousands of releases. A whole page of older
  // versions means nothing further back is wanted.
  const isOld = (page: Release[]) => {
    const versions = page.flatMap((r) => tagVersion(r.tag_name, pkg) ?? []);

    return versions.length > 0 && versions.every((v) => semver.lt(v, low));
  };
  const releases = await deps.github.listReleases(
    await requireRepo(pkg, deps),
    isOld
  );
  const found = releases
    .flatMap((release) => {
      const version = tagVersion(release.tag_name, pkg);
      const skip =
        !version ||
        release.draft ||
        (!wantsPrereleases &&
          (release.prerelease || version.prerelease.length > 0)) ||
        semver.lt(version, low) ||
        semver.gt(version, high);

      return skip ? [] : [{ release, version }];
    })
    .sort((a, b) => semver.compare(a.version, b.version))
    .map((entry) => entry.release);

  if (found.length === 0) {
    throw new DesckribeError(
      `No releases found between ${from} and ${to}. ${pkg} may not publish GitHub releases for these versions.`
    );
  }

  return found;
}
