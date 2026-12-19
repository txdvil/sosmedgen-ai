# SosmedGen AI

Chrome extension (Manifest V3) untuk membuat **judul, caption/deskripsi, hashtag, dan tag** dengan AI, lalu **mengisinya otomatis** ke halaman upload media sosial.

Platform: YouTube Studio · TikTok · Instagram · Facebook Page · Threads · X (Twitter) · Pinterest · mode Umum.
Provider AI: Google Gemini · OpenAI · Anthropic Claude · OpenRouter.

## Cara pasang
1. Download repo ini (Code → Download ZIP) lalu ekstrak, atau `git clone`.
2. Buka `chrome://extensions` → nyalakan **Developer mode**.
3. Klik **Load unpacked** → pilih folder repo (yang berisi `manifest.json`).
4. Pin ikon **SosmedGen AI** dari menu 🧩.
5. Di halaman Pengaturan: pilih provider, isi API key → **Simpan** → **Tes koneksi**.

API key: [Gemini](https://aistudio.google.com/apikey) (ada kuota gratis) · [OpenAI](https://platform.openai.com/api-keys) · [Claude](https://console.anthropic.com/settings/keys) · [OpenRouter](https://openrouter.ai/keys).
Jika error "model tidak ditemukan": Pengaturan → **Muat daftar model** → pilih model yang tersedia.

## Cara pakai
1. Buka halaman upload/posting, pilih video sampai form judul/caption muncul.
2. Klik ikon ekstensi (atau `Alt+Shift+G`) → panel samping terbuka, platform terdeteksi otomatis.
3. Ketik kata kunci → **✨ Generate**.
4. Edit bila perlu → **⚡ Isi Otomatis**.
5. Kolom gagal terisi? Klik **📍 Pilih kolom** lalu klik kolom tujuan di halaman, atau **📋 Salin**.

## Fitur
- Aturan panjang per platform (X 280, Threads 500 + 1 topik, tag YouTube ≤500 karakter, dll.) + penghitung karakter
- 3 judul alternatif, generate ulang dengan variasi lain
- Bahasa & gaya tulisan, jumlah hashtag (maks 30) / tag (maks 40) tersimpan per platform
- Profil konten: nama channel/website, CTA default, aturan tambahan untuk AI
- Klik kanan teks terpilih → "Generate dengan SosmedGen AI"
- Riwayat 30 hasil terakhir
- **YouTube Shopping**: di dialog *Tag products* YouTube Studio muncul bar "💰 Urutkan komisi" (% tertinggi / Rp tertinggi = harga × %, sembunyikan stok habis, muat semua hasil). Pilihan tersimpan dan otomatis diterapkan di pencarian berikutnya. Jika bar tidak muncul, klik "💰 Urutkan komisi tertinggi (Tag products)" di panel samping.
- **📮 Mode Postiz** (YouTube, Facebook Page, Instagram, Threads): isi alamat Postiz di Pengaturan → bagian 4. Di jendela *Create Post* Postiz, pilih channel, lalu **✨ Generate** membuat judul/caption/hashtag terpisah untuk tiap channel (bisa diedit per tab), dan **⚡ Isi semua channel di Postiz** mengisi editor tiap channel (mode "Edit content" per channel), judul YouTube, dan tag YouTube (maks 3, batas dari Postiz). **➕ Tambah ke caption** link Shopee masuk ke semua channel sekaligus.
- **🛒 Link Shopee affiliate**: ambil produk dari plugin WordPress *Shopee Auto Affiliate Linker* (bisa beberapa situs), produk yang cocok dengan kata kunci/judul otomatis muncul dan dicentang, lalu **Salin terpilih** atau **Tambah ke caption** dengan format `🛒 Cek harga {nama} di Shopee: {link} #afiliasi #shopee` (format bisa diubah di Pengaturan). Hubungkan lewat Pengaturan → bagian 3 dengan kode dari WordPress: Shopee Linker → Cari Komisi → Salin kode.
- **🔍 Cek kolom**: menampilkan kolom judul/caption/tag yang dikenali di halaman (hasil otomatis disalin, berguna untuk lapor selector yang gagal)

## Struktur file
| File | Fungsi |
|---|---|
| `manifest.json` | Konfigurasi ekstensi & izin |
| `background.js` | Service worker: buka panel samping, menu klik kanan |
| `sidepanel.html/js` | UI utama generate & isi otomatis |
| `options.html/js` | Pengaturan provider, API key, profil |
| `ai.js` | Pemanggil API AI + prompt |
| `platforms.js` | Aturan & deteksi tiap platform |
| `content.js` | Disuntikkan ke halaman: pengisi kolom per platform (selector di `SEL`), diagnosa, mode pilih kolom |
| `shopee.js` | Ambil produk dari Shopee Linker WordPress, pencocokan produk, format kalimat link |
| `yt-shopping.js` | Otomatis aktif di studio.youtube.com: urutkan produk di dialog Tag products berdasarkan komisi |

## Catatan
- Tampilan situs media sosial sering berubah; jika isi otomatis gagal, perbarui selector di `content.js` (objek `SEL`). Mode 📍 Pilih kolom tetap bisa dipakai.
- YouTube: kolom Tag ada di bawah "Tampilkan lainnya" (dibuka otomatis jika bisa).
- API key hanya tersimpan di `chrome.storage.local` browser ini dan dikirim langsung ke provider AI.

## Changelog
- **1.4.0** — Mode Postiz: generate per channel (YouTube, FB Page, Instagram, Threads) dan isi semua channel di Create Post dengan satu klik
- **1.3.0** — Link Shopee affiliate dari plugin Shopee Auto Affiliate Linker: produk terkait dicocokkan otomatis, salin atau tambah ke caption dengan format yang bisa diatur
- **1.2.0** — Provider baru **Classai Router (Claude)**: pakai API key dan model dari Classai (format Claude/Anthropic Messages), Base URL bisa diganti untuk router lain yang kompatibel (izin akses diminta sekali); daftar model bisa dimuat dari router
- **1.1.1** — Deteksi Tag products menembus shadow DOM dan tidak lagi bergantung pada elemen dialog; tombol cadangan "💰 Urutkan komisi tertinggi" di panel samping (memberi laporan bila gagal); perbaikan produk stok habis yang tersembunyi
- **1.1.0** — Urutkan komisi tertinggi di dialog Tag products YouTube; tombol 🔍 Cek kolom; selector dipusatkan di `SEL`; tag YouTube otomatis diisi satu per satu jika gabungan koma gagal
- **1.0.2** — Batas jumlah tag/hashtag, batas token jawaban dinaikkan, pesan error lebih jelas
- **1.0.1** — Otomatis ulang tanpa `temperature` untuk model yang tidak mendukung
- **1.0.0** — Rilis awal
