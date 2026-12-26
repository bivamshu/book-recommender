/** Exchanging changes with the computer. Chapter 4 of the textbook explains this. */

import { useSyncExternalStore } from "react";
import { setMeta, transact, wait } from "./idb.ts";
import { asChange, recordKey, withPending, type Change, type StoredRecord } from "./merge.ts";
import {
  allRecords,
  loadStore,
  outbox,
  replaceRecords,
  setStoreHandlers,
  tellOtherTabs,
} from "./store.ts";

const BATCH = 500;
const EVERY = 60_000;

export interface SyncState {
  state: "syncing" | "synced" | "offline" | "error";
  waiting: number;
  lastSync: string | null;
  message: string;
}

interface Reply {
  server_id: string;
  rev: number;
  more: boolean;
  reset: boolean;
  records: StoredRecord[];
  rejected: { op: string; reason: string }[];
}

interface Position {
  server_id: string | null;
  since: number;
  lastSync: string | null;
}

let status: SyncState = { state: "syncing", waiting: 0, lastSync: null, message: "" };
const listeners = new Set<() => void>();

function setStatus(changes: Partial<SyncState>) {
  status = { ...status, ...changes, waiting: outbox.size };
  for (const listener of listeners) listener();
}

export const useSyncState = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => status,
  );

class Offline extends Error {}

async function send(position: Position, changes: Change[]): Promise<Reply> {
  let response: Response;
  try {
    response = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ server_id: position.server_id, since: position.since, changes }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Offline();
  }
  // Tailscale answers with a gateway error while the computer app isn't running.
  if (response.status >= 502 && response.status <= 504) throw new Offline();
  if (!response.ok) throw new Error(`The computer refused to sync (${response.status}).`);
  return response.json();
}

/** One exchange. Returns whether there's more to do. */
async function exchange(): Promise<boolean> {
  const [position, keys, waiting] = await transact(["meta", "outbox"], "readonly", (store) =>
    Promise.all([
      wait<Position | undefined>(store("meta").get("sync")),
      wait(store("outbox").getAllKeys(null, BATCH)),
      wait<Change[]>(store("outbox").getAll(null, BATCH)),
    ]),
  );
  const from = position ?? { server_id: null, since: 0, lastSync: null };
  const reply = await send(from, waiting);

  if (reply.reset) {
    // The computer has a new or restored library. Offer it everything we have.
    await transact(["meta", "outbox"], "readwrite", (store) => {
      store("outbox").clear();
      for (const record of allRecords()) {
        const change = asChange(record, crypto.randomUUID());
        store("outbox").put(change, `0:${change.op}`);
      }
      store("meta").put({ ...from, server_id: reply.server_id, since: 0 }, "sync");
    });
    await loadStore();
    return true;
  }

  for (const change of waiting) outbox.delete(change.op);
  // Edits made while the request was on its way must not be overwritten.
  const pending = [...outbox.values()];
  const merged = reply.records.map((record) => withPending(record, pending));
  const lastSync = new Date().toISOString();
  await transact(["records", "outbox", "meta"], "readwrite", (store) => {
    for (const key of keys) store("outbox").delete(key);
    for (const record of merged) store("records").put(record, recordKey(record.kind, record.id));
    store("meta").put({ server_id: reply.server_id, since: reply.rev, lastSync }, "sync");
  });
  if (merged.length) replaceRecords(merged);
  if (merged.length || keys.length) tellOtherTabs();
  if (reply.rejected.length) {
    console.error("Changes refused by the server", reply.rejected);
    await setMeta("rejected", reply.rejected);
    setStatus({ message: `${reply.rejected.length} changes couldn't be saved on the computer.` });
  }
  setStatus({ lastSync });
  return reply.more || keys.length === BATCH;
}

let running: Promise<void> | undefined;

/** Sync now. Calls made while one is running share it. */
export function syncNow(): Promise<void> {
  running ??= (async () => {
    setStatus({ state: "syncing", message: "" });
    try {
      // Only one tab at a time.
      await navigator.locks.request("booktracker-sync", async () => {
        while (await exchange());
      });
      setStatus({ state: "synced" });
    } catch (error) {
      if (error instanceof Offline) setStatus({ state: "offline" });
      else setStatus({ state: "error", message: String((error as Error).message ?? error) });
    } finally {
      running = undefined;
    }
  })();
  return running;
}

let soon: ReturnType<typeof setTimeout> | undefined;

function syncSoon() {
  setStatus({});
  clearTimeout(soon);
  soon = setTimeout(syncNow, 1500);
}

export function startSync() {
  setStoreHandlers(syncSoon, (error) =>
    setStatus({ state: "error", message: `Couldn't save on this device: ${String(error)}` }),
  );
  void syncNow();
  setInterval(() => document.visibilityState === "visible" && syncNow(), EVERY);
  addEventListener("online", () => void syncNow());
  document.addEventListener("visibilitychange", () => {
    // Coming back: catch up. Leaving: send what's waiting while we still can.
    if (document.visibilityState === "visible" || outbox.size) void syncNow();
  });
  // Ask the browser not to clear our data when the device runs low on space.
  void navigator.storage?.persist?.();
}
