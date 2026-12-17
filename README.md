# @virev/sdk

The TypeScript client for the api.virev.ai v2 Social Data API. It has one namespace per network and one method per subject, such as `client.instagram.creator` and `client.instagram.post`, and it needs Node 18 or later, or any runtime with a global `fetch`. It has no runtime dependencies.

## Install

```sh
npm install @virev/sdk
```

The package ships ES modules with type declarations, built by `pnpm build` into `dist/`.

<!-- sdk-docs:start: scripts/repo/sdk-docs.mjs writes this block from openapi.json -->

## Platforms and endpoints

The API has 192 endpoints. The SDK has a typed method for 17 of them, and `client.request` calls the rest with the same key, retries and errors. Each page below lists one platform's endpoints with their prices.

### Networks

| Network                              | What you can read                                                                                                                                                                                                                                                         | Typed methods | Endpoints |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | --------- |
| [Instagram](docs/instagram.md)       | Creator, Post, Profile, Posts and reels, Story highlights, Post comments, Related accounts, Stories in a highlight, Profile from embed page, Location details and 16 more                                                                                                 | 2             | 27        |
| [Instagram DM](docs/instagram-dm.md) | Send outreach and Check conversation                                                                                                                                                                                                                                      | 0             | 2         |
| [TikTok](docs/tiktok.md)             | Creator, Video, Profile, Video transcript, Videos, Hashtag videos, Hashtag views and video count, Videos using a sound, Video search, Account search and 11 more                                                                                                          | 2             | 22        |
| [YouTube](docs/youtube.md)           | Channel, Video, Channel videos, Channel Shorts, Channel live streams, Channel playlists, Channel community posts, Community post, Playlist videos, Video search and 13 more                                                                                               | 2             | 25        |
| [Meta Ads](docs/meta-ads.md)         | Advertiser, Ad, Advertiser ads, Search ads, Advertiser suggestions, Search stored ads, Advertiser profile, Stored advertiser ads, Advertiser insights, Search advertisers and 1 more                                                                                      | 2             | 12        |
| [LinkedIn](docs/linkedin.md)         | Person, Company, Post, Job, Member profile, Company with posts and stats, Open job count, Company jobs, Job search, Ad and 12 more                                                                                                                                        | 4             | 25        |
| [Xiaohongshu](docs/xiaohongshu.md)   | Creator, Note, Explore feed, Stored note, Stored creator and Stored creator's notes                                                                                                                                                                                       | 2             | 8         |
| [TikTok Shop](docs/tiktok-shop.md)   | TikTok Shop product search, TikTok Shop shop search, TikTok Shop category tree, TikTok Shop product, TikTok Shop product videos, TikTok Shop product creators, TikTok Shop shop, TikTok Shop shop products, TikTok Shop shop creators, TikTok Shop shop videos and 2 more | 0             | 12        |
| [Facebook](docs/facebook.md)         | Page, Page photos, Page reels, Page events, Group posts, Post, Post comments, Comment replies, Video transcript, Event and 5 more                                                                                                                                         | 0             | 15        |
| [Douyin](docs/douyin.md)             | Profile, Posts, Video, Comments, Similar videos, Douyin stored profile, Douyin stored posts and Douyin stored comments                                                                                                                                                    | 0             | 8         |
| [X (Twitter)](docs/x-twitter.md)     | X (Twitter) tweet                                                                                                                                                                                                                                                         | 0             | 1         |
| [Threads](docs/threads.md)           | Threads profile                                                                                                                                                                                                                                                           | 0             | 1         |
| [Google Play](docs/google-play.md)   | Google Play app                                                                                                                                                                                                                                                           | 0             | 1         |
| [Google News](docs/google-news.md)   | Google News search                                                                                                                                                                                                                                                        | 0             | 1         |

### Tools

