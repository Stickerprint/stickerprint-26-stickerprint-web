<script lang="ts">
	/**
	 * Stickerprint Studio — STAMPE DEL GIORNO (Mattia, 17/12/2026).
	 *
	 * Prende gli ordini da spedire nei prossimi giorni, li apre uno alla volta nello Studio (che rimette le scelte del cliente e
	 * le confronta con la prova approvata), li divide per materiale e laminazione e per ogni gruppo prepara un PDF unico con piu'
	 * ordini, i file di taglio e la scheda di lavorazione. Quello che non e' uguale alla prova NON entra: finisce nell'elenco da
	 * guardare a mano, col motivo.
	 *
	 * Si usa a mano da qui, oppure la usa il Mac dell'ufficio ogni mattina alle 9 (window.__giornata).
	 */
	import { SHEET_AUTO_MAX_H, SHEET_RULES, STRIP_MATERIALS, type Placement, type Strip } from '$lib/studio/layout';
	import { DEFAULT_COND, buildXpf, maskFor, newJobId, pageWidthFor, sheetFrames, type XpfGroup } from '$lib/studio/graphtec';
	import { apriFogli, fogliPossibili, gruppoDi, montaGiornata, type FoglioScelto, type Gruppo, type Unita } from '$lib/studio/giornata';
	import { COLORI, schedaPdf, type MappaStriscia, type VoceScheda } from '$lib/studio/scheda';
	import type { Artwork } from '$lib/studio/pdf';
	import type { CutSpot } from '$lib/studio/spots';
	import { grantDataLink, savedDataLink, writeXpf } from '$lib/studio/datalink';
	import { onMount } from 'svelte';
	import type { OrdineGiorno } from './+page.server';

	let { data } = $props();

	const SCARTO = 0.08; // come nelle altre pagine dello Studio
	const GAP_PEZZI = 8, GAP_FOGLI = 10, GAP_ORDINI = 10;

	interface PezzoPronto {
		art: Artwork; prodotto: string; modo: 'sciolti' | 'fogli' | 'intero'; taglio: CutSpot; regole: 'resinati' | 'etichette' | null; bordo: string;
		materiale: string; finitura: string | null; base: boolean; cavallotto: boolean; nota: string;
	}
	interface Voce { o: OrdineGiorno; p: PezzoPronto; nome: string; g: Gruppo; mini: Uint8Array | null; note: string[] }
	interface FileFatto { cartella: string; nome: string; tipo: 'stampa' | 'scheda' | 'taglio'; bytes: Uint8Array }
	type Finestra = Window & { __pezzo?: { stato: () => { fase: 'lavoro' | 'ok' | 'no'; motivo: string; nota?: string }; kit: () => { id: string; nome: string }[]; apri: (id: string) => void; aperto: () => string; pezzo: () => Promise<PezzoPronto> } };

	let scelti = $state<Record<string, boolean>>(Object.fromEntries(data.ordini.map((o) => [o.id, !!o.studio && !o.arretrato])));
	let esiti = $state<Record<string, { ok: boolean; testo: string }>>({});
	let fase = $state<'ferma' | 'lavoro' | 'finita' | 'errore'>('ferma');
	let passo = $state('');
	let errore = $state('');
	let file = $state.raw<FileFatto[]>([]);
	let manuali = $state.raw<{ o: OrdineGiorno; motivo: string }[]>([]);
	let gruppi = $state.raw<{ titolo: string; cartella: string; ordini: string[]; righe: string[]; strisce: number; mm: number }[]>([]);
	let telaio = $state<HTMLIFrameElement | undefined>();

	const attesa = (ms: number) => new Promise((r) => setTimeout(r, ms));
	const giorno = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '');
	const pulito = (s: string) => s.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '');

	/** aspetta che lo Studio dica se il pezzo e' uguale alla prova: la risposta deve restare la stessa per un secondo e mezzo */
	async function aspetta(w: () => Finestra | null): Promise<{ ok: boolean; motivo: string; nota?: string }> {
		let prima = '', uguali = 0;
		for (let i = 0; i < 480; i++) {
			await attesa(500);
			const api = w()?.__pezzo;
			if (!api) { if (i > 80) return { ok: false, motivo: 'La pagina dello Studio non si è aperta.' }; continue; }
			const s = api.stato();
			if (s.fase === 'lavoro') { prima = ''; uguali = 0; continue; }
			const k = s.fase + s.motivo;
			if (k === prima) uguali++; else { prima = k; uguali = 0; }
			if (uguali >= 3) return { ok: s.fase === 'ok', motivo: s.motivo, nota: s.nota };
		}
		return { ok: false, motivo: 'Ci ha messo troppo tempo: aprilo nello Studio.' };
	}

	/** la grafica in piccolo, senza abbondanza, per la mappa delle strisce */
	async function miniatura(a: Artwork): Promise<Uint8Array | null> {
		if (!a.png) return null;
		try {
			const b = await createImageBitmap(new Blob([a.png as BlobPart], { type: 'image/png' }));
			const px = b.width / (a.cutW + 2 * a.bleed), k = Math.min(1, 220 / Math.max(a.cutW * px, a.cutH * px));
			const c = document.createElement('canvas');
			c.width = Math.max(1, Math.round(a.cutW * px * k)); c.height = Math.max(1, Math.round(a.cutH * px * k));
			const g = c.getContext('2d')!;
			g.drawImage(b, a.bleed * px, a.bleed * px, a.cutW * px, a.cutH * px, 0, 0, c.width, c.height);
			b.close();
			const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
			return out ? new Uint8Array(await out.arrayBuffer()) : null;
		} catch { return null; }
	}
	/** l'anteprima dell'ordine com'e' in dashboard, alleggerita (JPEG su bianco) */
	async function anteprima(url: string | null): Promise<Uint8Array | null> {
		if (!url) return null;
		try {
			const r = await fetch(url);
			if (!r.ok) return null;
			const b = await createImageBitmap(await r.blob()), k = Math.min(1, 900 / Math.max(b.width, b.height));
			const c = document.createElement('canvas');
			c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
			const g = c.getContext('2d')!;
			g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
			b.close();
			const out = await new Promise<Blob | null>((r2) => c.toBlob(r2, 'image/jpeg', 0.88));
			return out ? new Uint8Array(await out.arrayBuffer()) : null;
		} catch { return null; }
	}

	const voceScheda = (o: OrdineGiorno, extra: Partial<VoceScheda>): VoceScheda => ({
		ordine: o.numero, cliente: o.cliente, contatti: o.contatti, lavoro: o.lavoro, pezzi: o.pezzi, express: o.express,
		parte: o.parte ? (o.parte < data.oggi ? `Doveva partire il ${giorno(o.parte)}` : o.parte === data.oggi ? 'Parte OGGI' : `Parte il ${giorno(o.parte)}`) : 'Senza data', urgente: !!o.parte && o.parte <= data.oggi,
		note: o.note, ...extra
	});

	/** prepara tutto. Senza opzioni: gli ordini spuntati nella pagina. Col giro delle 9 (`auto`) tutti, meno quelli gia' preparati
	 *  nei giorni scorsi (`salta`) e quelli che vanno detti a una persona (`aMano`: id -> motivo); `codici` = codici di taglio gia' usati */
	async function avvia(op: { auto?: boolean; salta?: string[]; aMano?: Record<string, string>; codici?: string[]; solo?: string[] } = {}) {
		if (fase === 'lavoro') return;
		fase = 'lavoro'; errore = ''; file = []; manuali = []; gruppi = []; esiti = {};
		try {
			const pronti: Voce[] = [], aMano: { o: OrdineGiorno; motivo: string }[] = [];
			const lista = data.ordini.filter((o) => (op.solo ? op.solo.includes(o.id) : op.auto || scelti[o.id]) && !op.salta?.includes(o.id));
			for (const [i, o] of lista.entries()) {
				passo = `${i + 1} di ${lista.length}: ${o.numero} · ${o.cliente}`;
				const no = (motivo: string) => { aMano.push({ o, motivo }); esiti[o.id] = { ok: false, testo: motivo }; };
				if (op.aMano?.[o.id]) { no(op.aMano[o.id]); continue; }
				if (!o.studio) { no('Prodotto che non passa dallo Studio.'); continue; }
				if (op.auto && o.arretrato) { no(`La data di partenza è passata da tempo (${giorno(o.parte)}): se è già uscito cambia lo stato, altrimenti preparalo a mano.`); continue; }
				telaio!.src = 'about:blank';
				await attesa(150);
				telaio!.src = `${o.studio}&giornata=1`;
				const w = () => { try { const f = telaio!.contentWindow as Finestra | null; return f && f.location.href !== 'about:blank' ? f : null; } catch { return null; } };
				try {
					let r = await aspetta(w);
					if (!r.ok) { no(r.motivo); continue; }
					const pezzi = w()!.__pezzo!.kit(), fatti: Voce[] = [];
					for (const [k, kp] of (pezzi.length ? pezzi : [{ id: '', nome: '' }]).entries()) {
						if (k) { w()!.__pezzo!.apri(kp.id); r = await aspetta(w); if (!r.ok) { r = { ok: false, motivo: `${kp.nome}: ${r.motivo}` }; break; } }
						const p = await w()!.__pezzo!.pezzo();
						/* i dati arrivano da un'altra finestra: si copiano, altrimenti muoiono con lei */
						const art: Artwork = { ...p.art, png: p.art.png ? new Uint8Array(p.art.png) : undefined, pdfPage: p.art.pdfPage ? { bytes: new Uint8Array(p.art.pdfPage.bytes), bboxPt: [...p.art.pdfPage.bboxPt] as [number, number, number, number] } : undefined, pieceCut: p.taglio };
						fatti.push({ o, p: { ...p, art }, nome: kp.nome, g: gruppoDi({ prodotto: p.prodotto, materiale: p.materiale, finitura: p.finitura, base: p.base, cavallotto: p.cavallotto }), mini: await miniatura(art), note: [r.nota ?? '', p.nota].filter(Boolean) });
					}
					if (!r.ok) { no(r.motivo); continue; }
					pronti.push(...fatti);
					esiti[o.id] = { ok: true, testo: [...new Set(fatti.map((f) => f.g.titolo))].join(', ') };
				} catch (e) { no(`Errore: ${e instanceof Error ? e.message : e}`); }
			}
			telaio!.src = 'about:blank';

			/* ---- un gruppo alla volta: montaggio, PDF di stampa, tagli */
			const { buildPdf } = await import('$lib/studio/pdf');
			const usati = new Set(op.codici ?? []);
			const perGruppo = new Map<string, Voce[]>();
			for (const v of pronti) perGruppo.set(v.g.key, [...(perGruppo.get(v.g.key) ?? []), v]);
			const fileFatti: FileFatto[] = [], riassunto: typeof gruppi = [];
			const perCartella = new Map<string, { voci: VoceScheda[]; strisce: MappaStriscia[]; grafiche: (Uint8Array | null)[]; mm: number }>();
			const viste = new Map<string, Uint8Array | null>();
			for (const tutte of [...perGruppo.values()].sort((a, b) => a[0].g.titolo.localeCompare(b[0].g.titolo, 'it'))) {
				const g = tutte[0].g, pageW = pageWidthFor(STRIP_MATERIALS[0].width);
				passo = `Monto «${g.titolo}»`;
				await attesa(30);
				const mask = maskFor(tutte.map((v) => v.p.materiale));
				/* la cornice a tutta larghezza solo per i fogli, che ai lati sono bianchi: un adesivo sciolto stampato fra un
				   crocino e l'altro starebbe sulla strada del lettore */
				const frames = tutte.every((v) => v.p.modo !== 'sciolti') ? sheetFrames(mask) : sheetFrames(mask).slice(0, 1);
				const maxH = tutte.some((v) => v.p.modo !== 'sciolti') ? SHEET_AUTO_MAX_H : STRIP_MATERIALS[0].maxHLoose;
				const prepara = (v: Voce): { u: Unita; f: FoglioScelto | null; fogli: FoglioScelto[]; fa: number } | null => {
					const { cutW, cutH } = v.p.art, q = Math.max(1, Math.ceil(v.o.pezzi * (1 + SCARTO) - 1e-9));
					if (v.p.modo === 'fogli') {
						const fogli = fogliPossibili(cutW, cutH, q, SHEET_RULES[v.p.regole ?? 'etichette'], pageW - 2 * frames[0].margin), f = fogli[0];
						return f ? { f, fogli, u: { w: f.w, h: f.h, qty: f.quanti, gap: GAP_FOGLI, alt: fogli.slice(1).map((x) => ({ w: x.w, h: x.h, qty: x.quanti })) }, fa: f.n * f.quanti } : null;
					}
					return { f: null, fogli: [], u: { w: cutW, h: cutH, qty: q, gap: v.p.modo === 'intero' ? GAP_FOGLI : GAP_PEZZI }, fa: q };
				};
				/* chi non entra nemmeno da solo nella striscia si toglie, cosi' non ferma gli altri */
				const voci: { v: Voce; u: Unita; f: FoglioScelto | null; fogli: FoglioScelto[]; fa: number }[] = [];
				for (const v of tutte) {
					const r = prepara(v);
					if (r && montaGiornata([{ ...r.u, qty: 1, alt: undefined }], { pageW, maxH, frames, gapBlocchi: GAP_ORDINI })) voci.push({ v, ...r });
					else { aMano.push({ o: v.o, motivo: `Troppo grande per la striscia (${v.p.art.cutW.toFixed(0)} × ${v.p.art.cutH.toFixed(0)} mm).` }); esiti[v.o.id] = { ok: false, testo: 'Troppo grande per la striscia.' }; }
				}
				if (!voci.length) continue;
				const montata = montaGiornata(voci.map((x) => x.u), { pageW, maxH, frames, gapBlocchi: GAP_ORDINI });
				if (!montata) throw new Error(`Non riesco a montare «${g.titolo}».`);
				const strisce = montata.strisce;
				voci.forEach((x, i) => { const k = montata.scelte[i]; if (x.f && k >= 0) { x.f = x.fogli[k + 1]; x.fa = x.f.n * x.f.quanti; } });
				const pages: Strip[] = [], ids: string[] = [];
				const cart = perCartella.get(g.cartella) ?? { voci: [], strisce: [], grafiche: [], mm: 0 };
				perCartella.set(g.cartella, cart);
				const primoN = cart.voci.length, primaG = cart.grafiche.length;
				/* strisce identiche = stesso taglio = stesso codice, come quando si genera un ordine solo */
				const codiceDi = new Map<string, string>();
				const doveSta = voci.map(() => [] as number[]);
				for (const [si, s] of strisce.entries()) {
					const pezziDi = voci.map(() => [] as Placement[]), sheets: NonNullable<Strip['sheets']> = [];
					for (const b of s.blocchi) {
						const x = voci[b.u], { cutW, cutH } = x.v.p.art;
						if (!doveSta[b.u].includes(si + 1)) doveSta[b.u].push(si + 1);
						if (x.f) { const a = apriFogli(b, { w: x.f.w, h: x.f.h, pieces: x.f.pieces, cutW, cutH }); pezziDi[b.u].push(...a.pieces); sheets.push(...a.sheets); }
						else if (x.v.p.modo === 'intero') { const a = apriFogli(b, { w: cutW, h: cutH, pieces: [{ x: 0, y: 0, rot: false }], cutW, cutH, pathD: x.v.p.bordo || undefined }); pezziDi[b.u].push(...a.pieces); sheets.push(...a.sheets); }
						else pezziDi[b.u].push(...b.posti);
					}
					const firma = JSON.stringify([s.h, pezziDi, sheets]), gia = codiceDi.get(firma);
					const id = gia ?? newJobId(usati); usati.add(id); ids.push(id); codiceDi.set(firma, id);
					pages.push({ w: s.w, h: s.h, pieces: pezziDi.flatMap((l, a) => l.map((p) => ({ ...p, a }))), sheets: sheets.length ? sheets : undefined });
					/* prima tutti i mezzi tagli, poi i passanti: un pezzo gia' staccato non si taglia piu' */
					const groups: XpfGroup[] = voci.map((x, a): XpfGroup => ({ pathD: x.v.p.art.pathD, cutW: x.v.p.art.cutW, cutH: x.v.p.art.cutH, pieces: pezziDi[a], cond: x.v.p.taglio === 'Passante' ? DEFAULT_COND.through : DEFAULT_COND.half }))
						.filter((x) => x.pieces.length).sort((a, b) => (a.cond ?? 0) - (b.cond ?? 0));
					const xpf = buildXpf({ id, W: s.w, H: s.h, pathD: groups[0].pathD, cutW: groups[0].cutW, cutH: groups[0].cutH, pieces: groups[0].pieces, groups, sheets, pieceCond: groups[0].cond ?? DEFAULT_COND.half, sheetCond: sheets.length ? DEFAULT_COND.through : null, mask });
					if (!gia) fileFatti.push({ cartella: '', nome: `${giorno(data.oggi).replaceAll('/', '-')}_${pulito(g.titolo)}_striscia${si + 1}_${id}.xpf`, tipo: 'taglio', bytes: xpf });
					cart.strisce.push({
						titolo: `${g.titolo} · striscia ${si + 1} di ${strisce.length} · ${s.w} × ${String(s.h).replace('.', ',')} mm · taglio ${id}`, w: s.w, h: s.h,
						pezzi: pages[si].pieces.map((p) => { const { cutW, cutH } = voci[p.a ?? 0].v.p.art; return { x: p.x, y: p.y, w: p.rot ? cutH : cutW, h: p.rot ? cutW : cutH, rot: p.rot, img: primaG + (p.a ?? 0) }; }),
						fogli: sheets.map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h })),
						blocchi: s.blocchi.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h, n: primoN + b.u + 1 }))
					});
					cart.mm += s.h;
				}
				cart.grafiche.push(...voci.map((x) => x.v.mini));
				for (const [i, x] of voci.entries()) {
					const o = x.v.o, n = primoN + i + 1;
					if (!viste.has(o.id)) viste.set(o.id, await anteprima(o.prova));
					const st = doveSta[i], dove = `${strisce.length > 1 || perGruppo.size > 1 ? `striscia ${st.length > 2 ? `${st[0]}–${st[st.length - 1]}` : st.join(' e ')}` : 'striscia 1'}`;
					cart.voci.push(voceScheda(o, {
						n, colore: COLORI[(n - 1) % COLORI.length], anteprima: (x.v.nome ? x.v.mini : viste.get(o.id)) ?? x.v.mini,
						lavoro: [...(x.v.nome ? [`${x.v.nome} del kit · ${x.v.p.art.cutW.toFixed(1).replace('.', ',')} × ${x.v.p.art.cutH.toFixed(1).replace('.', ',')} mm`] : []), ...o.lavoro],
						stampati: x.f ? `Ne stampo ${x.fa}: ${x.f.quanti} ${x.f.quanti === 1 ? 'foglio' : 'fogli'} da ${x.f.n} (${x.f.cols} × ${x.f.rows}) · ${g.titolo}, ${dove}` : `Ne stampo ${x.fa}${x.v.p.modo === 'intero' ? ' fogli' : ''} · ${g.titolo}, ${dove}`,
						note: [...x.v.note, ...o.note]
					}));
				}
				const pdf = await buildPdf({ title: `${g.titolo} - ${giorno(data.oggi)}`, arts: voci.map((x) => x.v.p.art), pages, pieceCut: voci[0].v.p.taglio, sheetCut: 'Passante', graphtecIds: ids, graphtecMask: mask });
				fileFatti.push({ cartella: g.cartella, nome: `${g.titolo}.pdf`, tipo: 'stampa', bytes: pdf });
				riassunto.push({ titolo: g.titolo, cartella: g.cartella, ordini: [...new Set(voci.map((x) => x.v.o.numero))], righe: [...new Set(voci.map((x) => x.v.o.id))], strisce: strisce.length, mm: strisce.reduce((a, s) => a + s.h, 0) });
			}
			passo = 'Scrivo le schede di lavorazione';
			for (const [cartella, c] of perCartella) {
				const n = new Set(c.voci.map((v) => v.ordine)).size;
				fileFatti.push({ cartella, nome: `Scheda di lavorazione - ${cartella}.pdf`, tipo: 'scheda', bytes: await schedaPdf({ titolo: cartella, data: giorno(data.oggi), sotto: `${n} ${n === 1 ? 'ordine' : 'ordini'} · ${c.voci.length} ${c.voci.length === 1 ? 'lavoro' : 'lavori'} · ${c.strisce.length} ${c.strisce.length === 1 ? 'striscia' : 'strisce'} · ${(c.mm / 1000).toFixed(2).replace('.', ',')} metri di bobina da 70`, voci: c.voci, strisce: c.strisce, grafiche: c.grafiche }) });
			}
			if (aMano.length) {
				const voci: VoceScheda[] = [];
				for (const { o, motivo } of aMano) { if (!viste.has(o.id)) viste.set(o.id, await anteprima(o.prova)); voci.push(voceScheda(o, { anteprima: viste.get(o.id), note: [`Perché: ${motivo}`, ...o.note] })); }
				fileFatti.push({ cartella: '', nome: 'DA FARE A MANO.pdf', tipo: 'scheda', bytes: await schedaPdf({ titolo: 'Da fare a mano', data: giorno(data.oggi), sotto: `${voci.length} ${voci.length === 1 ? 'lavoro' : 'lavori'} in partenza entro il ${giorno(data.fino)} che non ho messo nelle stampe`, voci, avviso: 'Questi lavori non sono nei PDF di stampa: o manca il file, o quello che esce non è uguale alla prova approvata. Vanno aperti e controllati da una persona.' }) });
			}
			file = fileFatti; manuali = aMano; gruppi = riassunto;
			fase = 'finita'; passo = '';
		} catch (e) { fase = 'errore'; errore = e instanceof Error ? e.message : String(e); }
	}

	/* ---- salvataggio a mano: la cartella si sceglie qui, i tagli vanno nel Data Link se e' collegato */
	let salvato = $state('');
	async function salva() {
		salvato = '';
		try {
			const w = window as unknown as { showDirectoryPicker?: (o: object) => Promise<FileSystemDirectoryHandle> };
			if (!w.showDirectoryPicker) throw new Error('Questo browser non può scrivere nelle cartelle: usa Chrome.');
			const radice = await w.showDirectoryPicker({ id: 'stampe-giorno', mode: 'readwrite' });
			const dir = await radice.getDirectoryHandle(giorno(data.oggi).replaceAll('/', '-'), { create: true });
			const dl = await savedDataLink(), dlOk = dl && (await grantDataLink(dl)) ? dl : null;
			for (const f of file) {
				if (f.tipo === 'taglio' && dlOk) { await writeXpf(dlOk, f.nome, f.bytes); continue; }
				const d = f.tipo === 'taglio' ? await dir.getDirectoryHandle('Tagli per il Data Link', { create: true }) : f.cartella ? await dir.getDirectoryHandle(f.cartella, { create: true }) : dir;
				const s = await (await d.getFileHandle(f.nome, { create: true })).createWritable();
				await s.write(f.bytes as unknown as BufferSource); await s.close();
			}
			salvato = dlOk ? 'Salvato: stampe e schede nella cartella, tagli nel Data Link.' : 'Salvato. Il Data Link non è collegato: i tagli sono nella cartella «Tagli per il Data Link», spostali tu.';
		} catch (e) { if (!(e instanceof Error && e.name === 'AbortError')) salvato = e instanceof Error ? e.message : String(e); }
	}
	function scarica(f: FileFatto) {
		const a = document.createElement('a');
		a.href = URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.tipo === 'taglio' ? 'application/octet-stream' : 'application/pdf' })); a.download = f.nome; a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 20000);
	}

	onMount(() => {
		(window as unknown as { __giornata?: unknown }).__giornata = {
			oggi: data.oggi, fino: data.fino, lavorativo: data.lavorativo, ordini: data.ordini.map((o) => ({ id: o.id, numero: o.numero, cliente: o.cliente, arretrato: o.arretrato })),
			avvia: (op: Parameters<typeof avvia>[0]) => { void avvia(op); },
			stato: () => ({ fase, passo, errore }),
			risultato: () => ({ gruppi, manuali: manuali.map((m) => ({ id: m.o.id, numero: m.o.numero, cliente: m.o.cliente, motivo: m.motivo })), file: file.map((f) => ({ cartella: f.cartella, nome: f.nome, tipo: f.tipo, peso: f.bytes.length })) }),
			leggi: (i: number, da: number, quanti: number) => { const b = file[i].bytes.subarray(da, da + quanti); let s = ''; for (let k = 0; k < b.length; k += 32768) s += String.fromCharCode(...b.subarray(k, k + 32768)); return btoa(s); }
		};
	});
