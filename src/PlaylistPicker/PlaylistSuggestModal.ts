import { FuzzyMatch, FuzzySuggestModal } from "obsidian";
import type MinstrelPlugin from "main";
import { createPlaylist, getPlayablePlaylists } from "src/Playlists";
import { Playlist, PlaylistRole } from "src/Types/Interfaces";

/** Stands for "no ambience" in the ambience picker */
const AMBIENCE_OFF = createPlaylist("", "Off (no ambience)");

/**
 * Searchable list of playlists, opened by the "Switch playlist" and "Switch ambience" commands.
 */
export default class PlaylistSuggestModal extends FuzzySuggestModal<Playlist> {
	private plugin: MinstrelPlugin;
	/** Whether this picks the music playlist or the ambience */
	private role: PlaylistRole;

	constructor(plugin: MinstrelPlugin, role: PlaylistRole = "music") {
		super(plugin.app);
		this.plugin = plugin;
		this.role = role;
		this.setPlaceholder(
			role === "music"
				? "Switch to playlist..."
				: "Play as ambience..."
		);
		this.emptyStateText = "No playlists. Add one in the Minstrel settings.";
	}

	private get selectedId(): string {
		return this.role === "music"
			? this.plugin.settings.playlist
			: this.plugin.settings.ambiencePlaylist;
	}

	getItems(): Playlist[] {
		const playlists = getPlayablePlaylists(this.plugin.settings);
		if (this.role === "ambience" && this.plugin.settings.ambiencePlaylist) {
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
				text: " (selected)",
			});
		}
	}

	onChooseItem(playlist: Playlist) {
		if (this.role === "music") {
			this.plugin.selectPlaylist(playlist.id);
		} else {
			this.plugin.selectAmbience(playlist.id);
		}
	}
}
