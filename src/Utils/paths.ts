/**
 * Whether a vault path is the given folder or anywhere inside it. "/" (or "") is the vault root.
 */
export function isPathInFolder(path: string, folderPath: string): boolean {
	const folder = folderPath.replace(/\/+$/, "");
	return folder === "" || path === folder || path.startsWith(`${folder}/`);
}

/**
 * Where a folder ends up after `oldPath` was renamed or moved to `newPath`.
 * Folders outside `oldPath` are returned unchanged.
 */
export function moveFolderPath(
	folder: string,
	oldPath: string,
	newPath: string
): string {
	return folder === oldPath || folder.startsWith(`${oldPath}/`)
		? newPath + folder.slice(oldPath.length)
		: folder;
}
