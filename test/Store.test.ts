import { describe, expect, it, vi } from "vitest";
import Store from "src/Utils/Store";

describe("Store", () => {
	it("notifies subscribers until they unsubscribe", () => {
		const store = new Store(1);
		const first = vi.fn();
		const second = vi.fn();
		const unsubscribeFirst = store.subscribe(first);
		store.subscribe(second);

		store.set(2);
		unsubscribeFirst();
		store.set(3);

		expect(store.get()).toBe(3);
		expect(first.mock.calls).toEqual([[2]]);
		expect(second.mock.calls).toEqual([[2], [3]]);
	});
});
