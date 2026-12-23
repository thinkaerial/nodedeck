import type { RealDevice } from "../state/realDevices";
import type { DbDevice } from "../ipc/db";

export function dbDevice(overrides: Partial<DbDevice> = {}): DbDevice {
  return {
    id: "d1",
    alias: "pi-one",
    device_type: "raspberry_pi",
    ip: "10.0.0.5",
    hostname: "pi-one",
    mac_vendor: null,
    group_id: null,
    tags: [],
    ssh_port: 22,
    username: "pi",
    password: "secret",
    private_key_path: null,
    private_key_passphrase: null,
    use_agent: false,
    ...overrides,
  };
}

export function realDevice(overrides: Partial<RealDevice> = {}): RealDevice {
  return {
    id: "d1",
    alias: "pi-one",
    deviceType: "raspberry_pi",
    status: "online",
    ip: "10.0.0.5",
    hostname: "pi-one",
    groupId: "grp-real",
    tags: [],
    lastSeen: "just now",
    sshPort: 22,
    isReal: true,
    connection: { host: "10.0.0.5", port: 22, username: "pi", password: "secret", use_agent: false },
    ...overrides,
  };
}
