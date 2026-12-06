/* Wracamy — interaktywna prezentacja „mapa skarbów”.
 * Silnik: jedna scena 1600×900, „świat” mapy 1600×1000 przesuwany kamerą (transform),
 * trasy rysowane przez maskę (stroke-dashoffset), treść slajdów w warstwach z fragmentami (data-s).
 * Każdy slajd ma state(step) → stan mapy. Ten sam stan renderuje się statycznie do druku (1 slajd = 1 strona).
 */
(() => {
  "use strict";
  const SW = 1600, SH = 900;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const MAP = window.MAPA;
  const PL = MAP.places;
  const HOME = PL.home;
  // przystanki 1, 2, 7, 8, 9 z przystanki.json (procenty obrazka → piksele mapy); 3–6 liczone niżej z prawdziwych tras
  const ST = [[47.8, 52.3], [51.4, 49.8], [0, 0], [0, 0], [0, 0], [0, 0], [55.9, 56.5], [58.8, 64.9], [43.9, 18]]
    .map(([x, y]) => [x * 16, y * 10]);
  const PX_PER_M = 0.3773; // skala mapy (42000 px na stopień szerokości)

  /* ───────── trasy ───────── */
  const ROUTES = {};
  for (const [name, pts] of Object.entries(MAP.routes)) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    ROUTES[name] = { pts, cum, total: cum[cum.length - 1], d: "M" + pts.map((p) => p.join(" ")).join("L") };
  }
  const RSTYLE = {
    lost: { color: "#A23B2A", w: 4.5, dash: "11 8" },
    navigator: { color: "#C26A12", w: 6, dash: "" },
    home: { color: "#4F6E43", w: 5.5, dash: "0.1 10" },
  };
  const nearest = (name, [x, y]) => {
    let best = 0, bd = Infinity;
    ROUTES[name].pts.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = i; } });
    return best;
  };
  const lenOf = (name, v) => (v === "all" ? ROUTES[name].total : typeof v === "number" ? ROUTES[name].cum[v] : v && v.l ? v.l : 0);
  const pointAt = (name, l) => {
    const { pts, cum } = ROUTES[name];
    if (l <= 0) return pts[0];
    for (let i = 1; i < pts.length; i++) {
      if (cum[i] >= l) {
        const k = (l - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
        return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
      }
    }
    return pts[pts.length - 1];
  };
  // Jak w phone-scenario.ts: Strażnik, Tłumacz i SMS dzieją się w ostatnich ~170 m złej trasy (SMS: ul. Malczewskiego, 570 m od domu),
  // Nawigator po 475 m (92+47+120+45+171) skręca w Aleję Niepodległości.
  const LT = ROUTES.lost.total;
  const L3 = { l: LT - 270 * PX_PER_M }, L4 = { l: LT - 130 * PX_PER_M };
  const N6 = { l: 475 * PX_PER_M };
  ST[2] = pointAt("lost", L3.l); ST[3] = pointAt("lost", L4.l); ST[4] = ROUTES.lost.pts[ROUTES.lost.pts.length - 1]; ST[5] = pointAt("navigator", N6.l);
  const ANNA_AT = ST[6]; // Anna w domu (przystanek 7)
  const I2 = nearest("lost", [710, 479]);

  /* ───────── ikony ───────── */
  const P = {
    plane: "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z",
    phone: "M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z",
    home: "M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z",
    walk: "M13.5 5.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9.8 8.9 7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3A7.3 7.3 0 0 0 19 13v-2a5 5 0 0 1-4.3-2.4l-1-1.6a2 2 0 0 0-2.5-.9L6 8.3V13h2V9.6z",
    speaker: "M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z",
    lock: "M18 8h-1V6A5 5 0 0 0 7 6v2H6a2 2 0 0 0-2 2v10c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0z",
    map: "M20.5 3 15 5.1 9 3 3.4 4.9c-.2.1-.4.3-.4.5v15.1c0 .3.2.5.5.5L9 18.9l6 2.1 5.6-1.9c.2-.1.4-.3.4-.5V3.5c0-.3-.2-.5-.5-.5zM15 19l-6-2.1V5l6 2.1z",
    cloud: "M19.4 10A7.5 7.5 0 0 0 5.4 8 6 6 0 0 0 6 20h13a5 5 0 0 0 .4-10z",
    battery: "M15.7 4H14V2h-4v2H8.3C7.6 4 7 4.6 7 5.3v15.3c0 .8.6 1.4 1.3 1.4h7.3c.7 0 1.3-.6 1.3-1.3V5.3C17 4.6 16.4 4 15.7 4zM15 14H9V6h6z",
    printer: "M19 8H5a3 3 0 0 0-3 3v6h4v4h12v-4h4v-6a3 3 0 0 0-3-3zm-3 11H8v-5h8zM18 3H6v4h12z",
    signal: "M2 22h3v-4H2zm5 0h3v-8H7zm5 0h3V10h-3z",
    nosignal: "M2 22h3v-4H2z",
    sms: "M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z",
    pin: "M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z",
  };
  const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${P[n]}"/></svg>`;
  const noWifiIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M2 8.5a15 15 0 0 1 20 0M5.5 12.2a10 10 0 0 1 13 0M9 15.8a5 5 0 0 1 6 0"/><circle cx="12" cy="19.5" r="1.2" fill="currentColor"/><path d="M3 3l18 18"/></g></svg>`;
  const turnIcon = `<svg class="arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 21v-8a4 4 0 0 0-4-4H5M9.5 4.5 5 9l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const anchorIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="4.5" r="2"/><path d="M12 6.5V21M5 13.5a7 7 0 0 0 14 0M3 13.5h3.5M17.5 13.5H21M9 9.5h6"/></g></svg>`;

  /* ───────── świat mapy ───────── */
  const svgPin = (n, [x, y]) => `<g class="pin" data-n="${n}" transform="translate(${x} ${y})"><g class="pin-body">
    <ellipse cx="2" cy="1" rx="6" ry="2.4" fill="rgba(27,23,18,.35)"/>
    <path d="M0 0 L0 -20" stroke="#3A2716" stroke-width="2.4" stroke-linecap="round"/>
    <circle cy="-31" r="13" fill="#F4E9D0" stroke="#3A2716" stroke-width="3"/>
    <text y="-25.5" text-anchor="middle" font-family="Fraunces, Georgia, serif" font-weight="900" font-size="17" fill="#A23B2A">${n}</text>
  </g></g>`;
  const note = (k, x, y, txt, size = 17, color = "#3A2716", anchor = "start") =>
    `<text class="map-note mk" data-k="${k}" x="${x}" y="${y}" font-size="${size}" fill="${color}" stroke-width="${size / 3.4}" text-anchor="${anchor}">${txt}</text>`;
  const placePin = (n, [x, y], name, pct, lx = 15, ly = -6, anchor = "start") => `<g transform="translate(${x} ${y})">
    <circle class="pulse-ring" r="14" fill="none" stroke="#1E5F66" stroke-width="3"/>
    <circle r="9" fill="#1E5F66" stroke="#F4E9D0" stroke-width="3"/>
    <text x="${lx}" y="${ly}" text-anchor="${anchor}" class="map-note" font-size="17" fill="#1E5F66" stroke-width="5">${n}.${name ? " " + name : ""}</text>
    <text x="${lx}" y="${ly + 22}" text-anchor="${anchor}" font-family="Fraunces, Georgia, serif" font-weight="900" font-size="20" fill="#8A5B0E" stroke="#F6E7C6" stroke-width="5" paint-order="stroke">${pct}</text>
  </g>`;

  function overlaySVG(id) {
    const masks = Object.entries(ROUTES).map(([n, r]) =>
      `<mask id="m-${n}-${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000"><path class="mask-path" data-r="${n}" d="${r.d}" fill="none" stroke="#fff" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${r.total + 20} ${r.total + 20}" stroke-dashoffset="${r.total + 20}"/></mask>`).join("");
    const vis = Object.entries(ROUTES).map(([n, r]) =>
      `<path class="route-vis" data-r="${n}" d="${r.d}" stroke="${RSTYLE[n].color}" stroke-width="${RSTYLE[n].w}" ${RSTYLE[n].dash ? `stroke-dasharray="${RSTYLE[n].dash}"` : ""} mask="url(#m-${n}-${id})"/>`).join("");
    const ghost = Object.entries(ROUTES).map(([n, r]) =>
      `<polyline points="${r.pts.map((p) => p.join(",")).join(" ")}" stroke="${RSTYLE[n].color}" stroke-width="${RSTYLE[n].w}" ${RSTYLE[n].dash ? `stroke-dasharray="${RSTYLE[n].dash}"` : ""} opacity=".8"/>`).join("");
    const [hx, hy] = HOME, [ex, ey] = PL["ewa-home"], [cx, cy] = PL.clinic, [s5x, s5y] = ST[4];
    return `<svg viewBox="0 0 1600 1000" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<defs>${masks}</defs>
<g class="mk" data-k="ewaglow"><circle cx="${ex}" cy="${ey}" r="44" fill="rgba(212,154,42,.45)"/><circle class="pulse-ring" transform="translate(${ex} ${ey})" r="22" fill="none" stroke="#D49A2A" stroke-width="3"/></g>
<g class="ghost mk" data-k="ghost">${ghost}</g>
<g class="routes">${vis}</g>
<g class="mk" data-k="distance"><line x1="${s5x}" y1="${s5y}" x2="${hx}" y2="${hy}" stroke="#1E5F66" stroke-width="2.4" stroke-dasharray="3 6" stroke-linecap="round"/>
  <text class="map-note" x="${(s5x + hx) / 2 + 14}" y="${(s5y + hy) / 2 + 40}" font-size="21" fill="#1E5F66" stroke-width="6">dom ≈ 570 m</text></g>
<g class="mk" data-k="clinic" transform="translate(${cx} ${cy})"><rect x="-11" y="-11" width="22" height="22" rx="3" fill="#F4E9D0" stroke="#3A2716" stroke-width="2.5"/><path d="M0 -6v12M-6 0h12" stroke="#5B7A4E" stroke-width="3.4"/>
  <text class="map-note" x="16" y="7" font-size="20" fill="#3A2716" stroke-width="6">Przychodnia, 9:00</text></g>
<g class="mk" data-k="ewa" transform="translate(${ex} ${ey})"><path d="M-12 2 0 -10 12 2V13H-12Z" fill="#F4E9D0" stroke="#3A2716" stroke-width="2.6" stroke-linejoin="round"/><rect x="-3.5" y="4" width="7" height="9" fill="#D49A2A"/>
  <text class="map-note" x="-18" y="6" text-anchor="end" font-size="20" fill="#3A2716" stroke-width="6">Mieszkanie Ewy</text></g>
<g class="mk" data-k="places">
  ${placePin(1, [ex + 26, ey + 4], "", "41%", 15, -6, "start")}
  ${placePin(2, PL.church, "Kościół św. Michała", "27%", -15, -6, "end")}
  ${placePin(3, PL.market, "Bazarek", "18%", -15, -6, "end")}
  ${placePin(4, PL.park, "Park Dreszera", "14%", 0, 32, "middle")}
</g>
<g class="mk" data-k="treasure" transform="translate(${hx} ${hy})"><path d="M-17 -17 17 17M17 -17-17 17" stroke="#8B1E1E" stroke-width="7" stroke-linecap="round"/></g>
<g class="mk" data-k="house" transform="translate(${hx} ${hy})">
  <circle class="house-glow" r="46" fill="rgba(212,154,42,.5)"/>
  <g class="house-body"><path d="M-20 2 0 -18 20 2V22H-20Z" fill="#D49A2A" stroke="#3A2716" stroke-width="3" stroke-linejoin="round"/><rect x="-6" y="8" width="12" height="14" fill="#3A2716"/><rect x="7" y="-2" width="7" height="7" fill="#FFF3C8" stroke="#3A2716" stroke-width="1.5"/></g>
  <text class="map-note" x="28" y="-14" font-size="26" fill="#3A2716" stroke-width="7">Skarb: dom</text></g>
<g class="mk" data-k="wifi" transform="translate(${hx} ${hy - 26})" fill="none" stroke="#1E5F66" stroke-width="3.4" stroke-linecap="round">
  <path class="wifi-arc" d="M-6 -4a8.5 8.5 0 0 1 12 0"/><path class="wifi-arc" d="M-12 -10a17 17 0 0 1 24 0"/><path class="wifi-arc" d="M-18 -16a25.5 25.5 0 0 1 36 0"/></g>
<g class="mk" data-k="alert" transform="translate(${ST[2][0]} ${ST[2][1]})"><circle class="pulse-ring" r="16" fill="none" stroke="#A23B2A" stroke-width="3.5"/></g>
<g class="mk" data-k="ping" transform="translate(${ANNA_AT[0]} ${ANNA_AT[1]})"><circle class="pulse-ring" r="16" fill="none" stroke="#1E5F66" stroke-width="3.5"/></g>
${note("n3", ST[2][0] + 26, ST[2][1] - 44, "przychodnia jest na północy ↑", 19, "#A23B2A")}
${note("n5", s5x - 18, s5y + 36, "ul. Malczewskiego", 19, "#A23B2A", "end")}
${note("n6", 772, 250, "1756 m ulicami · offline", 24, "#8A4A0B")}
${note("n7", ex + 40, ey + 62, "← zacznij od Ewy", 22, "#8A5B0E")}
${note("n9", 600, 420, "razem do domu", 28, "#46613B")}
${ST.map((p, i) => svgPin(i + 1, p)).join("")}
<g class="token" data-t="jan"><circle r="10.5" fill="#A23B2A" stroke="#F4E9D0" stroke-width="3"/><text y="5" text-anchor="middle" font-family="Nunito Sans, sans-serif" font-weight="800" font-size="13" fill="#F4E9D0">J</text></g>
<g class="token" data-t="anna"><circle r="10.5" fill="#1E5F66" stroke="#F4E9D0" stroke-width="3"/><text y="5" text-anchor="middle" font-family="Nunito Sans, sans-serif" font-weight="800" font-size="13" fill="#F4E9D0">A</text></g>
</svg>`;
  }

  function createWorld(id) {
    const wrap = document.createElement("div");
    wrap.className = "world-wrap";
    wrap.innerHTML = `<div class="world"><img src="mapa-baza.svg" alt="Mapa Mokotowa w stylu pergaminu" draggable="false">${overlaySVG(id)}</div>
      <div class="night"></div><div class="glow"></div><div class="attrib">© OpenStreetMap contributors (ODbL)</div>`;
    const W = {
      wrap, world: wrap.querySelector(".world"), svg: wrap.querySelector("svg"),
      night: wrap.querySelector(".night"), glow: wrap.querySelector(".glow"),
      masks: {}, len: { lost: 0, navigator: 0, home: 0 }, tw: {}, cam: null, anim: null, spec: {}, prevNight: 0,
    };
    W.svg.querySelectorAll(".mask-path").forEach((p) => (W.masks[p.dataset.r] = p));
    W.pins = [...W.svg.querySelectorAll(".pin")];
    W.marks = [...W.svg.querySelectorAll(".mk")];
    W.tokens = { jan: W.svg.querySelector('[data-t="jan"]'), anna: W.svg.querySelector('[data-t="anna"]') };
    return W;
  }

  /* kamera */
  const focusX = (side) => (side === "right" ? 690 : side === "left" ? 1130 : 800);
  function camXform(c) {
    const z = c.z, fx = focusX(c.side), fy = c.fy ?? 450;
    let tx = fx - c.x * z, ty = fy - c.y * z;
    tx = 1600 * z >= SW ? Math.min(0, Math.max(SW - 1600 * z, tx)) : (SW - 1600 * z) / 2;
    ty = 1000 * z >= SH ? Math.min(0, Math.max(SH - 1000 * z, ty)) : (SH - 1000 * z) / 2;
    return { tx, ty, z };
  }
  const xf = (t) => `translate(${t.tx}px, ${t.ty}px) scale(${t.z})`;
  const center = (t) => [(SW / 2 - t.tx) / t.z, (SH / 2 - t.ty) / t.z];
  function setCam(W, c, anim) {
    const t = camXform(c);
    const prev = W.cam;
    const moved = !prev || Math.abs(prev.tx - t.tx) + Math.abs(prev.ty - t.ty) + Math.abs(prev.z - t.z) * 100 > 2;
    if (!moved) return { t, moved: false };
    if (!anim || reduced || !prev) {
      if (W.anim) W.anim.cancel();
      W.world.style.transform = xf(t);
      W.cam = t;
      return { t, moved: true };
    }
    const from = getComputedStyle(W.world).transform;
    if (W.anim) W.anim.cancel();
    const a = center(prev), b = center(t);
    const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const kf = [{ transform: from === "none" ? xf(prev) : from }];
    let dur = 1500;
    if (dist * Math.min(prev.z, t.z) > 420) { // daleki lot: lekko w górę i w dół
      const mz = Math.max(0.95, Math.min(prev.z, t.z) * 0.62);
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      kf.push({ offset: 0.5, transform: xf({ tx: SW / 2 - m[0] * mz, ty: SH / 2 - m[1] * mz, z: mz }) });
      dur = 2100;
    }
    kf.push({ transform: xf(t) });
    W.world.style.transform = xf(t);
    W.anim = W.world.animate(kf, { duration: dur, easing: "cubic-bezier(.65,0,.35,1)" });
    W.cam = t;
    return { t, moved: true, dur };
  }

  /* trasy i żetony */
  function drawRoute(W, name) {
    const r = ROUTES[name];
    W.masks[name].setAttribute("stroke-dashoffset", String(r.total + 20 - W.len[name]));
  }
  const OFF = { jan: [0, 0], anna: [17, -9] };
  function tokenPoint(W, who) {
    const s = W.spec[who];
    if (!s) return null;
    const p = typeof s === "string" ? pointAt(s, W.len[s]) : s;
    return [p[0] + OFF[who][0], p[1] + OFF[who][1]];
  }
  function placeToken(W, who, glide) {
    const g = W.tokens[who], p = tokenPoint(W, who);
    g.classList.toggle("on", !!p);
    if (!p) return;
    g.classList.toggle("glide", !!glide);
    g.style.transform = `translate(${p[0]}px, ${p[1]}px)`;
  }
  const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  function tweenRoute(W, name, target, anim, delay) {
    cancelAnimationFrame(W.tw[name]);
    const from = W.len[name];
    const follow = () => ["jan", "anna"].forEach((w) => { if (W.spec[w] === name) placeToken(W, w, false); });
    if (!anim || reduced || Math.abs(target - from) < 0.5) { W.len[name] = target; drawRoute(W, name); return false; }
    const dur = Math.min(3800, Math.max(900, Math.abs(target - from) * 4.4));
    const t0 = performance.now() + delay;
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - t0) / dur));
      W.len[name] = from + (target - from) * ease(k);
      drawRoute(W, name);
      follow();
      if (k < 1) W.tw[name] = requestAnimationFrame(step);
    };
    W.tw[name] = requestAnimationFrame(step);
    return true;
  }

  function applyState(W, s, anim) {
    const { t, moved, dur } = setCam(W, s.cam, anim);
    W.wrap.classList.toggle("revealed", s.reveal !== false);
    // noc / latarnia
    const nv = s.night || 0;
    const lp = s.light ? [t.tx + s.light[0] * t.z, t.ty + s.light[1] * t.z] : [focusX(s.cam.side), s.cam.fy ?? 450];
    W.night.style.setProperty("--nv", nv);
    W.night.style.setProperty("--fx", lp[0] + "px");
    W.night.style.setProperty("--fy", lp[1] + "px");
    W.night.style.setProperty("--lr", (s.lr || 260) + "px");
    if (anim && !reduced && s.flicker && nv > W.prevNight) {
      W.night.classList.remove("flicker"); void W.night.offsetWidth; W.night.classList.add("flicker");
    } else if (!s.flicker) W.night.classList.remove("flicker");
    W.night.style.opacity = nv;
    W.prevNight = nv;
    W.glow.classList.toggle("on", !!s.glow);
    // znaczniki
    const marks = s.marks || [];
    W.marks.forEach((m) => m.classList.toggle("on", marks.includes(m.dataset.k)));
    W.svg.classList.toggle("routes-faded", !!s.faded);
    const pins = s.pins || 0;
    W.pins.forEach((p, i) => {
      const on = i < pins;
      if (on && !p.classList.contains("on") && anim) p.classList.add("drop");
      if (!on) p.classList.remove("drop");
      p.classList.toggle("on", on);
    });
    // trasy (po przelocie kamery)
    W.spec = { jan: s.jan || null, anna: s.anna || null };
    const delay = moved && anim ? (dur || 1500) * 0.55 : 150;
    const tweening = {};
    for (const name of Object.keys(ROUTES)) tweening[name] = tweenRoute(W, name, lenOf(name, (s.routes || {})[name]), anim, delay);
    for (const who of ["jan", "anna"]) {
      const sp = W.spec[who];
      if (typeof sp === "string" && tweening[sp]) { W.tokens[who].classList.add("on"); continue; }
      placeToken(W, who, anim && !reduced);
    }
  }

  /* ───────── slajdy ───────── */
  const AG = {
    straznik: { name: "Strażnik", dev: "phone", ico: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>' },
    tlumacz: { name: "Tłumacz", dev: "phone", ico: '<path d="M4 5h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M7 9h7M7 12h4"/>' },
    nawigator: { name: "Nawigator", dev: "phone", ico: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>' },
    lacznik: { name: "Łącznik", dev: "phone", ico: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 7l9 6 9-6"/>' },
    tropiciel: { name: "Tropiciel", dev: "laptop", ico: '<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5 21 21"/>' },
    kronikarz: { name: "Kronikarz", dev: "laptop", ico: '<path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M8 8h6M8 12h6M8 16h3"/>' },
    anna: { name: "Anna", dev: "human", ico: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>' },
  };
  const DEV = { phone: "w telefonie taty", laptop: "na laptopie Anny", human: "córka" };
  const agent = (k, txt, s) => {
    const a = AG[k];
    return `<div class="ag dev-${a.dev} frag" data-s="${s}"><div class="ag-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${a.ico}</g></svg></div>
      <div class="ag-body"><div class="ag-name">${a.dev === "human" ? a.name : `<span class="ag-kind">Agent</span>${a.name}`}<span>${DEV[a.dev]}</span></div><p>${txt}</p></div></div>`;
  };
  const pass = (note, s) => `<div class="pass frag" data-s="${s}"><i></i><span>${note}</span></div>`;
  const relay = (inner) => `<aside class="relay"><div class="relay-k">Kto teraz pracuje</div>${inner}</aside>`;
  const num = (n) => `<div class="stopnum" aria-label="Przystanek ${n} z 9">${n}</div>`;
  const thought = (who, txt, s, extra = "") => `<div class="thought ${who} frag ${extra}" data-s="${s}"><span class="who"><span>${who === "jan" ? "Pan Jan" : "Anna"}</span></span><p>„${txt}”</p></div>`;
  const sbar = (left, time) => `<div class="sbar"><span>${left}</span><span>${time}</span></div>`;
  const APP = `<div class="app-name">WRACAMY</div>`;
  const col = (inner) => `<div class="col">${inner}</div>`;
  const story = (inner) => `<div class="panel right">${inner}</div>`;
  const big = (v, txt) => `<div class="card"><div class="bignum">${v}</div><p class="say sm">${txt}</p></div>`;

  const base = { cam: { x: 860, y: 500, z: 0.95, side: "center" }, marks: ["treasure"] };
  const overviewCam = { x: 800, y: 500, z: 0.9, side: "center" };
  const fullDay = { lost: "all", navigator: "all", home: "all" };
  const EWA = PL["ewa-home"];

  const SLIDES = [
    {
      id: "blackout", title: "Blackout", steps: 4, fx: { 1: "dim" },
      state: () => ({ ...base, reveal: false }),
      html: `<div class="scene-night">
        <div class="when frag" data-s="0">8:40 · Mokotów</div>
        <div class="frag" data-s="1" style="display:flex;flex-direction:column;align-items:center;gap:22px">
          <p class="lead">W Warszawie nie ma prądu ani sieci.</p>
          <div class="dead"><div>${icon("phone")}Telefony</div><div>${icon("map")}Mapy</div><div>${icon("cloud")}Asystenci AI w chmurze</div></div>
        </div>
        <div class="hand-n frag" data-s="2">„Po co ja tu przyszedłem?”</div>
        <p class="lead frag" data-s="2">Pan Jan stoi na skrzyżowaniu. Nie wie, po co wyszedł z domu.</p>
        <div class="motto frag" data-s="3">Pan Jan ma dziś dwa blackouty naraz: w mieście i w głowie.</div>
      </div>`,
      notes: "8:40, Mokotów. W całej Warszawie nie ma prądu ani sieci: telefony, mapy i asystenci w chmurze milczą. A na skrzyżowaniu stoi pan Jan, 78 lat, i nie wie, po co wyszedł z domu. Pan Jan ma dziś dwa blackouty naraz.",
    },
    {
      id: "wracamy", title: "Wracamy", steps: 2,
      state: () => ({ ...base, reveal: true, glow: true }),
      html: `<div class="cartouche card frag" data-s="0"><img class="logo" src="logo-wracamy.png" alt="Wracamy">
          <div class="slogan">Razem do domu, nawet gdy zgaśnie światło.</div></div>
        <div style="position:absolute;right:48px;bottom:48px;display:flex;flex-direction:column;gap:16px">
          <div class="card who-card jan frag" data-s="1"><img class="avatar" src="jan.webp" alt="Pan Jan"><div><h3>Pan Jan, 78 lat</h3><p>Emerytowany inżynier, wczesne stadium alzheimera. Kocha spacery w Parku Dreszera i herbatę u Ewy.</p></div></div>
          <div class="card who-card anna frag" data-s="1"><img class="avatar" src="anna.webp" alt="Anna, córka pana Jana"><div><h3>Anna, córka</h3><p>Opiekuje się tatą. Kocha go — i boi się każdego jego samotnego wyjścia.</p></div></div>
          <div class="card who-card ewa frag" data-s="1"><img class="avatar" src="ewa.webp" alt="Ewa, przyjaciółka pana Jana"><div><h3>Ewa, przyjaciółka</h3><p>Mieszka na Narbutta. W środy pan Jan chodzi do niej na herbatę i szarlotkę.</p></div></div>
        </div>`,
      notes: "To jest Wracamy: razem do domu, nawet gdy zgaśnie światło. Pójdziemy po prawdziwej mapie Mokotowa z panem Janem i jego córką Anną, aż do skarbu. Skarbem jest dom.",
    },
    {
      id: "p1", title: "1 · Dom, wieczór", steps: 1,
      state: () => ({
        cam: { x: 760, y: 515, z: 1.25, side: "right" },
        pins: 1, marks: ["treasure", "wifi", "ghost"], jan: [HOME[0] - 2, HOME[1] + 14],
      }),
      html: `${num(1)}${relay(`${agent("kronikarz", "Wieczorem dostaje dzień taty przez domowe Wi-Fi. Układa go w krótką historię.", 0)}
          ${pass("„dzień taty — tylko w domu”", 0)}${agent("anna", "Czyta i wie, gdzie tata dziś był.", 0)}`)}
        ${story(`${thought("anna", "Wiem, gdzie tata dziś był.", 0)}
          <div class="card frag" data-s="0"><p class="say">Telefon taty łączy się z <b>domowym Wi-Fi</b> i przesyła Annie cały dzień.</p></div>
          <div class="frag" data-s="0" style="align-self:flex-end"><span class="badge">${icon("lock")} Dane nie opuszczają domu.</span></div>`)}`,
      notes: "Zaczynamy od końca: wieczór, dom. Agent Kronikarz dostaje dzień taty przez domowe Wi-Fi i układa go w krótką historię, bez żadnej chmury. Anna wie, gdzie tata dziś był. Zobaczmy, jak minął ten dzień.",
    },
    {
      id: "p2", title: "2 · Rano: plan dnia", steps: 2,
      state: (st) => ({
        cam: { x: 650, y: 440, z: 1.9, side: "right" }, pins: 2, marks: ["treasure", "clinic"],
        routes: { lost: st ? I2 : 0 }, jan: st ? "lost" : [HOME[0], HOME[1]],
      }),
      html: `${num(2)}${relay(`${agent("tlumacz", "Słyszy: „idę do lekarza na 9:00”. Rozumie: wizyta, przychodnia, 9:00.", 0)}
          ${pass("„cel: Przychodnia, 9:00”", 1)}${agent("straznik", "Zapamiętuje cel. Od teraz pilnuje drogi.", 1)}`)}
        ${story(`${thought("jan", "Idę do lekarza na 9:00.", 0)}
          <div class="row">
            <div class="phone frag" data-s="0"><div class="screen">${sbar("", "8:05")}${APP}
              <div class="bubble">Dzień dobry, Panie Janie. Jaki ma Pan plan?</div>
              <div class="plan"><div class="t">9:00</div><div class="d">Lekarz · Przychodnia Zdrowie</div></div>
              <div class="speak">${icon("speaker")} Czytam plan na głos</div>
            </div></div>
            ${col(`<p class="say card frag" data-s="1">Aplikacja zapisuje plan i czyta go na głos. Pan Jan wychodzi.</p>`)}
          </div>`)}`,
      notes: "Rano pan Jan mówi: idę do lekarza na 9:00. Tłumacz rozumie, aplikacja zapisuje plan i czyta go na głos, a Strażnik od tej chwili wie, dokąd pan Jan zmierza.",
    },
    {
      id: "p3", title: "3 · Skrzyżowanie", steps: 2,
      state: (st) => ({
        cam: { x: ST[2][0] + 20, y: ST[2][1] - 30, z: 2.4, side: "right" }, pins: 3,
        marks: ["treasure", ...(st ? ["alert", "n3"] : [])], routes: { lost: L3 }, jan: "lost",
      }),
      html: `${num(3)}${relay(`${agent("straznik", "Od 10 minut pan Jan oddala się od przychodni. Pyta łagodnie, bez sieci.", 0)}
          ${pass("„posłuchaj, co odpowie”", 1)}${agent("tlumacz", "Nasłuchuje odpowiedzi.", 1)}`)}
        ${story(`${thought("jan", "Po co ja tu przyszedłem?", 0)}
          <div class="row">
            <div class="phone frag" data-s="1"><div class="screen">${sbar(`${icon("signal")}`, "8:47")}${APP}
              <div class="bubble">Panie Janie, czy pamięta Pan, dokąd Pan idzie?</div>
              <div class="speak">${icon("speaker")} Mówi na głos</div>
            </div></div>
            ${col(`<p class="say card frag" data-s="1">Telefon <b>sam</b> zauważa złą trasę i pyta.</p>
              <div class="frag" data-s="1"><span class="badge jan">${noWifiIcon} Działa bez internetu</span></div>`)}
          </div>`)}`,
      notes: "Pan Jan skręcił w złą stronę: przychodnia jest na północy, a on od 10 minut idzie na południe. O 8:47 telefon sam to zauważa, bez internetu, i pyta: Panie Janie, czy pamięta Pan, dokąd Pan idzie?",
    },
    {
      id: "p4", title: "4 · „Nie wiem, boję się”", steps: 3,
      state: () => ({ cam: { x: ST[3][0], y: ST[3][1] - 20, z: 2.4, side: "right" }, pins: 4, marks: ["treasure"], routes: { lost: L4 }, jan: "lost" }),
      html: `${num(4)}${relay(`${agent("tlumacz", "Słyszy „boję się”. Nie pyta więcej — daje duże przyciski.", 1)}
          ${pass("„boi się, szukaj pomocy”", 2)}${agent("lacznik", "Sprawdza zasięg i kto ma zgodę.", 2)}`)}
        ${story(`${thought("jan", "Nie wiem. Boję się.", 0)}
          <div class="row">
            <div class="phone frag" data-s="1"><div class="screen">${sbar(`${icon("signal")}`, "8:47")}${APP}
              <div class="bigbtn t">${icon("phone")} Zadzwoń do: Anna</div>
              <div class="bigbtn g">${icon("walk")} Idę do: Przychodnia</div>
              <div class="bigbtn n">${icon("sms")} Nie wiem — pomóż mi</div>
              <div class="bigbtn s">${icon("home")} Wracam do domu</div>
            </div></div>
            ${col(`<div class="frag" data-s="2">${big("4 ms", "Mały polski model w telefonie rozumie odpowiedź. Nie pisze tekstu — <b>nie może zmyślić</b>.")}</div>
              <div class="card frag" data-s="2"><p class="say sm"><b>Jest zasięg?</b> Najpierw proponuje rozmowę z bliską osobą — dlatego „Zadzwoń do: Anna” jest na górze.</p></div>`)}
          </div>`)}`,
      notes: "Pan Jan odpowiada: nie wiem, boję się. Zamiast kolejnych pytań dostaje cztery duże przyciski. Mały polski model w telefonie rozumie odpowiedź w 4 milisekundy; nie pisze tekstu, więc nie ma jak zmyślić. Jest jeszcze zasięg, więc pierwszy przycisk to rozmowa z bliską osobą: z Anną.",
    },
    {
      id: "p5", title: "5 · Jeszcze jest zasięg", steps: 2,
      state: (st) => ({
        cam: { x: ST[4][0] + 20, y: ST[4][1] - 60, z: 1.9, side: "right" }, pins: 5,
        marks: ["treasure", "distance", "n5", ...(st ? ["ping"] : [])], routes: { lost: "all" }, jan: "lost", anna: st ? ANNA_AT : null,
      }),
      html: `${num(5)}${relay(`${agent("lacznik", "Jest jeszcze jedna kreska. SMS do Anny: gdzie jest tata i ile ma do domu.", 0)}
          ${pass("„jeśli zgaśnie sieć — prowadź”", 1)}${agent("nawigator", "Czeka w gotowości.", 1)}`)}
        ${story(`<div class="row">
            <div class="phone frag" data-s="0"><div class="screen">${sbar(`${icon("signal")} zasięg`, "8:47")}${APP}
              <div class="bigbtn t done">${icon("phone")} Zadzwoń do: Anna</div>
              <div class="bigbtn g tap">${icon("sms")} Wyślij SMS z miejscem: Anna</div>
              <div class="confirm"><div class="confirm-k">Zatwierdź wysłanie</div>
                <div class="sms-meta">SMS do: Anna (córka)</div>
                <div class="bubble anna sm">Jan potrzebuje pomocy (08:47). Jan boi się. Jest przy ul. Antoniego Malczewskiego. Dom: około 570 metrów, kierunek północ.</div>
                <div class="send">Wyślij</div></div>
            </div></div>
            ${col(`<p class="say card frag" data-s="0">Po rozmowie telefon proponuje SMS z miejscem. <b>Pan Jan zatwierdza: Wyślij.</b></p>
              ${thought("anna", "Telefon zawibrował. Wiem, gdzie jest.", 1, "vibrate")}
              <div class="frag" data-s="1"><span class="badge">${icon("pin")} Położenie tylko dla osób ze zgodą.</span></div>`)}
          </div>`)}`,
      notes: "Jest jeszcze jedna kreska zasięgu. Po rozmowie telefon proponuje SMS z miejscem; pan Jan zatwierdza go przyciskiem Wyślij i Anna dostaje wiadomość: tata się boi, jest przy Malczewskiego, 570 metrów od domu. Położenie widzą tylko osoby, na które pan Jan się zgodził.",
    },
    {
      id: "p6", title: "6 · Gaśnie światło", steps: 2,
      state: (st) => ({
        cam: st ? { x: 760, y: 470, z: 1.3, side: "right" } : { x: ST[5][0] - 10, y: ST[5][1] + 20, z: 2.3, side: "right" },
        pins: 6, night: st ? 0.74 : 0.8, flicker: true, light: st ? [760, 470] : ST[5], lr: st ? 420 : 230,
        marks: ["treasure", "ewa", ...(st ? ["n6"] : [])], routes: { lost: "all", navigator: st ? "all" : N6 }, jan: "navigator",
      }),
      html: `${num(6)}${relay(`${agent("nawigator", "Sieci nie ma. Liczy trasę w telefonie: 1756 m ulicami do Ewy, 7 poleceń.", 0)}
          ${pass("„pilnuj, czy nie zbacza”", 1)}${agent("straznik", "Idzie z panem Janem krok po kroku.", 1)}`)}
        ${story(`${thought("jan", "Zgasło. Co teraz?", 0)}
          <div class="row">
            <div class="phone frag" data-s="1"><div class="screen">${sbar(`${icon("nosignal")} brak sieci`, "8:49")}${APP}
              <div class="bigbtn g tap">${icon("walk")} Idę do: Mieszkanie Ewy</div>
              <div class="navbox">${turnIcon}<div class="cmd">Skręć w lewo</div><div class="street">Aleja Niepodległości · 1074 m</div></div>
              <div class="meta">Do Ewy: 1756 m · ok. 36 min</div>
            </div></div>
            ${col(`<div class="card frag" data-s="0"><p class="say"><b>Sieć pada.</b> Nie ma prądu ani zasięgu.</p></div>
              <div class="frag" data-s="1">${big("2 ms", "Trasa liczona w telefonie, po prawdziwych ulicach. Bez internetu.")}</div>`)}
          </div>`)}`,
      notes: "I wtedy gaśnie światło. Telefon proponuje znane, bezpieczne miejsca; pan Jan wybiera mieszkanie Ewy. Nawigator liczy trasę w telefonie w 2 milisekundy i prowadzi głosem: 1756 metrów, skręć w lewo w Aleję Niepodległości.",
    },
    {
      id: "p7", title: "7 · Anna szuka taty", steps: 2,
      state: (st) => ({
        cam: { x: 840, y: 390, z: 1.6, side: "right" }, pins: 7, night: 0.6, light: [840, 390], lr: 520, faded: true,
        marks: ["treasure", "ewa", ...(st ? ["places", "ewaglow", "n7"] : [])], routes: { lost: "all", navigator: "all" }, anna: ANNA_AT, jan: [EWA[0], EWA[1] + 16],
      }),
      html: `${num(7)}${relay(`${agent("tropiciel", "Bierze profil taty, jego zwyczaje i ostatnią pozycję. Liczy, gdzie szukać.", 0)}
          ${pass("„najpewniej: u Ewy”", 1)}${agent("anna", "Wie, od czego zacząć: od Ewy.", 1)}`)}
        ${story(`${thought("anna", "Na Malczewskiego taty już nie ma. Gdzie on jest?", 0)}
          <div class="laptop frag" data-s="0"><div class="lid"><div class="lscreen">
            <div class="lbar"><span>${icon("battery")} 10:40 · na baterii · bez internetu</span><span>Wracamy · panel</span></div>
            <div class="query">Plan poszukiwań taty</div>
            <div class="rank help frag" data-s="1"><span class="n">1</span><span class="name"><img class="who-ph" src="ewa.webp" alt="">Mieszkanie Ewy</span><span class="pct">41%</span><span class="src">źródło: znane, bezpieczne miejsce — herbata u Ewy; ostatni kierunek marszu</span></div>
            <div class="rank frag" data-s="1"><span class="n">2</span><span class="name">Kościół św. Michała</span><span class="pct">27%</span><span class="src">źródło: nawyk — msza o 10:00</span></div>
            <div class="rank frag" data-s="1"><span class="n">3</span><span class="name">Bazarek przy Odyńca</span><span class="pct">18%</span><span class="src">źródło: zadanie — zakupy o 11:30</span></div>
            <div class="rank frag" data-s="1"><span class="n">4</span><span class="name">Park Dreszera</span><span class="pct">14%</span><span class="src">źródło: historia spacerów</span></div>
          </div></div><div class="base"></div></div>`)}`,
      notes: "Anna biegnie na Malczewskiego, ale taty już tam nie ma, a sieci dalej nie ma. Na laptopie na baterii Tropiciel układa plan: najpewniej tata jest u Ewy, to znane i bezpieczne miejsce, a szedł w tamtą stronę. Potem kościół, bazarek i park. Każda liczba ma źródło. My wiemy to, czego Anna jeszcze nie wie: tata już jest u Ewy.",
    },
    {
      id: "p8", title: "8 · Raport dla policji", steps: 2,
      state: () => ({
        cam: { x: 840, y: 390, z: 1.6, side: "right" }, pins: 8, night: 0.6, light: [840, 390], lr: 520, faded: true,
        marks: ["treasure", "ewa", "places", "ewaglow"], routes: { lost: "all", navigator: "all" }, anna: ANNA_AT, jan: [EWA[0], EWA[1] + 16],
      }),
      html: `${num(8)}${relay(`${agent("kronikarz", "Składa raport: zdjęcie, leki, gdzie szukać, jak podejść.", 0)}
          ${pass("„jeśli do 12:03 nic — 112”", 1)}${agent("anna", "Ma raport w ręku. Idzie do Ewy.", 1)}`)}
        ${story(`<div class="card report-title frag" data-s="0"><h3>Gotowy raport dla policji</h3><p>Plik tworzy się automatycznie. Anna drukuje go i przekazuje policji.</p></div>
          <div class="report frag" data-s="0"><div class="sub">Zaginięcie · wygenerowano lokalnie</div><h3>Jan Kowalski, 78 lat</h3>
            <div class="grid">
              <img class="photo" src="jan.webp" alt="Zdjęcie pana Jana">
              <dl><dt>Leki</dt><dd>Donepezil 10 mg, Amlodypina 5 mg</dd><dt>Alergia</dt><dd>penicylina</dd>
                <dt>Ostatnio</dt><dd>ul. Malczewskiego, 8:47</dd><dt>Szukać</dt><dd>Ewa · kościół · bazarek · park</dd></dl>
            </div>
            <div class="approach">Jak podejść: proszę mówić „Panie Janie”.</div>
          </div>
          <div class="row badges-right frag" data-s="1" style="flex-wrap:wrap;gap:12px"><span class="badge">${icon("printer")} Jedno kliknięcie</span><span class="badge jan">${icon("lock")} Wszystko lokalnie — dane wrażliwe</span></div>`)}`,
      notes: "Na wypadek najgorszego: jedno kliknięcie i Anna ma raport dla policji ze zdjęciem, lekami, alergią, ostatnią pozycją i tym, jak podejść. Jeśli do 12:03 nikogo nie znajdzie, dzwoni pod 112 z gotowym raportem. Wszystko powstaje lokalnie, bo to dane wrażliwe.",
    },
    {
      id: "p9", title: "9 · Skarb: dom", steps: 2,
      state: (st) => ({
        cam: st === 2 ? { x: 765, y: 523, z: 2.6, side: "right", fy: 380 } : st ? { x: 735, y: 420, z: 1.45, side: "right" } : { x: 705, y: 200, z: 2.4, side: "right" },
        pins: st === 2 ? 0 : 9, night: st ? 0 : 0.55, light: EWA, lr: 300, glow: st >= 1,
        marks: st === 2 ? ["ewa", "house"] : st ? ["ewa", "house", "n9"] : ["treasure", "ewa", "ewaglow"],
        routes: { lost: "all", navigator: "all", home: st ? "all" : 0 },
        jan: st === 2 ? [HOME[0] - 54, HOME[1] + 14] : st ? "home" : EWA, anna: st === 2 ? [HOME[0] - 54, HOME[1] + 14] : st ? "home" : EWA,
      }),
      html: `${num(9)}${relay(`${agent("nawigator", "Doprowadził pana Jana pod drzwi Ewy: kamienica z czerwonej cegły, domofon 12.", 0)}
          ${pass("„na miejscu, bezpieczny”", 1)}${agent("straznik", "Znane, bezpieczne miejsce. Alarm cichnie.", 1)}`)}
        ${story(`${thought("jan", "Ewa zrobiła mi herbatę.", 0)}
          ${thought("anna", "Jesteś, tato. Wracamy.", 0)}
          <div class="card frag" data-s="1"><p class="say">Anna idzie najpierw do Ewy — tak mówi plan. Tata tam jest. <b>Razem wracają do domu.</b></p></div>`)}`,
      notes: "Anna idzie tam, gdzie wskazał plan: do Ewy. Tata siedzi przy herbacie, bezpieczny. Razem wracają do domu, a krzyżyk na mapie zamienia się w dom.",
    },
    {
      id: "liczby", title: "Dziennik: liczby", steps: 1, paper: true,
      state: () => ({ cam: overviewCam, pins: 9, marks: ["house"], routes: fullDay }),
      html: `<div class="paper"><div class="head"><div class="kicker">Dziennik pokładowy · 1/3</div><h1>Twoje dane zostają w domu, tak jak powinny.</h1></div>
        <div class="tiles">
          <div class="tile frag" data-s="0"><div class="big">0 B</div><div class="lbl">danych w chmurze</div></div>
          <div class="tile frag" data-s="0"><div class="big">4 ms</div><div class="lbl">decyzja w telefonie<small>model 126 MB</small></div></div>
          <div class="tile frag" data-s="0"><div class="big">2 ms</div><div class="lbl">trasa po ulicach, offline<small>mapa 826 KB</small></div></div>
          <div class="tile frag" data-s="0"><div class="big">74%</div><div class="lbl">swobodnych wypowiedzi zrozumianych<small>słowa kluczowe: 56%</small></div></div>
          <div class="tile frag" data-s="0"><div class="big">13/13</div><div class="lbl">scenariuszy rozmowy po zabezpieczeniach</div></div>
          <div class="tile frag" data-s="0"><div class="big">166</div><div class="lbl">testów<small>CI zielone</small></div></div>
        </div></div>`,
      notes: "Dowody: zero bajtów w chmurze. Model decyzyjny 126 MB odpowiada w 4 ms, trasa liczy się w 2 ms. 74% swobodnych wypowiedzi zrozumianych, wobec 56% dla słów kluczowych. 13 na 13 scenariuszy, 166 testów, CI zielone.",
    },
    {
      id: "klamstwa", title: "Dziennik: mały model kłamie", steps: 1, paper: true,
      state: () => ({ cam: overviewCam, pins: 9, marks: ["house"], routes: fullDay }),
      html: `<div class="paper"><div class="head"><div class="kicker">Dziennik pokładowy · 2/3</div><h1>Mały model kłamie — pokazujemy, jak go łapiemy</h1></div>
        <div class="lies">
          <div class="lie frag" data-s="0"><div class="bad"><small>model</small><s>Zapisał czwartek jako poniedziałek</s></div><div class="arr">→</div><div class="good"><small>łapiemy</small>Daty liczy kod.</div></div>
          <div class="lie frag" data-s="0"><div class="bad"><small>model</small><s>Dopisał wymyśloną godzinę</s></div><div class="arr">→</div><div class="good"><small>łapiemy</small>Bez godziny nie ma zapisu.</div></div>
          <div class="lie frag" data-s="0"><div class="bad"><small>model</small><s>Wymyślił procenty</s></div><div class="arr">→</div><div class="good"><small>łapiemy</small>Liczby liczy program.</div></div>
        </div>
        <div class="rule frag" data-s="0"><span>Kod wykrywa</span> · <span>model rozumie</span> · <span>człowiek zatwierdza</span></div></div>`,
      notes: "Mały model kłamie, więc pokazujemy, jak go łapiemy. Zamienił czwartek na poniedziałek: daty liczy kod. Dopisał godzinę: bez godziny nie ma zapisu. Wymyślił procenty: liczby liczy program. Kod wykrywa, model rozumie, człowiek zatwierdza.",
    },
    {
      id: "architektura", title: "Dziennik: architektura", steps: 1, paper: true,
      state: () => ({ cam: overviewCam, pins: 9, marks: ["house"], routes: fullDay }),
      html: `<div class="paper"><div class="head"><div class="kicker">Dziennik pokładowy · 3/3</div><h1>Sześciu agentów, dwa urządzenia, zero chmury.</h1></div>
        <div class="arch frag" data-s="0">${archSVG()}</div>
        <div class="rule frag" data-s="0" style="margin-top:0;font-size:40px">Inteligencja, która nie potrzebuje sieci.</div></div>`,
      notes: "Architektura jako mapa: cztery agenty na telefonie pana Jana, dwa na laptopie Anny, połączone tylko domowym Wi-Fi. Zero chmury.",
    },
    {
      id: "koniec", title: "Pan Jan wrócił", steps: 1,
      state: () => ({ cam: { x: 765, y: 500, z: 1.6, side: "center" }, marks: ["house"], routes: fullDay, glow: true, jan: [HOME[0] - 54, HOME[1] + 14], anna: [HOME[0] - 54, HOME[1] + 14] }),
      html: `<div class="closing card frag" data-s="0"><img class="logo" src="logo-wracamy.png" alt="Wracamy">
        <div class="close-main">Pan Jan wrócił. Wracamy wszyscy.</div>
        <div class="slogan">Razem do domu, nawet gdy zgaśnie światło.</div></div>`,
      notes: "Pan Jan wrócił. Wracamy wszyscy. Razem do domu, nawet gdy zgaśnie światło. Dziękujemy.",
    },
  ];

  function archSVG() {
    const agent = (x, y, name, role, color) => `<g transform="translate(${x} ${y})">
      <path d="M0 0 0 -16" stroke="#3A2716" stroke-width="2.4"/><circle cy="-26" r="11" fill="${color}" stroke="#F4E9D0" stroke-width="3"/>
      <text x="22" y="-26" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="32" fill="#3A2716">${name}</text>
      <text x="22" y="6" font-family="Nunito Sans, sans-serif" font-weight="700" font-size="21" fill="#6B5440">${role}</text></g>`;
    return `<svg viewBox="0 0 1440 470" role="img" aria-label="Architektura: 4 agenty na telefonie, 2 na laptopie, połączone domowym Wi-Fi, bez chmury">
      <path d="M40 120 C 40 60, 120 40, 260 46 C 420 30, 620 50, 690 110 C 740 170, 720 380, 640 420 C 520 460, 200 450, 90 410 C 20 380, 30 200, 40 120Z" fill="#E6D2A8" stroke="#3A2716" stroke-width="3"/>
      <path d="M930 110 C 960 60, 1100 40, 1250 56 C 1380 70, 1420 140, 1410 260 C 1400 380, 1330 430, 1180 430 C 1030 432, 940 400, 920 320 C 905 250, 905 160, 930 110Z" fill="#E6D2A8" stroke="#3A2716" stroke-width="3"/>
      <text x="80" y="96" font-family="Nunito Sans, sans-serif" font-weight="800" font-size="19" letter-spacing="3" fill="#A23B2A">TELEFON PANA JANA</text>
      <text x="960" y="108" font-family="Nunito Sans, sans-serif" font-weight="800" font-size="19" letter-spacing="3" fill="#1E5F66">LAPTOP ANNY</text>
      ${agent(90, 186, "Strażnik", "widzi złą trasę, pyta", "#A23B2A")}
      ${agent(400, 186, "Tłumacz", "odpowiedź → przyciski", "#A23B2A")}
      ${agent(90, 330, "Nawigator", "ulice, offline", "#C26A12")}
      ${agent(400, 330, "Łącznik", "SMS, gdy jest zasięg", "#A23B2A")}
      ${agent(970, 196, "Tropiciel", "gdzie szukać, ze źródłami", "#1E5F66")}
      ${agent(970, 340, "Kronikarz", "raport dla policji", "#1E5F66")}
      <path d="M720 250 C 790 220, 850 220, 915 250" fill="none" stroke="#1E5F66" stroke-width="4" stroke-dasharray="4 9" stroke-linecap="round"/>
      <text x="818" y="290" text-anchor="middle" font-family="Caveat, cursive" font-weight="700" font-size="32" fill="#1E5F66">domowe Wi-Fi</text>
      <g transform="translate(818 110)"><path transform="translate(-40 -34) scale(3.3)" d="${P.cloud}" fill="none" stroke="#6B5440" stroke-width="1.2"/>
        <path d="M-46 -40 46 30" stroke="#A23B2A" stroke-width="7" stroke-linecap="round"/>
        <text y="70" text-anchor="middle" font-family="Fraunces, Georgia, serif" font-weight="900" font-size="30" fill="#A23B2A">0 chmury</text></g>
    </svg>`;
  }

  /* ───────── budowa sceny ───────── */
  const stage = document.getElementById("stage");
  const LIVE = createWorld("live");
  stage.appendChild(LIVE.wrap);
  const paperBg = document.createElement("div");
  paperBg.className = "paper-bg";
  stage.appendChild(paperBg);
  const layers = SLIDES.map((s, i) => {
    const d = document.createElement("section");
    d.className = "layer" + (s.paper ? " paper-layer" : "");
    d.setAttribute("aria-label", s.title);
    d.innerHTML = s.html;
    d.querySelectorAll("[data-s]").forEach((e) => e.classList.add("frag"));
    stage.appendChild(d);
    return d;
  });
  const prog = document.getElementById("progress");
  prog.innerHTML = SLIDES.map(() => "<i></i>").join("");

  function fit() {
    const s = Math.min(innerWidth / SW, innerHeight / SH);
    stage.style.transform = `translate(${-SW / 2 * s}px, ${-SH / 2 * s}px) scale(${s})`;
  }
  addEventListener("resize", fit);
  fit();

  let cur = -1, step = 0, t0 = null;
  function setFrags(layer, st) {
    layer.querySelectorAll(".frag").forEach((e) => e.classList.toggle("shown", +e.dataset.s <= st));
  }
  function go(i, st, anim = true) {
    i = Math.max(0, Math.min(SLIDES.length - 1, i));
    st = Math.max(0, Math.min(SLIDES[i].steps - 1, st));
    const changed = i !== cur;
    cur = i; step = st;
    layers.forEach((l, k) => l.classList.toggle("active", k === i));
    if (changed && anim) setFrags(layers[i], -1); // fragmenty wjeżdżają po zmianie slajdu
    requestAnimationFrame(() => setFrags(layers[i], st));
    const fx = SLIDES[i].fx && SLIDES[i].fx[st];
    if (fx === "dim" && anim && !reduced) {
      const sc = layers[i].querySelector(".scene-night");
      sc.animate([{ opacity: 1 }, { opacity: 0.25, offset: 0.25 }, { opacity: 0.9, offset: 0.45 }, { opacity: 0.35, offset: 0.62 }, { opacity: 1 }], { duration: 1700, easing: "ease-in-out" });
    }
    paperBg.classList.toggle("on", !!SLIDES[i].paper);
    applyState(LIVE, SLIDES[i].state(st), anim);
    [...prog.children].forEach((e, k) => e.classList.toggle("done", k <= i));
    history.replaceState(null, "", `#${i + 1}`);
    renderNotes();
  }
  const next = () => (step < SLIDES[cur].steps - 1 ? go(cur, step + 1) : go(cur + 1, 0));
  const prev = () => (step > 0 ? go(cur, step - 1) : cur > 0 ? go(cur - 1, SLIDES[cur - 1].steps - 1) : null);

  /* notatki prelegenta */
  const notesEl = document.getElementById("notes");
  function renderNotes() {
    const s = SLIDES[cur];
    document.getElementById("notes-pos").textContent = `Slajd ${cur + 1}/${SLIDES.length} · ${s.title} · krok ${step + 1}/${s.steps}`;
    document.getElementById("notes-text").textContent = s.notes;
    const n = SLIDES[cur + 1];
    document.getElementById("notes-next").textContent = n ? `Dalej: ${n.title}` : "Koniec";
  }
  setInterval(() => {
    if (t0 === null) return;
    const sec = Math.floor((Date.now() - t0) / 1000);
    const el = document.getElementById("notes-timer");
    el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")} / 5:00`;
    el.style.color = sec > 300 ? "#EE9A84" : "";
  }, 500);

  const hint = document.getElementById("hint");
  setTimeout(() => hint.classList.add("gone"), 5000);
  function onAdvance(fn) { if (t0 === null) t0 = Date.now(); hint.classList.add("gone"); fn(); }
  addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key) {
      case "ArrowRight": case "ArrowDown": case " ": case "PageDown": case "Enter": e.preventDefault(); onAdvance(next); break;
      case "ArrowLeft": case "ArrowUp": case "PageUp": case "Backspace": e.preventDefault(); onAdvance(prev); break;
      case "Home": go(0, 0); break;
      case "End": go(SLIDES.length - 1, SLIDES[SLIDES.length - 1].steps - 1); break;
      case "n": case "N": notesEl.hidden = !notesEl.hidden; break;
      case "t": case "T": t0 = Date.now(); break;
      case "f": case "F":
        if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
        break;
    }
  });
  stage.addEventListener("click", () => onAdvance(next));
  stage.addEventListener("contextmenu", (e) => { e.preventDefault(); onAdvance(prev); });

  /* druk: każdy slajd w stanie końcowym na osobnej stronie */
  function buildPrint() {
    const box = document.getElementById("print");
    if (box.childElementCount) return;
    SLIDES.forEach((s, i) => {
      const page = document.createElement("div");
      page.className = "page static";
      const W = createWorld("p" + i);
      page.appendChild(W.wrap);
      applyState(W, s.state(s.steps - 1), false);
      const l = layers[i].cloneNode(true);
      l.classList.add("active");
      l.querySelectorAll(".frag").forEach((e) => e.classList.add("shown"));
      page.appendChild(l);
      box.appendChild(page);
    });
  }

  const startAt = Math.max(0, (parseInt(location.hash.slice(1), 10) || 1) - 1);
  go(startAt, 0, false);
  requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.add("anim")));
  buildPrint();
  addEventListener("beforeprint", buildPrint);
  addEventListener("hashchange", () => { const n = parseInt(location.hash.slice(1), 10); if (n) go(n - 1, 0); });
})();
