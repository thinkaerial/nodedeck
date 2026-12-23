import type { ProcessRow, ServiceRow } from "../mocks/types";

export const PROCESS_COMMAND = "ps -eo pid=,pcpu=,rss=,user=,comm= --sort=-pcpu | head -100";

const UNIT_FILES_MARKER = "__UNIT_FILES__";
export const SERVICE_COMMAND = `systemctl list-units --type=service --all --no-pager --no-legend --plain; echo ${UNIT_FILES_MARKER}; systemctl list-unit-files --type=service --no-pager --no-legend`;

/** Unit names safe to put in a shell command. */
export const SERVICE_NAME = /^[A-Za-z0-9_][A-Za-z0-9@_.:-]*\.service$/;

/** Parses `ps -eo pid=,pcpu=,rss=,user=,comm=`; comm is last as it may contain spaces. */
export function parsePs(raw: string): ProcessRow[] {
  return raw
    .trim()
    .split("\n")
    .map((line) => {
      const [pid, cpu, rss, user, ...name] = line.trim().split(/\s+/);
      return {
        pid: Number(pid) || 0,
        name: name.join(" ") || "?",
        cpuPct: Number(cpu) || 0,
        ramMb: Math.round((Number(rss) || 0) / 1024),
        user: user ?? "?",
      };
    })
    .filter((p) => p.pid > 0);
}

/** Parses the output of `SERVICE_COMMAND`: running state plus the boot setting. */
export function parseServices(raw: string): ServiceRow[] {
  const [units, unitFiles = ""] = raw.split(UNIT_FILES_MARKER);
  const boot = new Map<string, string>();
  for (const line of unitFiles.trim().split("\n")) {
    const [name, state] = line.trim().split(/\s+/);
    if (name && state) boot.set(name, state);
  }
  return units
    .trim()
    .split("\n")
    .map((line) => {
      const cols = line.trim().split(/\s+/);
      const name = cols[0] ?? "";
      const sub = cols[3] ?? "";
      const status: ServiceRow["status"] = sub === "running" ? "active" : sub === "failed" ? "failed" : "inactive";
      // Instances (getty@tty1.service) are configured by their template (getty@.service).
      const state = boot.get(name) ?? boot.get(name.replace(/@.+(\.service)$/, "@$1"));
      return { name, status, enabled: state !== "disabled", boot: state };
    })
    .filter((s) => s.name.endsWith(".service"));
}
