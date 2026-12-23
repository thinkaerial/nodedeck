import { useEffect, useState } from "react";
import { KeyRound, ShieldAlert, ShieldCheck, ScrollText, Pencil, Loader2, Fingerprint } from "lucide-react";
import { Card, CardHeader } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { AddDeviceModal } from "../../components/devices/AddDeviceModal";
import { EmptyState } from "../../components/ui/EmptyState";
import { useRealDevicesStore, type RealDevice } from "../../state/realDevices";
import { getKnownHostKey, forgetKnownHostKey } from "../../ipc/knownHosts";
import { secretsStatus, type SecretsStatus } from "../../ipc/secrets";
import { authLabel } from "../../lib/authLabel";
import { listAuditLog } from "../../ipc/groups";
import type { DbAuditEntry } from "../../ipc/groups";

function CredentialRow({ device }: { device: RealDevice }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex items-center gap-3 px-3 py-2.5 text-[13px]">
      <KeyRound size={14} className="text-text-tertiary" />
      <span className="flex-1 truncate text-text-primary">
        {device.connection.username}@{device.connection.host}:{device.connection.port}
      </span>
      <Badge>{authLabel(device.connection)}</Badge>
      <Button size="sm" variant="ghost" icon={<Pencil size={12} />} onClick={() => setEditing(true)}>
        Edit
      </Button>
      {editing && <AddDeviceModal device={device} onClose={() => setEditing(false)} />}
    </div>
  );
}

function HostKeyRow({ device }: { device: RealDevice }) {
  const [fingerprint, setFingerprint] = useState<string | null | "loading">("loading");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getKnownHostKey(device.connection.host, device.connection.port)
      .then(setFingerprint)
      .catch(() => setFingerprint(null));
  }, [device.connection.host, device.connection.port]);

  async function handleForget() {
    setBusy(true);
    try {
      await forgetKnownHostKey(device.connection.host, device.connection.port);
      setFingerprint(null);
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3 px-3 py-2.5 text-[13px]">
      <Fingerprint size={14} className="text-text-tertiary" />
      <span className="w-40 truncate text-text-primary">{device.alias}</span>
      <span className="flex-1 truncate font-mono text-[11px] text-text-tertiary">
        {fingerprint === "loading" ? "…" : fingerprint ?? "not yet connected"}
      </span>
      {fingerprint && fingerprint !== "loading" && !confirming && (
        <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
          Forget key
        </Button>
      )}
      {confirming && (
        <>
          <span className="text-[11px] text-status-error">Only do this if you know why the key changed —</span>
          <Button size="sm" variant="danger" disabled={busy} onClick={handleForget}>
            Confirm forget
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </>
      )}
    </div>
  );
}

/** How saved passwords and passphrases are stored, as reported by the backend. */
function StorageBanner() {
  const [status, setStatus] = useState<SecretsStatus | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    secretsStatus().then(setStatus).catch((e) => setError(String(e)));
  }, []);

  const ok = status?.encrypted === true;
  return (
    <div
      className={`flex items-center gap-2 rounded-md border px-3 py-2 text-[11px] ${
        ok
          ? "border-status-online/30 bg-status-online/10 text-status-online"
          : "border-status-warning/30 bg-status-warning/10 text-status-warning"
      }`}
    >
      {ok ? <ShieldCheck size={14} className="shrink-0" /> : <ShieldAlert size={14} className="shrink-0" />}
      <span>
        {error
          ? `Couldn't check how passwords are stored: ${error}`
          : status
            ? `${status.encrypted ? "Saved passwords are encrypted." : "Saved passwords are not encrypted."} ${status.detail}`
            : "Checking how passwords are stored…"}
      </span>
    </div>
  );
}

function formatAuditTime(at: number) {
  return new Date(at * 1000).toLocaleString();
}

export function CredentialsSecurityScreen() {
  const realDevices = useRealDevicesStore((s) => s.devices);
  const [auditLog, setAuditLog] = useState<DbAuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditError, setAuditError] = useState("");

  useEffect(() => {
    listAuditLog()
      .then(setAuditLog)
      .catch((e) => setAuditError(String(e)))
      .finally(() => setAuditLoading(false));
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <StorageBanner />

      <div className="rounded-md border border-status-online/30 bg-status-online/10 px-3 py-2 text-[11px] text-status-online flex items-center gap-2">
        <ShieldCheck size={14} className="shrink-0" />
        SSH host-key verification is on. The first connection to a device trusts and saves its key
        fingerprint; if that key ever changes afterward (device reimaged — or a network attack),
        the connection is blocked until you review it below.
      </div>

      <Card>
        <CardHeader title="Devices with saved credentials" subtitle="Edit updates and re-tests the connection." />
        {realDevices.length === 0 ? (
          <EmptyState icon={<KeyRound size={18} />} title="No devices connected yet" />
        ) : (
          <div className="divide-y divide-border-subtle">
            {realDevices.map((d) => (
              <CredentialRow key={d.id} device={d} />
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Trusted SSH host keys" subtitle="One fingerprint per device, checked on every connection" />
        {realDevices.length === 0 ? (
          <EmptyState icon={<Fingerprint size={18} />} title="No devices connected yet" />
        ) : (
          <div className="divide-y divide-border-subtle">
            {realDevices.map((d) => (
              <HostKeyRow key={d.id} device={d} />
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Audit log" subtitle="Sensitive operations for this account" action={<ScrollText size={14} className="text-text-tertiary" />} />
        {auditLoading ? (
          <div className="flex items-center gap-2 px-3 py-4 text-[12px] text-text-tertiary">
            <Loader2 size={13} className="animate-spin" /> Loading…
          </div>
        ) : auditError ? (
          <div className="px-3 py-3 text-[12px] text-status-error">{auditError}</div>
        ) : auditLog.length === 0 ? (
          <EmptyState title="No sensitive operations recorded yet" />
        ) : (
          <div className="divide-y divide-border-subtle">
            {auditLog.map((a) => (
              <div key={a.id} className="px-3 py-2.5 text-[12px]">
                <span className="font-medium text-text-primary">{a.actor}</span>{" "}
                <span className="text-text-secondary">{a.action.replaceAll("_", " ")}</span>{" "}
                <span className="text-text-tertiary">
                  {a.target ? `— ${a.target} · ` : "— "}
                  {formatAuditTime(a.at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
