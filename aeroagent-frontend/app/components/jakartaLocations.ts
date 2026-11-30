export interface KecamatanOption {
  name: string;
  city: string;
  latitude: number;
  longitude: number;
}

export const JAKARTA_CITIES = [
  'Jakarta Pusat',
  'Jakarta Utara',
  'Jakarta Barat',
  'Jakarta Selatan',
  'Jakarta Timur'
] as const;

export type JakartaCity = (typeof JAKARTA_CITIES)[number];

export const JAKARTA_KECAMATAN_BY_CITY: Record<JakartaCity, KecamatanOption[]> = {
  'Jakarta Pusat': [
    { name: 'Cempaka Putih', city: 'Jakarta Pusat', latitude: -6.1812, longitude: 106.8685 },
    { name: 'Gambir', city: 'Jakarta Pusat', latitude: -6.1754, longitude: 106.8272 },
    { name: 'Johar Baru', city: 'Jakarta Pusat', latitude: -6.1829, longitude: 106.8548 },
    { name: 'Kemayoran', city: 'Jakarta Pusat', latitude: -6.1558, longitude: 106.8515 },
    { name: 'Menteng', city: 'Jakarta Pusat', latitude: -6.1950, longitude: 106.8322 },
    { name: 'Sawah Besar', city: 'Jakarta Pusat', latitude: -6.1583, longitude: 106.8331 },
    { name: 'Senen', city: 'Jakarta Pusat', latitude: -6.1825, longitude: 106.8423 },
    { name: 'Tanah Abang', city: 'Jakarta Pusat', latitude: -6.1856, longitude: 106.8108 }
  ],
  'Jakarta Utara': [
    { name: 'Cilincing', city: 'Jakarta Utara', latitude: -6.1206, longitude: 106.9415 },
    { name: 'Kelapa Gading', city: 'Jakarta Utara', latitude: -6.1580, longitude: 106.9056 },
    { name: 'Koja', city: 'Jakarta Utara', latitude: -6.1182, longitude: 106.9022 },
    { name: 'Pademangan', city: 'Jakarta Utara', latitude: -6.1325, longitude: 106.8396 },
    { name: 'Penjaringan', city: 'Jakarta Utara', latitude: -6.1256, longitude: 106.7918 },
    { name: 'Tanjung Priok', city: 'Jakarta Utara', latitude: -6.1176, longitude: 106.8819 }
  ],
  'Jakarta Barat': [
    { name: 'Cengkareng', city: 'Jakarta Barat', latitude: -6.1489, longitude: 106.7347 },
    { name: 'Grogol Petamburan', city: 'Jakarta Barat', latitude: -6.1670, longitude: 106.7905 },
    { name: 'Kalideres', city: 'Jakarta Barat', latitude: -6.1431, longitude: 106.7024 },
    { name: 'Kebon Jeruk', city: 'Jakarta Barat', latitude: -6.1966, longitude: 106.7673 },
    { name: 'Kembangan', city: 'Jakarta Barat', latitude: -6.1887, longitude: 106.7426 },
    { name: 'Palmerah', city: 'Jakarta Barat', latitude: -6.1904, longitude: 106.7975 },
    { name: 'Taman Sari', city: 'Jakarta Barat', latitude: -6.1482, longitude: 106.8172 },
    { name: 'Tambora', city: 'Jakarta Barat', latitude: -6.1488, longitude: 106.8012 }
  ],
  'Jakarta Selatan': [
    { name: 'Cilandak', city: 'Jakarta Selatan', latitude: -6.2869, longitude: 106.7978 },
    { name: 'Jagakarsa', city: 'Jakarta Selatan', latitude: -6.3347, longitude: 106.8240 },
    { name: 'Kebayoran Baru', city: 'Jakarta Selatan', latitude: -6.2442, longitude: 106.7995 },
    { name: 'Kebayoran Lama', city: 'Jakarta Selatan', latitude: -6.2468, longitude: 106.7782 },
    { name: 'Mampang Prapatan', city: 'Jakarta Selatan', latitude: -6.2461, longitude: 106.8234 },
    { name: 'Pancoran', city: 'Jakarta Selatan', latitude: -6.2504, longitude: 106.8465 },
    { name: 'Pasar Minggu', city: 'Jakarta Selatan', latitude: -6.2913, longitude: 106.8361 },
    { name: 'Pesanggrahan', city: 'Jakarta Selatan', latitude: -6.2564, longitude: 106.7570 },
    { name: 'Setiabudi', city: 'Jakarta Selatan', latitude: -6.2155, longitude: 106.8300 },
    { name: 'Tebet', city: 'Jakarta Selatan', latitude: -6.2297, longitude: 106.8548 }
  ],
  'Jakarta Timur': [
    { name: 'Cakung', city: 'Jakarta Timur', latitude: -6.1856, longitude: 106.9436 },
    { name: 'Cipayung', city: 'Jakarta Timur', latitude: -6.3228, longitude: 106.9016 },
    { name: 'Ciracas', city: 'Jakarta Timur', latitude: -6.3256, longitude: 106.8725 },
    { name: 'Duren Sawit', city: 'Jakarta Timur', latitude: -6.2307, longitude: 106.9125 },
    { name: 'Jatinegara', city: 'Jakarta Timur', latitude: -6.2248, longitude: 106.8756 },
    { name: 'Kramat Jati', city: 'Jakarta Timur', latitude: -6.2712, longitude: 106.8682 },
    { name: 'Makasar', city: 'Jakarta Timur', latitude: -6.2665, longitude: 106.8907 },
    { name: 'Matraman', city: 'Jakarta Timur', latitude: -6.2026, longitude: 106.8634 },
    { name: 'Pasar Rebo', city: 'Jakarta Timur', latitude: -6.3182, longitude: 106.8549 },
    { name: 'Pulo Gadung', city: 'Jakarta Timur', latitude: -6.1912, longitude: 106.8965 }
  ]
};

export const findKecamatanOption = (city: string, kecamatanName: string): KecamatanOption => {
  const validCity = (JAKARTA_CITIES.includes(city as JakartaCity) ? city : 'Jakarta Pusat') as JakartaCity;
  const list = JAKARTA_KECAMATAN_BY_CITY[validCity];
  return list.find((k) => k.name === kecamatanName) || list[0];
};