import { COMPANY } from './company';

export interface FpaInvoice {
	number: string; issued_at: string; email: string | null; billing: Record<string, string>;
	lines: { description: string; qty: number; unit_net: number; total_net: number; ddt?: string | null; ddt_date?: string | null }[];
	discount_net: number; discount_code?: string | null; express_net: number; credit_used: number; vat_amount: number; amount_gross: number;
	payment_method: string | null; ddt_number?: string | null; ddt_date?: string | null; order_numbers?: string[] | null; ddt_numbers?: string[] | null; ddt_dates?: Record<string, string> | null;
	payment_terms?: { due: string; amount: number; method: string; xml_code?: string }[] | null;
	/** aliquota applicata (default 22%) e natura quando e' 0: N3.1 esportazione extra UE, N3.2 cessione intracomunitaria (VIES) */
	vat_rate?: number | null; natura?: string | null;
	/** nota visibile scritta dallo staff sulla fattura (es. il numero d'ordine del cliente): entra nella Causale */
	notes?: string | null;
	/** TD04 = nota di credito: importi positivi, riferimento alla fattura stornata (DatiFattureCollegate), niente DDT e niente pagamento */
	tipo?: 'TD01' | 'TD04';
	/** fatture stornate dalla nota di credito: numero e data */
	collegate?: { number: string; date: string }[] | null;
	/** motivo dello storno scritto dallo staff: va nella Causale dopo il riferimento alla fattura */
	motivo?: string | null;
}
/** riferimento normativo per le operazioni senza IVA */
const RIFERIMENTO: Record<string, string> = { 'N3.1': 'Non imponibile art. 8 DPR 633/72', 'N3.2': 'Non imponibile art. 41 DL 331/93', 'N2.1': 'Non soggetta art. 7-ter DPR 633/72' };
/** partita IVA senza il prefisso del paese (il VIES e lo SDI vogliono IdPaese + numero) */
const senzaPrefisso = (piva: string, paese: string) => piva.replace(/[\s.-]/g, '').toUpperCase().replace(new RegExp(`^${paese === 'GR' ? '(EL|GR)' : paese}`), '');
const PAY_LABEL: Record<string, string> = { paypal: 'PayPal', stripe: 'carta di credito (Stripe)', test: 'test' };
/* Lo schema ammette solo caratteri Latin-1 (String…LatinType): l'apostrofo tipografico che i telefoni mettono da soli
   («Palazzolo Sull’oglio») ha fatto scartare la SPF00388 con "Comune non valido" (11/11/2026). Virgolette, trattini e
   puntini tipografici diventano quelli semplici; quello che resta fuori da Latin-1 (emoji, altri alfabeti) viene tolto. */
export const latin = (s: string) => String(s ?? '')
	.replace(/[\u2018\u2019\u201A\u2032\u02BC\u0060\u00B4]/g, "'").replace(/[\u201C\u201D\u201E\u2033]/g, '"')
	.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\u2026/g, '...').replace(/\u20AC/g, 'EUR').replace(/[\u00A0\u2000-\u200A\u202F\t\r\n]+/g, ' ')
	.replace(/[^\u0020-\u007E\u00A1-\u00FF]/g, '').replace(/ {2,}/g, ' ').trim();
