import { useCallback, useEffect, useRef, useState } from "react";
import {
  VENUE_POLL,
  VenueError,
  venueFetch,
  type Board,
  type BoardUnchanged,
} from "../../shared/venue";

export type Conn = "online" | "sync" | "offline";
/**
 * Adaptive board polling: one request at a time, version cursor (`since`),
 * faster while something waits, slow in hidden tabs, exponential backoff on
 * failure, immediate sync on focus / visibility / reconnect.
 */
export function useBoard(org: number | null) {
  const [board, setBoard] = useState<Board | null>(null);
  const [conn, setConn] = useState<Conn>("sync");
  const [lastOk, setLastOk] = useState<number | null>(null);
  const [fatal, setFatal] = useState<VenueError | null>(null);
  const boardRef = useRef<Board | null>(null);
  const inFlight = useRef(false);
  const again = useRef(false);
  const failures = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const stopped = useRef(false);

  const interval = useCallback(() => {
    if (document.visibilityState === "hidden") return VENUE_POLL.staff_hidden;
    const b = boardRef.current;
    const busy = b?.visits.some(
      (v) => v.status === "waiting" || v.calls.some((c) => c.status === "sent"),
    );
    return busy ? VENUE_POLL.staff_active : VENUE_POLL.staff_idle;
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    if (!org || stopped.current) return;
    if (inFlight.current) {
      again.current = true;
      return;
    }
    inFlight.current = true;
    window.clearTimeout(timer.current);
    setConn((c) => (c === "offline" ? "offline" : "sync"));
    try {
      const since =
        boardRef.current?.organization.id === org
          ? boardRef.current.version
          : 0;
      const next = await venueFetch<Board | BoardUnchanged>(
        `venue/${org}/board${since ? `?since=${since}` : ""}`,
        { timeoutMs: 12000 },
      );
      if (next.unchanged) {
        if (boardRef.current) {
          boardRef.current = {
            ...boardRef.current,
            me: next.me,
            server_time: next.server_time,
          };
          setBoard(boardRef.current);
        }
      } else {
        boardRef.current = next;
        setBoard(next);
      }
      failures.current = 0;
      setConn("online");
      setLastOk(Date.now());
    } catch (e) {
      if (e instanceof VenueError && [401, 403, 404].includes(e.status)) {
        stopped.current = true;
        setFatal(e);
        inFlight.current = false;
        return;
      }
      failures.current = Math.min(failures.current + 1, 6);
      setConn("offline");
    } finally {
      inFlight.current = false;
    }
    if (again.current) {
      again.current = false;
      return refresh();
    }
    const base = interval();
    const delay = failures.current
      ? Math.min(
          VENUE_POLL.backoff_max,
          VENUE_POLL.staff_active * 2 ** failures.current,
        )
      : base;
    timer.current = window.setTimeout(() => void refresh(), delay);
  }, [org, interval]);

  useEffect(() => {
    stopped.current = false;
    boardRef.current = null;
    setBoard(null);
    setFatal(null);
    void refresh();
    const wake = () => {
      if (document.visibilityState === "visible") {
        failures.current = 0;
        void refresh();
      }
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    const off = () => setConn("offline");
    window.addEventListener("offline", off);
    return () => {
      stopped.current = true;
      window.clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", off);
    };
  }, [refresh]);

  const stale =
    lastOk !== null && Date.now() - lastOk > Math.max(3 * interval(), 30000);
  return { board, conn, lastOk, stale, fatal, refresh };
}
