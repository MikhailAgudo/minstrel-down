import React from "react";
import { ItemView, WorkspaceLeaf } from "obsidian";
import type MinstrelPlugin from "main";
import renderInPlugin from "src/React/renderInPlugin";
import App from "./Components/App/App";

/** Kept from earlier versions so views saved in the workspace still open */
export const SONG_LIST_VIEW_TYPE = "soundscapes-react-view";

/**
 * The song list view: player controls, search and every song of the playing playlist.
 */
export class SongListView extends ItemView {
	private plugin: MinstrelPlugin;
	private removeContent?: () => void;

	constructor(plugin: MinstrelPlugin, leaf: WorkspaceLeaf) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType() {
		return SONG_LIST_VIEW_TYPE;
	}

	getDisplayText() {
		return "Minstrel";
	}

	getIcon() {
		return "music";
	}

	async onOpen() {
		this.removeContent = renderInPlugin(
			this.plugin,
			this.containerEl.children[1],
			<App />
		);
		this.containerEl.addClass("minstrel-songlist");
	}

	async onClose() {
		this.removeContent?.();
	}
}
