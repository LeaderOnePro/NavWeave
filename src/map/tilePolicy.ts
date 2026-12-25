/**
 * Tile policy for the optional online map layer.
 *
 * The default is always the offline coordinate canvas. Online tiles are an
 * explicit opt-in enhancement using the public OpenStreetMap tile endpoint;
 * there are no API keys, no prefetching, and no bulk caching/downloading.
 * If tiles fail, callers fall back to the offline canvas.
 */
import type { MapMode } from "./types";

export const DEFAULT_MAP_MODE: MapMode = "offline";

export const ONLINE_TILES_WARNING =
  "Online tiles are optional and may require network access.";

export const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_TILE_ATTRIBUTION = "&copy; OpenStreetMap contributors";
export const OSM_TILE_MAX_ZOOM = 19;

export interface TilePolicy {
  mode: MapMode;
  /** null in offline mode — the offline canvas never references a remote URL. */
  url: string | null;
  attribution: string | null;
  maxZoom: number;
  warning: string | null;
}

export function resolveTilePolicy(mode: MapMode): TilePolicy {
  if (mode === "offline") {
    return {
      mode: "offline",
      url: null,
      attribution: null,
      maxZoom: OSM_TILE_MAX_ZOOM,
      warning: null,
    };
  }
  return {
    mode: "tiles",
    url: OSM_TILE_URL,
    attribution: OSM_TILE_ATTRIBUTION,
    maxZoom: OSM_TILE_MAX_ZOOM,
    warning: ONLINE_TILES_WARNING,
  };
}

export function isOnlineTileMode(mode: MapMode): boolean {
  return resolveTilePolicy(mode).url !== null;
}
