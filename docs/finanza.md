# Finanza (al posto di Sibill)

Sezione `/dashboard/finanza`, nata il 30/11/2026. Obiettivo: fare dentro la dashboard quello per cui oggi usiamo Sibill.

## Cosa c'è (prima parte)

| Pagina | Cosa fa |
|---|---|
| Panoramica | Liquidità sui conti, da incassare, da pagare, scadute e in scadenza a 14 giorni |
| Movimenti della banca | Carica l'estratto dell'home banking (CSV o .xlsx), propone gli abbinamenti, riconcilia, archivia i movimenti senza documento |
| Scadenzario | Incassi (scadenze delle nostre fatture) e pagamenti (scadenze dei fornitori), divisi in scadute / 7 giorni / 30 giorni / più avanti |
| Fatture fornitori | Carica XML, .p7m o zip di fatture ricevute: fornitore, totali e scadenze si leggono dal file |
| Conti | Conti bancari con saldo iniziale e data |

## Cosa manca (dipende da contratti esterni)

1. **Invio allo SDI e ricezione automatica delle fatture dei fornitori.** Serve un intermediario accreditato. La tabella `sdi_documents` è già pronta.
   Attenzione: il codice destinatario registrato su «Fatture e Corrispettivi» decide dove arrivano le fatture passive. Cambiarlo le toglie a Sibill / Fatture in Cloud: si fa in un giorno concordato, anche con il commercialista.
2. **Movimenti letti da soli dalla banca (PSD2).** Serve un fornitore di open banking con contratto. I campi `provider*` di `bank_accounts` sono già pronti; i movimenti arriveranno nella stessa tabella con `source = 'psd2'`.
3. Conservazione a norma: non la fa il sito. O quella gratuita dell'Agenzia delle Entrate, o quella dell'intermediario.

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
