import React from "react";
import { ItemView, WorkspaceLeaf } from "obsidian";
import { Root, createRoot } from "react-dom/client";
import ReactApp from "../React/Components/App/App";
import { obsidianPluginContext } from "../React/Context/ObsidianPluginContext";
import type MinstrelPlugin from "../main";

/** Kept from earlier versions so views saved in the workspace still open */
export const MY_MUSIC_VIEW_TYPE = "soundscapes-react-view";

/**
 * The My Music view: player controls, search and the full song list.
 */
export class MyMusicView extends ItemView {
	root: Root | null = null;
	plugin: MinstrelPlugin;

	constructor(plugin: MinstrelPlugin, leaf: WorkspaceLeaf) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType() {
		return MY_MUSIC_VIEW_TYPE;
	}

	getDisplayText() {
		return "Minstrel: My Music";
	}

	getIcon() {
		return "music";
	}

	async onOpen() {
		this.root = createRoot(this.containerEl.children[1]);
		this.root.render(
			<obsidianPluginContext.Provider value={{ plugin: this.plugin }}>
				<ReactApp />
			</obsidianPluginContext.Provider>
		);
		this.containerEl.addClass("minstrel-mymusic");
	}

	async onClose() {
		this.root?.unmount();
	}
}
