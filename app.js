'use strict';
/* Dispensa: tutta la logica dell'app.
   1) date e testi  2) dati (Supabase oppure demo)  3) schermate  4) finestre  5) login e avvio */

const CFG = window.DISPENSA_CONFIG || {};
const DEMO = !(CFG.supabaseUrl && CFG.supabaseAnonKey);
const GIORNI_ROSSO = 10; // se lo cambi, cambia anche il "- 10" in supabase/cucine-condivise.sql
// Le chiavi sono quelle salvate nel database: se ne aggiungi una, aggiungila anche in supabase/schema.sql
const TIPI = { mensola: 'Credenza', ripiano: 'Mensole', cassetti: 'Cassetti', colonna: 'Dispensa', frigo: 'Frigo', freezer: 'Freezer', cesto: 'Cesto', cantinetta: 'Cantinetta', scatola: 'Scatola' };
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app'), fin = $('#finestra'), avvisoEl = $('#avviso');
const S = { utente: null, cucina: null, cucine: [], membri: [], spazi: [], articoli: [], storico: [], spesa: [], aperto: null };

/* ---------- 1) Date e testi ---------- */
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const oggi = () => iso(new Date());
const giorno = s => { const [a, m, g] = s.split('-').map(Number); return Date.UTC(a, m - 1, g) / 864e5; };
const mancano = scadenza => giorno(scadenza) - giorno(oggi()); // negativo = scaduto
const bella = s => { const [a, m, g] = s.split('-').map(Number); return new Date(a, m - 1, g).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', ...(a !== new Date().getFullYear() && { year: 'numeric' }) }); };
const gg = n => n === 1 ? '1 giorno' : `${n} giorni`;
const cose = n => n === 0 ? 'Vuoto' : n === 1 ? '1 articolo' : `${n} articoli`;
const numero = n => Number(n).toLocaleString('it-IT', { maximumFractionDigits: 2 });
const liscio = t => t.normalize('NFC').toLowerCase().split('').map(c => c.normalize('NFD')[0]).join('');
const eScaduto = a => !!a.scadenza && mancano(a.scadenza) < 0;
const daEliminare = a => !!a.scadenza && mancano(a.scadenza) < -GIORNI_ROSSO;

function statoScadenza(a) {
  if (!a.scadenza) return { testo: 'Senza scadenza' };
  const n = mancano(a.scadenza);
  if (n < 0) { const via = GIORNI_ROSSO + 1 + n; return { testo: `Scaduto da ${gg(-n)} (${bella(a.scadenza)}). Si elimina ${via === 1 ? 'domani' : 'tra ' + gg(via)}` }; }
  if (n <= 3) return { classe: 'presto', testo: n === 0 ? 'Scade oggi' : n === 1 ? 'Scade domani' : `Scade tra ${gg(n)}` };
  return { testo: `Scade il ${bella(a.scadenza)}` };
}

/* ---------- 2) Dati ---------- */
const sb = DEMO ? null : window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
const ok = async q => { const { data, error } = await q; if (error) throw error; return data; };
async function tutte(tabella, ordine, cucina) { // Supabase dà al massimo 1000 righe per volta
  let righe = [];
  for (;;) {
    let q = sb.from('dispensa_' + tabella).select('*').order(ordine);
    if (cucina) q = q.eq('cucina_id', cucina);
    const p = await ok(q.range(righe.length, righe.length + 999));
    righe = righe.concat(p);
    if (p.length < 1000) return righe;
  }
}

const online = {
  apri: () => ok(sb.rpc('dispensa_apri', { p_cucina: S.cucina.id })),
  async carica() {
    const id = S.cucina.id;
    const [spazi, articoli, storico, spesa] = await Promise.all([tutte('spazi', 'id', id), tutte('articoli', 'id', id), tutte('storico', 'chiave', id), tutte('spesa', 'id', id)]);
    return { spazi, articoli, storico, spesa };
  },
  // Se c'era già si aggiorna e basta: così non ricompare una cosa che un altro ha appena tolto
  salva(tab, r) {
    const q = sb.from('dispensa_' + tab), riga = { ...r, cucina_id: S.cucina.id };
    return ok((S[tab].some(x => x.id === r.id) ? q.update(riga).eq('id', r.id) : q.insert(riga)).select().single());
  },
  // Cambia solo i campi indicati: due persone possono toccare la stessa cosa senza pestarsi i piedi
  cambia: (tab, id, campi) => ok(sb.from('dispensa_' + tab).update(campi).eq('id', id).select().single()),
  finito: a => ok(sb.rpc('dispensa_finito', { p_articolo: a.id })),
  durate: (chiave, durate) => ok(sb.from('dispensa_storico').update({ durate }).eq('chiave', chiave).eq('cucina_id', S.cucina.id)),
  elimina: (tab, id) => ok(sb.from('dispensa_' + tab).delete().eq('id', id)),
  dimentica: chiave => ok(sb.from('dispensa_storico').delete().eq('chiave', chiave).eq('cucina_id', S.cucina.id))
};

const demo = {
  d: null,
  scrivi() { try { localStorage.setItem('dispensa-demo', JSON.stringify(this.d)); } catch { /* resta in memoria */ } },
  async apri() {
    if (!this.d) {
      try { this.d = JSON.parse(localStorage.getItem('dispensa-demo')); } catch { /* si riparte da zero */ }
      this.d ||= { spazi: ['mensola', 'frigo', 'freezer'].map((tipo, posizione) => ({ id: crypto.randomUUID(), nome: TIPI[tipo], tipo, posizione })), articoli: [], storico: [] };
      if (!this.d.articoli.length && !this.d.storico.length) this.esempi();
    }
    this.d.spesa ||= [];
    const prima = this.d.articoli.length;
    this.d.articoli = this.d.articoli.filter(a => !daEliminare(a));
    this.scrivi();
    return prima - this.d.articoli.length;
  },
  esempi() {
    const tra = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
    for (const [i, nome, scade, quantita, unita, { durate = [], livello = 'pieno' } = {}] of [[1, 'Pizza margherita', -3, 1, 'pz'], [1, 'Latte intero', 2, 1, 'l', { durate: [6, 7, 6] }], [1, 'Uova', 9, 6, 'pz'], [0, 'Pinoli', 90, 100, 'g'], [0, 'Pasta', 300, 2, 'pz'], [0, 'Sale', null, 1, 'kg'], [0, 'Olio d\'oliva', 200, 1, 'l', { livello: 'quasi' }], [2, 'Pinza piccola', 40, 2, 'pz']]) {
      this.d.articoli.push({ id: crypto.randomUUID(), spazio_id: this.d.spazi[i].id, nome, quantita, unita, livello, messo_il: tra(-5), scadenza: scade === null ? null : tra(scade) });
      this.d.storico.push({ chiave: nome.toLowerCase(), nome, volte: 1, durate });
    }
  },
  async carica() { return structuredClone(this.d); },
  async salva(tab, r) {
    const t = this.d[tab], i = t.findIndex(x => x.id === r.id), vecchio = t[i];
    if (i < 0) t.push(r); else t[i] = r;
    if (tab === 'articoli' && vecchio?.nome !== r.nome) {
      const chiave = r.nome.trim().toLowerCase(), s = this.d.storico.find(x => x.chiave === chiave);
      if (s) { s.volte++; s.nome = r.nome; } else this.d.storico.push({ chiave, nome: r.nome, volte: 1 });
    }
    this.scrivi();
    return { ...r };
  },
  async cambia(tab, id, campi) {
    const x = this.d[tab].find(y => y.id === id);
    Object.assign(x, campi);
    this.scrivi();
    return { ...x };
  },
  async finito(a) {
    await this.elimina('articoli', a.id);
    const s = this.d.storico.find(x => x.chiave === chiaveDi(a.nome));
    if (s && durataUtile(a)) s.durate = [...(s.durate || []), giorniDa(a.messo_il)].slice(-8);
    this.scrivi();
  },
  async durate(chiave, durate) { const s = this.d.storico.find(x => x.chiave === chiave); if (s) s.durate = durate; this.scrivi(); },
  async elimina(tab, id) {
    this.d[tab] = this.d[tab].filter(x => x.id !== id);
    if (tab === 'spazi') this.d.articoli = this.d.articoli.filter(a => a.spazio_id !== id);
    this.scrivi();
  },
  async dimentica(chiave) { this.d.storico = this.d.storico.filter(s => s.chiave !== chiave); this.scrivi(); }
};
const dati = DEMO ? demo : online;

function metti(tab, r) { const i = S[tab].findIndex(x => x.id === r.id); if (i < 0) S[tab].push(r); else S[tab][i] = r; }
async function salvaArticolo(a) {
  const nuovo = await dati.salva('articoli', a);
  metti('articoli', nuovo);
  const chiave = nuovo.nome.trim().toLowerCase(), s = S.storico.find(x => x.chiave === chiave);
  if (s) { s.nome = nuovo.nome; s.volte++; } else S.storico.push({ chiave, nome: nuovo.nome, volte: 1 });
}

/* Le cucine: ognuno può stare in più di una; quella aperta la ricorda il browser */
const ricordaCucina = id => { try { localStorage.setItem('dispensa-cucina', id); } catch { /* si riapre la prima */ } };
async function caricaCucine() {
  const [cucine, membri] = await Promise.all([tutte('cucine', 'creato'), tutte('membri', 'entrato')]);
  let ultima = null;
  try { ultima = localStorage.getItem('dispensa-cucina'); } catch { /* si apre la prima */ }
  Object.assign(S, { cucine, membri, cucina: cucine.find(c => c.id === ultima) || cucine[0] || null });
}
async function creaCucina(nome) { ricordaCucina(await ok(sb.rpc('dispensa_crea', { p_nome: nome }))); }
async function entraInCucina(codice) {
  const id = await ok(sb.rpc('dispensa_entra', { p_codice: codice }));
  if (!id) throw errore('Codice sbagliato. Controllalo con chi te l\'ha dato.');
  ricordaCucina(id);
}
// Quello che hai scelto registrandoti: nome della cucina nuova oppure codice d'invito
async function primaCucina() {
  const { cucina, codice } = S.utente.user_metadata || {};
  if (!cucina && !codice) return '';
  let problema = '';
  try { if (codice) await entraInCucina(codice); else await creaCucina(cucina); }
  catch (e) { if (!e.semplice) throw e; problema = e.semplice; }
  S.utente = (await ok(sb.auth.updateUser({ data: { cucina: null, codice: null } }))).user;
  if (!problema) await caricaCucine();
  return problema;
}

let ultimoCarico = 0;
async function ricarica(piano = false) {
  if (!DEMO) {
    const prima = S.cucina?.id;
    await caricaCucine();
    const problema = S.cucina ? '' : await primaCucina();
    if (!S.cucina) return disegnaInizio(problema);
    if (prima && prima !== S.cucina.id) S.aperto = null;
  }
  const via = await dati.apri(), nuovi = await dati.carica();
  const uguale = piano && JSON.stringify(nuovi) === JSON.stringify({ spazi: S.spazi, articoli: S.articoli, storico: S.storico, spesa: S.spesa });
  Object.assign(S, nuovi);
  ultimoCarico = Date.now();
  if (!uguale) disegna();
  if (via) avviso(via === 1 ? 'Eliminato 1 articolo scaduto da più di 10 giorni' : `Eliminati ${via} articoli scaduti da più di 10 giorni`);
}
async function cambiaCucina(id) {
  ricordaCucina(id);
  S.aperto = null;
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* anteprima */ }
  await ricarica();
  scrollTo(0, 0);
}

