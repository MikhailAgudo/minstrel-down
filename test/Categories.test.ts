import { describe, expect, it } from "vitest";
import {
	createCategory,
	createDefaultCategories,
	findCategoryByName,
	getBackgroundCategories,
	getCategoryNameProblem,
} from "src/Categories";

const settings = {
	categories: [
		...createDefaultCategories(),
		createCategory("w", "Weather"),
	],
};

describe("categories", () => {
	it("are the music and the ones that play under it", () => {
		expect(getBackgroundCategories(settings).map(({ name }) => name)).toEqual([
			"Ambience",
			"Weather",
		]);
	});

	it("are found by name, whatever the case", () => {
		expect(findCategoryByName(settings, " weather ")?.id).toBe("w");
		expect(findCategoryByName(settings, "w")).toBeUndefined();
	});

	it('always include one called "music", even when it was renamed', () => {
		const renamed = {
			categories: [createCategory("music", "Soundtrack")],
		};
		expect(findCategoryByName(renamed, "Music")?.id).toBe("music");
		expect(findCategoryByName(renamed, "soundtrack")?.id).toBe("music");
		expect(getCategoryNameProblem(renamed, "Music")).not.toBe("");
	});

	it("can't have a name that's taken or means something else in note buttons", () => {
		expect(getCategoryNameProblem(settings, "Surroundings")).toBe("");
		expect(getCategoryNameProblem(settings, "weather")).toBe(
			'You already have a category named "Weather".'
		);
		// Renaming one to what it's already called
		expect(getCategoryNameProblem(settings, "weather", "w")).toBe("");
		expect(getCategoryNameProblem(settings, "Label")).not.toBe("");
		expect(getCategoryNameProblem(settings, "Act: 2")).not.toBe("");
	});
});
