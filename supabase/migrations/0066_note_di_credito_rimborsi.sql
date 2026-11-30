-- Note di credito e rimborsi (Mattia, 30/11/2026).
-- Nota di credito = documento TD04 che storna in tutto o in parte una fattura gia' emessa: ha la sua numerazione (NDC00001…, prefisso chiesto da Mattia),
-- il suo XML per lo SDI e il suo PDF. Rimborso = i soldi che tornano al cliente sul metodo con cui ha pagato (Stripe, PayPal)
-- o che si registrano a mano (bonifico fatto dalla banca). Le due cose sono collegate ma indipendenti: si puo' stornare una
-- fattura non ancora pagata (nessun rimborso) e si puo' rimborsare senza nota di credito (da emettere dopo).

create table if not exists public.credit_notes (
  id             uuid primary key default gen_random_uuid(),
  number         text not null,
  issued_at      date not null default current_date,
  invoice_id     uuid references public.invoices(id) on delete set null,
  invoice_number text not null,          -- fattura stornata: numero e data restano scritti anche se la fattura sparisce
  invoice_date   date not null,
  user_id        uuid references public.profiles(id) on delete set null,
  email          text,
  billing        jsonb,
  lines          jsonb not null default '[]'::jsonb,   -- [{code, description, description_c, qty, unit_net, total_net}] importi positivi
  reason         text,                   -- motivo dello storno: entra nella Causale dell'XML e sul PDF
  subtotal_net   numeric(10,2) not null default 0,
  vat_rate       numeric(5,4) not null default 0.22,
  natura         text,
  vat_amount     numeric(10,2) not null default 0,
  amount_gross   numeric(10,2) not null default 0,
  currency       text not null default 'EUR',           -- valuta in cui il cliente aveva pagato (i dati restano in euro)
  order_numbers  text[],
  checkout_group text,
  token          uuid not null default gen_random_uuid(),
  xml_generated_at timestamptz,          -- da qui la nota non si modifica piu'
  sent_at        timestamptz,            -- inviata al cliente via email
  created_by     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz
);
-- la numerazione riparte ogni anno: il numero e' unico dentro l'anno, non in assoluto
create unique index if not exists credit_notes_number_year_idx on public.credit_notes (number, (extract(year from issued_at)));
create index if not exists credit_notes_invoice_idx on public.credit_notes(invoice_id);
create index if not exists credit_notes_group_idx on public.credit_notes(checkout_group);
create index if not exists credit_notes_user_idx on public.credit_notes(user_id);

create table if not exists public.refunds (
  id              uuid primary key default gen_random_uuid(),
  checkout_group  text,
  order_numbers   text[],
  invoice_id      uuid references public.invoices(id) on delete set null,
  credit_note_id  uuid references public.credit_notes(id) on delete set null,
  provider        text not null check (provider in ('stripe','paypal','manuale')),
  payment_ref     text,                  -- il pagamento rimborsato (PaymentIntent di Stripe, incasso di PayPal)
  refund_ref      text,                  -- il rimborso presso il fornitore (re_… di Stripe, id di PayPal)
  amount          numeric(10,2) not null check (amount > 0),   -- in euro, come nei nostri conti
  currency        text not null default 'EUR',                -- valuta in cui e' partito davvero
  amount_currency numeric(10,2),         -- importo in quella valuta (uguale ad amount se e' l'euro)
  status          text not null default 'in_corso' check (status in ('in_corso','eseguito','in_attesa','fallito')),
  error           text,
  reason          text,
  email           text,
  operator        text,
  notified_at     timestamptz,           -- email di avviso al cliente
  created_at      timestamptz not null default now(),
  done_at         timestamptz
);
create index if not exists refunds_group_idx on public.refunds(checkout_group);
create index if not exists refunds_invoice_idx on public.refunds(invoice_id);
create index if not exists refunds_note_idx on public.refunds(credit_note_id);
create index if not exists refunds_payment_idx on public.refunds(payment_ref);

alter table public.credit_notes enable row level security;
alter table public.refunds enable row level security;
drop policy if exists "credit_notes: staff all" on public.credit_notes;
create policy "credit_notes: staff all" on public.credit_notes for all using (public.is_staff()) with check (public.is_staff());
drop policy if exists "credit_notes: own read" on public.credit_notes;
create policy "credit_notes: own read" on public.credit_notes for select using (auth.uid() = user_id);
drop policy if exists "refunds: staff all" on public.refunds;
create policy "refunds: staff all" on public.refunds for all using (public.is_staff()) with check (public.is_staff());

-- Numero della prossima nota di credito: contatore dell'anno, come ordini, DDT e fatture (doc_counters)
create or replace function public.next_credit_note_number()
returns text language plpgsql security definer set search_path = public as $$
declare y int := extract(year from now())::int; n int;
begin
  -- solo lo staff (o il server con la chiave di servizio) puo' consumare un numero
  if not (public.is_staff() or coalesce(auth.role(), '') = 'service_role') then raise exception 'riservato allo staff'; end if;
  insert into public.doc_counters (kind, year, last) values ('credit_note', y, 1)
    on conflict (kind, year) do update set last = public.doc_counters.last + 1
    returning last into n;
  return 'NDC' || lpad(n::text, 5, '0');
end $$;
revoke execute on function public.next_credit_note_number() from anon, public;
grant execute on function public.next_credit_note_number() to authenticated, service_role;
