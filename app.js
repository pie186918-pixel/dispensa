'use strict';
/* Dispensa: tutta la logica dell'app.
   1) date e testi  2) dati (Supabase oppure demo)  3) schermate  4) finestre  5) login e avvio */

const CFG = window.DISPENSA_CONFIG || {};
const DEMO = !(CFG.supabaseUrl && CFG.supabaseAnonKey);
const GIORNI_ROSSO = 10; // se lo cambi, cambia anche il "- 10" in supabase/schema.sql
// Le chiavi sono quelle salvate nel database: se ne aggiungi una, aggiungila anche in supabase/schema.sql
const TIPI = { mensola: 'Credenza', ripiano: 'Mensole', cassetti: 'Cassetti', colonna: 'Dispensa', frigo: 'Frigo', freezer: 'Freezer', cesto: 'Cesto', cantinetta: 'Cantinetta', scatola: 'Scatola' };
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app'), fin = $('#finestra'), avvisoEl = $('#avviso');
const S = { utente: null, spazi: [], articoli: [], storico: [], aperto: null };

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
async function tutte(tabella, ordine) { // Supabase dà al massimo 1000 righe per volta
  let righe = [];
  for (;;) {
    const p = await ok(sb.from(tabella).select('*').order(ordine).range(righe.length, righe.length + 999));
    righe = righe.concat(p);
    if (p.length < 1000) return righe;
  }
}

