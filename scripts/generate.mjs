// Writes src/generated.ts, the typed v2 surface of @virev/sdk, from the api.virev.ai OpenAPI document.
//   node scripts/generate.mjs                  fetch VIREV_OPENAPI_URL, trim it into openapi.json, then write src/generated.ts
//   node scripts/generate.mjs --from-snapshot  write src/generated.ts from the committed openapi.json only
// git ignores src/generated.ts, so the check, test and build scripts run --from-snapshot first.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = join(dirname(fileURLToPath(import.meta.url)), '..');
const SNAPSHOT = join(PKG, 'openapi.json');
const OUT = join(PKG, 'src/generated.ts');
const DEFAULT_URL = 'https://api.virev.ai/openapi.json';
const JOB_PATHS = ['/v1/jobs/{job_id}', '/v1/jobs/{job_id}/results', '/v1/jobs/{job_id}/cancel'];
const CACHED_VALUES = ['live', 'auto', 'cache_only'];

/** The select platforms' `/v2/<platform>/<subject>` paths, which the v2 catalog defines; /v2/raw, /v2/batch, /v2/track,
 *  /v2/datasets and /v2/search are not in the SDK yet. */
const WRAPPED = /^\/v2\/[a-z_]+\/[a-z_]+$/;
const CATALOG = 'src/lib/v2/catalog.ts';
const isSubject = (path, item) => WRAPPED.test(path) && item.get?.['x-definition'] === CATALOG;

/** The SDK's part of the full document: the select platforms' /v2 paths, the job paths, and the components they reach. */
export function trim(doc) {
	const paths = Object.fromEntries(
		Object.entries(doc.paths).filter(([path, item]) => isSubject(path, item) || JOB_PATHS.includes(path)),
	);
	for (const item of Object.values(paths))
		for (const op of Object.values(item))
			for (const response of Object.values(op.responses ?? {}))
				for (const media of Object.values(response.content ?? {})) delete media.example;
	const components = { securitySchemes: doc.components.securitySchemes };
	const todo = [...refsIn(paths)];
	while (todo.length) {
		const [, , kind, name] = todo.pop().split('/');
		components[kind] ??= {};
		if (components[kind][name]) continue;
		const target = doc.components[kind][name];
		for (const media of Object.values(target.content ?? {})) delete media.example;
		components[kind][name] = target;
		todo.push(...refsIn(target));
	}
	for (const kind of Object.keys(components)) components[kind] = sortKeys(components[kind]);
	return {
		openapi: doc.openapi,
		info: doc.info,
		paths,
		components,
		tags: doc.tags ?? [],
		'x-tagGroups': doc['x-tagGroups'] ?? [],
		'x-endpoints': endpointIndex(doc),
	};
}

/** One short entry per operation of the whole API, which scripts/repo/sdk-docs.mjs in the main repo turns into the docs'
 *  endpoint tables. The Python generator writes the same list. */
const SECRET_NAME = /(^|_)(key|token|secret|password|pwd|auth|credential|signature|sig|dsn)(_|$)/i;

/** The example with each value named like a key or token, such as `client_token`, replaced by `<client_token>`, so the
 *  release's secret scan passes the docs that print it. The Python generator does the same. */
function placeholders(value) {
	if (Array.isArray(value)) return value.map(placeholders);
	if (value && typeof value === 'object')
		return Object.fromEntries(
			Object.entries(value).map(([k, v]) => [
				k,
				SECRET_NAME.test(k) && typeof v === 'string' ? `<${k}>` : placeholders(v),
			]),
		);
	return value;
}

/** The JSON body example of a POST, from its `example` or its first `examples` entry. */
function requestExample(op) {
	const media = op.requestBody?.content?.['application/json'];
	if (!media) return undefined;
	if ('example' in media) return media.example;
	return Object.values(media.examples ?? {})[0]?.value;
}

export function endpointIndex(doc) {
	const index = [];
	for (const [path, item] of Object.entries(doc.paths))
		for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
			const op = item[method];
			if (!op || op.deprecated) continue;
			const entry = {
				method: method.toUpperCase(),
				path,
				tag: op.tags?.[0] ?? '',
				summary: op.summary,
				useCase: op['x-use-case'],
				cost: op['x-dashboard-cost'],
				example: placeholders(op['x-example-query']),
				body: placeholders(requestExample(op)),
			};
			index.push(Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined && v !== null)));
		}
	return index;
}

function refsIn(node, found = new Set()) {
	if (Array.isArray(node)) for (const item of node) refsIn(item, found);
	else if (node && typeof node === 'object')
		for (const [key, value] of Object.entries(node)) key === '$ref' ? found.add(value) : refsIn(value, found);
	return found;
}

