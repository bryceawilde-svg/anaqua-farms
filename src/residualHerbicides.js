// Herbicides with soil residual (pre-emergence activity), matched on the active
// ingredient a ticket records, or on the product name when the ingredient is missing.
// Used by the field picker's "Residual / pre-emerge" filter.

const RESIDUAL_ACTIVES = [
  // Triazines and other photosystem II inhibitors
  "atrazine", "simazine", "propazine", "prometryn", "metribuzin", "terbuthylazine", "hexazinone",
  "diuron", "fluometuron", "linuron", "tebuthiuron",
  // PPO inhibitors
  "flumioxazin", "saflufenacil", "sulfentrazone", "fomesafen",
  // Chloroacetamides and similar
  "metolachlor", "acetochlor", "dimethenamid", "pyroxasulfone", "flufenacet", "alachlor",
  // Dinitroanilines
  "pendimethalin", "trifluralin", "ethalfluralin", "prodiamine",
  // HPPD inhibitors
  "mesotrione", "isoxaflutole", "bicyclopyrone", "tembotrione",
  // ALS inhibitors with soil activity
  "chlorimuron", "imazethapyr", "imazapic", "imazapyr", "imazaquin", "imazamox", "flumetsulam",
  "cloransulam", "diclosulam", "trifloxysulfuron", "halosulfuron", "rimsulfuron",
  "metsulfuron", "chlorsulfuron", "sulfometuron",
  // Others
  "clomazone", "fluridone", "norflurazon", "picloram", "aminopyralid", "clopyralid", "dichlobenil",
  "isoxaben", "indaziflam", "oxyfluorfen",
];

// Product names, for tickets saved before the active ingredient was recorded.
const RESIDUAL_PRODUCTS = [
  "aatrex", "atrazine", "sharpen", "valor", "fierce", "flumi", "cotoran", "flo-met", "flume", "caparol", "direx",
  "dual", "warrant", "harness", "outlook", "zidua", "prowl", "treflan", "callisto", "balance", "lumax", "lexar",
  "acuron", "spartan", "authority", "reflex", "brake", "zeus", "sencor", "tricor", "staple", "envive", "canopy",
  "pursuit", "cadre", "plateau", "milestone", "tordon", "command", "verdict", "zemax", "resicore", "degree",
  "bicep", "guardsman", "corvus", "permit", "python", "firstrate",
];

const RESIDUAL_ACTIVE_RE  = new RegExp(`\\b(s-)?(${RESIDUAL_ACTIVES.join("|")})\\b`, "i");
const RESIDUAL_PRODUCT_RE = new RegExp(`\\b(${RESIDUAL_PRODUCTS.map(p => p.replace(/-/g, "\\-")).join("|")})\\b`, "i");

export function isResidual(chem) {
  if (!chem) return false;
  if (chem.activeIngredient && RESIDUAL_ACTIVE_RE.test(chem.activeIngredient)) return true;
  return RESIDUAL_PRODUCT_RE.test(chem.name || "") || RESIDUAL_ACTIVE_RE.test(chem.name || "");
}
