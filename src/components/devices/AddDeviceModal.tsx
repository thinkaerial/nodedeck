import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, ServerCog } from "lucide-react";
import { Button } from "../ui/Button";
import { PasswordInput } from "../ui/PasswordInput";
import { testConnection } from "../../ipc/ssh";
import { listGroups, type DbGroup } from "../../ipc/groups";
import { useRealDevicesStore, NO_GROUP, type RealDevice } from "../../state/realDevices";
import { DEVICE_TYPE_LABEL } from "../../lib/deviceMeta";
import type { DeviceType } from "../../mocks/types";
import type { ConnectionParams } from "../../ipc/types";
import { cn } from "../../lib/cn";

function sameConnection(a: ConnectionParams, b: ConnectionParams) {
  return (
    a.host === b.host &&
    a.port === b.port &&
    a.username === b.username &&
    a.password === b.password &&
    (a.private_key_path ?? null) === (b.private_key_path ?? null) &&
    (a.private_key_passphrase ?? null) === (b.private_key_passphrase ?? null) &&
    a.use_agent === b.use_agent
  );
}

/** Adds a new device, or edits `device` when one is given. */
export function AddDeviceModal({
  onClose,
  initialHost,
  device,
}: {
  onClose: () => void;
  initialHost?: string;
  device?: RealDevice;
}) {
  const addDevice = useRealDevicesStore((s) => s.addDevice);
  const updateDevice = useRealDevicesStore((s) => s.updateDevice);
  const [alias, setAlias] = useState(device?.alias ?? "");
  const [deviceType, setDeviceType] = useState<DeviceType>(device?.deviceType ?? "raspberry_pi");
  const [groupId, setGroupId] = useState(device?.groupId ?? NO_GROUP);
  const [tags, setTags] = useState(device?.tags.join(", ") ?? "");
  const [host, setHost] = useState(device?.connection.host ?? initialHost ?? "");
  const [port, setPort] = useState(device?.connection.port ?? 22);
  const [username, setUsername] = useState(device?.connection.username ?? "");
  const [authMethod, setAuthMethod] = useState<"password" | "key" | "agent">(
    device?.connection.use_agent ? "agent" : device?.connection.private_key_path ? "key" : "password",
  );
  const [password, setPassword] = useState(device?.connection.password ?? "");
  const [keyPath, setKeyPath] = useState(device?.connection.private_key_path ?? "~/.ssh/id_ed25519");
  const [keyPassphrase, setKeyPassphrase] = useState(device?.connection.private_key_passphrase ?? "");
  const [status, setStatus] = useState<"idle" | "connecting" | "error">("idle");
  const [error, setError] = useState("");
  const [canSkipTest, setCanSkipTest] = useState(false);
  const [groups, setGroups] = useState<DbGroup[]>([]);
  const closed = useRef(false);

  useEffect(() => {
    closed.current = false;
    listGroups().then(setGroups).catch(() => {});
    return () => {
      closed.current = true;
    };
  }, []);

  async function handleSave(skipTest = false) {
    setStatus("connecting");
    setError("");
    setCanSkipTest(false);
    const base = { host: host.trim(), port, username: username.trim(), password: "", use_agent: false };
    const connection: ConnectionParams =
      authMethod === "key"
        ? { ...base, private_key_path: keyPath.trim(), private_key_passphrase: keyPassphrase || null }
        : authMethod === "agent"
          ? { ...base, use_agent: true }
          : { ...base, password };

    const duplicate = useRealDevicesStore
      .getState()
      .devices.find(
        (d) =>
          d.id !== device?.id &&
          d.connection.host === connection.host &&
          d.connection.port === connection.port &&
          d.connection.username === connection.username,
      );
    if (duplicate) {
      setStatus("error");
      setError(`Already saved as "${duplicate.alias}".`);
      return;
    }

    const needsTest = !device || !sameConnection(device.connection, connection);
    let hostname: string | undefined;
    if (needsTest && !skipTest) {
      try {
        const result = await testConnection(connection);
        hostname = result.output.split("\n")[1]?.trim() || connection.host;
      } catch (e) {
        setStatus("error");
        setError(String(e));
        setCanSkipTest(!!device);
        return;
      }
    }
    if (closed.current) return;

    const fields = {
      deviceType,
      groupId,
      tags: [...new Set(tags.split(",").map((t) => t.trim()).filter(Boolean))],
      ip: connection.host,
      sshPort: connection.port,
      connection,
      ...(hostname ? { hostname, status: "online" as const, lastSeen: "just now" } : {}),
    };

    try {
      if (device) {
        await updateDevice(device.id, { ...fields, alias: alias.trim() || device.alias });
      } else {
        await addDevice({
          id: crypto.randomUUID(),
          alias: alias.trim() || hostname || connection.host,
          hostname: hostname ?? connection.host,
          status: "online",
          lastSeen: "just now",
          isReal: true,
          ...fields,
        });
      }
      onClose();
    } catch (e) {
      setStatus("error");
      setError(String(e));
    }
  }

  const validPort = Number.isInteger(port) && port > 0 && port <= 65535;
  const canSubmit =
    host.trim() && username.trim() && validPort && (authMethod !== "key" || keyPath.trim()) && status !== "connecting";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-sm overflow-auto rounded-lg border border-border-default bg-bg-overlay p-4 shadow-[var(--shadow-2)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center gap-2">
          <ServerCog size={16} className="text-accent" />
          <h2 className="text-[13px] font-semibold text-text-primary">
            {device ? `Edit ${device.alias}` : "Add device — SSH connect"}
          </h2>
        </div>

        <div className="space-y-2.5">
          <Field label="Alias (optional)">
            <input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="drone-01-pi5" className={inputCls} />
          </Field>
          <div className="flex gap-2">
            <Field label="Device type" className="flex-1">
              <select value={deviceType} onChange={(e) => setDeviceType(e.target.value as DeviceType)} className={inputCls}>
                {(Object.keys(DEVICE_TYPE_LABEL) as DeviceType[]).map((t) => (
                  <option key={t} value={t}>
                    {DEVICE_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Group" className="flex-1">
              <select value={groupId} onChange={(e) => setGroupId(e.target.value)} className={inputCls}>
                <option value={NO_GROUP}>No group</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Tags (comma separated)">
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="field, pixhawk" className={inputCls} />
          </Field>
          <div className="flex gap-2">
            <Field label="Host / IP" className="flex-1">
              <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="10.104.17.161" className={inputCls} />
            </Field>
            <Field label="Port" className="w-20">
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Username">
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="pi" className={inputCls} />
          </Field>

          <div className="flex gap-1 rounded-md bg-bg-surface-2 p-0.5">
            {(["password", "key", "agent"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setAuthMethod(m)}
                className={cn(
                  "flex-1 rounded px-2 py-1 text-[12px] font-medium capitalize transition-colors",
                  authMethod === m ? "bg-bg-surface text-text-primary shadow-sm" : "text-text-tertiary hover:text-text-secondary",
                )}
              >
                {m === "password" ? "Password" : m === "key" ? "SSH key" : "SSH agent"}
              </button>
            ))}
          </div>

          {authMethod === "agent" ? (
            <p className="text-[11px] text-text-tertiary">
              Signs in with a key already loaded in your SSH agent (check with <code className="font-mono">ssh-add -l</code>).
              Nothing secret is stored.
            </p>
          ) : authMethod === "password" ? (
            <Field label="Password">
              <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          ) : (
            <>
              <Field label="Private key path">
                <input
                  value={keyPath}
                  onChange={(e) => setKeyPath(e.target.value)}
                  placeholder="~/.ssh/id_ed25519"
                  className={cn(inputCls, "font-mono")}
                />
              </Field>
              <Field label="Key passphrase (optional)">
                <PasswordInput value={keyPassphrase} onChange={(e) => setKeyPassphrase(e.target.value)} placeholder="Leave blank if none" />
              </Field>
            </>
          )}
        </div>

        {status === "error" && (
          <div className="mt-2 rounded-md border border-status-error/30 bg-status-error/10 px-2.5 py-1.5 text-[11px] text-status-error">
            {error}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          {canSkipTest && (
            <Button variant="secondary" size="sm" onClick={() => handleSave(true)}>
              Save without testing
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            disabled={!canSubmit}
            onClick={() => handleSave()}
            icon={status === "connecting" ? <Loader2 size={13} className="animate-spin" /> : undefined}
          >
            {status === "connecting" ? "Connecting…" : device ? "Save" : "Test & save"}
          </Button>
        </div>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-md border border-border-default bg-bg-base px-2.5 py-1.5 text-[12px] text-text-primary outline-none focus:border-accent";

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1 block text-[11px] font-medium text-text-tertiary">{label}</span>
      {children}
    </label>
  );
}
