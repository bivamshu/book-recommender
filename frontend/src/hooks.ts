import { useEffect, useState } from "react";

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Load data when `key` changes, ignoring answers that arrive out of order. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [result, setResult] = useState<{ key: string; data?: T; error: string }>();

  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setResult({ key, data, error: "" }),
      (reason) => current && setResult({ key, error: messageOf(reason) }),
    );
    return () => {
      current = false;
    };
    // `key` stands in for everything `load` depends on.
  }, [key]);

  // An answer to an earlier question is no answer to this one.
  const fresh = result?.key === key ? result : undefined;
  return {
    data: fresh?.data,
    error: fresh?.error ?? "",
    setData: (data: T) => setResult({ key, data, error: "" }),
  };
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
