# LashLab – Villanuova sul Clisi

Sito statico a più pagine. `python3 build.py` rigenera `public/` (serve Pillow).

- `build.py` – contenuti, pagine, dati strutturati, sitemap, immagini WebP
- `src/` – foglio di stile e script
- `sorgenti/` – foto e logo originali
- `public/` – sito pubblicato da Vercel

In `build.py`: `BASE` è l'indirizzo canonico, `INDEXABLE` va messo a `True` solo sul dominio definitivo.
