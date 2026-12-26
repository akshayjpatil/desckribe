import semver from 'semver';
import { DesckribeError } from '../engine/errors.js';
import { fetchPackument, stableVersions, type Packument } from './packument.js';
import type { Project } from './project.js';
import { currentVersion } from './scan.js';

export interface Change {
  name: string;
  from: string;
  to: string;
  reason: string;
}

export interface Resolution {
  changes: Change[];
  /** Peer requirements that no version choice here satisfies. */
  warnings: string[];
}

/** Packages that are released together and should move together. */
const FAMILIES: Record<string, string[]> = {
  react: ['react-dom', 'react-test-renderer'],
  'react-dom': ['react', 'react-test-renderer'],
  next: ['eslint-config-next', '@next/mdx', '@next/bundle-analyzer'],
};

/** Storybook breaks when its packages are on different minor versions. */
const isStorybook = (name: string) =>
  name === 'storybook' || name.startsWith('@storybook/');

/** Type packages follow the major version of what they describe. */
const TYPES: Record<string, string> = {
  react: '@types/react',
  'react-dom': '@types/react-dom',
};

function peerRanges(doc: Packument, version: string): [string, string][] {
  return Object.entries(doc.versions[version]?.peerDependencies ?? {});
}

function satisfies(version: string, range: string): boolean {
  return semver.satisfies(version, range, { includePrerelease: true });
}

/**
 * The smallest jump that works: the newest release in the current major, else
 * the newest of the first later major that has one. `candidates` is newest first.
 */
function nearest(candidates: string[], current: string): string | undefined {
  const newer = candidates.filter((v) => semver.gt(v, current));

  if (newer.length === 0) return undefined;
  const lowest = semver.major(newer[newer.length - 1]);

  return newer.find((v) => semver.major(v) === lowest);
}

export async function resolveUpgrade(
  project: Project,
  pkg: string,
  wanted: string | undefined,
  fetcher: typeof fetch
): Promise<Resolution> {
  const docs = new Map<string, Promise<Packument>>();
  const doc = (name: string) => {
    if (!docs.has(name)) docs.set(name, fetchPackument(name, fetcher));

    return docs.get(name)!;
  };
  const direct = new Map(
    project.dependencies.flatMap((d) => {
      const current = currentVersion(d);

      return current ? [[d.name, current] as const] : [];
    })
  );
  const from = direct.get(pkg);

  if (!from) {
    throw new DesckribeError(`${pkg} is not a dependency of this project`);
  }

  const range = wanted ?? (await doc(pkg))['dist-tags'].latest;
  const to = stableVersions(await doc(pkg), range)[0] ?? wanted;

  if (!to || !(await doc(pkg)).versions[to]) {
    throw new DesckribeError(`${pkg} has no version matching "${range}"`);
  }
  if (!semver.gt(to, from)) {
    throw new DesckribeError(`${pkg} is already at ${from}`);
  }

  const changes = new Map<string, Change>();
  const warnings: string[] = [];
  const add = (name: string, version: string, reason: string) => {
    const current = direct.get(name)!;

    if (changes.has(name) || !semver.gt(version, current)) return;
    changes.set(name, { name, from: current, to: version, reason });
  };

  add(pkg, to, 'requested');

  // Next still accepts React 18 as a peer, but its App Router runs on 19, so a
  // new major of Next takes React with it.
  const major = changes.get('next');

  if (major && semver.major(major.to) > semver.major(major.from)) {
    for (const [peer, needed] of peerRanges(await doc('next'), major.to)) {
      if (peer !== 'react' && peer !== 'react-dom') continue;
      const match = direct.has(peer)
        ? stableVersions(await doc(peer), needed)[0]
        : undefined;

      if (match) add(peer, match, `next ${major.to} is built for it`);
    }
  }

  for (const [leader, change] of [...changes]) {
    for (const name of FAMILIES[leader] ?? []) {
      if (!direct.has(name)) continue;
      const family = await doc(name);
      const match = family.versions[change.to]
        ? change.to
        : stableVersions(family, `^${semver.major(change.to)}`)[0];

      if (match) add(name, match, `released together with ${leader}`);
    }
  }
  for (const [name] of [...changes]) {
    const types = TYPES[name];

    if (!types || !direct.has(types)) continue;
    const major = semver.major(changes.get(name)!.to);
    const match = stableVersions(await doc(types), `^${major}`)[0];

    if (match) add(types, match, `types for ${name} ${major}`);
  }

  // Every package added below can block or require others, so go round until
  // nothing more moves.
  let size: number;

  do {
    size = changes.size;
    // Other dependencies that do not accept the new versions yet.
    for (const [name, current] of direct) {
      if (changes.has(name)) continue;
      let dependent: Packument;

      try {
        dependent = await doc(name);
      } catch {
        continue;
      }
      const blocked = peerRanges(dependent, current).filter(
        ([peer, needed]) => {
          const next = changes.get(peer)?.to;

          return next && semver.validRange(needed) && !satisfies(next, needed);
        }
      );

      if (blocked.length === 0) continue;
      const accepts = (version: string) =>
        peerRanges(dependent, version).every(([peer, needed]) => {
          const next = changes.get(peer)?.to;

          return !next || !semver.validRange(needed) || satisfies(next, needed);
        });
      const match = nearest(stableVersions(dependent).filter(accepts), current);
      const [peer, needed] = blocked[0];

      if (match) {
        add(name, match, `${current} only accepts ${peer} ${needed}`);
      } else {
        warnings.push(
          `${name} ${current} accepts ${peer} ${needed} and has no release that accepts ${changes.get(peer)!.to}`
        );
      }
    }

    // What the new versions require from the project's other dependencies. The
    // map is read while it grows, so what an added package needs follows too.
    for (const change of changes.values()) {
      const peers = peerRanges(await doc(change.name), change.to);

      for (const [peer, needed] of peers) {
        const current = changes.get(peer)?.to ?? direct.get(peer);

        if (!current) {
          const info = (await doc(change.name)).versions;

          // Only what this upgrade introduces; the old version's gaps are the
          // project's existing setup.
          if (
            !info[change.to].peerDependenciesMeta?.[peer]?.optional &&
            !info[change.from]?.peerDependencies?.[peer]
          ) {
            warnings.push(
              `${change.name} ${change.to} now needs ${peer} ${needed}, which the project does not list: add it`
            );
          }
          continue;
        }
        if (!semver.validRange(needed)) continue;
        if (satisfies(current, needed)) continue;
        const match = nearest(stableVersions(await doc(peer), needed), current);

        if (match) {
          add(peer, match, `${change.name} ${change.to} needs ${needed}`);
        } else {
          warnings.push(
            `${change.name} ${change.to} needs ${peer} ${needed}, but the project has ${current}`
          );
        }
      }
    }

    const moved = [...changes.values()].find((c) => isStorybook(c.name));

    if (moved) {
      const line = `~${semver.major(moved.to)}.${semver.minor(moved.to)}`;

      for (const name of direct.keys()) {
        if (!isStorybook(name) || changes.has(name)) continue;
        const match = stableVersions(await doc(name), line)[0];

        if (match) add(name, match, `kept in step with ${moved.name}`);
      }
    }
  } while (changes.size > size);

  return { changes: [...changes.values()], warnings: [...new Set(warnings)] };
}
