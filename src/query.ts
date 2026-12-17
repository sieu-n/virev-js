/** How a subject method's arguments become the API's query: the parts as one `include` comma list, each entry written
 *  `<part>[:<setting>][:raw][@<cached>]` (apps/api-portal call.ts parseIncluded), and the other options as they are. */

import { CACHED } from './generated.js';

const CACHED_WORDS: readonly string[] = CACHED;

/** One part a subject can include, as the OpenAPI document's `x-parts` lists it. */
export interface PartSpec {
	readonly key: string;
	readonly paged?: boolean;
	readonly raw?: boolean;
	readonly cached?: boolean;
	readonly settings?: readonly string[];
}

/** One `/v2/<platform>/<subject>` endpoint: its path, the fields it takes its subject by, its parts and other options. */
export interface SubjectSpec {
	readonly path: string;
	readonly fields: readonly string[];
	readonly parts: readonly PartSpec[];
	readonly options: readonly string[];
	readonly defaults: readonly string[];
}

type Options = Record<string, unknown>;

const isOptions = (value: unknown): value is Options =>
	typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);

/** The query string of one call, `method` as `client.instagram.creator` for the messages. Throws a TypeError or a
 *  RangeError, before any request, on arguments the API would refuse with a 400 that this SDK can see. */
export function buildQuery(spec: SubjectSpec, method: string, first: unknown, second: unknown): Record<string, string> {
	const [field] = spec.fields;
	let options: Options;
	const query: Record<string, string> = {};
	if (typeof first === 'string') {
		if (second !== undefined && !isOptions(second))
			throw new TypeError(`${method} takes an options object second, such as { posts: 20 }`);
		options = second ?? {};
		query[field] = first;
	} else if (isOptions(first) && second === undefined) options = first;
	else throw new TypeError(`${method} takes the ${field} first, such as ${method}('nike', { posts: 20 })`);

	for (const name of spec.fields) {
		const value = options[name];
		if (value === undefined || value === null) continue;
		if (typeof value !== 'string') throw new TypeError(`${name} takes a string, not ${describe(value)}`);
		const given = Object.keys(query);
		if (given.length) throw new TypeError(`pass one of ${spec.fields.join(', ')}, not ${given[0]} and ${name}`);
		query[name] = value;
	}
	if (!Object.keys(query).length) throw new TypeError(`${method} needs ${spec.fields.join(' or ')}`);

	const keys = spec.parts.map((p) => p.key);
	const known = new Set([...spec.fields, ...keys, ...spec.options, 'include', 'raw', 'cached']);
	for (const name of Object.keys(options))
		if (!known.has(name))
			throw new TypeError(
				`${method} takes no option ${JSON.stringify(name)}; its parts are ${keys.join(', ')} and its options ${[...spec.options, 'raw', 'include'].join(', ')}`,
			);

	const { include, raw, cached } = options;
	const perPart = isOptions(cached) ? cached : null;
	const set = keys.filter((k) => options[k] !== undefined && options[k] !== null);
	const named = set.filter((k) => options[k] !== false);
	const rawGiven = raw !== undefined && raw !== null && raw !== false;
	if (include !== undefined && include !== null) {
		if (set.length || rawGiven || perPart)
			throw new TypeError(
				'pass the parts as options, such as { posts: 20 }, or as include, not both; raw and a per-part cached go into include too, so write them there',
			);
		if (typeof include !== 'string') throw new TypeError(`include takes a string such as 'account,posts:20'`);
		query.include = include;
	} else if (named.length || rawGiven || perPart) {
		query.include = includeEntries(spec, options, named, rawGiven ? raw : undefined, perPart);
	} else if (set.length) {
		throw new RangeError('every part option is false, so the call would read nothing; set one to true');
	}

	if (typeof cached === 'string') {
		if (!CACHED_WORDS.includes(cached))
			throw new RangeError(`cached takes ${CACHED.join(', ')}, not ${JSON.stringify(cached)}`);
		query.cached = cached;
	} else if (cached !== undefined && cached !== null && !perPart)
		throw new TypeError(
			`cached takes a string such as 'live', or an object of part to string such as { posts: 'live' }`,
		);

	for (const name of spec.options) {
		const value = options[name];
		if (name === 'cached' || value === undefined || value === null) continue;
		query[name] = wire(name, value);
	}
	return query;
}