const online = {
  apri: () => ok(sb.rpc('dispensa_apri')),
  async carica() {
    const [spazi, articoli, storico] = await Promise.all([tutte('dispensa_spazi', 'id'), tutte('dispensa_articoli', 'id'), tutte('dispensa_storico', 'chiave')]);
    return { spazi, articoli, storico };
  },
  salva: (tab, r) => ok(sb.from('dispensa_' + tab).upsert({ ...r, user_id: S.utente.id }).select().single()),
  elimina: (tab, id) => ok(sb.from('dispensa_' + tab).delete().eq('id', id)),
  dimentica: chiave => ok(sb.from('dispensa_storico').delete().eq('chiave', chiave).eq('user_id', S.utente.id))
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
    const prima = this.d.articoli.length;
    this.d.articoli = this.d.articoli.filter(a => !daEliminare(a));
    this.scrivi();
    return prima - this.d.articoli.length;
  },
  esempi() {
    const tra = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
    for (const [i, nome, scade, quantita, unita] of [[1, 'Pizza margherita', -3, 1, 'pz'], [1, 'Latte intero', 2, 1, 'l'], [1, 'Uova', 9, 6, 'pz'], [0, 'Pinoli', 90, 100, 'g'], [0, 'Pasta', 300, 2, 'pz'], [0, 'Sale', null, 1, 'kg'], [2, 'Pinza piccola', 40, 2, 'pz']]) {
      this.d.articoli.push({ id: crypto.randomUUID(), spazio_id: this.d.spazi[i].id, nome, quantita, unita, messo_il: tra(-5), scadenza: scade === null ? null : tra(scade) });
      this.d.storico.push({ chiave: nome.toLowerCase(), nome, volte: 1 });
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

let ultimoCarico = 0;
async function ricarica() {
  const via = await dati.apri();
  Object.assign(S, await dati.carica());
  ultimoCarico = Date.now();
  disegna();
  if (via) avviso(via === 1 ? 'Eliminato 1 articolo scaduto da più di 10 giorni' : `Eliminati ${via} articoli scaduti da più di 10 giorni`);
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
function avviso(testo, etichetta, azione) {
  clearTimeout(timerAvviso);
  avvisoEl.innerHTML = `<span>${esc(testo)}</span>` + (azione ? `<button type="button">${esc(etichetta)}</button>` : '');
  avvisoEl.hidden = false;
  if (azione) $('button', avvisoEl).onclick = () => { avvisoEl.hidden = true; azione(); };
  timerAvviso = setTimeout(() => { avvisoEl.hidden = true; }, 6000);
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
  if (/dispensa_|schema cache/i.test(m)) return 'Il database non è pronto. Esegui supabase/schema.sql in Supabase.';
  return 'Non ha funzionato: ' + m;
}
const prova = async f => { try { await f(); return true; } catch (e) { avviso(spiega(e)); return false; } };

function disegna() {
  // Gli articoli troppo vecchi non si vedono mai, anche se il database li toglie alla prossima apertura
  S.articoli = S.articoli.filter(a => !daEliminare(a));
  const s = S.spazi.find(x => x.id === S.aperto);
  if (S.aperto === 'tutto') disegnaTutto(); else if (s) disegnaSpazio(s); else { S.aperto = null; disegnaHome(); }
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
    <div class="testa"><h1>Dispensa</h1><button class="btn" data-a="nuovo-spazio">Crea altra stanza</button></div>
    ${DEMO ? '<p class="demo">Modalità demo con qualche esempio: i dati restano solo in questo browser. Per avere gli account collega Supabase.</p>' : ''}
    ${linguetta()}
    <ul class="cucina">${spazi.map(s => {
      const dentro = S.articoli.filter(a => a.spazio_id === s.id), male = dentro.filter(eScaduto).length;
      return `<li class="${s.tipo}"><button class="vano ${s.tipo}" data-a="apri" data-id="${s.id}">
        ${disegno(s.tipo, male ? `<span class="calamita">${male}</span>` : '')}
        <span class="targa"><b>${esc(s.nome)}</b><span>${cose(dentro.length)}</span>${male ? `<span class="male">, ${male === 1 ? '1 scaduto' : male + ' scaduti'}</span>` : ''}</span>
      </button></li>`;
    }).join('') || '<li class="vuota">Non hai stanze. Creane una con il pulsante in alto.</li>'}</ul>
    ${DEMO ? '' : `<p class="piede"><span>${esc(S.utente.email)}</span><button class="link" data-a="esci">Esci</button></p>`}`;
}

// La striscia in home che porta alla libreria
function linguetta() {
  if (!S.articoli.length) return '';
  const prossimo = S.articoli.filter(a => a.scadenza && !eScaduto(a)).sort(perScadenza)[0];
  return `<button class="libreria" data-a="tutto"><b>Tutto quello che hai</b><span>${cose(S.articoli.length)}${prossimo ? `. Prossima scadenza: ${esc(prossimo.nome)}, ${bella(prossimo.scadenza)}` : ''}</span></button>`;
}
const perScadenza = (a, b) => (a.scadenza || '9999').localeCompare(b.scadenza || '9999') || a.nome.localeCompare(b.nome, 'it');

function riga(a, dove) {
  const st = statoScadenza(a), pz = a.unita === 'pz';
  return `<li class="${eScaduto(a) ? 'scaduto' : ''}" data-id="${a.id}">
    <button class="voce" data-a="modifica" aria-label="Modifica ${esc(a.nome)}. ${st.testo}"><b>${esc(a.nome)}</b><span class="${st.classe || ''}">${st.testo}</span><span>${dove ? esc(dove) + ', messo' : 'Messo'} il ${bella(a.messo_il)}</span></button>
    <span class="quanto">${pz ? `<button data-a="meno" aria-label="Togli uno: ${esc(a.nome)}" ${a.quantita <= 1 ? 'disabled' : ''}>−</button><output>${numero(a.quantita)}</output><button data-a="piu" aria-label="Aggiungi uno: ${esc(a.nome)}">+</button>` : `<span class="misura">${numero(a.quantita)} ${a.unita}</span>`}</span>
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

function vai(id, cronologia = true) {
  S.aperto = id;
  if (id === 'tutto') filtro = '';
  if (cronologia) { try { history.pushState(null, '', id ? '#' + id : location.pathname + location.search); } catch { /* anteprima */ } }
  disegna();
  scrollTo(0, 0);
}
addEventListener('popstate', () => { if (!DEMO && !S.utente) return; if (fin.open) fin.close(); vai(location.hash.slice(1) || null, false); });

const inCorso = new Set();
app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const id = b.closest('[data-id]')?.dataset.id, art = S.articoli.find(a => a.id === id), spazio = S.spazi.find(s => s.id === S.aperto);
  const cambia = async d => {
    if (inCorso.has(id)) return;
    inCorso.add(id);
    const q = Number(art.quantita) + d;
    if (q > 0) await prova(async () => { metti('articoli', await dati.salva('articoli', { ...art, quantita: q })); });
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
    'nuovo-spazio': () => finestraSpazio(),
    rinomina: () => finestraSpazio(spazio),
    'via-spazio': () => finestraElimina(spazio),
    aggiungi: () => finestraArticolo(null, spazio),
    modifica: () => finestraArticolo(art, S.spazi.find(s => s.id === art.spazio_id)),
    meno: () => cambia(-1),
    piu: () => cambia(1),
    finito: () => prova(async () => {
      await dati.elimina('articoli', id);
      S.articoli = S.articoli.filter(a => a.id !== id);
      disegna();
      avviso(`${art.nome}: tolto`, 'Annulla', () => prova(async () => { await salvaArticolo(art); disegna(); }));
    }),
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
    try { await invia(new FormData(f)); fin.close(); disegna(); }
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
    crea: ['Crea il tuo account', 'La tua cucina la vedi solo tu.', 'Crea account'],
    persa: ['Password dimenticata', 'Ti mandiamo un link per sceglierne una nuova.', 'Manda il link'],
    nuova: ['Scegli la nuova password', '', 'Salva password']
  }[modo];
  const altro = { entra: [['crea', 'Crea un account'], ['persa', 'Password dimenticata']], crea: [['entra', 'Ho già un account']], persa: [['entra', 'Torna all\'accesso']], nuova: [] }[modo];
  app.innerHTML = `<section class="accesso"><h1>${T[0]}</h1>${T[1] ? `<p>${T[1]}</p>` : ''}<form>
    ${modo === 'nuova' ? '' : '<div><label for="l-e">Email</label><input id="l-e" name="email" type="email" required autocomplete="email"></div>'}
    ${modo === 'persa' ? '' : `<div><label for="l-p">Password</label><input id="l-p" name="password" type="password" required ${modo === 'entra' ? '' : 'minlength="8"'} autocomplete="${modo === 'entra' ? 'current' : 'new'}-password">${modo === 'entra' ? '' : '<p class="nota">Almeno 8 caratteri.</p>'}</div>`}
    <p class="esito" role="alert" ${messaggio ? '' : 'hidden'}>${esc(messaggio)}</p>
    <button class="btn" type="submit">${T[2]}</button></form>
    <div class="piede">${altro.map(([m, t]) => `<button class="link" data-m="${m}">${t}</button>`).join('')}</div></section>`;
  app.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => disegnaAccesso(b.dataset.m); });
  const f = $('form', app);
  f.onsubmit = async e => {
    e.preventDefault();
    const email = f.email?.value.trim(), password = f.password?.value, b = $('.btn', f), esito = $('.esito', f);
    b.disabled = true; esito.hidden = true;
    try {
      if (modo === 'entra') await ok(sb.auth.signInWithPassword({ email, password }));
      if (modo === 'crea') {
        const d = await ok(sb.auth.signUp({ email, password, options: { emailRedirectTo: QUI } }));
        if (!d.session) return disegnaAccesso('entra', 'Ti abbiamo mandato un\'email: apri il link per confermare, poi accedi. Se hai già un account, accedi direttamente.');
      }
      if (modo === 'persa') { await ok(sb.auth.resetPasswordForEmail(email, { redirectTo: QUI })); return disegnaAccesso('entra', 'Se l\'account esiste, il link è in arrivo per email.'); }
      if (modo === 'nuova') { await ok(sb.auth.updateUser({ password })); recupero = false; history.replaceState(null, '', QUI); await entra(S.utente); avviso('Password salvata'); }
    } catch (x) { esito.className = 'esito errore'; esito.textContent = spiega(x); esito.hidden = false; }
    b.disabled = false;
  };
}

async function entra(utente) {
  S.utente = utente;
  app.innerHTML = '<p class="attesa">Apro la dispensa…</p>';
  S.aperto = /^#([0-9a-f-]{36}|tutto)$/.test(location.hash) ? location.hash.slice(1) : null;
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
    if (!u) { recupero = false; Object.assign(S, { utente: null, spazi: [], articoli: [], storico: [], aperto: null }); if (fin.open) fin.close(); if (!$('.accesso form [name=email]')) { history.replaceState(null, '', QUI); disegnaAccesso(); } return; }
    if (S.utente?.id !== u.id) entra(u);
  }, 0);
});

// Quando torni sull'app: dati freschi (altro telefono, giorno nuovo), ma non mentre stai scrivendo
document.addEventListener('visibilitychange', () => {
  if (document.hidden || fin.open || recupero || (!DEMO && !S.utente) || Date.now() - ultimoCarico < 60000) return;
  ricarica().catch(() => {});
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
