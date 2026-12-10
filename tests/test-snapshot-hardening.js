import assert from 'node:assert/strict';
import { Packr, Unpackr } from '../node-index.js';

suite('snapshot codec hardening', function () {
	this.timeout(30000);

	test('deep object chains at and beyond the recursive stack threshold round-trip', () => {
		const packr = new Packr();
		const unpackr = new Unpackr();
		for (const depth of [500, 2000, 8000, 20000]) {
			let value = { leaf: true };
			for (let i = 0; i < depth; i++)
				value = { depth: i, child: value };
			const buffer = packr.pack(value);
			const decoded = unpackr.unpack(buffer);
			let current = decoded;
			let count = 0;
			while (current.child) {
				current = current.child;
				count++;
			}
			assert.equal(count, depth);
			assert.equal(current.leaf, true);
			assert.equal(decoded.depth, depth - 1);
		}
	});

	test('a 20000-node bidirectional cycle preserves graph identity', () => {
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
		const buffer = packr.pack({ nodes });
		const decoded = unpackr.unpack(buffer);
		assert.equal(decoded.nodes.length, count);
		for (let i = 0; i < count; i++) {
			const node = decoded.nodes[i];
			assert.equal(node.id, i);
			assert.equal(node.next, decoded.nodes[(i + 1) % count]);
			assert.equal(node.prev, decoded.nodes[(i - 1 + count) % count]);
		}
	});

	test('2^70 money uses the compact BigInt extension and returns exactly', () => {
		const packr = new Packr({ useBigIntExtension: true });
		const unpackr = new Unpackr({ useBigIntExtension: true });
		const money = { amount: 2n ** 70n };
		const buffer = packr.pack(money);
		assert.equal(buffer.length, 29);
		assert.equal(
			Buffer.from(buffer).toString('hex'),
			'd4724091a6616d6f756e74d84200000000000000400000000000000000'
		);
		assert.equal(unpackr.unpack(buffer).amount, 2n ** 70n);
		assert.throws(() => new Packr().pack(money), RangeError);
	});

	test('Set and RegExp values survive with their types and empty forms', () => {
		const options = { moreTypes: true, structuredClone: true };
		const packr = new Packr(options);
		const unpackr = new Unpackr(options);
		const value = {
			set: new Set([1, 'two', 3n]),
			emptySet: new Set(),
			regexp: /foo\d+/gi,
			emptyRegexp: /^$/
		};
		const decoded = unpackr.unpack(packr.pack(value));
		assert.ok(decoded.set instanceof Set);
		assert.deepEqual([...decoded.set], [1, 'two', 3n]);
		assert.ok(decoded.emptySet instanceof Set);
		assert.equal(decoded.emptySet.size, 0);
		assert.ok(decoded.regexp instanceof RegExp);
		assert.equal(decoded.regexp.source, 'foo\\d+');
		assert.equal(decoded.regexp.flags, 'gi');
		assert.ok(decoded.emptyRegexp instanceof RegExp);
		assert.equal(decoded.emptyRegexp.source, '^$');
		assert.equal(decoded.emptyRegexp.flags, '');
	});

	test('legacy structured-clone pointer, record, Set and RegExp bytes still decode', () => {
		const legacy = Buffer.from(
			'd66900000001d4724096a46b696e64a26964a46e616d65a3736574a27265a473656c66a8736e617073686f742aa66c6567616379d4730093a16101c3d4780092ab6f6c642d7061747465726ea26769d67000000001',
			'hex'
		);
		const decoded = new Unpackr({ structuredClone: true, moreTypes: true }).unpack(legacy);
		assert.equal(decoded.kind, 'snapshot');
		assert.equal(decoded.id, 42);
		assert.equal(decoded.name, 'legacy');
		assert.ok(decoded.set instanceof Set);
		assert.deepEqual([...decoded.set], ['a', 1, true]);
		assert.ok(decoded.re instanceof RegExp);
		assert.equal(decoded.re.source, 'old-pattern');
		assert.equal(decoded.re.flags, 'gi');
		assert.equal(decoded.self, decoded);
	});

	test('unclosed nested headers beyond the safety cap are fatal RangeErrors', () => {
		const bytes = Buffer.alloc(70000, 0x91);
		assert.throws(
			() => new Unpackr().unpack(bytes),
			error => error instanceof RangeError && !error.incomplete
		);
	});

	test('deep chains retain empty arrays and objects as sibling values', () => {
		let value = { leaf: [] };
		for (let i = 0; i < 1200; i++)
			value = { child: value, emptyArray: [], emptyObject: {} };
		const decoded = new Unpackr().unpack(new Packr().pack(value));
		let current = decoded;
		let depth = 0;
		while (current.child) {
			assert.ok(Array.isArray(current.emptyArray));
			assert.equal(current.emptyArray.length, 0);
			assert.deepEqual(current.emptyObject, {});
			current = current.child;
			depth++;
		}
		assert.equal(depth, 1200);
		assert.ok(Array.isArray(current.leaf));
		assert.equal(current.leaf.length, 0);
	});
});
