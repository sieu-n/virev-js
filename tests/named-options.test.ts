import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Virev } from '../src/index.ts';

type Part = { key: string; paged?: boolean; raw?: boolean; cached?: boolean; settings?: string[] };
type Operation = { 'x-parts': Part[]; 'x-subject': { fields: { name: string }[] }; parameters: { name: string }[] };

const spec = JSON.parse(readFileSync(new URL('../openapi.json', import.meta.url), 'utf8'));
const SUBJECTS: [string, Operation][] = Object.entries(spec.paths as Record<string, { get?: Operation }>)
	.filter(([, item]) => item.get?.['x-parts'])
	.map(([path, item]) => [path, item.get!]);
const EMPTY = { data: {}, meta: { cost: '$0', request_id: 'r', cached: false, parts: [] } };

function recording() {
	const urls: URL[] = [];
	const fetch = async (url: string) => {
		urls.push(new URL(url));
		return new Response(JSON.stringify(EMPTY), { status: 200 });
	};
	return { urls, client: new Virev({ apiKey: 'kb_live_test', baseUrl: 'https://api.test', fetch }) };
}

const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
type Method = (first: unknown, second?: unknown) => Promise<unknown>;
function methodOf(client: Virev, path: string): Method {
	const [, , platform, subject] = path.split('/');
	return (client as unknown as Record<string, Record<string, Method>>)[camel(platform)][camel(subject)];
}
const params = (url: URL) => Object.fromEntries(url.searchParams);

/** Every part of every subject, each way it can be set, with the include string that means the same. */
function cases(): [string, Record<string, unknown>, string][] {
	const out: [string, Record<string, unknown>, string][] = [];
	for (const [path, op] of SUBJECTS) {
		for (const { key, paged, raw, cached, settings } of op['x-parts']) {
			out.push([path, { [key]: true }, key]);
			if (paged) out.push([path, { [key]: 7 }, `${key}:7`]);
			for (const setting of settings ?? []) out.push([path, { [key]: setting }, `${key}:${setting}`]);
			if (raw) out.push([path, { [key]: true, raw: [key] }, `${key}:raw`]);
			if (cached) out.push([path, { [key]: true, cached: { [key]: 'live' } }, `${key}@live`]);
		}
		const keys = op['x-parts'].map((p) => p.key);
		out.push([path, Object.fromEntries([...keys].reverse().map((k) => [k, true])), keys.join(',')]);
	}
	return out;
}

