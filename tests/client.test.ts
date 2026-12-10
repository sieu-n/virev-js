import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fresh } from '../scripts/generate.mjs';
import { VERSION, Virev, VirevError } from '../src/index.ts';

type Call = { url: string; init: RequestInit };

function fakeFetch(...answers: Array<Response | Error>) {
	const calls: Call[] = [];
	const fetch = async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		const answer = answers.shift();
		if (!answer) throw new Error(`no answer left for ${url}`);
		if (answer instanceof Error) throw answer;
		return answer;
	};
	return { calls, fetch };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const ok = (data: unknown) =>
	json(200, { data, meta: { cost: '$0.0005', balance: '$9.9995', request_id: 'req_1', parts: [] } });
const failure = (status: number, code: string, headers: Record<string, string> = {}) =>
	json(status, { error: { code, message: `${code} message`, request_id: `req_${status}` } }, headers);

function client(...answers: Array<Response | Error>) {
	const fake = fakeFetch(...answers);
	return { ...fake, virev: new Virev({ apiKey: 'kb_live_test', baseUrl: 'https://api.example/', fetch: fake.fetch }) };
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

describe('requests', () => {
	it('sends the subject and the parts to read as the query, with the key and the SDK version', async () => {
		const { virev, calls } = client(ok({ account: { username: 'instagram' } }));
		const answer = await virev.instagram.creator({ handle: 'instagram', include: 'account,email,ai' });
		expect(answer.data.account).toEqual({ username: 'instagram' });
		expect(calls[0].url).toBe('https://api.example/v2/instagram/creator?handle=instagram&include=account%2Cemail%2Cai');
		const headers = calls[0].init.headers as Record<string, string>;
		expect(headers.Authorization).toBe('Bearer kb_live_test');
		expect(headers['User-Agent']).toBe(`virev-js/${VERSION}`);
		expect(calls[0].init.method).toBe('GET');
	});

	it('names a snake_case platform in camelCase and keeps wire names in the query', async () => {
		const { virev, calls } = client(ok({ advertiser: null }));
		await virev.metaAds.advertiser({ name_or_page: 'Liquid Death', include: 'ads:20' });
		expect(calls[0].url).toBe('https://api.example/v2/meta_ads/advertiser?name_or_page=Liquid+Death&include=ads%3A20');
	});

	it('reads the key and base URL from the environment', async () => {
		vi.stubEnv('VIREV_API_KEY', 'kb_live_env');
		vi.stubEnv('VIREV_BASE_URL', 'https://staging.example');
		const fake = fakeFetch(ok({}));
		await new Virev({ fetch: fake.fetch }).request('GET', '/v1/account');
		expect(fake.calls[0].url).toBe('https://staging.example/v1/account');
		expect((fake.calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer kb_live_env');
	});

	it('refuses to start without a key', () => {
		vi.stubEnv('VIREV_API_KEY', '');
		expect(() => new Virev()).toThrow(/VIREV_API_KEY/);
	});

	it('sends a POST of the escape hatch as a JSON body', async () => {
		const { virev, calls } = client(ok({ id: 'x' }));
		await virev.request('POST', '/v1/contacts/find', { handle: 'nike', platform: 'instagram' });
		expect(calls[0].url).toBe('https://api.example/v1/contacts/find');
		expect(calls[0].init.body).toBe('{"handle":"nike","platform":"instagram"}');
	});

	it('returns a 202 answer whose lists became jobs as it is', async () => {
		const job = { id: 'job_1', status: 'queued', status_url: '/v1/jobs/job_1', results_url: '/v1/jobs/job_1/results' };
		const answer = {
			data: { posts: null },
			meta: { cost: '$0.0000', request_id: 'r' },
			jobs: [{ part: 'posts', ...job }],
		};
		const { virev, calls } = client(json(202, answer), json(200, { data: { batch_id: 'job_1' } }));
		expect(await virev.instagram.creator({ handle: 'instagram', include: 'posts:5000' })).toEqual(answer);
		await virev.jobs.get('job_1');
		expect(calls[1].url).toBe('https://api.example/v1/jobs/job_1');
	});
});

describe('errors and retries', () => {
	it('throws VirevError with the error envelope and does not retry a 400', async () => {
		const { virev, calls } = client(failure(400, 'invalid_request'));
		const err = await virev.instagram.creator({ handle: '' }).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(VirevError);
		expect(err).toMatchObject({
			status: 400,
			code: 'invalid_request',
			message: 'invalid_request message',
			request_id: 'req_400',
		});
		expect(calls).toHaveLength(1);
	});

	it('waits the Retry-After seconds of a 429 before the retry', async () => {
		vi.useFakeTimers();
		const { virev, calls } = client(failure(429, 'rate_limited', { 'retry-after': '3' }), ok({ account: {} }));
		const pending = virev.instagram.creator({ handle: 'instagram' });
		await vi.advanceTimersByTimeAsync(0);
		expect(calls).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(2999);
		expect(calls).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect((await pending).data).toEqual({ account: {} });
		expect(calls).toHaveLength(2);
	});

	it('retries a 503 and a connection error, then gives up after maxRetries', async () => {
		vi.useFakeTimers();
		const { virev, calls } = client(
			failure(503, 'billing_unavailable'),
			new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }),
			failure(503, 'billing_unavailable'),
		);
		const pending = virev.youtube.creator({ handle: '@mkbhd' }).catch((e: unknown) => e);
		await vi.runAllTimersAsync();
		expect(await pending).toMatchObject({ status: 503, code: 'billing_unavailable' });
		expect(calls).toHaveLength(3);
	});

	it('does not retry a connection that dropped after the request was sent', async () => {
		const dropped = new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
		const { virev, calls } = client(dropped, ok({ account: {} }));
		expect(await virev.instagram.creator({ handle: 'instagram' }).catch((e: unknown) => e)).toBe(dropped);
		expect(calls).toHaveLength(1);
	});

	it('maps a non-JSON error body to an http_<status> code', async () => {
		const fake = fakeFetch(new Response('<html>bad gateway</html>', { status: 502 }));
		const virev = new Virev({ apiKey: 'kb_live_test', maxRetries: 0, fetch: fake.fetch });
		const err = await virev.request('GET', '/v1/account').catch((e: unknown) => e);
		expect(err).toMatchObject({ status: 502, code: 'http_502', body: '<html>bad gateway</html>' });
	});
});

describe('items', () => {
	const read = (cursor: string | null, items: unknown[], key = 'posts') =>
		ok({ [key]: { items, next_cursor: cursor, has_more: cursor !== null } });

	it('yields each item of the list in include, one call after another on next_cursor, with the count kept', async () => {
		const { virev, calls } = client(read('c1', [1, 2], 'followers'), read(null, [3], 'followers'));
		const seen = [];
		for await (const item of virev.instagram.creatorItems({ handle: 'instagram', include: 'followers:500' }))
			seen.push(item);
		expect(seen).toEqual([1, 2, 3]);
		expect(calls.map((c) => new URL(c.url).searchParams.get('cursor'))).toEqual([null, 'c1']);
		expect(calls.every((c) => new URL(c.url).searchParams.get('include') === 'followers:500')).toBe(true);
		expect(calls.every((c) => !new URL(c.url).searchParams.has('max_pages'))).toBe(true);
	});

	it('stops when has_more is true but next_cursor is null, and when the caller breaks', async () => {
		const stalled = ok({ posts: { items: [2], next_cursor: null, has_more: true } });
		const first = client(read('c1', [1]), stalled, read('c3', [3]));
		const seen = [];
		for await (const item of first.virev.instagram.creatorItems({ handle: 'instagram', include: 'posts' }))
			seen.push(item);
		expect([seen, first.calls.length]).toEqual([[1, 2], 2]);
		const second = client(read('c1', [1, 2], 'ads'), read('c2', [3], 'ads'));
		for await (const item of second.virev.metaAds.advertiserItems({ name_or_page: '1', include: 'ads' }))
			if (item) break;
		expect(second.calls).toHaveLength(1);
	});

	it('throws when the list became a crawl job, because its count is past what one call answers', async () => {
		const jobbed = json(202, { data: { posts: null }, meta: {}, jobs: [{ part: 'posts', id: 'job_1' }] });
		const { virev } = client(jobbed);
		const items = virev.instagram.creatorItems({ handle: 'instagram', include: 'posts:5000' });
		await expect(items.next()).rejects.toThrow(/posts became crawl job job_1/);
	});
});

describe('generated code', () => {
	// Prettier formats the render in 3.6 s on a dev box, and one run under load passed vitest's 5 s default.
	it('equals a fresh generation from openapi.json', { timeout: 30_000 }, async () => {
		expect(readFileSync(new URL('../src/generated.ts', import.meta.url), 'utf8')).toBe(await fresh());
	});
});
