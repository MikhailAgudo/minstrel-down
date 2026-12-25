/**
 * Minimal stand-ins for the parts of the Obsidian API that the tested modules use.
 */
export class TAbstractFile {
	path: string;
	name: string;
	constructor(path: string) {
		this.path = path;
		this.name = path.split("/").pop() ?? path;
	}
}

export class TFile extends TAbstractFile {
	extension: string;
	basename: string;
	stat: { mtime: number; size: number; ctime: number };
	constructor(path: string, stat = { mtime: 1, size: 1, ctime: 1 }) {
		super(path);
		this.extension = this.name.split(".").pop() ?? "";
		this.basename = this.name.replace(/\.[^.]+$/, "");
		this.stat = stat;
	}
}

export class TFolder extends TAbstractFile {
	children: TAbstractFile[] = [];
}

export class Component {
	private cleanups: (() => void)[] = [];
	load() {
		this.onload();
	}
	onload() {}
	unload() {
		this.cleanups.forEach((cleanup) => cleanup());
		this.onunload();
	}
	onunload() {}
	register(cleanup: () => void) {
		this.cleanups.push(cleanup);
	}
	registerDomEvent(
		el: EventTarget,
		type: string,
		callback: (event: Event) => void
	) {
		el.addEventListener(type, callback);
		this.register(() => el.removeEventListener(type, callback));
	}
}

export class FileSystemAdapter {}

export interface Debouncer<T extends unknown[], V> {
	(...args: [...T]): this;
	cancel(): this;
	run(): V | void;
}

/** Runs only when run() is called, so tests control when debounced work happens */
export function debounce<T extends unknown[], V>(
	callback: (...args: [...T]) => V
): Debouncer<T, V> {
	let pending = false;
	const debouncer = (() => {
		pending = true;
		return debouncer;
	}) as Debouncer<T, V>;
	debouncer.cancel = () => {
		pending = false;
		return debouncer;
	};
	debouncer.run = () => {
		if (pending) {
			pending = false;
			return callback(...([] as unknown as T));
		}
	};
	return debouncer;
}

export const Platform = { isDesktopApp: true, isMobile: false };

/** Records every notice, so tests can check what the user was told */
export class Notice {
	static messages: string[] = [];
	constructor(message: string) {
		Notice.messages.push(message);
	}
}
