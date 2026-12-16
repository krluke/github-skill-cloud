import type { RawLanguage, RawRepo } from './aggregator.js';

export const GITHUB_GRAPHQL_ENDPOINT = 'https://api.github.com/graphql';

export const USER_REPOS_QUERY = `
query UserSkillRepos($login: String!) {
  user(login: $login) {
    repositories(ownerAffiliations: OWNER, privacy: PUBLIC, first: 100, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes {
        name
        isFork
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node { name }
          }
        }
        repositoryTopics(first: 10) {
          nodes { topic { name } }
        }
      }
    }
  }
  rateLimit {
    limit
    remaining
    resetAt
    cost
  }
}
`.trim();

export interface RateLimitInfo {
  remaining: number;
  limit: number;
  /** ISO timestamp of the next quota reset, when known. */
  resetAt: string | null;
}

export interface GitHubClientOptions {
  /** Personal access tokens; rotated on rate limits or failures. */
  tokens?: readonly string[];
  fetchImpl?: typeof fetch;
  endpoint?: string;
  timeoutMs?: number;
}

export interface GitHubClient {
  fetchRepos(username: string): Promise<RawRepo[]>;
  getRateLimit(): RateLimitInfo | null;
}

export class GitHubError extends Error {
  override readonly name: string = 'GitHubError';
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class GitHubNotFoundError extends GitHubError {
  override readonly name = 'GitHubNotFoundError';
  constructor(username: string) {
    super(`GitHub user "${username}" was not found`, 404, 'NOT_FOUND');
  }
}

export class GitHubRateLimitError extends GitHubError {
  override readonly name = 'GitHubRateLimitError';
  readonly resetAt: string | null;
  constructor(resetAt: string | null = null) {
    super(
      resetAt
        ? `GitHub API rate limit exhausted; resets at ${resetAt}`
        : 'GitHub API rate limit exhausted',
      503,
      'RATE_LIMITED',
    );
    this.resetAt = resetAt;
  }
}

export class GitHubAuthError extends GitHubError {
  override readonly name = 'GitHubAuthError';
  constructor(message = 'no GitHub token is configured (set GITHUB_TOKENS)') {
    super(message, 503, 'AUTH');
  }
}

export class GitHubUpstreamError extends GitHubError {
  override readonly name = 'GitHubUpstreamError';
  constructor(message = 'GitHub API request failed') {
    super(message, 502, 'UPSTREAM');
  }
}

interface TokenState {
  token: string;
  remaining: number | null;
  limit: number | null;
  resetAt: string | null;
  resetAtMs: number | null;
  disabled: boolean;
}

interface GraphQLRepoNode {
  name?: string | null;
  isFork?: boolean | null;
  languages?: {
    edges?: Array<{ size?: number | null; node?: { name?: string | null } | null } | null> | null;
  } | null;
  repositoryTopics?: {
    nodes?: Array<{ topic?: { name?: string | null } | null } | null> | null;
  } | null;
}

interface GraphQLResponse {
  data?: {
    user?: {
      repositories?: { nodes?: Array<GraphQLRepoNode | null> | null } | null;
    } | null;
    rateLimit?: {
      limit?: number | null;
      remaining?: number | null;
      resetAt?: string | null;
    } | null;
  } | null;
  errors?: Array<{ type?: string | null; message?: string | null }> | null;
}

/** Split a comma-separated GITHUB_TOKENS value into a deduplicated token pool. */
export function parseTokens(value: string | null | undefined): string[] {
  if (!value) return [];
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const part of value.split(',')) {
    const token = part.trim();
    if (token && !seen.has(token)) {
      seen.add(token);
      tokens.push(token);
    }
  }
  return tokens;
}

