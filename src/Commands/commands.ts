import { Notice } from "obsidian";
import type MinstrelPlugin from "main";
import PlaylistSuggestModal from "src/PlaylistPicker/PlaylistSuggestModal";
import { getPlayablePlaylists } from "src/Playlists";
import { removeCommand } from "src/Utils/obsidianInternals";

/** How much the volume commands change the volume, in percent */
const VOLUME_STEP = 5;

/**
 * Adds the plugin's fixed commands. Their ids are kept from earlier versions so existing hotkeys keep working.
 */
export function registerCommands(plugin: MinstrelPlugin) {
	const commands: { id: string; name: string; callback: () => unknown }[] = [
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
			callback: () => new PlaylistSuggestModal(plugin, "music").open(),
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

		// Volume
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
			name: "Mute/Unmute music and ambience",
			callback: () => {
				plugin.setMuted(!plugin.muted);
				new Notice(plugin.muted ? "Minstrel: Muted" : "Minstrel: Unmuted");
			},
		},

		// Ambience
		{
			id: "switch-ambience",
			name: "Switch ambience",
			callback: () => new PlaylistSuggestModal(plugin, "ambience").open(),
		},
		{
			id: "toggle-ambience",
			name: "Play/Pause ambience",
			callback: () => plugin.toggleAmbience(),
		},
		{
			id: "stop-ambience",
			name: "Turn off ambience",
			callback: () => plugin.changeAmbience(""),
		},
		{
			id: "ambience-volume-up",
			name: "Ambience volume up",
			callback: () =>
				plugin.setAmbienceVolume(
					plugin.settings.ambienceVolume + VOLUME_STEP,
					true
				),
		},
		{
			id: "ambience-volume-down",
			name: "Ambience volume down",
			callback: () =>
				plugin.setAmbienceVolume(
					plugin.settings.ambienceVolume - VOLUME_STEP,
					true
				),
		},
	];

	commands.forEach((command) => plugin.addCommand(command));
}

/**
 * Keeps one "Play playlist: <name>" command per playlist, so each playlist can have its own hotkey.
 */
export class PlaylistCommands {
	private plugin: MinstrelPlugin;
	/** The registered commands' ids, with the playlist name each was registered with */
	private registered = new Map<string, string>();

	constructor(plugin: MinstrelPlugin) {
		this.plugin = plugin;
	}

	/**
	 * Adds commands for new playlists and drops those of removed ones. A renamed playlist's command is
	 * replaced, since a command's name can't change. Call it whenever the playlists may have changed.
	 */
	sync() {
		const { plugin } = this;
		const wanted = new Map(
			getPlayablePlaylists(plugin.settings).map((playlist) => [
				`play-playlist-${playlist.id}`,
				playlist,
			])
		);

		this.registered.forEach((name, id) => {
			if (wanted.get(id)?.name !== name) {
				removeCommand(plugin.app, `${plugin.manifest.id}:${id}`);
				this.registered.delete(id);
			}
		});

		wanted.forEach((playlist, id) => {
			if (this.registered.has(id)) {
				return;
			}
			plugin.addCommand({
				id,
				name: `Play playlist: ${playlist.name}`,
				callback: () => plugin.selectPlaylist(playlist.id),
			});
			this.registered.set(id, playlist.name);
		});
	}
}
