-- Dati sintetici per il collaudo. Mai in produzione.
insert into operators (id, name) values ('jona', 'Jona'), ('erodita', 'Erodita');
insert into services (id, name, category, duration_min, price_cents) values
  ('re-vol', 'Refill Volume', 'ext', 60, 4500), ('pa-oto', 'Prima applicazione One to One', 'ext', 90, 7000), ('micro', 'Microneedling', 'viso', 60, null);
insert into operator_services values ('jona', 're-vol'), ('jona', 'pa-oto'), ('jona', 'micro'), ('erodita', 're-vol'), ('erodita', 'pa-oto');
insert into availability (operator_id, day, start_min, end_min)
  select o, d::date, 540, 1140 from unnest(array['jona', 'erodita']) o, generate_series(date '2026-12-07', date '2027-01-30', interval '1 day') d where extract(dow from d) between 1 and 6;
insert into clients (phone, name, operator_id) values ('+393330000001', 'Chiara', 'jona'), ('+393330000003', 'Silvia', 'erodita');
