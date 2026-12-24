# NEON CLASH

Game fighting 2D pixel art berbasis web (`480x270`, 16:9) menggunakan HTML5 Canvas, CSS3, dan JavaScript ES Modules tanpa library eksternal.

## Using
https://airizzqi.github.io/neon-clash/

## Fitur
- **4 Karakter Pixel Art Prosedural:** KAZE (Cyber-Ronin), VOLT (Street Brawler), SORA (Shadow Striker), TITAN-X (Heavy Mecha)
- **4 Arena Gelap Beranimasi:** Dojo Gerhana, Gang Kota Neon, Kuil Magma, Atap Badai
- **Sistem Serangan Universal & Unik:**
  - `A / D` — Gerak kiri / kanan (tahan mundur untuk tangkis)
  - `W` — Lompat, `S` — Jongkok
  - `Shift` — Dash maju/mundur
  - `J` — Tinju / tebasan cepat (berdiri, `S+J` jongkok, udara) & Throw Break saat ditangkap
  - `K` — Tendang (berdiri, `S+K` sapuan bawah, udara)
  - `U` — Serangan Khas / Senjata
  - `I` atau `J+K` — Unblockable (Guard Break)
  - `O` atau `G` — Grab / Banting
  - `L` — Jurus Spesial (saat energi 100%)
- **3 Tingkat Kesulitan AI:** Mudah, Sedang, Susah
- **Dukungan Desktop & Mobile:** tombol sentuh (*virtual D-pad* + tombol aksi) muncul otomatis di perangkat sentuh atau lewat tombol `SENTUH`
- **Audio Retro Web Audio API** + tombol Mute (`M`)
- **Mode Debug Hitbox** (`H` atau tombol `DBG`)

## Menjalankan Secara Lokal
ES Modules membutuhkan local server (bukan membuka `index.html` lewat `file://`):

```bash
python -m http.server 8000
```

Lalu buka `http://localhost:8000`.
