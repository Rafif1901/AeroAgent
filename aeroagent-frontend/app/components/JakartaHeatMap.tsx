"use client";

import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getIspuVisual, type StationPoint } from './ispuUtils';

interface MarkerEntry {
  marker: L.CircleMarker;
  station: StationPoint;
}

type MarkerRegistry = Record<string, MarkerEntry>;

interface JakartaHeatMapProps {
  stations: StationPoint[];
  selectedStationId: string | null;
  onSelectStation: (station: StationPoint) => void;
}

export default function JakartaHeatMap({
  stations,
  selectedStationId,
  onSelectStation
}: JakartaHeatMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef<MarkerRegistry>({});
  const [hoveredStationId, setHoveredStationId] = useState<string | null>(null);

  // 1. Inisialisasi Peta Satelit DKI Jakarta sekali saja
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [-6.2146, 106.8451],
      zoom: 12,
      minZoom: 11,
      maxZoom: 17,
      zoomControl: false
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Layer 1: Citra Satelit (Esri World Imagery)
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri — Satellite View DKI Jakarta',
        maxZoom: 18
      }
    ).addTo(map);

    // Layer 2: Label wilayah & jalan Jakarta
    L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}{r}.png',
      {
        subdomains: 'abcd',
        maxZoom: 18,
        opacity: 0.9
      }
    ).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // 2. Render 15 titik + rambatan heatmap pudar saat data stasiun berubah
  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;

    group.clearLayers();
    markersRef.current = {};

    stations.forEach((station) => {
      const visual = getIspuVisual(station.aqi);
      const latlng: [number, number] = [station.latitude, station.longitude];

      const spreadLayers = [
        { factor: 1.0, opacity: 0.07 },
        { factor: 0.72, opacity: 0.14 },
        { factor: 0.46, opacity: 0.24 },
        { factor: 0.25, opacity: 0.36 }
      ];

      spreadLayers.forEach((layer) => {
        L.circle(latlng, {
          radius: visual.maxRadiusMeters * layer.factor,
          fillColor: visual.baseColor,
          fillOpacity: layer.opacity,
          stroke: false,
          interactive: false
        }).addTo(group);
      });

      const isSelected = selectedStationId === station.stationId;
      const isHovered = hoveredStationId === station.stationId;
      const isDark = isSelected || isHovered;

      const coreMarker = L.circleMarker(latlng, {
        radius: isSelected ? 14 : isHovered ? 13 : 10,
        fillColor: isDark ? visual.darkColor : visual.baseColor,
        fillOpacity: 0.96,
        color: isSelected ? '#0f172a' : '#ffffff',
        weight: isSelected ? 3.5 : isHovered ? 3 : 2.5
      }).addTo(group);

      coreMarker.bindTooltip(
        `<div style="font-family:sans-serif;font-size:12px;">
           <strong>${station.locationName}</strong> (${station.stationId})<br/>
           ISPU: <strong>${station.aqi}</strong> &bull; ${station.latestReading?.categori || visual.label}
         </div>`,
        { direction: 'top', offset: [0, -10] }
      );

      coreMarker.on('mouseover', () => setHoveredStationId(station.stationId));
      coreMarker.on('mouseout', () =>
        setHoveredStationId((prev) => (prev === station.stationId ? null : prev))
      );
      coreMarker.on('click', () => onSelectStation(station));

      markersRef.current[station.stationId] = { marker: coreMarker, station };
    });
  }, [stations]);

  // 3. Sinkronisasi warna gelap/normal secara instan saat hover atau klik berubah
  useEffect(() => {
    Object.entries(markersRef.current).forEach(([stationId, entry]) => {
      const { marker, station } = entry;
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

  return <div ref={mapContainerRef} className="w-full h-full z-0" />;
}