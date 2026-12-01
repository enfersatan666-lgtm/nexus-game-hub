import { getGifConfig, type GifConfig } from './gifApi';

/** Provider configured through VITE_GIPHY_API_KEY / VITE_TENOR_API_KEY, or null (GIF button hidden). */
export function useGifConfig(): GifConfig | null {
  const env = import.meta.env as Record<string, string | undefined>;
  return getGifConfig({ VITE_GIPHY_API_KEY: env.VITE_GIPHY_API_KEY, VITE_TENOR_API_KEY: env.VITE_TENOR_API_KEY });
}
