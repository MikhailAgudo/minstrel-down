import { FuzzyMatch, FuzzySuggestModal } from "obsidian";
import type MinstrelPlugin from "main";
import { Playlist } from "src/Types/Interfaces";

/**
 * Searchable list of playlists, opened by the "Switch playlist" command.
 */
export default class PlaylistSuggestModal extends FuzzySuggestModal<Playlist> {
	private plugin: MinstrelPlugin;

	constructor(plugin: MinstrelPlugin) {
		super(plugin.app);
		this.plugin = plugin;
		this.setPlaceholder("Switch to playlist...");
		this.emptyStateText = "No playlists. Add one in the Minstrel settings.";
	}

	getItems(): Playlist[] {
		return this.plugin.settings.playlists.filter((playlist) => playlist.folder);
	}

	getItemText(playlist: Playlist): string {
		return playlist.name;
	}

	renderSuggestion(match: FuzzyMatch<Playlist>, el: HTMLElement) {
		super.renderSuggestion(match, el);
		if (match.item.id === this.plugin.settings.playlist) {
			el.createSpan({
				cls: "minstrel-playlist-current",
				text: " (playing)",
			});
		}
	}

	onChooseItem(playlist: Playlist) {
		this.plugin.selectPlaylist(playlist.id);
	}
}
