import { afterEach, beforeEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { invoke, resetTauri, listen } from "./tauri";

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => Promise.resolve("0.2.0") }));

// Not implemented by jsdom.
window.matchMedia ??= (query: string) =>
  ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList;
Element.prototype.scrollIntoView ??= () => {};

beforeEach(resetTauri);
afterEach(cleanup);
