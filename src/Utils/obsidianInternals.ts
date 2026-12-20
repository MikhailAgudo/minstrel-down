import { App } from "obsidian";

/**
 * Parts of Obsidian that aren't in its public API, but that plugins widely rely on.
 * Kept in one place so they're easy to find if Obsidian changes them. Every call is optional-chained,
 * so a missing internal does nothing instead of throwing.
 */
interface AppInternals {
	commands?: { removeCommand?(id: string): void };
	setting?: { open?(): void; openTabById?(id: string): void };
}

function internals(app: App): AppInternals {
	return app as unknown as AppInternals;
}

/**
 * Unregisters a command, for example the "Play playlist" command of a removed playlist.
 * @param fullId the plugin id and command id, as "<plugin id>:<command id>"
 */
export function removeCommand(app: App, fullId: string) {
	internals(app).commands?.removeCommand?.(fullId);
}

/**
 * Opens Obsidian's settings at a plugin's tab.
 */
export function openPluginSettings(app: App, pluginId: string) {
	const setting = internals(app).setting;
	setting?.open?.();
	setting?.openTabById?.(pluginId);
}
