# Storage Adapter

Il motore gestionale (`lib/core.js`, `lib/bot.js`) non conosce l'archivio. Tutta la persistenza passa da `lib/store.js`,
che a sua volta usa un *adapter* con questa interfaccia minima. Per passare a PostgreSQL si scrive un nuovo adapter
(o si sostituisce `store.js` con le operazioni atomiche di `db/`), senza toccare il motore.

| Metodo | Contratto |
| --- | --- |
| `read(path)` | Restituisce `{ raw, etag }` con l'ultima versione scritta (mai una copia in cache), oppure `null` se non esiste. Errore → eccezione. |
| `write(path, raw, { ifMatch })` | Scrive solo se la versione attuale è `ifMatch`. Restituisce il nuovo etag. Versione diversa → `ConflictError`. |
| `write(path, raw, { create: true })` | Scrive solo se il percorso non esiste. Esiste già → `ConflictError`. |
| `write(path, raw, { overwrite: true })` | Scrittura incondizionata: ammessa solo per le copie di sicurezza, mai per l'archivio operativo. |
| `list(prefix)` | Elenco `{ path, size }` dei percorsi con quel prefisso. |
| `remove(paths)` | Elimina i percorsi indicati. |

`test/adapter-conformance.mjs` verifica questo contratto ed è riutilizzabile con qualsiasi adapter.
