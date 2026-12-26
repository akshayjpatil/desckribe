import type { Release, Summarizer } from './types.js';

export function combineReleaseNotes(releases: Release[]): string {
  return releases
    .map((r) => {
      const name = r.name && r.name !== r.tag_name ? ` (${r.name})` : '';

      return `## ${r.tag_name}${name}\n${r.body ?? ''}`;
    })
    .join('\n\n');
}

export function writeUsageGuide(
  summarize: Summarizer,
  pkg: string,
  readme: string
): Promise<string> {
  return summarize(
    'You are a helpful assistant that generates usage guide by scanning README.md file from git repositories',
    `Given the following README.md for ${pkg}, generate a clear, step by step usage guide of the software.\n\n${readme}`
  );
}

export function writeMigrationGuide(
  summarize: Summarizer,
  pkg: string,
  releases: Release[],
  range?: { from: string; to: string }
): Promise<string> {
  const between = range
    ? ` between versions ${range.from} and ${range.to}`
    : '';

  return summarize(
    'You are a helpful assistant that generates migration guides from software release notes.',
    `Given the following release notes for ${pkg}${between}, generate a clear, actionable migration guide.\n\n${combineReleaseNotes(releases)}`
  );
}
