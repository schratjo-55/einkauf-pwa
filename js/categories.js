/**
 * Kategorien in fester Supermarkt-Laufweg-Reihenfolge,
 * de-AT Kollation und umfassendes österreichisches Offline-Keyword-Wörterbuch.
 */

export const CATEGORIES = Object.freeze([
  Object.freeze({ id: 'produce', label: 'Obst & Gemüse', shortLabel: 'Obst & Gem.' }),
  Object.freeze({ id: 'bakery', label: 'Brot & Gebäck', shortLabel: 'Brot & Geb.' }),
  Object.freeze({ id: 'dairy', label: 'Kühlregal & Milch', shortLabel: 'Kühlregal' }),
  Object.freeze({ id: 'meat_fish', label: 'Fleisch/Wurst/Fisch', shortLabel: 'Fleisch/Fisch' }),
  Object.freeze({ id: 'service_counter', label: 'Feinkost', shortLabel: 'Feinkost' }),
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

export const DEFAULT_CATEGORY_ORDER = Object.freeze(CATEGORIES.map((cat) => cat.id));

export const VALID_CATEGORY_IDS = new Set(CATEGORIES.map((cat) => cat.id));

export function isValidCategory(id) {
  return typeof id === 'string' && VALID_CATEGORY_IDS.has(id);
}

/**
 * Normalisiert eine benutzerdefinierte Kategorie-Reihenfolge:
 * - Behält alle gültigen, eindeutigen Kategorie-IDs in der angegebenen Reihenfolge
 * - Ignoriert ungültige oder doppelte IDs
 * - Ergänzt fehlende/neue Kategorie-IDs am Ende in Standardreihenfolge
 */
export function normalizeCategoryOrder(rawOrder) {
  const seen = new Set();
  const result = [];
  if (Array.isArray(rawOrder)) {
    for (const id of rawOrder) {
      if (isValidCategory(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }
  for (const id of DEFAULT_CATEGORY_ORDER) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

/**
 * Pflegt eine neu sortierte Teilmenge (z. B. aktuell sichtbare Einkaufslisten-Kategorien)
 * per Slot-Replacement in die vollständige Kategorie-Reihenfolge ein.
 * Alle nicht enthaltenen (unsichtbaren) Kategorien behalten exakt ihre bisherige Position.
 */
export function mergeVisibleCategoryOrder(fullOrder, reorderedVisibleIds) {
  const base = normalizeCategoryOrder(fullOrder);
  if (!Array.isArray(reorderedVisibleIds) || reorderedVisibleIds.length === 0) {
    return base;
  }
  const cleanVisible = [];
  const visibleSet = new Set();
  for (const id of reorderedVisibleIds) {
    if (isValidCategory(id) && !visibleSet.has(id)) {
      visibleSet.add(id);
      cleanVisible.push(id);
    }
  }
  if (cleanVisible.length <= 1) {
    return base;
  }
  const slotIndices = [];
  for (let i = 0; i < base.length; i += 1) {
    if (visibleSet.has(base[i])) {
      slotIndices.push(i);
    }
  }
  const result = [...base];
  for (let i = 0; i < slotIndices.length; i += 1) {
    result[slotIndices[i]] = cleanVisible[i];
  }
  return result;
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
 * Umfassendes österreichisches Supermarkt-Keyword-Wörterbuch (duplikatfrei über Kategorien).
 * Scoring und Längen-Grenzen schützen vor falschen Komposita-/Substring-Treffern
 * (z. B. "eis" trifft nicht "reis", "rindfleisch" oder "eisbergsalat").
 */
export const AT_KEYWORD_DICTIONARY = Object.freeze({
  produce: [
    'paradeiser', 'rispenparadeiser', 'cocktailparadeiser', 'cherryparadeiser',
    'cherrytomaten', 'tomate', 'tomaten', 'erdäpfel', 'heurige', 'süßkartoffel',
    'süßkartoffeln', 'kartoffel', 'kartoffeln', 'karfiol', 'blumenkohl',
    'melanzani', 'aubergine', 'auberginen', 'marille', 'marillen', 'aprikose',
    'aprikosen', 'ribisel', 'johannisbeeren', 'stachelbeeren', 'zwetschke',
    'zwetschken', 'pflaume', 'pflaumen', 'weichsel', 'weichseln', 'kirsche',
    'kirschen', 'vogerlsalat', 'feldsalat', 'häuptelsalat', 'kopfsalat',
    'eisbergsalat', 'römersalat', 'endiviensalat', 'radicchio', 'rucola',
    'chinakohl', 'salat', 'salatgurke', 'gurke', 'gurken', 'fisolen',
    'grüne bohnen', 'kren', 'meerrettich', 'schwammerl', 'eierschwammerl',
    'pfifferlinge', 'steinpilze', 'champignons', 'kräuterseitlinge', 'pilze',
    'kukuruz', 'kohlsprossen', 'rosenkohl', 'kohl', 'wirsing', 'weißkraut',
    'rotkraut', 'blaukraut', 'spitzkraut', 'kraut', 'kohlrabi', 'sellerie',
    'stangensellerie', 'knollensellerie', 'pastinake', 'pastinaken',
    'petersilwurzel', 'rote rübe', 'rote rüben', 'rote bete', 'rohnen',
    'karotte', 'karotten', 'gelbe rübe', 'gelbe rüben', 'möhre', 'möhren',
    'radieschen', 'rettich', 'zwiebel', 'zwiebeln', 'jungzwiebel',
    'jungzwiebeln', 'frühlingszwiebel', 'frühlingszwiebeln', 'schalotte',
    'schalotten', 'knoblauch', 'ingwer', 'kurkuma', 'chili', 'paprika',
    'spitzpaprika', 'zucchini', 'kürbis', 'hokkaido', 'butternut', 'spinat',
    'babyspinat', 'mangold', 'brokkoli', 'lauch', 'porree', 'spargel',
    'fenchel', 'artischocke', 'artischocken', 'petersilie', 'schnittlauch',
    'basilikum', 'koriander', 'rosmarin', 'thymian', 'minze', 'dille', 'dill',
    'suppengrün', 'suppengemüse', 'kräuter', 'apfel', 'äpfel', 'birne',
    'birnen', 'banane', 'bananen', 'orange', 'orangen', 'mandarine',
    'mandarinen', 'clementine', 'clementinen', 'grapefruit', 'pomelo',
    'zitrone', 'zitronen', 'limette', 'limetten', 'trauben', 'weintrauben',
    'erdbeere', 'erdbeeren', 'himbeere', 'himbeeren', 'heidelbeere',
    'heidelbeeren', 'blaubeere', 'blaubeeren', 'brombeere', 'brombeeren',
    'melone', 'wassermelone', 'honigmelone', 'kiwi', 'mango', 'ananas',
    'avocado', 'avocados', 'granatapfel', 'pfirsich', 'pfirsiche', 'nektarine',
    'nektarinen', 'kaki', 'feige', 'feigen', 'obst', 'gemüse',
  ],
  bakery: [
    'semmel', 'semmeln', 'kaisersemmel', 'kaisersemmeln', 'handsemmel',
    'handsemmeln', 'langsemmel', 'vollkornsemmel', 'kornspitz', 'vollkornspitz',
    'salzstangerl', 'sauerteigbrot', 'roggensauerteigbrot', 'marillenkrapfen',
    'käsestangerl', 'kümmelstangerl', 'laugenstangerl', 'stangerl', 'weckerl',
    'kürbiskernweckerl', 'sonnenblumenweckerl', 'mohnweckerl', 'wachauer',
    'wachauerlaberl', 'laberl', 'vinschgerl', 'kipferl', 'butterkipferl',
    'briochekipferl', 'mohnflesserl', 'flesserl', 'striezel', 'strietzel',
    'brioche', 'schwarzbrot', 'mischbrot', 'bauernbrot', 'roggenbrot',
    'vollkornbrot', 'dinkelbrot', 'krustenbrot', 'hausbrot', 'weißbrot',
    'toastbrot', 'vollkorntoast', 'buttertoast', 'toast', 'tramezzini', 'brot',
    'gebäck', 'golatsche', 'topfengolatsche', 'plunder', 'topfenplunder',
    'nussschnecke', 'zimtschnecke', 'krapfen', 'faschingskrapfen',
    'bauernkrapfen', 'buchteln', 'brezel', 'laugenbrezel', 'baguette',
    'ciabatta', 'fladenbrot', 'pita', 'wraps', 'tortilla', 'burger buns',
    'croissant', 'kuchen', 'gugelhupf', 'marmorkuchen', 'strudel',
    'apfelstrudel', 'topfenstrudel', 'mohnstrudel', 'nussstrudel',
    'tortenboden', 'biskuitboden',
  ],
  dairy: [
    'milch', 'vollmilch', 'leichtmilch', 'fettarme milch', 'haltbarmilch',
    'h-milch', 'rohmilch', 'heumilch', 'biomilch', 'bergbauernmilch',
    'laktosefreie milch', 'hafermilch', 'haferdrink', 'mandelmilch',
    'mandeldrink', 'sojamilch', 'sojadrink', 'reismilch', 'kokosdrink',
    'soja cuisine', 'sojasahne', 'hafersahne', 'kochcreme', 'alpro',
    'buttermilch', 'sauermilch', 'kefir', 'topfen', 'magertopfen',
    'speisetopfen', 'bröseltopfen', 'quark', 'schlagobers', 'obers',
    'kochobers', 'kaffeeobers', 'kaffeesahne', 'sahne', 'sauerrahm', 'rahm',
    'crème fraîche', 'creme fraiche', 'mascarpone', 'ricotta', 'schmand',
    'joghurt', 'naturjoghurt', 'fruchtjoghurt', 'griechisches joghurt',
    'trinkjoghurt', 'bifidus', 'skyr', 'molke', 'fruchtmolke', 'latella', 'butter',
    'teebutter', 'sauerrahmbutter', 'süßrahmbutter', 'kräuterbutter',
    'margarine', 'butterschmalz', 'ghee', 'käse', 'bergkäse', 'bergbaron', 'emmentaler',
    'gouda', 'edamer', 'tilsiter', 'butterkäse', 'mozzarella', 'burrata',
    'feta', 'schafkäse', 'ziegenkäse', 'halloumi', 'parmesan', 'grana padano',
    'pecorino', 'frischkäse', 'cottage cheese', 'hüttenkäse', 'camembert',
    'brie', 'gorgonzola', 'blauschimmelkäse', 'scheibenkäse', 'toastkäse',
    'schmelzkäse', 'reibkäse', 'pizzakäse', 'streichkäse', 'quargel',
    'aufstrich', 'liptauer', 'eiaufstrich', 'kräuteraufstrich',
    'kürbiskernaufstrich', 'hummus', 'tzatziki', 'guacamole', 'eier',
    'freilandeier', 'bioeier', 'bodenhaltungseier', 'wachteleier', 'germ',
    'frischhefe', 'hefe', 'blätterteig', 'strudelteig', 'pizzateig',
    'mürbteig', 'flammkuchenteig', 'spätzle', 'gnocchi', 'tortellini',
    'schupfnudeln', 'tofu', 'seitan', 'tempeh', 'pudding', 'milchreis',
    'grießbrei', 'topfencreme',
  ],
  meat_fish: [
    'faschiertes', 'rindsfaschiertes', 'gemischtes faschiertes', 'hackfleisch',
    'extrawurst', 'pikantwurst', 'gurkerlextra', 'pariser', 'neuburger',
    'leberkäse', 'käsleberkäse', 'käsekrainer', 'krainer', 'frankfurter',
    'wiener würstel', 'debreziner', 'burenwurst', 'knacker', 'berner würstel',
    'bratwurst', 'weißwurst', 'grillwürstel', 'cabanossi', 'kabanossi',
    'landjäger', 'hauswürstel', 'mettwurst', 'streichwurst', 'leberwurst',
    'leberpastete', 'pastete', 'preiselbeerpastete', 'wurst', 'würstel', 'aufschnitt', 'wurstaufschnitt',
    'schinken', 'beinschinken', 'toastschinken', 'putenschinken',
    'hühnerschinken', 'rohschinken', 'prosciutto', 'parmaschinken',
    'karreespeck', 'bauchspeck', 'frühstücksspeck', 'bacon', 'speck',
    'geselchtes', 'selchfleisch', 'salami', 'kantwurst', 'bergsteiger',
    'polnische', 'krakauer', 'presswurst', 'sulz', 'grammeln',
    'grammelschmalz', 'schweineschmalz', 'hendl', 'backhendl', 'brathendl',
    'huhn', 'hühnerbrust', 'hühnerfilet', 'hühnerkeulen', 'hühnerflügel',
    'pute', 'putenbrust', 'putenfilet', 'putenschnitzel', 'ente', 'gans',
    'schnitzel', 'schweinsschnitzel', 'kalbsschnitzel', 'karree',
    'schweinskarree', 'schopf', 'schopfbraten', 'bauchfleisch', 'kotelett',
    'spareribs', 'ripperl', 'schweinsbraten', 'schweinsfilet', 'lungenbraten',
    'tafelspitz', 'rindsbraten', 'rostbraten', 'beiried', 'hüferl',
    'rindfleisch', 'schweinefleisch', 'kalbfleisch', 'lammfleisch', 'wild',
    'fleisch', 'steak', 'gulaschfleisch', 'suppenfleisch', 'markknochen',
    'leber', 'lachs', 'räucherlachs', 'lachsfilet', 'forelle', 'saibling',
    'karpfen', 'zander', 'kabeljau', 'dorsch', 'seelachs', 'scholle', 'dorade',
    'makrele', 'hering', 'rollmops', 'matjes', 'bismarckhering', 'fisch',
    'fischfilet', 'garnelen', 'shrimps', 'scampi', 'tintenfisch', 'calamari',
    'muscheln',
  ],
  frozen: [
    'tk', 'tiefkühl', 'tiefgekühlt', 'tiefkühlkost', 'tk-pizza', 'tk pizza',
    'tiefkühlpizza', 'tk-spinat', 'tk spinat', 'cremespinat', 'tk-erbsen',
    'tk erbsen', 'tk-gemüse', 'tiefkühlgemüse', 'kaisergemüse', 'wokgemüse', 'röstgemüse', 'rostgemüse', 'iglo',
    'tk-beeren', 'tiefkühlbeeren', 'tk-himbeeren', 'tk-heidelbeeren',
    'tk-obst', 'speiseeis', 'eis', 'vanilleeis', 'schokoeis', 'erdbeereis',
    'fruchteis', 'wassereis', 'sorbet', 'eiscreme', 'eis am stiel', 'magnum',
    'cornetto', 'twinni', 'jolly', 'pommes', 'pommes frites', 'wedges',
    'kroketten', 'rösti', 'kartoffelpuffer', 'fischstäbchen', 'schlemmerfilet',
    'backfisch', 'chicken nuggets', 'nuggets', 'cordon bleu', 'germknödel',
    'marillenknödel', 'zwetschkenknödel', 'topfenknödel', 'frühlingsrollen',
    'kräuterbaguette', 'tiefkühltorte',
  ],
  dry_baking: [
    'mehl', 'glattes mehl', 'griffiges mehl', 'universalmehl', 'weizenmehl',
    'dinkelmehl', 'roggenmehl', 'vollkornmehl', 'maismehl', 'mandelmehl',
    'kokosmehl', 'speisestärke', 'maisstärke', 'maizena', 'stärke', 'zucker',
    'staubzucker', 'puderzucker', 'kristallzucker', 'feinkristallzucker',
    'würfelzucker', 'brauner zucker', 'rohrzucker', 'gelierzucker',
    'hagelzucker', 'vanillezucker', 'zimtzucker', 'birkenzucker', 'xylit',
    'erythrit', 'süßstoff', 'backpulver', 'trockengerm', 'trockenhefe',
    'natron', 'hirschhornsalz', 'gelatine', 'agar-agar', 'tortengelee',
    'sahnesteif', 'schlagobersfest', 'kuvertüre', 'schokoglasur',
    'schokotropfen', 'streusel', 'marzipan', 'backkakao', 'kakao',
    'kakaopulver', 'puddingpulver', 'grieß', 'weizengrieß', 'kindergrieß',
    'polenta', 'maisgrieß', 'reis', 'basmatireis', 'jasminreis',
    'langkornreis', 'rundkornreis', 'risottoreis', 'naturreis', 'wildreis',
    'nudeln', 'vollkornnudeln', 'spiralen', 'vollkornspiralen', 'pasta',
    'spaghetti', 'penne', 'fusilli', 'farfalle', 'rigatoni', 'linguine',
    'tagliatelle', 'makkaroni', 'fleckerl', 'hörnchen', 'suppennudeln',
    'fadennudeln', 'bandnudeln', 'lasagneblätter', 'glasnudeln', 'reisnudeln',
    'mie-nudeln', 'couscous', 'bulgur', 'quinoa', 'hirse', 'buchweizen',
    'rollgerste', 'graupen', 'linsen', 'rote linsen', 'belugalinsen',
    'berglinsen', 'haferflocken', 'müsli', 'granola', 'porridge', 'cornflakes',
    'cerealien', 'semmelbrösel', 'brösel', 'paniermehl', 'panko', 'knödelbrot',
    'semmelwürfel', 'backerbsen', 'frittaten', 'schokolade', 'milchschokolade', 'milka', 'noisette', 'müsliriegel', 'proteinriegel',
    'zartbitterschokolade', 'schokoriegel', 'kekse', 'butterkekse',
    'vollkornkekse', 'biskotten', 'löffelbiskuits', 'waffeln', 'manner',
    'mannerschnitten', 'neapolitaner', 'lebkuchen', 'gummibärchen',
    'fruchtgummi', 'bonbons', 'zuckerl', 'chips', 'kartoffelchips', 'nachos',
    'tortillachips', 'salzstangen', 'soletti', 'erdnussflips', 'popcorn',
    'cracker', 'knäckebrot', 'zwieback', 'reiswaffeln', 'maiswaffeln', 'nüsse',
    'walnüsse', 'haselnüsse', 'mandeln', 'cashews', 'pistazien', 'erdnüsse',
    'paranüsse', 'studentenfutter', 'kerne', 'kürbiskerne', 'sonnenblumenkerne',
    'pinienkerne', 'leinsamen', 'chiasamen', 'sesam', 'mohn', 'kokosraspeln',
    'kokosflocken', 'trockenobst', 'rosinen', 'cranberries', 'datteln',
    'kaffee', 'filterkaffee', 'kaffeebohnen', 'kaffeepads', 'kaffeekapseln',
    'espresso', 'löslicher kaffee', 'malzkaffee', 'tee', 'schwarztee',
    'grüntee', 'kräutertee', 'früchtetee', 'kamillentee', 'pfefferminztee',
    'rooibostee', 'chai', 'matcha',
  ],
  canned_oils_spices: [
    'öl', 'kernöl', 'kürbiskernöl', 'steirisches kürbiskernöl', 'olivenöl',
    'rapsöl', 'sonnenblumenöl', 'maiskeimöl', 'leinöl', 'sesamöl', 'kokosöl',
    'erdnussöl', 'walnussöl', 'bratöl', 'frittieröl', 'essig', 'apfelessig',
    'hesperidenessig', 'balsamico', 'weinessig', 'weißweinessig',
    'rotweinessig', 'kräuteressig', 'tafelessig', 'essigessenz',
    'salz', 'speisesalz', 'jodsalz', 'meersalz', 'steinsalz', 'kräutersalz',
    'suppenwürze', 'maggi', 'pfeffer', 'schwarzer pfeffer', 'weißer pfeffer',
    'cayennepfeffer', 'chiliflocken', 'paprikapulver', 'curry', 'kurkumapulver',
    'kreuzkümmel', 'cumin', 'kümmel', 'majoran', 'oregano', 'lorbeerblätter',
    'wacholderbeeren', 'nelken', 'zimt', 'muskat', 'muskatnuss', 'kardamom',
    'knoblauchpulver', 'zwiebelpulver', 'ingwerpulver', 'piment',
    'lebkuchengewürz', 'grillgewürz', 'gewürz', 'gewürze', 'suppenwürfel',
    'rindsuppe', 'gemüsesuppe', 'hühnersuppe', 'gemüsebrühe', 'rinderbrühe',
    'brühe', 'fond', 'senf', 'estragonsenf', 'kremser senf', 'süßer senf',
    'dijonsenf', 'ketchup', 'tomatenketchup', 'mayonnaise', 'mayo',
    'sauce tartare', 'cocktailsauce', 'grillsauce', 'barbecuesauce',
    'bbq-sauce', 'sriracha', 'tabasco', 'chilisauce', 'sojasauce', 'teriyaki',
    'worcestersauce', 'fischsauce', 'austernsauce', 'balsamicocreme',
    'salatdressing', 'dressing', 'paradeismark', 'tomatenmark', 'passata',
    'passierte tomaten', 'pelati', 'geschälte tomaten', 'gehackte tomaten',
    'dosentomaten', 'sugo', 'tomatensauce', 'bolognese', 'pesto', 'kokosmilch',
    'essiggurkerl', 'gurkerl', 'cornichons', 'silberzwiebeln', 'pfefferoni',
    'jalapenos', 'oliven', 'kapern', 'pusztasalat', 'sauerkraut', 'mais',
    'zuckermais', 'bohnen', 'kidneybohnen', 'weiße bohnen', 'käferbohnen',
    'kichererbsen', 'apfelmus', 'kompott', 'marillenkompott', 'birnenkompott',
    'preiselbeeren', 'preiselbeermarmelade', 'thunfisch', 'thunfischdose',
    'sardinen', 'ravioli', 'marmelade', 'marillenmarmelade', 'heidelbeermarmelade',
    'erdbeermarmelade', 'ribiselmarmelade', 'powidl', 'konfitüre', 'gelee',
    'honig', 'blütenhonig', 'waldhonig', 'ahornsirup', 'agavendicksaft',
    'nutella', 'nuss-nougat-creme', 'erdnussbutter', 'erdnussmus', 'mandelmus',
    'tahini',
  ],
  beverages: [
    'wasser', 'mineralwasser', 'römerquelle', 'vöslauer', 'waldquelle',
    'gasteiner', 'soda', 'sodawasser', 'apfelsaft', 'orangensaft', 'rübensaft', 'rote rübensaft',
    'multivitaminsaft', 'traubensaft', 'johannisbeersaft', 'ribiselsaft',
    'marillennektar', 'pfirsichnektar', 'tomatensaft', 'gemüsesaft',
    'smoothie', 'saft', 'fruchtsaft', 'nektar', 'holundersirup',
    'hollerblütensirup', 'himbeersirup', 'zitronensirup', 'sirup', 'dicksaft',
    'almdudler', 'cola', 'coca-cola', 'pepsi', 'fanta', 'sprite', 'spezi',
    'mezzo mix', 'limo', 'limonade', 'kracherl', 'bitter lemon', 'tonic',
    'tonic water', 'ginger ale', 'ginger beer', 'eistee', 'kombucha', 'mate',
    'club mate', 'energy', 'energydrink', 'red bull', 'isodrink', 'bier',
    'märzen', 'zwickl', 'weizenbier', 'weißbier', 'pils', 'stiegl', 'gösser',
    'ottakringer', 'puntigamer', 'zipfer', 'wieselburger', 'radler', 'wein',
    'weißwein', 'rotwein', 'rosé', 'grüner veltliner', 'veltliner',
    'welschriesling', 'riesling', 'sauvignon blanc', 'chardonnay',
    'muskateller', 'zweigelt', 'blaufränkisch', 'merlot', 'cabernet',
    'spritzer', 'gspritzter', 'gespritzter', 'prosecco', 'frizzante', 'sekt',
    'champagner', 'aperol', 'campari', 'gin', 'rum', 'wodka', 'whisky',
    'schnaps', 'obstler', 'likör', 'most', 'apfelmost', 'cider', 'sturm',
    'glühwein', 'punsch',
  ],
  drugstore_household: [
    'klopapier', 'wc-papier', 'toilettenpapier', 'feuchtes toilettenpapier',
    'küchenrolle', 'küchenpapier', 'taschentücher', 'papiertaschentücher',
    'kosmetiktücher', 'servietten', 'waschmittel', 'vollwaschmittel',
    'colorwaschmittel', 'feinwaschmittel', 'wollwaschmittel', 'waschkapseln',
    'waschpods', 'weichspüler', 'hygienespüler', 'fleckenentferner',
    'fleckensalz', 'gallseife', 'farbfangtücher', 'spülmittel',
    'geschirrspülmittel', 'geschirrspültabs', 'spültabs', 'tabs',
    'geschirrspülpulver', 'klarspüler', 'regeneriersalz', 'spülmaschinensalz',
    'maschinenpfleger', 'wettex', 'schwammtuch', 'schwamm', 'topfschwamm',
    'mikrofasertuch', 'putzlappen', 'putzmittel', 'allzweckreiniger',
    'bodenreiniger', 'badreiniger', 'kalkreiniger', 'anti-kalk', 'anti-kalk-gel', 'kalkgel', 'entkalkungstabs', 'glasreiniger',
    'fensterreiniger', 'küchenreiniger', 'fettlöser', 'backofenreiniger',
    'ceranfeldreiniger', 'wc-reiniger', 'wc-stein', 'klostein', 'rohrreiniger',
    'abflussreiniger', 'entkalker', 'essigreiniger', 'desinfektionsmittel',
    'desinfektionsspray', 'raumspray', 'duftkerze', 'müllsäcke',
    'mistkübelbeutel', 'müllbeutel', 'biomüllsäcke', 'alufolie',
    'frischhaltefolie', 'backpapier', 'butterbrotpapier', 'gefrierbeutel',
    'kaffeefilter', 'teefilter', 'zahnstocher', 'holzspieße', 'trinkhalme',
    'zahnpasta', 'zahngel', 'zahnbürste', 'aufsteckbürsten', 'zahnseide',
    'interdentalbürsten', 'interdentalsticks', 'interdental', 'mundspülung', 'duschgel', 'duschbad', 'schaumbad',
    'badesalz', 'shampoo', 'haarshampoo', 'haarspülung', 'conditioner',
    'haarkur', 'haarspray', 'haargel', 'haarwachs', 'trockenshampoo', 'seife',
    'handseife', 'flüssigseife', 'kernseife', 'deo', 'deodorant', 'deoroller',
    'deospray', 'parfum', 'creme', 'gesichtscreme', 'tagescreme', 'nachtcreme',
    'handcreme', 'bodylotion', 'körperlotion', 'fußcreme', 'lippenbalsam',
    'labello', 'vaseline', 'sonnencreme', 'sonnenspray', 'after sun',
    'insektenschutz', 'gelsenmittel', 'mückenspray', 'rasierer',
    'rasierklingen', 'rasierschaum', 'rasiergel', 'aftershave', 'pflaster',
    'wundpflaster', 'blasenpflaster', 'verband', 'mullbinde', 'salbe', 'salben', 'medikamente', 'tabletten', 'nasenspray', 'hustensaft', 'vitamine', 'magnesium', 'nahrungsergänzung', 'wattestäbchen',
    'wattepads', 'abschminkpads', 'abschminktücher', 'reinigungstücher', 'mizellenwasser', 'gesichtswasser', 'feuchtigkeitscreme', 'waschcreme', 'waschgel', 'peeling', 'spülbürste', 'staubsaugerbeutel', 'staubtücher', 'zippbeutel', 'frischhaltebeutel',
    'nagellackentferner', 'tampons', 'binden', 'slipeinlagen', 'kondome',
    'windeln', 'feuchttücher', 'babypuder', 'wundschutzcreme', 'babybrei',
    'quetschie', 'säuglingsmilch', 'katzenfutter', 'nassfutter',
    'trockenfutter', 'katzenstreu', 'hundefutter', 'leckerlis', 'vogelfutter',
    'batterien', 'knopfzellen', 'glühbirne', 'kerzen', 'teelichter',
    'feuerzeug', 'streichhölzer', 'zündhölzer', 'schuhcreme',
    'imprägnierspray', 'klebeband', 'tixo', 'superkleber', 'blumenerde',
    'pflanzendünger',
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

const SERVICE_COUNTER_RE =
  /(^|[\s/\-,·;|()])(?:in\s+bedienung|bedienungstheke|feinkosttheke|feinkost|wursttheke|käsetheke|fleischtheke|bedienung|von\s+der\s+theke|an\s+der\s+theke|theke|dünne\s+scheiben|dünn\s+geschnitten|frisch\s+(?:auf)?geschnitten|aufgeschnitten|vom\s+block|aus\s+der\s+vitrine)($|[\s/\-,·;|()])/;

const SERVICE_COUNTER_NOTE_ONLY_RE = /(^|[\s/\-,·;|()])offen($|[\s/\-,·;|()])/;

export function hasServiceCounterSignal(name = '', note = '') {
  const normNote = normalizeItemName(note);
  if (
    normNote &&
    (SERVICE_COUNTER_RE.test(normNote) || SERVICE_COUNTER_NOTE_ONLY_RE.test(normNote))
  ) {
    return true;
  }
  const normName = normalizeItemName(name);
  if (normName && SERVICE_COUNTER_RE.test(normName)) return true;
  return false;
}

export function isDeliDagCategory(categoryId) {
  return categoryId === 'meat_fish' || categoryId === 'dairy';
}

function matchDictionaryCategory(key) {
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

/**
 * Ermittelt die reguläre Kategorie eines Artikels ohne Feinkost-Signale
 * (z. B. beim Zurückverschieben aus „Feinkost“ im Artikel-Detail, v38).
 */
export function resolveNonDeliCategory(name, learnedCategories = {}) {
  const key = normalizeItemName(name);
  if (!key) return 'other';
  if (
    learnedCategories &&
    isValidCategory(learnedCategories[key]) &&
    learnedCategories[key] !== 'service_counter'
  ) {
    return learnedCategories[key];
  }
  return matchDictionaryCategory(key);
}

/**
 * Ordnet einen Artikelnamen (optional inkl. Notiz & Einheit) offline einer der 11 Supermarkt-Kategorien zu.
 * Priorität: 1) explizites Feinkost-/Bedienungs-Signal in Notiz, 2) learnedCategories (+ dag-Feinkost-Check),
 * 3) Feinkost-/Bedienungs-Signal im Namen, 4) TK-/AT-Wörterbuch (+ dag bei Wurst/Käse -> Feinkost), 5) 'other'.
 */
export function categorizeItem(name, learnedCategories = {}, note = '', unit = '') {
  if (hasServiceCounterSignal('', note)) {
    return 'service_counter';
  }

  const key = normalizeItemName(name);
  if (!key) return 'other';

  const isDag = String(unit ?? '').trim().toLowerCase() === 'dag';

  if (learnedCategories && isValidCategory(learnedCategories[key])) {
    const learned = learnedCategories[key];
    if (isDag && isDeliDagCategory(learned)) {
      return 'service_counter';
    }
    return learned;
  }

  if (hasServiceCounterSignal(key, '')) {
    return 'service_counter';
  }

  const dictCategory = matchDictionaryCategory(key);
  if (isDag && isDeliDagCategory(dictCategory)) {
    return 'service_counter';
  }

  return dictCategory;
}

export const detectCategory = categorizeItem;
