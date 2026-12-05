#!/usr/bin/env bash
# Collaudo del database (Rev.02): schema, vincoli, concorrenza, idempotenza, migrazione.
# Uso: PGHOST=… PGPORT=… PGUSER=… bash db/test/collaudo.sh   — crea e distrugge un database "lashlab_test". Solo dati sintetici.
set -u
cd "$(dirname "$0")/.."
DB=lashlab_test; P="psql -v ON_ERROR_STOP=1 -q -tA"; Q() { $P -d $DB -c "$1" 2>&1; }
pass=0; fail=0
ok() { if [ "$2" == "$3" ]; then pass=$((pass+1)); echo "PASS | $1 | $2"; else fail=$((fail+1)); echo "FAIL | $1 | atteso: $3 | ottenuto: $2"; fi; }
$P -c "drop database if exists $DB" -c "create database $DB" >/dev/null
for f in migrations/001_init.sql migrations/002_functions.sql test/seed_sintetico.sql; do $P -d $DB -f $f >/dev/null || { echo "ERRORE nell'applicare $f"; exit 2; }; done
NOW="'2026-12-07 08:00'"
book() { echo "select book_appointment($1, 'collaudo', '$2', '$3', '$4', '$5', '$6', $NOW, ${7:-false})"; }

echo "== 1. Cinquanta richieste concorrenti sullo stesso orario =="
seq 1 50 | xargs -P 50 -I{} $P -d $DB -c "$(book null jona +3934700000{} 'Cliente {}' re-vol '2026-12-09 10:00')" > /tmp/c1.txt 2>&1
ok "richieste riuscite" "$(grep -c '"ok": true' /tmp/c1.txt)" 1
ok "richieste rifiutate per sovrapposizione" "$(grep -c '"code": "overlap"' /tmp/c1.txt)" 49
ok "appuntamenti salvati in quell'orario" "$(Q "select count(*) from appointments where lower(during) = '2026-12-09 10:00'")" 1
ok "clienti nuove rimaste dopo i 49 rifiuti (solo quella riuscita)" "$(Q "select count(*) from clients where phone like '+39347%'")" 1
ok "messaggi in uscita creati" "$(Q "select count(*) from outbox")" 1

echo "== 2. Cinquanta richieste concorrenti su orari distinti =="
i=0; : > /tmp/c2.sql
for d in 10 11 14 15 16; do for h in 09 10 11 14 15; do for o in jona erodita; do i=$((i+1)); echo "$(book null $o +39348000$(printf %04d $i) "Distinta $i" re-vol "2026-12-$d $h:00")" >> /tmp/c2.sql; done; done; done
cat /tmp/c2.sql | xargs -P 50 -d '\n' -I{} $P -d $DB -c "{}" > /tmp/c2.txt 2>&1
ok "richieste inviate" "$(wc -l < /tmp/c2.sql | tr -d ' ')" 50
ok "richieste riuscite" "$(grep -c '"ok": true' /tmp/c2.txt)" 50
ok "appuntamenti salvati (nessuna modifica persa)" "$(Q "select count(*) from appointments a join clients c on c.id = a.client_id where c.phone like '+39348%'")" 50

echo "== 3. Stessa chiave di idempotenza, venti invii concorrenti =="
seq 1 20 | xargs -P 20 -I{} $P -d $DB -c "$(book "'chiave-prova-0001'" jona +393330000001 '' re-vol '2026-12-17 10:00')" > /tmp/c3.txt 2>&1
ok "appuntamenti creati" "$(Q "select count(*) from appointments where lower(during) = '2026-12-17 10:00'")" 1
ok "risposte con lo stesso identificativo" "$(grep -o '"id": "[0-9a-f-]*"' /tmp/c3.txt | sort -u | wc -l | tr -d ' ')" 1
ok "risposte ricevute" "$(grep -c '"ok": true' /tmp/c3.txt)" 20
ok "risposte marcate come ripetizione" "$(grep -c '"replayed": true' /tmp/c3.txt)" 19

