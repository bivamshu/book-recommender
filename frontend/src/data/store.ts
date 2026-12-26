/**
 * The library, held in memory for speed and in IndexedDB for keeps.
 *
 * Pages read from memory and never wait for the network. Every edit is saved
 * on the device and added to the outbox in one transaction; sync.ts sends the
 * outbox to the computer when it can.
 */

import { useCallback, useSyncExternalStore } from "react";
import { transact, wait } from "./idb.ts";
import { applyChange, makeChange, recordKey, type Change, type StoredRecord } from "./merge.ts";
import type { Kind, Kinds, WithId } from "./types.ts";

const records = new Map<string, StoredRecord>();
export const outbox = new Map<string, Change>();
const views = new Map<Kind, WithId<object>[]>();
const listeners = new Set<() => void>();
const channel = new BroadcastChannel("booktracker");
let onEdit = () => {};
let onFailure: (error: unknown) => void = () => {};
let lastTime = 0;

export function setStoreHandlers(edit: () => void, failure: (error: unknown) => void) {
  onEdit = edit;
  onFailure = failure;
}

function notify(kinds: Iterable<Kind>) {
  for (const kind of kinds) views.delete(kind);
  for (const listener of listeners) listener();
}

/** Read everything from the device. Also run when another tab changes something. */
export async function loadStore() {
  const [stored, waiting] = await transact(["records", "outbox"], "readonly", (store) =>
    Promise.all([
      wait<StoredRecord[]>(store("records").getAll()),
      wait<Change[]>(store("outbox").getAll()),
    ]),
  );
  records.clear();
  outbox.clear();
  for (const record of stored) records.set(recordKey(record.kind, record.id), record);
  for (const change of waiting) outbox.set(change.op, change);
  views.clear();
  notify([]);
}

channel.onmessage = () => void loadStore().catch((error) => onFailure(error));
export const tellOtherTabs = () => channel.postMessage("changed");

/** Used by sync to put received records in memory. */
export function replaceRecords(changed: StoredRecord[]) {
  for (const record of changed) records.set(recordKey(record.kind, record.id), record);
  notify(new Set(changed.map((record) => record.kind)));
}

export const allRecords = () => [...records.values()];

function save(change: Change) {
  const key = recordKey(change.kind, change.id);
  const record = applyChange(records.get(key), change);
  records.set(key, record);
  outbox.set(change.op, change);
  notify([change.kind]);
  transact(["records", "outbox"], "readwrite", (store) => {
    store("records").put(record, key);
    // Keys sort by time, so changes are sent in the order they were made.
    store("outbox").put(change, `${String(lastTime).padStart(15, "0")}:${change.op}`);
  }).then(() => {
    tellOtherTabs();
    onEdit();
  }, onFailure);
}

function nextTime() {
  lastTime = Math.max(Date.now(), lastTime + 1);
  return lastTime;
}

export function put<K extends Kind>(kind: K, id: string, fields: Partial<Kinds[K]>) {
  const record = records.get(recordKey(kind, id));
  save(makeChange(record, kind, id, fields, nextTime(), crypto.randomUUID()));
}

export function remove(kind: Kind, id: string) {
  const change = makeChange(undefined, kind, id, {}, 0, crypto.randomUUID());
  save({ ...change, times: { deleted: nextTime() } });
}

export function get<K extends Kind>(kind: K, id: string): WithId<Kinds[K]> | undefined {
  return all(kind).find((record) => record.id === id);
}

export function all<K extends Kind>(kind: K): WithId<Kinds[K]>[] {
  let view = views.get(kind);
  if (!view) {
    view = [];
    for (const record of records.values()) {
      if (record.kind === kind && !record.deleted) view.push({ ...record.data, id: record.id });
    }
    views.set(kind, view);
  }
  return view as WithId<Kinds[K]>[];
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Every record of a kind. The page redraws when any of them changes. */
export const useAll = <K extends Kind>(kind: K): WithId<Kinds[K]>[] =>
  useSyncExternalStore(
    subscribe,
    useCallback(() => all(kind), [kind]),
  );
