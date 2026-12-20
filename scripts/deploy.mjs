// Packages the production build into dist/minstrel-down/: the folder to copy into
// <your vault>/.obsidian/plugins/. Run with `npm run deploy` (or `npm run reploy`), which builds first.
import { copyFileSync, existsSync, mkdirSync, rmSync } from "fs";
import path from "path";

const DIST = "dist";
const PLUGIN_FOLDER = path.join(DIST, "minstrel-down");
const FILES = ["main.js", "manifest.json", "styles.css"];

const missing = FILES.filter((file) => !existsSync(path.join(DIST, file)));
if (missing.length > 0) {
	console.error(
		`Missing ${missing.join(", ")} in ${DIST}/. Run "npm run build" first.`
	);
	process.exit(1);
}

// Start clean so files from older builds don't linger
rmSync(PLUGIN_FOLDER, { recursive: true, force: true });
mkdirSync(PLUGIN_FOLDER, { recursive: true });

for (const file of FILES) {
	copyFileSync(path.join(DIST, file), path.join(PLUGIN_FOLDER, file));
}

console.log(
	`Plugin ready in ${PLUGIN_FOLDER}/ (${FILES.join(", ")}). Copy that folder into <your vault>/.obsidian/plugins/.`
);
