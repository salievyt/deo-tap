// Shared pieces for the staff panel, guest page and invitation screens.
import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  Baby,
  Bell,
  Coffee,
  Droplet,
  Hand,
  LogIn,
  MessageSquare,
  Receipt,
  Sparkles,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { VenueError } from "../../shared/venue";

const icons: Record<string, LucideIcon> = {
  hand: Hand,
  receipt: Receipt,
  droplet: Droplet,
  utensils: Utensils,
  baby: Baby,
  sparkles: Sparkles,
  cup: Coffee,
  bell: Bell,
  message: MessageSquare,
};
export function CallIcon({ name, size = 20 }: { name: string; size?: number }) {
  const Icon = icons[name] ?? Bell;
  return <Icon size={size} aria-hidden="true" />;
}

/** Runs one action at a time per key; exposes busy state and the last error. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const running = useRef(false);
  const run = useCallback(
    async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
      if (running.current) return undefined;
      running.current = true;
      setBusy(key);
      setError("");
      try {
        return await fn();
      } catch (e) {
        setError(
          e instanceof VenueError || e instanceof Error
            ? e.message
            : "Не удалось выполнить действие.",
        );
        throw e;
      } finally {
        running.current = false;
        setBusy(null);
      }
    },
    [],
  );
  return { busy, error, setError, run };
}

export function ActionButton({
  busy,
  children,
  className = "ds-btn",
  ...props
}: {
  busy?: boolean;
  children: ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={className}
      {...props}
      disabled={props.disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy ? <span className="ds-spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function LoginGate({
  returnTo,
  title,
  text,
}: {
  returnTo: string;
  title: string;
  text: string;
}) {
  function signIn() {
    try {
      sessionStorage.setItem("deo_after_login", returnTo);
    } catch {
      /* storage blocked: the user returns manually */
    }
    location.href = "/app";
  }
  return (
    <main id="main" className="ds ds-auto staff-center">
      <div className="ds-card ds-stack staff-narrow">
        <h1>{title}</h1>
        <p className="ds-muted">{text}</p>
        <button
          type="button"
          className="ds-btn ds-btn-primary ds-btn-lg"
          onClick={signIn}
        >
          <LogIn size={20} aria-hidden="true" /> Войти
        </button>
        <p className="ds-xs ds-muted">
          Используйте свой личный аккаунт. Общие пароли не нужны.
        </p>
      </div>
    </main>
  );
}

export function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
