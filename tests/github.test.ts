import { describe, expect, it, vi } from 'vitest';
import {
  GitHubAuthError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  GitHubUpstreamError,
  USER_REPOS_QUERY,
  createGitHubClient,
  parseTokens,
} from '../src/github/client.js';

interface RecordedRequest {
  url: string;
  headers: Headers;
  body: { query: string; variables: { login: string } };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

const SAMPLE_DATA = {
  data: {
    user: {
      repositories: {
        nodes: [
          {
            name: 'demo',
            isFork: false,
            languages: {
              edges: [
                { size: 1200, node: { name: 'TypeScript' } },
                { size: 300, node: { name: 'CSS' } },
              ],
            },
            repositoryTopics: {
              nodes: [{ topic: { name: 'React' } }, { topic: { name: 'docker' } }],
            },
          },
          {
            name: 'fork',
            isFork: true,
            languages: { edges: [{ size: 9000, node: { name: 'Rust' } }] },
            repositoryTopics: { nodes: [] },
          },
        ],
      },
    },
    rateLimit: { limit: 5000, remaining: 4321, resetAt: '2026-12-17T00:00:00Z', cost: 1 },
  },
};

function recordingFetch(
  responses: Array<Response | (() => Promise<Response>)>,
): { fetchImpl: typeof fetch; requests: RecordedRequest[] } {
  const requests: RecordedRequest[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    requests.push({
      url: String(input),
      headers,
      body: JSON.parse(String(init?.body)) as RecordedRequest['body'],
    });
    const next = responses[Math.min(requests.length - 1, responses.length - 1)];
    if (typeof next === 'function') return next();
    if (!next) throw new Error('no fake response');
    return next.clone();
  }) as unknown as typeof fetch;
  return { fetchImpl, requests };
}

