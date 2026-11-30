"use client";

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { ArrowLeft, LayoutDashboard, RefreshCw, X, Clock, Layers, LogOut, Navigation, ChevronDown, ChevronUp, MapPin } from 'lucide-react';
import { getIspuVisual, type StationPoint } from '../components/ispuUtils';
import { calculateEffectiveRoute, loadRouteSelection, type EffectiveRouteResult, type SavedRouteSelection } from '../components/routeUtils';
import type { SelectedRouteType } from '../components/JakartaHeatMap';

const JakartaHeatMap = dynamic(() => import('../components/JakartaHeatMap'), {
  ssr: false,
  loading: () => <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-600 font-semibold text-sm">Memuat Peta Heatmap DKI Jakarta...</div>
});

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

export default function HeatmapPage() {
  const router = useRouter();
  const [isAuthChecked, setIsAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState<{ username: string; role: string } | null>(null);
  const [stations, setStations] = useState<StationPoint[]>([]);
  const [selectedStation, setSelectedStation] = useState<StationPoint | null>(null);
  const [lastUpdated, setLastUpdated] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [connectionWarning, setConnectionWarning] = useState('');
  const [routeSelection, setRouteSelection] = useState<SavedRouteSelection | null>(null);
  const [activeRoute, setActiveRoute] = useState<EffectiveRouteResult | null>(null);
  const [selectedRouteType, setSelectedRouteType] = useState<SelectedRouteType>('recommended');
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);
  const [isDirectionExpanded, setIsDirectionExpanded] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('aeroagent_token');
    const saved = localStorage.getItem('aeroagent_user');
    if (!token || !saved) { router.replace('/login?authRequired=1&next=/heatmap'); return; }
    try {
      setCurrentUser(JSON.parse(saved));
      setRouteSelection(loadRouteSelection());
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
          setLastUpdated(new Date(data.lastRandomizedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB');
        }
        setSelectedStation((prev) => (prev ? list.find((s) => s.stationId === prev.stationId) || prev : null));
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

  useEffect(() => {
    if (!isAuthChecked || !routeSelection || stations.length === 0) return;
    let cancelled = false;
    setIsCalculatingRoute(true);
    calculateEffectiveRoute(routeSelection, stations).then((res) => {
      if (!cancelled) {
        setActiveRoute(res);
        setSelectedRouteType('recommended');
        setIsCalculatingRoute(false);
      }
    });
    return () => { cancelled = true; };
  }, [isAuthChecked, routeSelection, stations]);

  if (!isAuthChecked) {
    return <div className="w-screen h-screen bg-slate-100 flex items-center justify-center font-sans text-slate-600 font-semibold text-sm">Memverifikasi sesi login...</div>;
  }

  const activeVisual = selectedStation ? getIspuVisual(selectedStation.aqi) : null;
  const displayedRoute =
    selectedRouteType === 'alternative' && activeRoute?.alternative
      ? activeRoute.alternative
      : activeRoute?.recommended || null;
  const routeIspuVisual = displayedRoute ? getIspuVisual(displayedRoute.avgIspu) : null;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-100 font-sans">
      {/* HEADER FLOATING NAVIGATION */}
      <div className="absolute top-4 left-4 right-4 z-[1000] flex flex-wrap items-center justify-between gap-3 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 bg-white/95 backdrop-blur-md px-4 py-2.5 rounded-2xl shadow-xl border border-white/60">
          <Link href="/" className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-700 hover:text-[#0aa389] transition">
            <ArrowLeft size={16} /> Home
          </Link>
          <span className="text-slate-300">|</span>
          <Link href="/dashboard" className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0aa389] hover:bg-teal-600 text-white text-xs sm:text-sm font-bold rounded-xl transition">
            <LayoutDashboard size={15} /> Dashboard
          </Link>
        </div>

        <div className="pointer-events-auto flex items-center gap-3 bg-white/95 backdrop-blur-md px-4 py-2.5 rounded-2xl shadow-xl border border-white/60">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Layers size={15} className="text-[#0aa389]" />
            <span className="font-bold text-slate-800">{stations.length} Titik SPKU Jakarta</span>
          </div>
          {lastUpdated && (
            <div className="hidden md:flex items-center gap-1 text-xs text-slate-500 border-l border-slate-200 pl-3">
              <Clock size={14} /> <span>Update: {lastUpdated} (Tiap 10 mnt)</span>
            </div>
          )}
          <button onClick={fetchStations} title="Muat Ulang Data Peta" className="p-1.5 rounded-lg bg-slate-100 hover:bg-teal-50 text-teal-700 transition cursor-pointer">
            <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
          </button>
          {currentUser && (
            <button onClick={handleLogout} title={`Logout (${currentUser.username})`} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold transition cursor-pointer">
              <LogOut size={14} /> <span className="hidden sm:inline">Logout</span>
            </button>
          )}
        </div>
      </div>

      {connectionWarning && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-[1000] bg-amber-50 border border-amber-300 text-amber-800 px-4 py-2 rounded-xl shadow-lg text-xs font-semibold">
          {connectionWarning}
        </div>
      )}

      <JakartaHeatMap
        stations={stations}
        selectedStationId={selectedStation?.stationId || null}
        onSelectStation={setSelectedStation}
        activeRoute={activeRoute}
        selectedRouteType={selectedRouteType}
        onSelectRouteType={setSelectedRouteType}
      />

      {/* CARD DIREKSI STEP-BY-STEP (RUTE UTAMA & ALTERNATIF) */}
      <div className="absolute top-20 left-4 z-[1000] w-[340px] max-w-[90vw] bg-white/95 backdrop-blur-md rounded-3xl shadow-2xl border border-blue-100 overflow-hidden">
        <div className="px-4 py-3 bg-[#1c3547] text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${selectedRouteType === 'alternative' ? 'bg-[#38bdf8] text-slate-900' : 'bg-[#2563eb] text-white'}`}>
              <Navigation size={14} />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs font-extrabold truncate">
                {selectedRouteType === 'alternative' ? 'Rute Alternatif' : 'Rute Utama'}
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                {activeRoute ? `${activeRoute.origin.name} → ${activeRoute.destination.name}` : isCalculatingRoute ? 'Menghitung jalur...' : 'Menunggu data...'}
              </p>
            </div>
          </div>
          <button type="button" onClick={() => setIsDirectionExpanded((p) => !p)} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0">
            {isDirectionExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>

        {isDirectionExpanded && (
          <div className="p-4">
            {isCalculatingRoute && !activeRoute ? (
              <div className="py-4 text-center text-xs text-slate-500 animate-pulse">Menghitung rute efektif &amp; alternatif...</div>
            ) : activeRoute && displayedRoute && routeIspuVisual ? (
              <>
                {/* Tab Pemilih Rute Utama (Biru Tua) vs Alternatif (Biru Muda) */}
                {activeRoute.alternative && (
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200 mb-3">
                    <button
                      type="button"
                      onClick={() => setSelectedRouteType('recommended')}
                      className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        selectedRouteType === 'recommended'
                          ? 'bg-white text-slate-800 shadow-sm'
                          : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-[#2563eb] shrink-0"></span>
                      Utama
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRouteType('alternative')}
                      className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        selectedRouteType === 'alternative'
                          ? 'bg-white text-slate-800 shadow-sm'
                          : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-[#38bdf8] shrink-0"></span>
                      Alternatif
                    </button>
                  </div>
                )}

                <div className={`border rounded-2xl p-3 mb-3 space-y-2 text-xs ${selectedRouteType === 'alternative' ? 'bg-sky-50/80 border-sky-200' : 'bg-blue-50/80 border-blue-100'}`}>
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#0aa389] text-white font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">A</span>
                    <div className="leading-tight"><span className="text-[10px] font-bold text-slate-400 block">Asal</span><span className="font-bold text-slate-800">{activeRoute.origin.name}, {activeRoute.origin.city}</span></div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">B</span>
                    <div className="leading-tight"><span className="text-[10px] font-bold text-slate-400 block">Tujuan</span><span className="font-bold text-slate-800">{activeRoute.destination.name}, {activeRoute.destination.city}</span></div>
                  </div>
                  <p className="text-[11px] font-semibold text-slate-600 pt-1">
                    {displayedRoute.summary}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-blue-100 text-center">
                    <div className="bg-white rounded-xl py-1.5"><div className="text-[10px] text-slate-400 font-semibold">Jarak</div><div className="text-xs font-extrabold text-slate-800">{displayedRoute.distanceKm} km</div></div>
                    <div className="bg-white rounded-xl py-1.5"><div className="text-[10px] text-slate-400 font-semibold">Estimasi</div><div className="text-xs font-extrabold text-slate-800">{displayedRoute.durationMin} mnt</div></div>
                    <div className="bg-white rounded-xl py-1.5"><div className="text-[10px] text-slate-400 font-semibold">Avg ISPU</div><div className={`text-xs font-extrabold ${routeIspuVisual.textAccent}`}>{displayedRoute.avgIspu}</div></div>
                  </div>
                </div>

                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-extrabold text-slate-700">Langkah Jalur ({displayedRoute.steps.length} tahap)</span>
                  <Link href="/dashboard" className="text-[11px] font-bold text-[#0aa389] hover:underline">Ubah Asal/Tujuan</Link>
                </div>

                <div className="max-h-[26vh] overflow-y-auto pr-1 space-y-2 custom-scrollbar">
                  {displayedRoute.steps.map((step, i) => (
                    <div key={i} className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                      <span className={`w-5 h-5 rounded-full font-extrabold text-[10px] flex items-center justify-center shrink-0 mt-0.5 ${selectedRouteType === 'alternative' ? 'bg-sky-100 text-sky-700' : 'bg-blue-100 text-blue-700'}`}>
                        {i + 1}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-slate-800 leading-snug">{step.instruction}</p>
                        <div className="flex items-center justify-between mt-1 text-[10px] text-slate-500">
                          <span className="truncate inline-flex items-center gap-1">
                            <MapPin size={10} className={selectedRouteType === 'alternative' ? 'text-sky-500 shrink-0' : 'text-blue-500 shrink-0'} />
                            {step.roadName}
                          </span>
                          <span className="font-bold text-slate-600 shrink-0 ml-2">{step.distanceText}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="py-3 text-center text-xs text-slate-500">Pilih asal &amp; tujuan di Dashboard untuk melihat rute.</div>
            )}
          </div>
        )}
      </div>

      {/* LEGENDA SKALA WARNA ISPU & JALUR RUTE */}
      <div className="absolute bottom-5 left-5 z-[1000] bg-white/95 backdrop-blur-md px-4 py-3 rounded-2xl shadow-xl border border-white/60 text-xs">
        <p className="font-extrabold text-slate-800 mb-2">Skala Keparahan ISPU &amp; Jalur Rute</p>
        <div className="flex flex-wrap gap-3">
          <div className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-full bg-[#22c55e] border border-white shadow"></span><span className="text-slate-700 font-semibold">Baik (≤50)</span></div>
          <div className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-full bg-[#eab308] border border-white shadow"></span><span className="text-slate-700 font-semibold">Sedang (51-100)</span></div>
          <div className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-full bg-[#ef4444] border border-white shadow"></span><span className="text-slate-700 font-semibold">Tidak Sehat (101-199)</span></div>
          <div className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-full bg-[#7f1d1d] border border-white shadow"></span><span className="text-slate-700 font-semibold">Sangat Tidak Sehat (≥200)</span></div>
          <div className="flex items-center gap-1.5 border-l border-slate-200 pl-3"><span className="w-4 h-1.5 rounded-full bg-[#2563eb]"></span><span className="text-slate-700 font-semibold">Rute Utama</span></div>
          <div className="flex items-center gap-1.5"><span className="w-4 h-1.5 rounded-full bg-[#38bdf8]"></span><span className="text-slate-700 font-semibold">Alternatif</span></div>
        </div>
      </div>

      {/* CARD RINGKASAN TITIK TERPILIH */}
      {selectedStation && activeVisual && (
        <div className="absolute top-20 right-5 z-[1000] w-[350px] max-w-[92vw] bg-white rounded-3xl overflow-hidden shadow-2xl border border-teal-100">
          <div className="relative h-32">
            <img src="/photo2.png" alt="Jakarta" className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-b from-white/85 via-white/55 to-white/10 pointer-events-none"></div>
            <div className="absolute top-3 left-0 w-full text-center px-10 pointer-events-none z-10">
              <h3 className="text-base font-extrabold text-slate-800 truncate">{selectedStation.locationName}, {selectedStation.region}</h3>
              <div className="text-4xl font-black text-[#1c3547] leading-tight">{selectedStation.aqi}</div>
              <span className={`inline-block ${activeVisual.badgeBg} text-white px-3 py-0.5 rounded-full text-[11px] font-bold shadow-sm`}>
                ISPU: {selectedStation.latestReading?.categori || activeVisual.label}
              </span>
            </div>
            <button type="button" onClick={(e) => { e.stopPropagation(); setSelectedStation(null); }} className="absolute top-3 right-3 z-20 w-7 h-7 rounded-full bg-white/95 hover:bg-red-50 text-slate-600 hover:text-red-600 flex items-center justify-center shadow cursor-pointer" title="Tutup Detail">
              <X size={15} />
            </button>
          </div>
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div><p className="text-xs text-slate-400 font-medium">Kode Stasiun</p><p className="text-sm font-extrabold text-slate-800">{selectedStation.stationId}</p></div>
              <div className="text-right"><p className="text-xs text-slate-400 font-medium">Polutan Kritis</p><p className={`text-sm font-extrabold ${activeVisual.textAccent}`}>{selectedStation.latestReading?.criticalPollutant || 'PM25'}</p></div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                ['PM2.5', selectedStation.latestReading?.pm25], ['PM10', selectedStation.latestReading?.pm10], ['SO2', selectedStation.latestReading?.so2],
                ['CO', selectedStation.latestReading?.co], ['O3', selectedStation.latestReading?.o3], ['NO2', selectedStation.latestReading?.no2]
              ].map(([label, val]) => (
                <div key={String(label)} className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                  <div className="text-[10px] font-semibold text-slate-400">{label}</div>
                  <div className="text-sm font-black text-slate-800">{val ?? 0}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {!selectedStation && !connectionWarning && (
        <div className="absolute top-20 right-5 z-[1000] hidden sm:block bg-white/95 backdrop-blur px-4 py-2.5 rounded-2xl shadow-lg text-xs text-slate-600 font-medium border border-teal-100">
          Klik salah satu dari <strong>15 titik</strong> pada map untuk melihat detail parameter ISPU.
        </div>
      )}

      <style dangerouslySetInnerHTML={{ __html: `.custom-scrollbar::-webkit-scrollbar{width:5px}.custom-scrollbar::-webkit-scrollbar-track{background:transparent}.custom-scrollbar::-webkit-scrollbar-thumb{background-color:rgba(37,99,235,.25);border-radius:20px}` }} />
    </div>
  );
}