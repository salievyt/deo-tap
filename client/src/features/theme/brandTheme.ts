// Client helpers around the shared theme module (shared/theme.js is the single
// source of presets, validation, resolve and CSS variables for worker + client).
import type { CSSProperties } from "react";
import {
  cssVarPairs,
  isPristine,
  themeClasses,
  themeOptions,
  type Theme,
  type ThemeResolved,
} from "../../../../shared/theme.js";

export * from "../../../../shared/theme.js";
export const themeCatalog = themeOptions();

/** React style object of --brand-* custom properties (no innerHTML). */
export function cssVarStyle(theme: Theme | ThemeResolved | null): CSSProperties {
  return Object.fromEntries(
    cssVarPairs(theme).map(([name, value]) => [`--brand-${name}`, value]),
  ) as CSSProperties;
}

/**
 * Preview props: brand vars and btn-/mode- classes only when the theme differs
 * from the pre-theme look, so unthemed previews keep their current styling.
 */
export function previewTheme(
  resolved: ThemeResolved,
  pristine: string[],
): { themed: boolean; className: string; style?: CSSProperties } {
  if (isPristine(resolved, pristine)) return { themed: false, className: "" };
  return {
    themed: true,
    className: themeClasses(resolved),
    style: cssVarStyle(resolved),
  };
}

/** Equality of two theme layers ignoring null keys and key order. */
export function sameTheme(
  a: Theme | null | undefined,
  b: Theme | null | undefined,
) {
  const norm = (theme: Theme | null | undefined) =>
    JSON.stringify(
      Object.entries(theme ?? {})
        .filter(([, value]) => value !== null && value !== undefined)
        .sort(([x], [y]) => x.localeCompare(y)),
    );
  return norm(a) === norm(b);
}
