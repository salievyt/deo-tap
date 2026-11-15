export type ColorKey = "primary" | "background" | "surface" | "text" | "button_text";
export type FontId = "system" | "humanist" | "serif" | "rounded" | "mono";
export type RadiusId = "sharp" | "soft" | "round";
export type ButtonStyle = "filled" | "outline" | "pill";
export type ThemeMode = "light" | "dark" | "auto";
export type PresetId =
  | "cafe" | "coffee" | "shop" | "beauty" | "restaurant" | "minimal"
  | "legacy_orange" | "legacy_forest" | "legacy_graphite" | "menu_classic";
/** A theme layer; missing/null keys inherit. */
export type Theme = {
  preset?: PresetId | null;
  primary?: string | null;
  background?: string | null;
  surface?: string | null;
  text?: string | null;
  button_text?: string | null;
  font?: FontId | null;
  radius?: RadiusId | null;
  button_style?: ButtonStyle | null;
  mode?: ThemeMode | null;
  cover_url?: string | null;
};
export type ThemeResolved = {
  preset: PresetId | null;
  primary: string;
  background: string;
  surface: string;
  text: string;
  button_text: string;
  font: FontId;
  radius: RadiusId;
  button_style: ButtonStyle;
  mode: ThemeMode;
  cover_url: string | null;
};
export type ThemeWarning = {
  code: "text_background" | "text_surface" | "button_outline" | "button_text";
  ratio: number;
  minimum: number;
  message: string;
};
export type ThemeOptions = {
  keys: (keyof Theme)[];
  presets: { id: PresetId; label: string; legacy: boolean; theme: ThemeResolved }[];
  fonts: { id: FontId; label: string; stack: string }[];
  radii: { id: RadiusId; label: string; button_px: number; card_px: number }[];
  button_styles: { id: ButtonStyle; label: string }[];
  modes: { id: ThemeMode; label: string }[];
};
export const COLOR_KEYS: ColorKey[];
export const KEYS: (keyof Theme)[];
export const WARNING_MIN: number;
export const LEGACY_ACCENT: Record<"orange" | "forest" | "graphite", PresetId>;
export const PAGE_LEGACY: PresetId[];
export const MENU_DEFAULT: PresetId;
export const ORG_FALLBACK: PresetId;
export const BUSINESS_PRESET: Partial<Record<string, PresetId>>;
export class ThemeError extends Error {}
export function isHex(value: unknown): value is string;
export function isHttpsUrl(value: unknown): value is string;
export function cleanCover(value: unknown): string;
export function validateTheme(value: unknown): Theme | null;
export function safeTheme(value: unknown): Theme | null;
export function resolveTheme(
  own: Theme | null | undefined,
  org: Theme | null | undefined,
  fallback?: PresetId | Theme | ThemeResolved,
): ThemeResolved;
export function pageFallback(accent: unknown): PresetId;
export function isPristine(theme: Theme | ThemeResolved | null | undefined, ids: string[]): boolean;
export function mix(a: string, b: string, weight: number): string;
export function contrastRatio(a: string, b: string): number;
export function cssVarPairs(input: Theme | ThemeResolved | null | undefined): [string, string][];
export function cssVars(input: Theme | ThemeResolved | null | undefined): string;
export function themeClasses(input: Theme | ThemeResolved | null | undefined): string;
export function themeWarnings(input: Theme | ThemeResolved | null | undefined): ThemeWarning[];
export function themeOptions(): ThemeOptions;
