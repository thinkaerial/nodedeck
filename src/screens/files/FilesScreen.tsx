import { useEffect, useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { Folder, File as FileIcon, ChevronRight, CornerLeftUp, Home, Upload, Download, Loader2, X, Pause, Play, Share2 } from "lucide-react";
import { useDevice, useDeviceConnection } from "../../lib/useDevice";
import { Button } from "../../components/ui/Button";
import { listDir as sftpListDir } from "../../ipc/sftp";
import { execCommand } from "../../ipc/ssh";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { CreateShareModal } from "../../components/shares/CreateShareModal";
import { joinPath, parentPath, crumbs } from "../../lib/paths";
import { useTransfersStore, type Transfer } from "../../state/transfers";
import * as localfs from "../../ipc/localfs";
import type { SftpEntry } from "../../ipc/types";
import { useFilesBrowserStore } from "../../state/filesBrowser";

function formatBytes(bytes: number | null) {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

interface Row {
  name: string;
  type: "dir" | "file";
  size: string;
}

type Side = "local" | "remote";

const DRAG_TYPE = "application/x-nodedeck-file";

function Pane({
  side,
  onDropFile,
  title,
  path,
  rows,
  loading,
  error,
  selected,
  onSelect,
  onEnterDir,
  onNavigate,
  onHome,
}: {
  side: Side;
  /** A file dragged over from the other pane. */
  onDropFile: (name: string) => void;
  title: string;
  path: string;
  rows: Row[];
  loading?: boolean;
  error?: string | null;
  selected: string | null;
  onSelect: (name: string, type: "dir" | "file") => void;
  onEnterDir?: (name: string) => void;
  onNavigate: (path: string) => void;
  onHome: () => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  const acceptsDrag = (e: DragEvent) => e.dataTransfer.types.includes(DRAG_TYPE);

  function handleDrop(e: DragEvent) {
    setDragOver(false);
    if (!acceptsDrag(e)) return;
    e.preventDefault();
    const dragged: { side: Side; name: string } = JSON.parse(e.dataTransfer.getData(DRAG_TYPE));
    if (dragged.side !== side) onDropFile(dragged.name);
  }

  return (
    <div
      data-testid={`pane-${side}`}
      className={`flex min-h-0 min-w-0 flex-1 flex-col ${dragOver ? "bg-accent-soft" : ""}`}
      onDragOver={(e) => {
        if (!acceptsDrag(e)) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={handleDrop}
    >
      <div className="flex items-center gap-2 border-b border-border-subtle bg-bg-surface px-3 py-2">
        <span className="max-w-[40%] shrink-0 truncate text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">{title}</span>
        <div className="ml-auto flex min-w-0 items-center gap-1 font-mono text-[11px] text-text-tertiary">
          <button onClick={() => onNavigate(parentPath(path))} title="Up one folder" className="shrink-0 hover:text-text-primary">
            <CornerLeftUp size={12} />
          </button>
          <button onClick={onHome} title="Home folder" className="shrink-0 hover:text-text-primary">
            <Home size={12} />
          </button>
          <div className="flex min-w-0 flex-row-reverse overflow-hidden whitespace-nowrap">
            <div className="flex items-center">
              {crumbs(path).map((c) => (
                <span key={c.path} className="flex items-center">
                  <ChevronRight size={11} className="shrink-0" />
                  <button onClick={() => onNavigate(c.path)} className="hover:text-text-primary">
                    {c.label}
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {loading && (
          <div className="flex items-center gap-2 px-3 py-3 text-[12px] text-text-tertiary">
            <Loader2 size={13} className="animate-spin" /> Listing directory…
          </div>
        )}
        {error && <div className="px-3 py-3 text-[12px] text-status-error">{error}</div>}
        {!loading &&
          !error &&
          rows.map((r) => (
            <div
              key={r.name}
              draggable={r.type === "file"}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ side, name: r.name }));
                e.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => onSelect(r.name, r.type)}
              onDoubleClick={() => r.type === "dir" && onEnterDir?.(r.name)}
              className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] hover:bg-bg-hover ${
                selected === r.name ? "bg-accent-soft" : ""
              }`}
            >
              {r.type === "dir" ? (
                <Folder size={14} className="text-accent" />
              ) : (
                <FileIcon size={14} className="text-text-tertiary" />
              )}
              <span className="flex-1 truncate text-text-primary">{r.name}</span>
              <span className="font-mono text-[11px] text-text-tertiary">{r.size}</span>
            </div>
          ))}
      </div>
    </div>
  );
}

export function FilesScreen() {
  const device = useDevice();
  const connection = useDeviceConnection();

  const storedLocalPath = useFilesBrowserStore((s) => s.localPath);
  const setStoredLocalPath = useFilesBrowserStore((s) => s.setLocalPath);
  const remotePathByDevice = useFilesBrowserStore((s) => s.remotePathByDevice);
  const setStoredRemotePath = useFilesBrowserStore((s) => s.setRemotePath);

  const [localPath, setLocalPathState] = useState<string | null>(storedLocalPath);
  const [localEntries, setLocalEntries] = useState<localfs.LocalEntry[]>([]);
  const [localLoading, setLocalLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [selectedLocal, setSelectedLocal] = useState<{ name: string; type: "dir" | "file" } | null>(null);

  function setLocalPath(update: string | null | ((p: string | null) => string | null)) {
    setLocalPathState((prev) => {
      const next = typeof update === "function" ? update(prev) : update;
      if (next !== null) setStoredLocalPath(next);
      return next;
    });
  }

  const [remotePath, setRemotePathState] = useState(remotePathByDevice[device.id] ?? ".");
  function setRemotePath(next: string) {
    setRemotePathState(next);
    setStoredRemotePath(device.id, next);
  }
  const [remoteHome, setRemoteHome] = useState<string | null>(null);
  const [remoteEntries, setRemoteEntries] = useState<SftpEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRemote, setSelectedRemote] = useState<{ name: string; type: "dir" | "file" } | null>(null);
  const [overwrite, setOverwrite] = useState<{ name: string; run: () => void } | null>(null);
  const [sharePath, setSharePath] = useState<string | null>(null);
  const [shared, setShared] = useState(false);

  const allTransfers = useTransfersStore((s) => s.transfers);
  const transfers = allTransfers.filter((t) => t.deviceId === device.id);
  const completed = useTransfersStore((s) => s.completed[device.id] ?? 0);
  const startTransfer = useTransfersStore((s) => s.start);
  const pauseTransfer = useTransfersStore((s) => s.pause);
  const resumeTransfer = useTransfersStore((s) => s.resume);
  const discardTransfer = useTransfersStore((s) => s.discard);

  useEffect(() => {
    if (localPath !== null) return;
    localfs.homeDir().then((h) => setLocalPath(h ?? ".")).catch(() => setLocalPath("."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // SFTP starts in "." which has no parent to navigate to, so swap in the
  // absolute home directory.
  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    execCommand(connection, "pwd")
      .then((res) => {
        const home = res.stdout.trim();
        if (cancelled || !home.startsWith("/")) return;
        setRemoteHome(home);
        setRemotePathState((p) => (p === "." ? home : p));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [connection]);

  useEffect(() => {
    setSelectedLocal(null);
  }, [localPath]);

  useEffect(() => {
    setSelectedRemote(null);
  }, [remotePath]);

  useEffect(() => {
    if (localPath === null) return;
    let cancelled = false;
    setLocalLoading(true);
    setLocalError(null);
    localfs
      .listDir(localPath)
      .then((entries) => !cancelled && setLocalEntries(entries))
      .catch((e) => !cancelled && setLocalError(String(e)))
      .finally(() => !cancelled && setLocalLoading(false));
    return () => {
      cancelled = true;
    };
  }, [localPath, completed]);

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    sftpListDir(connection, remotePath)
      .then((entries) => {
        if (!cancelled) setRemoteEntries(entries);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connection, remotePath, completed]);

  // A listing that is loading or failed can't say whether a file would be overwritten.
  const canUpload = !!connection && !loading && !error;
  const canDownload = !!connection && !localLoading && !localError;

  function transfer(dir: "up" | "down", name: string) {
    if (!connection || localPath === null || !(dir === "up" ? canUpload : canDownload)) return;
    const args = {
      deviceId: device.id,
      connection,
      name,
      dir,
      localPath: joinPath(localPath, name),
      remotePath: joinPath(remotePath, name),
    };
    const run = () => void startTransfer(args);
    const target: { name: string }[] = dir === "up" ? remoteEntries : localEntries;
    if (target.some((e) => e.name === name)) setOverwrite({ name, run });
    else run();
  }

  function handleUpload() {
    if (selectedLocal?.type === "file") transfer("up", selectedLocal.name);
  }

  function handleDownload() {
    if (selectedRemote?.type === "file") transfer("down", selectedRemote.name);
  }

  const localRows: Row[] = localEntries.map((e) => ({
    name: e.name,
    type: e.is_dir ? "dir" : "file",
    size: e.is_dir ? "—" : formatBytes(e.size),
  }));

  const remoteRows: Row[] = connection
    ? remoteEntries
        .filter((e) => e.name !== "." && e.name !== "..")
        .map((e) => ({ name: e.name, type: e.is_dir ? ("dir" as const) : ("file" as const), size: e.is_dir ? "—" : formatBytes(e.size) }))
    : [];

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-[3]">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col border-r border-border-subtle">
          <Pane
            side="local"
            onDropFile={(name) => transfer("down", name)}
            title="Local"
            path={localPath ?? "…"}
            rows={localRows}
            loading={localLoading}
            error={localError}
            selected={selectedLocal?.name ?? null}
            onSelect={(name, type) => setSelectedLocal({ name, type })}
            onEnterDir={(name) => localPath !== null && setLocalPath(joinPath(localPath, name))}
            onNavigate={setLocalPath}
            onHome={() => localfs.homeDir().then((h) => h && setLocalPath(h))}
          />
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {connection ? (
            <Pane
              side="remote"
              onDropFile={(name) => transfer("up", name)}
              title={device.alias}
              path={remotePath}
              rows={remoteRows}
              loading={loading}
              error={error}
              selected={selectedRemote?.name ?? null}
              onSelect={(name, type) => setSelectedRemote({ name, type })}
              onEnterDir={(name) => setRemotePath(joinPath(remotePath, name))}
              onNavigate={setRemotePath}
              onHome={() => setRemotePath(remoteHome ?? ".")}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center px-6 text-center text-[12px] text-text-tertiary">
              Connect this device with real SSH credentials to browse its files.
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto border-t border-border-subtle bg-bg-surface p-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">
            Transfer queue
          </span>
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              icon={<Upload size={12} />}
              disabled={!canUpload || selectedLocal?.type !== "file"}
              title={selectedLocal?.type !== "file" ? "Select a local file first" : `Upload ${selectedLocal.name}`}
              onClick={handleUpload}
            >
              Upload{selectedLocal?.type === "file" ? ` "${selectedLocal.name}"` : ""}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<Download size={12} />}
              disabled={!canDownload || selectedRemote?.type !== "file"}
              title={selectedRemote?.type !== "file" ? "Select a remote file first" : `Download ${selectedRemote.name}`}
              onClick={handleDownload}
            >
              Download{selectedRemote?.type === "file" ? ` "${selectedRemote.name}"` : ""}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<Share2 size={12} />}
              disabled={!connection || selectedRemote?.type !== "file"}
              title={selectedRemote?.type !== "file" ? "Select a remote file first" : `Share ${selectedRemote.name}`}
              onClick={() => {
                if (selectedRemote) setSharePath(joinPath(remotePath, selectedRemote.name));
                setShared(false);
              }}
            >
              Share
            </Button>
          </div>
        </div>
        {shared && (
          <div className="mb-1.5 text-[11px] text-status-online">
            Share link created —{" "}
            <Link to="/shares" className="underline">
              open Shares
            </Link>
          </div>
        )}
        {transfers.length === 0 ? (
          <div className="text-[11px] text-text-tertiary">
            Drag a file to the other pane, or select it and use Upload or Download. Folders open on double-click.
          </div>
        ) : (
          <div className="space-y-1.5">
            {transfers.map((t) => (
              <TransferRow
                key={t.id}
                transfer={t}
                onPause={() => void pauseTransfer(t.id)}
                onResume={() => void resumeTransfer(t.id, connection)}
                onDiscard={() => discardTransfer(t.id)}
              />
            ))}
          </div>
        )}
      </div>
      {sharePath !== null && connection && (
        <CreateShareModal
          device={{ connection, remotePath: sharePath, label: `${device.alias}: ${sharePath}` }}
          onClose={() => setSharePath(null)}
          onCreated={() => setShared(true)}
        />
      )}
      {overwrite && (
        <ConfirmModal
          title={`Overwrite ${overwrite.name}?`}
          confirmLabel="Overwrite"
          onClose={() => setOverwrite(null)}
          onConfirm={overwrite.run}
        >
          A file with this name already exists at the destination.
        </ConfirmModal>
      )}
    </div>
  );
}

function TransferRow({
  transfer,
  onPause,
  onResume,
  onDiscard,
}: {
  transfer: Transfer;
  onPause: () => void;
  onResume: () => void;
  onDiscard: () => void;
}) {
  const { status } = transfer;
  const pct = transfer.total > 0 ? Math.round((transfer.sent / transfer.total) * 100) : status === "done" ? 100 : 0;
  const iconButton = "shrink-0 text-text-tertiary hover:text-text-primary disabled:opacity-40";
  return (
    <div className="flex items-center gap-2 text-[12px]">
      {transfer.dir === "up" ? (
        <Upload size={12} className="text-accent shrink-0" />
      ) : (
        <Download size={12} className="text-status-online shrink-0" />
      )}
      <span className="w-40 shrink-0 truncate text-text-primary">{transfer.name}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-surface-2">
        <div
          className={`h-full rounded-full ${status === "error" ? "bg-status-error" : "bg-accent"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="w-14 shrink-0 text-right font-mono text-[11px] text-text-tertiary">
        {status === "error" ? "err" : status === "paused" ? `II ${pct}%` : `${pct}%`}
      </span>
      {status === "running" && (
        <button onClick={onPause} disabled={transfer.pausing} title="Pause" className={iconButton}>
          <Pause size={12} />
        </button>
      )}
      {(status === "paused" || status === "error") && (
        <button onClick={onResume} title={status === "error" ? "Retry" : "Resume"} className={iconButton}>
          <Play size={12} />
        </button>
      )}
      <button onClick={onDiscard} title={status === "done" ? "Dismiss" : "Discard"} className={iconButton}>
        <X size={12} />
      </button>
      {status === "error" && (
        <span className="w-40 shrink-0 truncate text-[11px] text-status-error" title={transfer.error}>
          {transfer.error}
        </span>
      )}
    </div>
  );
}
