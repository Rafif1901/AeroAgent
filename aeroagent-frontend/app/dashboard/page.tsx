"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ThumbsUp, ThumbsDown,
  MapPin, Navigation, Footprints, Smartphone, Home, Shield,
  RefreshCw, CheckCircle2, Sparkles, ArrowLeft, Map as MapIcon, LogOut, Clock, RotateCcw
} from 'lucide-react';
import {
  JAKARTA_CITIES,
  JAKARTA_KECAMATAN_BY_CITY,
  type JakartaCity
} from '../components/jakartaLocations';
import {
  calculateEffectiveRoute,
  loadRouteSelection,
  saveRouteSelection,
  DEFAULT_ROUTE_SELECTION,
  type EffectiveRouteResult,
  type SavedRouteSelection
} from '../components/routeUtils';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
const CHAT_STORAGE_KEY = 'aeroagent_chat_history';

const JAKARTA_STATIONS_LIST = [
  { id: 'DKI1', name: 'Bundaran HI', region: 'Jakarta Pusat' },
  { id: 'DKI2', name: 'Kelapa Gading', region: 'Jakarta Utara' },
  { id: 'DKI3', name: 'Jagakarsa', region: 'Jakarta Selatan' },
  { id: 'DKI4', name: 'Lubang Buaya', region: 'Jakarta Timur' },
  { id: 'DKI5', name: 'Kebon Jeruk', region: 'Jakarta Barat' },
  { id: 'DKI6', name: 'Kemayoran', region: 'Jakarta Pusat' },
  { id: 'DKI7', name: 'Tanah Abang', region: 'Jakarta Pusat' },
  { id: 'DKI8', name: 'Tanjung Priok', region: 'Jakarta Utara' },
  { id: 'DKI9', name: 'Pluit / Penjaringan', region: 'Jakarta Utara' },
  { id: 'DKI10', name: 'Cengkareng', region: 'Jakarta Barat' },
  { id: 'DKI11', name: 'Grogol Petamburan', region: 'Jakarta Barat' },
  { id: 'DKI12', name: 'Tebet', region: 'Jakarta Selatan' },
  { id: 'DKI13', name: 'Kebayoran Baru / Senayan', region: 'Jakarta Selatan' },
  { id: 'DKI14', name: 'Cawang / Kramat Jati', region: 'Jakarta Timur' },
  { id: 'DKI15', name: 'Cakung / Pulogadung', region: 'Jakarta Timur' }
];

interface ChatMessage {
  id: number;
  sender: 'user' | 'bot';
  text: string;
  userQuery?: string;
  time: string;
  source?: string;
  disclaimer?: string;
  showFeedbackForm?: boolean;
  feedbackSubmitted?: boolean;
}

interface WarningLog {
  id: number;
  station_id: string;
  location_name: string;
  urgency_level: string;
  priority_index: number;
  target_institution: string;
  recommended_action: string;
  is_approved: boolean;
  approved_by?: string;
}

interface StationOverview {
  stationId: string;
  locationName: string;
  region?: string;
  latitude?: number;
  longitude?: number;
  aqi: number;
  latestReading?: {
    pm25: number;
    categori?: string;
    temperature?: number;
    windSpeed?: number;
    humidity?: number;
  };
}

type HealthIconKey = 'mask' | 'outdoor' | 'monitor' | 'indoor';

const getDynamicHealthRecommendation = (aqi: number, loc: string): { activeIcon: HealthIconKey; text: string } => {
  if (aqi <= 50) {
    return {
      activeIcon: 'outdoor',
      text: `Udara di ${loc} tergolong BAIK (ISPU ${aqi}). Aman untuk olahraga dan beraktivitas di luar ruangan tanpa masker.`
    };
  }
  if (aqi <= 100) {
    return {
      activeIcon: 'monitor',
      text: `Udara di ${loc} kategori SEDANG (ISPU ${aqi}). Aktivitas luar masih aman, kelompok sensitif disarankan memantau kualitas udara.`
    };
  }
  if (aqi <= 199) {
    return {
      activeIcon: 'mask',
      text: `Udara di ${loc} TIDAK SEHAT (ISPU ${aqi}). Wajib gunakan masker KN95/N95 dan kurangi aktivitas berat di luar ruangan.`
    };
  }
  return {
    activeIcon: 'indoor',
    text: `Peringatan! Udara di ${loc} SANGAT TIDAK SEHAT (ISPU ${aqi}). Tetap di dalam ruangan, tutup ventilasi, dan gunakan air purifier.`
  };
};

