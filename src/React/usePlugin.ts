import type MinstrelPlugin from "main";
import { useObsidianPluginContext } from "./ObsidianPluginContext";

/**
 * The plugin instance. Everything rendered with renderInPlugin() has it.
 */
const usePlugin = (): MinstrelPlugin => {
	const { plugin } = useObsidianPluginContext();
	if (!plugin) {
		throw new Error("Minstrel: the plugin is missing: render this with renderInPlugin()");
	}
	return plugin;
};

export default usePlugin;
