import { runUpstreamTests } from '../harness/mocha.ts';
import { stubbedCss } from '../harness/hooks.ts';
import { recordedClasses, suiteFiles, type SuiteClass } from '../suite.ts';

const requested = suiteFiles.map(file => file.class).filter(suiteClass => process.argv.slice(2).includes(suiteClass));
const classes = new Set<SuiteClass>(requested.length > 0 ? requested : recordedClasses);
const selected = suiteFiles.filter(file => classes.has(file.class));
const { tests, harnessFailures } = await runUpstreamTests(selected.map(file => file.path));

const rows = selected.map(file => {
	const own = tests.filter(test => test.file === file.path);
	const count = (state: string) => own.filter(test => test.state === state).length;
	return { class: file.class, file: file.path, tests: own.length, passed: count('passed'), failed: count('failed'), pending: count('pending') };
});
console.table(rows);

const failures = tests.filter(test => test.state === 'failed');
for (const failure of failures) {
	console.error(`FAIL ${failure.file} :: ${failure.fullTitle}\n${failure.error ?? ''}\n`);
}
for (const failure of harnessFailures) {
	console.error(`HARNESS ${failure}\n`);
}
const total = (key: 'tests' | 'passed' | 'failed' | 'pending') => rows.reduce((sum, row) => sum + row[key], 0);
console.log(`files ${rows.length}, tests ${total('tests')}, passed ${total('passed')}, failed ${total('failed')}, pending ${total('pending')}, harness failures ${harnessFailures.length}, stubbed css imports ${stubbedCss.size}`);
process.exitCode = failures.length > 0 || harnessFailures.length > 0 ? 1 : 0;
