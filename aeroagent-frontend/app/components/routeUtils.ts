import type { KecamatanOption, JakartaCity } from './jakartaLocations';
import { findKecamatanOption } from './jakartaLocations';

export interface RouteStationInput {
  stationId: string;
  locationName: string;
  latitude?: number;
  longitude?: number;
  aqi: number;
}

export interface RouteStep {
  instruction: string;
  roadName: string;
  distanceText: string;
  distanceMeters: number;
}

export interface ComputedRouteOption {
  summary: string;
  mainRoads: string[];
  distanceKm: number;
  durationMin: number;
  avgIspu: number;
  maxIspu: number;
  coordinates: [number, number][];
  steps: RouteStep[];
  isRecommended: boolean;
}

export interface SavedRouteSelection {
  originCity: JakartaCity;
  originKecamatan: string;
  destCity: JakartaCity;
  destKecamatan: string;
}

export interface EffectiveRouteResult {
  origin: KecamatanOption;
  destination: KecamatanOption;
  recommended: ComputedRouteOption;
  alternative: ComputedRouteOption | null;
}

export const ROUTE_SELECTION_STORAGE_KEY = 'aeroagent_route_selection_v2';

export const DEFAULT_ROUTE_SELECTION: SavedRouteSelection = {
  originCity: 'Jakarta Selatan',
  originKecamatan: 'Tebet',
  destCity: 'Jakarta Pusat',
  destKecamatan: 'Menteng'
};

export const loadRouteSelection = (): SavedRouteSelection => {
  if (typeof window === 'undefined') return DEFAULT_ROUTE_SELECTION;
  try {
    const raw = localStorage.getItem(ROUTE_SELECTION_STORAGE_KEY);
    if (!raw) return DEFAULT_ROUTE_SELECTION;
    const p = JSON.parse(raw);
    if (p.originCity && p.originKecamatan && p.destCity && p.destKecamatan) return p;
  } catch {}
  return DEFAULT_ROUTE_SELECTION;
};

export const saveRouteSelection = (selection: SavedRouteSelection) => {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(ROUTE_SELECTION_STORAGE_KEY, JSON.stringify(selection)); } catch {}
};

export const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * 6371 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export const estimateIspuAtPoint = (lat: number, lon: number, stations: RouteStationInput[]): number => {
  const valid = stations.filter((s) => typeof s.latitude === 'number' && typeof s.longitude === 'number');
  if (valid.length === 0) return 75;
  let wSum = 0, wTotal = 0;
  for (const st of valid) {
    const w = 1 / Math.pow(haversineKm(lat, lon, st.latitude as number, st.longitude as number) + 0.35, 2);
    wSum += w * (Number(st.aqi) || 60);
    wTotal += w;
  }
  return wTotal > 0 ? wSum / wTotal : 75;
};

const evaluateRoutePollution = (coords: [number, number][], stations: RouteStationInput[]) => {
  if (coords.length === 0) return { avgIspu: 75, maxIspu: 75 };
  const step = Math.max(1, Math.floor(coords.length / Math.min(coords.length, 30)));
  let sum = 0, maxVal = 0, count = 0;
  for (let i = 0; i < coords.length; i += step) {
    const v = estimateIspuAtPoint(coords[i][0], coords[i][1], stations);
    sum += v; if (v > maxVal) maxVal = v; count++;
  }
  const end = coords[coords.length - 1];
  const ev = estimateIspuAtPoint(end[0], end[1], stations);
  sum += ev; if (ev > maxVal) maxVal = ev; count++;
  return { avgIspu: Math.round(sum / Math.max(1, count)), maxIspu: Math.round(maxVal) };
};

