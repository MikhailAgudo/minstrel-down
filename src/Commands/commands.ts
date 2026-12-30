import { Command, Notice } from "obsidian";
import type MinstrelPlugin from "main";
import { isMusicCategory } from "src/Categories";
import PlaylistSuggestModal from "src/PlaylistPicker/PlaylistSuggestModal";
import { getPlayablePlaylists } from "src/Playlists";
import { Category } from "src/Types/Interfaces";
import { removeCommand } from "src/Utils/obsidianInternals";

/** How much the volume commands change the volume, in percent */
const VOLUME_STEP = 5;

/**
 * Adds the plugin's fixed commands. Their ids are kept from earlier versions so existing hotkeys keep working.
 */
export function registerCommands(plugin: MinstrelPlugin) {
	const commands: Command[] = [
		// Music
		{
			id: "Play/Pause",
			name: "Play/Pause current track",
			callback: () => plugin.player.togglePlay(),
		},
		{
			id: "go-to-next-track",
			name: "Go to next track",
			callback: () => plugin.player.next(),
		},
		{
			id: "go-to-previous-track",
			name: "Go to previous track",
			callback: () => plugin.player.previous(),
		},
		{
			id: "switch-playlist",
			name: "Switch playlist",
			callback: () => new PlaylistSuggestModal(plugin, plugin.music).open(),
		},
		{
			id: "toggle-shuffle",
			name: "Toggle shuffle",
			callback: () => {
				plugin.setShuffle(!plugin.settings.shuffle);
				new Notice(
					`Minstrel: Shuffle ${plugin.settings.shuffle ? "on" : "off"}`
				);
			},
		},
		{
			id: "open-song-list",
			name: "Open song list",
			callback: () => plugin.openSongListView(),
		},

		// Everything
		{
			id: "open-mixer",
			name: "Open mixer",
			callback: () => plugin.openMixer(),
		},
		{
			id: "volume-up",
			name: "Volume up",
			callback: () => plugin.changeVolume(VOLUME_STEP),
		},
		{
			id: "volume-down",
			name: "Volume down",
			callback: () => plugin.changeVolume(-VOLUME_STEP),
		},
		{
			id: "toggle-mute",
			name: "Mute/Unmute everything",
			callback: () => {
				const muted = !plugin.muted.get();
				plugin.setMuted(muted);
				new Notice(muted ? "Minstrel: Muted" : "Minstrel: Unmuted");
			},
		},
	];

	commands.forEach((command) => plugin.addCommand(command));
}

/**
 * The commands of one category. For the Ambience category, the ids are those from when it was the only one,
 * so existing hotkeys keep working. The music has its own playback commands above.
 */
function getCategoryCommands(
	plugin: MinstrelPlugin,
	category: Category
): Command[] {
	const { id, name } = category;
	const volumeCommands: Command[] = [
		{
			id: `${id}-volume-up`,
			name: `${name} volume up`,
			callback: () => plugin.changeCategoryVolume(id, VOLUME_STEP),
		},
		{
			id: `${id}-volume-down`,
			name: `${name} volume down`,
			callback: () => plugin.changeCategoryVolume(id, -VOLUME_STEP),
		},
	];
	if (isMusicCategory(category)) {
		return volumeCommands;
	}
	return [
		{
			id: `switch-${id}`,
			name: `Switch ${name}`,
			callback: () => new PlaylistSuggestModal(plugin, category).open(),
		},
		{
			id: `toggle-${id}`,
			name: `Play/Pause ${name}`,
			callback: () => plugin.toggleCategory(id),
		},
		{
			id: `stop-${id}`,
			name: `Turn off ${name}`,
			callback: () => plugin.selectPlaylist(id, ""),
		},
		...volumeCommands,
	];
}

/**
 * Keeps the commands of each category, and one "Play playlist: <name>" or "Play scene: <name>" command per
 * playlist and scene, so each can have its own hotkey.
 */
export class DynamicCommands {
	private plugin: MinstrelPlugin;
	/** The registered commands' ids, with the name each was registered with */
	private registered = new Map<string, string>();

	constructor(plugin: MinstrelPlugin) {
		this.plugin = plugin;
	}

	/**
	 * Adds the commands of new categories, playlists and scenes, and drops those of removed ones. When one was renamed
	 * its commands are replaced, since a command's name can't change. Call it whenever they may have changed.
	 */
	sync() {
		const { plugin } = this;
		const { settings } = plugin;
		const wanted = new Map<string, Command>();
		settings.categories
			.flatMap((category) => getCategoryCommands(plugin, category))
			.forEach((command) => wanted.set(command.id, command));
		settings.scenes.forEach((scene) => {
			const id = `play-scene-${scene.id}`;
			wanted.set(id, {
				id,
				name: `Play scene: ${scene.name}`,
				callback: () => plugin.playScene(scene.id),
			});
		});
		getPlayablePlaylists(settings).forEach((playlist) => {
			const id = `play-playlist-${playlist.id}`;
			wanted.set(id, {
				id,
				name: `Play playlist: ${playlist.name}`,
				callback: () => plugin.playPlaylist(playlist.id),
			});
		});

		this.registered.forEach((name, id) => {
			if (wanted.get(id)?.name !== name) {
				removeCommand(plugin.app, `${plugin.manifest.id}:${id}`);
				this.registered.delete(id);
			}
		});

		wanted.forEach((command, id) => {
			if (!this.registered.has(id)) {
				// Obsidian changes the object it's given: it adds the plugin's id and name
				plugin.addCommand({ ...command });
				this.registered.set(id, command.name);
			}
		});
	}
}
