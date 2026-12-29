/**
 * EN/DE strings (German uses "du"). `de` is typed `Record<Key, string>`, so a missing German key
 * fails tsc. Precedence: ?lang= → saved choice → Element's clientLanguage → navigator → en.
 * A unit test checks that every {param} appears in both languages.
 */
const en = {
  title: "Honk, Hilde!",
  tagline: "Granny Hilde moves out on Sunday. Pack her van together, a few pieces a day.",
  letsPack: "Let's pack!",
  practice: "Practice Move",
  practiceSub: "Your own van, no room needed",
  daily: "Daily Van",
  dailySub: "Same van for everyone today",
  garage: "Practice Garage",
  garageSub: "Endless boxes, beat your best",
  back: "Back",
  help: "How to play",
  settings: "Settings",
  done: "Done",
  cancel: "Cancel",
  ok: "OK",
  you: "You",
  vanMoving: "MOVING",
  local: "Local mode: this van lives in this browser. Open a second tab with &name=B to play together.",

  // the room van
  vanFor: "Van for {who}",
  noVan: "No van yet",
  noVanSub: "Start one and the whole room can pack it, a few pieces a day until Sunday.",
  startVan: "Start a van",
  starting: "Loading the van…",
  syncing: "Asking the room what is going on…",
  startBusy: "Others played here in the last few days, but their van has not reached this device yet. The game asked them for it: wait a moment, or start a new van anyway.",
  startAnyway: "Start a new van anyway",
  startFailed: "That did not work. Did you allow the game's permissions?",
  dayOf: "Day {d} of {n}",
  lastDay: "Last day!",
  vanGone: "The van has left",
  vanTrip: "The van is on its way",
  newBoxesIn: "New boxes in {t}",
  packedOf: "{p} of {n} packed",
  curb: "Curb",
  curbEmpty: "The curb is empty",
  curbLeft: "{n} curb pieces left today",
  curbLeft1: "1 curb piece left today",
  curbNone: "No curb pieces left today",
  tray: "Your boxes",
  trayUsed: "All used. New boxes tomorrow!",
  trayGone: "This van has left. No more boxes.",
  list: "List",
  notes: "Note",
  ferdl: "Ferdl",
  nextDay: "Next day",
  tp: "TP",
  tpName: "Tape points",
  tpHelp: "Tape points (TP) are your score. You get 1 for every box square you place, 10 for a strapped line, 30 for two at once, 60 for three and 100 for four or more. Packing furniture, luring the cat, rescuing a piece from the curb and keeping your note's wish give a few more.",
  tpYou: "You have {n} tape points.",
  tapToPlace: "Drag a piece into the van, or tap it and then tap a square.",
  noFit: "Doesn't fit there",
  pendingBadge: "sending…",
  movers: "Movers",

  // toasts
  "toast.bounced": "{who} got there first, your box is on the curb.",
  "toast.bouncedAnon": "Someone got there first, your box is on the curb.",
  "toast.taken": "Oma Hilde says: that one is already in the van.",
  "toast.nofit": "That piece does not fit there any more. It stays on the curb.",
  "toast.rebound": "{who} started a van first: you are in it now.",
  "toast.reboundLost": "{who}'s van was there first, so you pack in it now. Your {n} pieces in the other van do not count, but today's boxes are yours again.",
  "toast.reboundLost1": "{who}'s van was there first, so you pack in it now. Your piece in the other van does not count, but today's boxes are yours again.",
  "toast.medal": "Medal: {icon} {name}",
  "toast.credit": "Honk credit! You helped Hilde move.",
  "toast.sendFailed": "Could not send. Check your connection and try again.",
  "toast.invalid": "That did not count.",
  "toast.openOk": "Done: everyone can save in this room now.",
  "toast.openDenied": "The permission was not granted.",
  "toast.openFailed": "That did not work (are you still allowed to change permissions?)",
  "toast.lured": "Pfeffer hopped into the basket!",
  "toast.dashboard": "Pfeffer rides on the dashboard now.",
  "toast.escape": "Meow! Pfeffer was walled in and escaped.",
  "toast.ferdl": "Ferdl carried a box back to the curb.",
  "toast.noteKept": "Your note's wish came true! +5 TP",

  // the end
  honk: "Honk honk!",
  honkSub: "{who} packed the last piece. Hilde drives off with Pfeffer on the dashboard!",
  honkSubYou: "You packed the last piece. Hilde drives off with Pfeffer on the dashboard!",
  honkSubSolo: "Everything is packed. Hilde drives off with Pfeffer on the dashboard!",
  trip: "Second trip",
  tripSub: "{p} of {n} packed. Hilde shrugs and makes coffee. The rest goes next week.",
  checking: "Last piece! Checking that nobody was faster…",
  nextVan: "Load the next van",
  again: "Play again",
  yourTp: "You: {n} TP",

  // movers per van generation
  "mover.hilde": "Granny Hilde",
  "mover.gerda": "Aunt Gerda",
  "mover.kurt": "Uncle Kurt",
  "mover.mia": "Cousin Mia",
  "mover.hilde2": "Hilde again (she missed the garden)",

  // furniture
  "kind.clock": "Grandfather clock",
  "kind.basket": "Cat basket",
  "kind.sofa_l": "Corner sofa",
  "kind.sofa_r": "Corner sofa",
  "kind.wardrobe": "Wardrobe",
  "kind.teapot": "Teapot",
  "kind.lamp": "Standard lamp",
  "kind.table": "Coffee table",
  "kind.chair": "Armchair",
  "kind.tv": "Old TV",
  "kind.plant": "Rubber plant",
  "kind.shelf": "Bookshelf",
  "kind.sewing": "Sewing machine",
  "kind.piano": "Piano",
  "kind.aquarium": "Aquarium",
  "kind.bicycle": "Bicycle",
  "kind.box": "Moving box",

  // box labels (doodled on the cardboard)
  "label.0": "BOOKS",
  "label.1": "KITCHEN",
  "label.2": "WINTER",
  "label.3": "TOYS",
  "label.4": "DISHES",
  "label.5": "SHOES",
  "label.6": "RECORDS",
  "label.7": "LINEN",

  // Hilde's list
  listTitle: "Hilde's list",
  listPacked: "packed",
  listInVan: "in the van",
  listCurb: "on the curb",
  listComing: "arrives day {d}",
  listHint: "A piece counts as packed when a strapped row or column goes through it.",

  // notes
  noteTitle: "Pin a note",
  notePick: "Tap 1 to 4 squares in the van for your note.",
  noteCells: "{n} of 4 squares",
  noteWhat: "What should it say?",
  noteOwn: "Or write your own",
  noteWish: "Wish for a piece (optional)",
  noteNoWish: "No wish",
  notePin: "Pin it",
  noteOne: "You have one note at a time: a new one replaces your old one.",
  "preset.sofa_here": "Free for the sofa!",
  "preset.dont_block": "Don't block!",
  "preset.clock_corner": "Corner for the clock",
  "preset.your_turn": "Your turn, Grandpa!",
  "preset.lure_cat": "Lure the cat here",

  // Ferdl
  ferdlTitle: "Call Neighbour Ferdl",
  ferdlSub: "Nothing you have fits? Once a day Ferdl carries one moving box back to the curb. Tap a box in the van.",
  ferdlNot: "Ferdl only comes when nothing you have fits anywhere.",
  ferdlUsed: "Ferdl already helped you today.",

  // cat
  "cat.van": "Pfeffer naps here. Nothing can be strapped through her row or column.",
  "cat.basket": "Pfeffer is in her basket. Strap it to pack her!",
  "cat.dashboard": "Pfeffer rides on the dashboard.",
  "cat.roof": "Pfeffer naps on the roof rack.",

  // news strip
  "news.strap": "{who} strapped {n} lines",
  "news.strap1": "{who} strapped a line",
  "news.pack": "{who} packed the {item}",
  "news.lure": "{who} lured Pfeffer into the basket",
  "news.catMove": "Pfeffer moved to a new napping spot",
  "news.ferdl": "Ferdl carried a box out for {who}",
  "news.note": "{who} pinned a note",
  "news.deliver": "{n} new pieces on the curb",
  "news.deliver1": "A new piece is on the curb",
  "news.bounce": "{who}'s box landed on the curb",
  "news.rescue": "{who} rescued a box from the curb",
  "news.none": "Nothing new since your last visit.",

  // settings
  language: "Language",
  sound: "Sound",
  soundOn: "On",
  soundOff: "Off",
  yourColor: "Your colour",
  "openState.why": "Room members cannot save their medals as room state here, so they can get lost for late joiners. You may change that.",
  "openState.go": "Let everyone save",
  motion: "Animations follow your system's reduce motion setting.",

  // solo
  score: "Score",
  best: "Best {n}",
  gameOver: "No more room!",
  gameOverSub: "{n} points. Nothing fits any more.",
  stuck: "Stuck? Next day",
  soloDay: "Day {d} of {n}",
  dailyStars: "Daily Van: {n} of 3 stars",

  // help
  "help.1": "Drag your 3 moving boxes into the van. Pieces never turn.",
  "help.2": "A full row or column gets strapped and lifted onto the roof rack.",
  "help.3": "Hilde's furniture arrives on the curb. Anyone can pack it. It counts when a strap goes through it.",
  "help.4": "Pfeffer the cat naps in the van and blocks her row and column. Put the cat basket next to her!",
  "help.5": "Two people dropped on the same spot? The later box goes to the curb. Nothing is lost.",
  "help.6": "New boxes every day. Pack everything before Sunday and Hilde honks!",
  "help.7": "The yellow badge shows your tape points (TP): 1 per box square, 10 or more for every strapped line.",
  noteWants: "wants: {item}",

  // boot
  bootWaiting: "Connecting to the chat… {s} s",
  bootNoApi: "This chat app can't run game widgets yet. Try Element on a computer, or play solo.",
  bootAllow: "Please allow the game's permissions in the chat app.",
  playSolo: "Play solo instead",
  retry: "Try again",

  // full screen
  "fs.enter": "Full screen",
  "fs.exit": "Exit full screen",
  "fs.max": "Maximise",
  "fs.unmax": "Restore size",
  "fs.how": "Bigger game",
  "fs.confirmTitle": "Maximise for the room?",
  "fs.confirmSub": "Your browser does not allow full screen here, so the game asks Element to show it big. That changes the widget layout for everyone in this room, and Element reloads the game.",
  "fs.go": "Maximise",
  "fs.forbidden": "You may not change the room layout here. Ask a room admin, or pin the widget and use ⤢.",
  "fs.denied": "The layout permission was not granted.",
  "fs.error": "That did not work.",
  "fs.tipElement": "In Element: pin the game (Room info → Extensions → pin), then press ⤢ in its header.",
  "fs.tipFull": "This app already shows the game as big as it gets.",
  "fs.tipOther": "Use your chat app's maximise button, or open the game in its own window.",
  "fs.newTab": "Open in a new tab",

  // weekday names for "Sunday!"
  sunday: "Sunday",
  today: "Today",
};

