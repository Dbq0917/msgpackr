#!/usr/bin/env node
import assert from 'node:assert/strict';
import { Packr, Unpackr } from '../index.js';

const results = [];
function check(name, fn) {
	try {
		fn();
		results.push({ name, ok: true });
		console.log(`PASS  ${name}`);
	} catch (error) {
		results.push({ name, ok: false, error: error?.message || String(error) });
		console.log(`FAIL  ${name} -- ${error?.message || error}`);
	}
}

check('deep chain 20000 round-trips', () => {
	const packr = new Packr();
	const unpackr = new Unpackr();
	let value = { leaf: true };
	for (let i = 0; i < 20000; i++)
		value = { depth: i, child: value };
	const decoded = unpackr.unpack(packr.pack(value));
	let current = decoded;
	let depth = 0;
	while (current.child) {
		current = current.child;
		depth++;
	}
	assert.equal(depth, 20000);
	assert.equal(current.leaf, true);
});

check('20000-node bidirectional cycle preserves identity', () => {
	const count = 20000;
	const nodes = [];
	for (let i = 0; i < count; i++)
		nodes.push({ id: i, prev: null, next: null });
	for (let i = 0; i < count; i++) {
		nodes[i].next = nodes[(i + 1) % count];
		nodes[i].prev = nodes[(i - 1 + count) % count];
	}
	const packr = new Packr({ structuredClone: true });
	const unpackr = new Unpackr({ structuredClone: true });
	const decoded = unpackr.unpack(packr.pack({ nodes }));
	assert.equal(decoded.nodes.length, count);
	for (let i = 0; i < count; i++) {
		assert.equal(decoded.nodes[i].id, i);
		assert.equal(decoded.nodes[i].next, decoded.nodes[(i + 1) % count]);
		assert.equal(decoded.nodes[i].prev, decoded.nodes[(i - 1 + count) % count]);
	}
});

check('2^70 money encodes in 29 bytes and decodes exactly', () => {
	const packr = new Packr({ useBigIntExtension: true });
	const unpackr = new Unpackr({ useBigIntExtension: true });
	const buffer = packr.pack({ amount: 2n ** 70n });
	assert.equal(buffer.length, 29);
	assert.equal(unpackr.unpack(buffer).amount, 2n ** 70n);
});

check('Set and RegExp round-trip including empty values', () => {
	const options = { moreTypes: true, structuredClone: true };
	const value = {
		set: new Set([1, 'two', 3n]),
		emptySet: new Set(),
		regexp: /foo\d+/gi,
		emptyRegexp: /^$/
	};
	const decoded = new Unpackr(options).unpack(new Packr(options).pack(value));
	assert.ok(decoded.set instanceof Set);
	assert.deepEqual([...decoded.set], [1, 'two', 3n]);
	assert.equal(decoded.emptySet.size, 0);
	assert.ok(decoded.regexp instanceof RegExp);
	assert.equal(decoded.regexp.source, 'foo\\d+');
	assert.equal(decoded.regexp.flags, 'gi');
	assert.equal(decoded.emptyRegexp.source, '^$');
});

check('legacy pointer snapshot remains readable', () => {
	const legacy = Buffer.from(
		'd66900000001d4724096a46b696e64a26964a46e616d65a3736574a27265a473656c66a8736e617073686f742aa66c6567616379d4730093a16101c3d4780092ab6f6c642d7061747465726ea26769d67000000001',
		'hex'
	);
	const decoded = new Unpackr({ structuredClone: true, moreTypes: true }).unpack(legacy);
	assert.equal(decoded.kind, 'snapshot');
	assert.equal(decoded.self, decoded);
	assert.deepEqual([...decoded.set], ['a', 1, true]);
	assert.equal(decoded.re.source, 'old-pattern');
});

check('unclosed deep headers fail with fatal RangeError', () => {
	assert.throws(
		() => new Unpackr().unpack(Buffer.alloc(70000, 0x91)),
		error => error instanceof RangeError && !error.incomplete
	);
});

const failed = results.filter(result => !result.ok);
console.log(`\nACCEPTANCE ${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
	console.error(`ACCEPTANCE FAILED: ${failed.map(result => result.name).join(' | ')}`);
	process.exit(1);
}
console.log('ACCEPTANCE OK');
