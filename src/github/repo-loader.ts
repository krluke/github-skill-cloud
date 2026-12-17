import type { CacheProvider } from '../adapters/cache.js';
import { safeCacheGet, safeCacheSet } from '../adapters/cache.js';
import type { RawRepo } from './aggregator.js';
import {
  GitHubAuthError,
  GitHubError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  type GitHubClient,
} from './client.js';

const GITHUB_DATA_KEY_PREFIX = 'gh:user:';
const DATA_TTL_SECONDS = 4 * 60 * 60;

export interface GitHubEnv {
  GITHUB_TOKENS?: string;
}

export type GitHubReposResult =
  { ok: true; repos: RawRepo[] } | { ok: false; status: number; message: string; title: string };

export interface GitHubRepoLoaderOptions {
  cache: CacheProvider;
  /** Resolve the configured GitHub client from runtime env (or test overrides). */
  resolveClient: (env: GitHubEnv | undefined) => GitHubClient;
}

export interface GitHubRepoLoader {
  load(username: string, env: GitHubEnv | undefined): Promise<GitHubReposResult>;
}

function parseRawRepos(text: string): RawRepo[] | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed as RawRepo[];
  } catch {
    return null;
  }
}

/**
 * Loads raw repository data for a username, memoizing successful responses in
 * the shared cache. Error classes from the GitHub client are translated into
 * user-facing status/message/title triples here so HTTP handlers stay simple.
 */
export function createGitHubRepoLoader(options: GitHubRepoLoaderOptions): GitHubRepoLoader {
  const { cache, resolveClient } = options;

  const load = async (username: string, env: GitHubEnv | undefined): Promise<GitHubReposResult> => {
    const dataKey = `${GITHUB_DATA_KEY_PREFIX}${username}`;
    const cachedData = await safeCacheGet(cache, dataKey);
    let repos = cachedData ? parseRawRepos(cachedData) : null;
    if (!repos) {
      try {
        repos = await resolveClient(env).fetchRepos(username);
      } catch (error) {
        if (error instanceof GitHubNotFoundError) {
          return { ok: false, status: 404, message: error.message, title: 'GitHub user not found' };
        }
        if (error instanceof GitHubRateLimitError) {
          return {
            ok: false,
            status: 503,
            message: error.message,
            title: 'GitHub rate limit reached',
          };
        }
        if (error instanceof GitHubAuthError) {
          return {
            ok: false,
            status: 503,
            message: `${error.message}. Use ?mode=manual&skills=Name:Level for manual mode.`,
            title: 'GitHub is not configured',
          };
        }
        if (error instanceof GitHubError) {
          return {
            ok: false,
            status: error.status,
            message: error.message,
            title: 'GitHub request failed',
          };
        }
        return {
          ok: false,
          status: 502,
          message: 'GitHub API could not be reached. Please try again shortly.',
          title: 'GitHub request failed',
        };
      }
      await safeCacheSet(cache, dataKey, JSON.stringify(repos), DATA_TTL_SECONDS);
    }
    return { ok: true, repos };
  };

  return { load };
}