/* Quanto manca: il livello lo segna chi usa la cosa, la durata abituale la impara l'app da "Finito" */
const LIVELLI = { pieno: 'Pieno', meta: 'A metà', quasi: 'Quasi finito' };
const chiaveDi = nome => nome.trim().toLowerCase();
const giorniDa = s => giorno(oggi()) - giorno(s);
const durataUtile = a => giorniDa(a.messo_il) > 0 && !eScaduto(a);
const conLivello = a => a.unita !== 'pz' || Number(a.quantita) <= 1;
function durataSolita(nome) { // la mediana, da almeno 2 confezioni finite
  const d = [...(S.storico.find(s => s.chiave === chiaveDi(nome))?.durate || [])].sort((a, b) => a - b), n = d.length;
  return n < 2 ? null : Math.round((d[(n - 1) >> 1] + d[n >> 1]) / 2);
}
function forseFinito(a) {
  if (a.livello === 'quasi' || eScaduto(a)) return null;
  const solito = durataSolita(a.nome);
  if (!solito) return null;
  const parte = a.livello === 'meta' ? 0.5 : 1; // riparte dal giorno in cui qualcuno ha segnato il livello
  return giorniDa(a.livello_il || a.messo_il) >= solito * parte * 0.8 ? solito : null;
}
const staFinendo = a => (conLivello(a) && a.livello === 'quasi') || !!forseFinito(a);
// Va nella lista se sta finendo e non ce n'è un'altra confezione buona
const daRicomprare = a => staFinendo(a) && !eScaduto(a) && !a.no_spesa
  && !S.articoli.some(b => b.id !== a.id && chiaveDi(b.nome) === chiaveDi(a.nome) && !staFinendo(b) && !eScaduto(b));
function listaSpesa() {
  const scritte = S.spesa.map(s => ({ ...s, tipo: 'scritta' })), viste = new Set(S.spesa.map(s => chiaveDi(s.nome)));
  for (const a of S.articoli) {
    if (viste.has(chiaveDi(a.nome)) || !daRicomprare(a)) continue;
    viste.add(chiaveDi(a.nome));
    scritte.push({ id: a.id, nome: a.nome, quantita: a.quantita, unita: a.unita, spazio_id: a.spazio_id, preso: false, tipo: a.livello === 'quasi' ? 'segnata' : 'stimata' });
  }
  return scritte.sort((a, b) => a.preso - b.preso || a.nome.localeCompare(b.nome, 'it'));
}
async function scriviSpesa(nome, preso = false, da = null) {
  const c = chiaveDi(nome), gia = S.spesa.find(s => chiaveDi(s.nome) === c);
  if (gia) return gia;
  const m = da || S.articoli.find(a => chiaveDi(a.nome) === c) || {};
  const riga = { id: crypto.randomUUID(), nome: nome.trim(), quantita: Number(m.quantita) || 1, unita: m.unita || 'pz', spazio_id: S.spazi.some(s => s.id === m.spazio_id) ? m.spazio_id : null, preso };
  try { const nuova = await dati.salva('spesa', riga); S.spesa.push(nuova); return nuova; }
  catch (e) { if (e?.code !== '23505') throw e; await ricarica(true); return null; } // l'ha appena scritta un altro
}

