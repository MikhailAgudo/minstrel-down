import { defineConfig } from "vitest/config";
import { fileURLToPath } from "url";

export default defineConfig({
	resolve: {
		alias: {
			// The obsidian package only ships types, so tests use a small stand-in
			obsidian: fileURLToPath(new URL("test/obsidianMock.ts", import.meta.url)),
			src: fileURLToPath(new URL("src", import.meta.url)),
		},
	},
	test: {
		include: ["test/**/*.test.ts"],
	},
});
