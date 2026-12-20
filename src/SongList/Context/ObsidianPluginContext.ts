import { createContext, useContext } from "react";
import type MinstrelPlugin from "main";

interface ObsidianPluginContext {
	plugin: MinstrelPlugin | null;
}

export const obsidianPluginContext = createContext<ObsidianPluginContext>({
	plugin: null,
});

export const useObsidianPluginContext = (): ObsidianPluginContext => {
	return useContext(obsidianPluginContext);
};