const formatDistance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(10, Math.round(m))} m`);

const formatStepText = (type: string, mod: string | undefined, road: string, destLabel: string) => {
  const t = road ? `ke ${road}` : 'mengikuti jalur';
  if (type === 'depart') return road ? `Mulai perjalanan melalui ${road}` : 'Mulai perjalanan dari titik asal';
  if (type === 'arrive') return `Tiba di tujuan (${destLabel})`;
  if (type === 'roundabout' || type === 'rotary') return road ? `Masuk bundaran lalu keluar menuju ${road}` : 'Masuk bundaran dan lanjutkan perjalanan';
  if (type === 'merge') return road ? `Bergabung ke jalur ${road}` : 'Bergabung ke jalur utama';
  if (type === 'on ramp') return road ? `Masuk jalur menuju ${road}` : 'Masuk jalur jalan utama';
  if (type === 'off ramp') return road ? `Keluar jalur menuju ${road}` : 'Keluar jalur menuju jalan berikutnya';
  if (type === 'fork') {
    if (mod?.includes('left')) return road ? `Ambil percabangan kiri ke ${road}` : 'Ambil percabangan kiri';
    if (mod?.includes('right')) return road ? `Ambil percabangan kanan ke ${road}` : 'Ambil percabangan kanan';
    return `Ikuti percabangan ${t}`;
  }
  switch (mod) {
    case 'left': return `Belok kiri ${t}`;
    case 'slight left': return `Serong kiri ${t}`;
    case 'sharp left': return `Belok tajam ke kiri ${t}`;
    case 'right': return `Belok kanan ${t}`;
    case 'slight right': return `Serong kanan ${t}`;
    case 'sharp right': return `Belok tajam ke kanan ${t}`;
    case 'uturn': return road ? `Putar balik di ${road}` : 'Putar balik';
    default: return road ? `Lurus terus di ${road}` : 'Lurus terus mengikuti jalan';
  }
};

interface OsrmRouteRaw {
  distance: number;
  duration: number;
  geometry: { coordinates: [number, number][] };
  legs: { steps?: { name?: string; ref?: string; distance: number; maneuver?: { type?: string; modifier?: string } }[] }[];
}

const parseOsrmRoute = (raw: OsrmRouteRaw, stations: RouteStationInput[], destLabel: string): ComputedRouteOption => {
  const coords: [number, number][] = (raw.geometry?.coordinates || []).map(([lon, lat]) => [lat, lon]);
  const { avgIspu, maxIspu } = evaluateRoutePollution(coords, stations);
  const steps: RouteStep[] = [];
  const roadMap = new Map<string, number>();

  for (const leg of raw.legs || []) {
    for (const st of leg.steps || []) {
      const type = st.maneuver?.type || 'continue';
      const road = (st.name || st.ref || '').trim();
      if (road) roadMap.set(road, (roadMap.get(road) || 0) + (st.distance || 0));
      if (!road && st.distance < 30 && type !== 'depart' && type !== 'arrive') continue;

      const instruction = formatStepText(type, st.maneuver?.modifier, road, destLabel);
      const prev = steps[steps.length - 1];
      if (prev && road && prev.roadName === road && type !== 'arrive' && type !== 'depart') {
        prev.distanceMeters += st.distance;
        prev.distanceText = formatDistance(prev.distanceMeters);
      } else {
        steps.push({
          instruction,
          roadName: road || (type === 'arrive' ? destLabel : 'Jalan Penghubung'),
          distanceMeters: st.distance || 0,
          distanceText: type === 'arrive' ? 'Tujuan' : formatDistance(st.distance || 0)
        });
      }
    }
  }

  const mainRoads = Array.from(roadMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n);
  return {
    summary: mainRoads.length > 0 ? `via ${mainRoads.slice(0, 2).join(' & ')}` : 'via Jalur Utama DKI Jakarta',
    mainRoads,
    distanceKm: Number(((raw.distance || 0) / 1000).toFixed(1)),
    durationMin: Math.max(2, Math.round((raw.duration || 0) / 60)),
    avgIspu,
    maxIspu,
    coordinates: coords,
    steps,
    isRecommended: false
  };
};

const fetchOsrmRoutes = async (pts: { latitude: number; longitude: number }[], alt: boolean): Promise<OsrmRouteRaw[]> => {
  const coordStr = pts.map((p) => `${p.longitude},${p.latitude}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?alternatives=${alt ? '3' : 'false'}&steps=true&geometries=geojson&overview=full`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return [];
    const data = await res.json();
    return data.code === 'Ok' && Array.isArray(data.routes) ? data.routes : [];
  } catch { return []; } finally { clearTimeout(timer); }
};

export const calculateEffectiveRoute = async (
  selection: SavedRouteSelection,
  stations: RouteStationInput[]
): Promise<EffectiveRouteResult> => {
  const origin = findKecamatanOption(selection.originCity, selection.originKecamatan);
  const destination = findKecamatanOption(selection.destCity, selection.destKecamatan);
  const destLabel = `${destination.name}, ${destination.city}`;

  if (origin.name === destination.name && origin.city === destination.city) {
    const ispu = Math.round(estimateIspuAtPoint(origin.latitude, origin.longitude, stations));
    return {
      origin, destination, alternative: null,
      recommended: {
        summary: `Area ${origin.name}, ${origin.city}`, mainRoads: [origin.name], distanceKm: 0, durationMin: 0, avgIspu: ispu, maxIspu: ispu,
        coordinates: [[origin.latitude, origin.longitude]],
        steps: [{ instruction: `Anda sudah berada di kecamatan tujuan (${destLabel}).`, roadName: origin.name, distanceMeters: 0, distanceText: '0 m' }],
        isRecommended: true
      }
    };
  }

  const directRaw = await fetchOsrmRoutes([origin, destination], true);
  const candidates: ComputedRouteOption[] = directRaw.map((r) => parseOsrmRoute(r, stations, destLabel));

  const directKm = Math.max(0.5, haversineKm(origin.latitude, origin.longitude, destination.latitude, destination.longitude));
  const cleanDetour = stations
    .filter((s) => typeof s.latitude === 'number' && typeof s.longitude === 'number')
    .map((s) => ({
      station: s,
      viaDist: haversineKm(origin.latitude, origin.longitude, s.latitude as number, s.longitude as number) +
        haversineKm(s.latitude as number, s.longitude as number, destination.latitude, destination.longitude)
    }))
    .filter((x) => x.viaDist <= directKm * 1.45 && x.viaDist >= directKm * 1.03)
    .sort((a, b) => a.station.aqi - b.station.aqi)[0];

  if (cleanDetour) {
    const detourRaw = await fetchOsrmRoutes([origin, { latitude: cleanDetour.station.latitude as number, longitude: cleanDetour.station.longitude as number }, destination], false);
    if (detourRaw[0]) {
      const parsed = parseOsrmRoute(detourRaw[0], stations, destLabel);
      if (!candidates.some((c) => Math.abs(c.distanceKm - parsed.distanceKm) < 0.2 && c.summary === parsed.summary)) {
        candidates.push(parsed);
      }
    }
  }

  if (candidates.length === 0) {
    const fallbackCoords: [number, number][] = [[origin.latitude, origin.longitude], [(origin.latitude + destination.latitude) / 2, (origin.longitude + destination.longitude) / 2], [destination.latitude, destination.longitude]];
    const { avgIspu, maxIspu } = evaluateRoutePollution(fallbackCoords, stations);
    const estKm = Number((directKm * 1.25).toFixed(1));
    return {
      origin, destination, alternative: null,
      recommended: {
        summary: `via Koridor ${origin.city} – ${destination.city}`, mainRoads: [`Koridor ${origin.name}`, `Koridor ${destination.name}`],
        distanceKm: estKm, durationMin: Math.max(5, Math.round(estKm * 3.2)), avgIspu, maxIspu, coordinates: fallbackCoords, isRecommended: true,
        steps: [
          { instruction: `Mulai perjalanan dari ${origin.name}, ${origin.city}`, roadName: origin.name, distanceMeters: Math.round(estKm * 500), distanceText: formatDistance(estKm * 500) },
          { instruction: `Ikuti jalur arteri menuju ${destLabel}`, roadName: `Koridor ${destination.city}`, distanceMeters: Math.round(estKm * 500), distanceText: formatDistance(estKm * 500) },
          { instruction: `Tiba di tujuan (${destLabel})`, roadName: destination.name, distanceMeters: 0, distanceText: 'Tujuan' }
        ]
      }
    };
  }

  const minDist = Math.min(...candidates.map((c) => Math.max(0.1, c.distanceKm)));
  const minIspu = Math.min(...candidates.map((c) => Math.max(1, c.avgIspu)));
  const ranked = candidates
    .map((c) => ({ route: c, score: 0.5 * (c.distanceKm / minDist) + 0.5 * (c.avgIspu / minIspu) }))
    .sort((a, b) => a.score - b.score)
    .map((x) => x.route);

  return {
    origin,
    destination,
    recommended: { ...ranked[0], isRecommended: true },
    alternative: ranked[1] ? { ...ranked[1], isRecommended: false } : null
  };
};