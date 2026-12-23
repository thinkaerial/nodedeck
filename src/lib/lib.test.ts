import { describe, expect, it, vi } from "vitest";
import { crumbs, joinPath, parentPath } from "./paths";
import { parsePs, parseServices, SERVICE_NAME } from "./remoteParsers";
import { checkForUpdate, compareVersions } from "./updates";

describe("paths", () => {
  it("joins and walks up", () => {
    expect(joinPath(".", "a")).toBe("a");
    expect(joinPath("/", "a")).toBe("/a");
    expect(joinPath("/home/pi", "a")).toBe("/home/pi/a");
    expect(parentPath("/home/pi")).toBe("/home");
    expect(parentPath("/home")).toBe("/");
    expect(parentPath("/")).toBe("/");
    expect(parentPath(".")).toBe("..");
    expect(crumbs("/home/pi").map((c) => c.path)).toEqual(["/", "/home", "/home/pi"]);
  });
});

describe("remote parsers", () => {
  it("keeps spaces in process names", () => {
    expect(parsePs("  12  3.5 2048 pi Web Content\n")).toEqual([
      { pid: 12, name: "Web Content", cpuPct: 3.5, ramMb: 2, user: "pi" },
    ]);
  });

  it("merges boot state, using the template for instances", () => {
    const rows = parseServices(
      [
        "ssh.service loaded active running OpenSSH",
        "getty@tty1.service loaded active running Getty",
        "bad.service loaded failed failed Bad",
        "__UNIT_FILES__",
        "ssh.service enabled enabled",
        "getty@.service enabled enabled",
        "bad.service disabled enabled",
      ].join("\n"),
    );
    expect(rows.map((r) => [r.name, r.status, r.boot])).toEqual([
      ["ssh.service", "active", "enabled"],
      ["getty@tty1.service", "active", "enabled"],
      ["bad.service", "failed", "disabled"],
    ]);
  });

  it("rejects service names that could reach the shell", () => {
    expect(SERVICE_NAME.test("getty@tty1.service")).toBe(true);
    for (const name of ["a.service; rm -rf /", "$(id).service", "-h.service", "a b.service"]) {
      expect(SERVICE_NAME.test(name)).toBe(false);
    }
  });
});

describe("updates", () => {
  it("compares versions numerically", () => {
    expect(compareVersions("v0.10.0", "0.9.1")).toBe(1);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.1.9", "0.2.0")).toBe(-1);
  });

  it("reports a newer release and treats 404 as none", async () => {
    const release = { tag_name: "v0.3.0", html_url: "https://github.com/thinkaerial/nodedeck/releases/v0.3.0" };
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(release)));
    vi.stubGlobal("fetch", fetchMock);
    expect(await checkForUpdate("0.2.0")).toEqual({ kind: "available", version: "v0.3.0", url: release.html_url });
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
    expect(await checkForUpdate("0.2.0")).toEqual({ kind: "none" });
    vi.unstubAllGlobals();
  });
});
