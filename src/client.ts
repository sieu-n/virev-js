import {
	OPERATIONS,
	VERSION,
	type JobAnswer,
	type JobCancelled,
	type JobResults,
	type Platforms,
} from './generated.js';

export type Query = Record<string, string | number | boolean | null | undefined>;

export interface VirevOptions {
	/** A `kb_live_...` key. Defaults to the `VIREV_API_KEY` environment variable. */
	apiKey?: string;
	/** Defaults to the `VIREV_BASE_URL` environment variable, then `https://api.virev.ai`. */
	baseUrl?: string;
	/** Retries of a 429, 500, 502, 503 or 504 answer or a connection that failed before sending. Failed calls are never billed. */
	maxRetries?: number;
	/** Milliseconds before a request is aborted. No timeout by default, because a `contacts: 'thorough'` read takes about 30 s. */
	timeout?: number;
	fetch?: (input: string, init: RequestInit) => Promise<Response>;
}

export class VirevError extends Error {
	readonly status: number;
	readonly code: string;
	readonly request_id: string | null;
	readonly body: unknown;

	constructor(status: number, code: string, message: string, request_id: string | null, body: unknown) {
		super(message);
		this.name = 'VirevError';
		this.status = status;
		this.code = code;
		this.request_id = request_id;
		this.body = body;
	}
}

const RETRIED = new Set([429, 500, 502, 503, 504]);

const env = (name: string) =>
	(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env[name];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// measured: no data of ours; the v2 SDK contract takes OpenAI's SDK first wait of 0.5 s, doubled per retry.
const backoff = (attempt: number) => 500 * 2 ** attempt * (1 - Math.random() * 0.25);

// Errors where the request never reached the server, so it cannot have billed a read.
const NOT_SENT = new Set([
	'ECONNREFUSED',
	'ENOTFOUND',
	'EAI_AGAIN',
	'EHOSTUNREACH',
	'ENETUNREACH',
	'UND_ERR_CONNECT_TIMEOUT',
]);
const neverSent = (err: unknown) => NOT_SENT.has(String((err as { cause?: { code?: unknown } } | null)?.cause?.code));

function retryAfter(res: Response): number | null {
	const header = res.headers.get('retry-after');
	if (header === null) return null;
	const seconds = Number(header);
	if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
	const at = Date.parse(header);
	return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

async function toError(res: Response): Promise<VirevError> {
	const text = await res.text();
	let body: unknown = text;
	try {
		body = JSON.parse(text);
	} catch {}
	const error = (body as { error?: { code?: string; message?: string; request_id?: string } } | null)?.error;
	return new VirevError(
		res.status,
		error?.code ?? `http_${res.status}`,
		error?.message ?? (text || res.statusText),
		error?.request_id ?? null,
		body,
	);
}

type Listed = {
	data: Record<string, { items?: unknown[]; next_cursor?: string | null; has_more?: boolean } | null>;
	jobs?: { part: string; id: string }[];
};

export interface Virev extends Platforms {}

export class Virev {
	readonly baseUrl: string;
	readonly maxRetries: number;
	readonly timeout: number | undefined;
	readonly #apiKey: string;
	readonly #fetch: (input: string, init: RequestInit) => Promise<Response>;

	readonly jobs = {
		get: (jobId: string) => this.request<JobAnswer>('GET', `/v1/jobs/${encodeURIComponent(jobId)}`),
		results: (jobId: string, params: { cursor?: string } = {}) =>
			this.request<JobResults>('GET', `/v1/jobs/${encodeURIComponent(jobId)}/results`, params),
		cancel: (jobId: string) => this.request<JobCancelled>('POST', `/v1/jobs/${encodeURIComponent(jobId)}/cancel`),
	};

	constructor(options: VirevOptions = {}) {
		const apiKey = options.apiKey ?? env('VIREV_API_KEY');
		if (!apiKey) throw new Error('Pass apiKey or set VIREV_API_KEY.');
		this.#apiKey = apiKey;
		this.baseUrl = (options.baseUrl ?? env('VIREV_BASE_URL') ?? 'https://api.virev.ai').replace(/\/+$/, '');
		// measured: no data of ours; the v2 SDK contract takes 2, the default of Stripe's and OpenAI's SDKs.
		this.maxRetries = options.maxRetries ?? 2;
		this.timeout = options.timeout;
		this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
		for (const [namespace, operations] of Object.entries(OPERATIONS)) {
			const api: Record<string, unknown> = {};
			for (const [method, { path, lists }] of Object.entries(operations)) {
				api[method] = (params: Query) => this.request('GET', path, params);
				if (lists) api[`${method}Items`] = (params: Query) => this.#items(path, params);
			}
			Object.assign(this, { [namespace]: api });
		}
	}

	/** Calls any path, such as a /v1 route. GET and DELETE send `params` as the query, other methods as a JSON body. */
	async request<T = unknown>(method: string, path: string, params: Query = {}): Promise<T> {
		const inQuery = method === 'GET' || method === 'DELETE';
		const query = new URLSearchParams();
		if (inQuery)
			for (const [key, value] of Object.entries(params))
				if (value !== undefined && value !== null) query.set(key, String(value));
		const url = `${this.baseUrl}${path}${query.size ? `?${query}` : ''}`;
		const headers: Record<string, string> = {
			Authorization: `Bearer ${this.#apiKey}`,
			Accept: 'application/json',
			'User-Agent': `virev-js/${VERSION}`,
		};
		if (!inQuery) headers['Content-Type'] = 'application/json';
		for (let attempt = 0; ; attempt++) {
			let res: Response;
			try {
				res = await this.#fetch(url, {
					method,
					headers,
					body: inQuery ? undefined : JSON.stringify(params),
					signal: this.timeout === undefined ? undefined : AbortSignal.timeout(this.timeout),
				});
			} catch (err) {
				if (!neverSent(err) || attempt >= this.maxRetries) throw err;
				await sleep(backoff(attempt));
				continue;
			}
			if (res.ok) return (await res.json()) as T;
			if (!RETRIED.has(res.status) || attempt >= this.maxRetries) throw await toError(res);
			await res.body?.cancel();
			await sleep(retryAfter(res) ?? backoff(attempt));
		}
	}

	/** Each item of the one list `params.include` names, such as `posts` or `posts:200`, across calls on `next_cursor`. A
	 *  count past what one call answers makes the list a crawl job, whose items `jobs.results` reads, so it throws. */
	async *#items(path: string, params: Query): AsyncGenerator<unknown, void, undefined> {
		const key = String(params.include).split(':')[0];
		let cursor: string | undefined;
		for (;;) {
			const answer = await this.request<Listed>('GET', path, { ...params, cursor });
			const job = answer.jobs?.find((j) => j.part === key);
			if (job)
				throw new Error(
					`${key} became crawl job ${job.id}, because its count is past what one call answers; read it with jobs.results or ask for fewer.`,
				);
			const read = answer.data[key];
			yield* read?.items ?? [];
			if (!read?.has_more || !read.next_cursor) return;
			cursor = read.next_cursor;
		}
	}
}
