"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Leaf, Lock, User, Mail, ShieldCheck, Building2, Eye, EyeOff } from 'lucide-react';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

const ADMIN_INSTITUTION_LIST = [
  'Dinas Lingkungan Hidup (DLH) DKI Jakarta',
  'Dinas Perhubungan (Dishub) DKI Jakarta',
  'Dinas Kesehatan (Dinkes) DKI Jakarta',
  'BMKG Stasiun Klimatologi DKI Jakarta',
  'SPKU DKI1 - Bundaran HI',
  'SPKU DKI2 - Kelapa Gading',
  'SPKU DKI3 - Jagakarsa',
  'SPKU DKI4 - Lubang Buaya',
  'SPKU DKI5 - Kebon Jeruk',
  'SPKU DKI6 - Kemayoran',
  'SPKU DKI7 - Tanah Abang',
  'SPKU DKI8 - Tanjung Priok',
  'SPKU DKI9 - Pluit / Penjaringan',
  'SPKU DKI10 - Cengkareng',
  'SPKU DKI11 - Grogol Petamburan',
  'SPKU DKI12 - Tebet',
  'SPKU DKI13 - Kebayoran Baru / Senayan',
  'SPKU DKI14 - Cawang / Kramat Jati',
  'SPKU DKI15 - Cakung / Pulogadung'
];

export default function SignUpPage() {
  const router = useRouter();
  const [role, setRole] = useState<'user' | 'admin'>('user');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [institution, setInstitution] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [nextPath, setNextPath] = useState('/');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    if (next && next.startsWith('/')) setNextPath(next);
  }, []);

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (role === 'admin' && !institution.trim()) {
      setErrorMsg('Instansi asal / SPKU asal wajib diisi untuk akun Admin.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          email,
          password,
          role,
          institution: role === 'admin' ? institution.trim() : 'Masyarakat Umum'
        })
      });
      const data = await res.json();

      if (res.ok && data.token) {
        localStorage.setItem('aeroagent_token', data.token);
        localStorage.setItem('aeroagent_user', JSON.stringify(data.user));
        router.push(nextPath);
      } else {
        setErrorMsg(data.message || 'Gagal mendaftarkan akun');
      }
    } catch {
      setErrorMsg('Gagal terhubung ke server backend (port 5000).');
    } finally {
      setLoading(false);
    }
  };

  const loginHref = nextPath !== '/' ? `/login?next=${encodeURIComponent(nextPath)}` : '/login';

  return (
    <div className="min-h-screen bg-[#F8FCFB] flex items-center justify-center p-6 font-sans">
      <div className="w-full max-w-md bg-white rounded-[2rem] p-8 shadow-2xl shadow-teal-900/10 border border-teal-50">
        <div className="flex flex-col items-center mb-6">
          <Link href="/" className="flex items-center gap-2 text-teal-600 mb-4 hover:scale-105 transition-transform">
            <Leaf size={32} className="fill-current" />
            <span className="text-3xl font-bold tracking-tight text-slate-800">AeroAgent</span>
          </Link>
          <h1 className="text-2xl font-extrabold text-[#1c3547]">Buat Akun Pengguna</h1>
          <p className="text-slate-500 text-sm mt-2 text-center">Bergabunglah untuk memantau polusi Jakarta secara real-time.</p>
        </div>

        {errorMsg && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-600 text-xs font-semibold rounded-xl text-center">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSignUp} className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5 ml-1">Role Akun</label>
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setRole('user')}
                className={`py-2.5 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                  role === 'user' ? 'bg-[#0aa389] text-white shadow' : 'text-slate-600 hover:bg-white'
                }`}
              >
                Masyarakat Umum
              </button>
              <button
                type="button"
                onClick={() => setRole('admin')}
                className={`py-2.5 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                  role === 'admin' ? 'bg-[#1c3547] text-white shadow' : 'text-slate-600 hover:bg-white'
                }`}
              >
                Admin
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5 ml-1">Username</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <User size={20} />
              </div>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={role === 'admin' ? 'Username' : 'Username'}
                className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none text-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5 ml-1">Email Address</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Mail size={20} />
              </div>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none text-slate-800"
              />
            </div>
          </div>

          {role === 'admin' && (
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5 ml-1">Instansi Asal / ISPU Asal</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                  <Building2 size={20} />
                </div>
                <input
                  type="text"
                  required
                  list="admin-institution-options"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="Instansi Asal/ISPU Asal"
                  className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none text-slate-800"
                />
                <datalist id="admin-institution-options">
                  {ADMIN_INSTITUTION_LIST.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </div>
            </div>
          )}

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5 ml-1">Password</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Lock size={20} />
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (minimal 6 karakter)"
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
            className="w-full flex items-center justify-center gap-2 py-3.5 mt-4 bg-[#1c3547] hover:bg-slate-800 disabled:opacity-50 text-white font-bold rounded-xl transition-all shadow-lg cursor-pointer"
          >
            {loading ? 'Mendaftarkan...' : `Daftar (${role === 'admin' ? 'Admin' : 'Masyarakat Umum'})`}
            <ShieldCheck size={18} />
          </button>
        </form>

        <p className="text-center text-sm text-slate-500 mt-6 font-medium">
          Sudah punya akun?{' '}
          <Link href={loginHref} className="text-teal-600 font-bold hover:underline">
            Masuk di sini
          </Link>
        </p>
      </div>
    </div>
  );
}