/* I suggerimenti: prima i nomi che iniziano così, poi quelli con una parola che inizia così */
function suggerisci(testo) {
  const q = liscio(testo.trim());
  if (!q) return [];
  return S.storico.map(s => {
    const n = liscio(s.nome);
    const p = n.startsWith(q) ? 0 : n.search(new RegExp('[\\s\'(-]' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))) + 1 || -1;
    return { ...s, p };
  }).filter(s => s.p >= 0)
    .sort((a, b) => (a.p > 0) - (b.p > 0) || b.volte - a.volte || a.nome.localeCompare(b.nome, 'it'))
    .slice(0, 6)
    .map(s => ({ ...s, html: esc(s.nome.slice(0, s.p)) + '<b>' + esc(s.nome.slice(s.p, s.p + q.length)) + '</b>' + esc(s.nome.slice(s.p + q.length)) }));
}

/* ---------- 3) Schermate ---------- */
let timerAvviso;
function avviso(testo, ...azioni) { // azioni: etichetta, funzione, etichetta, funzione…
  clearTimeout(timerAvviso);
  avvisoEl.innerHTML = `<span>${esc(testo)}</span>` + azioni.filter((_, i) => i % 2 === 0).map(x => `<button type="button">${esc(x)}</button>`).join('');
  avvisoEl.hidden = false;
  avvisoEl.querySelectorAll('button').forEach((b, i) => { b.onclick = () => { avvisoEl.hidden = true; azioni[i * 2 + 1](); }; });
  timerAvviso = setTimeout(() => { avvisoEl.hidden = true; }, azioni.length ? 9000 : 6000);
}
function spiega(e) {
  const m = String(e?.message || e);
  console.error(e);
  if (/invalid login/i.test(m)) return 'Email o password sbagliate.';
  if (/not confirmed/i.test(m)) return 'Conferma prima l\'account dal link che ti è arrivato per email.';
  if (/already registered/i.test(m)) return 'Questa email ha già un account. Accedi.';
  if (/rate limit|security purposes/i.test(m)) return 'Troppe email richieste. Aspetta un po\' e riprova.';
  if (/at least|weak/i.test(m)) return 'La password è troppo debole. Usa almeno 8 caratteri.';
  if (/different from the old/i.test(m)) return 'Scegli una password diversa da quella vecchia.';
  if (/fetch|network|load failed/i.test(m)) return 'Non riesco a collegarmi. Controlla la connessione e riprova.';
  if (/troppi codici/i.test(m)) return 'Troppi codici sbagliati. Riprova tra un\'ora.';
  if (/solo chi gestisce|già in 10/i.test(m)) return m + '.';
  if (e?.code === 'PGRST116' || e?.code === '23503') { setTimeout(() => ricarica().catch(() => {}), 0); return 'Qualcun altro l\'ha appena tolto.'; }
  if (/dispensa_|schema cache/i.test(m)) return 'Il database non è pronto. Esegui i file della cartella supabase, come spiegato in LEGGIMI.md.';
  return 'Non ha funzionato: ' + m;
}
const prova = async f => { try { await f(); return true; } catch (e) { avviso(e.semplice || spiega(e)); return false; } };

function disegna() {
  // Gli articoli troppo vecchi non si vedono mai, anche se il database li toglie alla prossima apertura
  S.articoli = S.articoli.filter(a => !daEliminare(a));
  const s = S.spazi.find(x => x.id === S.aperto);
  if (S.aperto === 'tutto') disegnaTutto(); else if (S.aperto === 'spesa') disegnaSpesa(); else if (S.aperto === 'cucina' && !DEMO) disegnaCucina(); else if (s) disegnaSpazio(s); else { S.aperto = null; disegnaHome(); }
}

/* I disegni dei mobili: le forme sono in style.css */
const pezzi = (classe, n) => `<span class="${classe}"></span>`.repeat(n);
const DISEGNI = {
  mensola: pezzi('anta', 3), frigo: pezzi('anta', 2), freezer: pezzi('anta', 3), cassetti: pezzi('anta', 4), colonna: pezzi('anta', 2),
  ripiano: `<span class="asse">${pezzi('roba', 5)}</span>`.repeat(2),
  cesto: `<span class="frutta">${pezzi('mela', 5)}</span><span class="vimini"></span>`,
  cantinetta: `<span class="bottiglie">${pezzi('fondo', 12)}</span><span class="anta"></span>`,
  scatola: '<span class="falda"></span><span class="falda"></span><span class="cartone"></span>'
};
const disegno = (tipo, extra = '') => `<span class="corpo" aria-hidden="true">${DISEGNI[tipo]}${extra}</span>`;

function disegnaHome() {
  document.title = 'Dispensa';
  const spazi = [...S.spazi].sort((a, b) => a.posizione - b.posizione || a.nome.localeCompare(b.nome, 'it'));
  app.innerHTML = `
    <div class="testa"><h1>${DEMO ? 'Dispensa' : esc(S.cucina.nome)}</h1><span class="azioni">${DEMO ? '' : '<button class="btn chiaro" data-a="cucina">Condividi</button>'}<button class="btn" data-a="nuovo-spazio">Crea altra stanza</button></span></div>
    ${DEMO ? '<p class="demo">Modalità demo con qualche esempio: i dati restano solo in questo browser. Per avere gli account collega Supabase.</p>' : ''}
    <div class="strisce">${linguetta()}${strisciaSpesa()}</div>
    <ul class="cucina">${spazi.map(s => {
      const dentro = S.articoli.filter(a => a.spazio_id === s.id), male = dentro.filter(eScaduto).length;
      return `<li class="${s.tipo}"><button class="vano ${s.tipo}" data-a="apri" data-id="${s.id}">
        ${disegno(s.tipo, male ? `<span class="calamita">${male}</span>` : '')}
        <span class="targa"><b>${esc(s.nome)}</b><span>${cose(dentro.length)}</span>${male ? `<span class="male">, ${male === 1 ? '1 scaduto' : male + ' scaduti'}</span>` : ''}</span>
      </button></li>`;
    }).join('') || '<li class="vuota">Non hai stanze. Creane una con il pulsante in alto.</li>'}</ul>
    ${DEMO ? '' : `<p class="piede"><span>${esc(S.utente.email)}</span><button class="link" data-a="cucina">Le tue cucine</button><button class="link" data-a="esci">Esci</button></p>`}`;
}

