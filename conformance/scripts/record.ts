import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runUpstreamTests } from '../harness/mocha.ts';
import { readUpstream, transcriptsRoot } from '../harness/paths.ts';
import { createRecorder, type Recorder } from '../harness/recorder.ts';
import type { ApplicabilityIndex, NotReplayableReason } from '../schema/transcript.ts';
import { recordedClasses, suiteFiles } from '../suite.ts';

const upstream = readUpstream();
const files = suiteFiles.filter(file => recordedClasses.includes(file.class)).map(file => file.path);

let recorder: Recorder | undefined;
const { tests, harnessFailures } = await runUpstreamTests(files, {
	afterLoad: async () => {
		recorder = await createRecorder(upstream);
	},
	attach: runner => recorder?.attach(runner),
});
if (recorder === undefined) {
	throw new Error('recorder was not created');
}
const { transcripts, recorderErrors } = recorder.result();

rmSync(transcriptsRoot, { recursive: true, force: true });
const index: Record<string, ApplicabilityIndex['files'][string]> = {};
const byReason: Partial<Record<NotReplayableReason, number>> = {};
let testCount = 0;
let stepCount = 0;
let replayable = 0;

for (const file of files) {
	const transcript = transcripts.get(file);
	if (transcript === undefined) {
		continue;
	}
	const target = join(transcriptsRoot, file.replace(/\.ts$/, '.json'));
	mkdirSync(dirname(target), { recursive: true });
	writeFileSync(target, JSON.stringify(transcript, null, '\t') + '\n');
	const entries: ApplicabilityIndex['files'][string] = Object.fromEntries(Object.entries(transcript.tests).map(([title, test]) => {
		testCount++;
		stepCount += test.steps.length;
		if (test.replayable) {
			replayable++;
		}
		for (const reason of test.reasons) {
			byReason[reason] = (byReason[reason] ?? 0) + 1;
		}
		return [title, { replayable: test.replayable, reasons: test.reasons, steps: test.steps.length }];
	}));
	index[file] = entries;
}

const applicability: ApplicabilityIndex = {
	upstream,
	totals: { tests: testCount, steps: stepCount, replayable, notReplayable: testCount - replayable, byReason },
	files: index,
};
writeFileSync(join(transcriptsRoot, 'index.json'), JSON.stringify(applicability, null, '\t') + '\n');

const failed = tests.filter(test => test.state === 'failed');
const passed = tests.filter(test => test.state === 'passed').length;
console.log(`ran ${tests.length} tests: ${passed} passed, ${failed.length} failed; recorded ${testCount} tests, ${stepCount} steps; replayable ${replayable}, not replayable ${testCount - replayable}`);
console.log(JSON.stringify(byReason));
for (const failure of failed) {
	console.error(`FAIL ${failure.file} :: ${failure.fullTitle}\n${failure.error ?? ''}`);
}
for (const error of [...harnessFailures, ...recorderErrors]) {
	console.error(`ERROR ${error}`);
}
process.exitCode = failed.length > 0 || harnessFailures.length > 0 || recorderErrors.length > 0 || passed !== testCount ? 1 : 0;
