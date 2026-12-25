/**
 * Whether a vault path is the given folder or anywhere inside it. "/" (or "") is the vault root.
 */
export function isPathInFolder(path: string, folderPath: string): boolean {
	const folder = folderPath.replace(/\/+$/, "");
	return folder === "" || path === folder || path.startsWith(`${folder}/`);
}

/**
 * Where a file or folder ends up after `oldPath` was renamed or moved to `newPath`.
 * Paths other than `oldPath` and what's inside it are returned unchanged.
 */
export function movePath(
	path: string,
	oldPath: string,
	newPath: string
): string {
	return path === oldPath || path.startsWith(`${oldPath}/`)
		? newPath + path.slice(oldPath.length)
		: path;
}