</script>

<svelte:head><title>Stampe del giorno · Stickerprint Studio</title></svelte:head>

<div class="gg-head">
	<div>
		<h1>Stampe del giorno</h1>
		<p class="gg-lead">Gli ordini che partono entro il <b>{giorno(data.fino)}</b>, divisi per laminazione e materiale: un PDF unico per gruppo, i tagli e la scheda di lavorazione.</p>
	</div>
	<button class="btn btn--pink" type="button" disabled={fase === 'lavoro' || !data.ordini.some((o) => scelti[o.id])} onclick={() => avvia()}>{fase === 'lavoro' ? 'Preparo…' : 'Prepara i file'}</button>
</div>

{#if fase === 'lavoro'}<p class="gg-info">{passo}</p>{/if}
{#if fase === 'errore'}<p class="gg-err">{errore}</p>{/if}
{#if fase === 'finita'}
	<div class="dcard gg-fatto">
		<div class="gg-riga"><b>Pronto: {gruppi.length} {gruppi.length === 1 ? 'gruppo' : 'gruppi'}, {gruppi.reduce((a, g) => a + g.strisce, 0)} strisce.</b><button class="btn btn--blue" type="button" onclick={salva}>Salva nella cartella…</button></div>
		{#if salvato}<p class="gg-info">{salvato}</p>{/if}
		{#each gruppi as g (g.titolo)}<p class="gg-g"><b>{g.titolo}</b> · {g.strisce} {g.strisce === 1 ? 'striscia' : 'strisce'} · {g.ordini.join(', ')}</p>{/each}
		<div class="gg-file">{#each file as f (f.cartella + f.nome)}<button type="button" class="gg-f" onclick={() => scarica(f)}>{f.nome}</button>{/each}</div>
	</div>
{/if}

<div class="dcard gg-lista">
	{#each data.ordini as o (o.id)}
		<label class="gg-o" class:is-no={esiti[o.id] && !esiti[o.id].ok}>
			<input type="checkbox" bind:checked={scelti[o.id]} disabled={!o.studio || fase === 'lavoro'} />
			<span class="gg-img">{#if o.prova}<img src={o.prova} alt="" loading="lazy" />{/if}</span>
			<span class="gg-txt"><b>{o.numero}</b> · {o.cliente}<br /><em>{o.lavoro.join(' · ')}</em>
				{#if esiti[o.id]}<br /><span class={esiti[o.id].ok ? 'gg-ok' : 'gg-err'}>{esiti[o.id].ok ? '✓ ' : ''}{esiti[o.id].testo}</span>{/if}</span>
			<span class="gg-q"><b>{o.pezzi} pz</b><br />{o.parte ? giorno(o.parte) : 'senza data'}{o.arretrato ? ' · arretrato' : ''}</span>
		</label>
	{:else}
		<p class="gg-info">Nessun ordine in produzione in partenza entro il {giorno(data.fino)}.</p>
	{/each}
</div>

<iframe bind:this={telaio} class="gg-telaio" title="Studio" tabindex="-1" aria-hidden="true"></iframe>

<style>
	.gg-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 14px; flex-wrap: wrap; }
	.gg-head h1 { margin: 0; }
	.gg-lead { margin: 4px 0 0; color: var(--muted); font-size: 13.5px; }
	.gg-info { color: var(--muted); font-size: 13.5px; margin: 8px 0; }
	.gg-err { color: #b3261e; font-weight: 700; font-size: 13px; }
	.gg-ok { color: #1c7c4a; font-weight: 700; }
	.gg-fatto { margin-bottom: 14px; }
	.gg-riga { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
	.gg-g { margin: 6px 0 0; font-size: 13.5px; }
	.gg-file { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
	.gg-f { border: 1px solid var(--line); background: #fff; border-radius: 8px; padding: 6px 10px; font-size: 12.5px; cursor: pointer; }
	.gg-f:hover { border-color: var(--blue); }
	.gg-o { display: flex; gap: 12px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--line); font-size: 13.5px; }
	.gg-o:last-child { border-bottom: 0; }
	.gg-img { flex: none; width: 64px; height: 64px; background: #f3f5f8; border-radius: 8px; display: grid; place-items: center; overflow: hidden; }
	.gg-img img { max-width: 100%; max-height: 100%; }
	.gg-txt { flex: 1; min-width: 0; }
	.gg-txt em { font-style: normal; color: var(--muted); font-size: 12.5px; }
	.gg-q { flex: none; text-align: right; }
	.gg-telaio { position: fixed; left: -3000px; top: 0; width: 1200px; height: 1000px; border: 0; }
</style>
