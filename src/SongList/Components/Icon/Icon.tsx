import React from "react";
import { getIcon } from "obsidian";

/**
 * One of Obsidian's (Lucide) icons, by name, such as "play" or "skip-forward". Renders an empty span for
 * an unknown name.
 */
const Icon = ({ name }: { name: string }) => {
	const icon = getIcon(name);
	const iconText = icon ? new XMLSerializer().serializeToString(icon) : "";

	return (
		<span
			className="lucide-icon"
			dangerouslySetInnerHTML={{
				__html: iconText,
			}}
		></span>
	);
};

export default Icon;