export type Key = keyof typeof en;

const de: Record<Key, string> = {
  title: "Hup, Hilde!",
  tagline: "Oma Hilde zieht am Sonntag aus. Packt ihren Umzugswagen zusammen, jeden Tag ein paar Teile.",
  letsPack: "Los, packen!",
  practice: "Übungsumzug",
  practiceSub: "Dein eigener Wagen, ohne Raum",
  daily: "Tageswagen",
  dailySub: "Heute für alle derselbe Wagen",
  garage: "Übungsgarage",
  garageSub: "Endlos Kisten, knack deinen Rekord",
  back: "Zurück",
  help: "So geht's",
  settings: "Einstellungen",
  done: "Fertig",
  cancel: "Abbrechen",
  ok: "OK",
  you: "Du",
  vanMoving: "UMZUG",
  local: "Lokaler Modus: Dieser Wagen lebt in diesem Browser. Öffne einen zweiten Tab mit &name=B, um zusammen zu spielen.",

  vanFor: "Wagen für {who}",
  noVan: "Noch kein Wagen",
  noVanSub: "Starte einen, und der ganze Raum packt mit, jeden Tag ein paar Teile bis Sonntag.",
  startVan: "Wagen starten",
  starting: "Der Wagen wird beladen…",
  syncing: "Ich frage den Raum, was los ist…",
  startBusy: "Andere haben hier in den letzten Tagen gespielt, aber ihr Wagen ist noch nicht auf diesem Gerät angekommen. Das Spiel hat sie danach gefragt: Warte kurz, oder starte trotzdem einen neuen Wagen.",
  startAnyway: "Trotzdem neuen Wagen starten",
  startFailed: "Das hat nicht geklappt. Hast du die Berechtigungen des Spiels erlaubt?",
  dayOf: "Tag {d} von {n}",
  lastDay: "Letzter Tag!",
  vanGone: "Der Wagen ist losgefahren",
  vanTrip: "Der Wagen ist unterwegs",
  newBoxesIn: "Neue Kisten in {t}",
  packedOf: "{p} von {n} gepackt",
  curb: "Bordstein",
  curbEmpty: "Der Bordstein ist leer",
  curbLeft: "Heute noch {n} Teile vom Bordstein",
  curbLeft1: "Heute noch 1 Teil vom Bordstein",
  curbNone: "Heute keine Teile mehr vom Bordstein",
  tray: "Deine Kisten",
  trayUsed: "Alle verbraucht. Morgen gibt's neue!",
  trayGone: "Dieser Wagen ist weg. Keine Kisten mehr.",
  list: "Liste",
  notes: "Zettel",
  ferdl: "Ferdl",
  nextDay: "Nächster Tag",
  tp: "KP",
  tpName: "Klebepunkte",
  tpHelp: "Klebepunkte (KP) sind deine Punkte. Du bekommst 1 für jedes Kistenfeld, das du stellst, 10 für eine festgezurrte Reihe, 30 für zwei auf einmal, 60 für drei und 100 für vier oder mehr. Möbel packen, die Katze locken, ein Teil vom Bordstein retten und den Wunsch auf deinem Zettel erfüllen bringen noch ein paar dazu.",
  tpYou: "Du hast {n} Klebepunkte.",
  tapToPlace: "Zieh ein Teil in den Wagen, oder tipp es an und dann ein Feld.",
  noFit: "Passt da nicht",
  pendingBadge: "wird gesendet…",
  movers: "Packer",

  "toast.bounced": "{who} war schneller, deine Kiste steht am Bordstein.",
  "toast.bouncedAnon": "Jemand war schneller, deine Kiste steht am Bordstein.",
  "toast.taken": "Oma Hilde sagt: Das ist schon im Wagen.",
  "toast.nofit": "Das Teil passt da nicht mehr hin. Es bleibt am Bordstein.",
  "toast.rebound": "{who} hat zuerst einen Wagen gestartet: Du packst jetzt dort mit.",
  "toast.reboundLost": "Der Wagen von {who} war zuerst da, du packst jetzt dort mit. Deine {n} Teile im anderen Wagen zählen nicht, aber deine Kisten von heute hast du wieder.",
  "toast.reboundLost1": "Der Wagen von {who} war zuerst da, du packst jetzt dort mit. Dein Teil im anderen Wagen zählt nicht, aber deine Kisten von heute hast du wieder.",
  "toast.medal": "Medaille: {icon} {name}",
  "toast.credit": "Hup-Punkt! Du hast Hilde beim Umzug geholfen.",
  "toast.sendFailed": "Senden ging nicht. Prüf deine Verbindung und versuch es nochmal.",
  "toast.invalid": "Das hat nicht gezählt.",
  "toast.openOk": "Erledigt: Jetzt können alle in diesem Raum speichern.",
  "toast.openDenied": "Die Berechtigung wurde nicht erteilt.",
  "toast.openFailed": "Das hat nicht geklappt (darfst du die Berechtigungen noch ändern?)",
  "toast.lured": "Pfeffer ist in den Korb gehüpft!",
  "toast.dashboard": "Pfeffer fährt jetzt auf dem Armaturenbrett mit.",
  "toast.escape": "Miau! Pfeffer war eingemauert und ist ausgebüxt.",
  "toast.ferdl": "Ferdl hat eine Kiste zurück an den Bordstein getragen.",
  "toast.noteKept": "Der Wunsch auf deinem Zettel ist wahr geworden! +5 KP",

  honk: "Hup hup!",
  honkSub: "{who} hat das letzte Teil gepackt. Hilde fährt los, Pfeffer auf dem Armaturenbrett!",
  honkSubYou: "Du hast das letzte Teil gepackt. Hilde fährt los, Pfeffer auf dem Armaturenbrett!",
  honkSubSolo: "Alles gepackt. Hilde fährt los, Pfeffer auf dem Armaturenbrett!",
  trip: "Zweite Fahrt",
  tripSub: "{p} von {n} gepackt. Hilde zuckt mit den Schultern und kocht Kaffee. Der Rest kommt nächste Woche.",
  checking: "Letztes Teil! Ich prüfe, ob niemand schneller war…",
  nextVan: "Nächsten Wagen beladen",
  again: "Nochmal",
  yourTp: "Du: {n} KP",

  "mover.hilde": "Oma Hilde",
  "mover.gerda": "Tante Gerda",
  "mover.kurt": "Onkel Kurt",
  "mover.mia": "Cousine Mia",
  "mover.hilde2": "Nochmal Hilde (sie hat den Garten vermisst)",

  "kind.clock": "Standuhr",
  "kind.basket": "Katzenkorb",
  "kind.sofa_l": "Ecksofa",
  "kind.sofa_r": "Ecksofa",
  "kind.wardrobe": "Kleiderschrank",
  "kind.teapot": "Teekanne",
  "kind.lamp": "Stehlampe",
  "kind.table": "Couchtisch",
  "kind.chair": "Ohrensessel",
  "kind.tv": "Röhrenfernseher",
  "kind.plant": "Gummibaum",
  "kind.shelf": "Bücherregal",
  "kind.sewing": "Nähmaschine",
  "kind.piano": "Klavier",
  "kind.aquarium": "Aquarium",
  "kind.bicycle": "Fahrrad",
  "kind.box": "Umzugskiste",

  "label.0": "BÜCHER",
  "label.1": "KÜCHE",
  "label.2": "WINTER",
  "label.3": "SPIELZEUG",
  "label.4": "GESCHIRR",
  "label.5": "SCHUHE",
  "label.6": "PLATTEN",
  "label.7": "WÄSCHE",

  listTitle: "Hildes Liste",
  listPacked: "gepackt",
  listInVan: "im Wagen",
  listCurb: "am Bordstein",
  listComing: "kommt an Tag {d}",
  listHint: "Ein Teil gilt als gepackt, wenn eine festgezurrte Reihe oder Spalte durch es geht.",

  noteTitle: "Zettel anheften",
  notePick: "Tipp 1 bis 4 Felder im Wagen für deinen Zettel an.",
  noteCells: "{n} von 4 Feldern",
  noteWhat: "Was soll draufstehen?",
  noteOwn: "Oder schreib selbst",
  noteWish: "Wunsch-Teil (freiwillig)",
  noteNoWish: "Kein Wunsch",
  notePin: "Anheften",
  noteOne: "Du hast immer nur einen Zettel: Ein neuer ersetzt deinen alten.",
  "preset.sofa_here": "Platz fürs Sofa!",
  "preset.dont_block": "Nicht zustellen!",
  "preset.clock_corner": "Ecke für die Standuhr",
  "preset.your_turn": "Du bist dran, Opa!",
  "preset.lure_cat": "Hier die Katze locken",

  ferdlTitle: "Nachbar Ferdl rufen",
  ferdlSub: "Nichts von deinen Teilen passt? Einmal am Tag trägt Ferdl eine Umzugskiste zurück an den Bordstein. Tipp eine Kiste im Wagen an.",
  ferdlNot: "Ferdl kommt nur, wenn keins deiner Teile irgendwo passt.",
  ferdlUsed: "Ferdl hat dir heute schon geholfen.",

  "cat.van": "Pfeffer schläft hier. Durch ihre Reihe und Spalte kann nichts festgezurrt werden.",
  "cat.basket": "Pfeffer sitzt im Korb. Zurr ihn fest, dann ist sie gepackt!",
  "cat.dashboard": "Pfeffer fährt auf dem Armaturenbrett mit.",
  "cat.roof": "Pfeffer schläft auf dem Dachgepäckträger.",

  "news.strap": "{who} hat {n} Reihen festgezurrt",
  "news.strap1": "{who} hat eine Reihe festgezurrt",
  "news.pack": "{who} hat: {item} gepackt",
  "news.lure": "{who} hat Pfeffer in den Korb gelockt",
  "news.catMove": "Pfeffer hat einen neuen Schlafplatz",
  "news.ferdl": "Ferdl hat eine Kiste für {who} rausgetragen",
  "news.note": "{who} hat einen Zettel angeheftet",
  "news.deliver": "{n} neue Teile am Bordstein",
  "news.deliver1": "Ein neues Teil steht am Bordstein",
  "news.bounce": "Die Kiste von {who} steht am Bordstein",
  "news.rescue": "{who} hat eine Kiste vom Bordstein gerettet",
  "news.none": "Nichts Neues seit deinem letzten Besuch.",

  language: "Sprache",
  sound: "Ton",
  soundOn: "An",
  soundOff: "Aus",
  yourColor: "Deine Farbe",
  "openState.why": "Mitglieder können ihre Medaillen hier nicht als Raumstatus speichern, sodass sie für Nachzügler verloren gehen können. Du darfst das ändern.",
  "openState.go": "Alle speichern lassen",
  motion: "Animationen richten sich nach der Einstellung \u201eBewegung reduzieren\u201c deines Systems.",

  score: "Punkte",
  best: "Rekord {n}",
  gameOver: "Kein Platz mehr!",
  gameOverSub: "{n} Punkte. Nichts passt mehr.",
  stuck: "Fest? Nächster Tag",
  soloDay: "Tag {d} von {n}",
  dailyStars: "Tageswagen: {n} von 3 Sternen",

  "help.1": "Zieh deine 3 Umzugskisten in den Wagen. Teile drehen sich nie.",
  "help.2": "Eine volle Reihe oder Spalte wird festgezurrt und aufs Dach gehoben.",
  "help.3": "Hildes Möbel kommen an den Bordstein. Alle dürfen sie packen. Sie zählen, wenn ein Gurt durch sie geht.",
  "help.4": "Katze Pfeffer schläft im Wagen und blockiert ihre Reihe und Spalte. Stell den Katzenkorb neben sie!",
  "help.5": "Zwei haben aufs selbe Feld gezogen? Die spätere Kiste kommt an den Bordstein. Nichts geht verloren.",
  "help.6": "Jeden Tag neue Kisten. Packt alles vor Sonntag, dann hupt Hilde!",
  "help.7": "Das gelbe Schild zeigt deine Klebepunkte (KP): 1 pro Kistenfeld, 10 oder mehr für jede festgezurrte Reihe.",
  noteWants: "wünscht: {item}",

  bootWaiting: "Verbinde mit dem Chat… {s} s",
  bootNoApi: "Diese Chat-App kann noch keine Spiel-Widgets. Probier Element am Computer, oder spiel allein.",
  bootAllow: "Bitte erlaube die Berechtigungen des Spiels in der Chat-App.",
  playSolo: "Lieber allein spielen",
  retry: "Nochmal versuchen",

  "fs.enter": "Vollbild",
  "fs.exit": "Vollbild beenden",
  "fs.max": "Maximieren",
  "fs.unmax": "Normale Größe",
  "fs.how": "Größeres Spiel",
  "fs.confirmTitle": "Für den Raum maximieren?",
  "fs.confirmSub": "Dein Browser erlaubt hier kein Vollbild, darum bittet das Spiel Element, es groß zu zeigen. Das ändert das Widget-Layout für alle in diesem Raum, und Element lädt das Spiel neu.",
  "fs.go": "Maximieren",
  "fs.forbidden": "Du darfst das Raum-Layout hier nicht ändern. Frag eine Raum-Admin, oder pinne das Widget an und nutze ⤢.",
  "fs.denied": "Die Layout-Berechtigung wurde nicht erteilt.",
  "fs.error": "Das hat nicht geklappt.",
  "fs.tipElement": "In Element: Pinne das Spiel an (Rauminfo → Erweiterungen → anpinnen), dann drück ⤢ in seiner Kopfzeile.",
  "fs.tipFull": "Diese App zeigt das Spiel schon so groß wie möglich.",
  "fs.tipOther": "Nutze den Maximieren-Knopf deiner Chat-App, oder öffne das Spiel in einem eigenen Fenster.",
  "fs.newTab": "In neuem Tab öffnen",

  sunday: "Sonntag",
  today: "Heute",
};