const esc = (s: string) => latin(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Indirizzo del cliente: al massimo 60 caratteri (String60LatinType). La seconda riga (spesso una nota per il corriere:
 *  «In caso di assenza lasciare al vicino…») entra solo se ci sta; una via troppo lunga si ferma all'ultima virgola o spazio.
 *  Le SPF00397, SPF00424 e SPF00441 sono state scartate con "Indirizzo non valido" per via + seconda riga oltre i 60 (11/11/2026). */
export function indirizzo60(street?: string | null, street2?: string | null, max = 60): string {
	const via = latin(street ?? ''), riga2 = latin(street2 ?? '');
	const tutto = [via, riga2].filter(Boolean).join(', ');
	if (tutto.length <= max) return tutto || '-';
	if (via && via.length <= max) return via;
	const testo = via || riga2;
	let cut = testo.lastIndexOf(',', max);
	if (cut < max / 2) cut = testo.lastIndexOf(' ', max);
	return (cut >= max / 2 ? testo.slice(0, cut) : testo.slice(0, max)).replace(/[\s,]+$/, '') || '-';
}
const n2 = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
/* da 2 a 8 decimali (lo schema vuole almeno 2: "8.2" viene scartato, "8.20" no) */
const n8 = (v: number) => { const t = v.toFixed(8).replace(/0+$/, ''); const d = t.split('.')[1]?.length ?? 0; return d >= 2 ? t : v.toFixed(2); };
const VAT = COMPANY.vatRate;
/* spezza un testo in pezzi di al massimo 200 caratteri, preferibilmente dopo una virgola (Causale = String200LatinType) */
export function spezza200(testo: string, max = 200): string[] {
	const out: string[] = [];
	let resto = testo.trim();
	while (resto.length > max) {
		let cut = resto.lastIndexOf(', ', max - 1);
		if (cut < max / 2) cut = resto.lastIndexOf(' ', max - 1);
		if (cut >= max / 2) { out.push(resto.slice(0, cut + (resto[cut] === ',' ? 1 : 0)).trim()); resto = resto.slice(cut + 1).trim(); }
		else { out.push(resto.slice(0, max)); resto = resto.slice(max); }
	}
	if (resto) out.push(resto);
	return out;
}

/** XML FatturaPA (FPR12) per lo SDI, da inviare tramite Sibill. Progressivo = numero fattura senza prefisso. */
export function buildFatturaPaXml(inv: FpaInvoice, progressivo: string): { xml: string; filename: string } {
	const b = inv.billing ?? {};
	// dati fiscali del cliente: P.IVA senza prefisso IT e solo cifre; codice fiscale pulito (spazi, minuscole, "IT" davanti).
	// Con la P.IVA il codice fiscale NON si scrive mai: allo SDI basta IdFiscaleIVA, e un CF che non e' quello registrato
	// per quella partita IVA fa scartare la fattura ("P.IVA e CF non coerenti"). Succede col CF personale del titolare, ma
	// anche con la P.IVA ricopiata nel campo CF quando l'azienda ha un codice fiscale diverso (SPF00448 Assitex e SPF00378
	// Lato, scartate l'11/11/2026: avevano lo stesso numero di 11 cifre nei due campi)
	const piva = String(b.vat ?? '').toUpperCase().replace(/^IT/, '').replace(/\D/g, '');
	/* estero: e' azienda se ha scritto una partita IVA (il numero non ha 11 cifre come quello italiano) */
	const isCompany = (b.country || 'IT').toUpperCase() !== 'IT' ? !!String(b.vat ?? '').trim() : piva.length === 11;
	const cfRaw = String(b.fiscal_code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^IT(?=\d{11}$)/, '');
	const cf = isCompany ? '' : (/^[A-Z0-9]{16}$|^\d{11}$/.test(cfRaw) ? cfRaw : '');
	const sdi = (b.sdi ?? '').trim().toUpperCase();
	const pec = (b.pec ?? '').trim();
	const paese = (b.country || 'IT').toUpperCase();
	const estero = paese !== 'IT';
	/* clienti esteri: codice destinatario XXXXXXX (la fattura non transita per un canale SDI del cliente) */
	const codiceDest = estero ? 'XXXXXXX' : sdi.length === 7 ? sdi : '0000000';
	const rate = inv.vat_rate != null && Number.isFinite(Number(inv.vat_rate)) ? Number(inv.vat_rate) : VAT;
	const natura = rate === 0 ? (inv.natura ?? (estero ? (paese === 'US' ? 'N3.1' : 'N3.2') : 'N3.1')) : null;
	const payMode = /bonifico|ricevuta/i.test(inv.payment_method ?? '') ? 'MP05' : 'MP08';
	// righe: prodotti, express, sconto codice (negativo), credito Stickerprint come sconto (negativo, scorporato)
	// le righe arrivano già al netto di sconti e credito (normalizeLines): in fattura non compaiono voci di sconto
	// prezzo unitario = totale riga / quantita' con 8 decimali: lo SDI pretende Quantita x PrezzoUnitario = PrezzoTotale
	// al centesimo (controllo 00423) e il prezzo arrotondato a 2 decimali del PDF non torna (50 x 0,64 = 32,00 contro 31,97)
	const lines = inv.lines.map((l) => ({ d: l.description, q: l.qty, u: l.qty > 0 ? l.total_net / l.qty : l.unit_net, t: l.total_net, ddt: l.ddt ?? null, ddtDate: l.ddt_date ?? null }));
	if (inv.express_net > 0) lines.push({ d: 'Produzione express (+30%)', q: 1, u: inv.express_net, t: inv.express_net, ddt: null, ddtDate: null });
	const imponibile = lines.reduce((s, l) => s + l.t, 0);
	const imposta = imponibile * rate;
	const totale = imponibile + imposta;
	const dettaglio = lines.map((l, i) => `<DettaglioLinee><NumeroLinea>${i + 1}</NumeroLinea><Descrizione>${esc(l.d).slice(0, 1000)}</Descrizione><Quantita>${n2(l.q)}</Quantita><PrezzoUnitario>${n8(l.u)}</PrezzoUnitario><PrezzoTotale>${n2(l.t)}</PrezzoTotale><AliquotaIVA>${n2(rate * 100)}</AliquotaIVA>${natura ? `<Natura>${natura}</Natura>` : ''}</DettaglioLinee>`).join('');
	const anagrafica = isCompany || b.company ? `<Denominazione>${esc(latin(b.company || `${b.first_name ?? ''} ${b.last_name ?? ''}`).slice(0, 80))}</Denominazione>` : `<Nome>${esc(latin(b.first_name ?? '').slice(0, 60))}</Nome><Cognome>${esc(latin(b.last_name ?? '').slice(0, 60))}</Cognome>`;
	/* estero: IdFiscaleIVA con il paese e il numero senza prefisso; privato estero senza partita IVA: codice convenzionale OO99999999999, niente codice fiscale italiano */
	const fiscal = estero
		? `<IdFiscaleIVA><IdPaese>${esc(paese)}</IdPaese><IdCodice>${isCompany ? esc(senzaPrefisso(b.vat ?? '', paese)) || 'OO99999999999' : 'OO99999999999'}</IdCodice></IdFiscaleIVA>`
		: `${isCompany ? `<IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>${piva}</IdCodice></IdFiscaleIVA>` : ''}${cf ? `<CodiceFiscale>${cf}</CodiceFiscale>` : ''}`;
	// DDT collegati: uno per documento, con il riferimento alle righe che ne derivano
	const ddtList = inv.ddt_numbers?.length ? inv.ddt_numbers : inv.ddt_number ? [inv.ddt_number] : [];
	const ddt = ddtList.map((n) => {
		const refs = lines.map((l, i) => (l.ddt === n ? i + 1 : 0)).filter(Boolean);
		const date = lines.find((l) => l.ddt === n)?.ddtDate ?? inv.ddt_dates?.[n] ?? inv.ddt_date ?? inv.issued_at;
		return `<DatiDDT><NumeroDDT>${esc(n)}</NumeroDDT><DataDDT>${date}</DataDDT>${refs.map((r) => `<RiferimentoNumeroLinea>${r}</RiferimentoNumeroLinea>`).join('')}</DatiDDT>`;
	}).join('');
	const payText = PAY_LABEL[inv.payment_method ?? ''] ?? inv.payment_method ?? '';
	// Causale: lo schema ammette al massimo 200 caratteri per elemento (String200LatinType), ma l'elemento si puo' ripetere:
	// un <Causale> per voce (DDT, ordini, pagamento) e le voci lunghe spezzate alle virgole. Una causale sola da 253 caratteri
	// ha fatto scartare la SPF00362 (Metrica, 10 DDT e 10 ordini) il 14/10/2026
	const voci = [ddtList.length ? `DDT collegati: ${ddtList.join(', ')}` : '', inv.order_numbers?.length ? `Ordine ${inv.order_numbers.join(', ')}` : '', payText && (inv.payment_method === 'paypal' || inv.payment_method === 'stripe') ? `Pagato con ${payText}` : payText ? `Pagamento: ${payText}` : ''].filter(Boolean);
	// Nota della fattura (Mattia, 25/11/2026): alcune aziende vogliono leggere in fattura il loro numero d'ordine. Va nella
	// Causale, che ogni programma mostra in testa alla fattura elettronica, PRIMA delle altre voci: una Causale per riga
	// della nota. I caratteri si normalizzano prima di spezzare, perche' latin() puo' allungare il testo («…» diventa «...»)
	const nota = String(inv.notes ?? '').split(/\r?\n/).map((r) => latin(r)).filter(Boolean);
	/* Nota di credito (TD04, 30/11/2026): la Causale dice quale fattura storna e perche'. Il legame vero e proprio sta in
	   DatiFattureCollegate (numero e data della fattura), che lo schema vuole DOPO DatiGeneraliDocumento e prima dei DDT.
	   Gli importi restano positivi: e' il tipo di documento a dire che e' uno storno. Niente DDT e niente DatiPagamento
	   (facoltativo nello schema): il rimborso si fa sul metodo con cui il cliente ha pagato, non c'e' una scadenza da incassare. */
	const nc = inv.tipo === 'TD04';
	const collegate = nc ? (inv.collegate ?? []).filter((c) => c.number && c.date) : [];
	const dataIt = (d: string) => d.split('-').reverse().join('/');
	const vociNc = nc ? [collegate.length ? `Nota di credito a storno della fattura ${collegate.map((c) => `${c.number} del ${dataIt(c.date)}`).join(', ')}` : 'Nota di credito', ...String(inv.motivo ?? '').split(/\r?\n/).map((r) => latin(r)).filter(Boolean), inv.order_numbers?.length ? `Ordine ${inv.order_numbers.join(', ')}` : ''].filter(Boolean) : [];
	const causale = (nc ? vociNc : [...nota, ...(voci.length ? voci : nota.length ? [] : ['Vendita'])]).flatMap((v) => spezza200(v)).map((c) => `<Causale>${esc(c)}</Causale>`).join('');
	const fattureCollegate = collegate.map((c) => `<DatiFattureCollegate><IdDocumento>${esc(c.number).slice(0, 20)}</IdDocumento><Data>${esc(c.date)}</Data></DatiFattureCollegate>`).join('');
	const terms = inv.payment_terms?.length ? inv.payment_terms : [{ due: inv.issued_at, amount: 0, method: payText, xml_code: payMode }];
	const pagamento = nc ? '' : `<DatiPagamento><CondizioniPagamento>${terms.length > 1 ? 'TP01' : 'TP02'}</CondizioniPagamento>${terms.map((t, i) => `<DettaglioPagamento><ModalitaPagamento>${esc(t.xml_code || payMode)}</ModalitaPagamento><DataScadenzaPagamento>${esc(t.due)}</DataScadenzaPagamento><ImportoPagamento>${n2(terms.length === 1 ? totale : i === terms.length - 1 ? totale - terms.slice(0, -1).reduce((s, x) => s + x.amount, 0) : t.amount)}</ImportoPagamento></DettaglioPagamento>`).join('')}</DatiPagamento>`;
	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica versione="FPR12" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2 http://www.fatturapa.gov.it/export/fatturazione/sdi/fatturapa/v1.2/Schema_del_file_xml_FatturaPA_versione_1.2.xsd">
<FatturaElettronicaHeader>
<DatiTrasmissione><IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>${esc(COMPANY.fiscalCode)}</IdCodice></IdTrasmittente><ProgressivoInvio>${esc(progressivo)}</ProgressivoInvio><FormatoTrasmissione>FPR12</FormatoTrasmissione><CodiceDestinatario>${codiceDest}</CodiceDestinatario>${codiceDest === '0000000' && pec ? `<PECDestinatario>${esc(pec)}</PECDestinatario>` : ''}</DatiTrasmissione>
<CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>${esc(COMPANY.vat)}</IdCodice></IdFiscaleIVA><CodiceFiscale>${esc(COMPANY.fiscalCode)}</CodiceFiscale><Anagrafica><Denominazione>${esc(COMPANY.name)}</Denominazione></Anagrafica><RegimeFiscale>${COMPANY.regime}</RegimeFiscale></DatiAnagrafici><Sede><Indirizzo>${esc(COMPANY.street)}</Indirizzo><CAP>${COMPANY.zip}</CAP><Comune>${esc(COMPANY.city)}</Comune><Provincia>${COMPANY.province}</Provincia><Nazione>${COMPANY.country}</Nazione></Sede>${COMPANY.email ? `<Contatti><Email>${esc(COMPANY.email)}</Email></Contatti>` : ''}</CedentePrestatore>
<CessionarioCommittente><DatiAnagrafici>${fiscal}<Anagrafica>${anagrafica}</Anagrafica></DatiAnagrafici><Sede><Indirizzo>${esc(indirizzo60(b.street, b.street2))}</Indirizzo><CAP>${estero ? '00000' : esc((b.zip ?? '00000').padStart(5, '0'))}</CAP><Comune>${esc(latin(b.city ?? '').slice(0, 60) || '-')}</Comune>${!estero && b.province ? `<Provincia>${esc(b.province.toUpperCase().slice(0, 2))}</Provincia>` : ''}<Nazione>${esc(paese)}</Nazione></Sede></CessionarioCommittente>
</FatturaElettronicaHeader>
<FatturaElettronicaBody>
<DatiGenerali><DatiGeneraliDocumento><TipoDocumento>${nc ? 'TD04' : 'TD01'}</TipoDocumento><Divisa>EUR</Divisa><Data>${inv.issued_at}</Data><Numero>${esc(inv.number)}</Numero><ImportoTotaleDocumento>${n2(totale)}</ImportoTotaleDocumento>${causale}</DatiGeneraliDocumento>${fattureCollegate}${nc ? '' : ddt}</DatiGenerali>
<DatiBeniServizi>${dettaglio}<DatiRiepilogo><AliquotaIVA>${n2(rate * 100)}</AliquotaIVA>${natura ? `<Natura>${natura}</Natura>` : ''}<ImponibileImporto>${n2(imponibile)}</ImponibileImporto><Imposta>${n2(imposta)}</Imposta>${natura ? `<RiferimentoNormativo>${esc(RIFERIMENTO[natura] ?? natura)}</RiferimentoNormativo>` : '<EsigibilitaIVA>I</EsigibilitaIVA>'}</DatiRiepilogo></DatiBeniServizi>
${pagamento}
</FatturaElettronicaBody>
</p:FatturaElettronica>`;
	return { xml, filename: `IT${COMPANY.vat}_${progressivo.replace(/[^A-Za-z0-9]/g, '').slice(-5).padStart(5, '0')}.xml` };
}
