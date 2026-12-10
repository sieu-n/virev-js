import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Virev } from '../src/index.ts';

const live = Boolean(process.env.VIREV_API_KEY && process.env.VIREV_BASE_URL);
const spec = JSON.parse(readFileSync(new URL('../openapi.json', import.meta.url), 'utf8'));
const example = (path: string) => spec.paths[path].get['x-example-query'];

describe.skipIf(!live)('staging', () => {
	const virev = live ? new Virev() : (null as unknown as Virev);

	it('reads an Instagram creator account', { timeout: 120_000 }, async () => {
		const answer = await virev.instagram.creator({ handle: 'instagram', include: 'account' });
		expect(answer.data.account).toBeTruthy();
		expect(answer.meta.cost).toMatch(/^\$/);
	});

	it('reads a YouTube creator with its docs example subject', { timeout: 120_000 }, async () => {
		const answer = await virev.youtube.creator({ ...example('/v2/youtube/creator'), include: 'account' });
		expect(answer.data.account).toBeTruthy();
		expect(answer.meta.cost).toMatch(/^\$/);
	});

	it('reads Instagram creator posts across two calls on next_cursor', { timeout: 240_000 }, async () => {
		const ids = new Set<unknown>();
		// 12 posts a call, one Instagram read, so the 13th post comes from the second call.
		for await (const post of virev.instagram.creatorItems({ handle: 'instagram', include: 'posts:12' })) {
			ids.add((post as { id?: unknown }).id);
			if (ids.size === 13) break;
		}
		expect(ids.size).toBe(13);
	});
});
