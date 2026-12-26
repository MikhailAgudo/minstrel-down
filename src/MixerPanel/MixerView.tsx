import React from "react";
import { ItemView, Platform, WorkspaceLeaf } from "obsidian";
import type MinstrelPlugin from "main";
import MixerPanel from "src/MixerPanel/MixerPanel";
import renderInPlugin from "src/React/renderInPlugin";

export const MIXER_VIEW_TYPE = "minstrel-mixer";

export const MIXER_ICON = "sliders-horizontal";

/**
 * The mixer panel, pinned in the sidebar.
 */
export class MixerView extends ItemView {
	/** It's a sidebar panel rather than a place to go back to */
	navigation = false;
	private plugin: MinstrelPlugin;
	private removeContent?: () => void;

	constructor(plugin: MinstrelPlugin, leaf: WorkspaceLeaf) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType() {
		return MIXER_VIEW_TYPE;
	}

	getDisplayText() {
		return "Minstrel mixer";
	}

	getIcon() {
		return MIXER_ICON;
	}

	async onOpen() {
		this.removeContent = renderInPlugin(
			this.plugin,
			this.contentEl,
			<MixerPanel
				isPinned
				// Without a status bar there's nowhere else to open it
				onTogglePin={
					Platform.isMobile ? undefined : () => this.plugin.unpinMixer()
				}
			/>
		);
	}

	async onClose() {
		this.removeContent?.();
	}
}
