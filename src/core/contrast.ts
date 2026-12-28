/**
 * WCAG 2.1 relative luminance, theme token audit & contrast-guarded accent computation.
 * Prevents unreadable accents on both Dark Slate and Warm Lab Paper canvases.
 *
 * Palette extracted directly from Osmosis Geometric Ribbon Fusion logo
 * (/assets/aistudio/Osmosis_Logo_V2_5ebfa115.png):
 *   Book ink:         #100818, #181028, #282038, #383048
 *   Ribbon shadow:    #351B58, #462371
 *   Ribbon mid:       #64318F
 *   Ribbon highlight: #8354AC
 *   Ribbon peak:      #B083CC
 */

export const LOGO_PALETTE = {
  bookDeep: '#100818',
  bookMid: '#282038',
  bookEdge: '#383048',
  ribbonDeep: '#351B58',
  ribbonShadow: '#462371',
  ribbonMid: '#64318F',
  ribbonHighlight: '#8354AC',
  ribbonPeak: '#B083CC',
  /** Dark Slate primary interactive accent harmonized with the logo ribbon (H=266-272°). */
  accentDark: '#9D6EDB',
  /** Warm Lab Paper primary interactive accent sampled straight from the mid-ribbon. */
  accentLight: '#64318F',
} as const;

export const DEFAULT_ACCENT_HEX = LOGO_PALETTE.accentDark;

/**
 * Interactive accent presets. Red/coral is intentionally excluded — it is reserved
 * strictly for post-submit incorrect answers, errors, and leech alerts.
 */
export const ACCENT_PRESETS = [
  { label: 'Amethyst', hex: '#9d6edb' },
  { label: 'Royal Violet', hex: '#8354ac' },
  { label: 'Cobalt', hex: '#6b8cff' },
  { label: 'Cerulean', hex: '#38bdf8' },
  { label: 'Emerald', hex: '#4ade80' },
  { label: 'Amber', hex: '#fbbf24' },
];

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export function normalizeHex(raw: string, fallback: string = DEFAULT_ACCENT_HEX): string {
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return `#${cleaned.toLowerCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `#${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`.toLowerCase();
  }
  return fallback.toLowerCase();
}

export function hexToRgb(hex: string): RGB {
  const norm = normalizeHex(hex);
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function rgbToHsl({ r, g, b }: RGB): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
    }
    h /= 6;
  }
  return { h, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  let r: number;
  let g: number;
  let b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return rgbToHex({ r: r * 255, g: g * 255, b: b * 255 });
}

export interface GuardedAccent {
  raw: string;
  accent: string; // Safe for button fills, active bars & UI controls (>= 3:1)
  accentText: string; // Safe text color on current surface (>= 4.5:1)
  accentFg: string; // Safe text color ON TOP of accent button fill (>= 4.5:1)
  adjusted: boolean;
  ratioOnSurface: number;
  buttonTextRatio: number;
}

export const SURFACE_HEX = {
  dark: {
    canvas: '#090B0E',
    surface: '#101318',
    elevated: '#151921',
    textPrimary: '#F1F5F9',
    textSecondary: '#94A3B8',
    borderBase: '#232A36',
    correct: '#4ADE80',
    wrong: '#FB7185',
    accent: LOGO_PALETTE.accentDark,
    accentText: LOGO_PALETTE.ribbonPeak,
    fg: '#090B0E',
  },
  light: {
    canvas: '#F4F3EF',
    surface: '#FFFFFF',
    elevated: '#ECEAE4',
    textPrimary: '#111318',
    textSecondary: '#525866',
    borderBase: '#D8DCE3',
    correct: '#15803D',
    wrong: '#BE123C',
    accent: LOGO_PALETTE.accentLight,
    accentText: LOGO_PALETTE.accentLight,
    fg: '#FFFFFF',
  },
} as const;

export interface ContrastAuditEntry {
  theme: 'dark' | 'light';
  pair: string;
  fg: string;
  bg: string;
  ratio: number;
  minRatio: number;
  pass: boolean;
}

/**
 * Verifies WCAG 2.1 contrast ratios for locked Dark Slate and Warm Lab Paper theme pairs.
 */
