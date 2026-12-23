import { useEffect, useState } from "react";
import { Plus, RotateCcw, ListChecks, X, Loader2, Play, Trash2 } from "lucide-react";
import { Card, CardHeader } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { useRealDevicesStore } from "../../state/realDevices";
import { listGroups, type DbGroup } from "../../ipc/groups";
import * as tasksApi from "../../ipc/tasks";
import type { TaskType, TaskWithRuns, TaskRunStatus } from "../../ipc/tasks";

const STATUS_VARIANT: Record<TaskRunStatus, "neutral" | "accent" | "success" | "warning" | "error"> = {
  queued: "neutral",
  running: "accent",
  success: "success",
  failed: "error",
  skipped: "warning",
};

const TASK_TYPE_LABEL: Record<TaskType, string> = {
  run_command: "Run command",
  restart_service: "Restart service",
  check_disk: "Check disk space",
  collect_diagnostics: "Collect diagnostics",
  download_logs: "Download logs",
  upload_file: "Upload file",
};

const SERVICE_NAME = /^[A-Za-z0-9_][A-Za-z0-9@_.:-]*$/;
const LOCAL_PATH = /^(\/|~\/|[A-Za-z]:[\\/])/;

function NewTaskModal({ onClose, onCreated }: { onClose: () => void; onCreated: (taskId: string) => void }) {
  const devices = useRealDevicesStore((s) => s.devices);
  const [name, setName] = useState("");
  const [taskType, setTaskType] = useState<TaskType>("collect_diagnostics");
  const [command, setCommand] = useState("");
  const [service, setService] = useState("");
  const [remotePath, setRemotePath] = useState("");
  const [localPath, setLocalPath] = useState("");
  const [selectedDevices, setSelectedDevices] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [groups, setGroups] = useState<DbGroup[]>([]);

  useEffect(() => {
    listGroups().then(setGroups).catch(() => {});
  }, []);

  const tags = [...new Set(devices.flatMap((d) => d.tags))].sort();

  /** Replaces the selection with every device in a group, or carrying a tag. */
  function selectBy(value: string) {
    const [kind, key] = [value.slice(0, value.indexOf(":")), value.slice(value.indexOf(":") + 1)];
    const matches = devices.filter(
      (d) => kind === "all" || (kind === "group" && d.groupId === key) || (kind === "tag" && d.tags.includes(key)),
    );
    setSelectedDevices(new Set(matches.map((d) => d.id)));
  }

  const destructive = taskType === "restart_service" || taskType === "run_command";

  function toggleDevice(id: string) {
    setSelectedDevices((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function config(): Record<string, unknown> {
    switch (taskType) {
      case "run_command":
        return { command };
      case "restart_service":
        return { service };
      case "download_logs":
        return { remote_path: remotePath, local_path: localPath };
      case "upload_file":
        return { local_path: localPath, remote_path: remotePath };
      default:
        return {};
    }
  }

  async function handleCreate() {
    setError("");
    setBusy(true);
    try {
      const { task } = await tasksApi.createTask(
        name || TASK_TYPE_LABEL[taskType],
        taskType,
        config(),
        Array.from(selectedDevices),
      );
      onCreated(task.id);
      onClose();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }

  const needsPaths = taskType === "download_logs" || taskType === "upload_file";
  const invalid =
    taskType === "restart_service" && service && !SERVICE_NAME.test(service)
      ? "Service names can only contain letters, digits and @ _ . : -"
      : needsPaths && localPath && !LOCAL_PATH.test(localPath)
        ? "Local path must be absolute or start with ~/"
        : "";
  const canSubmit =
    selectedDevices.size > 0 &&
    !invalid &&
    (taskType !== "run_command" || command.trim()) &&
    (taskType !== "restart_service" || service) &&
    (!needsPaths || (remotePath.trim() && localPath.trim()));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-md overflow-auto rounded-lg border border-border-default bg-bg-overlay p-4 shadow-[var(--shadow-2)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-text-primary">New fleet task</h2>
          <button onClick={onClose} className="text-text-tertiary hover:text-text-primary">
            <X size={14} />
          </button>
        </div>

        <div className="space-y-2.5">
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Name (optional)</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder={TASK_TYPE_LABEL[taskType]} />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Task type</span>
            <select value={taskType} onChange={(e) => {
                setTaskType(e.target.value as TaskType);
                setConfirming(false);
              }} className={inputCls}>
              {(Object.keys(TASK_TYPE_LABEL) as TaskType[]).map((t) => (
                <option key={t} value={t}>
                  {TASK_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>

          {taskType === "run_command" && (
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Command</span>
              <input value={command} onChange={(e) => setCommand(e.target.value)} placeholder="df -h" className={`${inputCls} font-mono`} />
            </label>
          )}
          {taskType === "restart_service" && (
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Service name</span>
              <input value={service} onChange={(e) => setService(e.target.value)} placeholder="mavproxy.service" className={`${inputCls} font-mono`} />
            </label>
          )}
          {(taskType === "download_logs" || taskType === "upload_file") && (
            <>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Remote path</span>
                <input value={remotePath} onChange={(e) => setRemotePath(e.target.value)} className={`${inputCls} font-mono`} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Local path</span>
                <input value={localPath} onChange={(e) => setLocalPath(e.target.value)} className={`${inputCls} font-mono`} />
              </label>
            </>
          )}

          <div>
            <span className="mb-1 block text-[11px] font-medium text-text-tertiary">Target devices</span>
            {devices.length === 0 ? (
              <div className="text-[12px] text-text-tertiary">No real devices added yet.</div>
            ) : (
              <>
              <select
                aria-label="Select devices by group or tag"
                value=""
                onChange={(e) => e.target.value && selectBy(e.target.value)}
                className={`${inputCls} mb-1.5`}
              >
                <option value="">Select by group or tag…</option>
                <option value="all:">All devices</option>
                {groups.map((g) => (
                  <option key={g.id} value={`group:${g.id}`}>
                    Group: {g.name}
                  </option>
                ))}
                {tags.map((t) => (
                  <option key={t} value={`tag:${t}`}>
                    Tag: {t}
                  </option>
                ))}
              </select>
              <div className="max-h-32 space-y-1 overflow-auto rounded-md border border-border-default p-1.5">
                {devices.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 rounded px-1.5 py-1 text-[12px] hover:bg-bg-hover">
                    <input type="checkbox" checked={selectedDevices.has(d.id)} onChange={() => toggleDevice(d.id)} />
                    {d.alias}
                    <span className="font-mono text-[11px] text-text-tertiary">{d.ip}</span>
                  </label>
                ))}
              </div>
              </>
            )}
          </div>
        </div>

        {invalid && <div className="mt-2 text-[11px] text-status-error">{invalid}</div>}
        {error && <div className="mt-2 rounded-md border border-status-error/30 bg-status-error/10 px-2.5 py-1.5 text-[11px] text-status-error">{error}</div>}

        {destructive && !confirming ? (
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" disabled={!canSubmit} onClick={() => setConfirming(true)}>
              Continue — this is destructive
            </Button>
          </div>
        ) : (
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant={destructive ? "danger" : "primary"}
              size="sm"
              disabled={!canSubmit || busy}
              icon={busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
              onClick={handleCreate}
            >
              {destructive ? "Confirm & run" : "Create & run"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-md border border-border-default bg-bg-base px-2.5 py-1.5 text-[12px] text-text-primary outline-none focus:border-accent";

export function TasksScreen() {
  const devices = useRealDevicesStore((s) => s.devices);
  const [tasks, setTasks] = useState<TaskWithRuns[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);

  const [error, setError] = useState("");
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);

  function reload() {
    return tasksApi
      .listTasks()
      .then(setTasks)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    void reload();
  }, []);

  useEffect(() => {
    const unlisten = tasksApi.onTaskUpdate((taskId, runId, status) => {
      setTasks((prev) =>
        prev.map((t) =>
          t.task.id === taskId
            ? { ...t, runs: t.runs.map((r) => (r.id === runId ? { ...r, status } : r)) }
            : t,
        ),
      );
      // The event carries no output; fetch it once a run finishes.
      if (status === "success" || status === "failed") void reload();
    });
    return () => {
      unlisten.then((u) => u());
    };
  }, []);

  /** Runs without blocking the UI; progress arrives through `task:update`. */
  async function run(taskId: string, retry: boolean) {
    setError("");
    setBusy((prev) => new Set(prev).add(taskId));
    try {
      if (retry) await tasksApi.retryFailed(taskId);
      const running = tasksApi.runTask(taskId);
      await reload();
      await running;
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });
      await reload();
    }
  }

  async function handleDelete(taskId: string) {
    setError("");
    try {
      await tasksApi.deleteTask(taskId);
    } catch (e) {
      setError(String(e));
    }
    await reload();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-[14px] font-semibold">Tasks & Automation</h1>
        <Button variant="primary" size="sm" icon={<Plus size={13} />} onClick={() => setShowNew(true)} disabled={devices.length === 0}>
          New task
        </Button>
      </div>

      {error && <div className="text-[12px] text-status-error">{error}</div>}

      {loading ? (
        <div className="flex items-center gap-2 px-3 py-4 text-[12px] text-text-tertiary">
          <Loader2 size={13} className="animate-spin" /> Loading…
        </div>
      ) : tasks.length === 0 ? (
        <EmptyState
          icon={<ListChecks size={18} />}
          title="No tasks yet"
          detail={devices.length === 0 ? "Add a real device first." : 'Click "New task" to run something across your fleet.'}
        />
      ) : (
        tasks.map(({ task, runs }) => (
          <Card key={task.id}>
            <CardHeader
              title={task.name}
              subtitle={`${TASK_TYPE_LABEL[task.task_type]}${task.destructive ? " · destructive" : ""}`}
              action={
                <div className="flex gap-1">
                  {runs.some((r) => r.status === "failed") && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={busy.has(task.id) ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                      disabled={busy.has(task.id)}
                      onClick={() => run(task.id, true)}
                    >
                      Retry failed
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 size={12} />}
                    title="Delete task"
                    disabled={busy.has(task.id)}
                    onClick={() => setDeleting({ id: task.id, name: task.name })}
                  />
                </div>
              }
            />
            <div className="divide-y divide-border-subtle">
              {runs.map((r) => {
                const device = devices.find((d) => d.id === r.device_id);
                return (
                  <div key={r.id} className="px-3 py-2 text-[13px]">
                    <div className="flex items-center gap-3">
                      <span className="w-40 truncate text-text-primary">{device?.alias ?? r.device_id}</span>
                      <Badge variant={STATUS_VARIANT[r.status]}>{r.status}</Badge>
                      {r.retry_count > 0 && <span className="text-[11px] text-text-tertiary">{r.retry_count} retries</span>}
                    </div>
                    {r.result_summary && (
                      <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded bg-bg-surface-2 px-2 py-1 font-mono text-[11px] text-text-secondary">
                        {r.result_summary}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        ))
      )}

      {showNew && (
        <NewTaskModal
          onClose={() => setShowNew(false)}
          onCreated={(taskId) => void run(taskId, false)}
        />
      )}
      {deleting && (
        <ConfirmModal
          title={`Delete ${deleting.name}?`}
          confirmLabel="Delete"
          onClose={() => setDeleting(null)}
          onConfirm={() => handleDelete(deleting.id)}
        >
          This removes the task and its results.
        </ConfirmModal>
      )}
    </div>
  );
}
