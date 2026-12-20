// Places the hero has visited or heard of, and how they connect, drawn as a simple diagram.
// The Game Master records them through update_journal ("places"). Like the journal, they live
// on the character record, so Undo and Regenerate put them back with the rest of the sheet.
//
// ch.places = [{name, region, desc, visited, within, links: [{to, how}]}]; ch.here = the hero's place.
// within names the place another is inside (an inn within a town); it is drawn joined to it.
// A link is stored once, on either end, and drawn both ways.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clip = (s, n) => String(s ?? "").trim().replace(/\s+/g, " ").slice(0, n);
const key = (s) => clip(s, 60).toLowerCase();
const MAX_PLACES = 80;

export function ensurePlaces(ch) {
  ch.places ??= [];
  ch.here ??= "";
  return ch.places;
}

const find = (ch, name) => ch.places.find((p) => key(p.name) === key(name));

/** The places part of update_journal. Returns the changes, as short lines for the story log. */
// routes: [{from, to, how}]. A place's own links (the older form) are read too.
export function applyPlaces(ch, list, routes = []) {
  ensurePlaces(ch);
  if (!Array.isArray(list)) throw new Error("places must be a list.");
  if (!Array.isArray(routes)) throw new Error("routes must be a list.");
  const found = [], heard = [], routes_ = []; // routes_: the new routes, for the log
  let arrived = "";
  const updated = []; // known places whose details changed, for the log if nothing else did
  const add = (name, fields) => {
    const p = { name: clip(name, 60), region: "", desc: "", visited: false, links: [], ...fields };
    ch.places.push(p);
    return p;
  };
  // A route between p and the place named to, added once whichever end it's recorded on.
  const link = (p, toName, howText) => {
    const to = clip(toName, 60);
    if (!to || key(to) === key(p.name)) return;
    let q = find(ch, to);
    if (!q) { q = add(to, { region: p.region }); heard.push(q.name); }
    const how = clip(howText, 100);
    const existing = p.links.find((x) => key(x.to) === key(q.name)) ?? q.links.find((x) => key(x.to) === key(p.name));
    if (existing) { if (how) existing.how = how; }
    else { p.links.push({ to: q.name, how }); routes_.push(`${p.name} to ${q.name}`); }
  };
  for (const item of list) {
    const name = clip(item?.name, 60);
    if (!name) throw new Error("Each place needs a name.");
    const going = !!(item.visited || item.here);
    let p = find(ch, name);
    if (!p) { p = add(name, {}); (going ? found : heard).push(p.name); }
    else if (going && !p.visited) { found.push(p.name); heard.splice(heard.indexOf(p.name) >>> 0, 1); }
    const before = `${p.region}|${p.desc}|${p.within ?? ""}`;
    if (item.region) p.region = clip(item.region, 40);
    if (item.description) p.desc = clip(item.description, 240);
    if (going) p.visited = true;
    const inside = clip(item.within, 60);
    if (inside && key(inside) !== key(p.name)) {
      let q = find(ch, inside);
      if (!q) { q = add(inside, { region: p.region }); (going ? found : heard).push(q.name); }
      if (going && !q.visited) { q.visited = true; if (!found.includes(q.name)) found.push(q.name); const h = heard.indexOf(q.name); if (h >= 0) heard.splice(h, 1); }
      if (key(q.within) !== key(p.name)) p.within = q.name; // never inside each other
      if (!p.region && q.region) p.region = q.region;
    }
    if (`${p.region}|${p.desc}|${p.within ?? ""}` !== before && !found.includes(p.name) && !heard.includes(p.name)) updated.push(p.name);
    if (item.here && key(ch.here) !== key(p.name)) { ch.here = p.name; arrived = p.name; }
    for (const l of item.links ?? []) link(p, l?.to, l?.how);
  }
  for (const r of routes) {
    const from = clip(r?.from, 60);
    if (!from || !clip(r?.to, 60)) throw new Error("Each route needs from and to.");
    let p = find(ch, from);
    if (!p) { p = add(from, {}); heard.push(p.name); }
    link(p, r.to, r.how);
  }
  // Past the limit, forget the oldest places only heard of, then the oldest visited ones.
  while (ch.places.length > MAX_PLACES) {
    const i = ch.places.findIndex((p) => !p.visited && key(p.name) !== key(ch.here));
    const [gone] = ch.places.splice(i >= 0 ? i : 0, 1);
    for (const p of ch.places) {
      p.links = p.links.filter((l) => key(l.to) !== key(gone.name));
      if (p.within && key(p.within) === key(gone.name)) delete p.within;
    }
  }
  const others = found.filter((n) => n !== arrived);
  const list3 = (xs) => xs.length > 3 ? `${xs.slice(0, 3).join(", ")} and ${xs.length - 3} more` : xs.join(", ");
  const out = [
    arrived ? `You are at ${arrived}` : "",
    others.length ? `New place${others.length > 1 ? "s" : ""}: ${list3(others)}` : "",
    heard.length ? `Heard of: ${list3(heard)}` : "",
    routes_.length === 1 ? `Route: ${routes_[0]}` : routes_.length ? `${routes_.length} routes on the map` : "",
  ].filter(Boolean);
  return out.length || !updated.length ? out : [`Map updated: ${list3(updated)}`];
}

