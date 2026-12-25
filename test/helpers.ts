import type { Deps, Release, Repo } from '../src/engine/index.js';

export function release(tag: string, extra: Partial<Release> = {}): Release {
  return {
    tag_name: tag,
    name: tag,
    body: `notes for ${tag}`,
    draft: false,
    prerelease: false,
    published_at: '2021-11-27T00:00:00Z',
    author: { login: 'someone' },
    ...extra,
  };
}

interface Options {
  status?: number;
  repository?: { url: string };
  releases?: Release[];
}

export function fakeDeps(options: Options = {}) {
  const { status = 200, releases = [release('v5.0.0')] } = options;
  const repository =
    'repository' in options
      ? options.repository
      : { url: 'git+https://github.com/chalk/chalk.git' };
  const urls: string[] = [];
  const listed: Repo[] = [];
  const deps: Deps = {
    fetch: async (url) => {
      urls.push(String(url));

      return new Response(
        JSON.stringify({ repository, readme: '# from npm' }),
        { status }
      );
    },
    github: {
      readme: async () => '# from github',
      latestRelease: async () => releases[0] ?? null,
      listReleases: async (repo) => {
        listed.push(repo);

        return releases;
      },
    },
  };

  return { ...deps, urls, listed };
}
