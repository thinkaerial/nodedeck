import { vi } from "vitest";

type Args = Record<string, unknown> | undefined;
type Handler = (args: Args) => unknown;

/** List commands always return an array on the real backend. */
const defaults = (): Record<string, Handler> =>
  Object.fromEntries(["db_list_devices", "db_list_groups", "db_list_audit_log", "task_list", "share_list"].map((c) => [c, () => []]));

let handlers = defaults();

/** Stands in for the Rust side: commands without a handler resolve to undefined. */
export const invoke = vi.fn(async (command: string, args?: Args) => handlers[command]?.(args));

export const listen = vi.fn(async () => () => {});

export function mockCommands(next: Record<string, Handler>) {
  handlers = { ...handlers, ...next };
}

export function callsTo(command: string) {
  return invoke.mock.calls.filter(([name]) => name === command).map(([, args]) => args);
}

export function resetTauri() {
  handlers = defaults();
  invoke.mockClear();
}
