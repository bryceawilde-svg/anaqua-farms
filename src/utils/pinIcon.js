import L from "leaflet";

const GLYPH = { houses: "🏠", crop: "🌱", water: "💧", bees: "🐝", livestock: "🐄", other: "⚠️" };

// A pinned drift risk on any map; red with a "!" when the wind blows toward it.
export const pinIcon = (kind, risk) => L.divIcon({
  className: "",
  html: `<div style="position:relative;width:34px;height:34px;box-sizing:border-box;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:17px;line-height:1;background:${risk ? "#ff3b30" : "#fff"};border:3px solid ${risk ? "#fff" : "#16211b"};box-shadow:0 1px 5px rgba(0,0,0,.6)">${GLYPH[kind] || GLYPH.other}${risk ? '<span style="position:absolute;top:-9px;right:-9px;width:17px;height:17px;border-radius:50%;background:#fff;color:#c1121f;font:900 13px/17px sans-serif;text-align:center;box-shadow:0 1px 3px rgba(0,0,0,.5)">!</span>' : ""}</div>`,
  iconSize: [34, 34],
  iconAnchor: [17, 17],
});