| Tool                                                     | What it does                                                                                   | Typed methods | Endpoints |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------- | --------- |
| [Web Search, Google and Bing](docs/web-search.md)        | Live Google and Bing organic results, in the DataForSEO response shape.                        | 0             | 3         |
| [Contacts, Find emails](docs/contacts.md)                | Emails, handles, websites and phones of a creator or brand, each with the page we found it on. | 0             | 2         |
| [Datasets](docs/datasets.md)                             | Buy a list of creators or posts as CSV, JSON or NDJSON.                                        | 0             | 6         |
| [Batch, Batch crawl API](docs/batch.md)                  | Run one call over a list of inputs as one job.                                                 | 0             | 10        |
| [Track](docs/track.md)                                   | Run a batch on a schedule and keep every run, so a follower count becomes a series.            | 0             | 7         |
| [Crawl, Scrape a URL](docs/crawl.md)                     | Scrape any URL with `POST /v2/raw/crawl/web-scraping-api`.                                     | 0             | 1         |
| [Crawl jobs, Job status and results](docs/crawl-jobs.md) | Check a job and download its results.                                                          | 3             | 3         |

## Typed methods

| Method                         | Endpoint                        | Use it to                                         | Parts                                                                               |
| ------------------------------ | ------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `client.instagram.creator()`   | `GET /v2/instagram/creator`     | Vet a creator's stats, posts and email            | account, posts, followers, following, email, ai, similar, tagged, highlights, about |
| `client.instagram.post()`      | `GET /v2/instagram/post`        | Check how one post performed and who engaged      | post, comments, likers                                                              |
| `client.tiktok.creator()`      | `GET /v2/tiktok/creator`        | Vet a creator's reach, videos and email           | account, posts, followers, following, email, playlists                              |
| `client.tiktok.post()`         | `GET /v2/tiktok/post`           | Check how one video performed and why             | post, comments, transcript, related                                                 |
| `client.youtube.creator()`     | `GET /v2/youtube/creator`       | Get a channel's videos, stats and contact email   | account, posts, shorts, lives, email, playlists                                     |
| `client.youtube.post()`        | `GET /v2/youtube/post`          | Check a video's comments, transcript and sponsors | post, comments, transcript, sponsors                                                |
| `client.metaAds.advertiser()`  | `GET /v2/meta_ads/advertiser`   | See every ad a brand runs on Meta                 | advertiser, ads                                                                     |
| `client.metaAds.ad()`          | `GET /v2/meta_ads/ad`           | Study one ad's copy, creative and countries       | ad                                                                                  |
| `client.linkedin.person()`     | `GET /v2/linkedin/person`       | Research a decision maker before you pitch        | profile                                                                             |
| `client.linkedin.company()`    | `GET /v2/linkedin/company`      | Research a company's posts, hiring and ads        | account, posts, jobs, job_count, ads                                                |
| `client.linkedin.post()`       | `GET /v2/linkedin/post`         | See who reacted to one post                       | post, author                                                                        |
| `client.linkedin.job()`        | `GET /v2/linkedin/job`          | Read one opening to spot buying signals           | job                                                                                 |
| `client.xiaohongshu.creator()` | `GET /v2/xiaohongshu/creator`   | Vet a Xiaohongshu creator's reach and notes       | account                                                                             |
| `client.xiaohongshu.note()`    | `GET /v2/xiaohongshu/note`      | Check how one note performed and who engaged      | note                                                                                |
| `client.jobs.get()`            | `GET /v1/jobs/{job_id}`         | Read a crawl job                                  |                                                                                     |
| `client.jobs.results()`        | `GET /v1/jobs/{job_id}/results` | Read a crawl job's results                        |                                                                                     |
| `client.jobs.cancel()`         | `POST /v1/jobs/{job_id}/cancel` | Stop a crawl job                                  |                                                                                     |

## Example notebooks

