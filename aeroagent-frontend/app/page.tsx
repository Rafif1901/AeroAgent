"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  MapPin, Clock, ArrowRight, AlertTriangle, Leaf, ChevronRight,
  Map as MapIcon, LayoutDashboard, LogOut, ShieldCheck, User
} from 'lucide-react';
import { getIspuVisual } from './components/ispuUtils';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

interface TopCriticalStation {
  name: string;
  region: string;
  aqi: number;
  status: string;
  updatedAt: string;
}

export default function HomePage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<{ username: string; role: string } | null>(null);
  const [topCritical, setTopCritical] = useState<TopCriticalStation | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('aeroagent_token');
    const savedUser = localStorage.getItem('aeroagent_user');
    if (token && savedUser) {
      try {
        setCurrentUser(JSON.parse(savedUser));
      } catch {}
    }

    const fetchTopCritical = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/dashboard/overview`);
        if (!res.ok) return;
        const data = await res.json();
        const top = data?.summary?.allStations?.[0];
        if (top) {
          const timeLabel = data.lastRandomizedAt
            ? new Date(data.lastRandomizedAt).toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit'
              }) + ' WIB'
            : 'Real-Time';

          setTopCritical({
            name: top.locationName || top.stationId,
            region: `${top.stationId} • ${top.region || 'DKI Jakarta'}`,
            aqi: top.aqi,
            status: top.latestReading?.categori || getIspuVisual(top.aqi).label,
            updatedAt: timeLabel
          });
        }
      } catch {
        // Abaikan tanpa overlay error jika backend sedang restart
      }
    };

    fetchTopCritical();
    const interval = setInterval(fetchTopCritical, 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('aeroagent_token');
    localStorage.removeItem('aeroagent_user');
    setCurrentUser(null);
  };

  // Wajib login sebelum masuk ke Dashboard atau Heatmap
  const handleProtectedNavigate = (targetPath: '/dashboard' | '/heatmap') => {
    const token = localStorage.getItem('aeroagent_token');
    const savedUser = localStorage.getItem('aeroagent_user');
    if (!token || !savedUser) {
      router.push(`/login?authRequired=1&next=${encodeURIComponent(targetPath)}`);
      return;
    }
    router.push(targetPath);
  };

  const visual = topCritical ? getIspuVisual(topCritical.aqi) : null;

  return (
    <div className="min-h-screen bg-[#F8FCFB] relative overflow-hidden font-sans">
      <div className="absolute top-0 right-0 w-2/3 h-[90%] bg-[#E6F5F2] rounded-bl-[150px] -z-10 opacity-70 hidden md:block"></div>

      {/* NAVBAR */}
      <header className="container mx-auto px-6 py-5 flex justify-between items-center relative z-20">
        <Link href="/" className="flex items-center gap-2 text-teal-600">
          <Leaf size={28} className="fill-current" />
          <span className="text-2xl font-bold tracking-tight text-slate-800">AeroAgent</span>
        </Link>

        <div className="flex items-center gap-3">
          {currentUser ? (
            <>
              <div className="hidden sm:flex items-center gap-2 px-4 py-2 bg-white border border-teal-100 rounded-full shadow-sm">
                {currentUser.role === 'admin' ? (
                  <ShieldCheck size={16} className="text-[#0aa389]" />
                ) : (
                  <User size={16} className="text-slate-500" />
                )}
                <span className="text-sm font-bold text-slate-700">{currentUser.username}</span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                    currentUser.role === 'admin' ? 'bg-teal-100 text-teal-700' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {currentUser.role}
                </span>
              </div>
              <button
                onClick={handleLogout}
                className="flex items-center gap-1.5 px-5 py-2 text-red-600 font-semibold rounded-full border-2 border-red-200 bg-white hover:bg-red-50 transition-colors cursor-pointer"
              >
                <LogOut size={16} />
                Logout
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="px-6 py-2 text-teal-600 font-semibold rounded-full border-2 border-teal-600 hover:bg-teal-50 transition-colors"
              >
                Log In
              </Link>
              <Link
                href="/signup"
                className="px-6 py-2.5 bg-[#0aa389] hover:bg-teal-600 text-white font-semibold rounded-full transition-colors shadow-lg"
              >
                Sign Up
              </Link>
            </>
          )}
        </div>
      </header>

      {/* HERO SECTION */}
      <main className="container mx-auto px-6 pt-12 pb-24 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div className="max-w-xl">
            <h1 className="text-5xl lg:text-6xl font-extrabold text-[#1c3547] leading-[1.15] mb-6">
              Pantau Kualitas Udara Jakarta Secara <span className="text-[#0aa389]">Real-time</span> dengan AI
            </h1>
            <p className="text-lg text-slate-500 mb-8 leading-relaxed max-w-md">
              Dapatkan rekomendasi kesehatan personalized, konsultasi AI, dan pantau persebaran polusi Jakarta melalui peta heatmap interaktif.
            </p>

            {/* Dua Pilihan Utama: Dashboard & Heatmap */}
            <div className="flex flex-wrap items-center gap-4">
              <button
                onClick={() => handleProtectedNavigate('/dashboard')}
                className="inline-flex items-center gap-2 px-7 py-4 bg-[#0aa389] hover:bg-teal-600 text-white rounded-full font-bold text-base transition-all shadow-[0_8px_20px_rgba(10,163,137,0.3)] hover:-translate-y-1 cursor-pointer"
              >
                <LayoutDashboard size={20} />
                Dashboard
                <ChevronRight size={18} />
              </button>

              <button
                onClick={() => handleProtectedNavigate('/heatmap')}
                className="inline-flex items-center gap-2 px-7 py-4 bg-[#1c3547] hover:bg-slate-800 text-white rounded-full font-bold text-base transition-all shadow-lg hover:-translate-y-1 cursor-pointer"
              >
                <MapIcon size={20} />
                Heatmap
                <ChevronRight size={18} />
              </button>
            </div>
          </div>

          <div className="relative flex justify-center items-center w-full h-[400px] lg:h-[500px]">
            <img
              src="/photo1.png"
              alt="Ilustrasi Bapak Batik dan Jakarta"
              className="w-full h-full object-contain drop-shadow-2xl hover:scale-105 transition-transform duration-500"
            />
          </div>
        </div>

        {/* FLOATING CARD: Titik Paling Kritis Dinamis dari 15 Titik SPKU + Randomizer */}
        <div className="mt-12 max-w-[800px] mx-auto bg-white/90 backdrop-blur-xl border border-white/40 rounded-[2rem] p-6 shadow-2xl shadow-teal-900/5 relative z-20">
          <div className="flex justify-between items-center border-b border-gray-100 pb-4 mb-5">
            <div className="flex items-center gap-2 text-teal-800">
              <MapPin className="fill-[#0aa389] text-white" size={24} />
              <h3 className="font-bold text-xl">Titik Paling Kritis Saat Ini</h3>
            </div>
            <div className="flex items-center gap-1.5 text-sm text-gray-400 font-medium">
              <Clock size={16} />
              <span>
                {topCritical ? `Update ${topCritical.updatedAt} • 15 Titik SPKU` : 'Menghubungkan ke server...'}
              </span>
            </div>
          </div>

          {topCritical && visual ? (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-6 px-2">
              <div className="flex items-center gap-6 w-full sm:w-auto">
                <div className="w-24 h-24 bg-gray-100 rounded-2xl relative overflow-hidden shadow-inner">
                  <div
                    className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-[120%] ${visual.badgeBg} text-white text-[11px] font-bold px-3 py-1 rounded-full shadow-md z-10 whitespace-nowrap`}
                  >
                    ISPU {topCritical.aqi}
                  </div>
                  <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1 ${visual.textAccent}`}>
                    <MapPin size={28} className="fill-current" />
                  </div>
                </div>

                <div>
                  <h4 className="text-2xl font-bold text-[#1c3547]">{topCritical.name}</h4>
                  <p className="text-sm text-gray-500 mb-1">{topCritical.region}</p>
                  <div className="flex items-end gap-1">
                    <span className={`text-[2.75rem] font-extrabold ${visual.textAccent} leading-none tracking-tighter`}>
                      {topCritical.aqi}
                    </span>
                    <span className="text-sm font-bold text-gray-400 mb-1.5 ml-1">ISPU</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-5 w-full sm:w-auto justify-end border-t sm:border-t-0 sm:border-l border-gray-100 pt-4 sm:pt-0 sm:pl-6">
                <div className={`flex items-center gap-2 px-4 py-2 ${visual.softBg} ${visual.textAccent} rounded-md`}>
                  <AlertTriangle size={20} />
                  <span className="font-bold text-sm tracking-wide">{topCritical.status}</span>
                </div>
                <button
                  onClick={() => handleProtectedNavigate('/heatmap')}
                  title="Buka di Heatmap"
                  className="w-12 h-12 flex items-center justify-center bg-[#E6F5F2] hover:bg-[#0aa389] text-[#0aa389] hover:text-white rounded-full transition-all duration-300 cursor-pointer"
                >
                  <ArrowRight size={22} strokeWidth={2.5} />
                </button>
              </div>
            </div>
          ) : (
            <div className="py-6 text-center text-sm text-slate-400 animate-pulse">
              Memuat titik paling kritis dari 15 stasiun SPKU DKI Jakarta...
            </div>
          )}
        </div>
      </main>
    </div>
  );
}