// La striscia in home che porta alla libreria
function linguetta() {
  if (!S.articoli.length) return '';
  const prossimo = S.articoli.filter(a => a.scadenza && !eScaduto(a)).sort(perScadenza)[0];
  return `<button class="libreria" data-a="tutto"><b>Tutto quello che hai</b><span>${cose(S.articoli.length)}${prossimo ? `. Prossima scadenza: ${esc(prossimo.nome)}, ${bella(prossimo.scadenza)}` : ''}</span></button>`;
}
function strisciaSpesa() {
  const l = listaSpesa().filter(x => !x.preso);
  return `<button class="libreria spesa" data-a="spesa"><b>Lista della spesa</b><span>${l.length ? esc(l.slice(0, 3).map(x => x.nome).join(', ')) + (l.length > 3 ? ` e ${l.length === 4 ? 'un\'altra cosa' : `altre ${l.length - 3}`}` : '') : 'Non manca niente'}</span></button>`;
}
const perScadenza = (a, b) => (a.scadenza || '9999').localeCompare(b.scadenza || '9999') || a.nome.localeCompare(b.nome, 'it');

function riga(a, dove) {
  const st = statoScadenza(a), pz = a.unita === 'pz', solito = forseFinito(a), liv = a.livello || 'pieno';
  return `<li class="${eScaduto(a) ? 'scaduto' : ''}" data-id="${a.id}">
    <button class="voce" data-a="modifica" aria-label="Modifica ${esc(a.nome)}. ${st.testo}"><b>${esc(a.nome)}</b><span class="${st.classe || ''}">${st.testo}</span>${solito ? `<span class="presto">Forse sta finendo: di solito dura ${gg(solito)}</span>` : ''}<span>${dove ? esc(dove) + ', messo' : 'Messo'} il ${bella(a.messo_il)}</span></button>
    <span class="quanto">${pz ? `<button data-a="meno" aria-label="Togli uno: ${esc(a.nome)}" ${a.quantita <= 1 ? 'disabled' : ''}>−</button><output>${numero(a.quantita)}</output><button data-a="piu" aria-label="Aggiungi uno: ${esc(a.nome)}">+</button>` : `<span class="misura">${numero(a.quantita)} ${a.unita}</span>`}</span>
    ${conLivello(a) ? `<button class="livello ${liv}" data-a="livello" aria-label="${esc(a.nome)}: ${LIVELLI[liv]}. Tocca per cambiare"><i></i>${LIVELLI[liv]}</button>` : ''}
    <button class="finito" data-a="finito" aria-label="Finito: ${esc(a.nome)}">Finito</button></li>`;
}

function disegnaSpazio(s) {
  document.title = s.nome + ' | Dispensa';
  const lista = S.articoli.filter(a => a.spazio_id === s.id).sort(perScadenza);
  app.innerHTML = `<div class="interno ${s.tipo}">
    <div class="sopra"><button class="link" data-a="home">Torna alla cucina</button>
      <span class="azioni"><button class="link" data-a="rinomina">Modifica</button><button class="link" data-a="via-spazio">Elimina</button></span></div>
    <div class="testa"><h1>${esc(s.nome)}</h1><button class="btn" data-a="aggiungi">Aggiungi</button></div>
    ${lista.length ? `<ul class="ripiani">${lista.map(a => riga(a)).join('')}</ul>` : `<div class="niente"><b>Qui non c'è ancora niente</b><p>Premi Aggiungi e scrivi nome, scadenza e quantità.</p></div>`}
  </div>`;
}

/* La libreria: tutti gli articoli di tutte le stanze, dal più urgente */
let filtro = '';
function disegnaTutto() {
  document.title = 'Tutto quello che hai | Dispensa';
  app.innerHTML = `<div class="interno tutto">
    <div class="sopra"><button class="link" data-a="home">Torna alla cucina</button></div>
    <h1>Tutto quello che hai</h1>
    <label class="trova" for="trova">Cerca</label><input id="trova" type="search" autocomplete="off" placeholder="Nome o stanza" value="${esc(filtro)}">
    <div id="gruppi"></div></div>`;
  $('#trova').oninput = e => { filtro = e.target.value; gruppi(); };
  gruppi();
}
function gruppi() {
  const nomi = Object.fromEntries(S.spazi.map(s => [s.id, s.nome])), q = liscio(filtro.trim());
  const lista = S.articoli.filter(a => liscio(a.nome).includes(q) || liscio(nomi[a.spazio_id] || '').includes(q)).sort(perScadenza);
  const in7 = a => mancano(a.scadenza) <= 7;
  $('#gruppi').innerHTML = [
    ['Scaduti', eScaduto], ['Entro 7 giorni', a => a.scadenza && !eScaduto(a) && in7(a)],
    ['Più avanti', a => a.scadenza && !eScaduto(a) && !in7(a)], ['Senza scadenza', a => !a.scadenza]
  ].map(([t, f]) => [t, lista.filter(f)]).filter(g => g[1].length)
    .map(([t, l]) => `<h2>${t} <span>${l.length}</span></h2><ul class="ripiani">${l.map(a => riga(a, nomi[a.spazio_id])).join('')}</ul>`).join('')
    || `<div class="niente"><b>${S.articoli.length ? 'Nessun articolo trovato' : 'Non hai ancora niente'}</b><p>${S.articoli.length ? 'Prova con un altro nome.' : 'Apri una stanza e premi Aggiungi.'}</p></div>`;
}

/* La lista della spesa: quello che sta finendo ci arriva da solo, il resto lo scrivi tu */
let inSpesa = '';
function disegnaSpesa() {
  document.title = 'Lista della spesa | Dispensa';
  const lista = listaSpesa(), presi = lista.filter(x => x.preso).length;
  const perche = { scritta: '', segnata: 'Quasi finito', stimata: 'Forse sta finendo' };
  app.innerHTML = `<div class="interno tutto">
    <div class="sopra"><button class="link" data-a="home">Torna alla cucina</button></div>
    <h1>Lista della spesa</h1>
    <form class="scrivi"><div class="cerca"><label for="s-nome">Cosa manca?</label>
      <input id="s-nome" maxlength="80" autocomplete="off" autocapitalize="sentences" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="s-sugg" value="${esc(inSpesa)}">
      <ul class="sugg" id="s-sugg" role="listbox" aria-label="Già comprati" hidden></ul></div><button class="btn" type="submit">Scrivi</button></form>
    ${lista.length ? `<ul class="ripiani lista">${lista.map(x => `<li data-id="${x.id}" class="${x.preso ? 'preso' : ''}">
      <button class="spunta" data-a="spunta" role="checkbox" aria-checked="${x.preso}"><i></i><span><b>${esc(x.nome)}</b>${perche[x.tipo] ? `<small>${perche[x.tipo]}</small>` : ''}</span></button>
      ${x.tipo === 'stimata' ? '<button class="finito" data-a="ancora">Ce n\'è ancora</button>' : `<button class="finito" data-a="via-spesa" aria-label="Togli ${esc(x.nome)} dalla lista">Togli</button>`}</li>`).join('')}</ul>
      ${presi ? `<button class="btn aposto" data-a="a-posto">Metti a posto (${presi})</button>` : '<p class="nota">Spunta quello che compri. Poi lo rimetti in dispensa tutto insieme.</p>'}`
      : '<div class="niente"><b>Non manca niente</b><p>Quello che segni "Quasi finito" arriva qui da solo.</p></div>'}
  </div>`;
  const f = $('.scrivi', app), campo = $('#s-nome');
  suggerimenti(campo, $('#s-sugg'), () => f.requestSubmit());
  const cerca = campo.oninput;
  campo.oninput = e => { inSpesa = campo.value; cerca(e); };
  f.onsubmit = async e => {
    e.preventDefault();
    const nome = campo.value.trim().replace(/\s+/g, ' ');
    if (!nome) return;
    if (await prova(() => scriviSpesa(nome))) { inSpesa = ''; disegna(); $('#s-nome')?.focus(); }
  };
}

function finestraAPosto() {
  const presi = S.spesa.filter(s => s.preso);
  if (!S.spazi.length) return avviso('Prima crea una stanza dove metterli.');
  finestra('Metti a posto', presi.map((s, i) => `<fieldset class="cosa"><legend>${esc(s.nome)}</legend>
    <div><label for="p-s${i}">Scadenza</label><input id="p-s${i}" name="scadenza${i}" type="date" min="${oggi()}"></div>
    <div class="due"><div><label for="p-q${i}">Quantità${s.unita === 'pz' ? '' : ` (${s.unita})`}</label><input id="p-q${i}" name="quantita${i}" inputmode="decimal" required value="${String(s.quantita).replace('.', ',')}"></div>
    <div><label for="p-d${i}">Dove</label><select id="p-d${i}" name="dove${i}">${S.spazi.map(x => `<option value="${x.id}" ${x.id === s.spazio_id ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></div></div></fieldset>`).join('') + '<p class="nota">Lascia vuota la scadenza se non ce l\'ha.</p>' + tasti('Metti a posto'), async d => {
    const nuovi = presi.map((s, i) => {
      const quantita = Number(d.get('quantita' + i).trim().replace(',', '.'));
      if (!(quantita > 0 && quantita < 1e6)) throw errore(`Controlla la quantità di ${s.nome}.`);
      return [s, { id: crypto.randomUUID(), nome: s.nome, quantita, unita: s.unita, livello: 'pieno', messo_il: oggi(), scadenza: d.get('scadenza' + i) || null, spazio_id: d.get('dove' + i) }];
    });
    for (const [s, a] of nuovi) { // uno alla volta: se la rete cade, quelli già sistemati non si ripetono
      if (!S.spesa.some(x => x.id === s.id)) continue;
      await salvaArticolo(a);
      await dati.elimina('spesa', s.id);
      S.spesa = S.spesa.filter(x => x.id !== s.id);
    }
    avviso(nuovi.length === 1 ? `${nuovi[0][0].nome}: di nuovo in dispensa` : `${nuovi.length} cose di nuovo in dispensa`);
  });
}

