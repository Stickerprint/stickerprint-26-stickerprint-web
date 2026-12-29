-- Richieste di aiuto: nuova categoria «preventivo» (29/12/2026).
-- Il cliente la sceglie nel modulo «Scrivi al servizio clienti»; finché questa migrazione non è eseguita,
-- le richieste di preventivo si salvano come «domanda» con «[Preventivo]» davanti all'oggetto.
alter table public.tickets drop constraint if exists tickets_kind_check;
alter table public.tickets add constraint tickets_kind_check check (kind in ('domanda','problema','lamentela','reso','preventivo','altro'));
