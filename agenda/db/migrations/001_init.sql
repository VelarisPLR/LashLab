-- LashLab Agenda — schema iniziale (Rev.02, bozza per il collaudo). PostgreSQL 15 o successivo.
-- Orari: "timestamp" senza fuso = ora locale del centro (Europe/Rome), come nel motore attuale.
begin;
create extension if not exists btree_gist;

create table schema_migrations (version int primary key, name text not null, applied_at timestamptz not null default now());

-- ---------- dati operativi ----------
create table operators (
  id text primary key check (id ~ '^[a-z0-9_-]{1,32}$'),
  name text not null check (length(btrim(name)) between 1 and 60),
  active boolean not null default true);

create table services (
  id text primary key check (id ~ '^[a-z0-9_-]{1,32}$'),
  name text not null, category text not null,
  duration_min int not null check (duration_min between 5 and 600 and duration_min % 5 = 0),
  price_cents int check (price_cents >= 0),
  active boolean not null default true);

-- quali trattamenti svolge ciascuna operatrice
create table operator_services (
  operator_id text not null references operators, service_id text not null references services,
  primary key (operator_id, service_id));

create table clients (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique check (phone ~ '^\+[1-9][0-9]{6,14}$'),          -- E.164: una sola anagrafica per numero
  name text not null check (length(btrim(name)) between 1 and 80),
  operator_id text not null references operators,                              -- titolare della cliente
  storica boolean not null default false,
  flex int not null default 3 check (flex between 1 and 5),
  no_show int not null default 0 check (no_show >= 0),
  am_count int not null default 0, pm_count int not null default 0,
  usual_service text references services,
  version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table availability (
  operator_id text not null references operators, day date not null,
  start_min int not null check (start_min between 0 and 1439), end_min int not null check (end_min between 1 and 1440),
  check (end_min > start_min), primary key (operator_id, day, start_min));

create table blocks (
  id uuid primary key default gen_random_uuid(),
  operator_id text not null references operators,
  during tsrange not null check (not isempty(during)),
  created_at timestamptz not null default now(),
  exclude using gist (operator_id with =, during with &&));

create table appointments (
  id uuid primary key default gen_random_uuid(),
  operator_id text not null, client_id uuid not null references clients, service_id text not null,
  during tsrange not null check (not isempty(during)),
  status text not null default 'booked' check (status in ('booked', 'confirmed', 'move', 'cancelled', 'noshow')),
  reminded boolean not null default false, reminded_same_day boolean not null default false,
  outside_hours boolean not null default false,                                -- eccezione esplicita, tracciata
  version int not null default 1,
  created_by text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  -- l'operatrice deve essere abilitata a quel trattamento
  foreign key (operator_id, service_id) references operator_services (operator_id, service_id),
  -- due appuntamenti attivi della stessa operatrice non possono sovrapporsi: lo garantisce il database
  constraint appointments_no_overlap exclude using gist (operator_id with =, during with &&) where (status in ('booked', 'confirmed', 'move')));
create index appointments_by_day on appointments (operator_id, lower(during));
create index appointments_by_client on appointments (client_id);

create table requests (
  id uuid primary key default gen_random_uuid(),
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'), name text not null,
  service_id text not null references services, pref jsonb not null default '{}',
  status text not null default 'open' check (status in ('open', 'taken', 'closed')),
  operator_id text references operators, guest boolean not null default false,
  version int not null default 1, created_at timestamptz not null default now());

create table notices (
  id uuid primary key default gen_random_uuid(), operator_id text not null references operators,
  body text not null, created_at timestamptz not null default now());

-- ---------- conversazioni (separate dai dati operativi) ----------
create schema chat;
create table chat.conversations (
  phone text primary key check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  step text not null default 'idle', data jsonb not null default '{}', fails int not null default 0, muted boolean not null default false,
  version int not null default 1, updated_at timestamptz not null default now());
create table chat.messages (
  id bigint generated always as identity primary key, phone text not null, who text not null check (who in ('cli', 'bot', 'op')),
  body text not null, created_at timestamptz not null default now());
create index messages_by_phone on chat.messages (phone, id);

-- Messaggi in uscita: scritti nella stessa transazione dell'operazione che li genera, consegnati dopo.
create table outbox (
  id bigint generated always as identity primary key,
  channel text not null check (channel in ('whatsapp', 'push')), recipient text not null, body text not null,
  appointment_id uuid references appointments,
  created_at timestamptz not null default now(), sent_at timestamptz, attempts int not null default 0, last_error text);
create index outbox_pending on outbox (id) where sent_at is null;

-- ---------- accessi (separati) ----------
create schema auth;
create table auth.access_codes (
  role text primary key,                                                        -- 'admin' oppure l'id dell'operatrice
  salt text not null, hash text not null, updated_at timestamptz not null default now());

-- ---------- idempotenza e registro delle operazioni ----------
create table idempotency_keys (
  key text primary key check (length(key) between 8 and 100),
  action text not null, result jsonb, created_at timestamptz not null default now());

create table audit_log (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  actor text not null, action text not null, entity text not null, entity_id text,
  detail jsonb not null default '{}');

-- ---------- regole applicate dal database ----------
-- Ogni modifica aumenta la versione del record: serve a rilevare i conflitti tra dispositivi.
create function bump_version() returns trigger language plpgsql as $$
begin new.version := old.version + 1; new.updated_at := now(); return new; end $$;
create trigger appointments_version before update on appointments for each row execute function bump_version();
create trigger clients_version before update on clients for each row execute function bump_version();

-- Transizioni di stato ammesse. Un appuntamento annullato o mancato non torna attivo.
create function check_appointment_transition() returns trigger language plpgsql as $$
begin
  if new.status = old.status then return new; end if;
  if old.status in ('cancelled', 'noshow') then raise exception 'transizione non ammessa: % -> %', old.status, new.status using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger appointments_transition before update of status on appointments for each row execute function check_appointment_transition();

insert into schema_migrations (version, name) values (1, 'init');
commit;
