# Crawl jobs API for TypeScript and JavaScript

[All docs](README.md) · [API reference](https://api.virev.ai/docs) · [README](../README.md)

Check a job and download its results. Checking and repeat downloads are free.

Install it with `npm install @virev/sdk` and set `VIREV_API_KEY` to your key from https://api.virev.ai/dashboard/keys.

```ts
import { Virev } from '@virev/sdk';

const client = new Virev(); // reads VIREV_API_KEY
```

## Typed methods

A list part past what one call answers runs as a crawl job. These three methods read and stop it.

| Method                             | Endpoint                        | What it does                        |
| ---------------------------------- | ------------------------------- | ----------------------------------- |
| `await client.jobs.get(jobId)`     | `GET /v1/jobs/{job_id}`         | Reads the job status.               |
| `await client.jobs.results(jobId)` | `GET /v1/jobs/{job_id}/results` | Reads the job results page by page. |
| `await client.jobs.cancel(jobId)`  | `POST /v1/jobs/{job_id}/cancel` | Stops the job.                      |
