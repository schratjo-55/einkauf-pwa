/**
 * Kategorien in fester Supermarkt-Laufweg-Reihenfolge,
 * de-AT Kollation und österreichisches Offline-Keyword-Wörterbuch.
 */

export const CATEGORIES = Object.freeze([
  Object.freeze({ id: 'produce', label: 'Obst & Gemüse', shortLabel: 'Obst & Gem.' }),
  Object.freeze({ id: 'bakery', label: 'Brot & Gebäck', shortLabel: 'Brot & Geb.' }),
  Object.freeze({ id: 'dairy', label: 'Kühlregal & Milch', shortLabel: 'Kühlregal' }),
  Object.freeze({ id: 'meat_fish', label: 'Fleisch/Wurst/Fisch', shortLabel: 'Fleisch/Fisch' }),
  Object.freeze({ id: 'frozen', label: 'Tiefkühl', shortLabel: 'Tiefkühl' }),
  Object.freeze({ id: 'dry_baking', label: 'Trockensortiment & Backen', shortLabel: 'Trocken & Backen' }),
  Object.freeze({ id: 'canned_oils_spices', label: 'Konserven/Öle/Gewürze', shortLabel: 'Konserven & Öle' }),
  Object.freeze({ id: 'beverages', label: 'Getränke', shortLabel: 'Getränke' }),
  Object.freeze({ id: 'drugstore_household', label: 'Drogerie & Haushalt', shortLabel: 'Drogerie' }),
  Object.freeze({ id: 'other', label: 'Sonstiges', shortLabel: 'Sonstiges' }),
]);

export const CATEGORY_MAP = Object.freeze(
  Object.fromEntries(CATEGORIES.map((cat) => [cat.id, cat]))
);

export const CATEGORY_ORDER = Object.freeze(
  Object.fromEntries(CATEGORIES.map((cat, index) => [cat.id, index]))
);

export const VALID_CATEGORY_IDS = new Set(CATEGORIES.map((cat) => cat.id));

export function isValidCategory(id) {
  return typeof id === 'string' && VALID_CATEGORY_IDS.has(id);
}

export const AT_COLLATOR = new Intl.Collator('de-AT', {
  sensitivity: 'base',
  numeric: true,
});

export function compareDeAT(a, b) {
  return AT_COLLATOR.compare(String(a ?? ''), String(b ?? ''));
}

export function normalizeItemName(text) {
  return String(text ?? '')
    .trim()
    .toLocaleLowerCase('de-AT')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-•*,.:;!?()[\]]+|[\s,.:;!?]+$/g, '');
}

/**
 * Grundwörterbuch österreichischer und standarddeutscher Supermarkt-Begriffe.
 * Reihenfolge und Scoring schützen vor falschen Substring-Treffern (z. B. "eis" in "reis"/"fleisch").
 */
