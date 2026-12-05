-- Operazioni atomiche: ogni funzione è una sola transazione. O riesce tutta (appuntamento, messaggio in uscita,
-- registro) o non lascia traccia. p_now è l'ora locale del centro, passata dal server.
begin;

create function fail(p_code text, p_error text) returns jsonb language sql immutable as $$ select jsonb_build_object('ok', false, 'code', p_code, 'error', p_error) $$;

create function book_appointment(
  p_key text, p_actor text, p_operator text, p_phone text, p_name text, p_service text,
  p_start timestamp, p_now timestamp, p_allow_outside boolean default false, p_horizon_days int default 60
) returns jsonb language plpgsql as $$
declare
  v_dur int; v_end timestamp; v_client clients%rowtype; v_appt appointments%rowtype; v_res jsonb; v_out boolean; v_prev jsonb; v_rows int;
begin
  -- idempotenza: la stessa chiave non esegue due volte; chi arriva secondo riceve il primo esito
  if p_key is not null then
    insert into idempotency_keys (key, action) values (p_key, 'book') on conflict (key) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then select result into v_prev from idempotency_keys where key = p_key; return coalesce(v_prev, fail('in_progress', 'Operazione già in corso')) || jsonb_build_object('replayed', true); end if;
  end if;
  begin
    select duration_min into v_dur from services where id = p_service and active;
    if v_dur is null or not exists (select 1 from operator_services where operator_id = p_operator and service_id = p_service) then v_res := fail('service', 'Trattamento non valido per questa operatrice');
    elsif p_phone !~ '^\+[1-9][0-9]{6,14}$' then v_res := fail('phone', 'Numero di telefono non valido');
    elsif p_start is null or extract(second from p_start) <> 0 or extract(minute from p_start)::int % 5 <> 0 then v_res := fail('invalid', 'Giorno o orario non valido');
    elsif p_start < p_now then v_res := fail('past', 'L’orario scelto è già passato');
    elsif p_start::date > p_now::date + (p_horizon_days - 1) then v_res := fail('horizon', 'Oltre l’orizzonte dell’agenda');
    elsif (p_start + make_interval(mins => v_dur))::date <> p_start::date and (p_start + make_interval(mins => v_dur))::time <> '00:00' then v_res := fail('invalid', 'Giorno o orario non valido');
    else
      v_end := p_start + make_interval(mins => v_dur);
      -- una sola operazione alla volta per operatrice e giorno: evita gare tra appuntamenti e blocchi
      perform pg_advisory_xact_lock(hashtext(p_operator || '|' || p_start::date::text));
      v_out := not exists (select 1 from availability a where a.operator_id = p_operator and a.day = p_start::date
                           and (extract(epoch from p_start::time) / 60)::int >= a.start_min and (extract(epoch from p_start::time) / 60)::int + v_dur <= a.end_min);
      if exists (select 1 from blocks b where b.operator_id = p_operator and b.during && tsrange(p_start, v_end)) then v_res := fail('blocked', 'Orario bloccato dall’operatrice');
      elsif v_out and not p_allow_outside then v_res := fail('outside', 'È fuori dall’orario di servizio');
      else
        select * into v_client from clients where phone = p_phone;
        if found and v_client.operator_id <> p_operator then v_res := fail('owner', 'Cliente seguita da un’altra operatrice');
        elsif not found and coalesce(btrim(p_name), '') = '' then v_res := fail('name', 'Per una cliente nuova servono nome e telefono');
        else
          if not found then insert into clients (phone, name, operator_id) values (p_phone, btrim(p_name), p_operator) returning * into v_client; end if;
          insert into appointments (operator_id, client_id, service_id, during, outside_hours, created_by)
            values (p_operator, v_client.id, p_service, tsrange(p_start, v_end), v_out, p_actor) returning * into v_appt;
          -- messaggio alla cliente e registro: nella stessa transazione dell'appuntamento
          insert into outbox (channel, recipient, body, appointment_id) values ('whatsapp', p_phone, 'appointment_booked', v_appt.id);
          insert into audit_log (actor, action, entity, entity_id, detail) values (p_actor, 'book', 'appointment', v_appt.id::text,
            jsonb_build_object('operator', p_operator, 'service', p_service, 'start', p_start, 'outside_hours', v_out));
          v_res := jsonb_build_object('ok', true, 'id', v_appt.id, 'version', v_appt.version, 'outside', v_out);
        end if;
      end if;
    end if;
  exception when exclusion_violation then
    -- il vincolo del database ha fermato una sovrapposizione: tutto ciò che il blocco aveva scritto è annullato
    v_res := fail('overlap', 'In quell’orario c’è già un appuntamento');
  end;
  if p_key is not null then update idempotency_keys set result = v_res where key = p_key; end if;
  return v_res;
