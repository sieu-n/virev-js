// Writes src/generated.ts, the typed v2 surface of @virev/sdk, from the api.virev.ai OpenAPI document.
//   node scripts/generate.mjs                  fetch VIREV_OPENAPI_URL, trim it into openapi.json, then write src/generated.ts
//   node scripts/generate.mjs --from-snapshot  write src/generated.ts from the committed openapi.json only
//   node scripts/generate.mjs --check          exit 1 when src/generated.ts differs from a fresh render of openapi.json
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = join(dirname(fileURLToPath(import.meta.url)), '..');
const SNAPSHOT = join(PKG, 'openapi.json');
const OUT = join(PKG, 'src/generated.ts');
const DEFAULT_URL = 'https://staging-api.virev.ai/openapi.json';
const JOB_PATHS = ['/v1/jobs/{job_id}', '/v1/jobs/{job_id}/results', '/v1/jobs/{job_id}/cancel'];

/** The select platforms' `/v2/<platform>/<subject>` paths; /v2/raw, /v2/batch and /v2/track are not in the SDK yet. */
const WRAPPED = /^\/v2\/[a-z_]+\/[a-z_]+$/;

/** The SDK's part of the full document: the select platforms' /v2 paths, the job paths, and the components they reach. */
export function trim(doc) {
	const paths = Object.fromEntries(
		Object.entries(doc.paths).filter(([path]) => WRAPPED.test(path) || JOB_PATHS.includes(path)),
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
	return { openapi: doc.openapi, info: doc.info, paths, components };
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

/** The parts of a subject's `data` that answer a list with `next_cursor`, such as `posts` and `followers`. */
function listParts(ok) {
	const parts = Object.entries(ok?.properties?.data?.properties ?? {});
	const lists = (schema) => [schema, ...(schema.anyOf ?? schema.oneOf ?? [])].some((s) => s.properties?.next_cursor);
	return parts.filter(([, schema]) => lists(schema)).map(([part]) => part);
}

function paramsType(params, indent = '') {
	const body = params
		.map(
			(p) =>
				`${doc(p.description, `${indent}\t`)}${indent}\t${propKey(p.name)}${p.required ? '' : '?'}: ${tsType(p.schema ?? {}, `${indent}\t`)};`,
		)
		.join('\n');
	return `{\n${body}\n${indent}}`;
}

/** The source of src/generated.ts for a trimmed document and the package version. */
export function render(spec, version) {
	const out = [
		'// Generated by scripts/generate.mjs from openapi.json. Run `pnpm --filter @virev/sdk generate` instead of editing.',
		'',
		`export const VERSION = ${JSON.stringify(version)};`,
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
		const base = op.operationId.replace(/^v2/, '');
		const ok = jsonBody(op.responses['200']);
		const lists = listParts(ok);
		if (lists.length && !op.parameters.some((p) => p.name === 'cursor'))
			throw new Error(`${path}: list parts ${lists.join(', ')} but no cursor input, which the items iterator sends`);
		out.push(`export type ${base}Params = ${paramsType(op.parameters)};`, '');
		out.push(`export type ${base}Response = ${tsType(ok)};`, '');
		if (!platforms.has(platform)) platforms.set(platform, []);
		platforms.get(platform).push({ path, subject, base, op, lists });
	}

	out.push(
		'/** Each v2 subject by namespace and method, and the list parts its items iterator can follow, one at a time. */',
		'export const OPERATIONS = {',
	);
	for (const [platform, ops] of platforms) {
		out.push(`\t${camel(platform)}: {`);
		for (const { path, subject, lists } of ops)
			out.push(
				`\t\t${camel(subject)}: { path: ${JSON.stringify(path)}, lists: ${lists.length ? JSON.stringify(lists) : 'null'} },`,
			);
		out.push('\t},');
	}
	out.push('} as const;', '');

	for (const [platform, ops] of platforms) {
		out.push(`export interface ${pascal(platform)}Api {`);
		for (const { subject, base, op, lists } of ops) {
			const method = camel(subject);
			const call = `client.${camel(platform)}.${method}(${jsObject(op['x-example-query'] ?? {})})`;
			const comment = doc([`${op.summary}.`, op.description, `@example ${call}`].join('\n\n'), '\t');
			out.push(`${comment}\t${method}(params: ${base}Params): Promise<${base}Response>;`);
			for (const [i, part] of lists.entries())
				out.push(
					...(i === 0
						? [
								`\t/** Each item of one list part of \`${method}\`, named in \`include\` with or without a count per call, such as \`'${part}'\` or \`'${part}:200'\`, one at a time across calls that follow its \`next_cursor\` until \`has_more\` is false. */`,
							]
						: []),
					`\t${method}Items(params: Omit<${base}Params, 'cursor' | 'include'> & { include: ${JSON.stringify(part)} | \`${part}:\${number}\` }): AsyncGenerator<NonNullable<${base}Response['data'][${JSON.stringify(part)}]>['items'][number], void, undefined>;`,
				);
		}
		out.push('}', '');
	}
	out.push('export interface Platforms {');
	for (const platform of platforms.keys()) out.push(`\t${camel(platform)}: ${pascal(platform)}Api;`);
	out.push('}', '');
	return out.join('\n');
}

const jsObject = (query) =>
	`{ ${Object.entries(query)
		.map(([k, v]) => `${propKey(k)}: ${typeof v === 'string' ? `'${v.replaceAll("'", "\\'")}'` : JSON.stringify(v)}`)
		.join(', ')} }`;

/** src/generated.ts as a fresh render of the committed openapi.json, formatted with the repo's Prettier config. */
export async function fresh() {
	const version = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')).version;
	const prettier = await import('prettier');
	const options = await prettier.resolveConfig(OUT);
	return prettier.format(render(JSON.parse(readFileSync(SNAPSHOT, 'utf8')), version), { ...options, filepath: OUT });
}

async function main(args) {
	if (!args.includes('--from-snapshot') && !args.includes('--check')) {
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
	if (args.includes('--check')) {
		if (readFileSync(OUT, 'utf8') === source) return;
		console.error('src/generated.ts differs from openapi.json; run node scripts/generate.mjs --from-snapshot');
		process.exit(1);
	}
	mkdirSync(dirname(OUT), { recursive: true });
	writeFileSync(OUT, source);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
