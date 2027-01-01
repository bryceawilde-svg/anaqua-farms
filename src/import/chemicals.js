// Which column of a chemical list holds what, by header, so a distributor's
// invoice export or another system's product list imports without being
// rearranged into the template's order first.
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

const ROLES = {
  id:     { exact: ["id", "boomlogid"], contains: [] },
  // Most telling first: an invoice with both "Item #" and "Description" names
  // the product in Description.
  name:   { exact: ["chemicalname", "productname", "product", "chemical", "tradename", "brandname", "brand", "name", "itemname", "itemdescription", "productdescription", "description", "material", "item"], contains: ["productname", "chemicalname", "product", "chemical", "tradename"] },
  epa:    { exact: ["epa", "epanumber", "epano", "epareg", "eparegno", "eparegnumber", "eparegistration", "eparegistrationnumber", "regnumber", "registrationnumber"], contains: ["epa", "registration"] },
  rei:    { exact: ["rei", "reihours", "reihrs", "restrictedentryinterval", "reentryinterval", "reentry"], contains: ["rei", "reentry", "restrictedentry"] },
  unit:   { exact: ["unit", "units", "rateunit", "applicationunit", "measure"], contains: ["rateunit"] },
  formType: { exact: ["formulationtype", "formulation", "formtype", "form", "type"], contains: ["formulation"] },
  containerSize: { exact: ["containersize", "container", "packsize", "package", "packagesize", "jugsize", "size"], contains: ["container", "packsize", "packagesize"] },
  activeIngredient: { exact: ["activeingredient", "activeingredients", "ai", "actives", "active"], contains: ["activeingredient", "active"] },
  price:  { exact: ["price", "unitprice", "cost", "unitcost", "priceperunit", "costperunit", "netprice"], contains: ["unitprice", "price", "unitcost"] },
  priceUnit: { exact: ["priceunit", "priceuom", "uom", "unitofmeasure", "pricedper", "per", "costunit"], contains: ["priceunit", "uom", "unitofmeasure"] },
};
export const CHEM_ROLE_LABELS = {
  id: "ID", name: "Name", epa: "EPA #", rei: "REI", unit: "Unit", formType: "Formulation", containerSize: "Container size",
  activeIngredient: "Active ingredient", price: "Price", priceUnit: "Price unit",
};
const ORDER = ["id", "name", "epa", "rei", "priceUnit", "price", "activeIngredient", "containerSize", "formType", "unit"];

// The template's own order, for a list with no recognizable header row.
const POSITIONAL = ["name", "epa", "rei", "unit", "formType", "containerSize", "activeIngredient", "price", "priceUnit"];

// Returns { headerRow, map: { role: columnIndex }, positional }.
export function detectChemColumns(rows) {
  // The header is the first of the top rows that names a product column.
  for (let h = 0; h < Math.min(rows.length, 6); h++) {
    const hs = rows[h].map(norm);
    // "Item #", "Product No.", "Product Code", "SKU": a number for the product, not its name.
    const codeLike = rows[h].map(x => /#|\bno\.?\s*$|number|code|sku|\bid\s*$/i.test(String(x ?? "").trim()));
    const map = {};
    const used = new Set();
    for (const role of ORDER) {
      const def = ROLES[role];
      const free = (k) => !used.has(k) && !(role === "name" && codeLike[k]);
      let i = -1;
      for (const want of def.exact) { i = hs.findIndex((x, k) => free(k) && x === want); if (i >= 0) break; }
      if (i < 0) i = hs.findIndex((x, k) => free(k) && x && def.contains.some(c => x.includes(c))
        && !(role === "name" && /id$|number$|code$/.test(x))
        && !(role === "price" && x.includes("unit") && !x.includes("unitprice")));
      if (i >= 0) { map[role] = i; used.add(i); }
    }
    if (map.name != null) return { headerRow: h, map, positional: false };
  }
  // No header we know: the template order, with an optional leading ID column.
  const hasId = norm(rows[0]?.[0]) === "id";
  const map = {};
  POSITIONAL.forEach((role, i) => { map[role] = i + (hasId ? 1 : 0); });
  if (hasId) map.id = 0;
  return { headerRow: 0, map, positional: true };
}
