/** The parts of sync that are pure functions, so they can be tested alone. */

import { DEFAULTS, type Kind } from "./types.ts";

export interface StoredRecord {
  kind: Kind;
  id: string;
  data: Record<string, unknown>;
  times: Record<string, number>;
  deleted: boolean;
}

export interface Change {
  op: string;
  kind: Kind;
  id: string;
  fields: Record<string, unknown>;
  times: Record<string, number>;
  base: Record<string, string | null>;
}

/** Text that a clash must not lose. The server compares it with `base`. */
const TEXT_FIELDS: Partial<Record<Kind, string[]>> = {
  book: ["review", "private_notes"],
  annotation: ["note"],
};

export const recordKey = (kind: string, id: string) => `${kind}/${id}`;

export function makeChange(
  record: StoredRecord | undefined,
  kind: Kind,
  id: string,
  fields: Record<string, unknown>,
  at: number,
  op: string,
): Change {
  const base: Change["base"] = {};
  for (const name of TEXT_FIELDS[kind] ?? []) {
    if (record && name in fields) base[name] = record.data[name] as string | null;
  }
  const times = Object.fromEntries(Object.keys(fields).map((name) => [name, at]));
  return { op, kind, id, fields, times, base };
}

/** Lay one change over a record. Newer values win, field by field. */
export function applyChange(record: StoredRecord | undefined, change: Change): StoredRecord {
  const data = { ...DEFAULTS[change.kind], ...record?.data } as Record<string, unknown>;
  const times = { ...record?.times };
  for (const [name, at] of Object.entries(change.times)) {
    if (at < (times[name] ?? 0)) continue;
    times[name] = at;
    if (name !== "deleted") data[name] = change.fields[name];
  }
  const { deleted: deletedAt, ...edits } = times;
  const deleted = deletedAt !== undefined && deletedAt >= Math.max(0, ...Object.values(edits));
  return { kind: change.kind, id: change.id, data, times, deleted };
}

/** What the server sent, with changes it hasn't seen yet laid back on top. */
export function withPending(record: StoredRecord, pending: Change[]): StoredRecord {
  return pending
    .filter((change) => change.kind === record.kind && change.id === record.id)
    .reduce<StoredRecord>(applyChange, record);
}

/** A whole record as a change, for sending everything to a replaced library. */
export function asChange(record: StoredRecord, op: string): Change {
  const fields = Object.fromEntries(
    Object.keys(record.times)
      .filter((name) => name !== "deleted")
      .map((name) => [name, record.data[name]]),
  );
  return { op, kind: record.kind, id: record.id, fields, times: record.times, base: {} };
}
