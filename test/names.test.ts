import { describe, expect, it } from "vitest";
import { isSameName, sortByName } from "src/Utils/names";

describe("names", () => {
	it("are sorted like people expect, without changing the original order", () => {
		const names = ["tavern", "Battle", "Act 10", "Éclair", "Act 2", "Zoo", "ambush"];
		const list = names.map((name) => ({ name }));
		expect(sortByName(list).map(({ name }) => name)).toEqual([
			"Act 2",
			"Act 10",
			"ambush",
			"Battle",
			"Éclair",
			"tavern",
			"Zoo",
		]);
		expect(list.map(({ name }) => name)).toEqual(names);
	});

	it("are the same whatever the case and spaces around them", () => {
		expect(isSameName(" Light rain", "light Rain ")).toBe(true);
		expect(isSameName("Light rain", "Lightrain")).toBe(false);
	});
});
