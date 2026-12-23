import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, MemoryRouter, Outlet, Route, RouterProvider, Routes } from "react-router-dom";
import { AuthGate } from "./auth/AuthGate";
import { AppShell } from "./layout/AppShell";
import { AddDeviceModal } from "./devices/AddDeviceModal";
import { AccountSecurity } from "../screens/settings/AccountSecurity";
import { TasksScreen } from "../screens/tasks/TasksScreen";
import { FilesScreen } from "../screens/files/FilesScreen";
import { useSessionStore } from "../state/session";
import { useRealDevicesStore } from "../state/realDevices";
import { useFilesBrowserStore } from "../state/filesBrowser";
import { useTransfersStore } from "../state/transfers";
import { callsTo, mockCommands } from "../test/tauri";
import { dbDevice, realDevice } from "../test/fixtures";

beforeEach(() => {
  useSessionStore.setState({ unlocked: false, user: null });
  useRealDevicesStore.setState({ devices: [], loaded: false, loadError: null, error: null });
  useFilesBrowserStore.setState({ remotePathByDevice: {}, localPath: null });
  useTransfersStore.setState({ transfers: [], completed: {} });
});

describe("lock and account switching", () => {
  async function unlockAs(username: string) {
    const user = userEvent.setup();
    const select = await screen.findByRole("combobox");
    await user.selectOptions(select, username);
    await user.type(screen.getByPlaceholderText("Password"), "password123{Enter}");
  }

  it("keeps the app mounted while locked, and signs out before unlocking as someone else", async () => {
    mockCommands({
      auth_account_exists: () => true,
      auth_list_usernames: () => ["alice", "bob"],
      auth_verify_password: () => true,
    });
    render(
      <AuthGate>
        <input aria-label="app state" />
      </AuthGate>,
    );
    await unlockAs("alice");
    const field = await screen.findByLabelText<HTMLInputElement>("app state");
    await userEvent.type(field, "kept");

    act(() => useSessionStore.getState().setUnlocked(false));
    expect(screen.getByLabelText<HTMLInputElement>("app state").value).toBe("kept");
    await unlockAs("alice");
    expect(callsTo("auth_logout")).toHaveLength(0);

    act(() => useSessionStore.getState().setUnlocked(false));
    await unlockAs("bob");
    await waitFor(() => expect(useSessionStore.getState().user).toBe("bob"));
    expect(callsTo("auth_logout")).toHaveLength(1);
    expect(screen.getByLabelText<HTMLInputElement>("app state").value).toBe("");
  });
});

describe("device list failure", () => {
  it("shows the error with a retry instead of an empty list", async () => {
    let allow = false;
    mockCommands({
      db_list_devices: () => {
        if (!allow) throw "keychain access denied";
        return [dbDevice()];
      },
      net_port_check: () => ({ exit_code: 0 }),
    });
    const router = createMemoryRouter([
      { element: <AppShell />, children: [{ path: "/", element: <div>device list</div> }] },
    ]);
    render(<RouterProvider router={router} />);
    expect(await screen.findByText("keychain access denied")).toBeTruthy();
    expect(screen.queryByText("device list")).toBeNull();
    expect(screen.getByText("devices unavailable")).toBeTruthy();

    allow = true;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("device list")).toBeTruthy();
  });
});

describe("add device", () => {
  it("saves an SSH agent device without a password", async () => {
    mockCommands({ ssh_test_connection: () => ({ output: "pi\npi-one\nLinux", exit_code: 0 }) });
    const user = userEvent.setup();
    render(<AddDeviceModal onClose={() => {}} initialHost="10.0.0.5" />);
    await user.type(screen.getByPlaceholderText("pi"), "pi");
    await user.click(screen.getByRole("button", { name: "SSH agent" }));
    await user.click(screen.getByRole("button", { name: "Test & save" }));
    await waitFor(() => expect(callsTo("db_save_device")).toHaveLength(1));
    expect(callsTo("ssh_test_connection")[0]).toMatchObject({ params: { use_agent: true, password: "" } });
    expect(callsTo("db_save_device")[0]).toMatchObject({ device: { use_agent: true, alias: "pi-one" } });
  });

  it("rejects a connection that is already saved", async () => {
    useRealDevicesStore.setState({ devices: [realDevice()] });
    const user = userEvent.setup();
    render(<AddDeviceModal onClose={() => {}} initialHost="10.0.0.5" />);
    await user.type(screen.getByPlaceholderText("pi"), "pi");
    await user.click(screen.getByRole("button", { name: "Test & save" }));
    expect(await screen.findByText('Already saved as "pi-one".')).toBeTruthy();
    expect(callsTo("ssh_test_connection")).toHaveLength(0);
  });
});

