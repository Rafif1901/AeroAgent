"use client";

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, LayoutDashboard, RefreshCw, X, Clock, Layers, LogOut, Satellite, Map as MapIcon
} from 'lucide-react';
import { getIspuVisual, type StationPoint } from '../components/ispuUtils';
import type { MapViewMode } from '../components/JakartaHeatMap';

const JakartaHeatMap = dynamic(() => import('../components/JakartaHeatMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-slate-900 text-teal-200 font-semibold text-sm">
      Memuat Peta Heatmap DKI Jakarta...
    </div>
  )
});

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

export default function HeatmapPage() {
  const router = useRouter();
  const [isAuthChecked, setIsAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState<{ username: string; role: string } | null>(null);

  const [mapMode, setMapMode] = useState<MapViewMode>('satellite');
  const [stations, setStations] = useState<StationPoint[]>([]);
  const [selectedStation, setSelectedStation] = useState<StationPoint | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [connectionWarning, setConnectionWarning] = useState('');

  // AUTH GUARD: Wajib login sebelum masuk ke Heatmap
  useEffect(() => {
    const token = localStorage.getItem('aeroagent_token');
    const saved = localStorage.getItem('aeroagent_user');
    if (!token || !saved) {
      router.replace('/login?authRequired=1&next=/heatmap');
      return;
    }

    try {
      setCurrentUser(JSON.parse(saved));
      setIsAuthChecked(true);
    } catch {
      localStorage.removeItem('aeroagent_token');
      localStorage.removeItem('aeroagent_user');
      router.replace('/login?authRequired=1&next=/heatmap');
    }
  }, [router]);

  const handleLogout = () => {
    localStorage.removeItem('aeroagent_token');
    localStorage.removeItem('aeroagent_user');
    setCurrentUser(null);
    router.push('/');
  };

  const fetchStations = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/dashboard/overview`);
      if (!res.ok) throw new Error('Backend error');
      const data = await res.json();

      setConnectionWarning('');

      if (data.success && Array.isArray(data.summary?.allStations)) {
        const list: StationPoint[] = data.summary.allStations;
        setStations(list);

        if (data.lastRandomizedAt) {
          setLastUpdated(
            new Date(data.lastRandomizedAt).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit'
            }) + ' WIB'
          );
        }

        setSelectedStation((prev) => {
          if (!prev) return null;
          return list.find((s) => s.stationId === prev.stationId) || prev;
        });
      }
    } catch {
      setConnectionWarning('Server backend (port 5000) belum aktif. Jalankan "node server.js" di folder backend.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAuthChecked) return;
    fetchStations();
    const interval = setInterval(fetchStations, 60 * 1000);
    return () => clearInterval(interval);
  }, [isAuthChecked, fetchStations]);

  if (!isAuthChecked) {
    return (
      <div className="w-screen h-screen bg-slate-900 flex items-center justify-center font-sans text-teal-200 font-semibold text-sm">
        Memverifikasi sesi login...
      </div>
    );
  }

  const activeVisual = selectedStation ? getIspuVisual(selectedStation.aqi) : null;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-900 font-sans">
      {/* HEADER FLOATING NAVIGATION */}
      <div className="absolute top-4 left-4 right-4 z-[1000] flex flex-wrap items-center justify-between gap-3 pointer-events-none">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 bg-white/95 backdrop-blur-md px-4 py-2.5 rounded-2xl shadow-xl border border-white/60">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-700 hover:text-[#0aa389] transition"
            >
              <ArrowLeft size={16} />
              Home
            </Link>
            <span className="text-slate-300">|</span>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0aa389] hover:bg-teal-600 text-white text-xs sm:text-sm font-bold rounded-xl transition"
            >
              <LayoutDashboard size={15} />
              Dashboard
            </Link>
          </div>

          {/* TOGGLE MAP VIEW: SATELLITE vs MAPS */}
          <div className="flex items-center bg-white/95 backdrop-blur-md p-1 rounded-2xl shadow-xl border border-white/60">
            <button
              type="button"
              onClick={() => setMapMode('satellite')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                mapMode === 'satellite'
                  ? 'bg-[#1c3547] text-white shadow'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Satellite size={14} />
              Satellite
            </button>
            <button
              type="button"
              onClick={() => setMapMode('maps')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                mapMode === 'maps'
                  ? 'bg-[#1c3547] text-white shadow'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <MapIcon size={14} />
              Maps
            </button>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-3 bg-white/95 backdrop-blur-md px-4 py-2.5 rounded-2xl shadow-xl border border-white/60">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Layers size={15} className="text-[#0aa389]" />
            <span className="font-bold text-slate-800">{stations.length} Titik SPKU Jakarta</span>
          </div>
          {lastUpdated && (
            <div className="hidden md:flex items-center gap-1 text-xs text-slate-500 border-l border-slate-200 pl-3">
              <Clock size={14} />
              <span>Update: {lastUpdated} (Tiap 10 mnt)</span>
            </div>
          )}
          <button
            onClick={fetchStations}
            title="Muat Ulang Data Peta"
            className="p-1.5 rounded-lg bg-slate-100 hover:bg-teal-50 text-teal-700 transition cursor-pointer"
          >
            <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
          </button>
          {currentUser && (
            <button
              onClick={handleLogout}
              title={`Logout (${currentUser.username})`}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold transition cursor-pointer"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          )}
        </div>
      </div>

      {/* PERINGATAN JIKA BACKEND MATI */}
      {connectionWarning && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-[1000] bg-amber-50 border border-amber-300 text-amber-800 px-4 py-2 rounded-xl shadow-lg text-xs font-semibold">
          {connectionWarning}
        </div>
      )}

      {/* PETA HEATMAP FULLSCREEN */}
      <JakartaHeatMap
        stations={stations}
        selectedStationId={selectedStation?.stationId || null}
        onSelectStation={(st) => setSelectedStation(st)}
        mapMode={mapMode}
      />

      {/* LEGENDA SKALA WARNA ISPU */}
      <div className="absolute bottom-5 left-5 z-[1000] bg-white/95 backdrop-blur-md px-4 py-3 rounded-2xl shadow-xl border border-white/60 text-xs">
        <p className="font-extrabold text-slate-800 mb-2">Skala Keparahan ISPU Jakarta</p>
        <div className="flex flex-wrap gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-full bg-[#22c55e] border border-white shadow"></span>
            <span className="text-slate-700 font-semibold">Baik (≤50)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-full bg-[#eab308] border border-white shadow"></span>
            <span className="text-slate-700 font-semibold">Sedang (51-100)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-full bg-[#ef4444] border border-white shadow"></span>
            <span className="text-slate-700 font-semibold">Tidak Sehat (101-199)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-full bg-[#dc2626] border border-white shadow"></span>
            <span className="text-slate-700 font-semibold">Sangat Tidak Sehat (≥200)</span>
          </div>
        </div>
      </div>

      {/* CARD RINGKASAN TITIK TERPILIH */}
      {selectedStation && activeVisual && (
        <div className="absolute top-20 right-5 z-[1000] w-[350px] max-w-[92vw] bg-white rounded-3xl overflow-hidden shadow-2xl border border-teal-100">
          <div className="relative h-32">
            <img src="/photo2.png" alt="Jakarta" className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-b from-white/85 via-white/55 to-white/10 pointer-events-none"></div>

            <div className="absolute top-3 left-0 w-full text-center px-10 pointer-events-none z-10">
              <h3 className="text-base font-extrabold text-slate-800 truncate">
                {selectedStation.locationName}, {selectedStation.region}
              </h3>
              <div className="text-4xl font-black text-[#1c3547] leading-tight">{selectedStation.aqi}</div>
              <span className={`inline-block ${activeVisual.badgeBg} text-white px-3 py-0.5 rounded-full text-[11px] font-bold shadow-sm`}>
                ISPU: {selectedStation.latestReading?.categori || activeVisual.label}
              </span>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedStation(null);
              }}
              className="absolute top-3 right-3 z-20 w-7 h-7 rounded-full bg-white/95 hover:bg-red-50 text-slate-600 hover:text-red-600 flex items-center justify-center shadow cursor-pointer transition"
              title="Tutup Detail"
            >
              <X size={15} />
            </button>
          </div>

          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-xs text-slate-400 font-medium">Kode Stasiun</p>
                <p className="text-sm font-extrabold text-slate-800">{selectedStation.stationId}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-400 font-medium">Polutan Kritis</p>
                <p className={`text-sm font-extrabold ${activeVisual.textAccent}`}>
                  {selectedStation.latestReading?.criticalPollutant || 'PM25'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                <div className="text-[10px] font-semibold text-slate-400">PM2.5</div>
                <div className="text-sm font-black text-slate-800">{selectedStation.latestReading?.pm25 ?? 0}</div>
              </div>
              <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                <div className="text-[10px] font-semibold text-slate-400">PM10</div>
                <div className="text-sm font-black text-slate-800">{selectedStation.latestReading?.pm10 ?? 0}</div>
              </div>
              <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                <div className="text-[10px] font-semibold text-slate-400">SO2</div>
                <div className="text-sm font-black text-slate-800">{selectedStation.latestReading?.so2 ?? 0}</div>
              </div>
              <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                <div className="text-[10px] font-semibold text-slate-400">CO</div>
                <div className="text-sm font-black text-slate-800">{selectedStation.latestReading?.co ?? 0}</div>
              </div>
              <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                <div className="text-[10px] font-semibold text-slate-400">O3</div>
                <div className="text-sm font-black text-slate-800">{selectedStation.latestReading?.o3 ?? 0}</div>
              </div>
              <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                <div className="text-[10px] font-semibold text-slate-400">NO2</div>
                <div className="text-sm font-black text-slate-800">{selectedStation.latestReading?.no2 ?? 0}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {!selectedStation && !connectionWarning && (
        <div className="absolute top-20 right-5 z-[1000] bg-white/95 backdrop-blur px-4 py-2.5 rounded-2xl shadow-lg text-xs text-slate-600 font-medium border border-teal-100">
          Klik salah satu dari <strong>15 titik</strong> pada peta untuk melihat detail parameter ISPU.
        </div>
      )}
    </div>
  );
}