describe('named options', () => {
	it.each(cases())('%s %j sends include=%s', async (path, options, include) => {
		const { client, urls } = recording();
		const field = SUBJECTS.find(([p]) => p === path)![1]['x-subject'].fields[0].name;
		await methodOf(client, path)('x', options);
		await methodOf(client, path)({ [field]: 'x', include });
		expect(params(urls[0])).toEqual({ [field]: 'x', include });
		expect(params(urls[1])).toEqual(params(urls[0]));
	});

	it("sends the owner's cell in both forms as one query (#1128 p886)", async () => {
		const { client, urls } = recording();
		await client.instagram.creator('romeestrijd', { account: true, posts: 20 });
		await client.instagram.creator({ handle: 'romeestrijd', include: 'account,posts:20' });
		expect(urls[0].href).toBe(urls[1].href);
		expect(params(urls[0])).toEqual({ handle: 'romeestrijd', include: 'account,posts:20' });
	});

	it('reads the default parts with no part named', async () => {
		const { client, urls } = recording();
		await client.instagram.creator('@nike');
		expect(params(urls[0])).toEqual({ handle: '@nike' });
	});

	it('sends a link or another subject field by its own name', async () => {
		const { client, urls } = recording();
		await client.instagram.creator({ url: 'https://www.instagram.com/nike/' });
		await client.tiktok.creator({ sec_uid: 'MS4wLjAB', posts: 5 });
		await client.instagram.creator('https://www.instagram.com/nike/', { account: true });
		expect(params(urls[0])).toEqual({ url: 'https://www.instagram.com/nike/' });
		expect(params(urls[1])).toEqual({ sec_uid: 'MS4wLjAB', include: 'posts:5' });
		expect(params(urls[2])).toEqual({ handle: 'https://www.instagram.com/nike/', include: 'account' });
	});

	it('writes a setting, raw and a per-part cached into one entry', async () => {
		const { client, urls } = recording();
		await client.instagram.creator('nike', { posts: 50, email: 'thorough', raw: ['posts'], cached: { email: 'live' } });
		await client.instagram.creator('nike', { posts: 50, raw: ['posts'], cached: { posts: 'live' } });
		expect(urls[0].searchParams.get('include')).toBe('posts:50:raw,email:thorough@live');
		expect(urls[1].searchParams.get('include')).toBe('posts:50:raw@live');
	});

	it('reads every named part that has a raw form with raw: true, and the default parts with no part named', async () => {
		const { client, urls } = recording();
		await client.instagram.creator('nike', { account: true, email: true, raw: true });
		await client.instagram.creator('nike', { raw: true });
		expect(urls[0].searchParams.get('include')).toBe('account:raw,email');
		expect(urls[1].searchParams.get('include')).toBe('account:raw,posts:raw');
	});

	it('sends a Date as its ISO moment, a list of files as a comma list and a call-level cached as it is', async () => {
		const { client, urls } = recording();
		await client.instagram.creator('nike', {
			posts: 100,
			posts_since: '2025-09-01',
			posts_until: new Date(Date.UTC(2025, 8, 30, 3)),
			files: ['thumbnail', 'video'],
			cached: 'live',
		});
		await client.instagram.creator('nike', { posts: true, files: 'thumbnail' });
		expect(params(urls[0])).toEqual({
			handle: 'nike',
			include: 'posts:100',
			cached: 'live',
			files: 'thumbnail,video',
			posts_since: '2025-09-01',
			posts_until: '2025-09-30T03:00:00.000Z',
		});
		expect(urls[1].searchParams.get('files')).toBe('thumbnail');
	});

	it.each([
		[{ include: 'account', posts: 20 }, TypeError, 'not both'],
		[{ include: 'account', raw: ['posts'] }, TypeError, 'not both'],
		[{ include: 'account', cached: { posts: 'live' } }, TypeError, 'not both'],
		[{ posts: 0 }, RangeError, '1 or more'],
		[{ posts: 2.5 }, TypeError, 'a count'],
		[{ posts: '20' }, TypeError, 'a count'],
		[{ email: 'deep' }, RangeError, "'fast' or 'thorough'"],
		[{ ai: 3 }, TypeError, 'takes true'],
		[{ email: true, raw: ['email'] }, RangeError, 'no raw form'],
		[{ ai: true, cached: { ai: 'live' } }, RangeError, 'own saved answer'],
		[{ cached: 'fresh' }, RangeError, 'live, auto, cache_only'],
		[{ posts: false }, RangeError, 'every part option is false'],
		[{ raw: 'posts' }, TypeError, 'list of parts'],
		[{ post: 20 }, TypeError, 'takes no option "post"'],
		[{ url: 'https://www.instagram.com/nike/' }, TypeError, 'not handle and url'],
		[{ posts_until: new Date('nope') }, RangeError, 'invalid Date'],
	])('throws before any request on %j', async (options, error, words) => {
		const { client, urls } = recording();
		const call = (client.instagram.creator as unknown as Method)('nike', options);
		await expect(call).rejects.toThrow(error);
		await expect(call).rejects.toThrow(words);
		expect(urls).toHaveLength(0);
	});

	it('throws when a subject has no raw form, or no subject field is given', async () => {
		const { client, urls } = recording();
		await expect((client.linkedin.company as unknown as Method)('virev', { raw: true })).rejects.toThrow(
			'no part with a raw form',
		);
		await expect((client.instagram.creator as unknown as Method)({ posts: 20 })).rejects.toThrow('needs handle or url');
		await expect((client.instagram.creator as unknown as Method)(42)).rejects.toThrow(
			"such as client.instagram.creator('nike'",
		);
		expect(urls).toHaveLength(0);
	});

	it('gives every subject a method that takes each of its parts and options', async () => {
		for (const [path, op] of SUBJECTS) {
			const { client, urls } = recording();
			const options: Record<string, unknown> = Object.fromEntries(op['x-parts'].map((p) => [p.key, true]));
			for (const { name } of op.parameters)
				if (
					!['include', 'cached', 'files', 'cursor'].includes(name) &&
					!op['x-subject'].fields.some((f) => f.name === name)
				)
					options[name] = name.endsWith('_since')
						? '2025-01-01'
						: name.endsWith('_until')
							? '2025-02-01'
							: 'https://example.com/hook';
			await methodOf(client, path)('x', options);
			const sent = new Set(urls[0].searchParams.keys());
			expect([...sent].sort(), path).toEqual(
				[
					op['x-subject'].fields[0].name,
					'include',
					...Object.keys(options).filter((k) => !op['x-parts'].some((p) => p.key === k)),
				].sort(),
			);
		}
	});
});
