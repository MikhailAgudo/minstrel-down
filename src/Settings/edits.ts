import { v4 as uuidv4 } from "uuid";
import type MinstrelPlugin from "main";
import { createCategory, findCategory } from "src/Categories";
import { getFallbackPlaylistId, isSelectable } from "src/Playlists";
import { updateScenePlaylists } from "src/Scenes/scenes";
import { Playlist, Scene } from "src/Types/Interfaces";

/**
 * Changes to the categories, playlists and scenes, made in the settings tab and the mixer panel. Each one
 * saves the settings and keeps what's playing in step.
 */

/**
 * @param createPlaylists the category's first playlists, made with its id
 */
export async function addCategory(
	plugin: MinstrelPlugin,
	name: string,
	createPlaylists: (categoryId: string) => Playlist[] = () => []
) {
	const category = createCategory(uuidv4(), name);
	plugin.settings.categories.push(category);
	plugin.mixer.sync();
	await addPlaylists(plugin, createPlaylists(category.id));
}

export async function renameCategory(
	plugin: MinstrelPlugin,
	categoryId: string,
	name: string
) {
	const category = findCategory(plugin.settings, categoryId);
	if (category) {
		category.name = name;
		await plugin.saveSettings();
	}
}

/**
 * Removes a category and its playlists. The music files stay in the vault.
 */
export async function removeCategory(
	plugin: MinstrelPlugin,
	categoryId: string
) {
	const { settings } = plugin;
	settings.categories = settings.categories.filter(
		({ id }) => id !== categoryId
	);
	settings.playlists = settings.playlists.filter(
		({ category }) => category !== categoryId
	);
	settings.scenes.forEach((scene) => delete scene.categories[categoryId]);
	plugin.mixer.sync();
	await plugin.saveSettings();
}

export async function addPlaylists(
	plugin: MinstrelPlugin,
	playlists: Playlist[]
) {
	plugin.settings.playlists.push(...playlists);
	await plugin.saveSettings();
	await updateSelection(plugin);
}

/**
 * Replaces the playlist that has the same id, after it was edited or moved to another category.
 */
export async function savePlaylist(
	plugin: MinstrelPlugin,
	playlist: Playlist
) {
	const { settings } = plugin;
	const index = settings.playlists.findIndex(({ id }) => id === playlist.id);
	if (index < 0) {
		return;
	}
	const previous = settings.playlists[index];
	const sourcesChanged =
		previous.includeSubfolders !== playlist.includeSubfolders ||
		previous.folders.join("\n") !== playlist.folders.join("\n") ||
		previous.songs.join("\n") !== playlist.songs.join("\n");
	settings.playlists[index] = playlist;
	updateScenePlaylists(settings);
	await plugin.saveSettings();
	await updateSelection(plugin);

	// Pick up the new songs and volume if this playlist is playing
	plugin.mixer
		.get(playlist.category)
		?.onPlaylistEdited(playlist.id, sourcesChanged);
}

export async function removePlaylist(
	plugin: MinstrelPlugin,
	playlistId: string
) {
	const { settings } = plugin;
	settings.playlists = settings.playlists.filter(
		({ id }) => id !== playlistId
	);
	updateScenePlaylists(settings);
	await plugin.saveSettings();
	await updateSelection(plugin);
}

/**
 * Adds a scene, or replaces the one that has the same id.
 */
export async function saveScene(plugin: MinstrelPlugin, scene: Scene) {
	const { settings } = plugin;
	const exists = settings.scenes.some(({ id }) => id === scene.id);
	settings.scenes = exists
		? settings.scenes.map((other) => (other.id === scene.id ? scene : other))
		: [...settings.scenes, scene];
	await plugin.saveSettings();
}

/**
 * Removes a scene. What's playing goes on.
 */
export async function removeScene(plugin: MinstrelPlugin, sceneId: string) {
	const { settings } = plugin;
	settings.scenes = settings.scenes.filter(({ id }) => id !== sceneId);
	if (settings.activeScene === sceneId) {
		settings.activeScene = "";
	}
	await plugin.saveSettings();
}

/**
 * Turns off categories whose selected playlist was removed or moved away. The music always has a playlist
 * selected while there is one, but doesn't start playing it unasked.
 */
async function updateSelection(plugin: MinstrelPlugin) {
	const { settings, mixer } = plugin;
	await Promise.all(
		settings.categories
			.filter(({ id, playlist }) => !isSelectable(settings, id, playlist))
			.map(({ id, playlist }) => {
				const fallback = getFallbackPlaylistId(settings, id);
				return fallback === playlist
					? undefined
					: mixer.get(id)?.change(fallback, false);
			})
	);
}