const sortKeys = (obj) =>
	Object.fromEntries(
		Object.keys(obj)
			.sort()
			.map((k) => [k, obj[k]]),
	);
const pascal = (s) => s.replace(/(^|_)([a-z0-9])/g, (_, __, c) => c.toUpperCase());
const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const propKey = (k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));

function doc(text, indent = '') {
	if (!text) return '';
	const lines = text.replaceAll('*/', '*\\/').trim().split('\n');
	if (lines.length === 1) return `${indent}/** ${lines[0]} */\n`;
	return `${indent}/**\n${lines.map((l) => `${indent} *${l ? ` ${l}` : ''}`).join('\n')}\n${indent} */\n`;
}

/** The TypeScript type of an OpenAPI 3.0 schema. */
function tsType(schema, indent = '') {
	let type;
	if (schema.$ref) type = schema.$ref.split('/').pop();
	else if (schema.allOf) type = schema.allOf.map((s) => wrap(tsType(s, indent))).join(' & ');
	else if (schema.anyOf || schema.oneOf)
		type = (schema.anyOf ?? schema.oneOf).map((s) => tsType(s, indent)).join(' | ');
	else if (schema.enum) type = schema.enum.map((v) => JSON.stringify(v)).join(' | ');
	else if (schema.type === 'array') type = `Array<${tsType(schema.items ?? {}, indent)}>`;
	else if (schema.type === 'object' || schema.properties) type = objectType(schema, indent);
	else if (schema.type === 'integer' || schema.type === 'number') type = 'number';
	else if (schema.type === 'string' || schema.type === 'boolean') type = schema.type;
	else type = 'unknown';
	return schema.nullable && type !== 'unknown' ? `${wrap(type)} | null` : type;
}

const wrap = (type) => (/[|&]/.test(type) ? `(${type})` : type);

function objectType(schema, indent) {
	const extra = schema.additionalProperties;
	const rest =
		extra === true || (extra && Object.keys(extra).length === 0) ? 'unknown' : extra ? tsType(extra, indent) : null;
	const props = Object.entries(schema.properties ?? {});
	if (!props.length) return `Record<string, ${rest ?? 'unknown'}>`;
	const required = new Set(schema.required ?? []);
	const inner = `${indent}\t`;
	const body = props
		.map(
			([key, prop]) =>
				`${doc(prop.description, inner)}${inner}${propKey(key)}${required.has(key) ? '' : '?'}: ${tsType(prop, inner)};`,
		)
		.join('\n');
	const object = `{\n${body}\n${indent}}`;
	return rest ? `${object} & Record<string, ${rest}>` : object;
}

const jsonBody = (response) => response?.content?.['application/json']?.schema;

/** Whether a `data` property answers a list with `next_cursor`, such as `posts` and `followers`. */
const isList = (schema) =>
	[schema, ...(schema.anyOf ?? schema.oneOf ?? [])].some((s) => s.properties?.next_cursor && s.properties?.items);

/** The schema of one item of a list property. */
function listItem(schema) {
	const shape = [schema, ...(schema.anyOf ?? schema.oneOf ?? [])].find((s) => s.properties?.next_cursor);
	return shape.properties.items.items ?? {};
}

/** A part's semantic schema: the part's own shape without the free JSON object that stands for its `raw` form. */
function semantic(schema) {
	const members = schema.anyOf ?? schema.oneOf;
	if (!members) return schema;
	const typed = members.filter((s) => !(s.type === 'object' && !s.properties && !s.$ref));
	if (typed.length === members.length) return schema;
	const { anyOf, oneOf, ...rest } = schema;
	return typed.length === 1 ? { ...rest, ...typed[0] } : { ...rest, anyOf: typed };
}

/** Each part's line in the `include` description, such as "- `posts` Posts: ...", for its option's doc comment. */
function partDocs(op) {
	const include = op.parameters.find((p) => p.name === 'include');
	return Object.fromEntries(
		[...(include?.description ?? '').matchAll(/^- `([a-z_]+)` (.+)$/gm)].map((m) => [m[1], m[2]]),
	);
}

