# Contacts API for TypeScript and JavaScript

[All docs](README.md) · [API reference](https://api.virev.ai/docs) · [README](../README.md)

Emails, handles, websites and phones of a creator or brand, each with the page we found it on. Fast answers in about 2 s for $0.02, thorough in about 30 s for $0.05.

Install it with `npm install @virev/sdk` and set `VIREV_API_KEY` to your key from https://api.virev.ai/dashboard/keys.

```ts
import { Virev } from '@virev/sdk';

const client = new Virev(); // reads VIREV_API_KEY
```

## Endpoints

`client.request` calls each of these with the same key, retries and errors, and returns the JSON answer.

| Endpoint                          | What it reads            | Use it to                                        | Price                  |
| --------------------------------- | ------------------------ | ------------------------------------------------ | ---------------------- |
| `POST /v2/contacts/find/fast`     | Find contacts (fast)     | Get a creator or brand email in seconds          | $20.00 per 1,000 calls |
| `POST /v2/contacts/find/thorough` | Find contacts (thorough) | Find more emails by checking linked accounts too | $50.00 per 1,000 calls |

```ts
const data = await client.request('POST', '/v2/contacts/find/fast', {
	handles: [{ platform: 'instagram', handle: 'everydayoc' }],
	cached: 'auto',
});
```
