-- Fatture e DDT: il numero e' unico dentro l'anno, non in assoluto.
-- Il contatore (doc_counters, migrazione 0016) riparte da 1 ogni 1° gennaio e il numero non contiene l'anno (SPF00001,
-- SPD00001), ma invoices.number (0009) e ddts.number (0016) erano "unique" in assoluto: la prima fattura e il primo DDT
-- del 2027 avrebbero preso un numero gia' usato nel 2026 e l'inserimento sarebbe fallito.
-- Stessa regola delle note di credito (0066): unicita' su (numero, anno della data del documento).
-- Si puo' rieseguire: ogni passo controlla prima se e' gia' stato fatto.

-- 1) i nuovi indici, PRIMA di togliere i vecchi vincoli (il numero non resta mai senza protezione)
create unique index if not exists invoices_number_year_idx on public.invoices (number, (extract(year from issued_at)));
create unique index if not exists ddts_number_year_idx on public.ddts (number, (extract(year from issued_at)));

-- 2) via il vincolo di unicita' sul solo numero, qualunque nome abbia (di norma invoices_number_key e ddts_number_key)
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tab, c.conname
    from pg_constraint c
    where c.contype = 'u'
      and c.conrelid in ('public.invoices'::regclass, 'public.ddts'::regclass)
      and array_length(c.conkey, 1) = 1
      and (select a.attname from pg_attribute a where a.attrelid = c.conrelid and a.attnum = c.conkey[1]) = 'number'
  loop
    execute format('alter table %s drop constraint %I', r.tab, r.conname);
  end loop;
end $$;

-- 3) controllo: se resta un indice unico sul solo numero la migrazione si ferma con un errore, invece di lasciare il problema
do $$
declare resto text;
begin
  select string_agg(i.indexrelid::regclass::text, ', ') into resto
  from pg_index i
  where i.indrelid in ('public.invoices'::regclass, 'public.ddts'::regclass)
    and i.indisunique and i.indnatts = 1 and i.indkey[0] <> 0
    and (select a.attname from pg_attribute a where a.attrelid = i.indrelid and a.attnum = i.indkey[0]) = 'number';
  if resto is not null then
    raise exception 'Resta un indice unico sul solo numero: %. Va tolto a mano.', resto;
  end if;
end $$;
