import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Page, Virev } from '../src/index.ts';

const live = Boolean(process.env.VIREV_API_KEY && process.env.VIREV_BASE_URL);
const spec = JSON.parse(readFileSync(new URL('../openapi.json', import.meta.url), 'utf8'));
const example = (path: string) => spec.paths[path].get['x-example-query'];

describe.skipIf(!live)('staging', () => {
	const virev = live ? new Virev() : (null as unknown as Virev);

	it('reads an Instagram creator account with the part named as an option', { timeout: 120_000 }, async () => {
		const answer = await virev.instagram.creator('instagram', { account: true });
		expect(answer.data.account?.username).toBe('instagram');
		expect(answer.cost).toMatch(/^\$/);
		expect(answer.requestId).toMatch(/^req_/);
	});

	it('reads a YouTube creator with its docs example subject and the include string', { timeout: 120_000 }, async () => {
		const answer = await virev.youtube.creator({ ...example('/v2/youtube/creator'), include: 'account' });
		expect(answer.data.account).toBeTruthy();
		expect(answer.meta.cost).toMatch(/^\$/);
	});

	it('reads Instagram creator posts across two calls on the cursor', { timeout: 240_000 }, async () => {
		const answer = await virev.instagram.creator('instagram', { posts: 12 });
		const first = answer.data.posts;
		expect(first).toBeInstanceOf(Page);
		const second = await first!.nextPage();
		expect(second?.items.length).toBeGreaterThan(0);
		const ids = new Set<unknown>();
		// 12 posts a call, one Instagram read, so the 13th post comes from the second call.
		for await (const post of virev.instagram.creatorItems('instagram', { posts: 12 })) {
			ids.add(post.id);
			if (ids.size === 13) break;
		}
		expect(ids.size).toBe(13);
	});
});
