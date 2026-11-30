"use client";

import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getIspuVisual, type StationPoint } from './ispuUtils';
import type { EffectiveRouteResult } from './routeUtils';

export type SelectedRouteType = 'recommended' | 'alternative';

type MarkerRegistry = Record<string, { marker: L.CircleMarker; station: StationPoint }>;

interface JakartaHeatMapProps {
  stations: StationPoint[];
  selectedStationId: string | null;
  onSelectStation: (station: StationPoint) => void;
  activeRoute: EffectiveRouteResult | null;
  selectedRouteType: SelectedRouteType;
  onSelectRouteType: (type: SelectedRouteType) => void;
}

export default function JakartaHeatMap({
  stations,
  selectedStationId,
  onSelectStation,
  activeRoute,
  selectedRouteType,
  onSelectRouteType
}: JakartaHeatMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerGroupRef = useRef<L.LayerGroup | null>(null);
  const routeGroupRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef<MarkerRegistry>({});
  const lastFittedKeyRef = useRef<string>('');
  const [hoveredStationId, setHoveredStationId] = useState<string | null>(null);

  // 1. Inisialisasi Peta DKI Jakarta (Maps View)
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [-6.2146, 106.8451],
      zoom: 12,
      minZoom: 11,
      maxZoom: 18,
      zoomControl: false
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(map);

    mapInstanceRef.current = map;
    markerGroupRef.current = L.layerGroup().addTo(map);
    routeGroupRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markerGroupRef.current = null;
      routeGroupRef.current = null;
    };
  }, []);

  // 2. Render 15 titik SPKU + rambatan heatmap
  useEffect(() => {
    const group = markerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    markersRef.current = {};

    stations.forEach((station) => {
      const visual = getIspuVisual(station.aqi);
      const latlng: [number, number] = [station.latitude, station.longitude];

      [
        { factor: 1.0, opacity: 0.09 },
        { factor: 0.72, opacity: 0.17 },
        { factor: 0.46, opacity: 0.27 },
        { factor: 0.25, opacity: 0.40 }
      ].forEach((l) => {
        L.circle(latlng, {
          radius: visual.maxRadiusMeters * l.factor,
          fillColor: visual.baseColor,
          fillOpacity: l.opacity,
          stroke: false,
          interactive: false
        }).addTo(group);
      });

      const isSelected = selectedStationId === station.stationId;
      const isHovered = hoveredStationId === station.stationId;
      const isDark = isSelected || isHovered;

      const core = L.circleMarker(latlng, {
        radius: isSelected ? 14 : isHovered ? 13 : 10,
        fillColor: isDark ? visual.darkColor : visual.baseColor,
        fillOpacity: 0.96,
        color: isSelected ? '#0f172a' : '#ffffff',
        weight: isSelected ? 3.5 : isHovered ? 3 : 2.5
      }).addTo(group);

      core.bindTooltip(
        `<div style="font-family:sans-serif;font-size:12px;"><strong>${station.locationName}</strong> (${station.stationId})<br/>ISPU: <strong>${station.aqi}</strong> &bull; ${station.latestReading?.categori || visual.label}</div>`,
        { direction: 'top', offset: [0, -10] }
      );
      core.on('mouseover', () => setHoveredStationId(station.stationId));
      core.on('mouseout', () => setHoveredStationId((prev) => (prev === station.stationId ? null : prev)));
      core.on('click', () => onSelectStation(station));
      markersRef.current[station.stationId] = { marker: core, station };
    });
  }, [stations]);

  // 3. Sinkronisasi warna hover / terpilih pada titik SPKU
  useEffect(() => {
    Object.entries(markersRef.current).forEach(([stationId, { marker, station }]) => {
      const visual = getIspuVisual(station.aqi);
      const isSelected = selectedStationId === stationId;
      const isHovered = hoveredStationId === stationId;
      const isDark = isSelected || isHovered;

      marker.setStyle({
        radius: isSelected ? 14 : isHovered ? 13 : 10,
        fillColor: isDark ? visual.darkColor : visual.baseColor,
        fillOpacity: 0.96,
        color: isSelected ? '#0f172a' : '#ffffff',
        weight: isSelected ? 3.5 : isHovered ? 3 : 2.5
      });
      if (isDark) marker.bringToFront();
    });
  }, [selectedStationId, hoveredStationId]);

  // 4. Render Rute Utama (Biru Tua) + Rute Alternatif (Biru Muda) + Pin Asal (A) & Tujuan (B)
  useEffect(() => {
    const routeGroup = routeGroupRef.current;
    const map = mapInstanceRef.current;
    if (!routeGroup || !map) return;

    routeGroup.clearLayers();
    if (!activeRoute || activeRoute.recommended.coordinates.length < 2) return;

    const recCoords = activeRoute.recommended.coordinates;
    const altRoute = activeRoute.alternative;
    const altCoords = altRoute && altRoute.coordinates.length >= 2 ? altRoute.coordinates : null;

    const drawRecommended = () => {
      const isFocused = selectedRouteType === 'recommended' || !altCoords;
      L.polyline(recCoords, {
        color: '#1e3a8a',
        weight: isFocused ? 9 : 7.5,
        opacity: isFocused ? 0.45 : 0.25,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(routeGroup);

      const recLine = L.polyline(recCoords, {
        color: '#2563eb',
        weight: isFocused ? 5.5 : 4.5,
        opacity: isFocused ? 0.96 : 0.78,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(routeGroup);

      recLine.bindTooltip(
        `<div style="font-family:sans-serif;font-size:12px;">
           <strong style="color:#2563eb;">Rute Utama</strong><br/>
           ${activeRoute.origin.name} &rarr; ${activeRoute.destination.name} (${activeRoute.recommended.summary})<br/>
           ${activeRoute.recommended.distanceKm} km &bull; ${activeRoute.recommended.durationMin} mnt &bull; Avg ISPU ${activeRoute.recommended.avgIspu}
         </div>`,
        { sticky: true }
      );
      recLine.on('click', () => onSelectRouteType('recommended'));
    };

    const drawAlternative = () => {
      if (!altRoute || !altCoords) return;
      const isFocused = selectedRouteType === 'alternative';

      L.polyline(altCoords, {
        color: '#0284c7',
        weight: isFocused ? 8.5 : 7,
        opacity: isFocused ? 0.45 : 0.30,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(routeGroup);

      const altLine = L.polyline(altCoords, {
        color: '#38bdf8', // Biru muda
        weight: isFocused ? 5.5 : 4.5,
        opacity: isFocused ? 0.98 : 0.88,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(routeGroup);

      altLine.bindTooltip(
        `<div style="font-family:sans-serif;font-size:12px;">
           <strong style="color:#0284c7;">Rute Alternatif</strong><br/>
           ${activeRoute.origin.name} &rarr; ${activeRoute.destination.name} (${altRoute.summary})<br/>
           ${altRoute.distanceKm} km &bull; ${altRoute.durationMin} mnt &bull; Avg ISPU ${altRoute.avgIspu}
         </div>`,
        { sticky: true }
      );
      altLine.on('click', () => onSelectRouteType('alternative'));
    };

    // Gambar rute yang tidak sedang difokuskan lebih dulu agar rute yang aktif berada di lapisan atas
    if (selectedRouteType === 'alternative' && altCoords) {
      drawRecommended();
      drawAlternative();
    } else {
      drawAlternative();
      drawRecommended();
    }

    const makePin = (label: string, bg: string) =>
      L.divIcon({
        className: 'custom-route-pin',
        html: `<div style="width:28px;height:28px;border-radius:9999px;background:${bg};color:#fff;border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;font-family:sans-serif;">${label}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });

    L.marker([activeRoute.origin.latitude, activeRoute.origin.longitude], { icon: makePin('A', '#0aa389') })
      .bindTooltip(`<strong>Asal:</strong> ${activeRoute.origin.name}, ${activeRoute.origin.city}`, { direction: 'top', offset: [0, -14] })
      .addTo(routeGroup);
    L.marker([activeRoute.destination.latitude, activeRoute.destination.longitude], { icon: makePin('B', '#2563eb') })
      .bindTooltip(`<strong>Tujuan:</strong> ${activeRoute.destination.name}, ${activeRoute.destination.city}`, { direction: 'top', offset: [0, -14] })
      .addTo(routeGroup);

    // Auto-fit layar mencakup rute utama & alternatif saat kombinasi asal-tujuan berubah
    const key = `${activeRoute.origin.name}-${activeRoute.destination.name}`;
    if (lastFittedKeyRef.current !== key) {
      const combinedCoords = altCoords ? [...recCoords, ...altCoords] : recCoords;
      map.fitBounds(L.latLngBounds(combinedCoords), { padding: [90, 90], maxZoom: 14 });
      lastFittedKeyRef.current = key;
    }
  }, [activeRoute, selectedRouteType, onSelectRouteType]);

  return <div ref={mapContainerRef} className="w-full h-full z-0" />;
}