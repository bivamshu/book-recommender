import { useEffect, useState } from "react";

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Load data when `key` changes, ignoring answers that arrive out of order. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    setError("");
    load().then(
      (result) => current && setData(result),
      (reason) => current && setError(messageOf(reason)),
    );
    return () => {
      current = false;
    };
    // `key` stands in for everything `load` depends on.
  }, [key]);

  return { data, setData, error };
}

/** Run an action, tracking whether it's busy and what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run };
}
