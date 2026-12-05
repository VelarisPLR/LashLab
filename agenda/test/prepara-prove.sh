#!/usr/bin/env bash
# Mette l'archivio simulato al posto di @vercel/blob in una copia LOCALE (node_modules è escluso dal repository).
# Da non eseguire dove è installata la dipendenza reale.
set -e; cd "$(dirname "$0")/.."
if [ -f node_modules/@vercel/blob/dist/index.js ]; then echo "Trovata la dipendenza reale: non la sostituisco."; exit 1; fi
mkdir -p node_modules/@vercel/blob && cp test/fake-blob/index.js test/fake-blob/package.json node_modules/@vercel/blob/ && echo "Archivio simulato pronto."
