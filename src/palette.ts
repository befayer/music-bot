import { useEffect, useState } from "react";

/**
 * Background colors taken from a cover (Deezer covers are served with CORS, so the canvas stays readable).
 * The dominant *colourful* hue wins over large black/white areas, then it is toned so text stays readable.
 */
export type Tones = {
  /** Full-screen player: deep, saturated, white text on top. */
  deep: string;
  deeper: string;
  /** Tints for the light / dark theme (mini player, home card). */
  light: string;
  dark: string;
  /** For Telegram's header/background bars (hex). */
  deepHex: string;
};

type RGB = [number, number, number];

function rgbToHsl([r, g, b]: RGB): RGB {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb([h, s, l]: RGB): RGB {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

const css = (rgb: RGB) => `rgb(${rgb.map(Math.round).join(" ")})`;
const hex = (rgb: RGB) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Dominant colour: 24 hue buckets weighted by saturation; greyscale covers fall back to their average. */
function dominant(data: Uint8ClampedArray): RGB {
  const buckets = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  let gr = 0,
    gg = 0,
    gb = 0,
    gn = 0;
  for (let i = 0; i < data.length; i += 4) {
    const rgb: RGB = [data[i]!, data[i + 1]!, data[i + 2]!];
    const [h, s, l] = rgbToHsl(rgb);
    gr += rgb[0];
    gg += rgb[1];
    gb += rgb[2];
    gn++;
    if (s < 0.18 || l < 0.08 || l > 0.94) continue;
    const w = s * s * (1 - Math.abs(l - 0.5));
    const k = buckets[Math.floor(h * 24) % 24]!;
    k.w += w;
    k.r += rgb[0] * w;
    k.g += rgb[1] * w;
    k.b += rgb[2] * w;
  }
  // Merge each bucket with its neighbours so a hue split across two buckets still wins.
  let best = -1;
  let bestW = 0;
  buckets.forEach((_, i) => {
    const w = buckets[(i + 23) % 24]!.w * 0.5 + buckets[i]!.w + buckets[(i + 1) % 24]!.w * 0.5;
    if (w > bestW) (bestW = w), (best = i);
  });
  // Too little colour (under ~3% of the area) → the cover is essentially black/white/grey.
  if (best < 0 || bestW < gn * 0.012) return [gr / gn, gg / gn, gb / gn];
  const k = buckets[best]!;
  return [k.r / k.w, k.g / k.w, k.b / k.w];
}

function tones(rgb: RGB): Tones {
  const [h, s0] = rgbToHsl(rgb);
  const s = clamp(s0, 0, 0.62);
  const deep = hslToRgb([h, s, s < 0.08 ? 0.2 : 0.28]);
  return {
    deep: css(deep),
    deeper: css(hslToRgb([h, s, 0.12])),
    light: css(hslToRgb([h, Math.min(s, 0.45), 0.92])),
    dark: css(hslToRgb([h, Math.min(s, 0.5), 0.17])),
    deepHex: hex(deep),
  };
}

const cache = new Map<string, Promise<Tones | null>>();

export function coverTones(url: string): Promise<Tones | null> {
  let p = cache.get(url);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = c.height = 40;
          const ctx = c.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(img, 0, 0, 40, 40);
          resolve(tones(dominant(ctx.getImageData(0, 0, 40, 40).data)));
        } catch {
          resolve(null); // canvas tainted (no CORS) — keep the default background
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    cache.set(url, p);
  }
  return p;
}

/** Tones of a cover; keeps the previous ones until the next cover is analysed, so colours cross-fade. */
export function useCoverTones(url: string | undefined): Tones | null {
  const [t, setT] = useState<Tones | null>(null);
  useEffect(() => {
    if (!url) return setT(null);
    let alive = true;
    void coverTones(url).then((v) => alive && setT(v));
    return () => {
      alive = false;
    };
  }, [url]);
  return t;
}