export default function DashboardPage() {
  const router = useRouter();
  const [isAuthChecked, setIsAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState<{
    username: string;
    email?: string;
    role: string;
    institution?: string;
  } | null>(null);
  const isAdmin = currentUser?.role === 'admin';

  const [allStations, setAllStations] = useState<StationOverview[]>([]);
  const [selectedLocation, setSelectedLocation] = useState('Bundaran HI');
  const [routeSelection, setRouteSelection] = useState<SavedRouteSelection>(DEFAULT_ROUTE_SELECTION);
  const [effectiveRoute, setEffectiveRoute] = useState<EffectiveRouteResult | null>(null);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);

  const [airQuality, setAirQuality] = useState({
    location: 'Bundaran HI, Jakarta Pusat',
    aqi: 65,
    category: 'SEDANG',
    pm25: '65 µg/m³',
    temperature: '29.5C',
    windSpeed: '2.1km/h',
    humidity: '78%'
  });
  const [healthInstruction, setHealthInstruction] = useState('Memuat rekomendasi kesehatan sesuai lokasi terpilih...');
  const [activeHealthIcon, setActiveHealthIcon] = useState<HealthIconKey>('monitor');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isChatHydrated, setIsChatHydrated] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [feedbackReason, setFeedbackReason] = useState<Record<number, string>>({});
  const [feedbackComment, setFeedbackComment] = useState<Record<number, string>>({});

  const [warningLogs, setWarningLogs] = useState<WarningLog[]>([]);
  const [targetStationId, setTargetStationId] = useState('DKI1');
  const [hasInitAdminTarget, setHasInitAdminTarget] = useState(false);
  const [pollutionSource, setPollutionSource] = useState('Emisi Industri Lokal & Kemacetan');
  const [affectedArea, setAffectedArea] = useState(12.5);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const [connectionWarning, setConnectionWarning] = useState('');

  useEffect(() => {
    const token = localStorage.getItem('aeroagent_token');
    const saved = localStorage.getItem('aeroagent_user');
    if (!token || !saved) {
      router.replace('/login?authRequired=1&next=/dashboard');
      return;
    }
    try {
      setCurrentUser(JSON.parse(saved));
      setRouteSelection(loadRouteSelection());
      setIsAuthChecked(true);
    } catch {
      localStorage.removeItem('aeroagent_token');
      localStorage.removeItem('aeroagent_user');
      router.replace('/login?authRequired=1&next=/dashboard');
    }
  }, [router]);

  // Muat riwayat chat dari sessionStorage agar bertahan saat refresh atau bolak-balik Heatmap
  useEffect(() => {
    try {
      const savedChat = sessionStorage.getItem(CHAT_STORAGE_KEY);
      if (savedChat) {
        const parsed = JSON.parse(savedChat);
        if (Array.isArray(parsed)) {
          setMessages(parsed);
        }
      }
    } catch {
      try {
        sessionStorage.removeItem(CHAT_STORAGE_KEY);
      } catch {
        // abaikan jika storage tidak tersedia
      }
    } finally {
      setIsChatHydrated(true);
    }
  }, []);

  // Simpan riwayat chat ke sessionStorage setiap kali ada perubahan pesan
  useEffect(() => {
    if (!isChatHydrated) return;
    try {
      if (messages.length > 0) {
        sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages));
      } else {
        sessionStorage.removeItem(CHAT_STORAGE_KEY);
      }
    } catch {
      // abaikan jika kuota sessionStorage penuh
    }
  }, [messages, isChatHydrated]);

  const getAuthHeaders = (): HeadersInit => {
    const token = localStorage.getItem('aeroagent_token');
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    };
  };

  const handleResetChat = () => {
    setMessages([]);
    setFeedbackReason({});
    setFeedbackComment({});
    try {
      sessionStorage.removeItem(CHAT_STORAGE_KEY);
    } catch {
      // abaikan jika storage tidak tersedia
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('aeroagent_token');
    localStorage.removeItem('aeroagent_user');
    try {
      sessionStorage.removeItem(CHAT_STORAGE_KEY);
    } catch {
      // abaikan jika storage tidak tersedia
    }
    setMessages([]);
    setCurrentUser(null);
    router.push('/');
  };

  const updateRouteSelection = (next: SavedRouteSelection) => {
    setRouteSelection(next);
    saveRouteSelection(next);
  };

  const handleOriginCityChange = (city: JakartaCity) => {
    updateRouteSelection({
      ...routeSelection,
      originCity: city,
      originKecamatan: JAKARTA_KECAMATAN_BY_CITY[city][0].name
    });
  };

  const handleDestCityChange = (city: JakartaCity) => {
    updateRouteSelection({
      ...routeSelection,
      destCity: city,
      destKecamatan: JAKARTA_KECAMATAN_BY_CITY[city][0].name
    });
  };

  const fetchDashboardOverview = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/dashboard/overview`);
      if (!res.ok) throw new Error('Backend error');
      const data = await res.json();
      setConnectionWarning('');
      if (data.success && data.summary) {
        if (Array.isArray(data.summary.allStations)) setAllStations(data.summary.allStations);
        if (Array.isArray(data.summary.latestWarningsAndActions)) setWarningLogs(data.summary.latestWarningsAndActions);
      }
    } catch {
      setConnectionWarning('Server backend (port 5000) belum aktif. Jalankan "node server.js" di folder backend.');
    }
  }, []);

  useEffect(() => {
    if (!isAuthChecked) return;
    fetchDashboardOverview();
    const timer = setInterval(fetchDashboardOverview, 60 * 1000);
    return () => clearInterval(timer);
  }, [isAuthChecked, fetchDashboardOverview]);

  useEffect(() => {
    if (allStations.length === 0) return;
    if (!hasInitAdminTarget) {
      setTargetStationId(allStations[0].stationId);
      setHasInitAdminTarget(true);
    }

    const originStation =
      allStations.find((s) => s.locationName.toLowerCase() === selectedLocation.toLowerCase()) ||
      allStations.find((s) => s.locationName.toLowerCase().includes(selectedLocation.toLowerCase())) ||
      allStations[0];

    if (originStation?.latestReading) {
      setAirQuality({
        location: `${originStation.locationName}, ${originStation.region || 'DKI Jakarta'}`,
        aqi: originStation.aqi,
        category: originStation.latestReading.categori || 'SEDANG',
        pm25: `${originStation.latestReading.pm25} µg/m³`,
        temperature: `${originStation.latestReading.temperature ?? 29.5}C`,
        windSpeed: `${originStation.latestReading.windSpeed ?? 2.1}km/h`,
        humidity: `${originStation.latestReading.humidity ?? 78}%`
      });
      const rec = getDynamicHealthRecommendation(originStation.aqi, originStation.locationName);
      setHealthInstruction(rec.text);
      setActiveHealthIcon(rec.activeIcon);
    }
  }, [allStations, selectedLocation, hasInitAdminTarget]);

  useEffect(() => {
    if (!isAuthChecked || allStations.length === 0) return;
    let cancelled = false;
    setIsCalculatingRoute(true);
    calculateEffectiveRoute(routeSelection, allStations).then((res) => {
      if (!cancelled) {
        setEffectiveRoute(res);
        setIsCalculatingRoute(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthChecked, routeSelection, allStations]);

  const handleSendMessage = async (customText?: string) => {
    const queryText = customText || inputMessage;
    if (!queryText.trim() || isSendingChat) return;

    const currentTime = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
    setMessages((prev) => [...prev, { id: Date.now(), sender: 'user', text: queryText, time: currentTime }]);
    if (!customText) setInputMessage('');
    setIsSendingChat(true);

    try {
      const routeContext = effectiveRoute
        ? {
            origin: `${effectiveRoute.origin.name}, ${effectiveRoute.origin.city}`,
            destination: `${effectiveRoute.destination.name}, ${effectiveRoute.destination.city}`,
            recommended: {
              summary: effectiveRoute.recommended.summary,
              distanceKm: effectiveRoute.recommended.distanceKm,
              durationMin: effectiveRoute.recommended.durationMin,
              avgIspu: effectiveRoute.recommended.avgIspu,
              steps: effectiveRoute.recommended.steps
                .slice(0, 8)
                .map((s) => `${s.instruction} (${s.distanceText})`)
            },
            alternative: effectiveRoute.alternative
              ? {
                  summary: effectiveRoute.alternative.summary,
                  distanceKm: effectiveRoute.alternative.distanceKm,
                  durationMin: effectiveRoute.alternative.durationMin,
                  avgIspu: effectiveRoute.alternative.avgIspu,
                  steps: effectiveRoute.alternative.steps
                    .slice(0, 8)
                    .map((s) => `${s.instruction} (${s.distanceText})`)
                }
              : null
          }
        : null;

      const response = await fetch(`${API_BASE_URL}/chatbot/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: queryText,
          location: selectedLocation,
          destination: `${routeSelection.destKecamatan}, ${routeSelection.destCity}`,
          routeContext
        })
      });
      const data = await response.json();

      if (data.success) {
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now() + 1,
            sender: 'bot',
            text: data.chatbotReply?.answer || 'Berikut informasi kualitas udara terkini.',
            userQuery: queryText,
            time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB',
            source: data.chatbotReply?.dataSource,
            disclaimer: data.chatbotReply?.disclaimer,
            showFeedbackForm: false
          }
        ]);

        if (data.rightPanelData) {
          const { airQualityCard, healthRecommendationCard } = data.rightPanelData;
          if (airQualityCard) {
            setAirQuality(airQualityCard);
            setActiveHealthIcon(
              getDynamicHealthRecommendation(Number(airQualityCard.aqi) || 65, airQualityCard.location).activeIcon
            );
          }
          if (healthRecommendationCard?.instruction) setHealthInstruction(healthRecommendationCard.instruction);
        }
      } else {
        setMessages((prev) => [
          ...prev,
          { id: Date.now() + 1, sender: 'bot', text: `Kendala teknis: ${data.error || data.message}`, time: currentTime }
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: Date.now() + 1, sender: 'bot', text: 'Server backend tidak terjangkau (pastikan berjalan di port 5000).', time: currentTime }
      ]);
    } finally {
      setIsSendingChat(false);
    }
  };

  const handleFeedbackRating = async (msg: ChatMessage, rating: 'up' | 'down') => {
    if (rating === 'up') {
      await fetch(`${API_BASE_URL}/chatbot/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userQuery: msg.userQuery || '', botResponse: msg.text, rating: 'up' })
      }).catch(() => {});
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, feedbackSubmitted: true, showFeedbackForm: false } : m))
      );
    } else {
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, showFeedbackForm: !m.showFeedbackForm } : m))
      );
    }
  };

  const submitDetailedFeedback = async (msg: ChatMessage) => {
    await fetch(`${API_BASE_URL}/chatbot/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userQuery: msg.userQuery || '',
        botResponse: msg.text,
        rating: 'down',
        reason: feedbackReason[msg.id] || 'Data keliru',
        comment: feedbackComment[msg.id] || ''
      })
    }).catch(() => {});
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, showFeedbackForm: false, feedbackSubmitted: true } : m))
    );
  };

  const handleSyncISPU = async () => {
    setIsSyncing(true);
    setStatusBanner('');
    try {
      const res = await fetch(`${API_BASE_URL}/telemetry/sync-ispu`, {
        method: 'POST',
        headers: getAuthHeaders()
      });
      const data = await res.json();
      setStatusBanner(data.success ? data.message : `Gagal: ${data.message || data.error}`);
      if (data.success) await fetchDashboardOverview();
    } catch {
      setStatusBanner('Gagal menghubungi server backend.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAnalyzeStation = async () => {
    setIsAnalyzing(true);
    setStatusBanner('');
    try {
      const res = await fetch(`${API_BASE_URL}/dashboard/analyze`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          stationId: targetStationId,
          affectedArea: Number(affectedArea),
          pollutionSource
        })
      });
      const data = await res.json();
      setStatusBanner(data.success ? data.message : `Gagal: ${data.message || data.error}`);
      if (data.success) await fetchDashboardOverview();
    } catch {
      setStatusBanner('Gagal menghubungi server backend.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleApproveWarning = async (id: number) => {
    setStatusBanner('');
    try {
      const res = await fetch(`${API_BASE_URL}/dashboard/warnings/${id}/approve`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (data.success) {
        setStatusBanner(data.message || 'Task dispatch berhasil divalidasi.');
        setWarningLogs((prev) =>
          prev.map((log) =>
            log.id === id ? { ...log, is_approved: true, approved_by: currentUser?.username || 'Admin' } : log
          )
        );
      } else {
        setStatusBanner(`Gagal validasi: ${data.message || data.error}`);
      }
    } catch {
      setStatusBanner('Gagal menghubungi server backend.');
    }
  };

  if (!isAuthChecked) {
    return (
      <div className="min-h-screen bg-[#c8ebe5] flex items-center justify-center font-sans text-slate-700 font-semibold text-sm">
        Memverifikasi sesi login...
      </div>
    );
  }

  const healthIcons: { key: HealthIconKey; label: string; icon: React.ReactNode }[] = [
    { key: 'mask', label: 'Masker', icon: <Shield size={26} /> },
    { key: 'outdoor', label: 'Aktivitas Luar', icon: <Footprints size={26} /> },
    { key: 'monitor', label: 'Pantau Udara', icon: <Smartphone size={26} /> },
    { key: 'indoor', label: 'Di Ruangan', icon: <Home size={26} /> }
  ];

  const adminStationOptions =
    allStations.length > 0
      ? allStations
      : JAKARTA_STATIONS_LIST.map((s) => ({
          stationId: s.id,
          locationName: s.name,
          aqi: 0
        }));

  const originKecamatanList = JAKARTA_KECAMATAN_BY_CITY[routeSelection.originCity] || [];
  const destKecamatanList = JAKARTA_KECAMATAN_BY_CITY[routeSelection.destCity] || [];

  return (
    <div className="min-h-screen bg-[#c8ebe5] p-4 lg:p-6 font-sans">
      {/* TOP NAV BAR */}
      <div className="max-w-[1400px] mx-auto mb-4 flex flex-wrap items-center justify-between gap-3 bg-white/90 backdrop-blur px-5 py-3 rounded-2xl shadow-sm">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-700 hover:text-[#0aa389] transition"
          >
            <ArrowLeft size={16} /> Home
          </Link>
          <span className="text-slate-300">|</span>
          <span className="text-sm font-extrabold text-[#1c3547]">Dashboard</span>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href="/heatmap"
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#1c3547] hover:bg-slate-800 text-white text-xs font-bold rounded-full transition shadow"
          >
            <MapIcon size={15} /> Heatmap
          </Link>
          {currentUser && (
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold rounded-full transition cursor-pointer"
            >
              <LogOut size={14} /> Logout ({currentUser.username})
            </button>
          )}
        </div>
      </div>

      {connectionWarning && (
        <div className="max-w-[1400px] mx-auto mb-4 px-4 py-2.5 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold rounded-xl">
          {connectionWarning}
        </div>
      )}

      <div className="max-w-[1400px] mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* KOLOM KIRI: AERO CHAT BOT */}
        <div className="bg-white rounded-[2rem] overflow-hidden shadow-xl flex flex-col h-[86vh]">
          <div className="bg-[#0aa389] text-white px-6 py-4 flex justify-between items-center gap-3 shrink-0">
            <div className="min-w-0">
              <h2 className="font-bold text-lg">Aero Chat Bot</h2>
              <p className="text-xs text-teal-100 truncate">Lokasi Konteks: {selectedLocation} &bull; Online</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <select
                value={selectedLocation}
                onChange={(e) => setSelectedLocation(e.target.value)}
                className="bg-white/20 text-white text-xs font-semibold px-3 py-1.5 rounded-full outline-none cursor-pointer max-w-[180px]"
              >
                {JAKARTA_STATIONS_LIST.map((st) => (
                  <option key={st.id} value={st.name} className="text-slate-800">
                    {st.id} - {st.name}
                  </option>
                ))}
              </select>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  title="Mulai percakapan baru"
                  className="inline-flex items-center gap-1 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold px-3 py-1.5 rounded-full transition cursor-pointer"
                >
                  <RotateCcw size={13} />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6 bg-slate-50 space-y-6 custom-scrollbar flex flex-col">
            <div className="rounded-2xl overflow-hidden mb-2 border border-slate-100 shrink-0">
              <img src="/photo1.png" alt="AeroAgent AI" className="w-full h-44 object-cover" />
            </div>
            <p className="text-center text-sm text-slate-500 mb-2 shrink-0 px-4">
              Halo, aku AeroAgent. Tanyakan kualitas udara dari 15 titik SPKU DKI Jakarta, saran kesehatan, atau rute perjalanan aman.
            </p>

            <div className="flex flex-wrap justify-center gap-2 mb-4 shrink-0 border-b border-slate-100 pb-5">
              <button
                onClick={() => handleSendMessage(`Bagaimana kualitas udara di ${selectedLocation} sekarang?`)}
                className="px-4 py-2 text-xs font-semibold text-teal-600 bg-white border border-teal-200 rounded-full shadow-sm hover:bg-teal-50 transition cursor-pointer"
              >
                Kualitas udara di {selectedLocation}
              </button>
              <button
                onClick={() => handleSendMessage(`Apakah udara di ${selectedLocation} hari ini cocok untuk olahraga lari sore?`)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-full shadow-sm hover:bg-slate-50 transition cursor-pointer"
              >
                Cocok olahraga hari ini?
              </button>
              <button
                onClick={() =>
                  handleSendMessage(
                    `Tolong carikan rute paling rendah polusi dari ${routeSelection.originKecamatan}, ${routeSelection.originCity} menuju ${routeSelection.destKecamatan}, ${routeSelection.destCity}`
                  )
                }
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-full shadow-sm hover:bg-slate-50 transition cursor-pointer"
              >
                Rute aman: {routeSelection.originKecamatan} → {routeSelection.destKecamatan}
              </button>
              <button
                onClick={() => handleSendMessage('!help')}
                className="px-4 py-2 text-xs font-bold text-[#1c3547] bg-teal-50 border border-teal-300 rounded-full shadow-sm hover:bg-teal-100 transition cursor-pointer"
              >
                !help - untuk chatbot manual
              </button>
            </div>

            {messages.map((msg) =>
              msg.sender === 'user' ? (
                <div key={msg.id} className="flex justify-end shrink-0">
                  <div className="bg-[#ff7b5c] text-white p-4 rounded-2xl rounded-tr-sm max-w-[80%] shadow-md">
                    <p className="font-medium text-sm">{msg.text}</p>
                    <p className="text-xs text-white/70 mt-1 text-right">{msg.time}</p>
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="flex justify-start shrink-0 pb-2">
                  <div className="bg-white border border-slate-200 p-4 rounded-2xl rounded-tl-sm max-w-[85%] shadow-sm">
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{msg.text}</p>
                    {msg.disclaimer && <p className="text-[11px] text-slate-400 italic mt-2">{msg.disclaimer}</p>}
                    <p className="text-xs text-slate-400 mt-1">{msg.time}</p>
                    <div className="flex items-center gap-3 mt-3 pt-3 border-t border-slate-100">
                      <button
                        onClick={() => handleFeedbackRating(msg, 'up')}
                        className="text-slate-400 hover:text-teal-600 cursor-pointer"
                      >
                        <ThumbsUp size={16} />
                      </button>
                      <button
                        onClick={() => handleFeedbackRating(msg, 'down')}
                        className={`cursor-pointer ${msg.showFeedbackForm ? 'text-red-500' : 'text-slate-400 hover:text-red-500'}`}
                      >
                        <ThumbsDown size={16} />
                      </button>
                      {msg.feedbackSubmitted && <span className="text-xs text-teal-600 font-semibold">Terima kasih!</span>}
                      {msg.source && <span className="text-xs text-slate-400 ml-auto">Sumber: {msg.source}</span>}
                    </div>
                    {msg.showFeedbackForm && (
                      <div className="mt-3 bg-slate-50 p-3 rounded-xl border border-slate-100">
                        <p className="text-xs font-bold text-slate-700 mb-2">Apa yang perlu diperbaiki?</p>
                        <div className="flex gap-4 mb-2">
                          {['Data keliru', 'Tidak relevan'].map((opt) => (
                            <label key={opt} className="flex items-center gap-1 text-xs text-slate-600">
                              <input
                                type="radio"
                                name={`feedback-${msg.id}`}
                                value={opt}
                                checked={(feedbackReason[msg.id] || 'Data keliru') === opt}
                                onChange={(e) => setFeedbackReason({ ...feedbackReason, [msg.id]: e.target.value })}
                              />{' '}
                              {opt}
                            </label>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={feedbackComment[msg.id] || ''}
                          onChange={(e) => setFeedbackComment({ ...feedbackComment, [msg.id]: e.target.value })}
                          placeholder="Tambahkan komentar (opsional)..."
                          className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs outline-none mb-2 text-slate-700"
                        />
                        <button
                          onClick={() => submitDetailedFeedback(msg)}
                          className="text-teal-600 font-bold text-xs hover:underline cursor-pointer"
                        >
                          Kirim feedback
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )
            )}

            {isSendingChat && (
              <div className="bg-white border border-slate-200 px-4 py-3 rounded-2xl text-xs text-slate-500 animate-pulse w-fit">
                AeroAgent sedang menganalisis data SPKU Jakarta...
              </div>
            )}
          </div>

          <div className="p-4 bg-white border-t border-slate-100 flex items-center gap-3 shrink-0">
            <input
              type="text"
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
              placeholder="tanya"
              className="flex-1 bg-slate-50 border border-slate-200 rounded-full px-5 py-3 text-sm outline-none focus:border-teal-500 text-slate-800"
            />
            <button
              onClick={() => handleSendMessage()}
              disabled={isSendingChat}
              className="bg-[#ff7b5c] hover:bg-orange-600 disabled:opacity-50 text-white px-6 py-3 rounded-full font-bold text-sm shadow-md transition cursor-pointer"
            >
              {isSendingChat ? '...' : 'Kirim'}
            </button>
          </div>
        </div>

        {/* KOLOM KANAN */}
        <div className="overflow-y-auto h-[86vh] pr-2 custom-scrollbar pb-6">
          <div className="flex flex-col gap-4">
            {/* Card 1: Hero Location */}
            <div className="bg-white rounded-3xl overflow-hidden shadow-lg border border-teal-50 shrink-0">
              <div className="relative h-40">
                <img src="/photo2.png" alt="Monas Jakarta" className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-b from-white/80 to-transparent"></div>
                <div className="absolute top-4 left-0 w-full text-center">
                  <h2 className="text-xl font-bold text-slate-800">{airQuality.location}</h2>
                  <div className="text-5xl font-black text-[#1c3547] drop-shadow-md">{airQuality.aqi}</div>
                  <div className="inline-flex items-center gap-1 bg-teal-600 text-white px-3 py-0.5 rounded-full text-xs font-bold mt-1 shadow-sm">
                    Air Quality Index: {airQuality.category}
                  </div>
                </div>
              </div>
              <div className="p-5 flex items-center justify-between flex-wrap gap-4">
                <div className="flex items-center gap-4">
                  <div className="text-5xl font-black text-[#0aa389]">{airQuality.aqi}</div>
                  <div>
                    <div className="font-bold text-slate-800">{airQuality.category}</div>
                    <div className="text-xs text-slate-500">
                      PM2.5 <span className="font-bold text-slate-700">{airQuality.pm25}</span> di
                      <br />
                      {airQuality.location}
                    </div>
                  </div>
                </div>
                <div className="flex gap-4 text-center">
                  <div>
                    <div className="text-xs text-slate-400 mb-1">Temp</div>
                    <div className="font-bold text-slate-800">{airQuality.temperature}</div>
                  </div>
                  <div className="w-px bg-slate-200"></div>
                  <div>
                    <div className="text-xs text-slate-400 mb-1">Wind</div>
                    <div className="font-bold text-slate-800">{airQuality.windSpeed}</div>
                  </div>
                  <div className="w-px bg-slate-200"></div>
                  <div>
                    <div className="text-xs text-slate-400 mb-1">Humidity</div>
                    <div className="font-bold text-slate-800">{airQuality.humidity}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Health Recommendation */}
            <div className="bg-[#0aa389] rounded-3xl p-5 shadow-lg text-white shrink-0">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold">Health Recommendation</h3>
                <span className="text-[11px] font-bold bg-white/20 px-2.5 py-0.5 rounded-full">
                  {airQuality.category}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-3 mb-4">
                {healthIcons.map((item) => (
                  <div
                    key={item.key}
                    className={`p-3 rounded-2xl flex flex-col justify-center items-center gap-1.5 transition-all ${
                      activeHealthIcon === item.key
                        ? 'bg-white text-[#0aa389] shadow-md scale-[1.03]'
                        : 'bg-white/20 text-white/85'
                    }`}
                  >
                    {item.icon}
                    <span className="text-[10px] font-bold text-center leading-tight">{item.label}</span>
                  </div>
                ))}
              </div>
              <p className="text-center font-medium bg-white/20 py-2.5 px-3 rounded-xl text-sm">{healthInstruction}</p>
            </div>

            {/* Card 3: Rute Aman (Kota & Kecamatan, tanpa badge PM2.5, hasil garis biru) */}
            <div className="bg-white rounded-3xl p-5 shadow-lg border border-teal-50 shrink-0">
              <h3 className="font-bold text-slate-800 mb-3">Rute Aman</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
                <div className="space-y-2">
                  <label className="block text-[11px] font-bold text-slate-500">Asal (Lokasi Sekarang)</label>
                  <select
                    value={routeSelection.originCity}
                    onChange={(e) => handleOriginCityChange(e.target.value as JakartaCity)}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-teal-500"
                  >
                    {JAKARTA_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={routeSelection.originKecamatan}
                    onChange={(e) => updateRouteSelection({ ...routeSelection, originKecamatan: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-teal-500"
                  >
                    {originKecamatanList.map((k) => (
                      <option key={k.name} value={k.name}>
                        Kec. {k.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="block text-[11px] font-bold text-slate-500">Tujuan (Kantor / Destinasi)</label>
                  <select
                    value={routeSelection.destCity}
                    onChange={(e) => handleDestCityChange(e.target.value as JakartaCity)}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-teal-500"
                  >
                    {JAKARTA_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={routeSelection.destKecamatan}
                    onChange={(e) => updateRouteSelection({ ...routeSelection, destKecamatan: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-teal-500"
                  >
                    {destKecamatanList.map((k) => (
                      <option key={k.name} value={k.name}>
                        Kec. {k.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {isCalculatingRoute ? (
                <div className="py-5 text-center text-xs text-slate-500 animate-pulse mb-4 bg-slate-50 rounded-xl border border-slate-100">
                  Menghitung rute paling efektif berdasarkan jarak &amp; status polusi udara...
                </div>
              ) : (
                effectiveRoute && (
                  <div className="space-y-3 mb-4">
                    <div className="flex items-start gap-3 p-3 rounded-xl border bg-blue-50/70 border-blue-100">
                      <div className="bg-blue-600 text-white p-1.5 rounded-full mt-0.5 shrink-0">
                        <Navigation size={14} />
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-800">
                          1. {effectiveRoute.origin.name} → {effectiveRoute.destination.name} ({effectiveRoute.recommended.summary})
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Jarak {effectiveRoute.recommended.distanceKm} km &bull; Estimasi {effectiveRoute.recommended.durationMin} menit &bull; Rata-rata ISPU {effectiveRoute.recommended.avgIspu}
                        </p>
                      </div>
                    </div>

                    {effectiveRoute.alternative && (
                      <div className="flex items-start gap-3 p-3 rounded-xl border border-slate-100">
                        <div className="bg-slate-400 text-white p-1.5 rounded-full mt-0.5 shrink-0">
                          <MapPin size={14} />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-slate-800">
                            Alternatif: {effectiveRoute.origin.name} → {effectiveRoute.destination.name} ({effectiveRoute.alternative.summary})
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Jarak {effectiveRoute.alternative.distanceKm} km &bull; Estimasi {effectiveRoute.alternative.durationMin} menit &bull; Rata-rata ISPU {effectiveRoute.alternative.avgIspu}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )
              )}

              <Link
                href="/heatmap"
                className="w-full bg-[#0aa389] hover:bg-teal-600 text-white font-bold text-sm py-3 rounded-xl flex items-center justify-center gap-2 transition shadow-md"
              >
                <MapIcon size={17} /> Heatmap
              </Link>
            </div>

            {/* Card 4: 5 Titik Terparah (Admin: Kontrol & Validasi | User: Read-Only) */}
            {isAdmin ? (
              <div className="bg-white rounded-3xl p-5 shadow-lg border border-teal-50 shrink-0">
                <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles size={18} className="text-[#0aa389]" />
                    <h3 className="font-bold text-slate-800">Government Agentic AI Control (Admin)</h3>
                  </div>
                  <button
                    onClick={handleSyncISPU}
                    disabled={isSyncing}
                    className="flex items-center gap-1.5 text-xs bg-slate-100 hover:bg-teal-50 text-teal-700 font-bold px-3.5 py-1.5 rounded-full transition cursor-pointer"
                  >
                    <RefreshCw size={13} className={isSyncing ? 'animate-spin' : ''} /> {isSyncing ? 'Syncing...' : 'Sync'}
                  </button>
                </div>

                {statusBanner && (
                  <div className="mb-3 p-2.5 bg-teal-50 border border-teal-200 text-teal-800 text-xs rounded-xl font-medium">
                    {statusBanner}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3 bg-slate-50 p-3 rounded-2xl border border-slate-100">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Titik SPKU (Terparah di Atas)</label>
                    <select
                      value={targetStationId}
                      onChange={(e) => setTargetStationId(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none"
                    >
                      {adminStationOptions.map((st) => (
                        <option key={st.stationId} value={st.stationId}>
                          {st.stationId} ({st.locationName}){st.aqi ? ` • ISPU ${st.aqi}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Luas Terdampak (km²)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={affectedArea}
                      onChange={(e) => setAffectedArea(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Sumber Polusi</label>
                    <input
                      type="text"
                      value={pollutionSource}
                      onChange={(e) => setPollutionSource(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 outline-none"
                    />
                  </div>
                </div>

                <button
                  onClick={handleAnalyzeStation}
                  disabled={isAnalyzing}
                  className="w-full bg-[#1c3547] hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs py-2.5 rounded-xl transition mb-4 cursor-pointer"
                >
                  {isAnalyzing ? 'Analyzing...' : 'Analyze'}
                </button>

                <div className="flex items-center justify-between mb-2 text-[11px] font-bold text-slate-500">
                  <span>5 Titik Terparah (Siklus 10 Menit)</span>
                  <span className="text-red-600">
                    {warningLogs.slice(0, 5).filter((l) => !l.is_approved).length} Menunggu Validasi
                  </span>
                </div>

                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
                  {warningLogs.slice(0, 5).map((log, idx) => (
                    <div key={log.id} className="p-3 border border-slate-200 rounded-2xl bg-slate-50/70 text-xs space-y-1.5">
                      <div className="flex justify-between items-center gap-2">
                        <span className="font-bold text-slate-800">
                          {idx + 1}. {log.station_id} ({log.location_name})
                        </span>
                        <span className="px-2 py-0.5 bg-red-100 text-red-700 rounded-full font-bold text-[10px]">
                          {log.urgency_level} (Priority: {log.priority_index})
                        </span>
                      </div>
                      <p className="text-slate-600">
                        <strong>Instansi:</strong> {log.target_institution}
                      </p>
                      <p className="text-slate-600">
                        <strong>Tindakan:</strong> {log.recommended_action}
                      </p>
                      <div className="flex justify-between items-center pt-1.5 border-t border-slate-200/70">
                        {log.is_approved ? (
                          <span className="inline-flex items-center gap-1 text-teal-600 font-bold">
                            <CheckCircle2 size={14} /> Divalidasi oleh {log.approved_by}
                          </span>
                        ) : (
                          <button
                            onClick={() => handleApproveWarning(log.id)}
                            className="px-3 py-1 bg-[#0aa389] hover:bg-teal-600 text-white font-bold rounded-lg transition cursor-pointer"
                          >
                            Verifikasi &amp; Kirim ke Instansi (Human-in-the-Loop)
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-3xl p-5 shadow-lg border border-teal-50 shrink-0">
                <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles size={18} className="text-[#0aa389]" />
                    <h3 className="font-bold text-slate-800">5 Titik Terparah Saat Ini</h3>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-400">Update tiap 10 menit</span>
                </div>
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
                  {warningLogs.slice(0, 5).map((log, idx) => (
                    <div key={log.id} className="p-3 border border-slate-200 rounded-2xl bg-slate-50/70 text-xs space-y-1.5">
                      <div className="flex justify-between items-center gap-2">
                        <span className="font-bold text-slate-800">
                          {idx + 1}. {log.station_id} ({log.location_name})
                        </span>
                        <span className="px-2 py-0.5 bg-red-100 text-red-700 rounded-full font-bold text-[10px]">
                          {log.urgency_level} (Priority: {log.priority_index})
                        </span>
                      </div>
                      <p className="text-slate-600">
                        <strong>Instansi Terkait:</strong> {log.target_institution}
                      </p>
                      <p className="text-slate-600">
                        <strong>Rekomendasi Penanganan:</strong> {log.recommended_action}
                      </p>
                      <div className="pt-1.5 border-t border-slate-200/70">
                        {log.is_approved ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-teal-50 text-teal-700 font-bold rounded-lg">
                            <CheckCircle2 size={14} /> Sudah Divalidasi Admin ({log.approved_by})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 text-amber-700 font-bold rounded-lg">
                            <Clock size={14} /> Belum Divalidasi (Menunggu Verifikasi Admin)
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `.custom-scrollbar::-webkit-scrollbar{width:6px}.custom-scrollbar::-webkit-scrollbar-track{background:transparent}.custom-scrollbar::-webkit-scrollbar-thumb{background-color:rgba(10,163,137,.2);border-radius:20px}`
        }}
      />
    </div>
  );
}