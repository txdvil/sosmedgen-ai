// Aturan tiap platform: dipakai untuk prompt AI dan untuk batas karakter di panel
const PLATFORMS = {
  youtube: {
    label: "YouTube",
    icon: "▶️",
    hosts: ["studio.youtube.com", "youtube.com"],
    fields: { title: true, caption: true, tags: true },
    titleMax: 100,
    captionMax: 5000,
    tagsMaxChars: 500,
    defaultHashtags: 3,
    defaultTags: 15,
    rules: `Platform: YouTube (video panjang/Shorts).
- title: maksimal 100 karakter (ideal 55-70), memuat kata kunci utama di awal, menarik diklik tapi tidak menipu.
- caption: deskripsi YouTube 150-300 kata. Paragraf pertama (2 kalimat) berisi hook + kata kunci utama. Lalu ringkasan isi video, bagian "Di video ini:" berupa poin-poin, ajakan subscribe/like/komentar. Jika user memberi link/info channel, sertakan. Letakkan hashtag di baris terakhir.
- tags: kata kunci SEO YouTube (frasa pencarian, campuran luas dan spesifik/long-tail), TANPA tanda #, total semua tag maksimal 480 karakter.
- hashtags: untuk baris akhir deskripsi.`
  },
  tiktok: {
    label: "TikTok",
    icon: "🎵",
    hosts: ["tiktok.com"],
    fields: { title: false, caption: true, tags: false },
    titleMax: 90,
    captionMax: 2200,
    defaultHashtags: 5,
    defaultTags: 0,
    rules: `Platform: TikTok.
- title: hook pendek maks 90 karakter (dipakai sebagai kalimat pembuka/judul foto).
- caption: 1-3 kalimat santai dan catchy, kalimat pertama berupa hook, boleh emoji secukupnya, ajak komentar. Jangan masukkan hashtag ke caption (hashtag terpisah).
- tags: kosongkan (array kosong).
- hashtags: campuran hashtag niche + 1-2 hashtag luas yang relevan.`
  },
  instagram: {
    label: "Instagram",
    icon: "📸",
    hosts: ["instagram.com"],
    fields: { title: false, caption: true, tags: false },
    titleMax: 100,
    captionMax: 2200,
    defaultHashtags: 5,
    defaultTags: 0,
    rules: `Platform: Instagram (Reels/Feed).
- title: hook singkat maks 100 karakter (untuk baris pertama).
- caption: baris pertama hook kuat, lalu 2-4 paragraf pendek bernilai (tips/ringkasan), emoji secukupnya, CTA (simpan/bagikan/komentar). Jangan masukkan hashtag ke caption.
- tags: kosongkan (array kosong).
- hashtags: relevan dan spesifik, hindari hashtag spam.`
  },
  facebook: {
    label: "Facebook Page",
    icon: "📘",
    hosts: ["facebook.com", "business.facebook.com"],
    fields: { title: true, caption: true, tags: true },
    titleMax: 255,
    captionMax: 5000,
    defaultHashtags: 3,
    defaultTags: 8,
    rules: `Platform: Facebook Page (postingan/video/Reels).
- title: judul video maks 100 karakter.
- caption: 2-4 paragraf pendek, gaya mengobrol, pertanyaan untuk memancing komentar, CTA follow page. Jangan masukkan hashtag ke caption.
- tags: kata kunci/topik video tanpa # (untuk kolom tag video jika ada).
- hashtags: sedikit saja dan relevan.`
  },
  threads: {
    label: "Threads",
    icon: "🧵",
    hosts: ["threads.net", "threads.com"],
    fields: { title: false, caption: true, tags: false },
    titleMax: 100,
    captionMax: 500,
    defaultHashtags: 1,
    defaultTags: 0,
    rules: `Platform: Threads.
- title: hook maks 100 karakter.
- caption: maksimal 450 karakter, gaya percakapan, opini/insight/pertanyaan yang memancing balasan. Jangan masukkan hashtag ke caption.
- tags: kosongkan.
- hashtags: Threads hanya mendukung 1 topik, jadi berikan tepat 1 hashtag.`
  },
  x: {
    label: "X (Twitter)",
    icon: "✖️",
    hosts: ["x.com", "twitter.com"],
    fields: { title: false, caption: true, tags: false },
    titleMax: 100,
    captionMax: 280,
    defaultHashtags: 2,
    defaultTags: 0,
    rules: `Platform: X (Twitter).
- title: hook maks 100 karakter.
- caption: SANGAT PENTING: panjang caption + spasi + semua hashtag TIDAK BOLEH lebih dari 270 karakter. Padat, tajam, memancing interaksi. Jangan masukkan hashtag ke caption.
- tags: kosongkan.
- hashtags: 1-2 saja.`
  },
  pinterest: {
    label: "Pinterest",
    icon: "📌",
    hosts: ["pinterest.com"],
    fields: { title: true, caption: true, tags: true },
    titleMax: 100,
    captionMax: 500,
    defaultHashtags: 0,
    defaultTags: 8,
    rules: `Platform: Pinterest (Pin/Idea Pin).
- title: maks 100 karakter, deskriptif dan kaya kata kunci (Pinterest = mesin pencari visual).
- caption: deskripsi pin maks 480 karakter, alami, mengandung kata kunci utama dan turunannya, ajakan klik/simpan.
- tags: topik/kata kunci pendek untuk "tagged topics" (maks 10), tanpa #.
- hashtags: kosongkan atau maksimal 2.`
  },
  postiz: {
    label: "Postiz (YT · FB · IG · Threads)",
    icon: "📮",
    hosts: [],
    multi: true,
    subs: ["youtube", "facebook", "instagram", "threads"],
    fields: { title: true, caption: true, tags: true },
    titleMax: 100,
    captionMax: 5000,
    defaultHashtags: 3,
    defaultTags: 3,
    rules: ""
  },
  general: {
    label: "Umum / Lainnya",
    icon: "🌐",
    hosts: [],
    fields: { title: true, caption: true, tags: true },
    titleMax: 100,
    captionMax: 2200,
    defaultHashtags: 5,
    defaultTags: 10,
    rules: `Platform: umum (media sosial apa saja).
- title: maks 100 karakter.
- caption: 2-3 paragraf pendek dengan hook dan CTA. Jangan masukkan hashtag ke caption.
- tags: kata kunci tanpa #.
- hashtags: relevan.`
  }
};

// Saluran Postiz -> aturan platform SosmedGen
const POSTIZ_KEYS = { youtube: "youtube", facebook: "facebook", instagram: "instagram", "instagram-standalone": "instagram", threads: "threads" };

function detectPlatform(url, postizHost = "") {
  if (!url) return "general";
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { return "general"; }
  if ((postizHost && host === postizHost.replace(/^www\./, "")) || /(^|\.)postiz\./i.test(host)) return "postiz";
  for (const [key, p] of Object.entries(PLATFORMS)) {
    if (p.hosts.some((h) => host === h || host.endsWith("." + h))) return key;
  }
  return "general";
}
