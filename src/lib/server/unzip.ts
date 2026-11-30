/**
 * Lettura minima di archivi zip (pacchetti di XML dal cassetto fiscale) e di fogli Excel .xlsx (estratti conto).
 * Niente librerie: zip con `node:zlib`, xlsx letto come XML. Il vecchio formato .xls (binario) non si legge: va salvato in .xlsx o CSV.
 */
import { inflateRawSync } from 'node:zlib';

export function leggiZip(bytes: Uint8Array): Map<string, Uint8Array> {
	const out = new Map<string, Uint8Array>();
	const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let fine = -1;
	for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { fine = i; break; }
	if (fine < 0) throw new Error('Il file non è un archivio zip leggibile.');
	const quanti = v.getUint16(fine + 10, true);
	let p = v.getUint32(fine + 16, true);
	const dec = new TextDecoder();
	for (let n = 0; n < quanti && p + 46 <= bytes.length; n++) {
		if (v.getUint32(p, true) !== 0x02014b50) break;
		const metodo = v.getUint16(p + 10, true), compresso = v.getUint32(p + 20, true);
		const lNome = v.getUint16(p + 28, true), lExtra = v.getUint16(p + 30, true), lComm = v.getUint16(p + 32, true), locale = v.getUint32(p + 42, true);
		const nome = dec.decode(bytes.subarray(p + 46, p + 46 + lNome));
		p += 46 + lNome + lExtra + lComm;
		if (nome.endsWith('/')) continue;
		const da = locale + 30 + v.getUint16(locale + 26, true) + v.getUint16(locale + 28, true);
		const dati = bytes.subarray(da, da + compresso);
		if (metodo === 0) out.set(nome, dati);
		else if (metodo === 8) out.set(nome, new Uint8Array(inflateRawSync(dati)));
	}
	return out;
}

const dec = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const colonna = (rif: string) => { let n = 0; for (const c of rif.replace(/\d/g, '')) n = n * 26 + (c.charCodeAt(0) - 64); return n - 1; };

/** Primo foglio di un .xlsx -> righe di celle. I numeri restano numeri (cosi' importi e date di Excel non si confondono). */
export function leggiXlsx(bytes: Uint8Array): (string | number | null)[][] {
	const zip = leggiZip(bytes);
	const testo = (nome: string) => { const f = zip.get(nome); return f ? new TextDecoder().decode(f) : null; };
	const condivise = [...(testo('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => dec([...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
	const nomeFoglio = [...zip.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
	const foglio = nomeFoglio ? testo(nomeFoglio) : null;
	if (!foglio) throw new Error('Nel file Excel non trovo il foglio dei dati. Se è un vecchio .xls, salvalo come .xlsx o CSV.');
	const righe: (string | number | null)[][] = [];
	for (const r of foglio.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
		const riga: (string | number | null)[] = [];
		for (const c of r[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
			const rif = c[1].match(/r="([A-Z]+)\d+"/)?.[1];
			const tipo = c[1].match(/t="(\w+)"/)?.[1];
			const dentro = c[2] ?? '';
			const v = dentro.match(/<v>([\s\S]*?)<\/v>/)?.[1];
			let val: string | number | null = null;
			if (tipo === 's') val = v != null ? (condivise[+v] ?? '') : null;
			else if (tipo === 'inlineStr') val = dec([...dentro.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));
			else if (tipo === 'str' || tipo === 'b' || tipo === 'e') val = v != null ? dec(v) : null;
			else if (v != null && v !== '') { const n = Number(v); val = Number.isFinite(n) ? n : dec(v); }
			const i = rif ? colonna(rif) : riga.length;
			while (riga.length < i) riga.push(null);
			riga[i] = val;
		}
		righe.push(riga);
	}
	return righe;
}
