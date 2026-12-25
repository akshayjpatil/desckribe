import { resolvePackage } from './registry.js';
import type { Deps, Release } from './types.js';

export interface Usage {
  readme: string;
  latestRelease: Release | null;
}

export async function getUsage(pkg: string, deps: Deps): Promise<Usage> {
  const info = await resolvePackage(pkg, deps);

  if (!info.repo) return { readme: info.readme, latestRelease: null };

  const [readme, latestRelease] = await Promise.all([
    deps.github.readme(info.repo),
    deps.github.latestRelease(info.repo),
  ]);

  return { readme: readme ?? info.readme, latestRelease };
}