/** Every connection once, as [a, b, how]. */
function edges(ch) {
  const seen = new Set(), out = [];
  for (const p of ch.places) for (const l of p.links) {
    const q = find(ch, l.to);
    if (!q) continue;
    const id = [key(p.name), key(q.name)].sort().join("|");
    if (seen.has(id)) continue;
    seen.add(id);
    out.push([p, q, l.how]);
  }
  return out;
}

/** The places for the Game Master. */
export function placesText(ch) {
  ensurePlaces(ch);
  const current = `Current place: ${ch.here || "not recorded"}. If ${ch.name} has moved, send the new place in update_journal places with here true.`;
  if (!ch.places.length) return `PLACES: none recorded yet. ${current}`;
  const all = edges(ch);
  const routes = (p) => all.filter(([a, b]) => a === p || b === p).map(([a, b, how]) => `${(a === p ? b : a).name}${how ? ` (${how})` : ""}`);
  return `PLACES (visited or heard of)\n${current}\n` + ch.places.map((p) => {
    const r = routes(p);
    return `- ${p.name}${p.within ? `, inside ${p.within}` : ""}${p.region ? `, ${p.region}` : ""} [${p.visited ? "visited" : "heard of"}]${p.desc ? `: ${p.desc}` : ""}${r.length ? `. Routes to ${r.join(", ")}` : ""}`;
  }).join("\n");
}

/** Each place inside another, as [inner, outer]. */
const insides = (ch) => ch.places.filter((p) => p.within).map((p) => [p, find(ch, p.within)]).filter(([, q]) => q);

// ---------- the diagram ----------
// A small force layout: linked places pull together, all places push apart, and places of the
// same region drift towards each other. Positions are remembered between drawings, so the
// diagram only shifts a little when a place is added.
const remembered = new Map();
const REGION_COLOURS = ["#4f86a6", "#7d9a3f", "#b0663c", "#8a62b3", "#3f9a83", "#b34f6a", "#a08a2e", "#5b6fc4"];

function layout(ch) {
  const nodes = ch.places.map((p, i) => {
    const r = remembered.get(key(p.name));
    const a = i * 2.39996, d = 40 * Math.sqrt(i + 1); // golden-angle spiral for new places
    return { p, x: r?.x ?? Math.cos(a) * d, y: r?.y ?? Math.sin(a) * d, fixed: !!r };
  });
  const byName = new Map(nodes.map((n) => [key(n.p.name), n]));
  const links = edges(ch).map(([a, b]) => [byName.get(key(a.name)), byName.get(key(b.name))]);
  const inner = insides(ch).map(([a, b]) => [byName.get(key(a.name)), byName.get(key(b.name))]);
  const regions = [...new Set(ch.places.map((p) => p.region || ""))];
  for (let it = 0; it < 300; it++) {
    const t = 1 - it / 300; // cooling
    const f = nodes.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const dx = nodes[i].x - nodes[j].x, dy = nodes[i].y - nodes[j].y;
      const d2 = Math.max(dx * dx + dy * dy, 25), k = 9000 / d2;
      f[i].x += dx * k / Math.sqrt(d2); f[i].y += dy * k / Math.sqrt(d2);
      f[j].x -= dx * k / Math.sqrt(d2); f[j].y -= dy * k / Math.sqrt(d2);
    }
    for (const [a, b] of links) {
      const i = nodes.indexOf(a), j = nodes.indexOf(b);
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.max(Math.hypot(dx, dy), 1), k = (d - 120) * 0.05;
      f[i].x += dx / d * k * 10; f[i].y += dy / d * k * 10;
      f[j].x -= dx / d * k * 10; f[j].y -= dy / d * k * 10;
    }
    for (const [a, b] of inner) { // a place inside another sits close beside it
      const i = nodes.indexOf(a), j = nodes.indexOf(b);
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.max(Math.hypot(dx, dy), 1), k = (d - 55) * 0.1;
      f[i].x += dx / d * k * 10; f[i].y += dy / d * k * 10;
      f[j].x -= dx / d * k * 5; f[j].y -= dy / d * k * 5;
    }
    for (const r of regions) {
      const ms = nodes.filter((n) => (n.p.region || "") === r);
      const cx = ms.reduce((s, n) => s + n.x, 0) / ms.length, cy = ms.reduce((s, n) => s + n.y, 0) / ms.length;
      for (const n of ms) { const i = nodes.indexOf(n); f[i].x += (cx - n.x) * 0.02; f[i].y += (cy - n.y) * 0.02; }
    }
    nodes.forEach((n, i) => {
      const fx = f[i].x - n.x * 0.02, fy = f[i].y - n.y * 0.02; // and a gentle pull to the middle
      const mag = Math.hypot(fx, fy) || 1;
      const step = Math.min(mag, 12 * t + 0.5) * (n.fixed ? 0.15 : 1); // places already drawn move less
      n.x += fx / mag * step;
      n.y += fy / mag * step;
    });
  }
  for (const n of nodes) remembered.set(key(n.p.name), { x: n.x, y: n.y });
  return { nodes, links, inner, regions };
}

