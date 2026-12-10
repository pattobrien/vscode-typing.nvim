import './hooks.ts';
import './dom.ts';
import assert from 'node:assert';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Mocha from 'mocha';
import { relativeFile, vendorRoot, vendorUrl } from './paths.ts';

export type TestState = 'passed' | 'failed' | 'pending';

export interface TestResult {
	readonly file: string;
	readonly fullTitle: string;
	readonly titlePath: readonly string[];
	readonly state: TestState;
	readonly error?: string;
}

export interface RunResult {
	readonly tests: readonly TestResult[];
	readonly harnessFailures: readonly string[];
}

export interface RunHooks {
	readonly afterLoad?: () => Promise<void>;
	readonly attach?: (runner: Mocha.Runner) => void;
}

interface ErrorsModule {
	setUnexpectedErrorHandler(handler: (error: unknown) => void): void;
}

function isErrorsModule(value: unknown): value is ErrorsModule {
	return typeof value === 'object' && value !== null && 'setUnexpectedErrorHandler' in value && typeof value.setUnexpectedErrorHandler === 'function';
}

function describeError(error: unknown): string {
	if (error instanceof Error) {
		return `${error.message}\n${error.stack ?? ''}`;
	}
	return String(error);
}

export async function runUpstreamTests(files: readonly string[], hooks: RunHooks = {}): Promise<RunResult> {
	const mocha = new Mocha({ ui: 'tdd', timeout: 5000, reporter: Mocha.reporters.Base });
	const harnessFailures: string[] = [];
	const unexpectedErrors: string[] = [];

	process.on('unhandledRejection', reason => {
		harnessFailures.push(`unhandled rejection: ${describeError(reason)}`);
	});

	let loaderWroteToStderr = false;
	const write = process.stderr.write.bind(process.stderr);
	process.stderr.write = (chunk: string | Uint8Array, ...rest: never[]) => {
		loaderWroteToStderr ||= chunk.length > 0;
		return write(chunk, ...rest);
	};
	for (const file of files) {
		const absolute = join(vendorRoot, file);
		mocha.suite.emit(Mocha.Suite.constants.EVENT_FILE_PRE_REQUIRE, globalThis, absolute, mocha);
		const loaded: unknown = await import(pathToFileURL(absolute).href);
		mocha.suite.emit(Mocha.Suite.constants.EVENT_FILE_REQUIRE, loaded, absolute, mocha);
		mocha.suite.emit(Mocha.Suite.constants.EVENT_FILE_POST_REQUIRE, globalThis, absolute, mocha);
	}
	process.stderr.write = write;
	await hooks.afterLoad?.();

	const errors: unknown = await import(new URL('src/vs/base/common/errors.ts', vendorUrl).href);
	if (!isErrorsModule(errors)) {
		throw new Error('vendored errors module has no setUnexpectedErrorHandler');
	}
	errors.setUnexpectedErrorHandler(error => {
		unexpectedErrors.push(describeError(error));
	});

	const harnessSuite = Mocha.Suite.create(mocha.suite, 'Harness');
	harnessSuite.addTest(new Mocha.Test('should not explode while loading', () => {
		assert.ok(!loaderWroteToStderr, 'a test module wrote to stderr while loading');
	}));
	harnessSuite.addTest(new Mocha.Test('should not have unexpected errors in tests', () => {
		assert.deepStrictEqual(unexpectedErrors, []);
	}));

	const tests: TestResult[] = [];
	const record = (test: Mocha.Test, state: TestState, error?: unknown) => {
		if (test.parent === harnessSuite) {
			if (state === 'failed') {
				harnessFailures.push(`${test.title}: ${describeError(error)}`);
			}
			return;
		}
		const result: TestResult = { file: relativeFile(test.file), fullTitle: test.fullTitle(), titlePath: test.titlePath(), state };
		tests.push(error === undefined ? result : { ...result, error: describeError(error) });
	};

	await new Promise<void>(resolve => {
		const runner = mocha.run(() => resolve());
		hooks.attach?.(runner);
		runner.on(Mocha.Runner.constants.EVENT_TEST_PASS, test => record(test, 'passed'));
		runner.on(Mocha.Runner.constants.EVENT_TEST_FAIL, (test, error) => {
			const runnable: Mocha.Runnable = test;
			if (runnable instanceof Mocha.Hook) {
				harnessFailures.push(`${runnable.fullTitle()}: ${describeError(error)}`);
			} else {
				record(test, 'failed', error);
			}
		});
		runner.on(Mocha.Runner.constants.EVENT_TEST_PENDING, test => record(test, 'pending'));
	});

	return { tests, harnessFailures };
}