/* La cucina: codice d'invito, chi c'è dentro, le altre cucine */
function disegnaCucina() {
  const c = S.cucina, io = S.utente.id, dentro = S.membri.filter(m => m.cucina_id === c.id);
  const capo = dentro[0]?.user_id, gestisco = capo === io;
  document.title = c.nome + ' | Dispensa';
  app.innerHTML = `<div class="interno cucinetta">
    <div class="sopra"><button class="link" data-a="home">Torna alla cucina</button>
      <span class="azioni"><button class="link" data-a="nome-cucina">Rinomina</button><button class="link" data-a="lascia">Lascia</button></span></div>
    <h1>${esc(c.nome)}</h1>
    <section class="foglio"><h2>Codice d'invito</h2>
      <p class="codice" aria-label="${c.codice.split('').join(' ')}">${esc(c.codice)}</p>
      <p>Chi lo inserisce dal suo account vede e modifica tutto quello che c'è in questa cucina. Dallo solo a chi vuoi far entrare.</p>
      <div class="azioni"><button class="btn" data-a="copia">Copia codice</button>${gestisco ? '<button class="btn chiaro" data-a="cambia-codice">Cambia codice</button>' : ''}</div></section>
    <section class="foglio"><h2>Chi c'è</h2><ul class="gente">${dentro.map(m => `<li data-id="${m.user_id}"><span><b>${esc(m.email)}</b>${[m.user_id === io && 'tu', m.user_id === capo && 'gestisce la cucina'].filter(Boolean).map(x => `<small>${x}</small>`).join('')}</span>${gestisco && m.user_id !== io ? '<button class="link" data-a="togli">Togli</button>' : ''}</li>`).join('')}</ul></section>
    <section class="foglio"><h2>Le tue cucine</h2><ul class="gente">${S.cucine.map(x => `<li data-id="${x.id}"><span><b>${esc(x.nome)}</b><small>${S.membri.filter(m => m.cucina_id === x.id).length === 1 ? '1 persona' : S.membri.filter(m => m.cucina_id === x.id).length + ' persone'}</small></span>${x.id === c.id ? '<small>Aperta ora</small>' : '<button class="btn chiaro" data-a="apri-cucina">Apri</button>'}</li>`).join('')}</ul>
      <div class="azioni"><button class="btn" data-a="con-codice">Entra con un codice</button><button class="btn chiaro" data-a="nuova-cucina">Crea un'altra cucina</button></div></section>
  </div>`;
}

const campoCodice = (id, extra = '') => `<div ${extra}><label for="${id}">Codice d'invito</label><input id="${id}" name="codice" class="maiuscolo" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false"><p class="nota">Sei lettere. Chi è già nella cucina vedrà la tua email.</p></div>`;
const campoCucina = (id, valore = '') => `<div><label for="${id}">Nome della cucina</label><input id="${id}" name="cucina" maxlength="40" autocomplete="off" placeholder="Cucina di casa" value="${esc(valore)}"></div>`;
const sceltaCucina = () => `<fieldset class="scelta"><legend>La cucina</legend><div class="tipi doppi"><label><input type="radio" name="modo" value="nuova" checked><span>Ne creo una</span></label><label><input type="radio" name="modo" value="codice"><span>Ho un codice</span></label></div></fieldset>
  <div data-per="nuova">${campoCucina('c-nome')}</div><div data-per="codice" hidden>${campoCodice('c-cod')}</div>`;
function attivaScelta(f) {
  const mostra = () => { const modo = f.elements.modo.value; f.querySelectorAll('[data-per]').forEach(d => { d.hidden = d.dataset.per !== modo; $('input', d).required = !d.hidden; }); };
  f.addEventListener('change', mostra);
  mostra();
}
const pulisciCodice = t => { const c = t.toUpperCase().replace(/[^A-Z]/g, ''); if (c.length !== 6) throw errore('Il codice è di sei lettere.'); return c; };
const pulisciNome = t => { const n = t.trim(); if (!n) throw errore('Scrivi un nome per la cucina.'); return n; };
function leggiScelta(f) {
  return f.elements.modo.value === 'codice' ? { codice: pulisciCodice(f.elements.codice.value) } : { cucina: pulisciNome(f.elements.cucina.value) };
}

// Hai un account ma nessuna cucina
function disegnaInizio(problema = '') {
  document.title = 'Dispensa';
  Object.assign(S, { spazi: [], articoli: [], storico: [], spesa: [], aperto: null });
  app.innerHTML = `<section class="accesso"><h1>Scegli la cucina</h1><p>Creane una nuova, oppure entra in quella di qualcun altro con il suo codice.</p>
    <form>${sceltaCucina()}<p class="errore" role="alert" ${problema ? '' : 'hidden'}>${esc(problema)}</p><button class="btn" type="submit">Continua</button></form>
    <p class="piede"><span>${esc(S.utente.email)}</span><button class="link" data-a="esci">Esci</button></p></section>`;
  const f = $('form', app), err = $('.errore', f), b = $('.btn', f);
  attivaScelta(f);
  f.onsubmit = async e => {
    e.preventDefault();
    b.disabled = true; err.hidden = true;
    try { const s = leggiScelta(f); if (s.codice) await entraInCucina(s.codice); else await creaCucina(s.cucina); await ricarica(); }
    catch (x) { err.textContent = x.semplice || spiega(x); err.hidden = false; }
    b.disabled = false;
  };
}

