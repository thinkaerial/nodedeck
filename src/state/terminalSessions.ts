import { create } from "zustand";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { openPty, writePty, resizePty, closePty, onPtyData, onPtyClosed, onPtyError } from "../ipc/ssh";
import type { ConnectionParams } from "../ipc/types";

/**
 * SSH terminals live here, outside React, so switching screens or tabs doesn't
 * destroy the shell. A screen only attaches/detaches the terminal's DOM node.
 */
export type TerminalStatus = "connecting" | "open" | "closed";

export interface TerminalTab {
  id: string;
  title: string;
  status: TerminalStatus;
}

interface TerminalTabsState {
  tabsByDevice: Record<string, TerminalTab[]>;
  activeByDevice: Record<string, string>;
}

export const useTerminalTabsStore = create<TerminalTabsState>(() => ({
  tabsByDevice: {},
  activeByDevice: {},
}));

interface Session {
  deviceId: string;
  term: XTerm;
  fit: FitAddon;
  element: HTMLDivElement;
  sessionId: string | null;
  disposed: boolean;
  unlisteners: (() => void)[];
}

const sessions = new Map<string, Session>();

function setStatus(deviceId: string, tabId: string, status: TerminalStatus) {
  useTerminalTabsStore.setState((s) => ({
    tabsByDevice: {
      ...s.tabsByDevice,
      [deviceId]: (s.tabsByDevice[deviceId] ?? []).map((t) => (t.id === tabId ? { ...t, status } : t)),
    },
  }));
}

async function connect(tabId: string, session: Session, connection: ConnectionParams) {
  const { term, deviceId } = session;
  // Events can arrive before openPty() has told us our session id.
  const early: [string, () => void][] = [];
  const deliver = (sid: string, run: () => void) => {
    if (session.sessionId === null) early.push([sid, run]);
    else if (sid === session.sessionId) run();
  };
  const track = async (pending: Promise<() => void>) => {
    const unlisten = await pending;
    if (session.disposed) unlisten();
    else session.unlisteners.push(unlisten);
  };

  term.writeln(`Connecting to ${connection.username}@${connection.host}:${connection.port}…\r\n`);
  try {
    await track(onPtyData((sid, data) => deliver(sid, () => term.write(data))));
    await track(
      onPtyClosed((sid) =>
        deliver(sid, () => {
          term.writeln("\r\n\r\n[session closed]");
          setStatus(deviceId, tabId, "closed");
        }),
      ),
    );
    await track(
      onPtyError((sid, message) =>
        deliver(sid, () => {
          term.writeln(`\r\n[error] ${message}`);
          setStatus(deviceId, tabId, "closed");
        }),
      ),
    );
    if (session.disposed) return;

    const sessionId = await openPty(connection);
    if (session.disposed) {
      closePty(sessionId).catch(() => {});
      return;
    }
    session.sessionId = sessionId;
    setStatus(deviceId, tabId, "open");
    early.filter(([sid]) => sid === sessionId).forEach(([, run]) => run());
    resizePty(sessionId, term.cols, term.rows).catch(() => {});
  } catch (e) {
    term.writeln(`\r\n[connection failed] ${String(e)}`);
    setStatus(deviceId, tabId, "closed");
  }
}

function fitSession(session: Session) {
  // Skip while detached or hidden (locked): there is no size to fit to.
  if (session.element.offsetWidth === 0 || session.element.offsetHeight === 0) return;
  session.fit.fit();
  if (session.sessionId) resizePty(session.sessionId, session.term.cols, session.term.rows).catch(() => {});
}

/** Puts a tab's terminal into `container`, creating and connecting it on first use. Returns a detach function. */
export function attachTerminal(
  deviceId: string,
  tabId: string,
  connection: ConnectionParams,
  container: HTMLElement,
): () => void {
  let session = sessions.get(tabId);
  const isNew = !session;
  if (!session) {
    const fontFamily = getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim();
    const term = new XTerm({
      fontFamily: fontFamily || "monospace",
      fontSize: 12.5,
      theme: { background: "#0a0c11", foreground: "#c9d1d9", cursor: "#22d3ee" },
      cursorBlink: true,
      convertEol: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    const element = document.createElement("div");
    element.style.height = "100%";
    element.style.width = "100%";
    const created: Session = { deviceId, term, fit, element, sessionId: null, disposed: false, unlisteners: [] };
    term.onData((data) => {
      if (created.sessionId) writePty(created.sessionId, data).catch(() => {});
    });
    sessions.set(tabId, created);
    session = created;
  }

  const attached = session;
  container.appendChild(attached.element);
  if (isNew) attached.term.open(attached.element);
  fitSession(attached);
  if (isNew) void connect(tabId, attached, connection);
  attached.term.focus();

  const observer = new ResizeObserver(() => fitSession(attached));
  observer.observe(container);
  return () => {
    observer.disconnect();
    attached.element.remove();
  };
}

export function sendTerminalCommand(tabId: string, command: string) {
  const sessionId = sessions.get(tabId)?.sessionId;
  if (!sessionId) return;
  writePty(sessionId, `${command}\n`).catch(() => {});
  sessions.get(tabId)?.term.focus();
}

function disposeSession(tabId: string) {
  const session = sessions.get(tabId);
  if (!session) return;
  session.disposed = true;
  session.unlisteners.forEach((u) => u());
  if (session.sessionId) closePty(session.sessionId).catch(() => {});
  session.element.remove();
  session.term.dispose();
  sessions.delete(tabId);
}

export function addTerminalTab(deviceId: string) {
  useTerminalTabsStore.setState((s) => {
    const tabs = s.tabsByDevice[deviceId] ?? [];
    const used = new Set(tabs.map((t) => t.title));
    let n = 1;
    while (used.has(`Session ${n}`)) n++;
    const tab: TerminalTab = { id: crypto.randomUUID(), title: `Session ${n}`, status: "connecting" };
    return {
      tabsByDevice: { ...s.tabsByDevice, [deviceId]: [...tabs, tab] },
      activeByDevice: { ...s.activeByDevice, [deviceId]: tab.id },
    };
  });
}

export function selectTerminalTab(deviceId: string, tabId: string) {
  useTerminalTabsStore.setState((s) => ({ activeByDevice: { ...s.activeByDevice, [deviceId]: tabId } }));
}

export function closeTerminalTab(deviceId: string, tabId: string) {
  disposeSession(tabId);
  useTerminalTabsStore.setState((s) => {
    const tabs = (s.tabsByDevice[deviceId] ?? []).filter((t) => t.id !== tabId);
    const active = s.activeByDevice[deviceId];
    return {
      tabsByDevice: { ...s.tabsByDevice, [deviceId]: tabs },
      activeByDevice: {
        ...s.activeByDevice,
        [deviceId]: active === tabId ? (tabs[tabs.length - 1]?.id ?? "") : active,
      },
    };
  });
}

export function disposeDeviceTerminals(deviceId: string) {
  (useTerminalTabsStore.getState().tabsByDevice[deviceId] ?? []).forEach((t) => closeTerminalTab(deviceId, t.id));
}

export function disposeAllTerminals() {
  [...sessions.keys()].forEach(disposeSession);
  useTerminalTabsStore.setState({ tabsByDevice: {}, activeByDevice: {} });
}
