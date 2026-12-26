import React from "react";
import { createRoot } from "react-dom/client";
import type MinstrelPlugin from "main";
import { obsidianPluginContext } from "./ObsidianPluginContext";

/**
 * Renders a React element in one of Obsidian's elements, with the plugin available through usePlugin().
 * @returns a function that removes it again
 */
export default function renderInPlugin(
	plugin: MinstrelPlugin,
	containerEl: Element,
	element: React.ReactNode
): () => void {
	const root = createRoot(containerEl);
	root.render(
		<obsidianPluginContext.Provider value={{ plugin }}>
			{element}
		</obsidianPluginContext.Provider>
	);
	return () => root.unmount();
}
