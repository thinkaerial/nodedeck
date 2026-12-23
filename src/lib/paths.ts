export function joinPath(dir: string, name: string) {
  if (dir === ".") return name;
  return /[\\/]$/.test(dir) ? `${dir}${name}` : `${dir}/${name}`;
}

export function parentPath(path: string) {
  if (path === "/") return "/";
  // Only reached if the remote home directory couldn't be resolved.
  if (path === "." || /^\.\.(\/\.\.)*$/.test(path)) return path === "." ? ".." : `${path}/..`;
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (cut < 0) return ".";
  return cut === 0 ? "/" : path.slice(0, cut);
}

/** Clickable path segments, root first. */
export function crumbs(path: string) {
  const absolute = path.startsWith("/");
  const parts = path.split("/").filter(Boolean);
  const list = parts.map((label, i) => ({ label, path: (absolute ? "/" : "") + parts.slice(0, i + 1).join("/") }));
  return absolute ? [{ label: "/", path: "/" }, ...list] : list;
}
