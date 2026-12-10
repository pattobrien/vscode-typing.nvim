import { vendorUrl } from './paths.ts';

export type AnyFunction = (this: unknown, ...args: unknown[]) => unknown;

export interface VendorClass {
	readonly name: string;
	readonly prototype: object;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

export function isFunction(value: unknown): value is AnyFunction {
	return typeof value === 'function';
}

export function isVendorClass(value: unknown): value is VendorClass {
	return isFunction(value) && isRecord(Reflect.get(value, 'prototype'));
}

export async function vendorModule(path: string): Promise<Record<string, unknown>> {
	const loaded: unknown = await import(new URL(path, vendorUrl).href);
	if (!isRecord(loaded)) {
		throw new Error(`vendored module ${path} did not load as an object`);
	}
	return loaded;
}

export function vendorExport(module: Record<string, unknown>, name: string): unknown {
	if (!(name in module)) {
		throw new Error(`vendored module has no export ${name}`);
	}
	return module[name];
}

export function vendorClass(module: Record<string, unknown>, name: string, methods: readonly string[]): VendorClass {
	const value = vendorExport(module, name);
	if (!isVendorClass(value)) {
		throw new Error(`${name} is not a class`);
	}
	for (const method of methods) {
		if (!isFunction(Reflect.get(value.prototype, method))) {
			throw new Error(`${name}.prototype.${method} is not a function`);
		}
	}
	return value;
}

export function call(target: unknown, method: string, ...args: unknown[]): unknown {
	const fn: unknown = Reflect.get(Object(target), method);
	if (!isFunction(fn)) {
		throw new Error(`${method} is not a function`);
	}
	return Reflect.apply(fn, target, args);
}

export function field(target: unknown, name: string): unknown {
	return Reflect.get(Object(target), name);
}

export function numberField(target: unknown, name: string): number {
	const value = field(target, name);
	if (typeof value !== 'number') {
		throw new Error(`${name} is not a number`);
	}
	return value;
}

export function stringField(target: unknown, name: string): string {
	const value = field(target, name);
	if (typeof value !== 'string') {
		throw new Error(`${name} is not a string`);
	}
	return value;
}

export function booleanField(target: unknown, name: string): boolean {
	const value = field(target, name);
	if (typeof value !== 'boolean') {
		throw new Error(`${name} is not a boolean`);
	}
	return value;
}