/** The places diagram as SVG, with a legend of regions. */
export function mapHtml(ch) {
  ensurePlaces(ch);
  if (!ch.places.length) return `<p class="empty">Places you visit or hear of will appear here, joined by the roads and routes between them.</p>`;
  const { nodes, links, inner, regions } = layout(ch);
  const pad = 70;
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad / 1.5;
  const w = Math.max(Math.max(...xs) - minX + pad, 220), h = Math.max(Math.max(...ys) - minY + pad, 160);
  const colour = (p) => REGION_COLOURS[regions.indexOf(p.region || "") % REGION_COLOURS.length];
  const hereKey = key(ch.here);
  const routes = edges(ch);
  const lines = links.map(([a, b], i) => {
    const how = routes[i][2];
    return `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" class="route${a.p.visited && b.p.visited ? "" : " unknown"}"><title>${esc(a.p.name)} to ${esc(b.p.name)}${how ? `: ${esc(how)}` : ""}</title></line>`
      + (how ? `<text x="${((a.x + b.x) / 2).toFixed(1)}" y="${((a.y + b.y) / 2 - 4).toFixed(1)}" class="how">${esc(how)}</text>` : "");
  }).join("") + inner.map(([a, b]) =>
    `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" class="within"><title>${esc(a.p.name)} is in ${esc(b.p.name)}</title></line>`).join("");
  const dots = nodes.map(({ p, x, y }) => {
    const here = key(p.name) === hereKey;
    return `<g class="place${p.visited ? " visited" : " heard"}${here ? " here" : ""}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
      <title>${esc(p.name)}${p.within ? `, in ${esc(p.within)}` : ""}${p.region ? `, ${esc(p.region)}` : ""}${p.visited ? "" : " (heard of)"}${p.desc ? `\n${esc(p.desc)}` : ""}</title>
      ${here ? `<circle r="13" class="here-ring" style="stroke:${colour(p)}"/>` : ""}
      <circle r="${p.within ? 5 : 7}" style="${p.visited ? `fill:${colour(p)};stroke:${colour(p)}` : `stroke:${colour(p)}`}"/>
      <text y="20" class="name">${esc(p.name)}</text>
    </g>`;
  }).join("");
  const legend = regions.filter(Boolean).map((r) =>
    `<li><span class="swatch" style="background:${colour({ region: r })}"></span>${esc(r)}</li>`).join("");
  const here = ch.places.find((p) => key(p.name) === hereKey);
  return `
    <svg class="places-map" style="max-width:${(w * 1.6).toFixed(0)}px" viewBox="${minX.toFixed(0)} ${minY.toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}" role="img" aria-label="Diagram of places and the routes between them">${lines}${dots}</svg>
    <ul class="map-legend">
      ${legend}
      <li><span class="swatch filled"></span>visited</li><li><span class="swatch hollow"></span>heard of</li>
    </ul>
    ${here ? `<p class="here-line">You are at <b>${esc(here.name)}</b>${here.within ? ` in ${esc(here.within)}` : ""}${here.desc ? `: ${esc(here.desc)}` : ""}</p>` : ""}
    <ul class="place-list">${ch.places.map((p) => `<li${p.visited ? "" : ` class="heard"`}><b>${esc(p.name)}</b>${p.within ? ` <small>in ${esc(p.within)}</small>` : ""}${p.region ? ` <small>(${esc(p.region)})</small>` : ""}${p.visited ? "" : ` <small>heard of</small>`}${p.desc ? `<div class="desc">${esc(p.desc)}</div>` : ""}</li>`).join("")}</ul>`;
}