const finestraCucina = {
  codice: () => finestra('Entra con un codice', campoCodice('f-cod') + tasti('Entra'), async d => { await entraInCucina(pulisciCodice(d.get('codice'))); S.aperto = null; await ricarica(); avviso(`Sei entrato in ${S.cucina.nome}`); }),
  nuova: () => finestra('Crea un\'altra cucina', campoCucina('f-cuc') + tasti('Crea'), async d => { await creaCucina(pulisciNome(d.get('cucina'))); S.aperto = null; await ricarica(); }),
  nome: () => finestra('Rinomina la cucina', campoCucina('f-cuc', S.cucina.nome) + tasti('Salva'), async d => { const nome = pulisciNome(d.get('cucina')); await ok(sb.from('dispensa_cucine').update({ nome }).eq('id', S.cucina.id).select().single()); S.cucina.nome = nome; }),
  cambia: () => finestra('Cambiare il codice?', `<p>Quello di adesso smette di funzionare. Chi è già dentro resta.</p>${tasti('Cambia codice')}`, async () => { S.cucina.codice = await ok(sb.rpc('dispensa_nuovo_codice', { p_cucina: S.cucina.id })); }),
  togli: m => finestra('Togliere questa persona?', `<p>${esc(m.email)} non vedrà più la cucina. Cambia anche il codice, così non può rientrare.</p>${tasti('Togli', 'rosso')}`, async () => { await ok(sb.rpc('dispensa_esci', { p_cucina: S.cucina.id, p_utente: m.user_id })); await caricaCucine(); }),
  lascia: () => {
    const soli = S.membri.filter(m => m.cucina_id === S.cucina.id).length === 1;
    finestra(`Lasciare ${S.cucina.nome}?`, `<p>${soli ? 'Ci sei solo tu: si elimina la cucina con tutto quello che c\'è dentro.' : 'Le altre persone continuano a usarla. Per rientrare ti servirà il codice.'}</p>${tasti(soli ? 'Elimina cucina' : 'Lascia', 'rosso')}`, async () => {
      await ok(sb.rpc('dispensa_esci', { p_cucina: S.cucina.id, p_utente: S.utente.id }));
      S.aperto = null;
      await ricarica();
    });
  }
};

function vai(id, cronologia = true) {
  S.aperto = id;
  if (id === 'tutto') filtro = '';
  if (cronologia) { try { history.pushState(null, '', id ? '#' + id : location.pathname + location.search); } catch { /* anteprima */ } }
  disegna();
  scrollTo(0, 0);
}
addEventListener('popstate', () => { if (!DEMO && !S.cucina) return; if (fin.open) fin.close(); vai(location.hash.slice(1) || null, false); });

const inCorso = new Set();
app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const id = b.closest('[data-id]')?.dataset.id, art = S.articoli.find(a => a.id === id), spazio = S.spazi.find(s => s.id === S.aperto);
  const cambia = async d => {
    if (inCorso.has(id)) return;
    inCorso.add(id);
    const q = Number(art.quantita) + d;
    if (q > 0) await prova(async () => { metti('articoli', await dati.cambia('articoli', id, { quantita: q })); });
    inCorso.delete(id);
    disegna();
    $(`[data-id="${id}"] [data-a="${b.dataset.a}"]`)?.focus();
  };
  ({
    apri() {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return vai(id);
      b.classList.add('aperto');
      setTimeout(() => vai(id), 380);
    },
    home: () => vai(null),
    tutto: () => vai('tutto'),
    spesa: () => vai('spesa'),
    cucina: () => vai('cucina'),
    copia: async () => { try { await navigator.clipboard.writeText(S.cucina.codice); avviso('Codice copiato'); } catch { avviso('Non riesco a copiarlo: scrivilo a mano.'); } },
    'cambia-codice': () => finestraCucina.cambia(),
    'nome-cucina': () => finestraCucina.nome(),
    'con-codice': () => finestraCucina.codice(),
    'nuova-cucina': () => finestraCucina.nuova(),
    lascia: () => finestraCucina.lascia(),
    togli: () => finestraCucina.togli(S.membri.find(m => m.cucina_id === S.cucina.id && m.user_id === id)),
    'apri-cucina': () => prova(() => cambiaCucina(id)),
    'nuovo-spazio': () => finestraSpazio(),
    rinomina: () => finestraSpazio(spazio),
    'via-spazio': () => finestraElimina(spazio),
    aggiungi: () => finestraArticolo(null, spazio),
    modifica: () => finestraArticolo(art, S.spazi.find(s => s.id === art.spazio_id)),
    meno: () => cambia(-1),
    piu: () => cambia(1),
    livello: () => prova(async () => {
      const giro = ['pieno', 'meta', 'quasi'], livello = giro[(giro.indexOf(art.livello || 'pieno') + 1) % 3];
      metti('articoli', await dati.cambia('articoli', id, { livello, livello_il: oggi(), no_spesa: false }));
      disegna();
      $(`[data-id="${id}"] [data-a="livello"]`)?.focus();
    }),
    finito: () => prova(async () => {
      if (inCorso.has(id)) return;
      inCorso.add(id);
      try {
        const lista = daRicomprare(art), chiave = chiaveDi(art.nome), s = S.storico.find(x => x.chiave === chiave), prima = s?.durate || [];
        await dati.finito(art);
        S.articoli = S.articoli.filter(a => a.id !== id);
        if (s && durataUtile(art)) s.durate = [...prima, giorniDa(art.messo_il)].slice(-8);
        let scritta = null;
        const ricompra = async () => { const c = S.spesa.some(x => chiaveDi(x.nome) === chiave); const n = await scriviSpesa(art.nome, false, art); if (!c) scritta = n; };
        if (lista) await ricompra();
        disegna();
        const annulla = () => prova(async () => {
          await salvaArticolo(art);
          if (s) { await dati.durate(chiave, prima); s.durate = prima; }
          if (scritta) { await dati.elimina('spesa', scritta.id); S.spesa = S.spesa.filter(x => x.id !== scritta.id); }
          disegna();
        });
        if (lista) avviso(`${art.nome}: finito, resta nella spesa`, 'Annulla', annulla);
        else avviso(`${art.nome}: finito`, 'Da ricomprare', () => prova(async () => { await ricompra(); disegna(); avviso(`${art.nome}: nella lista della spesa`); }), 'Annulla', annulla);
      } finally { inCorso.delete(id); }
    }),
    spunta: () => prova(async () => {
      const s = S.spesa.find(x => x.id === id);
      if (s) metti('spesa', await dati.cambia('spesa', id, { preso: !s.preso })); else await scriviSpesa(art.nome, true, art);
      disegna();
    }),
    'via-spesa': () => prova(async () => {
      const s = S.spesa.find(x => x.id === id), nome = s ? s.nome : art.nome;
      if (s) { await dati.elimina('spesa', id); S.spesa = S.spesa.filter(x => x.id !== id); }
      for (const a of S.articoli.filter(x => chiaveDi(x.nome) === chiaveDi(nome) && daRicomprare(x))) metti('articoli', await dati.cambia('articoli', a.id, { no_spesa: true }));
      disegna();
    }),
    ancora: () => prova(async () => { metti('articoli', await dati.cambia('articoli', id, { livello_il: oggi() })); disegna(); }),
    'a-posto': () => finestraAPosto(),
    esci: () => prova(async () => { const { error } = await sb.auth.signOut({ scope: 'local' }); if (error) throw error; })
  })[b.dataset.a]?.();
});