export const AT_KEYWORD_DICTIONARY = Object.freeze({
  produce: [
    'paradeiser', 'rispenparadeiser', 'cocktailparadeiser', 'tomate', 'tomaten',
    'erdäpfel', 'kartoffel', 'kartoffeln', 'karfiol', 'blumenkohl', 'melanzani',
    'aubergine', 'marille', 'marillen', 'ribisel', 'zwetschke', 'zwetschken',
    'vogerlsalat', 'häuptelsalat', 'rucola', 'salat', 'fisolen', 'kren',
    'schwammerl', 'eierschwammerl', 'champignons', 'pilze', 'apfel', 'äpfel',
    'birne', 'birnen', 'banane', 'bananen', 'orange', 'orangen', 'mandarine',
    'zitrone', 'zitronen', 'limette', 'trauben', 'weintrauben', 'erdbeeren',
    'himbeeren', 'heidelbeeren', 'blaubeeren', 'kiwi', 'mango', 'ananas',
    'avocado', 'avocados', 'gurke', 'gurken', 'paprika', 'zucchini', 'karotte',
    'karotten', 'möhre', 'möhren', 'zwiebel', 'zwiebeln', 'jungzwiebel',
    'knoblauch', 'ingwer', 'kraut', 'weißkraut', 'rotkraut', 'kohlrabi',
    'sellerie', 'kürbis', 'spinat', 'brokkoli', 'lauch', 'petersilie',
    'schnittlauch', 'basilikum', 'kräuter', 'obst', 'gemüse', 'radieschen',
  ],
  bakery: [
    'semmel', 'semmeln', 'kaisersemmel', 'kornspitz', 'salzstangerl',
    'weckerl', 'kipferl', 'mohnflesserl', 'flesserl', 'schwarzbrot',
    'mischbrot', 'bauernbrot', 'vollkornbrot', 'toastbrot', 'toast', 'brot',
    'gebäck', 'golatsche', 'topfengolatsche', 'krapfen', 'strietzel',
    'brezel', 'laugenstangerl', 'baguette', 'ciabatta', 'croissant',
    'kuchen', 'strudel', 'apfelstrudel', 'plunder',
  ],
  dairy: [
    'milch', 'vollmilch', 'haltbarmilch', 'hafermilch', 'mandelmilch',
    'sojamilch', 'buttermilch', 'topfen', 'magertopfen', 'speisetopfen',
    'schlagobers', 'obers', 'sahne', 'sauerrahm', 'rahm', 'creme fraiche',
    'crème fraîche', 'joghurt', 'naturjoghurt', 'fruchtjoghurt', 'skyr',
    'butter', 'teebutter', 'sauerrahmbutter', 'margarine', 'käse', 'bergkäse',
    'emmentaler', 'gouda', 'mozzarella', 'feta', 'parmesan', 'frischkäse',
    'cottage cheese', 'camembert', 'brie', 'aufstrich', 'liptauer', 'hummus',
    'eier', 'freilandeier', 'bioeier', 'germ', 'frischhefe', 'hefe',
    'blätterteig', 'strudelteig', 'pizzateig', 'tofu', 'pudding', 'topfencreme',
  ],
  meat_fish: [
    'faschiertes', 'hackfleisch', 'extrawurst', 'leberkäse', 'käsleberkäse',
    'käsekrainer', 'frankfurter', 'debreziner', 'knacker', 'bratwurst',
    'wurst', 'würstel', 'schinken', 'beinschinken', 'rohschinken', 'speck',
    'bauchspeck', 'salami', 'kantwurst', 'streichwurst', 'hendl', 'huhn',
    'hühnerbrust', 'hühnerfilet', 'pute', 'putenbrust', 'schnitzel', 'karree',
    'schopf', 'tafelspitz', 'rindfleisch', 'schweinefleisch', 'fleisch',
    'steak', 'gulaschfleisch', 'lachs', 'räucherlachs', 'forelle', 'fisch',
    'garnelen', 'shrimps', 'kabeljau', 'zander', 'hering',
  ],
  frozen: [
    'tk', 'tiefkühl', 'tiefgekühlt', 'tk pizza', 'tk spinat', 'tk erbsen',
    'cremespinat', 'speiseeis', 'eis', 'vanilleeis', 'schokoeis', 'fruchteis',
    'wassereis', 'pommes', 'pommes frites', 'fischstäbchen', 'germknödel',
    'marillenknödel', 'zwetschkenknödel', 'tiefkühlpizza', 'tiefkühlgemüse',
    'tiefkühlbeeren', 'kroketten',
  ],
  dry_baking: [
    'mehl', 'glattes mehl', 'griffiges mehl', 'universalmehl', 'dinkelmehl',
    'vollkornmehl', 'zucker', 'staubzucker', 'kristallzucker', 'brauner zucker',
    'vanillezucker', 'backpulver', 'trockengerm', 'natron', 'grieß', 'polenta',
    'reis', 'basmatireis', 'risottoreis', 'nudeln', 'pasta', 'spaghetti',
    'penne', 'fusilli', 'fleckerl', 'hörnchen', 'lasagneblätter', 'couscous',
    'bulgur', 'linsen', 'haferflocken', 'müsli', 'cornflakes', 'semmelbrösel',
    'brösel', 'paniermehl', 'schokolade', 'kekse', 'biskotten', 'waffeln',
    'chips', 'salzstangen', 'nüsse', 'walnüsse', 'haselnüsse', 'mandeln',
    'rosinen', 'kakao', 'kaffee', 'kaffeebohnen', 'kaffeekapseln', 'tee',
    'schwarztee', 'früchtetee', 'kräutertee', 'grüntee', 'knäckebrot',
    'zwieback', 'puddingpulver', 'gelatine',
  ],
  canned_oils_spices: [
    'öl', 'kernöl', 'kürbiskernöl', 'olivenöl', 'rapsöl', 'sonnenblumenöl',
    'essig', 'apfelessig', 'balsamico', 'weinessig', 'salz', 'meersalz',
    'pfeffer', 'paprikapulver', 'curry', 'kümmel', 'majoran', 'oregano',
    'zimt', 'muskat', 'gewürz', 'gewürze', 'suppenwürfel', 'gemüsesuppe',
    'brühe', 'senf', 'estragonsenf', 'kremser senf', 'ketchup', 'mayonnaise',
    'mayo', 'paradeismark', 'tomatenmark', 'passata', 'pelati', 'dosentomaten',
    'essiggurkerl', 'gurkerl', 'pfefferoni', 'oliven', 'kapern', 'mais',
    'bohnen', 'kidneybohnen', 'kichererbsen', 'thunfisch', 'thunfischdose',
    'sardinen', 'marmelade', 'marillenmarmelade', 'konfitüre', 'honig',
    'nutella', 'pesto', 'sojasauce', 'worcestersauce', 'kokosmilch',
  ],
  beverages: [
    'wasser', 'mineralwasser', 'soda', 'sodawasser', 'leitungswasser',
    'apfelsaft', 'orangensaft', 'multivitaminsaft', 'saft', 'fruchtsaft',
    'holundersirup', 'himbeersirup', 'sirup', 'almdudler', 'cola', 'limo',
    'limonade', 'eistee', 'tonic', 'energy', 'bier', 'radler', 'wein',
    'weißwein', 'rotwein', 'grüner veltliner', 'veltliner', 'zweigelt',
    'spritzer', 'prosecco', 'sekt', 'most', 'sturm',
  ],
  drugstore_household: [
    'klopapier', 'wc-papier', 'toilettenpapier', 'küchenrolle', 'taschentücher',
    'servietten', 'waschmittel', 'weichspüler', 'spülmittel', 'geschirrspülmittel',
    'geschirrspültabs', 'spültabs', 'tabs', 'klarspüler', 'regeneriersalz',
    'wettex', 'schwamm', 'putzmittel', 'allzweckreiniger', 'glasreiniger',
    'wc-reiniger', 'entkalker', 'müllsäcke', 'mistkübelbeutel', 'müllbeutel',
    'alufolie', 'frischhaltefolie', 'backpapier', 'gefrierbeutel', 'zahnpasta',
    'zahnbürste', 'zahnseide', 'mundspülung', 'duschgel', 'shampoo',
    'haarspülung', 'seife', 'handseife', 'deo', 'deodorant', 'creme',
    'handcreme', 'sonnencreme', 'pflaster', 'wattestäbchen', 'wattepads',
    'tampons', 'binden', 'windeln', 'feuchttücher', 'katzenfutter', 'hundefutter',
    'katzenstreu', 'batterien', 'kerzen', 'teelichter',
  ],
});