function parseResetAtMs(resetAt: string | null | undefined, headerReset?: string | null): number | null {
  if (resetAt) {
    const parsed = Date.parse(resetAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (headerReset && /^\d+$/.test(headerReset.trim())) {
    return Number(headerReset) * 1000;
  }
  return null;
}

export function createGitHubClient(options: GitHubClientOptions = {}): GitHubClient {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const endpoint = options.endpoint ?? GITHUB_GRAPHQL_ENDPOINT;
  const timeoutMs = options.timeoutMs ?? 8000;
  const states: TokenState[] = (options.tokens ?? []).map((token) => ({
    token,
    remaining: null,
    limit: null,
    resetAt: null,
    resetAtMs: null,
    disabled: false,
  }));
  let cursor = 0;

  const isAvailable = (state: TokenState): boolean => {
    if (state.disabled) return false;
    if (state.remaining !== null && state.remaining > 0) return true;
    if (state.remaining === null) return true;
    if (state.resetAtMs !== null && Date.now() >= state.resetAtMs) return true;
    return false;
  };

  /** Round-robin order, preferring tokens with the most remaining quota. */
  const tokenOrder = (): TokenState[] => {
    if (states.length === 0) throw new GitHubAuthError();
    const rotated = states.map((_, index) => states[(cursor + index) % states.length]!);
    cursor = (cursor + 1) % states.length;
    return rotated.sort((a, b) => {
      const aAvailable = isAvailable(a) ? 1 : 0;
      const bAvailable = isAvailable(b) ? 1 : 0;
      if (aAvailable !== bAvailable) return bAvailable - aAvailable;
      const aRemaining = a.remaining ?? Number.MAX_SAFE_INTEGER;
      const bRemaining = b.remaining ?? Number.MAX_SAFE_INTEGER;
      return bRemaining - aRemaining;
    });
  };

  const recordRateLimit = (
    state: TokenState,
    rateLimit: { limit?: number | null; remaining?: number | null; resetAt?: string | null } | null,
    headers?: Headers,
  ): void => {
    const headerRemaining = headers?.get('x-ratelimit-remaining');
    const remaining =
      rateLimit?.remaining != null
        ? Number(rateLimit.remaining)
        : headerRemaining != null && headerRemaining !== ''
          ? Number(headerRemaining)
          : null;
    if (remaining !== null && Number.isFinite(remaining)) state.remaining = remaining;
    const headerLimit = headers?.get('x-ratelimit-limit');
    const limit =
      rateLimit?.limit != null
        ? Number(rateLimit.limit)
        : headerLimit != null && headerLimit !== ''
          ? Number(headerLimit)
          : null;
    if (limit !== null && Number.isFinite(limit)) state.limit = limit;
    const resetAt = rateLimit?.resetAt ?? null;
    if (resetAt) state.resetAt = resetAt;
    const resetMs = parseResetAtMs(resetAt, headers?.get('x-ratelimit-reset'));
    if (resetMs !== null) {
      state.resetAtMs = resetMs;
      lastResetAtMs = resetMs;
    }
  };

  let lastResetAtMs: number | null = null;

  const markRateLimited = (state: TokenState, resetMs: number | null): void => {
    state.remaining = 0;
    // If the upstream omits reset headers, retry this token after a short cooldown.
    const effective = resetMs ?? state.resetAtMs ?? Date.now() + 60_000;
    state.resetAtMs = effective;
    state.resetAt = new Date(effective).toISOString();
    lastResetAtMs = effective;
  };

  const fetchRepos = async (username: string): Promise<RawRepo[]> => {
    const order = tokenOrder();
    let sawAuthFailure = false;
    let sawRateLimit = false;
    let lastError: Error | null = null;

    for (const state of order) {
      if (!isAvailable(state)) {
        sawRateLimit = true;
        lastResetAtMs = state.resetAtMs ?? lastResetAtMs;
        continue;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${state.token}`,
            'Content-Type': 'application/json',
            'User-Agent': 'github-skill-cloud',
          },
          body: JSON.stringify({
            query: USER_REPOS_QUERY,
            variables: { login: username },
          }),
          signal: controller.signal,
        });
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        continue;
      } finally {
        clearTimeout(timer);
      }

      const headerRemaining = response.headers.get('x-ratelimit-remaining');
      const headerReset = response.headers.get('x-ratelimit-reset');
      const headerResetMs =
        headerReset && /^\d+$/.test(headerReset.trim()) ? Number(headerReset) * 1000 : null;

      if (response.status === 401) {
        // Bad/expired token: skip it and try the next one in the pool.
        state.disabled = true;
        sawAuthFailure = true;
        continue;
      }
      if (response.status === 404) {
        throw new GitHubNotFoundError(username);
      }
      if (response.status === 403 || response.status === 429) {
        markRateLimited(state, headerResetMs);
        sawRateLimit = true;
        continue;
      }
      if (headerRemaining === '0') {
        markRateLimited(state, headerResetMs);
      }
      if (!response.ok) {
        if (response.status >= 500) {
          lastError = new GitHubUpstreamError(`GitHub API returned HTTP ${response.status}`);
          continue;
        }
        throw new GitHubUpstreamError(`GitHub API returned HTTP ${response.status}`);
      }

      let body: GraphQLResponse;
      try {
        body = (await response.json()) as GraphQLResponse;
      } catch {
        throw new GitHubUpstreamError('GitHub API returned an unreadable JSON response');
      }

      recordRateLimit(state, body.data?.rateLimit ?? null, response.headers);

      const errors = body.errors ?? [];
      if (errors.length > 0) {
        const notFound = errors.some(
          (error) =>
            error.type === 'NOT_FOUND' ||
            /could not resolve to a user/i.test(error.message ?? ''),
        );
        if (notFound) throw new GitHubNotFoundError(username);
        const rateLimited = errors.some(
          (error) =>
            error.type === 'RATE_LIMITED' || /rate limit/i.test(error.message ?? ''),
        );
        if (rateLimited) {
          markRateLimited(state, headerResetMs);
          sawRateLimit = true;
          continue;
        }
        throw new GitHubUpstreamError(errors[0]?.message || 'GitHub GraphQL returned an error');
      }

      const user = body.data?.user;
      if (!user) throw new GitHubNotFoundError(username);
      const nodes = user.repositories?.nodes ?? [];
      return nodes.filter((node): node is GraphQLRepoNode => Boolean(node)).map(mapRepo);
    }

    if (sawRateLimit) {
      const resetAt = lastResetAtMs !== null ? new Date(lastResetAtMs).toISOString() : null;
      throw new GitHubRateLimitError(resetAt);
    }
    if (sawAuthFailure) {
      throw new GitHubAuthError('all configured GitHub tokens were rejected (HTTP 401)');
    }
    if (lastError) {
      throw new GitHubUpstreamError(`GitHub API request failed: ${lastError.message}`);
    }
    throw new GitHubUpstreamError();
  };

  const getRateLimit = (): RateLimitInfo | null => {
    const known = states.filter((state) => state.remaining !== null);
    if (known.length === 0) return null;
    const remaining = known.reduce((sum, state) => sum + (state.remaining ?? 0), 0);
    const limit = known.reduce((sum, state) => sum + (state.limit ?? 5000), 0);
    const resetTimes = known
      .map((state) => state.resetAtMs)
      .filter((value): value is number => value !== null);
    const resetAt =
      resetTimes.length > 0 ? new Date(Math.min(...resetTimes)).toISOString() : null;
    return { remaining, limit, resetAt };
  };

  return { fetchRepos, getRateLimit };
}

function mapRepo(node: GraphQLRepoNode): RawRepo {
  const languages: RawLanguage[] = [];
  for (const edge of node.languages?.edges ?? []) {
    if (!edge?.node?.name || !edge.size || edge.size <= 0) continue;
    languages.push({ name: edge.node.name, size: edge.size });
  }
  const topics: string[] = [];
  for (const topicNode of node.repositoryTopics?.nodes ?? []) {
    const name = topicNode?.topic?.name;
    if (name) topics.push(name.toLowerCase());
  }
  return {
    name: node.name ?? undefined,
    isFork: Boolean(node.isFork),
    languages,
    topics,
  };
}
