import type MinstrelPlugin from "main";
import { useObsidianPluginContext } from "../Context/ObsidianPluginContext";

/**
 * The plugin instance. The song list view always provides it.
 */
const usePlugin = (): MinstrelPlugin => {
	const { plugin } = useObsidianPluginContext();
	if (!plugin) {
		throw new Error("Minstrel: the plugin is missing from the view context");
	}
	return plugin;
};

export default usePlugin;