/* ---------- 4) Finestre ---------- */
function finestra(titolo, html, invia) {
  fin.innerHTML = `<h2 id="fin-titolo">${esc(titolo)}</h2><form>${html}</form>`;
  const f = $('form', fin);
  f.insertAdjacentHTML('beforeend', '<p class="errore" role="alert" hidden></p>');
  f.append($('.fine', f));
  $('[data-chiudi]', f).onclick = () => fin.close();
  f.onsubmit = async e => {
    e.preventDefault();
    const b = $('[type=submit]', f), err = $('.errore', f);
    if (b.disabled) return;
    b.disabled = true; err.hidden = true;
    try { await invia(new FormData(f)); fin.close(); if (DEMO || S.cucina) disegna(); }
    catch (x) { err.textContent = x.semplice || spiega(x); err.hidden = false; }
    b.disabled = false;
  };
  fin.showModal();
  return f;
}
const tasti = (si, classe = '') => `<div class="fine"><button type="button" class="btn chiaro" data-chiudi>Annulla</button><button type="submit" class="btn ${classe}">${si}</button></div>`;
const errore = t => Object.assign(new Error(t), { semplice: t });

function finestraSpazio(s) {
  const f = finestra(s ? 'Modifica stanza' : 'Crea altra stanza', `
    <fieldset><legend>Che cos'è?</legend><div class="tipi">${Object.entries(TIPI).map(([k, n]) => `<label><input type="radio" name="tipo" value="${k}" ${k === (s?.tipo || 'cassetti') ? 'checked' : ''}><span><i class="mini ${k}">${disegno(k)}</i>${n}</span></label>`).join('')}</div></fieldset>
    <div><label for="f-nome">Nome</label><input id="f-nome" name="nome" maxlength="40" required autocomplete="off" value="${esc(s?.nome || '')}"></div>
    ${tasti(s ? 'Salva' : 'Crea')}`, async d => {
    const nome = d.get('nome').trim();
    if (!nome) throw errore('Scrivi un nome.');
    metti('spazi', await dati.salva('spazi', s ? { ...s, nome, tipo: d.get('tipo') } : { id: crypto.randomUUID(), nome, tipo: d.get('tipo'), posizione: Math.max(-1, ...S.spazi.map(x => x.posizione)) + 1 }));
  });
  const campo = $('#f-nome', f);
  if (s) return;
  // Propone "Frigo 2", "Freezer 2"… finché non scrivi un nome tuo
  let toccato = false;
  campo.oninput = () => { toccato = campo.value !== ''; };
  const proponi = () => {
    if (toccato) return;
    const base = TIPI[$('[name=tipo]:checked', f).value], usati = S.spazi.map(x => x.nome.toLowerCase());
    let n = 1, nome = base;
    while (usati.includes(nome.toLowerCase())) nome = `${base} ${++n}`;
    campo.value = nome;
  };
  f.onchange = e => { if (e.target.name === 'tipo') proponi(); };
  proponi();
}

