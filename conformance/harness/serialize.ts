import type { IndentActionName, JsonValue, Position, Range, Selection } from '../schema/transcript.ts';
import { isFunction, isRecord } from './vendorModules.ts';

const indentActions: readonly IndentActionName[] = ['none', 'indent', 'indentOutdent', 'outdent'];

function hasNumbers(value: Record<string, unknown>, keys: readonly string[]): boolean {
	return keys.every(key => typeof value[key] === 'number');
}

function num(value: Record<string, unknown>, key: string): number {
	const result = value[key];
	if (typeof result !== 'number') {
		throw new Error(`${key} is not a number`);
	}
	return result;
}

export function toPosition(lineNumber: number, column: number): Position {
	return { line: lineNumber - 1, column: column - 1 };
}

export function isSelectionLike(value: unknown): value is Record<string, unknown> {
	return isRecord(value) && hasNumbers(value, ['selectionStartLineNumber', 'selectionStartColumn', 'positionLineNumber', 'positionColumn']);
}

export function isRangeLike(value: unknown): value is Record<string, unknown> {
	return isRecord(value) && hasNumbers(value, ['startLineNumber', 'startColumn', 'endLineNumber', 'endColumn']);
}

export function isPositionLike(value: unknown): value is Record<string, unknown> {
	return isRecord(value) && hasNumbers(value, ['lineNumber', 'column']) && Object.keys(value).every(key => key === 'lineNumber' || key === 'column');
}

export function toSelection(value: unknown): Selection {
	if (!isSelectionLike(value)) {
		throw new Error('not a selection');
	}
	return {
		anchor: toPosition(num(value, 'selectionStartLineNumber'), num(value, 'selectionStartColumn')),
		active: toPosition(num(value, 'positionLineNumber'), num(value, 'positionColumn')),
	};
}

export function toRange(value: unknown): Range {
	if (!isRangeLike(value)) {
		throw new Error('not a range');
	}
	return {
		start: toPosition(num(value, 'startLineNumber'), num(value, 'startColumn')),
		end: toPosition(num(value, 'endLineNumber'), num(value, 'endColumn')),
	};
}

function positionJson(value: Position): JsonValue {
	return { line: value.line, column: value.column };
}

function rangeJson(value: Range): JsonValue {
	return { start: positionJson(value.start), end: positionJson(value.end) };
}

export function selectionJson(value: Selection): JsonValue {
	return { anchor: positionJson(value.anchor), active: positionJson(value.active) };
}

function className(value: object): string {
	const constructor: unknown = Reflect.get(value, 'constructor');
	return isFunction(constructor) ? constructor.name : '';
}

export type OpaqueDetector = (value: object) => string | undefined;

export function toJson(value: unknown, opaque: OpaqueDetector, depth = 0, key = ''): JsonValue {
	if (value === null || value === undefined) {
		return null;
	}
	if (typeof value === 'boolean' || typeof value === 'string') {
		return value;
	}
	if (typeof value === 'number') {
		if (key === 'indentAction') {
			return indentActions[value] ?? value;
		}
		return Number.isFinite(value) ? value : String(value);
	}
	if (typeof value === 'bigint' || typeof value === 'symbol') {
		return String(value);
	}
	if (isFunction(value)) {
		return { $function: value.name };
	}
	if (value instanceof RegExp) {
		return { source: value.source, flags: value.flags };
	}
	if (depth > 8) {
		return { $truncated: className(value) };
	}
	const opaqueName = opaque(value);
	if (opaqueName !== undefined) {
		return { $ref: opaqueName };
	}
	if (isSelectionLike(value)) {
		return selectionJson(toSelection(value));
	}
	if (isRangeLike(value)) {
		const range = rangeJson(toRange(value));
		const rest = Object.keys(value).filter(name => !['startLineNumber', 'startColumn', 'endLineNumber', 'endColumn'].includes(name));
		return rest.length === 0 ? range : { range, ...Object.fromEntries(rest.map(name => [name, toJson(value[name], opaque, depth + 1, name)])) };
	}
	if (isPositionLike(value)) {
		return positionJson(toPosition(num(value, 'lineNumber'), num(value, 'column')));
	}
	if (Array.isArray(value) || ArrayBuffer.isView(value)) {
		return Array.from(value instanceof DataView ? [] : Object.values(value), item => toJson(item, opaque, depth + 1));
	}
	if (value instanceof Map) {
		return [...value.entries()].map(([entryKey, entryValue]) => [toJson(entryKey, opaque, depth + 1), toJson(entryValue, opaque, depth + 1)]);
	}
	if (value instanceof Set) {
		return [...value].map(item => toJson(item, opaque, depth + 1));
	}
	const name = className(value);
	const fields: Record<string, JsonValue> = {};
	for (const entry of Object.keys(value)) {
		const item: unknown = Reflect.get(value, entry);
		if (item !== undefined) {
			fields[entry] = toJson(item, opaque, depth + 1, entry);
		}
	}
	return name === 'Object' || name === '' ? fields : { $class: name, ...fields };
}
