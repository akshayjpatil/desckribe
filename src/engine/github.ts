import { Octokit } from 'octokit';
import type { Release, ReleaseSource } from './types.js';

async function orNull<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if ((error as { status?: number }).status === 404) return null;
    throw error;
  }
}

export function githubSource(token?: string): ReleaseSource {
  const octokit = new Octokit({
    auth: token,
    // Fail with a message instead of waiting up to an hour on a rate limit.
    throttle: {
      onRateLimit: () => false,
      onSecondaryRateLimit: () => false,
    },
  });

  return {
    async readme(repo) {
      const res = await orNull(octokit.rest.repos.getReadme({ ...repo }));

      return res
        ? Buffer.from(res.data.content, 'base64').toString('utf8')
        : null;
    },
    async latestRelease(repo) {
      const res = await orNull(
        octokit.rest.repos.getLatestRelease({ ...repo })
      );

      return res ? (res.data as Release) : null;
    },
    async listReleases(repo, isOld) {
      const releases = await octokit.paginate(
        octokit.rest.repos.listReleases,
        { ...repo, per_page: 100 },
        (response, done) => {
          if (isOld?.(response.data as Release[])) done();

          return response.data;
        }
      );

      return releases as Release[];
    },
  };
}
