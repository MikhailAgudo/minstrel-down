import { FuzzyMatch, FuzzySuggestModal } from "obsidian";
import type MinstrelPlugin from "main";
import { isMusicCategory } from "src/Categories";
import { createPlaylist, getPlayablePlaylistsIn } from "src/Playlists";
import { Category, Playlist } from "src/Types/Interfaces";

/** Stands for turning the category off */
const OFF = createPlaylist("", "Off");

/**
 * Searchable list of a category's playlists, opened by the "Switch playlist" command for the music and by
 * the "Switch <category>" commands.
 */
export default class PlaylistSuggestModal extends FuzzySuggestModal<Playlist> {
	private plugin: MinstrelPlugin;
	private category: Category;

	constructor(plugin: MinstrelPlugin, category: Category) {
		super(plugin.app);
		this.plugin = plugin;
		this.category = category;
		this.setPlaceholder(
			isMusicCategory(category)
				? "Switch to playlist..."
				: `Switch ${category.name} to...`
		);
		this.emptyStateText = `No playlists in ${category.name}. Add one in the Minstrel settings.`;
	}

	getItems(): Playlist[] {
		const playlists = getPlayablePlaylistsIn(
			this.plugin.settings,
			this.category.id
		);
		return this.category.playlist && !isMusicCategory(this.category)
			? [...playlists, OFF]
			: playlists;
	}

	getItemText(playlist: Playlist): string {
		return playlist.name;
	}

	renderSuggestion(match: FuzzyMatch<Playlist>, el: HTMLElement) {
		super.renderSuggestion(match, el);
		if (match.item.id && match.item.id === this.category.playlist) {
			el.createSpan({
				cls: "minstrel-playlist-current",
				text: " (selected)",
			});
		}
	}

	onChooseItem(playlist: Playlist) {
		this.plugin.selectPlaylist(this.category.id, playlist.id);
	}
}
