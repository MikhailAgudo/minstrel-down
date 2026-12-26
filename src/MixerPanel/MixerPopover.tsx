import React from "react";
import { Component } from "obsidian";
import type MinstrelPlugin from "main";
import MixerPanel from "src/MixerPanel/MixerPanel";
import renderInPlugin from "src/React/renderInPlugin";

/** Space kept free around the popover, in pixels */
const MARGIN = 8;

const TITLE_ID = "minstrel-mixer-popover-title";

/**
 * The mixer panel in a popover above the status bar. It shows while this component is loaded.
 */
export default class MixerPopover extends Component {
	private plugin: MinstrelPlugin;
	private buttonEl: HTMLElement;
	private onClose: () => void;
	private containerEl?: HTMLElement;

	/**
	 * @param buttonEl the button in the mini player it opens from. Clicks in the mini player don't close the
	 * popover, so both can be used together.
	 * @param onClose called when the user closes the popover some other way
	 */
	constructor(
		plugin: MinstrelPlugin,
		buttonEl: HTMLElement,
		onClose: () => void
	) {
		super();
		this.plugin = plugin;
		this.buttonEl = buttonEl;
		this.onClose = onClose;
	}

	onload() {
		const { body } = this.buttonEl.ownerDocument;
		const containerEl = body.createDiv({
			cls: "minstrel-mixer-popover",
			// Not aria-label: Obsidian would show that as a tooltip over the whole panel
			attr: { role: "dialog", "aria-labelledby": TITLE_ID, tabindex: -1 },
		});
		containerEl.createSpan({
			text: "Minstrel mixer",
			attr: { id: TITLE_ID, hidden: true },
		});
		this.containerEl = containerEl;
		const removeContent = renderInPlugin(
			this.plugin,
			containerEl.createDiv(),
			<MixerPanel
				isPinned={false}
				onTogglePin={() => {
					this.onClose();
					this.plugin.openMixer();
				}}
				onOpenSettings={this.onClose}
			/>
		);
		this.register(() => {
			removeContent();
			containerEl.remove();
		});
		this.updatePosition();
		// So Escape and Tab work right away
		containerEl.focus();

		this.registerDomEvent(window, "resize", () => this.updatePosition());
		this.registerDomEvent(document, "keydown", (event) => {
			if (event.key === "Escape") {
				this.onClose();
				this.buttonEl.focus();
			}
		});
		// Before anything reacts to the click, which may remove what was clicked from the panel
		this.registerDomEvent(
			document,
			"pointerdown",
			({ target }) => {
				const isInside =
					target instanceof Node &&
					(containerEl.contains(target) ||
						this.buttonEl.parentElement?.contains(target));
				if (!isInside) {
					this.onClose();
				}
			},
			{ capture: true }
		);
	}

	/**
	 * Above the button, with the right edges lined up unless the button is too far left for that.
	 */
	private updatePosition() {
		if (!this.containerEl) {
			return;
		}
		const button = this.buttonEl.getBoundingClientRect();
		const right = Math.min(
			window.innerWidth - button.right,
			window.innerWidth - this.containerEl.offsetWidth - MARGIN
		);
		Object.assign(this.containerEl.style, {
			right: `${Math.max(right, MARGIN)}px`,
			bottom: `${window.innerHeight - button.top + MARGIN}px`,
			maxHeight: `${button.top - 2 * MARGIN}px`,
		});
	}
}
