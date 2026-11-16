import { Waves } from "lucide-react";
/** The DEO TAP mark exactly as in the main site header (orange tile + wordmark). */
export function Brand({ href = "/", label = "DEO TAP — главная", suffix }: { href?: string; label?: string; suffix?: string }) {
  return (
    <a className="ds-brandmark" href={href} aria-label={suffix ? `DEO TAP · ${suffix}` : label}>
      <span className="ds-brandmark-icon" aria-hidden="true">
        <Waves size={17} strokeWidth={2.4} />
      </span>
      <span aria-hidden="true">
        DEO<span className="ds-brandmark-light"> TAP</span>
        {suffix ? <span className="ds-brandmark-light ds-muted"> · {suffix}</span> : null}
      </span>
    </a>
  );
}