export const DICTS = { en, de } as const;
export type Lang = keyof typeof DICTS;
let lang: Lang = "en";
const listeners = new Set<() => void>();
const LANG_KEY = "honkhilde.lang";

const ls = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const norm = (l?: string | null): Lang | null => {
  const s = (l ?? "").toLowerCase().slice(0, 2);
  return s === "de" ? "de" : s === "en" ? "en" : null;
};
const setDocLang = (l: Lang) => { if (typeof document !== "undefined") document.documentElement.lang = l; };

export function initLang(q: URLSearchParams) {
  const nav = typeof navigator !== "undefined" ? navigator.languages?.[0] ?? navigator.language : null;
  lang = norm(q.get("lang")) ?? norm(ls()?.getItem(LANG_KEY)) ?? norm(q.get("clientLanguage") ?? q.get("matrix_client_language")) ?? norm(nav) ?? "en";
  setDocLang(lang);
}

export function setLang(l: Lang) {
  lang = l;
  ls()?.setItem(LANG_KEY, l);
  setDocLang(l);
  listeners.forEach((f) => f());
}

/** Live language change from the client; ignored once the player chose a language. */
export function onClientLanguage(l?: string) {
  if (ls()?.getItem(LANG_KEY)) return;
  const n = norm(l);
  if (n && n !== lang) { lang = n; setDocLang(n); listeners.forEach((f) => f()); }
}

export const onLang = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const getLang = () => lang;

export function t(k: Key, vars: Record<string, string | number> = {}): string {
  const s = (DICTS[lang] as Record<string, string>)[k] ?? en[k] ?? k;
  return s.replace(/\{(\w+)\}/g, (_, v: string) => String(vars[v] ?? ""));
}

/** Plural: the `<key>1` form when n is 1 (if the dictionary has one), else `<key>` with {n}. */
export function tn(k: Key, n: number, vars: Record<string, string | number> = {}): string {
  const one = `${k}1`;
  return n === 1 && one in en ? t(one as Key, { ...vars, n }) : t(k, { ...vars, n });
}

/** Like t() for computed keys (kind.*, label.*, preset.*, mover.*); falls back to the key. */
export function tk(k: string, vars: Record<string, string | number> = {}): string {
  return k in en ? t(k as Key, vars) : k;
}