export function verifyThemeContrast(): ContrastAuditEntry[] {
  const checks: Array<{
    theme: 'dark' | 'light';
    pair: string;
    fg: string;
    bg: string;
    minRatio: number;
  }> = [
    // Dark Slate
    { theme: 'dark', pair: 'primary on canvas', fg: SURFACE_HEX.dark.textPrimary, bg: SURFACE_HEX.dark.canvas, minRatio: 4.5 },
    { theme: 'dark', pair: 'primary on surface', fg: SURFACE_HEX.dark.textPrimary, bg: SURFACE_HEX.dark.surface, minRatio: 4.5 },
    { theme: 'dark', pair: 'primary on elevated', fg: SURFACE_HEX.dark.textPrimary, bg: SURFACE_HEX.dark.elevated, minRatio: 4.5 },
    { theme: 'dark', pair: 'secondary on canvas', fg: SURFACE_HEX.dark.textSecondary, bg: SURFACE_HEX.dark.canvas, minRatio: 4.5 },
    { theme: 'dark', pair: 'secondary on surface', fg: SURFACE_HEX.dark.textSecondary, bg: SURFACE_HEX.dark.surface, minRatio: 4.5 },
    { theme: 'dark', pair: 'secondary on elevated', fg: SURFACE_HEX.dark.textSecondary, bg: SURFACE_HEX.dark.elevated, minRatio: 4.5 },
    { theme: 'dark', pair: 'accent text on surface', fg: SURFACE_HEX.dark.accentText, bg: SURFACE_HEX.dark.surface, minRatio: 4.5 },
    { theme: 'dark', pair: 'accent text on elevated', fg: SURFACE_HEX.dark.accentText, bg: SURFACE_HEX.dark.elevated, minRatio: 4.5 },
    { theme: 'dark', pair: 'accent button fg', fg: SURFACE_HEX.dark.fg, bg: SURFACE_HEX.dark.accent, minRatio: 4.5 },
    { theme: 'dark', pair: 'correct on surface', fg: SURFACE_HEX.dark.correct, bg: SURFACE_HEX.dark.surface, minRatio: 4.5 },
    { theme: 'dark', pair: 'wrong on surface', fg: SURFACE_HEX.dark.wrong, bg: SURFACE_HEX.dark.surface, minRatio: 4.5 },
    // Warm Lab Paper
    { theme: 'light', pair: 'primary on canvas', fg: SURFACE_HEX.light.textPrimary, bg: SURFACE_HEX.light.canvas, minRatio: 4.5 },
    { theme: 'light', pair: 'primary on surface', fg: SURFACE_HEX.light.textPrimary, bg: SURFACE_HEX.light.surface, minRatio: 4.5 },
    { theme: 'light', pair: 'primary on elevated', fg: SURFACE_HEX.light.textPrimary, bg: SURFACE_HEX.light.elevated, minRatio: 4.5 },
    { theme: 'light', pair: 'secondary on canvas', fg: SURFACE_HEX.light.textSecondary, bg: SURFACE_HEX.light.canvas, minRatio: 4.5 },
    { theme: 'light', pair: 'secondary on surface', fg: SURFACE_HEX.light.textSecondary, bg: SURFACE_HEX.light.surface, minRatio: 4.5 },
    { theme: 'light', pair: 'secondary on elevated', fg: SURFACE_HEX.light.textSecondary, bg: SURFACE_HEX.light.elevated, minRatio: 4.5 },
    { theme: 'light', pair: 'accent text on surface', fg: SURFACE_HEX.light.accentText, bg: SURFACE_HEX.light.surface, minRatio: 4.5 },
    { theme: 'light', pair: 'accent text on canvas', fg: SURFACE_HEX.light.accentText, bg: SURFACE_HEX.light.canvas, minRatio: 4.5 },
    { theme: 'light', pair: 'accent button fg', fg: SURFACE_HEX.light.fg, bg: SURFACE_HEX.light.accent, minRatio: 4.5 },
    { theme: 'light', pair: 'correct on canvas', fg: SURFACE_HEX.light.correct, bg: SURFACE_HEX.light.canvas, minRatio: 4.5 },
    { theme: 'light', pair: 'wrong on canvas', fg: SURFACE_HEX.light.wrong, bg: SURFACE_HEX.light.canvas, minRatio: 4.5 },
  ];

  return checks.map((c) => {
    const ratio = Number(contrastRatio(c.fg, c.bg).toFixed(2));
    return {
      ...c,
      ratio,
      pass: ratio >= c.minRatio,
    };
  });
}

export function computeGuardedAccent(rawHex: string, isDark: boolean): GuardedAccent {
  const raw = normalizeHex(rawHex);
  const surface = isDark ? SURFACE_HEX.dark.surface : SURFACE_HEX.light.surface;
  const elevated = isDark ? SURFACE_HEX.dark.elevated : SURFACE_HEX.light.canvas;
  const hsl = rgbToHsl(hexToRgb(raw));

  const worstContrast = (candidate: string) =>
    Math.min(contrastRatio(candidate, surface), contrastRatio(candidate, elevated));

  // Tune text-safe accent against both surface and elevated/canvas (>= 4.5:1)
  let accentText = raw;
  let adjusted = false;
  if (worstContrast(accentText) < 4.5) {
    adjusted = true;
    const dir = isDark ? 1 : -1;
    let l = hsl.l;
    for (let i = 0; i < 40; i++) {
      l = Math.max(0.1, Math.min(0.92, l + dir * 0.025));
      const candidate = hslToHex(hsl.h, Math.min(0.85, Math.max(hsl.s, 0.45)), l);
      if (worstContrast(candidate) >= 4.7) {
        accentText = candidate;
        break;
      }
      accentText = candidate;
    }
  }

  // Ensure button fill stands out >= 3:1 against both surface and elevated/canvas
  let accent = raw;
  if (worstContrast(accent) < 3.0) {
    adjusted = true;
    const dir = isDark ? 1 : -1;
    let l = hsl.l;
    for (let i = 0; i < 36; i++) {
      l = Math.max(0.12, Math.min(0.88, l + dir * 0.025));
      const candidate = hslToHex(hsl.h, Math.min(0.85, hsl.s), l);
      if (worstContrast(candidate) >= 3.2) {
        accent = candidate;
        break;
      }
      accent = candidate;
    }
  }

  const whiteRatio = contrastRatio(accent, SURFACE_HEX.light.fg);
  const darkRatio = contrastRatio(accent, SURFACE_HEX.dark.fg);
  const accentFg = whiteRatio >= darkRatio ? SURFACE_HEX.light.fg : SURFACE_HEX.dark.fg;

  return {
    raw,
    accent,
    accentText,
    accentFg,
    adjusted,
    ratioOnSurface: Number(worstContrast(accentText).toFixed(2)),
    buttonTextRatio: Number(Math.max(whiteRatio, darkRatio).toFixed(2)),
  };
}
