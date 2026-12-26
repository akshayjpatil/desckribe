export interface Repo {
  owner: string;
  repo: string;
}

export interface Release {
  tag_name: string;
  name: string | null;
  body?: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  author: { login: string } | null;
}

/** Where releases and READMEs come from. */
export interface ReleaseSource {
  readme(repo: Repo): Promise<string | null>;
  latestRelease(repo: Repo): Promise<Release | null>;
  /** Newest first. May stop after a page for which `isOld` returns true. */
  listReleases(
    repo: Repo,
    isOld?: (page: Release[]) => boolean
  ): Promise<Release[]>;
}

export interface Deps {
  fetch: typeof fetch;
  github: ReleaseSource;
}

/** Any language model: takes a system and a user prompt, returns its answer. */
export type Summarizer = (system: string, user: string) => Promise<string>;
