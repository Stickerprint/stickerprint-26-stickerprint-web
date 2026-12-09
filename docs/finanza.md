# Finanza (al posto di Sibill)

Sezione `/dashboard/finanza`, nata il 30/11/2026. Obiettivo: fare dentro la dashboard quello per cui oggi usiamo Sibill.

## Cosa c'è (prima parte)

| Pagina | Cosa fa |
|---|---|
| Fatture elettroniche (SDI) | Invio di fatture e note di credito, esiti, fatture ricevute dai fornitori |
| Panoramica | Liquidità sui conti, da incassare, da pagare, scadute e in scadenza a 14 giorni |
| Movimenti della banca | Carica l'estratto dell'home banking (CSV o .xlsx), propone gli abbinamenti, riconcilia, archivia i movimenti senza documento |
| Scadenzario | Incassi (scadenze delle nostre fatture) e pagamenti (scadenze dei fornitori), divisi in scadute / 7 giorni / 30 giorni / più avanti |
| Fatture fornitori | Carica XML, .p7m o zip di fatture ricevute: fornitore, totali e scadenze si leggono dal file |
| Conti | Conti bancari con saldo iniziale e data |

## Fatture elettroniche (SDI)

Pagina `/dashboard/finanza/sdi`, intermediario **Invoicetronic** (`src/lib/server/sdi.ts`, client in `src/lib/server/sdi/invoicetronic.ts`).

- **Invio**: si scelgono fatture e note di credito senza XML e partono con lo stesso XML del bottone «Genera XML». Ogni invio è una riga di `sdi_documents`; il documento si blocca. Una fattura in viaggio o consegnata non riparte.
- **Esiti**: consegnata / emessa ma non recapitata / scartata. Con lo scarto il documento torna modificabile e ricompare tra quelli da inviare (stesso numero, entro 5 giorni).
- **Ricevute**: gli XML dei fornitori entrano in `supplier_invoices` (`source = 'sdi'`) con le scadenze lette dal file, quindi nello scadenzario.
- Esiti e ricevute arrivano con il webhook `/api/sdi/webhook` (firma HMAC) e, come rete di sicurezza, con il cron orario `/api/sdi/sync`.

### Per accenderlo

1. Account su invoicetronic.com. Con la chiave di prova (`ik_test_…`) niente arriva allo SDI vero: la pagina lo scrive in giallo.
2. Su Vercel: `INVOICETRONIC_API_KEY`. Serve anche `SUPABASE_SERVICE_ROLE_KEY` (c'è già) e `CRON_SECRET`.
3. Nel pannello Invoicetronic un webhook verso `https://stickerprint.it/api/sdi/webhook` con gli eventi `update.add` e `receive.add`; il segreto che mostra (una volta sola) va in `INVOICETRONIC_WEBHOOK_SECRET`.
4. Chiave reale (`ik_live_…`) e crediti.
5. **Per ricevere**: registrare il codice destinatario di Invoicetronic su «Fatture e Corrispettivi» dell'Agenzia delle Entrate. Da quel momento le fatture dei fornitori non arrivano più a Sibill: giorno da concordare con il commercialista.

Non verificato sul servizio vero (da qui i loro siti non sono raggiungibili; endpoint e campi vengono dal loro SDK pubblico): l'indirizzo base `https://api.invoicetronic.com/v1` (si cambia con `INVOICETRONIC_API_URL`), il costo della validazione all'invio, il comportamento della firma automatica. Il primo collaudo va fatto con la chiave di prova.

## Cosa manca

1. **Movimenti letti da soli dalla banca (PSD2).** Serve un fornitore di open banking con contratto. I campi `provider*` di `bank_accounts` sono già pronti; i movimenti arriveranno nella stessa tabella con `source = 'psd2'`.
2. Conservazione a norma: non la fa il sito e Invoicetronic non la include. Va attivata quella gratuita dell'Agenzia delle Entrate.

## Regole

- Non si inventa un numero. Il saldo è quello della banca oppure «saldo iniziale + movimenti caricati», e la pagina dice quale e fino a che giorno.
- La riconciliazione propone, una persona conferma. «Conferma i sicuri» prende solo: importo identico **e** numero della fattura o nome nella causale, e solo se la scadenza non è contesa da un altro movimento.
- Un'entrata chiude scadenze delle nostre fatture (`invoice_payments`, come dalla pagina della fattura: `provider = 'banca'`); un'uscita chiude scadenze dei fornitori. Si può sempre annullare.
- Lo stesso estratto caricato due volte non raddoppia i movimenti (`dedupe_key`); la stessa fattura di fornitore non si carica due volte.

## Codice

- Migrazione `supabase/migrations/0067_finanza.sql`: `bank_accounts`, `bank_transactions`, `bank_reconciliations`, `supplier_invoices`, `supplier_invoice_payments`, `sdi_documents`, vista `bank_account_summary`, bucket privato `supplier-invoices`.
- Regole pure con test in `src/lib/finanza/`: `estratto.ts` (file della banca), `riconcilia.ts` (proposte e categorie), `fattura-passiva.ts` (XML e .p7m dei fornitori).
- Server: `src/lib/server/finanza.ts`, `src/lib/server/unzip.ts` (zip e .xlsx senza librerie).
- Stile: `src/lib/styles/finanza.css`, prefisso `fz-`.

## IVA (9/12/2026)

Pagina `/dashboard/finanza/iva`: liquidazione **trimestrale** stimata, per sapere prima quanto mettere da parte. La liquidazione ufficiale e l'F24 restano del commercialista.

- Regole pure con test in `src/lib/finanza/iva.ts`; lettura dei dati in `ivaAnno` (`src/lib/server/finanza.ts`), che legge tutte le fatture dell'anno a blocchi da 1000.
- A debito: IVA di fatture e note di credito emesse (`invoices`, `credit_notes`), per data del documento. A credito: IVA di `supplier_invoices`, per data del documento.
- Un credito passa al trimestre dopo; un debito fino a 25,82 € non si versa e si somma al trimestre dopo. Versamento con l'1% di interessi entro 16/5, 20/8, 16/11; il quarto trimestre entro il 16/3 dell'anno dopo. Sabato e domenica la scadenza passa al lunedì (le feste no).
- Non contati, e la pagina lo scrive: inversione contabile degli acquisti esteri, credito dell'anno prima, acconto del 27 dicembre, IVA non detraibile per intero, data di ricezione delle fatture dei fornitori (si usa quella del documento).
- La Panoramica mostra il trimestre da versare o in corso.

## Andamento in Panoramica (9/12/2026)

Due grafici a colonne affiancate (`src/lib/components/finanza/ColonneDoppie.svelte`), regole pure con test in `src/lib/finanza/andamento.ts`, anno scelto con `?anno=`:

- **Imponibile**: ricavi (fatture emesse meno note di credito) e costi (fatture dei fornitori in `supplier_invoices`) mese per mese, con i tre totali. Stipendi, imposte e spese senza fattura non sono costi qui, e il riquadro lo scrive.
- **Ordini del sito e ordini manuali**: imponibile e numero degli ordini per `channel`, nel mese (italiano) in cui sono nati; un `checkout_group` e' un ordine, vale listino meno codice sconto; fuori gli annullati e quelli del sito mai pagati, come nell'Analisi margini (`ordiniDellAnno`).
