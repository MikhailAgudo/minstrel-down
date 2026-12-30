import { CategorySettings, isMusicCategory } from "src/Categories";
import {
	PlaylistSettings,
	clampVolume,
	findPlaylist,
	isSelectable,
} from "src/Playlists";
import { Category, Scene, SceneCategory } from "src/Types/Interfaces";
import { isSameName } from "src/Utils/names";

/**
 * Helpers for scenes: saved setups that give every category a playlist and a volume, turn it off, or leave it
 * as it is.
 */

/** The part of the settings these helpers need */
export interface SceneSettings extends CategorySettings, PlaylistSettings {
	scenes: Scene[];
}

const DEFAULT_SCENE_VOLUME = 100;

export function findScene(
	settings: { scenes: Scene[] },
	sceneId: string
): Scene | undefined {
	return settings.scenes.find(({ id }) => id === sceneId);
}

/**
 * Finds a scene by its name, ignoring case and surrounding spaces. Used by note buttons and links.
 */
export function findSceneByName(
	settings: { scenes: Scene[] },
	name: string
): Scene | undefined {
	return settings.scenes.find((scene) => isSameName(scene.name, name));
}

/**
 * Why a scene can't have this name, or "" when it can.
 * @param sceneId the scene that gets the name. Its own current name isn't a problem.
 */
export function getSceneNameProblem(
	settings: { scenes: Scene[] },
	name: string,
	sceneId?: string
): string {
	const existing = findSceneByName(settings, name);
	return existing && existing.id !== sceneId
		? `You already have a scene named "${existing.name}".`
		: "";
}

/** What a scene does with a category */
export function getSceneCategory(
	scene: Scene,
	category: Category
): SceneCategory {
	return (
		scene.categories[category.id] ?? {
			playlist: "",
			volume: category.volume,
		}
	);
}

/**
 * Whether a category does what a scene or note button says: play a playlist, or nothing for "".
 *
 * The right playlist counts while it's paused, for example when Obsidian just started. Only the music has to
 * play when anything else does, because pausing is how it's turned off.
 *
 * @param playing ids of the categories that are playing
 */
export function isSetTo(
	category: Category,
	playlistId: string,
	playing: string[]
): boolean {
	const isPlaying = playing.includes(category.id);
	if (!playlistId) {
		return !isPlaying;
	}
	return (
		category.playlist === playlistId &&
		(isPlaying || !isMusicCategory(category) || playing.length === 0)
	);
}

export interface SceneStatus {
	/** The categories that aren't the way the scene says */
	changes: Category[];
	/** Whether nothing plays, although the scene has something to play */
	isPaused: boolean;
}

/**
 * How what's playing compares to a scene that was played.
 */
export function getSceneStatus(
	settings: CategorySettings,
	playing: string[],
	scene: Scene
): SceneStatus {
	const changes = settings.categories.filter((category) => {
		const { playlist, volume } = getSceneCategory(scene, category);
		return (
			playlist !== null &&
			(!isSetTo(category, playlist, playing) ||
				(playlist !== "" && volume !== category.volume))
		);
	});
	const hasPlaylist = settings.categories.some(
		(category) => getSceneCategory(scene, category).playlist
	);
	return { changes, isPaused: hasPlaylist && playing.length === 0 };
}

/**
 * What every category plays right now, to save as a scene. Those that are paused are saved as off.
 * @param scene when updating this scene, the categories it leaves as they are stay that way
 */
export function captureCategories(
	settings: CategorySettings,
	playing: string[],
	scene?: Scene
): Scene["categories"] {
	return Object.fromEntries(
		settings.categories.map(({ id, playlist, volume }) => {
			const previous = scene?.categories[id];
			return previous?.playlist === null
				? [id, previous]
				: [id, { playlist: playing.includes(id) ? playlist : "", volume }];
		})
	);
}

/**
 * "Tavern songs, Light rain, Market", "No music, Windy", or "Battle, Weather left as it is"
 */
export function describeSceneCategories(
	settings: CategorySettings & PlaylistSettings,
	scene: Scene
): string {
	const playlists: string[] = [];
	const unchanged: string[] = [];
	settings.categories.forEach((category) => {
		const { playlist } = getSceneCategory(scene, category);
		if (playlist === null) {
			unchanged.push(category.name);
		} else if (playlist) {
			playlists.push(findPlaylist(settings, playlist)?.name ?? "");
		} else if (isMusicCategory(category)) {
			playlists.push("No music");
		}
	});
	return [
		...playlists,
		...unchanged.map((name) => `${name} left as it is`),
	].join(", ");
}

/**
 * Turns categories off in scenes whose playlist there was removed or moved to another category. In the scenes
 * that used a moved playlist, it plays in its new category instead, unless that one plays something already.
 */
export function updateScenePlaylists(settings: SceneSettings) {
	settings.scenes.forEach((scene) => {
		const moved: SceneCategory[] = [];
		Object.entries(scene.categories).forEach(([categoryId, entry]) => {
			if (
				entry.playlist &&
				!isSelectable(settings, categoryId, entry.playlist)
			) {
				moved.push({ ...entry });
				entry.playlist = "";
			}
		});
		moved.forEach((entry) => {
			const target = findPlaylist(settings, entry.playlist ?? "")?.category;
			if (target && !scene.categories[target]?.playlist) {
				scene.categories[target] = entry;
			}
		});
	});
}

/**
 * Makes sure every scene has every field, and only plays playlists that exist, whatever is in data.json.
 */
export function normalizeScenes(
	settings: CategorySettings & PlaylistSettings,
	scenes: (Record<string, unknown> & { id: string })[]
): Scene[] {
	return scenes.map(({ id, name, categories }) => {
		const entries = (
			categories && typeof categories === "object" ? categories : {}
		) as Record<string, Partial<SceneCategory> | undefined>;
		const scene: Scene = {
			id,
			name: typeof name === "string" ? name : "",
			categories: {},
		};
		settings.categories.forEach((category) => {
			const entry = entries[category.id];
			if (!entry) {
				return;
			}
			const { playlist } = entry;
			const isPlayable =
				typeof playlist === "string" &&
				isSelectable(settings, category.id, playlist);
			scene.categories[category.id] = {
				playlist: playlist === null || isPlayable ? playlist : "",
				volume: clampVolume(entry.volume, DEFAULT_SCENE_VOLUME),
			};
		});
		return scene;
	});
}
