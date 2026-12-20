/* ═══════════════════════════════════════════════════════════════════════
   CANCIONERO PASTORAL — funcionamiento
   Versión 16 · 20/12/2026 (al volver a la app se recargan las canciones del Sheet, apartado 12g)
   Si cambias este archivo, sube el número de ?v= en index.html

   ÍNDICE
    1. Configuración (dirección del Sheet, secciones)
    2. Estado y preferencias guardadas
    3. Acordes: reconocerlos
    4. Notación Do-Re-Mi (inglés → español, al mostrar)
    5. Cambio de tono
    5b. Cejilla al cambiar el tono
    6. Líneas especiales: "Intro: C F G" y paréntesis
    7. Carga de canciones desde el Google Sheet
    8. Lista de canciones y filtro por sección
    9. Visor de la canción
    9b. Canción anterior / siguiente (⏪ ⏩)
   10. Botones: Do-Re-Mi, solo letra, modo noche, tamaño de letra
   11. Enlace directo a una canción y compartir
   12. Botón flotante 🔍
   12b. Imprimir / guardar en PDF (🖨️)
   12c. Mis listas (📋)
   12d. Compartir una lista con un enlace
   12e. Sin conexión (sw.js)
   12f. Desplazamiento automático (▶️)
   12g. Canciones al día al volver a la web / app
   13. Inicio
   ═══════════════════════════════════════════════════════════════════════ */


// ── 1. CONFIGURACIÓN ─────────────────────────────────────────────────────────

// Hoja "Songs" del Google Sheet, publicada como CSV
const SHEET_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSrDH4DpWxwKH0tlNvUvtPclKxPLOjpzat8T_gjtNR6gS2talVoCf98s9G_bdP6YqlmjwLFCTkKM98Y/pub?gid=450216955&single=true&output=csv';

// Hoja "Secciones" del mismo Sheet, publicada como CSV: la columna "Sección" da el ORDEN
// de las secciones. Las secciones ya no se escriben aquí: salen las que tienen alguna
// canción en la columna Sección de "Songs" (ver THEMES en el apartado 7).
// Una canción con la Sección vacía no sale en la lista (borrador).
const SECTIONS_CSV_URL = SHEET_CSV_URL.replace(/gid=\d+/, 'gid=17569509');


// ── 2. ESTADO Y PREFERENCIAS GUARDADAS ───────────────────────────────────────

const parser    = new ChordSheetJS.ChordsOverWordsParser();
const formatter = new ChordSheetJS.ChordsOverWordsFormatter();

let SONGS          = [];     // canciones cargadas: { code, title, key, section, chordpro }
let currentIndex   = null;   // canción abierta (posición en SONGS) o null
let transposeSteps = 0;      // semitonos de cambio de tono de la canción abierta (-11 … +11)
let song           = null;   // canción abierta, ya preparada por la librería
let activeTheme    = null;   // sección elegida en el filtro (null = Todas)
let THEMES         = [];     // secciones con canciones, en el orden de la hoja Secciones (apartado 7)
let HIDDEN         = {};     // secciones ocultas: { sección: clave } (columna "Clave" de la hoja Secciones)

// Preferencias guardadas en el navegador (se recuerdan al recargar)
function loadPref(name, fallback) {
  try { const v = localStorage.getItem(name); return v === null ? fallback : JSON.parse(v); }
  catch (e) { return fallback; }
}
function savePref(name, value) {
  try { localStorage.setItem(name, JSON.stringify(value)); } catch (e) {}
}

let useSpanishNotation = loadPref('cancionero.spanish', false) === true;
let lyricsOnly         = loadPref('cancionero.lyricsOnly', false) === true;
let hideCapo           = loadPref('cancionero.hideCapo', false) === true;   // botón "Cej" (apartado 5b)
const DEFAULT_FONT     = window.innerWidth <= 600 ? 13 : 15;   // en móvil, algo más pequeña
let fontSize           = Math.max(10, Math.min(24, Number(loadPref('cancionero.fontSize', DEFAULT_FONT)) || DEFAULT_FONT));


// ── 3. ACORDES: RECONOCERLOS ─────────────────────────────────────────────────

