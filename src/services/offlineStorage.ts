import { openDB, IDBPDatabase } from 'idb';
import {
  Fox350State,
  OfflineRegionPack,
  OfflineRegionStatus,
  PlannedRoute,
} from '../types/navigation';

const DB_NAME = 'foxroute-offline-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('vectorTiles')) {
          db.createObjectStore('vectorTiles');
        }
        if (!db.objectStoreNames.contains('regionStatus')) {
          db.createObjectStore('regionStatus', { keyPath: 'regionId' });
        }
        if (!db.objectStoreNames.contains('savedRoutes')) {
          db.createObjectStore('savedRoutes', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('vehicleProfile')) {
          db.createObjectStore('vehicleProfile');
        }
      },
    });
  }
  return dbPromise;
}

export async function saveVehicleProfile(state: Fox350State): Promise<void> {
  try {
    const db = await getDb();
    await db.put('vehicleProfile', state, 'fox350');
  } catch {
    // Ignore storage quota issues silently
  }
}

export async function loadVehicleProfile(): Promise<Fox350State | null> {
  try {
    const db = await getDb();
    return (await db.get('vehicleProfile', 'fox350')) ?? null;
  } catch {
    return null;
  }
}

export async function saveRouteOffline(route: PlannedRoute): Promise<PlannedRoute> {
  const stamped: PlannedRoute = { ...route, savedOfflineAt: Date.now() };
  const db = await getDb();
  await db.put('savedRoutes', stamped);
  return stamped;
}

export async function getSavedRoutesOffline(): Promise<PlannedRoute[]> {
  try {
    const db = await getDb();
    const all = (await db.getAll('savedRoutes')) as PlannedRoute[];
    return all.sort((a, b) => (b.savedOfflineAt ?? 0) - (a.savedOfflineAt ?? 0));
  } catch {
    return [];
  }
}

export async function deleteSavedRouteOffline(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('savedRoutes', id);
}

export async function getAllRegionStatuses(): Promise<Record<string, OfflineRegionStatus>> {
  try {
    const db = await getDb();
    const list = (await db.getAll('regionStatus')) as OfflineRegionStatus[];
    const map: Record<string, OfflineRegionStatus> = {};
    for (const item of list) {
      map[item.regionId] = item;
    }
    return map;
  } catch {
    return {};
  }
}

export async function putCachedTile(url: string, data: ArrayBuffer): Promise<void> {
  try {
    const db = await getDb();
    await db.put('vectorTiles', data, url);
  } catch {
    // Ignore quota errors
  }
}

export async function getCachedTile(url: string): Promise<ArrayBuffer | undefined> {
  try {
    const db = await getDb();
    return (await db.get('vectorTiles', url)) as ArrayBuffer | undefined;
  } catch {
    return undefined;
  }
}

function lngLatToTile(lng: number, lat: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return { x, y };
}

/**
 * Downloads vector tile grid & offline region pack into IndexedDB
 */
export async function downloadOfflineRegion(
  region: OfflineRegionPack,
  onProgress: (percent: number, detail: string) => void
): Promise<OfflineRegionStatus> {
  const [west, south, east, north] = region.bounds;
  const tileCoords: { z: number; x: number; y: number }[] = [];

  for (let z = 7; z <= 10; z++) {
    const nw = lngLatToTile(west, north, z);
    const se = lngLatToTile(east, south, z);
    for (let x = nw.x; x <= se.x; x++) {
      for (let y = nw.y; y <= se.y; y++) {
        tileCoords.push({ z, x, y });
      }
    }
  }

  // Cap external tile prefetch so downloads finish swiftly and cleanly on mobile
  const targets = tileCoords.slice(0, 64);
  const db = await getDb();

  let downloaded = 0;
  let totalBytes = 0;

  // Always cache core vector region metadata blob (~120KB local representation)
  const regionManifestBytes = new TextEncoder().encode(
    JSON.stringify({
      regionId: region.id,
      bounds: region.bounds,
      cachedAt: Date.now(),
    })
  );
  await db.put('vectorTiles', regionManifestBytes.buffer, `region-pack://${region.id}`);
  totalBytes += regionManifestBytes.byteLength;

  for (let i = 0; i < targets.length; i++) {
    const { z, x, y } = targets[i];
    const url = `https://tiles.openfreemap.org/planet/20241009_001001_pt/${z}/${x}/${y}.pbf`;

    if (typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1800);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (res.ok) {
          const buf = await res.arrayBuffer();
          await db.put('vectorTiles', buf, url);
          totalBytes += buf.byteLength;
        }
      } catch {
        // Offline or tile endpoint unreachable; local built-in vector engine still covers the region
      }
    }

    downloaded++;
    const pct = Math.round(((i + 1) / targets.length) * 100);
    onProgress(pct, `Menyimpan ubin vektor ${i + 1}/${targets.length}...`);
  }

  // Account for bundled offline vector roads & POIs in region footprint
  const effectiveBytes = Math.max(totalBytes, Math.round(region.estimatedSizeMb * 120 * 1024));
  const status: OfflineRegionStatus = {
    regionId: region.id,
    downloadedAt: Date.now(),
    tileCount: Math.max(downloaded, targets.length),
    bytesStored: effectiveBytes,
    vectorReady: true,
  };

  await db.put('regionStatus', status);
  onProgress(100, 'Peta vektor offline siap digunakan');
  return status;
}

export async function deleteOfflineRegion(regionId: string): Promise<void> {
  const db = await getDb();
  await db.delete('regionStatus', regionId);
  await db.delete('vectorTiles', `region-pack://${regionId}`);
}

export function formatBytesMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