function finestraElimina(s) {
  const n = S.articoli.filter(a => a.spazio_id === s.id).length;
  finestra(`Eliminare ${s.nome}?`, `<p>${n ? `Si ${n === 1 ? 'elimina anche l\'articolo' : `eliminano anche i ${n} articoli`} che c'è dentro.`.replace('articoli che c\'è', 'articoli che ci sono') : 'È vuoto, non perdi niente.'}</p>${tasti('Elimina', 'rosso')}`, async () => {
    await dati.elimina('spazi', s.id);
    S.spazi = S.spazi.filter(x => x.id !== s.id);
    S.articoli = S.articoli.filter(a => a.spazio_id !== s.id);
    S.aperto = null;
    history.replaceState(null, '', location.pathname + location.search);
  });
}

function finestraArticolo(a, spazio) {
  const f = finestra(a ? 'Modifica' : `Aggiungi in ${spazio.nome}`, `
    <div class="cerca"><label for="f-nome">Nome</label>
      <input id="f-nome" name="nome" maxlength="80" required autocomplete="off" autocapitalize="sentences" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="f-sugg" value="${esc(a?.nome || '')}">
      <ul class="sugg" id="f-sugg" role="listbox" aria-label="Già comprati" hidden></ul></div>
    <div><label for="f-scad">Scadenza</label><input id="f-scad" name="scadenza" type="date" value="${a?.scadenza || ''}"><p class="nota">Lascia vuoto se non scade.</p></div>
    <div class="due"><div><label for="f-q">Quantità</label><input id="f-q" name="quantita" inputmode="decimal" required value="${a ? String(a.quantita).replace('.', ',') : '1'}"></div>
      <div><label for="f-u">Unità</label><select id="f-u" name="unita">${[['pz', 'pezzi'], ['g', 'grammi'], ['kg', 'chili'], ['ml', 'millilitri'], ['l', 'litri']].map(([v, t]) => `<option value="${v}" ${a?.unita === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <div><label for="f-messo">Messo il</label><input id="f-messo" name="messo_il" type="date" required value="${a?.messo_il || oggi()}"></div>
    ${a && S.spazi.length > 1 ? `<div><label for="f-sp">Dove si trova</label><select id="f-sp" name="spazio_id">${S.spazi.map(s => `<option value="${s.id}" ${s.id === a.spazio_id ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}</select></div>` : ''}
    ${tasti(a ? 'Salva' : 'Aggiungi')}`, async d => {
    const nome = d.get('nome').trim().replace(/\s+/g, ' '), quantita = Number(d.get('quantita').trim().replace(',', '.'));
    if (!nome) throw errore('Scrivi il nome dell\'alimento.');
    if (!(quantita > 0 && quantita < 1e6)) throw errore('La quantità deve essere un numero maggiore di zero.');
    const nuovo = { ...(a || { id: crypto.randomUUID() }), nome, quantita, unita: d.get('unita'), messo_il: d.get('messo_il'), scadenza: d.get('scadenza') || null, spazio_id: d.get('spazio_id') || spazio.id };
    if (daEliminare(nuovo)) throw errore('È scaduto da più di 10 giorni: verrebbe eliminato subito. Controlla la data.');
    await salvaArticolo(nuovo);
  });
  suggerimenti($('#f-nome', f), $('#f-sugg', f), () => $('#f-scad', f).focus());
}

function suggerimenti(campo, lista, dopo) {
  let voci = [], scelta = -1;
  const mostra = () => {
    lista.hidden = !voci.length;
    campo.setAttribute('aria-expanded', String(!!voci.length));
    lista.innerHTML = voci.map((v, i) => `<li role="option" id="sg${i}" aria-selected="${i === scelta}" data-i="${i}"><span>${v.html}</span><button type="button" tabindex="-1" aria-label="Non suggerire più ${esc(v.nome)}" title="Non suggerire più">×</button></li>`).join('');
    if (scelta >= 0) campo.setAttribute('aria-activedescendant', 'sg' + scelta); else campo.removeAttribute('aria-activedescendant');
  };
  const chiudi = () => { voci = []; scelta = -1; mostra(); };
  const cerca = () => { voci = suggerisci(campo.value); scelta = -1; mostra(); };
  const prendi = i => { campo.value = voci[i].nome; chiudi(); dopo(); };
  campo.oninput = cerca;
  campo.onblur = chiudi;
  campo.onkeydown = e => {
    if (!voci.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = voci.length; scelta = e.key === 'ArrowDown' ? (scelta + 1) % n : (scelta <= 0 ? n : scelta) - 1; mostra(); }
    else if (e.key === 'Enter' && scelta >= 0) { e.preventDefault(); prendi(scelta); }
    else if (e.key === 'Escape') { e.preventDefault(); chiudi(); }
  };
  lista.onmousedown = e => e.preventDefault(); // il campo non perde il fuoco mentre tocchi un suggerimento
  lista.onclick = e => {
    const li = e.target.closest('li');
    if (!li) return;
    const v = voci[li.dataset.i];
    if (!e.target.closest('button')) return prendi(+li.dataset.i);
    prova(async () => { await dati.dimentica(v.chiave); S.storico = S.storico.filter(s => s.chiave !== v.chiave); cerca(); });
  };
}

/* ---------- 5) Login e avvio ---------- */
const QUI = location.origin + location.pathname;
function disegnaAccesso(modo = 'entra', messaggio = '') {
  document.title = 'Dispensa';
  const T = {
    entra: ['Dispensa', 'Cosa c\'è in mensole, frigo e freezer, e quando scade.', 'Accedi'],
    crea: ['Crea il tuo account', 'La cucina la vedi solo tu e chi fai entrare con il codice.', 'Crea account'],
    persa: ['Password dimenticata', 'Ti mandiamo un link per sceglierne una nuova.', 'Manda il link'],
    nuova: ['Scegli la nuova password', '', 'Salva password']
  }[modo];
  const altro = { entra: [['crea', 'Crea un account'], ['persa', 'Password dimenticata']], crea: [['entra', 'Ho già un account']], persa: [['entra', 'Torna all\'accesso']], nuova: [] }[modo];
  app.innerHTML = `<section class="accesso"><h1>${T[0]}</h1>${T[1] ? `<p>${T[1]}</p>` : ''}<form>
    ${modo === 'nuova' ? '' : '<div><label for="l-e">Email</label><input id="l-e" name="email" type="email" required autocomplete="email"></div>'}
    ${modo === 'persa' ? '' : `<div><label for="l-p">Password</label><input id="l-p" name="password" type="password" required ${modo === 'entra' ? '' : 'minlength="8"'} autocomplete="${modo === 'entra' ? 'current' : 'new'}-password">${modo === 'entra' ? '' : '<p class="nota">Almeno 8 caratteri.</p>'}</div>`}
    ${modo === 'crea' ? sceltaCucina() : ''}
    <p class="esito" role="alert" ${messaggio ? '' : 'hidden'}>${esc(messaggio)}</p>
    <button class="btn" type="submit">${T[2]}</button></form>
    <div class="piede">${altro.map(([m, t]) => `<button class="link" data-m="${m}">${t}</button>`).join('')}</div></section>`;
  app.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => disegnaAccesso(b.dataset.m); });
  const f = $('form', app);
  if (modo === 'crea') attivaScelta(f);
  f.onsubmit = async e => {
    e.preventDefault();
    const email = f.email?.value.trim(), password = f.password?.value, b = $('.btn', f), esito = $('.esito', f);
    b.disabled = true; esito.hidden = true;
    try {
      if (modo === 'entra') await ok(sb.auth.signInWithPassword({ email, password }));
      if (modo === 'crea') {
        const d = await ok(sb.auth.signUp({ email, password, options: { emailRedirectTo: QUI, data: leggiScelta(f) } }));
        if (!d.session) return disegnaAccesso('entra', 'Ti abbiamo mandato un\'email: apri il link per confermare, poi accedi. Se hai già un account, accedi direttamente.');
      }
      if (modo === 'persa') { await ok(sb.auth.resetPasswordForEmail(email, { redirectTo: QUI })); return disegnaAccesso('entra', 'Se l\'account esiste, il link è in arrivo per email.'); }
      if (modo === 'nuova') { await ok(sb.auth.updateUser({ password })); recupero = false; history.replaceState(null, '', QUI); await entra(S.utente); avviso('Password salvata'); }
    } catch (x) { esito.className = 'esito errore'; esito.textContent = x.semplice || spiega(x); esito.hidden = false; }
    b.disabled = false;
  };
}

async function entra(utente) {
  S.utente = utente;
  app.innerHTML = '<p class="attesa">Apro la dispensa…</p>';
  S.aperto = /^#([0-9a-f-]{36}|tutto|cucina|spesa)$/.test(location.hash) ? location.hash.slice(1) : null;
  try { await ricarica(); }
  catch (e) {
    app.innerHTML = `<section class="accesso"><h1>La dispensa non si apre</h1><p>${esc(spiega(e))}</p><form><button class="btn">Riprova</button>${DEMO ? '' : '<button type="button" class="btn chiaro" data-a="esci">Esci</button>'}</form></section>`;
    $('form', app).onsubmit = ev => { ev.preventDefault(); entra(utente); };
  }
}

let recupero = false;
if (DEMO) entra(null);
else sb.auth.onAuthStateChange((evento, sessione) => {
  // setTimeout: dentro questa funzione Supabase non permette altre chiamate
  setTimeout(() => {
    const u = sessione?.user || null;
    if (evento === 'PASSWORD_RECOVERY') { recupero = true; S.utente = u; return disegnaAccesso('nuova'); }
    if (recupero && u) return;
    if (!u) { recupero = false; Object.assign(S, { utente: null, cucina: null, cucine: [], membri: [], spazi: [], articoli: [], storico: [], spesa: [], aperto: null }); if (fin.open) fin.close(); if (!$('.accesso form [name=email]')) { history.replaceState(null, '', QUI); disegnaAccesso(); } return; }
    if (S.utente?.id !== u.id) entra(u);
  }, 0);
});

// Dati freschi quando torni sull'app e ogni 30 secondi, così vedi cosa cambiano gli altri. Mai mentre stai scrivendo.
function aggiorna(attesa) {
  if (document.hidden || fin.open || recupero || inCorso.size || (!DEMO && !S.cucina) || /INPUT|SELECT/.test(document.activeElement?.tagName) || Date.now() - ultimoCarico < attesa) return;
  ricarica(true).catch(() => {});
}
document.addEventListener('visibilitychange', () => aggiorna(5000));
if (!DEMO) setInterval(() => aggiorna(25000), 30000);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
