import { useCallback, useEffect, useRef, useState } from "react";
import { explain } from "./messages.ts";

/** Loads data when `load` changes. An answer that comes too late is ignored. */
export function useLoad<Data>(load: () => Promise<Data>) {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState<string>();
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const result = await load();
      if (turn !== latest.current) return;
      setData(result);
      setError(undefined);
    } catch (failure) {
      if (turn === latest.current) setError(explain(failure));
    }
  }, [load]);

  useEffect(() => {
    void reload();
    return () => {
      latest.current++;
    };
  }, [reload]);

  return { data, error, setData, reload };
}

/** Runs an action one at a time, and says why it failed. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError(explain(failure));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, setError, run };
}

/** The same fields sent twice are one request. Corrected ones are another. */
export function useKeyOf() {
  const sent = useRef({ text: "", key: "" });
  return (fields: unknown): string => {
    const text = JSON.stringify(fields);
    if (text !== sent.current.text) sent.current = { text, key: crypto.randomUUID() };
    return sent.current.key;
  };
}

/** Recognizes an addition that is sent twice. Call `renew` once it has succeeded. */
export function useIdempotencyKey() {
  const key = useRef<string>(undefined);
  return {
    get: () => {
      key.current ??= crypto.randomUUID();
      return key.current;
    },
    renew: () => {
      key.current = undefined;
    },
  };
}