| Notebook                                                     | What it shows                             |
| ------------------------------------------------------------ | ----------------------------------------- |
| [examples/01_quickstart.ipynb](examples/01_quickstart.ipynb) | Get started with the Virev TypeScript SDK |

[docs/README.md](docs/README.md) is the map of these pages, and https://api.virev.ai/docs is the full API reference.

<!-- sdk-docs:end -->

## First call

The client reads `VIREV_API_KEY` and `VIREV_BASE_URL` from the environment when you pass no options. The base URL defaults to `https://api.virev.ai`.

```ts
import { Virev } from '@virev/sdk';

const client = new Virev({ apiKey: 'kb_live_...' });

const answer = await client.instagram.creator('romeestrijd', { account: true, posts: 20 });
console.log(answer.data.account?.followers, answer.data.posts?.items[0]?.caption);
console.log(answer.cost, answer.requestId);
```

Each network is a namespace and each subject a method, such as `client.instagram.creator` and `client.metaAds.advertiser`. The first argument is the subject: a handle, `@handle` or a profile link for a creator, and a link for a post. To pass the subject by another field, such as TikTok's `sec_uid`, put it in the options object instead: `client.tiktok.creator({ sec_uid: 'MS4wLjAB...', posts: 5 })`.

## Options

Each part of a subject is its own option. `true` reads the part, a list part takes a count (`posts: 200`), and a part with settings takes the word, such as `email: 'thorough'` or `account: 'post_count'`. With no part named, the call reads the subject's default parts. Your editor completes every part and option, and a wrong word, such as `email: 'deep'`, fails to compile.

```ts
await client.instagram.creator('@nike', {
	posts: 100,
	email: 'thorough',
	posts_since: new Date('2025-09-01'),
	files: ['thumbnail', 'video'],
	cached: 'live',
});
```

- `raw: true` or `raw: ['posts']` reads those parts as the platform sent them. Such a part answers the platform's own JSON object, and a list part answers a `Page` whose items are the network's own pages, typed `JsonObject`.
- `cached` takes `'live'`, `'auto'` or `'cache_only'` for the whole call, or an object such as `{ posts: 'live' }` for single parts.
- A `<part>_since` or `<part>_until` option takes a `Date` or an ISO 8601 string such as `'2025-09-01'`.
- Options keep the API's names, such as `posts_since`, `callback_url` and `name_or_page`.

The API's comma list still works: `client.instagram.creator({ handle: 'nike', include: 'account,posts:20' })` sends the same query as `client.instagram.creator('nike', { account: true, posts: 20 })`. Part options, `raw` or a per-part `cached` beside `include` throw a `TypeError` before any request, and so does any other argument the API would refuse, such as `posts: 0`.

## Answers

`answer.data` holds each part you asked for under its key, typed from the API's answer schemas. `answer.cost`, `answer.balance` and `answer.requestId` come from `answer.meta`. A part that failed is `null`, costs nothing and is named in `answer.errors`. The call still answers 200 and the client does not throw. A field the API adds after your SDK version stays in the object, so `JSON.stringify(answer)` gives the JSON the API sent.

## Lists

A list part, such as `answer.data.posts`, is a `Page` with `items`, `hasMore`, `nextCursor` and `nextPage()`, which reads the next items with the same call and returns `null` at the end. `for await` over a page yields every item from that page on, across as many calls as the list needs.

```ts
const answer = await client.instagram.creator('nike', { posts: 50 });
for await (const post of answer.data.posts ?? []) {
	console.log(post.id, post.caption);
	if (enough) break;
}
```

The `...Items` method of a subject takes one list part and yields each item, so `client.instagram.creatorItems('nike', { posts: 200 })` starts the same loop without the first answer. Neither has a limit of its own, and each call bills the items it reads, so stop the loop when you have what you need.

## Jobs

A count past the most one call answers runs that list as a crawl job. Its key in `data` is `null`, and `answer.jobs` names the job. When every part that answered became a job, the call answers 202, and the method returns that answer as it is. `nextPage()` and the `...Items` methods throw when the list they read became a job.

