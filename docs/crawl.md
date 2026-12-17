# Crawl API for TypeScript and JavaScript

[All docs](README.md) · [API reference](https://api.virev.ai/docs) · [README](../README.md)

Scrape any URL with `POST /v2/raw/crawl/web-scraping-api`. From $0.10 per 1,000 calls.

Install it with `npm install @virev/sdk` and set `VIREV_API_KEY` to your key from https://api.virev.ai/dashboard/keys.

```ts
import { Virev } from '@virev/sdk';

const client = new Virev(); // reads VIREV_API_KEY
```

## Endpoints

`client.request` calls each of these with the same key, retries and errors, and returns the JSON answer.

| Endpoint                              | What it reads         | Use it to                                      | Price                 |
| ------------------------------------- | --------------------- | ---------------------------------------------- | --------------------- |
| `POST /v2/raw/crawl/web-scraping-api` | Scrape any public URL | Pull prices, contacts or text from any website | $0.50 per 1,000 calls |

```ts
const data = await client.request('POST', '/v2/raw/crawl/web-scraping-api', {
	url: 'https://www.apple.com/',
	extract: { title: 'title' },
});
```