describe("account settings", () => {
  it("changes the password", async () => {
    const user = userEvent.setup();
    render(<AccountSecurity username="alice" />);
    await user.type(screen.getByLabelText("Current password"), "old-password");
    await user.type(screen.getByLabelText("New password"), "new-password");
    await user.type(screen.getByLabelText("Confirm new password"), "new-password");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("Password changed")).toBeTruthy();
    expect(callsTo("auth_change_password")).toEqual([{ currentPassword: "old-password", newPassword: "new-password" }]);
  });

  it("deletes the account only after the password is entered", async () => {
    useSessionStore.setState({ user: "alice", unlocked: true });
    const user = userEvent.setup();
    render(<AccountSecurity username="alice" />);
    await user.click(screen.getByRole("button", { name: "Delete account…" }));
    const confirm = screen.getByRole<HTMLButtonElement>("button", { name: "Delete everything" });
    expect(confirm.disabled).toBe(true);
    await user.type(screen.getByLabelText("Password to confirm deletion"), "password123");
    await user.click(confirm);
    await waitFor(() => expect(useSessionStore.getState().user).toBeNull());
    expect(callsTo("auth_delete_account")).toEqual([{ password: "password123" }]);
  });
});

describe("task targeting", () => {
  it("selects the devices of a group or tag", async () => {
    useRealDevicesStore.setState({
      devices: [
        realDevice({ id: "a", alias: "alpha", groupId: "g1" }),
        realDevice({ id: "b", alias: "bravo", tags: ["field"] }),
      ],
    });
    mockCommands({
      task_list: () => [],
      db_list_groups: () => [{ id: "g1", name: "Drones" }],
      task_create: () => ({ task: { id: "t" }, runs: [] }),
    });
    const user = userEvent.setup();
    render(<TasksScreen />);
    await user.click(screen.getByRole("button", { name: "New task" }));
    const picker = screen.getByLabelText("Select devices by group or tag");
    await screen.findByRole("option", { name: "Group: Drones" });
    await user.selectOptions(picker, "group:g1");
    await user.selectOptions(picker, "tag:field");
    await user.click(screen.getByRole("button", { name: "Create & run" }));
    expect(callsTo("task_create")[0]).toMatchObject({ targetDeviceIds: ["b"] });
  });
});

describe("files", () => {
  function renderFiles() {
    const device = realDevice();
    mockCommands({
      local_home_dir: () => "/Users/me",
      local_list_dir: () => [
        { name: "new.txt", is_dir: false, size: 1 },
        { name: "same.txt", is_dir: false, size: 1 },
      ],
      ssh_exec: () => ({ stdout: "/home/pi\n", stderr: "", exit_code: 0 }),
      sftp_list_dir: () => [{ name: "same.txt", is_dir: false, size: 2 }],
    });
    render(
      <MemoryRouter>
        <Routes>
          <Route element={<Outlet context={{ device, connection: device.connection }} />}>
            <Route path="/" element={<FilesScreen />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
  }

  /** Drags a local file onto the remote pane. */
  async function dragToRemote(name: string) {
    const data: Record<string, string> = {};
    const dataTransfer = {
      setData: (type: string, value: string) => (data[type] = value),
      getData: (type: string) => data[type],
      get types() {
        return Object.keys(data);
      },
    };
    await waitFor(() => expect(screen.getByTestId("pane-remote").textContent).toContain("same.txt"));
    const row = (await screen.findAllByText(name))[0];
    fireEvent.dragStart(row, { dataTransfer });
    fireEvent.drop(screen.getByTestId("pane-remote"), { dataTransfer });
  }

  it("uploads a dropped file into the remote folder", async () => {
    renderFiles();
    await dragToRemote("new.txt");
    await waitFor(() => expect(callsTo("sftp_upload")).toHaveLength(1));
    expect(callsTo("sftp_upload")[0]).toMatchObject({
      localPath: "/Users/me/new.txt",
      remotePath: "/home/pi/new.txt",
      resume: false,
    });
  });

  it("asks before overwriting", async () => {
    renderFiles();
    await dragToRemote("same.txt");
    expect(await screen.findByText("Overwrite same.txt?")).toBeTruthy();
    expect(callsTo("sftp_upload")).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Overwrite" }));
    await waitFor(() => expect(callsTo("sftp_upload")).toHaveLength(1));
  });
});
