import { Answer, Page, type JsonObject, type RawListJson, type ReadOn } from './answer.js';
import { SUBJECTS, VERSION, type JobAnswer, type JobCancelled, type JobResults, type Platforms } from './generated.js';
import { buildQuery, includeParts, type SubjectSpec } from './query.js';

export type Query = Record<string, string | number | boolean | null | undefined>;

export interface VirevOptions {
	/** A `kb_live_...` key. Defaults to the `VIREV_API_KEY` environment variable. */
	apiKey?: string;
	/** Defaults to the `VIREV_BASE_URL` environment variable, then `https://api.virev.ai`. */
	baseUrl?: string;
	/** Retries of a 429, 500, 502, 503 or 504 answer or a connection that failed before sending. Failed calls are never billed. */
	maxRetries?: number;
	/** Milliseconds before a request is aborted. No timeout by default, because an `email: 'thorough'` read takes about 30 s. */
	timeout?: number;
	fetch?: (input: string, init: RequestInit) => Promise<Response>;
}

/** An answer with a non-2xx status, with the API's `code`, the `status` and the `requestId` to quote to support. Each
 *  common status throws its own subclass, such as {@link NotFoundError} for a 404. */
export class VirevError extends Error {
	readonly status: number;
	readonly code: string;
	readonly request_id: string | null;
	readonly body: unknown;

	constructor(status: number, code: string, message: string, request_id: string | null, body: unknown) {
		super(message);
		this.name = new.target.name;
		this.status = status;
		this.code = code;
		this.request_id = request_id;
		this.body = body;
	}

	get requestId(): string | null {
		return this.request_id;
	}
}

/** 400: the API refused the arguments. */
export class BadRequestError extends VirevError {}
/** 401: the key is missing, wrong or revoked. */
export class AuthenticationError extends VirevError {}
/** 402: the balance does not cover the call. */
export class InsufficientBalanceError extends VirevError {}
/** 403: the key may not call this route. */
export class PermissionDeniedError extends VirevError {}
/** 404: no such account, post or route. */
export class NotFoundError extends VirevError {}
/** 429: too many calls; the client already waited and retried `maxRetries` times. */
export class RateLimitError extends VirevError {}
/** 5xx: the API failed; the call was not billed. */
export class ServerError extends VirevError {}

// The error class of each HTTP status that has its own, by the status the API answers.
const ERRORS = new Map<number, typeof VirevError>([
	[400, BadRequestError],
	[401, AuthenticationError],
	[402, InsufficientBalanceError],
	[403, PermissionDeniedError],
	[404, NotFoundError],
	[429, RateLimitError], // measured: no limit of ours; 429 is the HTTP status the API answers a key that called too often
]);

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
	const Kind = ERRORS.get(res.status) ?? (res.status >= 500 ? ServerError : VirevError);
	return new Kind(
		res.status,
		error?.code ?? `http_${res.status}`,
		error?.message ?? (text || res.statusText),
		error?.request_id ?? null,
		body,
	);
}

/** The JSON of a subject answer, as far as the client reads it. */
type AnswerJson = {
	data?: Record<string, unknown> | null;
	meta?: unknown;
	jobs?: { part: string; id: string }[];
};

/** Throws when the answer ran list part `key` as a crawl job, whose items `jobs.results` reads. */
function throwIfJob(answer: unknown, key: string) {
	const job = (answer as AnswerJson).jobs?.find((j) => j.part === key);
	if (job)
		throw new Error(
			`${key} became crawl job ${job.id}, because its count is past what one call answers; read it with jobs.results or ask for fewer.`,
		);
}

type ListJson = { items: unknown[]; next_cursor?: string | null; has_more?: boolean };
const isList = (value: unknown): value is ListJson => Array.isArray((value as ListJson | null)?.items);
const isRawList = (value: unknown): value is RawListJson => Array.isArray((value as RawListJson | null)?.pages);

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
		for (const [namespace, subjects] of Object.entries(SUBJECTS)) {
			const api: Record<string, unknown> = {};
			for (const [method, spec] of Object.entries(subjects) as [string, SubjectSpec][]) {
				const name = `${namespace}.${method}`;
				api[method] = async (first: unknown, second?: unknown) =>
					this.#call(spec, buildQuery(spec, `client.${name}`, first, second));
				if (spec.parts.some((p) => p.paged))
					api[`${method}Items`] = (first: unknown, second?: unknown) =>
						this.#items(spec, `client.${name}Items`, first, second);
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

	/** One subject call, its answer with each list part in `data` a Page that reads on with the same call. */
	async #call(spec: SubjectSpec, query: Record<string, string>): Promise<Answer<Record<string, unknown>>> {
		const json = await this.request<AnswerJson>('GET', spec.path, query);
		const entries = includeParts(query.include ?? spec.defaults.join(','));
		const data: Record<string, unknown> = { ...json.data };
		for (const { key, paged } of spec.parts) {
			const value = data[key];
			if (!paged) continue;
			const entry = entries.find((e) => e.key === key)?.entry ?? key;
			const readOn = (cursor: string) => this.#readOn(spec, query, key, entry, cursor);
			// A list read with `raw` answers the network's own pages, and its Page holds those pages as items.
			if (isList(value)) data[key] = new Page(value, readOn);
			else if (isRawList(value)) data[key] = Page.raw(value, readOn as ReadOn<JsonObject>);
		}
		return new Answer(json, data);
	}

	/** The next page of one list part: the same call with only that part's own `include` entry and range, and the cursor. */
	async #readOn(
		spec: SubjectSpec,
		query: Record<string, string>,
		key: string,
		entry: string,
		cursor: string,
	): Promise<Page<unknown>> {
		const next: Record<string, string> = {};
		for (const [name, value] of Object.entries(query)) {
			const range = /^(.+)_(since|until)$/.exec(name);
			if (name !== 'include' && name !== 'cursor' && (!range || range[1] === key)) next[name] = value;
		}
		const answer = await this.#call(spec, { ...next, include: entry, cursor });
		throwIfJob(answer, key);
		const page = answer.data[key];
		if (!(page instanceof Page)) throw new Error(`${spec.path} answered no ${key} list for cursor ${cursor}`);
		return page;
	}

	/** Each item of the one list part the query names, such as `posts` or `posts:200`, across calls on its cursor. A
	 *  count past what one call answers makes the list a crawl job, whose items `jobs.results` reads, so it throws. */
	async *#items(
		spec: SubjectSpec,
		method: string,
		first: unknown,
		second: unknown,
	): AsyncGenerator<unknown, void, undefined> {
		const query = buildQuery(spec, method, first, second);
		const named = includeParts(query.include ?? '');
		const lists = spec.parts.filter((p) => p.paged).map((p) => p.key);
		if (named.length !== 1 || !lists.includes(named[0].key))
			throw new TypeError(`${method} reads one list part, one of ${lists.join(', ')}, such as { ${lists[0]}: 200 }`);
		const { key } = named[0];
		const answer = await this.#call(spec, query);
		throwIfJob(answer, key);
		const page = answer.data[key];
		if (page instanceof Page) yield* page;
	}
}
