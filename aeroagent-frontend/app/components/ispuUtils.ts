export interface StationPoint {
  stationId: string;
  locationName: string;
  region: string;
  latitude: number;
  longitude: number;
  aqi: number;
  latestReading: {
    pm25: number;
    pm10: number;
    so2: number;
    co: number;
    o3: number;
    no2: number;
    ispuMax?: number;
    criticalPollutant?: string;
    categori: string;
    temperature?: number;
    humidity?: number;
    windSpeed?: number;
    timestamp?: string;
  };
}

export const getIspuVisual = (aqi: number) => {
  if (aqi <= 50) {
    return {
      label: 'BAIK',
      baseColor: '#22c55e',
      darkColor: '#14532d',
      badgeBg: 'bg-green-500',
      softBg: 'bg-green-50',
      textAccent: 'text-green-600',
      maxRadiusMeters: 1500
    };
  }
  if (aqi <= 100) {
    return {
      label: 'SEDANG',
      baseColor: '#eab308',
      darkColor: '#854d0e',
      badgeBg: 'bg-yellow-500',
      softBg: 'bg-yellow-50',
      textAccent: 'text-yellow-600',
      maxRadiusMeters: 2200
    };
  }
  if (aqi <= 199) {
    return {
      label: 'TIDAK SEHAT',
      baseColor: '#ef4444',
      darkColor: '#991b1b',
      badgeBg: 'bg-red-500',
      softBg: 'bg-red-50',
      textAccent: 'text-red-600',
      maxRadiusMeters: 3000
    };
  }
  return {
    label: 'SANGAT TIDAK SEHAT',
    baseColor: '#dc2626',
    darkColor: '#450a0a',
    badgeBg: 'bg-rose-800',
    softBg: 'bg-rose-50',
    textAccent: 'text-rose-800',
    maxRadiusMeters: 3800
  };
};