const SAFE_SHORT_SUFFIXES = new Set(['öl', 'tee']);

const FLAT_KEYWORDS = [];
for (const [categoryId, keywords] of Object.entries(AT_KEYWORD_DICTIONARY)) {
  for (const rawKw of keywords) {
    const kw = normalizeItemName(rawKw);
    if (!kw) continue;
    FLAT_KEYWORDS.push({
      kw,
      categoryId,
      isPhrase: kw.includes(' '),
    });
  }
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Ordnet einen Artikelnamen offline einer der 10 Supermarkt-Kategorien zu.
 * Priorität: 1) learnedCategories, 2) TK-Signal, 3) AT-Wörterbuch (Komposita-sicher), 4) 'other'.
 */
export function categorizeItem(name, learnedCategories = {}) {
  const key = normalizeItemName(name);
  if (!key) return 'other';

  if (learnedCategories && isValidCategory(learnedCategories[key])) {
    return learnedCategories[key];
  }

  const tokens = key.split(/[\s/\-,]+/).filter(Boolean);

  if (
    tokens.includes('tk') ||
    tokens.includes('tiefkühl') ||
    tokens.includes('tiefgekühlt')
  ) {
    return 'frozen';
  }

  let bestCategory = 'other';
  let bestScore = 0;

  for (const entry of FLAT_KEYWORDS) {
    const { kw, categoryId, isPhrase } = entry;
    let score = 0;

    if (key === kw) {
      score = 1000 + kw.length;
    } else if (isPhrase) {
      const phraseRe = new RegExp(`(^|[\\s/\\-,])${escapeRegex(kw)}($|[\\s/\\-,])`);
      if (phraseRe.test(key)) {
        score = 800 + kw.length;
      }
    } else if (tokens.includes(kw)) {
      score = 600 + kw.length;
    } else {
      for (const token of tokens) {
        if (kw.length >= 4 && token.endsWith(kw)) {
          score = Math.max(score, 400 + kw.length);
        } else if (
          SAFE_SHORT_SUFFIXES.has(kw) &&
          token.length >= kw.length + 3 &&
          token.endsWith(kw)
        ) {
          score = Math.max(score, 400 + kw.length);
        } else if (kw.length >= 5 && token.startsWith(kw)) {
          score = Math.max(score, 200 + kw.length);
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestCategory = categoryId;
    }
  }

  return bestCategory;
}
