# Threads API for TypeScript and JavaScript

[All docs](README.md) · [API reference](https://api.virev.ai/docs) · [README](../README.md)

Install it with `npm install @virev/sdk` and set `VIREV_API_KEY` to your key from https://api.virev.ai/dashboard/keys.

```ts
import { Virev } from '@virev/sdk';

const client = new Virev(); // reads VIREV_API_KEY
```

## Endpoints

`client.request` calls each of these with the same key, retries and errors, and returns the JSON answer.

| Endpoint                            | What it reads   | Use it to                                   | Price                 |
| ----------------------------------- | --------------- | ------------------------------------------- | --------------------- |
| `GET /v2/raw/crawl/threads/profile` | Threads profile | Check a creator's Threads bio and followers | $0.90 per 1,000 calls |

```ts
const data = await client.request('GET', '/v2/raw/crawl/threads/profile', { handle: 'zuck' });
```
