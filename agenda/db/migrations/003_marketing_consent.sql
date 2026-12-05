-- Esempio di migrazione non distruttiva: aggiunge un dato senza toccare i record esistenti.
begin;
alter table clients add column marketing_consent boolean not null default false;
alter table clients add column marketing_consent_at timestamptz;
insert into schema_migrations (version, name) values (3, 'marketing_consent');
commit;
