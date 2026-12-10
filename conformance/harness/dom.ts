import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', {
	url: 'http://localhost/',
	pretendToBeVisual: true,
});

const { window } = dom;
const target: Record<string, unknown> = globalThis;
const source: Record<string, unknown> = window;

const keys = new Set<string>();
for (let prototype: object | null = window; prototype !== null && prototype !== Object.prototype; prototype = Object.getPrototypeOf(prototype)) {
	for (const key of Object.getOwnPropertyNames(prototype)) {
		keys.add(key);
	}
}

for (const key of keys) {
	if (key in globalThis || key === 'constructor') {
		continue;
	}
	const value = source[key];
	target[key] = typeof value === 'function' && /^[a-z]/.test(key) ? value.bind(window) : value;
}

class StaticMediaQueryList extends window.EventTarget {
	readonly media: string;
	readonly matches = false;
	onchange: ((event: Event) => void) | null = null;
	constructor(media: string) {
		super();
		this.media = media;
	}
	addListener(): void { }
	removeListener(): void { }
}

const matchMedia = (media: string) => new StaticMediaQueryList(media);
Object.defineProperty(window, 'matchMedia', { value: matchMedia, configurable: true, writable: true });
target['matchMedia'] = matchMedia;
target['window'] = window;
target['self'] = window;
