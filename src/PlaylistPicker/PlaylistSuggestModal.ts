import { FuzzyMatch, FuzzySuggestModal } from "obsidian";
import type MinstrelPlugin from "main";
import { createPlaylist, getPlayablePlaylists } from "src/Playlists";
import { Playlist } from "src/Types/Interfaces";

/** Picks the music playlist, or the playlist that plays as ambience */
export type PlaylistPickerMode = "music" | "ambience";

/** Stands for "no ambience" in the ambience picker */
const AMBIENCE_OFF = createPlaylist("", "Off (no ambience)");

/**
 * Searchable list of playlists, opened by the "Switch playlist" and "Switch ambience" commands.
 */
export default class PlaylistSuggestModal extends FuzzySuggestModal<Playlist> {
	private plugin: MinstrelPlugin;
	private mode: PlaylistPickerMode;

	constructor(plugin: MinstrelPlugin, mode: PlaylistPickerMode = "music") {
		super(plugin.app);
		this.plugin = plugin;
		this.mode = mode;
		this.setPlaceholder(
			mode === "music"
				? "Switch to playlist..."
				: "Play as ambience..."
		);
		this.emptyStateText = "No playlists. Add one in the Minstrel settings.";
	}

	private get selectedId(): string {
		return this.mode === "music"
			? this.plugin.settings.playlist
			: this.plugin.settings.ambiencePlaylist;
	}

	getItems(): Playlist[] {
		const playlists = getPlayablePlaylists(this.plugin.settings);
		if (this.mode === "ambience" && this.plugin.settings.ambiencePlaylist) {
			return [...playlists, AMBIENCE_OFF];
		}
		return playlists;
	}

	getItemText(playlist: Playlist): string {
		return playlist.name;
	}

	renderSuggestion(match: FuzzyMatch<Playlist>, el: HTMLElement) {
		super.renderSuggestion(match, el);
		if (match.item.id && match.item.id === this.selectedId) {
			el.createSpan({
				cls: "minstrel-playlist-current",
				text: " (playing)",
			});
		}
	}

	onChooseItem(playlist: Playlist) {
		if (this.mode === "music") {
			this.plugin.selectPlaylist(playlist.id);
		} else {
			this.plugin.selectAmbience(playlist.id);
		}
	}
}