/** The `include` comma list of the parts named as options, in `raw` or in a per-part `cached`, in the subject's own part
 *  order, or of its default parts when only `raw: true` is given. */
function includeEntries(
	spec: SubjectSpec,
	options: Options,
	named: readonly string[],
	raw: unknown,
	cached: Options | null,
): string {
	if (raw !== undefined && !spec.parts.some((p) => p.raw))
		throw new TypeError(`${spec.path} has no part with a raw form`);
	if (raw !== undefined && raw !== true && !Array.isArray(raw))
		throw new TypeError(`raw takes true or a list of parts, such as raw: ['posts']`);
	const rawList: unknown[] = Array.isArray(raw) ? raw : [];
	const listed = new Set<unknown>([...named, ...rawList, ...Object.keys(cached ?? {})]);
	const order = spec.parts.map((p) => p.key);
	for (const key of listed)
		if (typeof key !== 'string' || !order.includes(key))
			throw new RangeError(`${spec.path} has no part ${JSON.stringify(key)}; its parts are ${order.join(', ')}`);
	const keys = listed.size ? order.filter((k) => listed.has(k)) : spec.defaults;
	const rawKeys = raw === true ? keys.filter((k) => part(spec, k).raw) : rawList;
	return keys
		.map((key) => {
			const p = part(spec, key);
			let entry = key + setting(p, options[key] ?? true);
			if (rawKeys.includes(key)) {
				if (!p.raw) throw new RangeError(`${key} has no raw form, so leave it out of raw`);
				entry += ':raw';
			}
			const age = cached?.[key];
			if (age !== undefined && age !== null) {
				if (typeof age !== 'string' || !CACHED_WORDS.includes(age))
					throw new RangeError(`cached.${key} takes ${CACHED.join(', ')}, not ${describe(age)}`);
				if (!p.cached) throw new RangeError(`${key} keeps its own saved answer, so it takes no cached setting`);
				entry += `@${age}`;
			}
			return entry;
		})
		.join(',');
}

function part(spec: SubjectSpec, key: string): PartSpec {
	const found = spec.parts.find((p) => p.key === key);
	if (!found) throw new RangeError(`${spec.path} has no part ${JSON.stringify(key)}`);
	return found;
}

function setting(part: PartSpec, value: unknown): string {
	if (value === true) return '';
	if (part.paged) {
		if (typeof value === 'number' && Number.isInteger(value)) {
			if (value < 1) throw new RangeError(`${part.key} takes a count of 1 or more, or true for its default count`);
			return `:${value}`;
		}
		throw new TypeError(`${part.key} takes true or a count such as { ${part.key}: 50 }, not ${describe(value)}`);
	}
	if (part.settings?.length) {
		if (typeof value === 'string' && part.settings.includes(value)) return `:${value}`;
		const words = part.settings.map((s) => `'${s}'`).join(' or ');
		throw new RangeError(`${part.key} takes true or ${words}, not ${describe(value)}`);
	}
	throw new TypeError(`${part.key} takes true, not ${describe(value)}`);
}

function wire(name: string, value: unknown): string {
	if (value instanceof Date) {
		if (Number.isNaN(value.getTime())) throw new RangeError(`${name} is an invalid Date`);
		return value.toISOString();
	}
	if (Array.isArray(value)) return value.map(String).join(',');
	if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
	throw new TypeError(`${name} takes a string, not ${describe(value)}`);
}

const describe = (value: unknown) =>
	typeof value === 'string' ? `'${value}'` : (JSON.stringify(value) ?? String(value));

/** The part key of each `include` entry, such as `posts` for `posts:20:raw@live`, with the entry. */
export function includeParts(include: string): Array<{ key: string; entry: string }> {
	return include
		.split(',')
		.map((entry) => entry.trim())
		.filter(Boolean)
		.map((entry) => ({ key: entry.split(/[:@]/)[0], entry }));
}
