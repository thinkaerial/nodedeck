import type { ConnectionParams } from "../ipc/types";

export function authLabel(connection: ConnectionParams) {
  if (connection.use_agent) return "SSH agent";
  return connection.private_key_path ? "SSH key" : "Password";
}
