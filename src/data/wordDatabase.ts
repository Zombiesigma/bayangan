import type { WordPair } from '../types/game';

export const WORD_CATEGORIES = [
  'Acak',
  'Makanan',
  'Minuman',
  'Hewan',
  'Tempat',
  'Profesi',
  'Teknologi',
  'Musik',
  'Film',
  'Sekolah',
  'Kehidupan Sehari-hari',
  'Alam',
  'Olahraga',
  'Kendaraan',
  'Budaya Indonesia',
] as const;

export type WordCategory = (typeof WORD_CATEGORIES)[number];

const RAW_PAIRS: Array<[string, string, string, 'Mudah' | 'Sedang' | 'Sulit', 'Tinggi' | 'Sedang' | 'Rendah']> = [
  // Makanan (12)
  ['Bakso', 'Mie Ayam', 'Makanan', 'Mudah', 'Tinggi'],
  ['Nasi Goreng', 'Mie Goreng', 'Makanan', 'Mudah', 'Tinggi'],
  ['Sate Ayam', 'Sate Kambing', 'Makanan', 'Mudah', 'Tinggi'],
  ['Rendang', 'Semur', 'Makanan', 'Sedang', 'Sedang'],
  ['Soto', 'Rawon', 'Makanan', 'Sedang', 'Sedang'],
  ['Martabak Manis', 'Terang Bulan', 'Makanan', 'Sulit', 'Tinggi'],
  ['Martabak Telur', 'Risoles', 'Makanan', 'Sedang', 'Sedang'],
  ['Gado-Gado', 'Ketoprak', 'Makanan', 'Sedang', 'Tinggi'],
  ['Burger', 'Sandwich', 'Makanan', 'Mudah', 'Tinggi'],
  ['Sushi', 'Onigiri', 'Makanan', 'Sedang', 'Sedang'],
  ['Donat', 'Bagel', 'Makanan', 'Sulit', 'Tinggi'],
  ['Kerupuk', 'Emping', 'Makanan', 'Sedang', 'Sedang'],

  // Minuman (10)
  ['Kopi', 'Teh', 'Minuman', 'Mudah', 'Sedang'],
  ['Es Teh Manis', 'Es Jeruk', 'Minuman', 'Mudah', 'Sedang'],
  ['Cappuccino', 'Latte', 'Minuman', 'Sulit', 'Tinggi'],
  ['Susu Cokelat', 'Milo', 'Minuman', 'Sulit', 'Tinggi'],
  ['Jus Alpukat', 'Jus Mangga', 'Minuman', 'Mudah', 'Sedang'],
  ['Boba', 'Cincau', 'Minuman', 'Sedang', 'Sedang'],
  ['Wedang Jahe', 'Bandrek', 'Minuman', 'Sulit', 'Tinggi'],
  ['Air Kelapa', 'Air Mineral', 'Minuman', 'Sedang', 'Rendah'],
  ['Soda', 'Sirup', 'Minuman', 'Sedang', 'Sedang'],
  ['Matcha', 'Green Tea', 'Minuman', 'Sulit', 'Tinggi'],

  // Hewan (12)
  ['Kucing', 'Anjing', 'Hewan', 'Mudah', 'Tinggi'],
  ['Harimau', 'Singa', 'Hewan', 'Mudah', 'Tinggi'],
  ['Elang', 'Rajawali', 'Hewan', 'Sulit', 'Tinggi'],
  ['Hiu', 'Paus', 'Hewan', 'Sedang', 'Sedang'],
  ['Buaya', 'Komodo', 'Hewan', 'Sedang', 'Sedang'],
  ['Kelinci', 'Hamster', 'Hewan', 'Sedang', 'Sedang'],
  ['Lebah', 'Tawon', 'Hewan', 'Sulit', 'Tinggi'],
  ['Katak', 'Kodok', 'Hewan', 'Sulit', 'Tinggi'],
  ['Kuda', 'Zebra', 'Hewan', 'Sedang', 'Tinggi'],
  ['Gajah', 'Badak', 'Hewan', 'Sedang', 'Sedang'],
  ['Ayam', 'Bebek', 'Hewan', 'Mudah', 'Tinggi'],
  ['Ular', 'Belut', 'Hewan', 'Sulit', 'Sedang'],

  // Tempat (12)
  ['Pantai', 'Laut', 'Tempat', 'Mudah', 'Tinggi'],
  ['Gunung', 'Bukit', 'Tempat', 'Mudah', 'Tinggi'],
  ['Bandara', 'Stasiun', 'Tempat', 'Mudah', 'Sedang'],
  ['Mall', 'Pasar', 'Tempat', 'Mudah', 'Sedang'],
  ['Perpustakaan', 'Toko Buku', 'Tempat', 'Sedang', 'Tinggi'],
  ['Rumah Sakit', 'Klinik', 'Tempat', 'Sedang', 'Tinggi'],
  ['Bioskop', 'Teater', 'Tempat', 'Sedang', 'Tinggi'],
  ['Restoran', 'Kafe', 'Tempat', 'Mudah', 'Tinggi'],
  ['Hotel', 'Villa', 'Tempat', 'Sedang', 'Tinggi'],
  ['Museum', 'Galeri Seni', 'Tempat', 'Sulit', 'Tinggi'],
  ['Kolam Renang', 'Waterpark', 'Tempat', 'Sedang', 'Tinggi'],
  ['Taman', 'Hutan Kota', 'Tempat', 'Sulit', 'Sedang'],

  // Profesi (12)
  ['Dokter', 'Perawat', 'Profesi', 'Mudah', 'Tinggi'],
  ['Polisi', 'Tentara', 'Profesi', 'Mudah', 'Sedang'],
  ['Pilot', 'Pramugari', 'Profesi', 'Sedang', 'Sedang'],
  ['Arsitek', 'Insinyur Sipil', 'Profesi', 'Sulit', 'Tinggi'],
  ['Programmer', 'Hacker', 'Profesi', 'Sedang', 'Sedang'],
  ['Koki', 'Barista', 'Profesi', 'Sedang', 'Sedang'],
  ['Wartawan', 'Fotografer', 'Profesi', 'Sulit', 'Sedang'],
  ['Hakim', 'Jaksa', 'Profesi', 'Sulit', 'Tinggi'],
  ['Guru', 'Dosen', 'Profesi', 'Mudah', 'Tinggi'],
  ['Aktor', 'Sutradara', 'Profesi', 'Sedang', 'Sedang'],
  ['Apoteker', 'Dokter Gigi', 'Profesi', 'Sulit', 'Sedang'],
  ['Desainer Grafis', 'Ilustrator', 'Profesi', 'Sulit', 'Tinggi'],

  // Teknologi (12)
  ['Laptop', 'Komputer', 'Teknologi', 'Mudah', 'Tinggi'],
  ['Smartphone', 'Tablet', 'Teknologi', 'Mudah', 'Tinggi'],
  ['Bluetooth', 'Wi-Fi', 'Teknologi', 'Sedang', 'Sedang'],
  ['Instagram', 'TikTok', 'Teknologi', 'Mudah', 'Tinggi'],
  ['WhatsApp', 'Telegram', 'Teknologi', 'Mudah', 'Tinggi'],
  ['Power Bank', 'Charger', 'Teknologi', 'Sedang', 'Tinggi'],
  ['Mouse', 'Touchpad', 'Teknologi', 'Sedang', 'Tinggi'],
  ['Kamera', 'Webcam', 'Teknologi', 'Sedang', 'Sedang'],
  ['Headphone', 'Earphone', 'Teknologi', 'Mudah', 'Tinggi'],
  ['Drone', 'Helikopter Mainan', 'Teknologi', 'Sulit', 'Sedang'],
  ['SSD', 'Flashdisk', 'Teknologi', 'Sulit', 'Tinggi'],
  ['Smartwatch', 'Jam Digital', 'Teknologi', 'Sedang', 'Tinggi'],

  // Musik (10)
  ['Gitar', 'Bass', 'Musik', 'Mudah', 'Tinggi'],
  ['Piano', 'Keyboard', 'Musik', 'Sedang', 'Tinggi'],
  ['Biola', 'Cello', 'Musik', 'Sulit', 'Tinggi'],
  ['Drum', 'Cajon', 'Musik', 'Sedang', 'Sedang'],
  ['Konser', 'Festival Musik', 'Musik', 'Sedang', 'Tinggi'],
  ['Karaoke', 'Rekaman', 'Musik', 'Sedang', 'Rendah'],
  ['Pop', 'Jazz', 'Musik', 'Sedang', 'Rendah'],
  ['Vokalis', 'Penyanyi Solo', 'Musik', 'Sulit', 'Tinggi'],
  ['Spotify', 'YouTube Music', 'Musik', 'Sedang', 'Tinggi'],
  ['Harmonika', 'Seruling', 'Musik', 'Sedang', 'Sedang'],

  // Film (10)
  ['Horor', 'Thriller', 'Film', 'Sulit', 'Tinggi'],
  ['Komedi', 'Sitkom', 'Film', 'Sulit', 'Tinggi'],
  ['Anime', 'Kartun', 'Film', 'Mudah', 'Tinggi'],
  ['Superhero', 'Detektif', 'Film', 'Sedang', 'Rendah'],
  ['Serial', 'Film Lepas', 'Film', 'Sedang', 'Sedang'],
  ['Trailer', 'Teaser', 'Film', 'Sulit', 'Tinggi'],
  ['Popcorn', 'Nachos', 'Film', 'Mudah', 'Sedang'],
  ['Netflix', 'Bioskop', 'Film', 'Sedang', 'Sedang'],
  ['Spoiler', 'Plot Twist', 'Film', 'Sulit', 'Sedang'],
  ['Dokumenter', 'Biografi', 'Film', 'Sulit', 'Tinggi'],

  // Sekolah (10)
  ['Pensil', 'Pulpen', 'Sekolah', 'Mudah', 'Tinggi'],
  ['Papan Tulis', 'Proyektor', 'Sekolah', 'Sedang', 'Sedang'],
  ['Ujian', 'Kuis', 'Sekolah', 'Sedang', 'Tinggi'],
  ['Rapot', 'Ijazah', 'Sekolah', 'Sulit', 'Tinggi'],
  ['Upacara', 'Pramuka', 'Sekolah', 'Sedang', 'Rendah'],
  ['Kantin', 'Koperasi', 'Sekolah', 'Sedang', 'Sedang'],
  ['Tas Ransel', 'Tote Bag', 'Sekolah', 'Mudah', 'Sedang'],
  ['Penggaris', 'Jangka', 'Sekolah', 'Sedang', 'Sedang'],
  ['Matematika', 'Fisika', 'Sekolah', 'Sedang', 'Sedang'],
  ['Ketua Kelas', 'Wali Kelas', 'Sekolah', 'Sedang', 'Sedang'],

  // Kehidupan Sehari-hari (12)
  ['Bantal', 'Guling', 'Kehidupan Sehari-hari', 'Mudah', 'Tinggi'],
  ['Selimut', 'Sprei', 'Kehidupan Sehari-hari', 'Sedang', 'Tinggi'],
  ['Sabun', 'Sampo', 'Kehidupan Sehari-hari', 'Mudah', 'Tinggi'],
  ['Sikat Gigi', 'Pasta Gigi', 'Kehidupan Sehari-hari', 'Mudah', 'Tinggi'],
  ['Payung', 'Jas Hujan', 'Kehidupan Sehari-hari', 'Mudah', 'Tinggi'],
  ['Dompet', 'Kartu ATM', 'Kehidupan Sehari-hari', 'Sedang', 'Sedang'],
  ['Kacamata', 'Lensa Kontak', 'Kehidupan Sehari-hari', 'Sedang', 'Tinggi'],
  ['Kipas Angin', 'AC', 'Kehidupan Sehari-hari', 'Mudah', 'Tinggi'],
  ['Cermin', 'Kaca Jendela', 'Kehidupan Sehari-hari', 'Sedang', 'Sedang'],
  ['Sapu', 'Pel', 'Kehidupan Sehari-hari', 'Mudah', 'Tinggi'],
  ['Alarm', 'Stopwatch', 'Kehidupan Sehari-hari', 'Sulit', 'Sedang'],
  ['Gembok', 'Kunci', 'Kehidupan Sehari-hari', 'Sulit', 'Tinggi'],

  // Alam (10)
  ['Hujan', 'Gerimis', 'Alam', 'Mudah', 'Tinggi'],
  ['Petir', 'Kilat', 'Alam', 'Sulit', 'Tinggi'],
  ['Matahari', 'Bulan', 'Alam', 'Mudah', 'Sedang'],
  ['Pelangi', 'Aurora', 'Alam', 'Sulit', 'Sedang'],
  ['Sungai', 'Danau', 'Alam', 'Mudah', 'Tinggi'],
  ['Gurun', 'Sabana', 'Alam', 'Sulit', 'Sedang'],
  ['Gempa', 'Tsunami', 'Alam', 'Sedang', 'Sedang'],
  ['Salju', 'Kabut', 'Alam', 'Sedang', 'Sedang'],
  ['Air Terjun', 'Mata Air', 'Alam', 'Sulit', 'Tinggi'],
  ['Bintang', 'Planet', 'Alam', 'Sedang', 'Sedang'],

  // Olahraga (10)
  ['Sepak Bola', 'Futsal', 'Olahraga', 'Mudah', 'Tinggi'],
  ['Badminton', 'Tenis', 'Olahraga', 'Mudah', 'Tinggi'],
  ['Basket', 'Voli', 'Olahraga', 'Mudah', 'Sedang'],
  ['Renang', 'Menyelam', 'Olahraga', 'Sedang', 'Tinggi'],
  ['Lari', 'Jogging', 'Olahraga', 'Sulit', 'Tinggi'],
  ['Yoga', 'Pilates', 'Olahraga', 'Sulit', 'Tinggi'],
  ['Tinju', 'Muay Thai', 'Olahraga', 'Sulit', 'Tinggi'],
  ['Catur', 'Dam-daman', 'Olahraga', 'Sedang', 'Tinggi'],
  ['Bersepeda', 'Skateboard', 'Olahraga', 'Sedang', 'Rendah'],
  ['Panahan', 'Menembak', 'Olahraga', 'Sulit', 'Sedang'],

  // Kendaraan (10)
  ['Motor', 'Sepeda Listrik', 'Kendaraan', 'Mudah', 'Tinggi'],
  ['Mobil', 'Van', 'Kendaraan', 'Sedang', 'Tinggi'],
  ['Bus', 'Angkot', 'Kendaraan', 'Mudah', 'Tinggi'],
  ['Kereta Api', 'MRT', 'Kendaraan', 'Sedang', 'Tinggi'],
  ['Pesawat', 'Helikopter', 'Kendaraan', 'Mudah', 'Sedang'],
  ['Kapal Laut', 'Perahu', 'Kendaraan', 'Mudah', 'Tinggi'],
  ['Taksi', 'Ojek Online', 'Kendaraan', 'Mudah', 'Tinggi'],
  ['Truk', 'Pickup', 'Kendaraan', 'Sedang', 'Tinggi'],
  ['Kapal Selam', 'Kapal Pesiar', 'Kendaraan', 'Sedang', 'Rendah'],
  ['Ambulans', 'Pemadam Kebakaran', 'Kendaraan', 'Sedang', 'Sedang'],

  // Budaya Indonesia (12)
  ['Batik', 'Tenun', 'Budaya Indonesia', 'Sedang', 'Tinggi'],
  ['Wayang Kulit', 'Wayang Golek', 'Budaya Indonesia', 'Sulit', 'Tinggi'],
  ['Angklung', 'Gamelan', 'Budaya Indonesia', 'Sedang', 'Tinggi'],
  ['Candi Borobudur', 'Candi Prambanan', 'Budaya Indonesia', 'Sedang', 'Tinggi'],
  ['Reog Ponorogo', 'Barong', 'Budaya Indonesia', 'Sulit', 'Sedang'],
  ['Tari Saman', 'Tari Kecak', 'Budaya Indonesia', 'Sedang', 'Sedang'],
  ['Kebaya', 'Baju Kurung', 'Budaya Indonesia', 'Sulit', 'Tinggi'],
  ['Keris', 'Rencong', 'Budaya Indonesia', 'Sulit', 'Tinggi'],
  ['Ogoh-Ogoh', 'Ondel-Ondel', 'Budaya Indonesia', 'Sedang', 'Sedang'],
  ['Pantun', 'Puisi', 'Budaya Indonesia', 'Sedang', 'Tinggi'],
  ['Pencak Silat', 'Karate', 'Budaya Indonesia', 'Sedang', 'Sedang'],
  ['Pecel Lele', 'Angkringan', 'Budaya Indonesia', 'Sedang', 'Sedang'],
];

export const BUILTIN_WORD_PAIRS: WordPair[] = RAW_PAIRS.map(
  ([civilianWord, undercoverWord, category, difficulty, similarity], idx) => ({
    id: `w_${idx + 1}`,
    civilianWord,
    undercoverWord,
    category,
    difficulty,
    similarity,
    isCustom: false,
  }),
);

export function getAllWordPairs(customWords: WordPair[] = []): WordPair[] {
  return [...customWords, ...BUILTIN_WORD_PAIRS];
}

export function getWordCategoryCounts(customWords: WordPair[] = []): Record<string, number> {
  const counts: Record<string, number> = { Acak: 0 };
  const all = getAllWordPairs(customWords);
  counts.Acak = all.length;
  for (const cat of WORD_CATEGORIES) {
    if (cat === 'Acak') continue;
    counts[cat] = all.filter((w) => w.category === cat).length;
  }
  return counts;
}
