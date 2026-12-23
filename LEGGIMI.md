# Dispensa: come metterla online

Tutto il cibo di casa con le scadenze. È un sito statico come Fonendo: GitHub Pages per le pagine, Supabase per login e dati. Con `config.js` vuoto parte in **modalità demo**, senza login.

| File | A cosa serve |
|---|---|
| `index.html`, `style.css`, `app.js` | L'app |
| `config.js` | I dati del tuo progetto Supabase |
| `supabase/schema.sql`, poi `supabase/cucine-condivise.sql`, poi `supabase/spesa-e-livelli.sql` | Tabelle e regole di sicurezza, da eseguire una volta in quest'ordine |
| `sw.js`, `manifest.webmanifest`, `icons/` | Per installarla sul telefono |
| `vendor/` | Libreria Supabase e carattere |

## 1. Supabase

Hai due possibilità:

- **Progetto nuovo** (consigliato): account ed email separati da Fonendo. Il piano gratuito ha un numero limitato di progetti attivi.
- **Un progetto che hai già**: le tabelle iniziano con `dispensa_` e non toccano le altre. Però gli account sono in comune: chi si registra qui si ritrova anche nell'altra app, e le email hanno il testo dell'altra app.

Poi:

1. **SQL Editor → New query**, incolla tutto `supabase/schema.sql`, premi **Run**. Poi fai lo stesso con `supabase/cucine-condivise.sql` e `supabase/spesa-e-livelli.sql`.
2. In **Project Settings → API** copia **Project URL** e chiave **anon public** (o **publishable**) dentro `config.js`. Mai la chiave `service_role`/`secret`.

## 2. GitHub Pages

1. Crea un repository pubblico, per esempio `dispensa`.
2. **Add file → Upload files**: trascina tutto il contenuto della cartella (non lo zip), poi **Commit changes**.
3. **Settings → Pages → Deploy from a branch**, branch `main`, cartella `/ (root)`.

Dopo un paio di minuti è su `https://TUO-NOME.github.io/dispensa/`.

## 3. Collega il login

In Supabase, **Authentication → URL Configuration**:

- progetto nuovo: metti quell'indirizzo in **Site URL** e in **Redirect URLs**;
- progetto già usato: **non** cambiare Site URL, aggiungi l'indirizzo solo in **Redirect URLs**.

## Come funziona

- **Scaduti**: rossi dal giorno dopo la scadenza, per 10 giorni. Dall'undicesimo si eliminano alla prima apertura dell'app. Esempio: scade il 15 dicembre, è rosso dal 16 al 25, il 26 sparisce.
- **Cambiare i 10 giorni**: `GIORNI_ROSSO` in `app.js` e `oggi - 10` nella funzione `dispensa_apri` di `supabase/cucine-condivise.sql` (rilancia solo quella funzione, con `create or replace function`).
- **Tipi di stanza**: credenza, mensole, cassetti, dispensa, frigo, freezer, cesto, cantinetta, scatola.
- **Suggerimenti**: ogni nome salvato resta in `dispensa_storico`, anche quando l'articolo finisce. La × accanto a un suggerimento lo toglie.
- **Livello**: pieno, a metà, quasi finito. Si vede per le cose a peso o volume e quando ne resta un pezzo solo.
- **Durata abituale**: premendo Finito l'app impara quanti giorni è durata una cosa (non se era scaduta o se l'hai messa lo stesso giorno). Dalla seconda volta avvisa quando è passato circa l'80% del tempo solito.
- **Lista della spesa**: ci arriva da solo ciò che sta finendo, se non ce n'è un'altra confezione. «Metti a posto» riporta in dispensa quello che hai spuntato.
- **Cucine condivise**: ogni cucina ha un codice d'invito di sei lettere. Chi lo inserisce dal suo account vede e modifica tutto. Il codice lo cambia, e le persone le toglie, chi gestisce la cucina (chi c'è da più tempo). Dopo 10 codici sbagliati in un'ora bisogna aspettare.
- **Cucine separate**: lo impone il database (Row Level Security), non solo l'app.
- **Pausa**: i progetti gratuiti di Supabase vanno in pausa dopo circa una settimana senza uso. Si riattivano dal pannello.
- Se modifichi l'app, cambia `dispensa-v5` in `sw.js`.