end $$;

-- Spostamento con controllo della versione: se il record è cambiato nel frattempo, si segnala il conflitto.
create function move_appointment(p_actor text, p_id uuid, p_expected_version int, p_start timestamp, p_now timestamp, p_allow_outside boolean default false)
returns jsonb language plpgsql as $$
declare v appointments%rowtype; v_dur interval; v_end timestamp; v_out boolean; v_phone text;
begin
  select * into v from appointments where id = p_id for update;
  if not found then return fail('gone', 'Appuntamento non trovato'); end if;
  if v.status in ('cancelled', 'noshow') then return fail('gone', 'Appuntamento non più attivo'); end if;
  if v.version <> p_expected_version then return fail('conflict', 'L’appuntamento è stato modificato da un altro dispositivo') || jsonb_build_object('version', v.version); end if;
  if p_start < p_now then return fail('past', 'L’orario scelto è già passato'); end if;
  v_dur := upper(v.during) - lower(v.during); v_end := p_start + v_dur;
  perform pg_advisory_xact_lock(hashtext(v.operator_id || '|' || p_start::date::text));
  if exists (select 1 from blocks b where b.operator_id = v.operator_id and b.during && tsrange(p_start, v_end)) then return fail('blocked', 'Orario bloccato dall’operatrice'); end if;
  v_out := not exists (select 1 from availability a where a.operator_id = v.operator_id and a.day = p_start::date
                       and (extract(epoch from p_start::time) / 60)::int >= a.start_min and (extract(epoch from v_end::time) / 60)::int <= a.end_min and v_end::date = p_start::date);
  if v_out and not p_allow_outside then return fail('outside', 'È fuori dall’orario di servizio'); end if;
  begin
    update appointments set during = tsrange(p_start, v_end), status = 'booked', reminded = false, reminded_same_day = false, outside_hours = v_out where id = p_id returning * into v;
  exception when exclusion_violation then return fail('overlap', 'In quell’orario c’è già un appuntamento');
  end;
  select phone into v_phone from clients where id = v.client_id;
  insert into outbox (channel, recipient, body, appointment_id) values ('whatsapp', v_phone, 'appointment_moved', v.id);
  insert into audit_log (actor, action, entity, entity_id, detail) values (p_actor, 'move', 'appointment', v.id::text, jsonb_build_object('start', p_start, 'outside_hours', v_out));
  return jsonb_build_object('ok', true, 'id', v.id, 'version', v.version);
end $$;

create function cancel_appointment(p_actor text, p_id uuid, p_expected_version int) returns jsonb language plpgsql as $$
declare v appointments%rowtype; v_phone text;
begin
  select * into v from appointments where id = p_id for update;
  if not found then return fail('gone', 'Appuntamento non trovato'); end if;
  if v.status in ('cancelled', 'noshow') then return fail('state', 'Appuntamento già annullato o segnato come mancato'); end if;
  if v.version <> p_expected_version then return fail('conflict', 'L’appuntamento è stato modificato da un altro dispositivo') || jsonb_build_object('version', v.version); end if;
  update appointments set status = 'cancelled' where id = p_id returning * into v;
  select phone into v_phone from clients where id = v.client_id;
  insert into outbox (channel, recipient, body, appointment_id) values ('whatsapp', v_phone, 'appointment_cancelled', v.id);
  insert into audit_log (actor, action, entity, entity_id) values (p_actor, 'cancel', 'appointment', v.id::text);
  return jsonb_build_object('ok', true, 'id', v.id, 'version', v.version);
end $$;

insert into schema_migrations (version, name) values (2, 'functions');
commit;
