"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Leaf, Mail, Lock, ArrowRight, Eye, EyeOff } from 'lucide-react';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

export default function LoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [nextPath, setNextPath] = useState('/');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('authRequired') === '1') {
      setInfoMsg('Silakan masuk atau daftar akun terlebih dahulu');
    }
    const next = params.get('next');
    if (next && next.startsWith('/')) {
      setNextPath(next);
    }
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);

    try {
      const res = await fetch(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: identifier, password })
      });
      const data = await res.json();

      if (res.ok && data.token) {
        localStorage.setItem('aeroagent_token', data.token);
        localStorage.setItem('aeroagent_user', JSON.stringify(data.user));
        router.push(nextPath);
      } else {
        setErrorMsg(data.message || 'Email/Username atau password salah');
      }
    } catch {
      setErrorMsg('Gagal terhubung ke server backend (port 5000).');
    } finally {
      setLoading(false);
    }
  };

  const signupHref = nextPath !== '/' ? `/signup?next=${encodeURIComponent(nextPath)}` : '/signup';

  return (
    <div className="min-h-screen bg-[#F8FCFB] flex items-center justify-center p-6 font-sans">
      <div className="w-full max-w-md bg-white rounded-[2rem] p-8 shadow-2xl shadow-teal-900/10 border border-teal-50">
        <div className="flex flex-col items-center mb-8">
          <Link href="/" className="flex items-center gap-2 text-teal-600 mb-6 hover:scale-105 transition-transform">
            <Leaf size={32} className="fill-current" />
            <span className="text-3xl font-bold tracking-tight text-slate-800">AeroAgent</span>
          </Link>
          <h1 className="text-2xl font-extrabold text-[#1c3547]">Selamat Datang Kembali</h1>
          <p className="text-slate-500 text-sm mt-2">Masuk sebagai Masyarakat Umum atau Admin Pemprov.</p>
        </div>

        {infoMsg && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold rounded-xl text-center">
            {infoMsg}
          </div>
        )}

        {errorMsg && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-600 text-xs font-semibold rounded-xl text-center">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5 ml-1">Email atau Username</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Mail size={20} />
              </div>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Email/Username"
                className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none text-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5 ml-1">Password</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Lock size={20} />
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-11 pr-12 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none text-slate-800"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                title={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                className="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400 hover:text-slate-600 transition cursor-pointer"
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-3.5 mt-2 bg-[#0aa389] hover:bg-teal-600 disabled:opacity-50 text-white font-bold rounded-xl transition-all shadow-lg cursor-pointer"
          >
            {loading ? 'Memproses...' : 'Masuk Sekarang'}
            <ArrowRight size={18} />
          </button>
        </form>

        <p className="text-center text-sm text-slate-500 mt-8 font-medium">
          Belum punya akun?{' '}
          <Link href={signupHref} className="text-teal-600 font-bold hover:underline">
            Daftar di sini
          </Link>
        </p>
      </div>
    </div>
  );
}