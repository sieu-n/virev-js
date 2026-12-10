# @virev/sdk

The TypeScript client for the api.virev.ai v2 Social Data API. It has one namespace per network and one method per subject, such as `client.instagram.creator` and `client.instagram.post`, and it needs Node 18 or later, or any runtime with a global `fetch`. It has no runtime dependencies.

## Install

```sh
npm install @virev/sdk
```

The package ships ES modules with type declarations, built by `pnpm build` into `dist/`.

## First call

The client reads `VIREV_API_KEY` and `VIREV_BASE_URL` from the environment when you pass no options. The base URL defaults to `https://api.virev.ai`.

```ts
import { Virev } from '@virev/sdk';

const client = new Virev({ apiKey: 'kb_live_...' });

const answer = await client.instagram.creator({ handle: 'nike', include: 'account,posts,email' });
console.log(answer.data.account, answer.data.posts, answer.data.email);
console.log(answer.meta.cost, answer.meta.balance);
```

Query parameters keep their names from the API, such as `include`, `max_age` and `posts_since`. Namespaces and methods are camelCase, so `/v2/meta_ads/advertiser` is `client.metaAds.advertiser({ name_or_page: 'Liquid Death' })`.

`include` is a comma list of the parts to read, and each part answers under its own key in `data`. The bill is the sum of the parts that answered. A failed part comes back as `null` under its key, costs nothing, and `answer.errors` names it. The call still answers 200 and the client does not throw.

## Lists

A list part, such as `posts` or `followers`, answers `{ items, next_cursor, has_more }`. It takes a count of items in `include`, such as `posts:200`, and reads its default count without one. The `...Items` method of a subject takes one list part in `include`, yields each item, and calls again on that part's `next_cursor` until `has_more` is false.

```ts
for await (const post of client.instagram.creatorItems({ handle: 'nike', include: 'posts:200' })) {
	console.log(post.id);
	if (enough) break;
}
```

The iterator has no limit of its own, so stop the loop when you have what you need. To read on by hand, pass the previous `next_cursor` as `cursor` to `client.instagram.creator` with that one part in `include`.

## Jobs

A count past the most one call answers runs that list as a crawl job. Its key in `data` is `null`, and `answer.jobs` names the job. When every part that answered became a job, the call answers 202, and the method returns that answer as it is.

```ts
const answer = await client.instagram.creator({ handle: 'nike', include: 'posts:5000' });
for (const { id } of answer.jobs ?? []) {
	const job = await client.jobs.get(id);
	if (job.data.status === 'ready') console.log((await client.jobs.results(id)).data.results);
}
```

`client.jobs.cancel(id)` cancels a job.

## Errors

A non-2xx answer throws `VirevError` with `status`, `code`, `message`, `request_id` and the raw `body`.

```ts
import { VirevError } from '@virev/sdk';

try {
	await client.instagram.creator({ handle: 'no-such-account-here' });
} catch (err) {
	if (err instanceof VirevError) console.log(err.status, err.code, err.request_id);
	else throw err;
}
```

## Retries and timeouts

The API never bills a failed call, so the client retries a 429, 500, 502, 503 or 504 answer. It also retries a connection that failed before the request was sent, such as a refused connection or a DNS error. A connection that drops after the request was sent is not retried, because the server may have billed the read. It waits the `Retry-After` seconds of the answer, or 0.5 s, 1 s and so on with jitter when there is none. It retries twice by default; set `maxRetries` to change that. It does not retry any other 4xx answer.

The client sets no timeout, because a read with `ai` in `include` can take about 30 s. Pass `timeout` in milliseconds to set one. A timed-out request is not retried, for the same reason.

## Other routes

`client.request(method, path, params)` calls any route, such as a `/v1` one, with the same key, retries and errors. GET sends `params` as the query, and POST sends them as a JSON body.

```ts
const profile = await client.request('GET', '/v1/instagram/profile', { q: 'instagram' });
```

## Development

`src/generated.ts` holds every type and endpoint, and `scripts/generate.mjs` writes it from `openapi.json`, a trimmed copy of the API's OpenAPI document. `src/client.ts` is the hand-written part.

1. To refresh the snapshot and the code, run `node scripts/generate.mjs` in this folder. It reads `VIREV_OPENAPI_URL`, which defaults to `https://staging-api.virev.ai/openapi.json`.
2. To rebuild the code from the committed snapshot only, run `node scripts/generate.mjs --from-snapshot`.
3. To run the offline tests, run `npm install`, then `npx vitest run tests/client.test.ts`. One of them fails when `src/generated.ts` differs from a fresh generation.
4. To run the live test, set `VIREV_API_KEY` and `VIREV_BASE_URL` and run `npx vitest run tests/staging.test.ts`. It skips itself when either variable is missing, and it spends a few cents of the key's credit.

## Source

Each release copies this SDK here from Virev's main repository, where it is written, so a pull request here is overwritten by the next release. Open an [issue](https://github.com/sieu-n/virev-js/issues) for a bug or a change.
