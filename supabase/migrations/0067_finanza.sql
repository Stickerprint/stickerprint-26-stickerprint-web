-- Finanza (30/11/2026): la sezione che prende il posto di Sibill dentro la dashboard.
-- Conti bancari e movimenti (da file dell'home banking o dal collegamento PSD2), fatture dei fornitori (da XML o dallo SDI),
-- riconciliazione dei movimenti con le scadenze delle fatture attive e passive, invii allo SDI con i loro esiti.
-- Le scadenze delle fatture attive restano dove sono (`invoice_payments`, migrazione 0038).

create table if not exists public.bank_accounts (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null,                    -- come lo chiamiamo noi: "Intesa conto principale"
  bank                text,
  iban                text,
  currency            text not null default 'EUR',
  opening_balance     numeric(12,2) not null default 0, -- saldo alla data qui sotto: da li' in poi contano i movimenti
  opening_date        date,
  provider            text,                             -- collegamento automatico (PSD2): nome del fornitore, vuoto = solo file
  provider_account_id text,
  provider_session    text,                             -- sessione/consenso presso il fornitore
  consent_expires_at  timestamptz,                      -- il consenso PSD2 scade (90-180 giorni) e va rinnovato dal titolare
  provider_balance    numeric(12,2),                    -- saldo letto dalla banca, quando c'e' il collegamento
  provider_balance_at timestamptz,
  synced_at           timestamptz,
  sync_error          text,
  active              boolean not null default true,
  created_at          timestamptz not null default now()
);

create table if not exists public.bank_transactions (
  id                uuid primary key default gen_random_uuid(),
  account_id        uuid not null references public.bank_accounts(id) on delete cascade,
  booked_on         date not null,                      -- data contabile
  value_on          date,                               -- data valuta
  amount            numeric(12,2) not null,             -- positivo = entrata, negativo = uscita
  description       text not null default '',
  counterparty      text,                               -- ordinante o beneficiario, quando la banca lo scrive a parte
  counterparty_iban text,
  source            text not null default 'file',       -- file | psd2 | manuale
  dedupe_key        text not null,                      -- lo stesso movimento caricato due volte non si raddoppia
  status            text not null default 'da_riconciliare' check (status in ('da_riconciliare','riconciliato','senza_documento')),
  category          text,                               -- per i movimenti senza documento: commissioni, stipendi, imposte, accredito Stripe…
  note              text,
  reconciled_at     timestamptz,
  reconciled_by     text,
  raw               jsonb,
  created_at        timestamptz not null default now(),
  unique (account_id, dedupe_key)
);
create index if not exists bank_transactions_date_idx on public.bank_transactions(booked_on desc);
create index if not exists bank_transactions_status_idx on public.bank_transactions(status);

-- Fatture dei fornitori (ciclo passivo): dall'XML scaricato dal cassetto fiscale o ricevuto dallo SDI
create table if not exists public.supplier_invoices (
  id            uuid primary key default gen_random_uuid(),
  supplier_name text not null,
  supplier_vat  text,
  number        text not null,
  issued_at     date not null,
  doc_type      text not null default 'TD01',           -- TD04 = nota di credito del fornitore (importi negativi)
  net           numeric(12,2) not null default 0,
  vat           numeric(12,2) not null default 0,
  gross         numeric(12,2) not null default 0,
  description   text,                                   -- prima riga o causale: per capire al volo che cos'e'
  category      text,
  source        text not null default 'file',           -- file | sdi | manuale
  sdi_id        text,                                   -- identificativo dello SDI, quando arriva da li'
  xml_path      text,                                   -- bucket privato `supplier-invoices`
  paid_at       timestamptz,
  created_at    timestamptz not null default now()
);
create unique index if not exists supplier_invoices_unique_idx on public.supplier_invoices (coalesce(supplier_vat, supplier_name), number, issued_at);
create index if not exists supplier_invoices_date_idx on public.supplier_invoices(issued_at desc);

create table if not exists public.supplier_invoice_payments (
  id                  uuid primary key default gen_random_uuid(),
  supplier_invoice_id uuid not null references public.supplier_invoices(id) on delete cascade,
  seq                 int not null,
  due                 date not null,
  amount              numeric(12,2) not null,
  method              text,                             -- codice MPxx dell'XML o testo libero
  iban                text,
  status              text not null default 'da_pagare' check (status in ('da_pagare','pagato','annullato')),
  paid_at             timestamptz,
  note                text,
  unique (supplier_invoice_id, seq)
);
create index if not exists supplier_invoice_payments_due_idx on public.supplier_invoice_payments(due);

-- Un movimento chiude una o piu' scadenze (bonifico cumulativo); una riga per scadenza chiusa
create table if not exists public.bank_reconciliations (
  id                  uuid primary key default gen_random_uuid(),
  transaction_id      uuid not null references public.bank_transactions(id) on delete cascade,
  kind                text not null check (kind in ('attiva','passiva')),
  invoice_id          uuid references public.invoices(id) on delete cascade,
  invoice_seq         int,
  supplier_payment_id uuid references public.supplier_invoice_payments(id) on delete cascade,
  amount              numeric(12,2) not null,
  created_by          text,
  created_at          timestamptz not null default now()
);
create index if not exists bank_reconciliations_tx_idx on public.bank_reconciliations(transaction_id);
create index if not exists bank_reconciliations_invoice_idx on public.bank_reconciliations(invoice_id);

-- Invii allo SDI (fatture e note di credito) con gli esiti che tornano dall'intermediario
create table if not exists public.sdi_documents (
  id             uuid primary key default gen_random_uuid(),
  invoice_id     uuid references public.invoices(id) on delete cascade,
  credit_note_id uuid references public.credit_notes(id) on delete cascade,
  number         text not null,
  filename       text,
  provider       text not null,
  provider_id    text,                                  -- identificativo presso l'intermediario
  sdi_id         text,                                  -- identificativo dello SDI
  status         text not null default 'inviata' check (status in ('in_coda','inviata','consegnata','non_recapitata','scartata','errore')),
  message        text,                                  -- motivo dello scarto o dell'errore, cosi' come arriva
  events         jsonb not null default '[]'::jsonb,    -- storia delle notifiche ricevute
  sent_at        timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  sent_by        text
);
create index if not exists sdi_documents_invoice_idx on public.sdi_documents(invoice_id);
create index if not exists sdi_documents_note_idx on public.sdi_documents(credit_note_id);
create index if not exists sdi_documents_provider_idx on public.sdi_documents(provider_id);

alter table public.bank_accounts enable row level security;
alter table public.bank_transactions enable row level security;
alter table public.supplier_invoices enable row level security;
alter table public.supplier_invoice_payments enable row level security;
alter table public.bank_reconciliations enable row level security;
alter table public.sdi_documents enable row level security;
do $$
declare t text;
begin
  foreach t in array array['bank_accounts','bank_transactions','supplier_invoices','supplier_invoice_payments','bank_reconciliations','sdi_documents'] loop
    execute format('drop policy if exists "%s: staff all" on public.%I', t, t);
    execute format('create policy "%s: staff all" on public.%I for all using (public.is_staff()) with check (public.is_staff())', t, t);
  end loop;
end $$;

-- XML delle fatture dei fornitori: bucket privato, solo staff
insert into storage.buckets (id, name, public) values ('supplier-invoices', 'supplier-invoices', false) on conflict (id) do nothing;
drop policy if exists "supplier-invoices: staff all" on storage.objects;
create policy "supplier-invoices: staff all" on storage.objects for all using (bucket_id = 'supplier-invoices' and public.is_staff()) with check (bucket_id = 'supplier-invoices' and public.is_staff());

-- Saldo ricostruito dai movimenti (saldo iniziale + movimenti dopo la data del saldo) e conteggi, senza scaricare tutte le righe
create or replace view public.bank_account_summary with (security_invoker = true) as
select a.id as account_id,
       a.opening_balance + coalesce(sum(t.amount) filter (where a.opening_date is null or t.booked_on > a.opening_date), 0) as balance,
       count(t.id) as movements,
       count(t.id) filter (where t.status = 'da_riconciliare') as to_reconcile,
       max(t.booked_on) as last_booked_on
from public.bank_accounts a
left join public.bank_transactions t on t.account_id = a.id
group by a.id;

-- lo stesso invio presso l'intermediario non si registra due volte
create unique index if not exists sdi_documents_provider_unique_idx on public.sdi_documents (provider, provider_id) where provider_id is not null;
create index if not exists supplier_invoices_sdi_idx on public.supplier_invoices(sdi_id);
