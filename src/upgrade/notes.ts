import semver from 'semver';
import { getReleasesBetween } from '../engine/releases.js';
import { resolvePackage } from '../engine/registry.js';
import type { Deps } from '../engine/types.js';

export interface Note {
  version: string;
  body: string;
}

export interface Notes {
  source: 'github-releases' | 'changelog' | 'none';
  /** Newer than `from`, up to `to`, oldest first. */
  notes: Note[];
  /** Why a source could not be used. */
  problems: string[];
}

export function parseChangelog(text: string): Note[] {
  const notes: Note[] = [];
  let current: Note | null = null;

  for (const line of text.split('\n')) {
    const heading =
      /^#{1,3}\s+(?:\[)?(?:[@\w/.-]+@)?v?(\d+\.\d+\.\d+(?:-[\w.]+)?)/.exec(
        line
      );

    if (heading) {
      current = { version: heading[1], body: '' };
      notes.push(current);
    } else if (current) {
      current.body += `${line}\n`;
    }
  }

  return notes;
}

function inRange(notes: Note[], from: string, to: string): Note[] {
  return notes
    .filter(
      (n) =>
        semver.valid(n.version) &&
        !semver.prerelease(n.version) &&
        semver.gt(n.version, from) &&
        semver.lte(n.version, to)
    )
    .sort((a, b) => semver.compare(a.version, b.version));
}

async function fromChangelog(
  pkg: string,
  from: string,
  to: string,
  deps: Deps
): Promise<Note[]> {
  const { repo, directory } = await resolvePackage(pkg, deps);

  if (!repo) return [];
  const paths = [directory ? `${directory}/CHANGELOG.md` : '', 'CHANGELOG.md'];

  for (const file of paths.filter(Boolean)) {
    const res = await deps.fetch(
      `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/HEAD/${file}`
    );

    if (!res.ok) continue;
    const found = inRange(parseChangelog(await res.text()), from, to);

    if (found.length > 0) return found;
  }

  return [];
}

export async function collectNotes(
  pkg: string,
  from: string,
  to: string,
  deps: Deps
): Promise<Notes> {
  const problems: string[] = [];

  try {
    const releases = await getReleasesBetween(pkg, from, to, deps);
    const notes = inRange(
      releases.map((r) => ({
        version: semver.coerce(r.tag_name.replace(/^.*@/, ''))?.version ?? '',
        body: r.body ?? '',
      })),
      from,
      to
    );

    if (notes.length > 0) {
      return { source: 'github-releases', notes, problems };
    }
  } catch (error) {
    const { status, message } = error as Error & { status?: number };
    problems.push(
      status === 401
        ? 'GitHub releases: GITHUB_TOKEN was rejected; unset or replace it'
        : `GitHub releases: ${message}`
    );
  }

  try {
    const notes = await fromChangelog(pkg, from, to, deps);

    if (notes.length > 0) return { source: 'changelog', notes, problems };
    problems.push('No CHANGELOG.md entries found for these versions');
  } catch (error) {
    problems.push(`CHANGELOG.md: ${(error as Error).message}`);
  }

  return { source: 'none', notes: [], problems };
}