echo "== 7-10. Validazioni =="
ok "numero non E.164 rifiutato dalla funzione" "$(Q "$(book null jona 3331234567 X re-vol '2026-12-18 10:00')" | grep -o '"code": "[a-z]*"')" '"code": "phone"'
ok "numero non E.164 rifiutato dal vincolo, anche scrivendo direttamente" "$(Q "insert into clients (phone, name, operator_id) values ('333 123', 'X', 'jona')" | grep -c 'violates check constraint')" 1
ok "stesso numero due volte: vincolo di unicità" "$(Q "insert into clients (phone, name, operator_id) values ('+393330000001', 'Doppia', 'jona')" | grep -c 'duplicate key')" 1
ok "data inesistente (99 dicembre)" "$(Q "$(book null jona +393330000001 '' re-vol '2026-12-99 10:00')" | grep -c 'out of range')" 1
ok "data inesistente (30 febbraio)" "$(Q "$(book null jona +393330000001 '' re-vol '2027-02-30 10:00')" | grep -c 'out of range')" 1
ok "orario passato" "$(Q "$(book null jona +393330000001 '' re-vol '2026-12-07 07:00')" | grep -o '"code": "[a-z]*"')" '"code": "past"'
ok "oltre l'orizzonte di 60 giorni" "$(Q "$(book null jona +393330000001 '' re-vol '2027-03-01 10:00')" | grep -o '"code": "[a-z]*"')" '"code": "horizon"'
ok "operatrice non abilitata (funzione)" "$(Q "$(book null erodita +393330000003 '' micro '2026-12-18 10:00')" | grep -o '"code": "[a-z]*"')" '"code": "service"'
ok "operatrice non abilitata (vincolo, scrittura diretta)" "$(Q "insert into appointments (operator_id, client_id, service_id, during, created_by) select 'erodita', id, 'micro', tsrange('2026-12-18 10:00', '2026-12-18 11:00'), 'x' from clients limit 1" | grep -c 'violates foreign key')" 1
ok "cliente di un'altra operatrice" "$(Q "$(book null jona +393330000003 '' re-vol '2026-12-18 10:00')" | grep -o '"code": "[a-z]*"')" '"code": "owner"'
ok "fuori orario senza eccezione (domenica)" "$(Q "$(book null jona +393330000001 '' re-vol '2026-12-13 10:00')" | grep -o '"code": "[a-z]*"')" '"code": "outside"'
ok "fuori orario con eccezione esplicita: riuscita e marcata" "$(Q "$(book null jona +393330000001 '' re-vol '2026-12-13 10:00' true)" | grep -o '"outside": [a-z]*')" '"outside": true'
Q "insert into blocks (operator_id, during) values ('jona', tsrange('2026-12-18 15:00', '2026-12-18 15:30'))" >/dev/null
ok "orario bloccato" "$(Q "$(book null jona +393330000001 '' re-vol '2026-12-18 14:30')" | grep -o '"code": "[a-z]*"')" '"code": "blocked"'
ok "il blocco non si scavalca con l'eccezione del fuori orario" "$(Q "$(book null jona +393330000001 '' re-vol '2026-12-18 14:30' true)" | grep -o '"code": "[a-z]*"')" '"code": "blocked"'
ok "sovrapposizione scrivendo direttamente nella tabella: fermata dal vincolo" "$(Q "insert into appointments (operator_id, client_id, service_id, during, created_by) select 'jona', id, 're-vol', tsrange('2026-12-09 10:30', '2026-12-09 11:30'), 'x' from clients where phone = '+393330000001'" | grep -c 'appointments_no_overlap')" 1
before="$(Q "select (select count(*) from clients) || '/' || (select count(*) from outbox) || '/' || (select count(*) from audit_log)")"
Q "$(book null jona +393499999999 'Non Deve Restare' re-vol '2026-12-09 10:00')" >/dev/null
ok "una prenotazione rifiutata non lascia cliente, messaggio o registro" "$(Q "select (select count(*) from clients) || '/' || (select count(*) from outbox) || '/' || (select count(*) from audit_log)")" "$before"

