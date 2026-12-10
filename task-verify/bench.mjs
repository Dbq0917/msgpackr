#!/usr/bin/env node
import { performance } from 'node:perf_hooks';
import { Packr, Unpackr } from '../index.js';

const rows = Number(process.env.SNAPSHOT_ROWS || 30000);
const rounds = Number(process.env.BENCH_ROUNDS || 11);
const sizeLimitBytes = Number(process.env.SNAPSHOT_SIZE_LIMIT || 950 * 1024);
const packLimitUs = Number(process.env.PACK_LIMIT_US || 15000);
const unpackLimitUs = Number(process.env.UNPACK_LIMIT_US || 20000);
const strict = process.argv.includes('--strict') || process.env.STRICT === '1';

function makeRow(index) {
	return {
		id: index,
		kind: index % 8,
		weight: (index % 100000) / 100,
		active: index % 2 === 0,
		code: `S${String(index).padStart(6, '0')}`,
		region: `r${index % 12}`
	};
}

const data = {
	version: 1,
	exportedAt: '2026-12-11T08:00:00.000Z',
	rows: Array.from({ length: rows }, (_, index) => makeRow(index))
};

const recordPackr = new Packr();
const recordUnpackr = new Unpackr();
const mapPackr = new Packr({ useRecords: false });

let buffer = recordPackr.pack(data);
let decoded = recordUnpackr.unpack(buffer);
if (decoded.rows.length !== rows || decoded.rows[rows - 1].code !== `S${String(rows - 1).padStart(6, '0')}`)
	throw new Error('benchmark fixture round-trip failed');

const mapBuffer = mapPackr.pack(data);

const packSamples = [];
const unpackSamples = [];
for (let round = 0; round < rounds; round++) {
	let started = performance.now();
	buffer = recordPackr.pack(data);
	packSamples.push((performance.now() - started) * 1000);

	started = performance.now();
	decoded = recordUnpackr.unpack(buffer);
	unpackSamples.push((performance.now() - started) * 1000);
}

const median = (samples) => {
	const sorted = [...samples].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const packMedian = median(packSamples);
const unpackMedian = median(unpackSamples);

const summary = {
	rows,
	rounds,
	recordBytes: buffer.length,
	recordKiB: Number((buffer.length / 1024).toFixed(1)),
	noRecordBytes: mapBuffer.length,
	noRecordKiB: Number((mapBuffer.length / 1024).toFixed(1)),
	sizeRatio: Number((mapBuffer.length / buffer.length).toFixed(3)),
	packMedianUs: Number(packMedian.toFixed(1)),
	packMinUs: Number(Math.min(...packSamples).toFixed(1)),
	unpackMedianUs: Number(unpackMedian.toFixed(1)),
	unpackMinUs: Number(Math.min(...unpackSamples).toFixed(1)),
	limits: {
		sizeBytes: sizeLimitBytes,
		packMedianUs: packLimitUs,
		unpackMedianUs: unpackLimitUs
	},
	pass: buffer.length <= sizeLimitBytes &&
		packMedian <= packLimitUs &&
		unpackMedian <= unpackLimitUs
};
console.log(JSON.stringify(summary, null, 2));

if (strict && !summary.pass) {
	console.error('BENCH BUDGET FAILED');
	process.exit(1);
}
console.log(summary.pass ? 'BENCH OK' : 'BENCH BUDGET EXCEEDED (non-strict report)');