describe('GitHub client', () => {
  it('parses comma-separated tokens without duplicates', () => {
    expect(parseTokens(' t1, t2 ,,t1 ')).toEqual(['t1', 't2']);
    expect(parseTokens(undefined)).toEqual([]);
    expect(parseTokens('')).toEqual([]);
  });

  it('queries repositories with languages/topics and maps the response', async () => {
    const { fetchImpl, requests } = recordingFetch([jsonResponse(SAMPLE_DATA)]);
    const client = createGitHubClient({ tokens: ['tok-1'], fetchImpl });
    const repos = await client.fetchRepos('Alice');

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.github.com/graphql');
    expect(requests[0]?.headers.get('Authorization')).toBe('Bearer tok-1');
    expect(requests[0]?.headers.get('Content-Type')).toBe('application/json');
    expect(requests[0]?.body.variables).toEqual({ login: 'Alice' });
    expect(requests[0]?.body.query).toBe(USER_REPOS_QUERY);
    expect(requests[0]?.body.query).toContain('languages(first: 10');
    expect(requests[0]?.body.query).toContain('repositoryTopics(first: 10');
    expect(requests[0]?.body.query).toContain('ownerAffiliations: OWNER');
    // Public data only, even if an administrator accidentally grants a broader token scope.
    expect(requests[0]?.body.query).toContain('privacy: PUBLIC');

    expect(repos).toEqual([
      {
        name: 'demo',
        isFork: false,
        languages: [
          { name: 'TypeScript', size: 1200 },
          { name: 'CSS', size: 300 },
        ],
        topics: ['react', 'docker'],
      },
      {
        name: 'fork',
        isFork: true,
        languages: [{ name: 'Rust', size: 9000 }],
        topics: [],
      },
    ]);

    expect(client.getRateLimit()).toEqual({
      remaining: 4321,
      limit: 5000,
      resetAt: '2026-12-17T00:00:00.000Z',
    });
  });

  it('fails with auth guidance when no tokens are configured', async () => {
    const { fetchImpl } = recordingFetch([]);
    const client = createGitHubClient({ tokens: [], fetchImpl });
    await expect(client.fetchRepos('alice')).rejects.toBeInstanceOf(GitHubAuthError);
    expect(client.getRateLimit()).toBeNull();
  });

  it('rotates to the next token when one is rejected with HTTP 401', async () => {
    const { fetchImpl, requests } = recordingFetch([
      jsonResponse({ message: 'Bad credentials' }, 401),
      jsonResponse(SAMPLE_DATA),
    ]);
    const client = createGitHubClient({ tokens: ['bad', 'good'], fetchImpl });
    const repos = await client.fetchRepos('alice');
    expect(repos).toHaveLength(2);
    expect(requests.map((r) => r.headers.get('Authorization'))).toEqual([
      'Bearer bad',
      'Bearer good',
    ]);

    // The rejected token stays disabled, so later requests go straight to the good one.
    await client.fetchRepos('alice');
    expect(requests).toHaveLength(3);
    expect(requests[2]?.headers.get('Authorization')).toBe('Bearer good');

    // A pool where every token is rejected fails with the auth error.
    const allBad = recordingFetch([jsonResponse({ message: 'Bad credentials' }, 401)]);
    const clientAllBad = createGitHubClient({
      tokens: ['bad1', 'bad2'],
      fetchImpl: allBad.fetchImpl,
    });
    await expect(clientAllBad.fetchRepos('alice')).rejects.toBeInstanceOf(GitHubAuthError);
  });

  it('rotates on rate limits and reports the quota reset time when exhausted', async () => {
    const reset = String(Math.floor(Date.parse('2026-12-16T23:59:00Z') / 1000));
    const { fetchImpl, requests } = recordingFetch([
      jsonResponse({ message: 'API rate limit exceeded' }, 403, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': reset,
      }),
      jsonResponse(SAMPLE_DATA),
    ]);
    const client = createGitHubClient({ tokens: ['t1', 't2'], fetchImpl });
    await client.fetchRepos('alice');
    expect(requests).toHaveLength(2);

    // Both tokens rate-limited -> 503-style error with reset time.
    const reset2 = String(Math.floor(Date.parse('2026-12-17T01:00:00Z') / 1000));
    const limited = recordingFetch([
      jsonResponse({ message: 'rate limit' }, 403, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': reset2,
      }),
    ]);
    const exhausted = createGitHubClient({ tokens: ['a', 'b'], fetchImpl: limited.fetchImpl });
    const error = await exhausted.fetchRepos('alice').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitHubRateLimitError);
    expect((error as GitHubRateLimitError).status).toBe(503);
    expect((error as GitHubRateLimitError).resetAt).toBe('2026-12-17T01:00:00.000Z');
    expect((error as GitHubRateLimitError).message).toContain('rate limit exhausted');
    expect(limited.requests).toHaveLength(2);
  });

  it('maps GraphQL NOT_FOUND errors and null users to GitHubNotFoundError', async () => {
    const notFound = recordingFetch([
      jsonResponse({ errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a User' }] }),
    ]);
    const client = createGitHubClient({ tokens: ['t'], fetchImpl: notFound.fetchImpl });
    await expect(client.fetchRepos('ghost')).rejects.toBeInstanceOf(GitHubNotFoundError);

    const nullUser = recordingFetch([jsonResponse({ data: { user: null } })]);
    const client2 = createGitHubClient({ tokens: ['t'], fetchImpl: nullUser.fetchImpl });
    await expect(client2.fetchRepos('ghost')).rejects.toBeInstanceOf(GitHubNotFoundError);

    const httpNotFound = recordingFetch([jsonResponse({ message: 'Not Found' }, 404)]);
    const client3 = createGitHubClient({ tokens: ['t'], fetchImpl: httpNotFound.fetchImpl });
    await expect(client3.fetchRepos('ghost')).rejects.toBeInstanceOf(GitHubNotFoundError);
  });

  it('wraps upstream and network failures', async () => {
    const graphqlError = recordingFetch([
      jsonResponse({ errors: [{ message: 'Something went wrong' }] }),
    ]);
    const client = createGitHubClient({ tokens: ['t'], fetchImpl: graphqlError.fetchImpl });
    await expect(client.fetchRepos('alice')).rejects.toBeInstanceOf(GitHubUpstreamError);

    const serverError = recordingFetch([jsonResponse({ message: 'boom' }, 500)]);
    const client2 = createGitHubClient({ tokens: ['t'], fetchImpl: serverError.fetchImpl });
    await expect(client2.fetchRepos('alice')).rejects.toBeInstanceOf(GitHubUpstreamError);

    const network = recordingFetch([
      async () => {
        throw new TypeError('network down');
      },
    ]);
    const client3 = createGitHubClient({
      tokens: ['t'],
      fetchImpl: network.fetchImpl,
      timeoutMs: 50,
    });
    const error = await client3.fetchRepos('alice').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitHubUpstreamError);
    expect((error as GitHubUpstreamError).message).toContain('network down');

    const badJson = recordingFetch([new Response('not json', { status: 200 })]);
    const client4 = createGitHubClient({ tokens: ['t'], fetchImpl: badJson.fetchImpl });
    await expect(client4.fetchRepos('alice')).rejects.toBeInstanceOf(GitHubUpstreamError);
  });

  it('treats rate-limited GraphQL errors as quota exhaustion across the pool', async () => {
    const { fetchImpl, requests } = recordingFetch([
      jsonResponse({ errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }),
    ]);
    const client = createGitHubClient({ tokens: ['a', 'b'], fetchImpl });
    await expect(client.fetchRepos('alice')).rejects.toBeInstanceOf(GitHubRateLimitError);
    expect(requests).toHaveLength(2);
  });
});
