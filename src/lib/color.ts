// Colours the same way the native tile card does: theme colour names map to the theme variables
// (--red-color, --amber-color, …), so the default theme and custom themes both work.
// Also accepted: "R,G,B" triplets, hex, any CSS colour or var(--x).

export const THEME_COLORS = new Set([
  'primary', 'accent', 'red', 'pink', 'purple', 'deep-purple', 'indigo', 'blue', 'light-blue', 'cyan', 'teal',
  'green', 'light-green', 'lime', 'yellow', 'amber', 'orange', 'deep-orange', 'brown', 'light-grey', 'grey',
  'dark-grey', 'blue-grey', 'black', 'white', 'disabled',
]);

const TRIPLET = /^\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*$/;

export function cssColor(color: unknown, fallback = 'var(--state-icon-color)'): string {
  if (color === undefined || color === null) return fallback;
  const c = String(color).trim();
  if (!c || c === 'none' || c === 'None') return fallback;
  if (c === 'state') return fallback;
  if (THEME_COLORS.has(c)) return `var(--${c}-color)`;
  if (TRIPLET.test(c)) return `rgb(${c})`;
  return c;
}