// Acorde en inglés: raíz (A-G), alteración (# o b), sufijo (m, 7, maj7, sus4...) y bajo opcional (/E)
const CHORD_RE = /^([A-G])([#b]?)([^\/\s]*)(?:\/([A-G])([#b]?))?$/;

/** ¿Es este trozo de texto un acorde en notación inglesa? (C, Am7, F#m, Bb, C/E, Gsus4...) */
function isChordToken(tok) {
  const m = tok.match(CHORD_RE);
  return !!m && /^(m|maj|min|sus|dim|aug|add|M|\+|º|°|-|\d|\(|\)|b|#)*$/.test(m[3]);
}

/** Una línea es de acordes si TODAS sus palabras son acordes en inglés. */
function isChordLine(line) {
  const toks = line.trim().split(/\s+/).filter(Boolean);
  return toks.length > 0 && toks.every(isChordToken);
}


// ── 4. NOTACIÓN DO-RE-MI (inglés → español, al mostrar) ──────────────────────

const NOTAS_ES = { C:'Do', D:'Re', E:'Mi', F:'Fa', G:'Sol', A:'La', B:'Si' };

/** Un acorde inglés → español. Am → lam, Bb → Sib, C/E → Do/Mi, Cmaj7 → Domaj7 */
function chordToSpanish(chord) {
  const m = chord.match(CHORD_RE);
  if (!m) return chord;
  const [, root, acc, suffix, bassRoot, bassAcc] = m;
  let r = NOTAS_ES[root] + acc;
  if (/^m(?!aj)/.test(suffix)) r = r.toLowerCase();   // menor: raíz en minúscula
  return r + suffix + (bassRoot ? '/' + NOTAS_ES[bassRoot] + bassAcc : '');
}

/**
 * Convierte una línea de acordes manteniendo cada acorde en su columna original.
 * Si el acorde anterior (ya convertido) no deja sitio, se separa con un solo espacio.
 */
function convertChordLine(line) {
  const re = /\S+/g;
  let out = '', m;
  while ((m = re.exec(line)) !== null) out = placeAt(out, m.index, chordToSpanish(m[0]));
  return out;
}

// Añade tok a la línea out en la columna col; si no cabe, separado por un solo espacio
function placeAt(out, col, tok) {
  if (out.length === 0 && col === 0) return tok;
  if (out.length >= col)             return out + ' ' + tok;
  return out.padEnd(col, ' ') + tok;
}


// ── 5. CAMBIO DE TONO ────────────────────────────────────────────────────────
// Los acordes de las líneas normales los cambia la librería (song.transpose).
// Estas funciones sirven para la tonalidad de arriba y para las líneas especiales (apartado 6).

// Transpone la tonalidad conservando el sufijo (Am → A#m, F#m → Gm, C → D). Usa siempre sostenidos.
function transposeChord(key, steps) {
  const CHROMATIC  = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const ENHARMONIC = { Db:'C#', Eb:'D#', Gb:'F#', Ab:'G#', Bb:'A#' };
  const m = String(key).match(/^([A-G][#b]?)(.*)$/);
  if (!m) return key;
  const root = ENHARMONIC[m[1]] || m[1];
  const idx  = CHROMATIC.indexOf(root);
  if (idx === -1) return key;
  return CHROMATIC[((idx + steps) % 12 + 12) % 12] + m[2];
}

// Un acorde completo cambiado de tono, también el bajo (C/E +2 → D/F#)
function transposeFullChord(chord, steps) {
  const m = chord.match(CHORD_RE);
  if (!m || !steps) return chord;
  const [, root, acc, suffix, bassRoot, bassAcc] = m;
  return transposeChord(root + acc, steps) + suffix +
    (bassRoot ? '/' + transposeChord(bassRoot + bassAcc, steps) : '');
}

// Semitonos → texto en tonos: 1 → "+0,5 tono", 2 → "+1 tono", 3 → "+1,5 tonos", -4 → "-2 tonos"
function formatTones(semitones) {
  if (!semitones) return '';
  const abs  = Math.abs(semitones);
  const sign = semitones > 0 ? '+' : '-';
  return `${sign}${String(abs / 2).replace('.', ',')} ${abs > 2 ? 'tonos' : 'tono'}`;
}


// ── 5b. CEJILLA AL CAMBIAR EL TONO ───────────────────────────────────────────
// Quien toca cambia los acordes a otros más cómodos y la cejilla se mueve para que suene
// igual que el original: si los acordes bajan medio tono, la cejilla sube un traste, y al revés.
// - Canción con una línea "Cejilla 3er traste" (o "3º", "3r", "3"): la línea cambia de número
//   y sale en azul. Si haría falta un traste de más de CAPO_MAX (o menos de 0), dice
//   "Sin cejilla (0,5 tono más alto)": cuánto se aleja del original sin cejilla.
// - Canción sin cejilla: si se bajan los acordes, la línea gris de arriba sugiere la cejilla.
// En el tono original todo se ve como en el Sheet.
// El botón "Cej" (junto al de solo letra) oculta la línea de cejilla y la sugerencia; se recuerda.
const CAPO_MAX     = 7;
const CAPO_LINE_RE = /^(\s*)cejilla\s*:?\s*(?:en\s+(?:el\s+)?)?(\d{1,2})\s*(?:º|ª|er|r|o)?\.?\s*(?:traste)?\s*$/i;

// "Cejilla 1er traste", "Cejilla 2º traste"… ("1er" y "3er", como en el Sheet)
function capoText(fret) {
  return `Cejilla ${fret}${fret === 1 || fret === 3 ? 'er' : 'º'} traste`;
}

// Traste que hace falta para que suene como con la cejilla original, o null si no se puede
function capoFor(originalFret, steps) {
  const fret = ((originalFret - steps) % 12 + 12) % 12;
  return fret <= CAPO_MAX ? fret : null;
}

// La línea de cejilla de la canción, ajustada al tono actual (las demás líneas, igual)
function adjustCapoLine(line) {
  const m = transposeSteps && line.match(CAPO_LINE_RE);
  if (!m) return line;
  const original = +m[2];
  const fret = capoFor(original, transposeSteps);
  let text;
  if (fret) text = capoText(fret);
  else if (fret === 0) text = 'Sin cejilla';
  else {
    // sin cejilla suena (cambio de tono − cejilla original) semitonos más alto: lo más cercano
    const diff = ((transposeSteps - original) % 12 + 18) % 12 - 6;
    text = `Sin cejilla (${formatTones(Math.abs(diff)).slice(1)} más ${diff > 0 ? 'alto' : 'bajo'})`;   // corto: cabe en el móvil
  }
  return `${m[1]}<span class="capo-line">${text}</span>`;
}

// Sugerencia para las canciones sin línea de cejilla ('' si no hace falta o no se puede)
function capoSuggestion(text) {
  if (!transposeSteps || text.split('\n').some(l => CAPO_LINE_RE.test(l))) return '';
  const fret = capoFor(0, transposeSteps);
  return fret ? `${capoText(fret)} para que suene como el original` : '';
}

// ── 6. LÍNEAS ESPECIALES: "Intro: C F G" Y PARÉNTESIS ────────────────────────
// La librería no las reconoce bien: las "Intro:" del principio las hace desaparecer o las trata
// como letra, y cambia "(III)" por "(#IV)". Por eso la web las aparta antes de dárselas a la
// librería (dejando una marca en su sitio) y luego las pinta ella misma.
// Los paréntesis son indicaciones (repeticiones, otras versiones): los ACORDES de dentro cambian
// de tono y de notación; lo demás ("x2", "2º", "bis", "(III)", "vez") se queda tal cual.

// Etiquetas que pueden ir delante de una línea de acordes ("Intro: C F G")
// (las palabras largas primero, y sin letras pegadas detrás: "Introducción" no es "Intro" + "ducción")
const INTRO_LABEL_RE = /^(\s*(?:introducci[oó]n|instrumental|interludio|intro|int|m[uú]sica|mus|final|outro)(?![a-záéíóúüñ])\s*:?\s*)/i;

const PAREN_GROUP_RE = /\([^()]*\)/g;
// Lo que puede ir dentro de un paréntesis en una línea sin acordes fuera: "(x2)", "(bis)", "(III)", "(2º)"...
const ANNOTATION_RE  = /^(x\s*\d+|\d+\s*x|bis|[IVX]+\.?|\d+[ºª]?\.?)$/i;

function parenParts(line) {
  const inside  = (line.match(PAREN_GROUP_RE) || []).join(' ').replace(/[()]/g, ' ');
  const outside = line.replace(PAREN_GROUP_RE, ' ');
  return {
    outTokens: outside.trim().split(/\s+/).filter(Boolean),
    inTokens:  inside.trim().split(/\s+/).filter(Boolean),
    balanced:  !/[()]/.test(outside),
  };
}

// ¿Línea de acordes con paréntesis? Fuera del paréntesis, solo acordes.
// Si fuera no hay nada ("(A)", "(x2)", "(III)"), dentro solo acordes o indicaciones.
function isParenChordLine(line) {
  if (!line.includes('(')) return false;
  const { outTokens, inTokens, balanced } = parenParts(line);
  if (!balanced || !outTokens.every(isChordToken)) return false;
  if (outTokens.length) return true;
  return inTokens.length > 0 && inTokens.every(t => isChordToken(t) || ANNOTATION_RE.test(t));
}

// ¿Lleva algún acorde (dentro o fuera del paréntesis)? → se pinta en verde y se quita en "solo letra"
function hasChords(line) {
  const { outTokens, inTokens } = parenParts(line);
  return outTokens.some(isChordToken) || inTokens.some(isChordToken);
}

// Etiqueta "Intro:" (o similar) seguida de algo, o '' si no la hay
function introLabel(line) {
  const m = line.match(INTRO_LABEL_RE);
  return m && /\S/.test(line.slice(m[1].length)) ? m[1] : '';
}

// Líneas que pinta la web por su cuenta: "Intro: C F G" y líneas de acordes con paréntesis
function isSpecialLine(line) {
  const label = introLabel(line);
  const rest  = line.slice(label.length);
  return (label && isChordLine(rest)) || isParenChordLine(rest);
}

// Para "solo letra": cualquier línea de acordes (normal, con "Intro:" o con paréntesis)
function isChordishLine(line) {
  if (isChordLine(line)) return true;
  return isSpecialLine(line) && hasChords(line.slice(introLabel(line).length));
}

let currentIntros = [];                       // líneas especiales apartadas de la canción abierta
const introMark = i => `⟦intro${i}⟧`;         // marca que ocupa su sitio mientras tanto

// Prepara la canción: aparta las líneas especiales, deja la marca y se la da a la librería
function parseSong(text) {
  currentIntros = [];
  const marked = text.split('\n').map(line => {
    if (!isSpecialLine(line)) return line;
    currentIntros.push(line);
    return introMark(currentIntros.length - 1);
  }).join('\n');
  return parser.parse(marked);
}

// La canción (posición en SONGS) preparada por la librería, en el tono pedido (semitonos)
function songInTone(index, steps) {
  const parsed = parseSong(SONGS[index].chordpro);
  return steps ? parsed.transpose(steps) : parsed;
}

// Pinta una línea especial: etiqueta en color normal, el resto en verde si lleva acordes.
// Los acordes cambian de tono y de notación, también los de dentro del paréntesis ("C (D)" +1 tono
// → "D (E)"). Lo que no es acorde se queda tal cual. Cada trozo se queda en su columna.
function renderSpecialLine(line) {
  const label = introLabel(line);
  const rest  = line.slice(label.length);
  const re = /\S+/g;
  let out = '', m;
  while ((m = re.exec(rest)) !== null) {
    const col = m.index;
    // separa los paréntesis pegados: "(D)" → "(" + "D" + ")", "(2º" → "(" + "2º"
    const [, open, core, close] = m[0].match(/^(\(*)(.*?)(\)*)$/);
    let chord = core;
    if (isChordToken(core)) {
      chord = transposeFullChord(core, transposeSteps);
      if (useSpanishNotation) chord = chordToSpanish(chord);
    }
    out = placeAt(out, col, open + chord + close);
  }
  return label + (hasChords(rest) ? `<span class="chord-line">${out}</span>` : out);
}


// ── 7. CARGA DE CANCIONES DESDE EL GOOGLE SHEET ──────────────────────────────
// Columnas (por posición, la fila 1 de cabeceras se ignora):
// A = Code · B = Título · C = Key · D = Sección · E = Letra y acordes

// Lee el CSV respetando comillas y saltos de línea dentro de las celdas
function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') { cell += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      row.push(cell); cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(c => c.trim())) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell || row.length) { row.push(cell); if (row.some(c => c.trim())) rows.push(row); }
  return rows;
}

// Por si alguien escribe una canción en el Sheet con acordes en español (Do, SOL, lam...):
// al cargar se pasan a inglés SOLO sus líneas de acordes; la letra no se toca.

const SPANISH_TO_ENGLISH = {
  'Do':'C','Re':'D','Mi':'E','Fa':'F','Sol':'G','La':'A','Si':'B',
  'Do#':'C#','Re#':'D#','Mi#':'E#','Fa#':'F#','Sol#':'G#','La#':'A#','Si#':'B#',
  'Dob':'Cb','Reb':'Db','Mib':'Eb','Fab':'Fb','Solb':'Gb','Lab':'Ab','Sib':'Bb'
};

// ¿Hay notas en español? Tanto "Do, Sol" como "DO, SOL"
function detectSpanishNotation(text) {
  return /\b(?:Do|Re|Mi|Fa|Sol|La|Si|DO|RE|MI|FA|SOL|LA|SI)[#Bb]?(?:maj|min|dim|aug|sus|add|MAJ|MIN|DIM|AUG|SUS|ADD|m|M)?\d*\b/
    .test(text);
}

// MAYÚSCULAS → "Do Sol": DO → Do · SOL → Sol · LAM → Lam · RE7 → Re7 · DOM7 → Dom7
function normalizeSpanishCase(text) {
  return text.replace(
    /\b(DO|RE|MI|FA|SOL|LA|SI)([#B]?)((?:MAJ|MIN|DIM|AUG|SUS|ADD|M)?\d*)\b/g,
    (_, note, acc, mod) =>
      note[0] + note.slice(1).toLowerCase() +   // DO→Do, SOL→Sol …
      (acc === 'B' ? 'b' : acc) +                // B bemol → b minúscula
      mod.toLowerCase()                          // MAJ→maj, M→m …
  );
}

// ¿La línea son solo acordes (ingleses o españoles ya normalizados)? Evita tomar por acordes
// palabras sueltas de la letra como "LA", "MI" o "RE".
function isChordOnlyLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return false;
  const withoutChords = trimmed
    .replace(/\b[A-G][#b]?(?:maj|min|dim|aug|sus|add|m)?\d*\b/g, '')
    .replace(/\b(?:Do|Re|Mi|Fa|Sol|La|Si)[#b]?(?:maj|min|dim|aug|sus|add|m)?\d*\b/g, '');
  return withoutChords.trim() === '';
}

// Una línea de acordes en español → inglés, ajustando los espacios para no descolocar los acordes
function spanishChordsToEnglish(line) {
  if (!line) return line;
  return line.replace(/(Do|Re|Mi|Fa|Sol|La|Si)([#b]?)(?:m|maj|min|dim|aug|sus|add)?[0-9]*(\s*)/g,
    (match, note, accidental, spaces) => {
      const fullMatch = match.match(/^(Do|Re|Mi|Fa|Sol|La|Si)([#b]?)((?:m|maj|min|dim|aug|sus|add)?[0-9]*)/);
      if (!fullMatch) return match;
      const [, noteName, acc, modifiers] = fullMatch;
      const fullNote  = noteName + acc;
      const converted = SPANISH_TO_ENGLISH[fullNote];
      if (!converted) return match;
      const lengthDiff = (converted + modifiers).length - (fullNote + modifiers).length;
      return converted + modifiers + ' '.repeat(Math.max(0, spaces.length - lengthDiff));
    });
}

function normalizeKey(key) {
  return spanishChordsToEnglish(key + ' ').trim();
}

function showListMessage(text, isError) {
  document.getElementById('song-list').innerHTML =
    `<li class="list-message${isError ? ' error' : ''}">${text}</li>`;
}

// again = true: se vuelve a cargar al volver a la web/app (apartado 12g). Entonces no se borra
// la lista mientras carga, y si nada ha cambiado en el Sheet no se toca nada.
let lastSheetText = null, lastSheetLoad = 0;
async function loadFromSheet(again = false) {
  lastSheetLoad = Date.now();
  if (!again) showListMessage('Cargando canciones...');
  const sectionOrder = loadSectionOrder(again);   // a la vez que las canciones
  try {
    // Al volver a cargar se pide al navegador que no use su copia de hace unos minutos
    const resp = await fetch(SHEET_CSV_URL, again ? { cache: 'no-cache' } : {});
    const text = await resp.text();
    sheetCopyInfo(resp, text);   // sin conexión: aviso con la fecha de la copia (apartado 12e)
    const order = await sectionOrder;
    const sheetText = text + '\n' + order.join('\n') + JSON.stringify(HIDDEN);
    if (again && sheetText === lastSheetText) return;   // nada nuevo en el Sheet
    lastSheetText = sheetText;
    const openSong = again && currentIndex !== null ? SONGS[currentIndex] : null;
    const rows = parseCSV(text);

    // Cada columna se busca por el nombre de su cabecera (fila 1), así se pueden
    // reordenar las columnas del Sheet. Si no se encuentra, se usa la posición antigua.
    const head = (rows[0] || []).map(h => (h || '').trim().toLowerCase());
    const col = (name, pos) => { const i = head.indexOf(name.toLowerCase()); return i >= 0 ? i : pos; };
    const C = { code: col('Code', 0), title: col('Título', 1), key: col('Key', 2),
                section: col('Sección', 3), chords: col('Letra y acordes', 4),
                others: head.indexOf('otras secciones') };   // -1 si el Sheet no tiene esa columna

    SONGS = rows.slice(1)
      .filter(r => r[C.code] && r[C.code].trim())          // filas sin code se ignoran
      .map(r => {
        // Se quitan líneas vacías al principio y espacios al final, pero NO la sangría
        // de la primera línea (si no, el primer acorde se descoloca)
        const rawChords = r[C.chords] ? r[C.chords].replace(/^\s*\n/, '').trimEnd() : '';
        const rawKey    = r[C.key] ? r[C.key].trim() : '';

        // Canción con acordes en español: se pasan a inglés solo las líneas de acordes
        const isSpanish = detectSpanishNotation(rawChords) || detectSpanishNotation(rawKey);
        const chordpro = isSpanish
          ? rawChords.split('\n').map(line => {
              const norm = normalizeSpanishCase(line);
              return isChordOnlyLine(norm) ? spanishChordsToEnglish(norm) : line;
            }).join('\n')
          : rawChords;
        const key = isSpanish ? normalizeKey(normalizeSpanishCase(rawKey)) : rawKey;

        // Otras secciones (opcional): separadas por comas, como las deja el desplegable de varias opciones
        const section = r[C.section].trim();
        const others  = C.others >= 0 ? (r[C.others] || '').split(',').map(t => t.trim())
                                             .filter((t, i, a) => t && t !== section && a.indexOf(t) === i) : [];

        return { code: r[C.code].trim(), title: r[C.title].trim(), key, section, others, chordpro };
      });

    // Secciones: las que tienen alguna canción, en el orden de la hoja Secciones.
    // Las que no estén en esa hoja (o si no se puede leer) van detrás, en el orden de su primera canción.
    const inUse = [...new Set(SONGS.flatMap(songSections))];
    THEMES = [...new Set([...order.filter(t => inUse.includes(t)), ...inUse])];
    if (activeTheme !== null && !THEMES.includes(activeTheme)) activeTheme = null;

    if (openSong) { keepOpenSong(openSong); return; }   // vuelta a la web con una canción abierta (12g)
    renderThemeFilter();
    renderList();
    if (!again) openFromLink();   // si se ha abierto un enlace a una canción (#205/+2), se abre
  } catch (e) {
    if (again && SONGS.length) return;   // al volver a cargar, si falla, se sigue con lo que había
    showListMessage('Error al cargar. Comprueba que el Google Sheet está publicado como CSV.', true);
    console.error(e);
  }
}


// ── 8. LISTA DE CANCIONES Y FILTRO POR SECCIÓN ───────────────────────────────

// Secciones de cada canción: la principal (columna Sección, la que da el código) y
// después las de la columna "Otras secciones". Sección vacía = borrador, ninguna.
function songSections(s) {
  return s.section ? [s.section, ...s.others] : [];
}

// Lee el orden de las secciones de la hoja Secciones (columna "Sección"; si no, la primera).
// Si falla, devuelve una lista vacía y se usa el orden de aparición.
// Columna "Clave" (opcional): la sección que tiene clave está oculta (no sale en la lista,
// ni en el filtro, ni en la búsqueda) salvo mientras se escribe esa clave en el buscador.
async function loadSectionOrder(again = false) {
  try {
    const resp = await fetch(SECTIONS_CSV_URL, again ? { cache: 'no-cache' } : {});
    if (!resp.ok) return [];
    const text = await resp.text();
    if (!resp.headers.get('X-Cancionero-Copia') && window.caches)   // copia para usarla sin conexión
      caches.open('cancionero').then(c => c.put(SECTIONS_CSV_URL,
        new Response(text, { headers: { 'Content-Type': 'text/csv; charset=utf-8' } }))).catch(() => {});
    const rows = parseCSV(text);
    const head = (rows[0] || []).map(h => (h || '').trim().toLowerCase());
    const c = Math.max(0, head.indexOf('sección')), k = head.indexOf('clave');
    HIDDEN = {};
    if (k >= 0) for (const r of rows.slice(1))
      if ((r[c] || '').trim() && (r[k] || '').trim()) HIDDEN[r[c].trim()] = sinTildes(r[k].trim());
    return rows.slice(1).map(r => (r[c] || '').trim()).filter(Boolean);
  } catch (e) {
    return [];
  }
}

function renderThemeFilter() {
  const div = document.getElementById('theme-filter');
  // El botón lleva el número de la sección (no su nombre), así funcionan nombres con apóstrofo
  div.innerHTML = ['Todas', ...THEMES].map((t, i) => {
    if (i > 0 && HIDDEN[t]) return '';   // las secciones ocultas no tienen botón
    const isActive = (i === 0 && activeTheme === null) || t === activeTheme;
    const onclick  = i === 0 ? 'setTheme(null)' : `setTheme(THEMES[${i - 1}])`;
    return `<button onclick="${onclick}" class="${isActive ? 'active' : ''}">${esc(t)}</button>`;
  }).join('');
}

function setTheme(theme) {
  activeTheme = theme;
  renderThemeFilter();
  renderList();
}

// Texto en minúsculas y sin tildes ni diéresis (María → maria, pingüino → pinguino),
// para que el buscador encuentre la canción se escriba con tilde o sin ella
function sinTildes(text) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// Canciones de la lista, en el orden en que salen (por secciones, en el orden del Sheet),
// filtradas por la sección elegida y por el buscador (busca en título, código y
// letra/acordes, sin tener en cuenta las tildes). Con withFilters = false, todas.
function listedSongs(withFilters = true) {
  const q = withFilters ? sinTildes(document.getElementById('search').value.trim()) : '';
  const theme = withFilters ? activeTheme : null;
  const filtered = SONGS
    .map((s, i) => ({ ...s, index: i }))
    .filter(s => {
      if (HIDDEN[s.section]) return q === HIDDEN[s.section];   // oculta: solo con su clave exacta
      if (theme && !songSections(s).includes(theme)) return false;
      if (!q) return true;
      return sinTildes(s.title).includes(q)
          || sinTildes(s.code).includes(q)
          || sinTildes(s.chordpro).includes(q);
    });
  // Con una sección elegida: primero sus canciones y después las que la tienen como "otra sección".
  // En "Todas", cada canción sale una sola vez, en su sección principal.
  if (theme) return [...filtered.filter(s => s.section === theme), ...filtered.filter(s => s.section !== theme)];
  return THEMES.flatMap(t => filtered.filter(s => s.section === t));
}

// Lista agrupada por sección
function renderList() {
  const filtered = listedSongs();
  updateNavButtons();   // ⏪ ⏩ siguen esta lista
  renderMyList();       // Mi lista (apartado 12c): marca la canción abierta

  if (!filtered.length) {
    showListMessage('No se encontraron canciones.');
    return;
  }

  const groups = {};
  for (const s of filtered) {
    const g = activeTheme || s.section;   // con una sección elegida, todas van en su grupo
    if (!groups[g]) groups[g] = [];
    groups[g].push(s);
  }
  const orderedThemes = THEMES.filter(t => groups[t]);

  let html = '';
  for (const theme of orderedThemes) {
    if (orderedThemes.length > 1)
      html += `<div class="theme-group-title">${esc(theme)}</div>`;
    for (const s of groups[theme]) {
      html += `<li class="${s.index === currentIndex ? 'active' : ''}" onclick="loadSong(${s.index})">
        <span class="song-code">${s.code}</span>${s.title}${listAddButton(s.index)}
      </li>`;
    }
  }
  document.getElementById('song-list').innerHTML = html;
}


// ── 9. VISOR DE LA CANCIÓN ───────────────────────────────────────────────────

// steps: tono con el que se abre (por un enlace). updateLink: false cuando viene del botón "atrás"/"adelante"
// fromMyList: true cuando se abre desde Mi lista (entonces ⏪ ⏩ siguen Mi lista, apartado 12c)
function loadSong(index, steps = 0, updateLink = true, fromMyList = false) {
  const wasOpen  = currentIndex !== null;
  stopAutoScroll();   // la canción nueva empieza parada (apartado 12f)
  currentIndex   = index;
  openedFromMyList = fromMyList;
  transposeSteps = (steps % 12) || 0;
  song = songInTone(index, transposeSteps);
  renderSong();
  renderList();
  document.getElementById('song-viewer').style.display = 'block';
  fitSongWidth();   // ahora que el visor se ve, ya se puede medir (apartado 9)
  document.getElementById('song-viewer').scrollIntoView({ behavior: 'smooth', block: 'start' });
  // Desde la lista se añade un paso al historial (así "atrás" vuelve a la lista);
  // de una canción a otra se sustituye (así "atrás" no va recorriendo canciones)
  if (updateLink) updateLinkInAddressBar(!wasOpen);
  updateAutoScrollButton();
}

// Cierra la canción y deja solo la lista (lo que hace el botón "atrás")
function closeSong() {
  stopAutoScroll();
  currentIndex   = null;
  openedFromMyList = false;
  transposeSteps = 0;
  document.getElementById('song-viewer').style.display = 'none';
  updateAutoScrollButton();
  renderList();
  window.scrollTo(0, 0);
}

function renderSong() {
  const s = SONGS[currentIndex];
  document.getElementById('viewer-title').textContent = `${s.code} · ${s.title}`;

  // Tonalidad (de la columna C del Sheet), cambiada de tono y en Do-Re-Mi si toca
  let currentKey = transposeSteps === 0 ? s.key : transposeChord(s.key, transposeSteps);
  if (useSpanishNotation) currentKey = chordToSpanish(currentKey);

  const toneText = formatTones(transposeSteps);
  const meta = document.getElementById('viewer-meta');
  meta.textContent =
    `${songSections(s).join(', ')}  ·  Tonalidad: ${currentKey}` +
    (toneText ? `  (${toneText})` : '');
  const capoHint = capoSuggestion(s.chordpro);   // cejilla sugerida (apartado 5b)
  if (capoHint && !hideCapo) {
    const span = document.createElement('span');
    span.className = 'capo-line';
    span.textContent = capoHint;
    meta.append('  ·  ', span);
  }
  document.getElementById('tone-label').textContent = toneText;
  updateViewerListButton();

  let coloredLines;
  if (lyricsOnly) {
    // Solo letra: se parte del texto original del Sheet (sin los huecos que mete la librería)
    // y se quitan las líneas de acordes; no quedan dos líneas vacías seguidas
    coloredLines = s.chordpro.split('\n')
      .filter(l => !l.trim().startsWith('{') && !isChordishLine(l))
      .filter((l, i, arr) => l.trim() || (i > 0 && arr[i - 1].trim()));
    while (coloredLines.length && !coloredLines[0].trim()) coloredLines.shift();
  } else {
    // Con acordes: el texto lo prepara la librería (siempre en inglés); las líneas de
    // "title:", "key:" y "capo:" que añade se quitan
    const bodyLines = formatter.format(song).split('\n').filter(l =>
      !l.startsWith('title: ') && !l.startsWith('key: ') && !l.startsWith('capo: ')
    );
    // En un solo paso: líneas especiales (apartado 6), y líneas de acordes en verde y en Do-Re-Mi si toca
    coloredLines = bodyLines.map(line => {
      const special = line.trim().match(/^⟦intro(\d+)⟧$/);
      if (special) return renderSpecialLine(currentIntros[+special[1]]);
      return isChordLine(line)
        ? `<span class="chord-line">${useSpanishNotation ? convertChordLine(line) : line}</span>`
        : line;
    });
  }

  // La cejilla, según el tono, o fuera si se ha ocultado con el botón "Cej" (apartado 5b)
  if (hideCapo) {
    coloredLines = coloredLines.filter(l => !CAPO_LINE_RE.test(l));
    while (coloredLines.length && !coloredLines[0].trim()) coloredLines.shift();
  } else {
    coloredLines = coloredLines.map(adjustCapoLine);
  }

  const preElement = document.getElementById('song');
  preElement.innerHTML = '<pre>' + coloredLines.join('\n') + '</pre>';
  preElement.querySelector('pre').style.fontSize = fontSize + 'px';
  fitSongWidth();
}

// Si la línea más ancha no cabe en la pantalla (sobre todo en el móvil), se hace la letra de
// esta canción un poco más pequeña, solo lo justo para que quepa y nunca por debajo de 10 px.
// No cambia el tamaño elegido con A- / A+ (se sigue guardando igual): con A+ la letra crece
// hasta el tamaño en que la canción cabe. Si el visor está oculto no se puede medir y no hace nada.
function fitSongWidth() {
  const pre = document.querySelector('#song pre');
  if (!pre || !pre.clientWidth) return;
  let size = fontSize;
  pre.style.fontSize = size + 'px';
  if (pre.scrollWidth > pre.clientWidth) {
    size = Math.max(10, Math.floor(size * pre.clientWidth / pre.scrollWidth * 2) / 2);
    pre.style.fontSize = size + 'px';
    while (size > 10 && pre.scrollWidth > pre.clientWidth) pre.style.fontSize = (size -= 0.5) + 'px';
  }
}
window.addEventListener('resize', fitSongWidth);   // al girar el móvil o cambiar el tamaño de la ventana

// ── 9b. CANCIÓN ANTERIOR / SIGUIENTE (⏪ ⏩) ─────────────────────────────────
// Siguen el orden de la lista que se está viendo (con la sección y el buscador aplicados).
// Si la canción abierta no está en esa lista (p. ej. se ha cambiado la búsqueda después),
// siguen el orden de la lista completa. Al llegar al principio o al final, el botón se apaga.
// Cada canción se abre en su tono original. Para las listas propias (mejora 11) bastará
// con que navList() devuelva la lista elegida.

// Posiciones (en SONGS) de las canciones por las que se pasa, en orden
function navList() {
  if (navigatingMyList()) return myListIndexes();   // abierta desde Mi lista: se pasa por Mi lista
  const list = listedSongs().map(s => s.index);
  return list.includes(currentIndex) ? list : listedSongs(false).map(s => s.index);
}

// La canción de antes (delta = -1) o la de después (+1), o undefined si no hay
function neighbourSong(delta) {
  if (currentIndex === null) return undefined;
  const list = navList();
  const pos  = list.indexOf(currentIndex);
  return pos === -1 ? undefined : list[pos + delta];
}

function goToSong(delta) {
  const index = neighbourSong(delta);
  if (index === undefined) return;
  if (navigatingMyList()) openMyListSong(myListIndexes().indexOf(index));   // en su tono guardado
  else loadSong(index);
}

// Arriba, junto al título: solo ⏪ ⏩. Abajo, al final de la canción: también el código y el título
function updateNavButtons() {
  for (const [delta, id] of [[-1, 'prev'], [1, 'next']]) {
    const index = neighbourSong(delta);
    const s     = index !== undefined ? SONGS[index] : null;
    const name  = s ? `${s.code} · ${s.title}` : '';
    const hint  = s ? (delta < 0 ? 'Anterior: ' : 'Siguiente: ') + name
                    : (delta < 0 ? 'Es la primera de la lista' : 'Es la última de la lista');
    for (const btn of [document.getElementById(id + '-btn'), document.getElementById(id + '-btn-bottom')]) {
      btn.disabled = !s;
      btn.title = hint;
      btn.setAttribute('aria-label', hint);
    }
    // abajo: el emoji siempre se ve; si el título no cabe, se corta con "…"
    const bottom = document.getElementById(id + '-btn-bottom');
    const label  = document.createElement('span');
    label.className   = 'song-nav-name';
    label.textContent = name;
    bottom.replaceChildren(...(delta < 0 ? ['⏪', label] : [label, '⏩']));
    bottom.style.visibility = s ? 'visible' : 'hidden';
  }
}

// Botones ⬇️ / ⬆️
function transpose(steps) {
  // 12 semitonos = una octava = mismo tono: el contador vuelve a 0 al llegar a ±12
  transposeSteps = ((transposeSteps + steps) % 12) || 0;
  // Se parte siempre de la canción original, así al volver a 0 queda exactamente igual que en el Sheet
  song = songInTone(currentIndex, transposeSteps);
  renderSong();
  updateLinkInAddressBar(false);   // el enlace lleva el tono actual (#205/+2)
  rememberListTone();               // si se ve desde Mi lista, la lista guarda este tono
}


// ── 10. BOTONES: DO-RE-MI, SOLO LETRA, MODO NOCHE, TAMAÑO DE LETRA ───────────
// Los botones de dos estados muestran lo que pasará al pulsarlos.

function toggleNotation() {
  useSpanishNotation = !useSpanishNotation;
  savePref('cancionero.spanish', useSpanishNotation);
  updateNotationButton();
  if (currentIndex !== null) renderSong();
}

function updateNotationButton() {
  document.getElementById('notation-toggle').textContent =
    useSpanishNotation ? 'C-D-E' : 'Do-Re-Mi';
}

function toggleLyricsOnly() {
  lyricsOnly = !lyricsOnly;
  savePref('cancionero.lyricsOnly', lyricsOnly);
  updateLyricsButton();
  if (currentIndex !== null) renderSong();
}

// "C" tachada = quitar acordes · "C" normal = volver a mostrarlos
function updateLyricsButton() {
  const btn = document.getElementById('lyrics-toggle');
  btn.classList.toggle('crossed', !lyricsOnly);
  btn.title = lyricsOnly ? 'Mostrar acordes' : 'Solo letra (quitar acordes)';
  btn.setAttribute('aria-label', btn.title);
}

// Botón "Cej": muestra u oculta la cejilla (apartado 5b), igual que el de solo letra
function toggleCapo() {
  hideCapo = !hideCapo;
  savePref('cancionero.hideCapo', hideCapo);
  updateCapoButton();
  if (currentIndex !== null) renderSong();
}
function updateCapoButton() {
  const btn = document.getElementById('capo-toggle');
  btn.classList.toggle('crossed', !hideCapo);
  btn.title = hideCapo ? 'Mostrar la cejilla' : 'Ocultar la cejilla';
  btn.setAttribute('aria-label', btn.title);
}

// (el modo noche al abrir la página se aplica en index.html, antes de pintarla)
function toggleDark() {
  const dark = document.body.classList.toggle('dark');
  savePref('cancionero.dark', dark);
  updateDarkButton();
}

function updateDarkButton() {
  document.getElementById('dark-toggle').textContent =
    document.body.classList.contains('dark') ? '☀️' : '🌙';
}

// A- / A+ (de 10 a 24 px)
function changeFontSize(delta) {
  fontSize = Math.max(10, Math.min(24, fontSize + delta));
  savePref('cancionero.fontSize', fontSize);
  if (currentIndex !== null) renderSong();
}


// ── 11. ENLACE DIRECTO A UNA CANCIÓN Y COMPARTIR ─────────────────────────────
// La dirección lleva la canción y el tono: …/cancionero/#205 o #205/+2 (semitonos)

function songLink() {
  const s = SONGS[currentIndex];
  return '#' + encodeURIComponent(s.code) +
    (transposeSteps ? '/' + (transposeSteps > 0 ? '+' : '') + transposeSteps : '');
}

function updateLinkInAddressBar(addStep) {
  const url = location.pathname + location.search + songLink();
  if (addStep) history.pushState(null, '', url);
  else         history.replaceState(null, '', url);
}

// Lee la dirección: devuelve { index, steps } o null si no hay canción o no existe
function songFromLink() {
  const m = decodeURIComponent(location.hash.slice(1)).match(/^([^\/]+)(?:\/([+-]?\d+))?$/);
  if (!m) return null;
  const code  = m[1].trim().toLowerCase();
  const index = SONGS.findIndex(s => s.code.toLowerCase() === code);
  if (index === -1) return null;
  return { index, steps: parseInt(m[2] || '0', 10) };
}

// Al abrir la web con un enlace: se deja la lista "debajo" en el historial, para que "atrás" vuelva a ella
function openFromLink() {
  if (!location.hash) return;
  if (openSharedListFromLink()) return;   // enlace a una lista (#lista=…), apartado 12d
  const found = songFromLink();
  history.replaceState(null, '', location.pathname + location.search);   // la lista, sin canción
  if (found) loadSong(found.index, found.steps, true);
}

// Botones "atrás" / "adelante" del navegador o del móvil
window.addEventListener('popstate', () => {
  const found = songFromLink();
  if (found) loadSong(found.index, found.steps, false);
  else if (currentIndex !== null) closeSong();
  if (!found && SONGS.length && newSharedListInLink()) openSharedListFromLink();   // enlace de lista pegado con la web abierta (12d)
});

// Botón 📤: en el móvil, menú de compartir del teléfono; en el ordenador, copia el enlace
async function shareSong() {
  const s     = SONGS[currentIndex];
  const url   = location.href;
  const title = `${s.code} · ${s.title}` + (transposeSteps ? ` (${formatTones(transposeSteps)})` : '');
  await shareOrCopy(title, title, url, 'Enlace copiado');
}

// En el móvil, menú de compartir del teléfono; en el ordenador, copia el enlace (y avisa con copied)
async function shareOrCopy(title, text, url, copied) {
  const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (isTouch && navigator.share) {
    try { await navigator.share({ title, text, url }); } catch (e) {}   // cancelar no es un error
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast(copied);
  } catch (e) {
    showToast('Copia este enlace: ' + url);
  }
}

// Aviso corto abajo de la pantalla
let toastTimer = null;
function showToast(text) {
  const t = document.getElementById('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), text.length > 20 ? 6000 : 2500);
}


// ── 12. BOTÓN FLOTANTE 🔍 ────────────────────────────────────────────────────
// Aparece cuando el cuadro de búsqueda ya no se ve; al pulsarlo sube arriba (sin abrir el teclado)

function updateTopButton() {
  const search = document.getElementById('search');
  const hidden = window.scrollY > search.offsetTop + search.offsetHeight;
  document.getElementById('top-btn').classList.toggle('show', hidden);
}

function goToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

window.addEventListener('scroll', updateTopButton, { passive: true });


// ── 12b. IMPRIMIR / GUARDAR EN PDF (🖨️) ──────────────────────────────────────
// Abre la ventana de imprimir del navegador, que también tiene "Guardar como PDF".
// Se imprime la canción tal como se ve (tono, Do-Re-Mi, solo letra). El aspecto en papel
// está en estilos.css (apartado IMPRIMIR). Mientras se imprime, el título de la página es
// el de la canción, para que el PDF se guarde con ese nombre ("205 · Título (+1 tono)").

const PAGE_TITLE = document.title;
function printSong() {
  const s = SONGS[currentIndex];
  document.title = `${s.code} · ${s.title}` + (transposeSteps ? ` (${formatTones(transposeSteps)})` : '');
  preparePrintCopy();
  window.print();
}
window.addEventListener('afterprint', () => { document.title = PAGE_TITLE; });

// Copia de la canción solo para el papel (en pantalla no se ve), en 2 columnas para gastar menos.
// Se parte por estrofas (separadas por una línea vacía) y una estrofa solo se corta si no cabe
// entera en una columna; aun así, una línea de acordes nunca se separa de la letra de debajo.
// Se llena primero la columna izquierda y solo lo que no cabe pasa a la derecha (column-fill:auto
// en estilos.css). La letra se ajusta a la línea más ancha para que quepa en media hoja (A4),
// como mucho a 10 pt (las canciones más anchas, de unos 58 caracteres, quedan a 7 pt).
// Se prepara al pulsar 🖨️ y también con Ctrl+P (evento beforeprint).
function preparePrintCopy() {
  if (document.body.classList.contains('printing-list')) return;   // se está imprimiendo una lista (12c)
  const pre = document.querySelector('#song pre');
  if (!pre || document.getElementById('song-viewer').style.display !== 'block') return;
  let copy = document.getElementById('song-print');
  if (!copy) {
    copy = document.createElement('div');
    copy.id = 'song-print';
    document.getElementById('song').after(copy);
  }
  copy.style.setProperty('--print-size', printSize(pre.innerText) + 'pt');
  copy.innerHTML = printStanzas(pre.innerHTML).join('');
}
window.addEventListener('beforeprint', preparePrintCopy);

// Tamaño de letra (pt) para que la línea más ancha quepa en media hoja: 252 pt = ancho de una columna
function printSize(text) {
  const widest = Math.max(...text.split('\n').map(l => l.trimEnd().length), 1);
  return Math.min(10, Math.floor(252 / (0.61 * widest) * 4) / 4);
}

// Estrofas → bloques; dentro, cada línea de acordes va pegada a la línea siguiente
function printStanzas(preHtml) {
  const lines = preHtml.split('\n').map(l => l.replace(/\s+(<\/span>)?$/, '$1'));   // sin espacios al final
  const isChords = l => l.includes('class="chord-line"');
  const out = [];
  let stanza = [];
  const closeStanza = () => {
    if (!stanza.length) return;
    let blocks = '';
    for (let i = 0; i < stanza.length; i++) {
      if (isChords(stanza[i]) && i + 1 < stanza.length && !isChords(stanza[i + 1])) {
        blocks += `<div class="pair">${stanza[i]}\n${stanza[i + 1]}</div>`;
        i++;
      } else {
        blocks += `<div class="pair">${stanza[i]}</div>`;
      }
    }
    out.push(`<div class="stanza">${blocks}</div>`);
    stanza = [];
  };
  for (const line of lines) {
    if (line.trim()) stanza.push(line); else closeStanza();
  }
  closeStanza();
  return out;
}


// ── 12c. MIS LISTAS (📋) ─────────────────────────────────────────────────────
// Listas de canciones propias con nombre (p. ej. "Misa domingo", "Convivencias"), guardadas en
// el navegador de cada uno. El botón 📋 de arriba activa o desactiva el "modo lista": con él
// activado se ve la lista elegida encima del buscador, y sale un ➕ en cada canción (en la lista
// general y dentro de la canción abierta); ✓ = ya está en la lista (pulsar para quitarla). Sin
// el modo lista la web se ve como siempre y las listas no se borran.
// - El título del recuadro es un desplegable para elegir la lista o crear una nueva;
//   ✏️ cambia el nombre y 🗑️ borra la lista (pulsando dos veces).
// - Ordenar con ⬆ ⬇ y quitar con ✕.
// - Cada canción recuerda su tono: el que tenía al añadirla desde dentro, y el que se le ponga
//   después mientras se ve desde la lista.
// - Al abrir una canción desde la lista, ⏪ ⏩ pasan por la lista, cada una en su tono.
// Se guarda por código ({ code, steps }), así sigue valiendo aunque se reordene el Sheet.
// Si una canción ya no está en el Sheet, no sale.
// (Hasta la versión 4 había una sola lista, "cancionero.myList": al abrir esta versión pasa a ser
// la lista "Mi lista", sin perder nada.)

const DEFAULT_LIST_NAME = 'Mi lista';
let listMode         = loadPref('cancionero.listMode', false) === true;
let lists            = loadLists();   // [{ name, songs: [{ code, steps }] }]
let activeList       = Math.min(Math.max(0, Math.floor(Number(loadPref('cancionero.activeList', 0)) || 0)), lists.length - 1);
let myList           = lists[activeList].songs;   // canciones de la lista elegida
let openedFromMyList = false;    // la canción abierta se ha abierto desde la lista
let listEdit         = null;     // escribiendo un nombre: 'new' (lista nueva) o 'rename' (cambiar nombre)
let deleteConfirm    = false;    // 🗑️ pulsado una vez: falta confirmar

// Canciones guardadas, limpias: [{ code, steps }]
function cleanSongs(saved) {
  return Array.isArray(saved)
    ? saved.filter(e => e && typeof e.code === 'string')
           .map(e => ({ code: e.code, steps: (Number(e.steps) % 12) || 0 }))
    : [];
}

function loadLists() {
  const saved = loadPref('cancionero.lists', null);
  const list = Array.isArray(saved)
    ? saved.filter(l => l && typeof l.name === 'string' && l.name.trim())
           .map(l => ({ name: l.name.trim().slice(0, 40), songs: cleanSongs(l.songs) }))
    : [];
  // primera vez con esta versión: la lista de antes pasa a llamarse "Mi lista"
  return list.length ? list : [{ name: DEFAULT_LIST_NAME, songs: cleanSongs(loadPref('cancionero.myList', [])) }];
}

function saveMyList() {
  lists[activeList].songs = myList;
  savePref('cancionero.lists', lists);
  savePref('cancionero.activeList', activeList);
}

function listName() {
  return lists[activeList].name;
}

// Los nombres los escribe la gente (o llegan en un enlace): se muestran como texto, nunca como código
function esc(text) {
  return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Nombre sin repetir: si ya hay una "Misa", la nueva se llama "Misa (2)"
function uniqueName(name, except = -1) {
  let n = name, k = 2;
  while (lists.some((l, i) => i !== except && l.name.toLowerCase() === n.toLowerCase())) n = `${name} (${k++})`;
  return n;
}

// Canciones de una lista que existen en el Sheet: [{ code, steps, index }]
function existingSongs(list) {
  return list
    .map(e => ({ ...e, index: SONGS.findIndex(s => s.code === e.code) }))
    .filter(e => e.index !== -1);
}

// La lista que se ve: la compartida que se está mirando (apartado 12d) o la elegida
function myListSongs() {
  return existingSongs(sharedList || myList);
}

function myListIndexes() {
  return myListSongs().map(e => e.index);
}

// Posición en la lista de una canción (posición en SONGS), o -1
function myListPos(index) {
  return myListIndexes().indexOf(index);
}

// ¿⏪ ⏩ siguen la lista? Si se ha abierto desde ella, el modo lista está activado y sigue en ella
function navigatingMyList() {
  return openedFromMyList && listMode && myListPos(currentIndex) !== -1;
}

// Botón 📋: activa o desactiva el modo lista
function toggleListMode() {
  listMode = !listMode;
  savePref('cancionero.listMode', listMode);
  if (!listMode && sharedList) { closeSharedList(); return; }   // al cerrar, se deja de ver la compartida
  refreshMyList();
}

// Vuelve a pintar todo lo que depende de las listas
function refreshMyList() {
  listEdit      = null;
  deleteConfirm = false;
  document.getElementById('list-toggle').classList.toggle('on', listMode);
  document.getElementById('list-toggle').title = listMode ? 'Cerrar mis listas' : 'Mis listas';
  renderMyList();
  if (SONGS.length) renderList();          // ➕ / ✓ en cada fila (y ⏪ ⏩)
  if (currentIndex !== null) updateViewerListButton();
}

// ➕ / ✓ de cada fila de la lista general (solo en modo lista)
function listAddButton(index) {
  if (!listMode || sharedList) return '';   // mirando una lista compartida no se añade
  const inList = myListPos(index) !== -1;
  const label  = esc((inList ? 'Quitar de «' : 'Añadir a «') + listName() + '»');
  return `<button class="list-add${inList ? ' in-list' : ''}" onclick="event.stopPropagation(); toggleInMyList(${index}, 0)"
    title="${label}" aria-label="${label}">${inList ? '✓' : '➕'}</button>`;
}

// Añade la canción (con el tono indicado) a la lista elegida, o la quita si ya estaba
function toggleInMyList(index, steps) {
  const code = SONGS[index].code;
  const pos  = myList.findIndex(e => e.code === code);
  if (pos === -1) {
    myList.push({ code, steps });
    showToast(`Añadida a «${listName()}»`);
  } else {
    myList.splice(pos, 1);
    showToast(`Quitada de «${listName()}»`);
  }
  myList = existingSongs(myList).map(({ code, steps }) => ({ code, steps }));   // fuera las que ya no existen
  saveMyList();
  refreshMyList();
}

// Botón de dentro de la canción: ➕ Añadir a «Misa» / ✓ En «Misa» (2 de 5)
function updateViewerListButton() {
  const btn = document.getElementById('list-add-btn');
  btn.style.display = listMode ? '' : 'none';
  if (!listMode) return;
  const pos = myListPos(currentIndex);
  btn.disabled = !!sharedList;
  if (sharedList) {   // mirando una lista compartida: solo dice en qué puesto va
    btn.style.display = pos === -1 ? 'none' : '';
    btn.classList.add('in-list');
    btn.textContent = `📋 ${sharedName} (${pos + 1} de ${myListIndexes().length})`;
    btn.title = 'Lista compartida';
    return;
  }
  btn.classList.toggle('in-list', pos !== -1);
  btn.textContent = pos === -1 ? `➕ Añadir a «${listName()}»` : `✓ En «${listName()}» (${pos + 1} de ${myListIndexes().length})`;
  btn.title = pos === -1 ? 'Añadir a la lista con el tono actual' : 'Quitar de la lista';
}

function toggleCurrentInMyList() {
  toggleInMyList(currentIndex, transposeSteps);   // se guarda con el tono que tiene ahora
}

// Abre la canción que está en la posición pos de la lista, en su tono guardado
function openMyListSong(pos) {
  const e = myListSongs()[pos];
  if (e) loadSong(e.index, e.steps, true, true);
}

// Si la canción abierta se ve desde la lista, la lista guarda su tono nuevo
function rememberListTone() {
  if (!navigatingMyList()) return;
  const code = SONGS[currentIndex].code;
  const e = (sharedList || myList).find(e => e.code === code);
  if (e) { e.steps = transposeSteps; if (!sharedList) saveMyList(); renderMyList(); }
}

// ⬆ (delta = -1) / ⬇ (+1): mueve la canción de la posición pos
function moveInMyList(pos, delta) {
  const list = myListSongs().map(({ code, steps }) => ({ code, steps }));
  const to = pos + delta;
  if (to < 0 || to >= list.length) return;
  [list[pos], list[to]] = [list[to], list[pos]];
  myList = list;
  saveMyList();
  refreshMyList();
}

function removeFromMyList(pos) {
  toggleInMyList(myListSongs()[pos].index, 0);
}

// Desplegable: elegir otra lista, o "Nueva lista…"
function selectList(value) {
  if (value === 'new') {
    listEdit = 'new';
    deleteConfirm = false;
    renderMyList();
    return;
  }
  activeList = Math.min(Math.max(0, Number(value) || 0), lists.length - 1);
  myList = lists[activeList].songs;
  saveMyList();
  refreshMyList();
}

// ✏️ Cambiar el nombre
function startRenameList() {
  listEdit = 'rename';
  deleteConfirm = false;
  renderMyList();
}

// ✔ del cuadro del nombre (o tecla Intro): crea la lista nueva o cambia el nombre
function confirmListName() {
  const input = document.getElementById('list-name-input');
  const typed = (input ? input.value : '').trim().slice(0, 40);
  if (listEdit === 'new') {
    lists.push({ name: uniqueName(typed || `Lista ${lists.length + 1}`), songs: [] });
    activeList = lists.length - 1;
    myList = lists[activeList].songs;
    showToast(`Lista «${listName()}» creada`);
  } else if (listEdit === 'rename' && typed) {
    lists[activeList].name = uniqueName(typed, activeList);
  }
  saveMyList();
  refreshMyList();
}

function cancelListName() {
  refreshMyList();
}

function listNameKey(event) {
  if (event.key === 'Enter') confirmListName();
  if (event.key === 'Escape') cancelListName();
}

// 🗑️ Borrar la lista elegida (la primera pulsación solo pide confirmar). Si era la única,
// queda una "Mi lista" vacía.
function deleteList() {
  if (!deleteConfirm) {
    deleteConfirm = true;
    listEdit = null;
    renderMyList();
    return;
  }
  const name = listName();
  lists.splice(activeList, 1);
  if (!lists.length) lists.push({ name: DEFAULT_LIST_NAME, songs: [] });
  activeList = Math.max(0, activeList - 1);
  myList = lists[activeList].songs;
  saveMyList();
  showToast(`Lista «${name}» borrada`);
  refreshMyList();
}

// El recuadro de las listas (encima del buscador)
function renderMyList() {
  const box = document.getElementById('my-list');
  box.style.display = listMode ? 'block' : 'none';
  if (!listMode) return;
  const songs = myListSongs();
  const count = songs.length ? ` <span class="my-list-count">(${songs.length})</span>` : '';
  let html;
  if (sharedList) {
    html = `<div class="my-list-title">📋 ${esc(sharedName)}${count}</div>
       <p class="my-list-empty">Lista compartida contigo</p>
       <div class="shared-buttons">
         <button class="shared-save" onclick="saveSharedList()">💾 Guardar en mis listas</button>
         <button onclick="closeSharedList()" title="Volver a mis listas">✕ Cerrar</button>
       </div>`;
  } else {
    const options = lists.map((l, i) =>
      `<option value="${i}"${i === activeList ? ' selected' : ''}>${esc(l.name)}</option>`).join('');
    html = `<div class="my-list-title">📋
         <select id="list-select" onchange="selectList(this.value)" aria-label="Elegir lista">${options}<option value="new">➕ Nueva lista…</option></select>${count}
         <span class="list-tools">
           <button onclick="startRenameList()" title="Cambiar el nombre" aria-label="Cambiar el nombre">✏️</button>
           <button onclick="deleteList()" title="Borrar la lista" aria-label="Borrar la lista">🗑️</button>
           ${songs.length ? '<button id="share-list-btn" onclick="shareMyList()" title="Compartir la lista" aria-label="Compartir la lista">📤</button>' : ''}
           ${songs.length ? '<button id="print-list-btn" onclick="printList()" title="Imprimir la lista o guardarla en PDF" aria-label="Imprimir la lista">🖨️</button>' : ''}
         </span></div>`;
    if (listEdit) {
      const value = listEdit === 'rename' ? listName() : '';
      const placeholder = listEdit === 'new' ? 'Nombre de la lista nueva' : 'Nombre de la lista';
      html += `<div class="list-name-edit">
         <input id="list-name-input" maxlength="40" value="${esc(value)}" placeholder="${placeholder}" onkeydown="listNameKey(event)">
         <button class="shared-save" onclick="confirmListName()">✔ ${listEdit === 'new' ? 'Crear' : 'Guardar'}</button>
         <button onclick="cancelListName()">✕</button>
       </div>`;
    }
    if (deleteConfirm) {
      html += `<div class="shared-buttons">
         <button class="delete-confirm" onclick="deleteList()">¿Borrar «${esc(listName())}»? Pulsa otra vez</button>
         <button onclick="refreshMyList()">✕ No</button>
       </div>`;
    }
  }
  if (!SONGS.length) {
    html += '<p class="my-list-empty">Cargando canciones...</p>';
  } else if (!songs.length) {
    html += '<p class="my-list-empty">Está vacía. Pulsa ➕ en una canción para añadirla.</p>';
  } else {
    html += '<ol>' + songs.map((e, pos) => {
      const s = SONGS[e.index];
      const active = navigatingMyList() && e.index === currentIndex;
      const tone = e.steps ? `<span class="my-list-tone">${formatTones(e.steps)}</span>` : '';
      return `<li class="${active ? 'active' : ''}" onclick="openMyListSong(${pos})">
        <span class="my-list-num">${pos + 1}</span>
        <span class="my-list-name"><span class="song-code">${s.code}</span>${s.title}</span>${tone}
        ${sharedList ? '' : `<span class="my-list-buttons">
          <button onclick="event.stopPropagation(); moveInMyList(${pos}, -1)" ${pos === 0 ? 'disabled' : ''} title="Subir" aria-label="Subir">⬆️</button>
          <button onclick="event.stopPropagation(); moveInMyList(${pos}, 1)" ${pos === songs.length - 1 ? 'disabled' : ''} title="Bajar" aria-label="Bajar">⬇️</button>
          <button onclick="event.stopPropagation(); removeFromMyList(${pos})" title="Quitar de la lista" aria-label="Quitar de la lista">✕</button>
        </span>`}
      </li>`;
    }).join('') + '</ol>';
  }
  box.innerHTML = html;
  const input = document.getElementById('list-name-input');
  if (input) { input.focus(); input.select(); }
}


// 🖨️ del recuadro: imprime (o guarda en PDF) todas las canciones de la lista, seguidas, cada una en
// su tono y como se ven (Do-Re-Mi, solo letra). Mismo papel que una canción (apartado 12b): se llena
// primero la columna izquierda y luego la derecha. Cada canción lleva su título y su tamaño de letra.
// Para sacar cada canción se pinta un momento en el visor y luego se deja todo como estaba.
function printList() {
  const songs = myListSongs();
  if (!songs.length) return;
  const was = { index: currentIndex, steps: transposeSteps };
  const pre = () => document.querySelector('#song pre');
  let html = `<h2 class="list-print-title">📋 ${esc(listName())}</h2>`;
  for (const e of songs) {
    currentIndex = e.index;
    transposeSteps = e.steps;
    song = songInTone(e.index, transposeSteps);
    renderSong();
    const stanzas = printStanzas(pre().innerHTML);
    const head = `<div class="print-song-title">${esc(document.getElementById('viewer-title').textContent)}</div>
      <div class="print-song-meta">${esc(document.getElementById('viewer-meta').textContent)}</div>`;
    // el título va pegado a la primera estrofa (no se queda solo al final de una columna)
    html += `<div class="print-song" style="--print-size:${printSize(pre().innerText)}pt">
      <div class="stanza">${head}${(stanzas.shift() || '').replace(/^<div class="stanza">|<\/div>$/g, '')}</div>${stanzas.join('')}</div>`;
  }
  // se deja el visor como estaba
  currentIndex = was.index;
  transposeSteps = was.steps;
  if (currentIndex !== null) {
    song = songInTone(currentIndex, transposeSteps);
    renderSong();
  }
  let copy = document.getElementById('list-print');
  if (!copy) {
    copy = document.createElement('div');
    copy.id = 'list-print';
    document.body.appendChild(copy);
  }
  copy.innerHTML = html;
  document.body.classList.add('printing-list');
  document.title = listName();
  window.print();
}
window.addEventListener('afterprint', () => document.body.classList.remove('printing-list'));


// ── 12d. COMPARTIR UNA LISTA CON UN ENLACE ───────────────────────────────────
// El 📤 del recuadro comparte un enlace con las canciones en orden, el tono de cada una (en
// semitonos, como el de una canción) y el nombre de la lista:
//   …/cancionero/#lista=H03+2,205,302-1&nombre=Misa%20domingo
// (los enlaces de la versión 4, sin "&nombre=", siguen valiendo: se llaman "Lista compartida").
// Quien lo abre ve la lista arriba (se activa el modo lista), sin tocar sus listas: puede abrir
// las canciones (en su tono, con ⏪ ⏩), y "💾 Guardar en mis listas" la guarda como una lista
// nueva con ese nombre. Si solo tiene una lista y está vacía, se guarda directamente en su
// lugar. "✕ Cerrar" vuelve a sus listas.
// Mientras se mira, la dirección conserva el #lista=… (así "atrás" y recargar la mantienen).

const SHARED_DEFAULT_NAME = 'Lista compartida';
let sharedList = null;    // lista compartida que se está mirando ([{ code, steps }]) o null
let sharedName = '';      // su nombre

// Enlace de la lista que se ve
function listLink() {
  const items = myListSongs().map(e =>
    encodeURIComponent(e.code) + (e.steps ? (e.steps > 0 ? '+' : '') + e.steps : ''));
  const name = sharedList ? sharedName : listName();
  return location.origin + location.pathname + '#lista=' + items.join(',') + '&nombre=' + encodeURIComponent(name);
}

// Partes de un enlace de lista: { codes, name } sin descodificar, o null si no lo es
function listLinkParts() {
  const m = location.hash.slice(1).match(/^lista=([^&]*)(?:&nombre=(.*))?$/i);
  return m ? { codes: m[1], name: m[2] || '' } : null;
}

function safeDecode(text) {
  try { return decodeURIComponent(text); } catch (e) { return text; }
}

// Lee un enlace de lista: [{ code, steps }] (solo las canciones que existen), o null si no lo es
function sharedListFromLink() {
  const parts = listLinkParts();
  if (!parts) return null;
  const list = [];
  for (const item of safeDecode(parts.codes).split(',')) {
    const p = item.trim().match(/^([^+\-\s]+)([+-]\d+)?$/);
    if (!p) continue;
    const s = SONGS.find(s => s.code.toLowerCase() === p[1].toLowerCase());
    if (s && !list.some(e => e.code === s.code))
      list.push({ code: s.code, steps: (parseInt(p[2] || '0', 10) % 12) || 0 });
  }
  return list;
}

// Nombre que trae el enlace (o "Lista compartida" si no trae)
function sharedNameFromLink() {
  const parts = listLinkParts();
  const name = parts ? safeDecode(parts.name).trim().slice(0, 40) : '';
  return name || SHARED_DEFAULT_NAME;
}

// ¿La dirección lleva una lista distinta de la que ya se ve? (p. ej. se pega un enlace con la web abierta)
function newSharedListInLink() {
  const list = sharedListFromLink();
  return list !== null && JSON.stringify(list) !== JSON.stringify(sharedList || myList);
}

// Al abrir la web con un enlace de lista. Devuelve true si lo era.
function openSharedListFromLink() {
  const list = sharedListFromLink();
  if (list === null) return false;
  const name = sharedNameFromLink();
  listMode = true;
  savePref('cancionero.listMode', true);
  if (!list.length) {                          // ninguna canción válida: la web normal
    history.replaceState(null, '', location.pathname + location.search);
    refreshMyList();
  } else if (lists.length === 1 && !existingSongs(myList).length) {   // una sola lista y vacía: se guarda en su lugar
    lists[0] = { name: name === SHARED_DEFAULT_NAME ? DEFAULT_LIST_NAME : name, songs: list };
    activeList = 0;
    myList = lists[0].songs;
    saveMyList();
    history.replaceState(null, '', location.pathname + location.search);
    refreshMyList();
    showToast(`Lista «${listName()}» guardada`);
  } else {
    sharedList = list;
    sharedName = name;
    refreshMyList();
  }
  window.scrollTo(0, 0);
  return true;
}

// Deja la dirección sin #lista=… (si hay una canción abierta, ya lleva la suya)
function clearListLink() {
  if (currentIndex === null) history.replaceState(null, '', location.pathname + location.search);
}

// 💾 Guardar en mis listas: se guarda como una lista nueva con su nombre, y queda elegida
function saveSharedList() {
  lists.push({ name: uniqueName(sharedName), songs: sharedList.map(({ code, steps }) => ({ code, steps })) });
  activeList = lists.length - 1;
  myList = lists[activeList].songs;
  saveMyList();
  sharedList = null;
  clearListLink();
  refreshMyList();
  showToast(`Guardada en tus listas: «${listName()}»`);
}

// ✕ Cerrar: se deja de mirar la lista compartida y se vuelve a las listas propias
function closeSharedList() {
  sharedList = null;
  clearListLink();
  refreshMyList();
}

// 📤 de la lista: en el móvil, menú de compartir del teléfono; en el ordenador, copia el enlace
async function shareMyList() {
  const songs = myListSongs();
  const url   = listLink();
  const title = `${sharedList ? sharedName : listName()} (${songs.length} ${songs.length === 1 ? 'canción' : 'canciones'})`;
  const text  = title + ':\n' + songs.map((e, i) => {
    const s = SONGS[e.index];
    return `${i + 1}. ${s.code} · ${s.title}` + (e.steps ? ` (${formatTones(e.steps)})` : '');
  }).join('\n');
  await shareOrCopy(title, text, url, 'Enlace de la lista copiado');
}


// ── 12e. SIN CONEXIÓN (sw.js) ────────────────────────────────────────────────
// El archivo sw.js guarda en el navegador la web y las canciones cada vez que se abren con
// conexión, y las usa cuando no la hay (siempre pide primero lo nuevo a internet).
// Aquí: se activa sw.js, y si las canciones vienen de la copia guardada sale un aviso arriba
// "📴 Sin conexión: canciones guardadas el 24/11/2026 a las 20:15".

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

function sheetCopyInfo(resp, text) {
  const note = document.getElementById('offline-note');
  if (resp.headers.get('X-Cancionero-Copia')) {
    const when = new Date(resp.headers.get('X-Cancionero-Guardado') || '');
    const date = isNaN(when) ? '' : ` el ${when.toLocaleDateString('es-ES')} a las ${when.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
    note.textContent = `📴 Sin conexión: canciones guardadas${date}.`;
    note.style.display = 'block';
    return;
  }
  note.style.display = 'none';
  // Copia de las canciones (la guarda también la página, porque la primera vez que se abre la
  // web sw.js aún no está funcionando)
  if (window.caches) {
    const headers = { 'Content-Type': 'text/csv; charset=utf-8', 'X-Cancionero-Guardado': new Date().toISOString() };
    caches.open('cancionero').then(c => c.put(SHEET_CSV_URL, new Response(text, { headers }))).catch(() => {});
  }
}


// ── 12f. DESPLAZAMIENTO AUTOMÁTICO (▶️) ─────────────────────────────────────
// Botón redondo abajo a la izquierda, solo con una canción abierta. ▶️ = la página baja sola;
// ⏸️ = pararla. Mientras baja salen − y + para la velocidad (1 a 10, se recuerda en el navegador).
// Se para al tocar la pantalla, mover con el dedo o la rueda del ratón, pulsar una tecla de
// desplazamiento, llegar al final, o abrir/cerrar una canción. Mientras baja, se pide al móvil
// que no apague la pantalla (si el navegador lo permite).

// Píxeles por segundo de cada velocidad (1 = muy despacio … 10 = muy deprisa)
const SCROLL_SPEEDS = [5, 7, 9, 12, 15, 19, 24, 30, 38, 48];
let scrollSpeed = Math.max(1, Math.min(10, Math.round(Number(loadPref('cancionero.scrollSpeed', 4))) || 4));
let autoScrolling = false;
let scrollPos = 0, scrollLastTime = 0, wakeLock = null;

function toggleAutoScroll() {
  if (autoScrolling) stopAutoScroll(); else startAutoScroll();
}

function startAutoScroll() {
  if (currentIndex === null) return;
  // Si ya está al final, no hay nada que bajar
  if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
    showToast('Ya estás al final de la canción');
    return;
  }
  autoScrolling = true;
  scrollPos = window.scrollY;
  scrollLastTime = 0;
  try { navigator.wakeLock.request('screen').then(l => { wakeLock = l; }).catch(() => {}); } catch (e) {}
  updateAutoScrollButton();
  requestAnimationFrame(autoScrollStep);
}

function stopAutoScroll() {
  if (!autoScrolling) return;
  autoScrolling = false;
  try { if (wakeLock) wakeLock.release(); } catch (e) {}
  wakeLock = null;
  updateAutoScrollButton();
}

function autoScrollStep(time) {
  if (!autoScrolling) return;
  if (scrollLastTime) {
    const seconds = Math.min(0.1, (time - scrollLastTime) / 1000);   // tras una pausa, sin saltos
    // Si la página se ha movido por otra cosa (p. ej. aún está bajando hasta la canción), se sigue desde ahí
    if (Math.abs(window.scrollY - scrollPos) > 2) scrollPos = window.scrollY;
    scrollPos += SCROLL_SPEEDS[scrollSpeed - 1] * seconds;
    window.scrollTo(0, scrollPos);
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
      stopAutoScroll();   // final de la canción
      return;
    }
  }
  scrollLastTime = time;
  requestAnimationFrame(autoScrollStep);
}

function changeScrollSpeed(delta) {
  scrollSpeed = Math.max(1, Math.min(10, scrollSpeed + delta));
  savePref('cancionero.scrollSpeed', scrollSpeed);
  updateAutoScrollButton();
}

// Se ve solo con una canción abierta; − velocidad + solo mientras baja
function updateAutoScrollButton() {
  document.getElementById('autoscroll').classList.toggle('show', currentIndex !== null);
  document.getElementById('autoscroll').classList.toggle('on', autoScrolling);
  const btn = document.getElementById('autoscroll-btn');
  btn.textContent = autoScrolling ? '⏸️' : '▶️';
  btn.title = autoScrolling ? 'Parar el desplazamiento' : 'Desplazamiento automático';
  btn.setAttribute('aria-label', btn.title);
  document.getElementById('autoscroll-value').textContent = scrollSpeed;
}

// Tocar la pantalla (fuera de estos botones), la rueda o las flechas / AvPág / RePág → se para
function stopOnUserAction(e) {
  if (autoScrolling && !e.target.closest('#autoscroll')) stopAutoScroll();
}
['touchstart', 'mousedown', 'wheel'].forEach(ev =>
  window.addEventListener(ev, stopOnUserAction, { passive: true }));
window.addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) stopAutoScroll();
});


// ── 12g. CANCIONES AL DÍA AL VOLVER A LA WEB / APP ──────────────────────────
// La app instalada se queda abierta en segundo plano. Cada vez que se vuelve a ella (o a la
// pestaña), se vuelven a leer las canciones del Sheet, sin borrar la lista mientras carga.
// Si nada ha cambiado, no se toca nada. Si algo ha cambiado, se pone al día la lista, y la
// canción abierta sigue abierta en el mismo tono, en el mismo sitio de la página.
// Sin conexión: si sw.js da la copia guardada, sale el aviso 📴 como al abrir; si falla, se
// sigue con lo que había. Como mucho una vez cada 30 segundos.

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastSheetLoad > 30000)
    loadFromSheet(SONGS.length > 0);   // si la primera vez falló, se carga como al abrir
});

// Vuelve a pintar la canción que estaba abierta con lo nuevo del Sheet (la busca por código y
// título; si su código ha cambiado, por título). Si ya no está, se cierra.
function keepOpenSong(old) {
  let i = SONGS.findIndex(s => s.code === old.code && s.title === old.title);
  if (i === -1) i = SONGS.findIndex(s => s.title === old.title);
  if (i === -1) i = SONGS.findIndex(s => s.code === old.code);
  renderThemeFilter();
  if (i === -1) {   // la han quitado del Sheet
    history.replaceState(null, '', location.pathname + location.search);
    closeSong();
    return;
  }
  const y = window.scrollY;
  currentIndex = i;
  song = songInTone(i, transposeSteps);
  renderSong();
  renderList();
  if (old.code !== SONGS[i].code) updateLinkInAddressBar(false);   // el enlace con el código nuevo
  window.scrollTo(0, y);
}


// ── 13. INICIO ───────────────────────────────────────────────────────────────
updateNotationButton();
updateLyricsButton();
updateCapoButton();
updateDarkButton();
refreshMyList();
loadFromSheet();