echo "== 10-11. Stati e conflitti tra dispositivi =="
ID="$(Q "select id from appointments where lower(during) = '2026-12-17 10:00'")"
ok "spostamento con versione superata: conflitto" "$(Q "select move_appointment('telefono-A', '$ID', 99, '2026-12-17 15:00', $NOW)" | grep -o '"code": "[a-z]*"')" '"code": "conflict"'
ok "spostamento con versione corretta" "$(Q "select move_appointment('telefono-A', '$ID', 1, '2026-12-17 15:00', $NOW)" | grep -o '"ok": [a-z]*')" '"ok": true'
ok "secondo dispositivo con la versione vecchia: conflitto, nessuna sovrascrittura" "$(Q "select move_appointment('telefono-B', '$ID', 1, '2026-12-17 16:00', $NOW)" | grep -o '"code": "[a-z]*"')" '"code": "conflict"'
ok "l'appuntamento è rimasto dove l'ha messo il primo dispositivo" "$(Q "select lower(during) from appointments where id = '$ID'")" "2026-12-17 15:00:00"
ok "spostamento sopra un altro appuntamento" "$(Q "select move_appointment('telefono-A', '$ID', 2, '2026-12-09 10:30', $NOW)" | grep -o '"code": "[a-z]*"')" '"code": "overlap"'
ok "annullamento" "$(Q "select cancel_appointment('telefono-A', '$ID', 2)" | grep -o '"ok": [a-z]*')" '"ok": true'
ok "annullamento ripetuto" "$(Q "select cancel_appointment('telefono-A', '$ID', 3)" | grep -o '"code": "[a-z]*"')" '"code": "state"'
ok "spostamento di un annullato" "$(Q "select move_appointment('telefono-A', '$ID', 3, '2026-12-17 16:00', $NOW)" | grep -o '"code": "[a-z]*"')" '"code": "gone"'
ok "ritorno ad attivo scrivendo direttamente: fermato dalla regola del database" "$(Q "update appointments set status = 'booked' where id = '$ID'" | grep -c 'transizione non ammessa')" 1
ok "ogni operazione riuscita ha il suo messaggio in uscita (prenotato, spostato, annullato)" "$(Q "select string_agg(body, ',' order by id) from outbox where appointment_id = '$ID'")" "appointment_booked,appointment_moved,appointment_cancelled"
ok "registro delle operazioni sullo stesso appuntamento" "$(Q "select string_agg(action || ':' || actor, ',' order by id) from audit_log where entity_id = '$ID'")" "book:collaudo,move:telefono-A,cancel:telefono-A"

echo "== 6. Migrazione con conservazione dei record =="
before="$(Q "select (select count(*) from clients) || '/' || (select count(*) from appointments) || '/' || (select count(*) from outbox) || '/' || (select md5(string_agg(id::text || phone || name, '' order by id)) from clients)")"
$P -d $DB -f migrations/003_marketing_consent.sql >/dev/null
ok "record identici dopo la migrazione 003 (conteggi e impronta delle anagrafiche)" "$(Q "select (select count(*) from clients) || '/' || (select count(*) from appointments) || '/' || (select count(*) from outbox) || '/' || (select md5(string_agg(id::text || phone || name, '' order by id)) from clients)")" "$before"
ok "nuova colonna presente con valore predefinito" "$(Q "select count(*) filter (where marketing_consent = false) = count(*) from clients")" t
ok "versione dello schema" "$(Q "select max(version) from schema_migrations")" 3

echo; echo "$pass superati, $fail falliti"
$P -c "drop database $DB" >/dev/null
[ $fail -eq 0 ]
