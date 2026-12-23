import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "../ui/Button";
import { PasswordInput } from "../ui/PasswordInput";
import * as sharing from "../../ipc/sharing";
import type { ConnectionParams } from "../../ipc/types";

const EXPIRY_OPTIONS = [
  { label: "Never", value: "" },
  { label: "1 hour", value: String(60 * 60) },
  { label: "24 hours", value: String(60 * 60 * 24) },
  { label: "7 days", value: String(60 * 60 * 24 * 7) },
];

/** Shares a file on this Mac, or — when `device` is given — a file on that device. */
export function CreateShareModal({
  onClose,
  onCreated,
  device,
}: {
  onClose: () => void;
  onCreated: () => void;
  device?: { connection: ConnectionParams; remotePath: string; label: string };
}) {
  const [sourcePath, setSourcePath] = useState("");
  const [password, setPassword] = useState("");
  const [expiresInSecs, setExpiresInSecs] = useState("");
  const [downloadLimit, setDownloadLimit] = useState("");
  const [status, setStatus] = useState<"idle" | "creating" | "error">("idle");
  const [error, setError] = useState("");

  async function handleCreate() {
    setStatus("creating");
    setError("");
    try {
      const options = {
        password: password || undefined,
        expiresInSecs: expiresInSecs ? Number(expiresInSecs) : undefined,
        downloadLimit: downloadLimit ? Number(downloadLimit) : undefined,
      };
      if (device) await sharing.createShareFromDevice(device.connection, device.remotePath, options);
      else await sharing.createShare({ sourcePath, ...options });
      onCreated();
      onClose();
    } catch (e) {
      setStatus("error");
      setError(String(e));
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-sm overflow-auto rounded-lg border border-border-default bg-bg-overlay p-4 shadow-[var(--shadow-2)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-text-primary">Create share</h2>
          <button onClick={onClose} className="text-text-tertiary hover:text-text-primary">
            <X size={14} />
          </button>
        </div>

        <div className="space-y-2.5">
          {device ? (
            <div className="break-all font-mono text-[12px] text-text-secondary">{device.label}</div>
          ) : (
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Local file path</span>
              <input
                value={sourcePath}
                onChange={(e) => setSourcePath(e.target.value)}
                placeholder="~/Documents/flight_log.bin"
                className="w-full rounded-md border border-border-default bg-bg-base px-2.5 py-1.5 font-mono text-[12px] text-text-primary outline-none focus:border-accent"
              />
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Password (optional)</span>
            <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Leave blank for no password" />
          </label>
          <div className="flex gap-2">
            <label className="flex-1">
              <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Expires</span>
              <select
                value={expiresInSecs}
                onChange={(e) => setExpiresInSecs(e.target.value)}
                className="w-full rounded-md border border-border-default bg-bg-base px-2.5 py-1.5 text-[12px] text-text-primary outline-none focus:border-accent"
              >
                {EXPIRY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="w-28">
              <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Download limit</span>
              <input
                type="number"
                min={1}
                value={downloadLimit}
                onChange={(e) => setDownloadLimit(e.target.value)}
                placeholder="∞"
                className="w-full rounded-md border border-border-default bg-bg-base px-2.5 py-1.5 text-[12px] text-text-primary outline-none focus:border-accent"
              />
            </label>
          </div>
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
          <Button
            variant="primary"
            size="sm"
            disabled={(!device && !sourcePath) || status === "creating"}
            onClick={handleCreate}
            icon={status === "creating" ? <Loader2 size={13} className="animate-spin" /> : undefined}
          >
            {status === "creating" ? "Creating…" : "Create share"}
          </Button>
        </div>
      </div>
    </div>
  );
}
