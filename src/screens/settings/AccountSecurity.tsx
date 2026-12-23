import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { PasswordInput } from "../../components/ui/PasswordInput";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import * as auth from "../../ipc/auth";
import { endSession } from "../../lib/endSession";

/** Change-password and delete-account controls for the signed-in account. */
export function AccountSecurity({ username }: { username: string | null }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState("");

  async function changePassword() {
    setResult(null);
    if (next.length < 8) return setResult({ ok: false, text: "New password must be at least 8 characters" });
    if (next !== confirm) return setResult({ ok: false, text: "New passwords don't match" });
    setBusy(true);
    try {
      await auth.changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setResult({ ok: true, text: "Password changed" });
    } catch (e) {
      setResult({ ok: false, text: String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount(password: string) {
    setDeleteError("");
    try {
      await auth.deleteAccount(password);
    } catch (e) {
      setDeleteError(String(e));
      return;
    }
    await endSession();
  }

  function closeDelete() {
    setDeleting(false);
    setDeletePassword("");
  }

  return (
    <>
      <form
        className="space-y-2 px-3 py-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void changePassword();
        }}
      >
        <div className="text-[13px] text-text-primary">Change password</div>
        <div className="grid grid-cols-3 gap-2">
          <PasswordInput aria-label="Current password" placeholder="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          <PasswordInput aria-label="New password" placeholder="New password" value={next} onChange={(e) => setNext(e.target.value)} />
          <PasswordInput aria-label="Confirm new password" placeholder="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[11px] ${result?.ok ? "text-status-online" : "text-status-error"}`}>{result?.text}</span>
          <Button size="sm" variant="secondary" type="submit" disabled={busy || !current || !next || !confirm}>
            Change password
          </Button>
        </div>
      </form>

      <div className="flex items-center justify-between gap-3 px-3 py-2.5">
        <div>
          <div className="text-[13px] text-text-primary">Delete account</div>
          <div className="text-[11px] text-text-tertiary">Permanently removes this account and all of its data</div>
          {deleteError && <div className="text-[11px] text-status-error">{deleteError}</div>}
        </div>
        <Button size="sm" variant="danger" onClick={() => setDeleting(true)}>
          Delete account…
        </Button>
      </div>

      {deleting && (
        <ConfirmModal
          title={`Delete account ${username ?? ""}?`}
          confirmLabel="Delete everything"
          disabled={!deletePassword}
          onClose={closeDelete}
          onConfirm={() => void deleteAccount(deletePassword)}
        >
          <p className="mb-2">
            All of this account's devices, saved credentials, groups, tasks, shares and history are deleted. This can't be
            undone.
          </p>
          <PasswordInput
            aria-label="Password to confirm deletion"
            placeholder="Enter your password to confirm"
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
          />
        </ConfirmModal>
      )}
    </>
  );
}
