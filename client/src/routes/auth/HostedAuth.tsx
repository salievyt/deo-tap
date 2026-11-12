import { Auth } from "./Auth";
import type { Session } from "../../shared/api";

/** Hosted auth shares the chooser; capabilities decide which methods can run. */
export function HostedAuth({
  onLogin,
  initialError,
}: {
  onLogin?: (session: Session) => Promise<void>;
  initialError?: string;
} = {}) {
  return <Auth hosted onLogin={onLogin} initialError={initialError} />;
}
