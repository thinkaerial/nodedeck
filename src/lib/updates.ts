export const RELEASES_API = "https://api.github.com/repos/thinkaerial/nodedeck/releases/latest";

/** Compares dotted versions ("v1.2.0" vs "1.10"); pre-release suffixes are ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) =>
    v
      .trim()
      .replace(/^v/i, "")
      .split(/[-+]/)[0]
      .split(".")
      .map((n) => Number(n) || 0);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

export type UpdateResult =
  | { kind: "latest" }
  | { kind: "available"; version: string; url: string }
  | { kind: "none" };

export async function checkForUpdate(currentVersion: string): Promise<UpdateResult> {
  const res = await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json" } });
  // No releases yet, or a private repository.
  if (res.status === 404) return { kind: "none" };
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const release: { tag_name?: string; html_url?: string } = await res.json();
  if (!release.tag_name || !release.html_url?.startsWith("https://github.com/")) return { kind: "none" };
  return compareVersions(release.tag_name, currentVersion) > 0
    ? { kind: "available", version: release.tag_name, url: release.html_url }
    : { kind: "latest" };
}