const literal = (values) => values.map((v) => `'${v}'`).join(' | ');
const quoted = (s) => `'${s.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

/** The options object that stands for an `include` string, such as `{ account: true, posts: 20 }` for
 *  `account,posts:20`, with `raw` and a per-part `cached` for the `:raw` and `@<cached>` entries. */
export function includeOptions(include) {
	const parts = [];
	const raw = [];
	const ages = [];
	for (const entry of include.split(',')) {
		const [body, age] = entry.split('@');
		const [key, ...settings] = body.split(':');
		if (settings.at(-1) === 'raw') {
			settings.pop();
			raw.push(key);
		}
		const [setting] = settings;
		parts.push(`${key}: ${setting === undefined ? 'true' : /^\d+$/.test(setting) ? setting : quoted(setting)}`);
		if (age) ages.push(`${key}: ${quoted(age)}`);
	}
	if (raw.length) parts.push(`raw: [${raw.map(quoted).join(', ')}]`);
	if (ages.length) parts.push(`cached: { ${ages.join(', ')} }`);
	return parts;
}

/** The new-form call of a subject's `x-example-query`, such as `client.instagram.creator('nike', { account: true })`. */
export function exampleCall(namespace, method, field, query) {
	const { [field]: subject, include, ...rest } = query;
	const options = [
		...(include ? includeOptions(include) : []),
		...Object.entries(rest).map(([k, v]) => `${propKey(k)}: ${typeof v === 'string' ? quoted(v) : JSON.stringify(v)}`),
	];
	return `client.${namespace}.${method}(${quoted(String(subject ?? ''))}${options.length ? `, { ${options.join(', ')} }` : ''})`;
}

function subjectTypes(path, op, out) {
	const base = op.operationId.replace(/^v2/, '');
	const ok = jsonBody(op.responses['200']);
	const fields = op['x-subject'].fields.map((f) => f.name);
	const parts = op['x-parts'];
	const params = Object.fromEntries(op.parameters.map((p) => [p.name, p]));
	const docs = partDocs(op);
	const data = ok.properties.data.properties;
	const keys = parts.map((p) => p.key);
	const lists = parts.filter((p) => p.paged).map((p) => p.key);
	const raws = parts.filter((p) => p.raw).map((p) => p.key);
	const cachedParts = parts.filter((p) => p.cached).map((p) => p.key);
	for (const key of keys) {
		if (!data[key]) throw new Error(`${path}: x-parts names ${key}, which the answer's data does not`);
		if (params[key] || ['include', 'raw', 'cached'].includes(key))
			throw new Error(`${path}: part ${key} has the name of an option`);
		if (isList(data[key]) !== lists.includes(key))
			throw new Error(`${path}: ${key} is paged in x-parts only, or in data only`);
	}
	if (lists.length && !params.cursor) throw new Error(`${path}: list parts ${lists.join(', ')} but no cursor input`);

	out.push(`export type ${base}Response = ${tsType(ok)};`, '');

	const partLines = parts.map((part) => {
		const how = part.paged
			? '`true` reads its default count, and a number reads that many.'
			: part.settings?.length
				? `\`true\` reads it, and ${part.settings.map((s) => `\`'${s}'\``).join(' or ')} sets how.`
				: '`true` reads it.';
		const type = part.paged
			? 'boolean | number'
			: part.settings?.length
				? `boolean | ${literal(part.settings)}`
				: 'boolean';
		return `${doc(`${docs[part.key] ?? part.key} ${how}`, '\t')}\t${part.key}?: ${type};`;
	});
	out.push(`/** The parts of \`${path}\` to read, each by its own option. */`);
	out.push(`export interface ${base}Parts {`, ...partLines, '}', '');
	if (raws.length) out.push(`export type ${base}RawPart = ${literal(raws)};`, '');
	if (lists.length) out.push(`export type ${base}ListPart = ${literal(lists)};`, '');

	const optionLines = [];
	for (const name of fields) optionLines.push(`${doc(params[name]?.description, '\t')}\t${propKey(name)}?: string;`);
	if (raws.length)
		optionLines.push(
			`${doc('`true`, or a list of parts, to read those parts as the platform sent them. Each one answers a plain JSON object.', '\t')}\traw?: true | readonly ${base}RawPart[];`,
		);
	for (const p of op.parameters) {
		if (fields.includes(p.name) || p.name === 'include') continue;
		let type;
		if (p.name === 'cached') {
			const values = p.schema.enum ?? [];
			if (values.join() !== CACHED_VALUES.join())
				throw new Error(`${path}: cached takes ${values.join(', ')}, not the ${CACHED_VALUES.join(', ')} of query.ts`);
			type = cachedParts.length ? `Cached | { readonly [K in ${literal(cachedParts)}]?: Cached }` : 'Cached';
		} else if (/_(since|until)$/.test(p.name)) type = 'DateInput';
		else if (p.schema?.['x-enum'])
			type = `${literal(p.schema['x-enum'])} | ReadonlyArray<${literal(p.schema['x-enum'])}>`;
		else type = tsType(p.schema ?? {}, '\t');
		optionLines.push(`${doc(p.description, '\t')}\t${propKey(p.name)}?: ${type};`);
	}
	optionLines.push(
		`${doc("The API's comma list of parts, such as `'account,posts:20'`, in place of the part options. Not together with them.", '\t')}\tinclude?: string;`,
	);
	out.push(`/** The options of \`${path}\`: its parts, and how to read them. */`);
	out.push(`export interface ${base}Options extends ${base}Parts {`, ...optionLines, '}', '');

	const dataLines = keys.map((key) => {
		const schema = data[key];
		const type = isList(schema)
			? `Page<${tsType(listItem(schema), '\t')}> | null`
			: `${wrap(tsType({ ...semantic(schema), nullable: false }, '\t'))} | null`;
		return `${doc(docs[key] ?? schema.description, '\t')}\t${key}?: ${type};`;
	});
	out.push(
		`/** The \`data\` of a \`${path}\` answer: each part you asked for under its key, null when it failed. */`,
		`export interface ${base}Data {`,
		...dataLines,
		'}',
		'',
	);
	const rawArg = raws.length ? `${base}RawPart` : 'never';
	out.push(
		`export type ${base}Answer<O = {}> = SubjectAnswer<${base}Response, Answered<${base}Data, O, ${rawArg}>>;`,
		'',
	);
	if (lists.length) {
		const notLists = keys.filter((k) => !lists.includes(k));
		const dropped = [...notLists, 'cursor', 'callback_url'].filter((k) => keys.includes(k) || params[k]);
		out.push(`export type ${base}ItemsOptions = Omit<${base}Options, ${literal(dropped)}>;`, '');
	}
	return { base, fields, lists };
}

/** The source of src/generated.ts for a trimmed document and the package version. */
export function render(spec, version) {
	const out = [
		'// Generated by scripts/generate.mjs from openapi.json. Run `pnpm --filter @virev/sdk generate` instead of editing.',
		"import type { Answered, DateInput, Exact, ItemOf, Page, SubjectAnswer } from './answer.js';",
		"import type { SubjectSpec } from './query.js';",
		'',
		`export const VERSION = ${JSON.stringify(version)};`,
		'',
		`/** How old a saved read may be. \`live\` always reads live, \`auto\` answers a read saved in the last 24 hours, and \`cache_only\` answers saved reads only. */`,
		`export const CACHED = [${CACHED_VALUES.map(quoted).join(', ')}] as const;`,
		'export type Cached = (typeof CACHED)[number];',
		'',
	];
	for (const [name, schema] of Object.entries(spec.components.schemas ?? {}))
		out.push(`${doc(schema.description)}export type ${name} = ${tsType(schema)};`, '');

	const job = spec.paths['/v1/jobs/{job_id}'].get;
	out.push(
		`${doc('A crawl job as `jobs.get` answers it. A list whose count is past what one call answers runs as one, which the answer names in `jobs`.')}export type JobAnswer = ${tsType(jsonBody(job.responses['200']))};`,
		'',
	);
	const results = spec.paths['/v1/jobs/{job_id}/results'].get;
	out.push(`export type JobResults = ${tsType(jsonBody(results.responses['200']))};`, '');
	const cancel = spec.paths['/v1/jobs/{job_id}/cancel'].post;
	out.push(`export type JobCancelled = ${tsType(jsonBody(cancel.responses['200']))};`, '');

	const platforms = new Map();
	for (const [path, item] of Object.entries(spec.paths)) {
		if (!path.startsWith('/v2/')) continue;
		const [, , platform, subject] = path.split('/');
		const op = item.get;
		if (!op['x-parts'] || !op['x-subject']) throw new Error(`${path}: no x-parts or x-subject`);
		const types = subjectTypes(path, op, out);
		if (!platforms.has(platform)) platforms.set(platform, []);
		platforms.get(platform).push({ path, subject, op, ...types });
	}

	out.push(
		'/** Each v2 subject by namespace and method: its path, subject fields, parts in their order, other options and default parts. */',
		'export const SUBJECTS = {',
	);
	for (const [platform, ops] of platforms) {
		out.push(`\t${camel(platform)}: {`);
		for (const { path, subject, op, fields } of ops) {
			const parts = op['x-parts'].map((p) => {
				const flags = ['paged', 'raw', 'cached'].filter((f) => p[f]).map((f) => `${f}: true`);
				if (p.settings?.length) flags.push(`settings: [${p.settings.map(quoted).join(', ')}]`);
				return `{ key: ${quoted(p.key)}${flags.length ? `, ${flags.join(', ')}` : ''} }`;
			});
			const options = op.parameters.map((p) => p.name).filter((n) => !fields.includes(n) && n !== 'include');
			const include = op.parameters.find((p) => p.name === 'include');
			const defaults = (include?.schema?.default ?? '').split(',').filter(Boolean);
			out.push(
				`\t\t${camel(subject)}: {`,
				`\t\t\tpath: ${quoted(path)},`,
				`\t\t\tfields: [${fields.map(quoted).join(', ')}],`,
				`\t\t\tparts: [${parts.join(', ')}],`,
				`\t\t\toptions: [${options.map(quoted).join(', ')}],`,
				`\t\t\tdefaults: [${defaults.map(quoted).join(', ')}],`,
				'\t\t},',
			);
		}
		out.push('\t},');
	}
	out.push('} as const satisfies Record<string, Record<string, SubjectSpec>>;', '');

	for (const [platform, ops] of platforms) {
		out.push(`export interface ${pascal(platform)}Api {`);
		for (const { subject, op, base, fields, lists } of ops) {
			const method = camel(subject);
			const [field] = fields;
			const example = exampleCall(camel(platform), method, field, op['x-example-query'] ?? {});
			const named = `Omit<${base}Options, ${literal(fields)}>`;
			const oneOf = fields.map((f) => `{ ${propKey(f)}: string }`).join(' | ');
			const comment = doc(
				[
					`${op.summary}.`,
					op.description,
					`Pass the ${field} first and name the parts to read as options. With no part named, the call reads the default parts. The answer holds each part under its key in \`data\`, and each list part is a {@link Page}.`,
					`@example ${example}`,
				].join('\n\n'),
				'\t',
			);
			out.push(
				`${comment}\t${method}<const O extends ${named} = {}>(${field}: string, options?: Exact<O, ${named}>): Promise<${base}Answer<O>>;`,
				`\t${method}<const O extends ${base}Options>(options: Exact<O, ${base}Options> & (${oneOf})): Promise<${base}Answer<O>>;`,
			);
			if (!lists.length) continue;
			const items = `Omit<${base}ItemsOptions, ${literal(fields)}>`;
			const yields = (o) => `AsyncGenerator<ItemOf<${base}Data, ${o}, ${base}ListPart>, void, undefined>`;
			out.push(
				`\t/** Each item of one list part of \`${method}\`, such as \`{ ${lists[0]}: 200 }\` or \`{ include: '${lists[0]}:200' }\`, one at a time across calls that follow its cursor until the list ends. Stop the loop when you have enough. A count past what one call answers runs as a crawl job, which throws; read it with \`jobs.results\`. */`,
				`\t${method}Items<const O extends ${items}>(${field}: string, options: Exact<O, ${items}>): ${yields('O')};`,
				`\t${method}Items<const O extends ${base}ItemsOptions>(options: Exact<O, ${base}ItemsOptions> & (${oneOf})): ${yields('O')};`,
			);
		}
		out.push('}', '');
	}
	out.push('export interface Platforms {');
	for (const platform of platforms.keys()) out.push(`\t${camel(platform)}: ${pascal(platform)}Api;`);
	out.push('}', '');
	return out.join('\n');
}

/** src/generated.ts as a fresh render of the committed openapi.json, formatted with the repo's Prettier config. */
export async function fresh() {
	const version = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')).version;
	const prettier = await import('prettier');
	const options = await prettier.resolveConfig(OUT);
	return prettier.format(render(JSON.parse(readFileSync(SNAPSHOT, 'utf8')), version), { ...options, filepath: OUT });
}

async function main(args) {
	if (args.some((a) => a !== '--from-snapshot')) throw new Error('usage: node scripts/generate.mjs [--from-snapshot]');
	if (!args.includes('--from-snapshot')) {
		const url = process.env.VIREV_OPENAPI_URL || DEFAULT_URL;
		const res = await fetch(url);
		if (!res.ok) throw new Error(`GET ${url} answered ${res.status}`);
		const prettier = await import('prettier');
		const options = await prettier.resolveConfig(SNAPSHOT);
		writeFileSync(
			SNAPSHOT,
			await prettier.format(JSON.stringify(trim(await res.json())), { ...options, filepath: SNAPSHOT }),
		);
	}
	const source = await fresh();
	mkdirSync(dirname(OUT), { recursive: true });
	// The check and test scripts may generate at the same time, so each swaps in a whole file and neither reads half of one.
	writeFileSync(`${OUT}.${process.pid}`, source);
	renameSync(`${OUT}.${process.pid}`, OUT);
}

/** The globalSetup the package's test config names, so every test run reads src/generated.ts fresh from openapi.json. */
export const setup = () => main(['--from-snapshot']);

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