```ts
const answer = await client.instagram.creator('nike', { posts: 5000 });
for (const { id } of answer.jobs ?? []) {
	const job = await client.jobs.get(id);
	if (job.data.status === 'ready') console.log((await client.jobs.results(id)).data.results);
}
```

`client.jobs.cancel(id)` cancels a job.

## Errors

A non-2xx answer throws `VirevError` with `status`, `code`, `message`, `requestId` and the raw `body`. Each common status throws its own subclass: `BadRequestError` 400, `AuthenticationError` 401, `InsufficientBalanceError` 402, `PermissionDeniedError` 403, `NotFoundError` 404, `RateLimitError` 429 and `ServerError` for a 5xx.

```ts
import { InsufficientBalanceError, NotFoundError, VirevError } from '@virev/sdk';

try {
	await client.instagram.creator('no-such-account-here', { account: true });
} catch (err) {
	if (err instanceof NotFoundError) console.log('no such account');
	else if (err instanceof InsufficientBalanceError) console.log('top up at https://api.virev.ai/dashboard');
	else if (err instanceof VirevError) console.log(err.status, err.code, err.requestId);
	else throw err;
}
```

## Retries and timeouts

The API never bills a failed call, so the client retries a 429, 500, 502, 503 or 504 answer. It also retries a connection that failed before the request was sent, such as a refused connection or a DNS error. A connection that drops after the request was sent is not retried, because the server may have billed the read. It waits the `Retry-After` seconds of the answer, or 0.5 s, 1 s and so on with jitter when there is none. It retries twice by default; set `maxRetries` to change that. It does not retry any other 4xx answer.

The client sets no timeout, because an `email: 'thorough'` read can take about 30 s. Pass `timeout` in milliseconds to set one. A timed-out request is not retried, for the same reason.

## Other routes

`client.request(method, path, params)` calls any route, such as a `/v1` one, with the same key, retries and errors. GET sends `params` as the query, and POST sends them as a JSON body.

```ts
const profile = await client.request('GET', '/v1/instagram/profile', { q: 'instagram' });
```

## Development

`src/generated.ts` holds every type, part and option, and `scripts/generate.mjs` writes it from `openapi.json`, a trimmed copy of the API's OpenAPI document. Each subject's parts and their settings come from its `x-parts`, and the answer types from its answer schemas, so a new part, setting or field arrives by regenerating. `src/client.ts`, `src/query.ts` and `src/answer.ts` are the hand-written part.

1. To refresh the snapshot and the code, run `node scripts/generate.mjs` in this folder. It reads `VIREV_OPENAPI_URL`, which defaults to `https://api.virev.ai/openapi.json`.
2. To rebuild the code from the committed snapshot only, run `node scripts/generate.mjs --from-snapshot`.
3. To run the offline tests, run `npm install`, then `npx vitest run tests/client.test.ts tests/named-options.test.ts tests/answers.test.ts`. Each run writes `src/generated.ts` from the snapshot first.
4. To check the types, run `npm run check`, which writes `src/generated.ts` from the snapshot and runs `tsc`. `tests/types.check.ts` holds calls that must not compile, such as `email: 'deep'`.
5. The tables between the `sdk-docs` markers in this README and every page under `docs/` are written from the same `openapi.json` in Virev's main repository, so edit them there. The notebooks under `examples/` ran against api.virev.ai with their outputs kept.
6. To run the live test, set `VIREV_API_KEY` and `VIREV_BASE_URL` and run `npx vitest run tests/staging.test.ts`. It skips itself when either variable is missing, and it spends a few cents of the key's credit.

## Source

Each release copies this SDK here from Virev's main repository, where it is written, so a pull request here is overwritten by the next release. Open an [issue](https://github.com/sieu-n/virev-js/issues) for a bug or a change.
