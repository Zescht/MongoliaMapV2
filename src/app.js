import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet-polylineoffset";
import worldAtlas from "world-atlas/countries-110m.json";
import "./styles.css";
import { tripContent } from "./content.js";

const gpxAssets = import.meta.glob("../gpx/*.gpx", {
  query: "?url",
  import: "default",
  eager: true
});

const pictureAssets = import.meta.glob("../Picture/**/*.{jpg,jpeg,png,webp,gif,avif,mp4,webm,mov}", {
  query: "?url",
  import: "default",
  eager: true
});

const DAY_COLORS = ["#e85b2b", "#d6a321", "#23867a", "#ff2d8d", "#173f8f", "#bd4968", "#557a3e", "#b46831"];
const MONGOLIA_CENTER = [46.8625, 103.8467];
const PAGE_SIZE = 100;
const SHARED_CORRIDOR_PAIRS = [
  ["09.07", "12.07"],
  ["13.07", "16.07"],
  ["12.07", "16.07"]
];
const SHARED_CORRIDOR_RADIUS_METRES = 50;
const SHARED_CORRIDOR_HALF_WEIGHT = 4;
const SHARED_CORRIDOR_HOVER_HALF_WEIGHT = 5.25;
const SHARED_CORRIDOR_OFFSET_RATIO = .44;
const DAY_ONE_DRAW_DURATION = 18_000;

const state = {
  routes: [],
  days: [],
  selectedRoute: null,
  activeDay: "all",
  journeyStarted: false,
  journeyAnimating: false,
  journeyVehicle: null,
  page: 1,
  objectUrls: [],
  fullBounds: null,
  backend: { cloudStorage: false, editorProtected: false, uploadLimitMb: 95 }
};

const els = Object.fromEntries([
  "start-travel", "intro-card", "explore-button", "trip-distance", "trip-days", "trip-day-word", "trip-points", "day-list",
  "detail-panel", "panel-color", "panel-eyebrow", "panel-title", "panel-subtitle", "panel-close",
  "metric-grid", "route-note", "route-note-input", "edit-note-button", "note-actions", "save-note",
  "cancel-note", "media-upload", "media-grid", "upload-note", "see-more-button", "data-modal", "modal-backdrop",
  "modal-close", "data-modal-title", "data-summary", "table-caption", "download-gpx-list", "data-table-head",
  "data-table-body", "pagination", "reset-map", "about-button", "about-modal", "about-close", "toast",
  "loading-screen"
].map(id => [id, document.getElementById(id)]));

const map = L.map("map", {
  center: MONGOLIA_CENTER,
  zoom: 5,
  minZoom: 3,
  maxZoom: 17,
  zoomControl: false,
  preferCanvas: false
});

const perspectiveScene = document.createElement("div");
perspectiveScene.className = "map-perspective-scene";
const leafletMapPane = map.getPane("mapPane");
leafletMapPane.parentNode.insertBefore(perspectiveScene, leafletMapPane);
perspectiveScene.appendChild(leafletMapPane);

function topojsonCountries(topology) {
  const { scale = [1, 1], translate = [0, 0] } = topology.transform || {};
  const decodedArcs = new Map();
  const decodeArc = reference => {
    const arcIndex = reference < 0 ? ~reference : reference;
    if (!decodedArcs.has(arcIndex)) {
      let x = 0;
      let y = 0;
      decodedArcs.set(arcIndex, topology.arcs[arcIndex].map(([deltaX, deltaY]) => {
        x += deltaX;
        y += deltaY;
        return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
      }));
    }
    const coordinates = decodedArcs.get(arcIndex);
    return reference < 0 ? [...coordinates].reverse() : coordinates;
  };
  const joinArcs = references => {
    const coordinates = [];
    references.forEach(reference => {
      const arc = decodeArc(reference);
      if (coordinates.length) coordinates.pop();
      coordinates.push(...arc);
    });
    while (coordinates.length < 4 && coordinates.length) coordinates.push(coordinates[0]);
    return coordinates;
  };
  const features = topology.objects.countries.geometries.map(country => ({
    type: "Feature",
    id: country.id,
    properties: country.properties || {},
    geometry: country.type === "Polygon"
      ? { type: "Polygon", coordinates: country.arcs.map(joinArcs) }
      : { type: "MultiPolygon", coordinates: country.arcs.map(polygon => polygon.map(joinArcs)) }
  }));
  return { type: "FeatureCollection", features };
}

function addLocalBasemap() {
  map.createPane("geographyPane");
  map.getPane("geographyPane").style.zIndex = "180";
  map.getPane("geographyPane").style.pointerEvents = "none";
  map.createPane("countryLabelPane");
  map.getPane("countryLabelPane").style.zIndex = "190";
  map.getPane("countryLabelPane").style.pointerEvents = "none";

  for (let longitude = -180; longitude <= 180; longitude += 10) {
    L.polyline([[-80, longitude], [80, longitude]], {
      pane: "geographyPane", color: "#8d9b92", weight: .45, opacity: .18, interactive: false
    }).addTo(map);
  }
  for (let latitude = -80; latitude <= 80; latitude += 10) {
    L.polyline([[latitude, -180], [latitude, 180]], {
      pane: "geographyPane", color: "#8d9b92", weight: .45, opacity: .18, interactive: false
    }).addTo(map);
  }

  const countries = topojsonCountries(worldAtlas);
  const regionalLabels = new Set(["Mongolia", "China", "Russia", "Kazakhstan", "Kyrgyzstan"]);
  L.geoJSON(countries, {
    pane: "geographyPane",
    interactive: false,
    style: country => ({
      color: country.properties.name === "Mongolia" ? "#78877b" : "#aeb8ae",
      weight: country.properties.name === "Mongolia" ? 1.15 : .65,
      fillColor: country.properties.name === "Mongolia" ? "#d1dac7" : "#e5e7dd",
      fillOpacity: country.properties.name === "Mongolia" ? .96 : .88
    }),
    onEachFeature: (country, layer) => {
      if (!regionalLabels.has(country.properties.name)) return;
      const center = layer.getBounds().getCenter();
      L.marker(center, {
        pane: "countryLabelPane",
        interactive: false,
        icon: L.divIcon({
          className: "country-label",
          html: `<span>${country.properties.name}</span>`,
          iconSize: [120, 20],
          iconAnchor: [60, 10]
        })
      }).addTo(map);
    }
  }).addTo(map);

  L.marker([47.8864, 106.9057], {
    pane: "countryLabelPane",
    interactive: false,
    icon: L.divIcon({
      className: "city-label",
      html: "<i></i><span>Ulaanbaatar</span>",
      iconSize: [110, 20],
      iconAnchor: [5, 10]
    })
  }).addTo(map);
  map.attributionControl.addAttribution('<a href="https://www.naturalearthdata.com/">Natural Earth</a>');
}

addLocalBasemap();

// Preserve the detailed original design when online. The bundled Natural Earth
// layer sits below these tiles and remains visible if the tile host is blocked.
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);

function fileInfo(path, url) {
  const fileName = path.split("/").pop();
  const baseName = fileName.replace(/\.gpx$/i, "");
  const dateMatch = baseName.match(/^(\d{2}\.\d{2})/);
  if (!dateMatch) return null;
  const partMatch = baseName.match(/\s-\s(\d+)$/);
  return {
    path,
    url,
    fileName,
    baseName,
    dayKey: dateMatch[1],
    part: partMatch ? Number(partMatch[1]) : 1,
    isConnector: /connector/i.test(baseName)
  };
}

function mediaTypeFromName(fileName) {
  const extension = fileName.split(".").pop()?.toLowerCase();
  const types = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
    gif: "image/gif", avif: "image/avif", mp4: "video/mp4", webm: "video/webm",
    mov: "video/quicktime"
  };
  return types[extension] || "application/octet-stream";
}

function seededShuffle(items, seed = 0x4d4f4e47) {
  const shuffled = [...items];
  let value = seed >>> 0;
  const random = () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  };
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function assignBuiltInMedia(dayKeys) {
  const assignments = Object.fromEntries(dayKeys.map(dayKey => [dayKey, []]));
  const pictures = seededShuffle(Object.entries(pictureAssets).sort(([a], [b]) => a.localeCompare(b)));
  pictures.forEach(([path, url], index) => {
    const dayKey = dayKeys[index % dayKeys.length];
    const name = path.split("/").pop();
    assignments[dayKey].push({
      id: `built-in:${path}`,
      name,
      type: mediaTypeFromName(name),
      size: null,
      url,
      createdAt: index,
      builtIn: true
    });
  });
  return assignments;
}

function daySortValue(dayKey) {
  const [day, month] = dayKey.split(".").map(Number);
  return month * 100 + day;
}

function formatDay(dayKey, withYear = false) {
  const [day, month] = dayKey.split(".").map(Number);
  const date = new Date(Date.UTC(2026, month - 1, day));
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {})
  }).format(date);
}

function directChild(node, localName) {
  return [...node.children].find(child => child.localName === localName) || null;
}

function leafValues(node, output = {}, prefix = "") {
  for (const child of node?.children || []) {
    if (child.children.length) {
      leafValues(child, output, prefix);
    } else {
      let key = child.localName || child.nodeName;
      if (output[key] !== undefined) key = `${prefix}${key}`;
      output[key] = child.textContent.trim();
    }
  }
  return output;
}

function parseGpx(xmlText, info) {
  const xml = new DOMParser().parseFromString(xmlText, "application/xml");
  const error = xml.querySelector("parsererror");
  if (error) throw new Error(`Could not parse ${info.fileName}`);

  const root = xml.documentElement;
  const track = [...root.children].find(node => node.localName === "trk");
  const metadataNode = [...root.children].find(node => node.localName === "metadata");
  const metadata = {
    creator: root.getAttribute("creator") || "Unknown",
    version: root.getAttribute("version") || "—",
    ...leafValues(metadataNode, {}, "metadata_"),
    track_name: directChild(track, "name")?.textContent.trim() || info.baseName,
    track_type: directChild(track, "type")?.textContent.trim() || (info.isConnector ? "connector" : "—")
  };

  const segmentNodes = [...(track?.children || [])].filter(node => node.localName === "trkseg");
  const segments = segmentNodes.map((segmentNode, segmentIndex) =>
    [...segmentNode.children]
      .filter(node => node.localName === "trkpt")
      .map((node, pointIndex) => {
        const fields = leafValues(node);
        return {
          segment: segmentIndex + 1,
          point: pointIndex + 1,
          latitude: Number(node.getAttribute("lat")),
          longitude: Number(node.getAttribute("lon")),
          ...fields
        };
      })
  ).filter(segment => segment.length);

  const points = segments.flat();
  return { ...info, metadata, segments, points, xmlText };
}

function haversine(a, b) {
  const toRad = degrees => degrees * Math.PI / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function routeStats(route) {
  let distance = 0;
  let ascent = 0;
  let descent = 0;
  const elevations = [];
  const heartRates = [];
  for (const segment of route.segments) {
    for (let i = 0; i < segment.length; i += 1) {
      const point = segment[i];
      const ele = Number(point.ele);
      const hr = Number(point.hr);
      if (Number.isFinite(ele)) elevations.push(ele);
      if (Number.isFinite(hr)) heartRates.push(hr);
      if (i > 0) {
        distance += haversine(segment[i - 1], point);
        const previousEle = Number(segment[i - 1].ele);
        if (Number.isFinite(ele) && Number.isFinite(previousEle)) {
          const delta = ele - previousEle;
          if (delta > 0) ascent += delta;
          else descent += Math.abs(delta);
        }
      }
    }
  }
  const timed = route.points.filter(point => point.time && !Number.isNaN(Date.parse(point.time)));
  const start = timed.length ? new Date(timed[0].time) : null;
  const end = timed.length ? new Date(timed[timed.length - 1].time) : null;
  const durationMs = start && end ? Math.max(0, end - start) : null;
  return {
    distance,
    ascent,
    descent,
    minElevation: elevations.length ? Math.min(...elevations) : null,
    maxElevation: elevations.length ? Math.max(...elevations) : null,
    avgElevation: elevations.length ? elevations.reduce((a, b) => a + b, 0) / elevations.length : null,
    avgHr: heartRates.length ? heartRates.reduce((a, b) => a + b, 0) / heartRates.length : null,
    maxHr: heartRates.length ? Math.max(...heartRates) : null,
    start,
    end,
    durationMs,
    speed: durationMs ? distance / (durationMs / 3_600_000) : null,
    pointCount: route.points.length
  };
}

function aggregateDay(day, routes, builtInMedia) {
  const finite = values => values.filter(Number.isFinite);
  const starts = routes.map(route => route.stats.start?.getTime()).filter(Number.isFinite);
  const ends = routes.map(route => route.stats.end?.getTime()).filter(Number.isFinite);
  const durationMs = finite(routes.map(route => route.stats.durationMs)).reduce((sum, value) => sum + value, 0) || null;
  const distance = routes.reduce((sum, route) => sum + route.stats.distance, 0);
  const points = routes.flatMap(route => route.points.map(point => ({
    recording: route.baseName,
    route_type: route.isConnector ? "connector" : "recorded",
    ...point
  })));
  const recordedCount = routes.filter(route => !route.isConnector).length;
  const connectorCount = routes.filter(route => route.isConnector).length;
  return {
    ...day,
    dayKey: day.key,
    baseName: day.key,
    routes,
    points,
    builtInMedia,
    recordedCount,
    connectorCount,
    stats: {
      distance,
      ascent: routes.reduce((sum, route) => sum + route.stats.ascent, 0),
      descent: routes.reduce((sum, route) => sum + route.stats.descent, 0),
      minElevation: Math.min(...finite(routes.map(route => route.stats.minElevation))),
      maxElevation: Math.max(...finite(routes.map(route => route.stats.maxElevation))),
      durationMs,
      start: starts.length ? new Date(Math.min(...starts)) : null,
      end: ends.length ? new Date(Math.max(...ends)) : null,
      speed: durationMs ? distance / (durationMs / 3_600_000) : null,
      pointCount: points.length,
      segmentCount: routes.reduce((sum, route) => sum + route.segments.length, 0)
    }
  };
}

function formatNumber(value, digits = 0) {
  return Number.isFinite(value) ? value.toLocaleString("en-GB", { maximumFractionDigits: digits, minimumFractionDigits: digits }) : "—";
}

function formatDuration(ms) {
  if (!Number.isFinite(ms)) return "—";
  const minutes = Math.round(ms / 60000);
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function formatTime(date) {
  return date ? date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) : "—";
}

function projectToMetres(point) {
  return {
    x: point.longitude * 111_320 * Math.cos(47 * Math.PI / 180),
    y: point.latitude * 110_540
  };
}

function corridorSegmentGrid(segments, cellSize = SHARED_CORRIDOR_RADIUS_METRES) {
  const grid = new Map();
  for (const points of segments) {
    for (let index = 1; index < points.length; index++) {
      const start = projectToMetres(points[index - 1]);
      const end = projectToMetres(points[index]);
      const segment = { start, end };
      const minX = Math.floor((Math.min(start.x, end.x) - SHARED_CORRIDOR_RADIUS_METRES) / cellSize);
      const maxX = Math.floor((Math.max(start.x, end.x) + SHARED_CORRIDOR_RADIUS_METRES) / cellSize);
      const minY = Math.floor((Math.min(start.y, end.y) - SHARED_CORRIDOR_RADIUS_METRES) / cellSize);
      const maxY = Math.floor((Math.max(start.y, end.y) + SHARED_CORRIDOR_RADIUS_METRES) / cellSize);
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const key = `${x},${y}`;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(segment);
        }
      }
    }
  }
  return grid;
}

function isNearSharedCorridor(point, grid) {
  const projected = projectToMetres(point);
  const gridX = Math.floor(projected.x / SHARED_CORRIDOR_RADIUS_METRES);
  const gridY = Math.floor(projected.y / SHARED_CORRIDOR_RADIUS_METRES);
  return (grid.get(`${gridX},${gridY}`) || []).some(segment =>
    squaredDistanceToSegment(projected, segment.start, segment.end) <= SHARED_CORRIDOR_RADIUS_METRES ** 2
  );
}

function smoothSharedFlags(flags) {
  const smoothed = [...flags];
  let index = 0;
  while (index < smoothed.length) {
    if (smoothed[index]) { index++; continue; }
    const start = index;
    while (index < smoothed.length && !smoothed[index]) index++;
    if (start > 0 && index < smoothed.length && index - start <= 10) smoothed.fill(true, start, index);
  }
  index = 0;
  while (index < smoothed.length) {
    if (!smoothed[index]) { index++; continue; }
    const start = index;
    while (index < smoothed.length && smoothed[index]) index++;
    if (index - start < 4) smoothed.fill(false, start, index);
  }
  return smoothed;
}

function splitDisplaySegment(points, nearbyPoints) {
  if (points.length < 2) return [];
  const flags = smoothSharedFlags(points.map(point => isNearSharedCorridor(point, nearbyPoints)));
  const pieces = [];
  let start = 0;
  let shared = flags[0];
  for (let index = 1; index < points.length; index++) {
    if (flags[index] === shared) continue;
    pieces.push({ points: points.slice(Math.max(0, start - 1), index + 1), shared });
    start = index;
    shared = flags[index];
  }
  pieces.push({ points: points.slice(Math.max(0, start - 1)), shared });
  return pieces.filter(piece => piece.points.length > 1);
}

function squaredDistanceToSegment(point, start, end) {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  if (!deltaX && !deltaY) return (point.x - start.x) ** 2 + (point.y - start.y) ** 2;
  const position = Math.max(0, Math.min(1,
    ((point.x - start.x) * deltaX + (point.y - start.y) * deltaY) / (deltaX ** 2 + deltaY ** 2)
  ));
  const nearestX = start.x + position * deltaX;
  const nearestY = start.y + position * deltaY;
  return (point.x - nearestX) ** 2 + (point.y - nearestY) ** 2;
}

function smoothSharedCentreline(points, toleranceMetres = 25) {
  if (points.length <= 2) return [...points];
  const projected = points.map(projectToMetres);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const ranges = [[0, points.length - 1]];
  while (ranges.length) {
    const [start, end] = ranges.pop();
    let furthestIndex = -1;
    let furthestDistance = 0;
    for (let index = start + 1; index < end; index++) {
      const distance = squaredDistanceToSegment(projected[index], projected[start], projected[end]);
      if (distance > furthestDistance) {
        furthestDistance = distance;
        furthestIndex = index;
      }
    }
    if (furthestIndex > -1 && furthestDistance > toleranceMetres ** 2) {
      keep[furthestIndex] = 1;
      ranges.push([start, furthestIndex], [furthestIndex, end]);
    }
  }
  return points.filter((point, index) => keep[index]);
}

function sharedCorridorTolerance(zoom = map.getZoom()) {
  const metresPerPixel = 156_543.03392 * Math.cos(MONGOLIA_CENTER[0] * Math.PI / 180) / (2 ** zoom);
  return Math.max(25, metresPerPixel * .65);
}

function refreshSharedCorridorGeometry() {
  const tolerance = sharedCorridorTolerance();
  for (const day of state.days) {
    day.layer?.eachLayer(layer => {
      if (!layer.options.sharedCorridor || !layer.options.sharedSourcePoints) return;
      const points = smoothSharedCentreline(layer.options.sharedSourcePoints, tolerance);
      layer.setLatLngs(canonicalLatLngs(points, true));
    });
  }
}

function prepareDisplaySegments() {
  if (!map.getPane("sharedCorridorPane")) {
    map.createPane("sharedCorridorPane");
    map.getPane("sharedCorridorPane").style.zIndex = "410";
  }
  for (const route of state.routes) {
    route.displaySegments = route.segments.map(points => ({ points, shared: false }));
  }
  const tolerance = sharedCorridorTolerance();
  for (const [firstDayKey, secondDayKey] of SHARED_CORRIDOR_PAIRS) {
    const firstDay = state.days.find(day => day.dayKey === firstDayKey);
    const secondDay = state.days.find(day => day.dayKey === secondDayKey);
    if (!firstDay || !secondDay) continue;
    const pairKey = `${firstDayKey}|${secondDayKey}`;
    const secondGrid = corridorSegmentGrid(secondDay.routes.flatMap(route => route.segments));
    const sharedCentreline = firstDay.routes.flatMap(route =>
      route.segments.flatMap(points => splitDisplaySegment(points, secondGrid)).filter(piece => piece.shared).map(piece => ({
        ...piece,
        pairKey,
        offsetSign: -1,
        sourcePoints: [...piece.points],
        points: smoothSharedCentreline(piece.points, tolerance)
      }))
    );
    if (!sharedCentreline.length) continue;
    firstDay.routes[0].displaySegments.push(...sharedCentreline);
    secondDay.routes[0].displaySegments.push(...sharedCentreline.map(piece => ({
        ...piece,
        offsetSign: 1,
        sourcePoints: piece.sourcePoints,
        points: [...piece.points]
    })));
  }
}

function canonicalLatLngs(points, shared) {
  const latLngs = points.map(point => [point.latitude, point.longitude]);
  if (!shared || latLngs.length < 2) return latLngs;
  const first = latLngs[0];
  const last = latLngs[latLngs.length - 1];
  if (first[1] > last[1] || (first[1] === last[1] && first[0] > last[0])) latLngs.reverse();
  return latLngs;
}

function styleDayRoute(day, { opacity, weight }) {
  day.layer.eachLayer(layer => {
    const layerWeight = layer.options.sharedCorridor
      ? (weight > 4.5 ? SHARED_CORRIDOR_HOVER_HALF_WEIGHT : SHARED_CORRIDOR_HALF_WEIGHT)
      : weight;
    layer.setStyle({ opacity, weight: layerWeight });
    if (layer.options.sharedCorridor) layer.setOffset(layer.options.offsetSign * layerWeight * SHARED_CORRIDOR_OFFSET_RATIO);
  });
  day.displayOpacity = opacity;
  day.displayWeight = weight;
}

function refreshRouteStyles() {
  for (const day of state.days) {
    let opacity = .92;
    let weight = 4.5;
    if (state.selectedRoute) {
      const selected = day.dayKey === state.selectedRoute.dayKey;
      opacity = selected ? 1 : .13;
      weight = selected ? 7 : 4.5;
    } else if (state.activeDay !== "all") {
      opacity = day.dayKey === state.activeDay ? .95 : .16;
    }
    styleDayRoute(day, { opacity, weight });
  }
  setDayCalloutFocus(state.selectedRoute?.dayKey || state.activeDay);
}

function createDayRouteLayer(day) {
  const group = L.featureGroup();
  for (const route of day.routes) {
    route.displayLayers = route.displaySegments.map(piece => {
      const offsetSign = piece.offsetSign || 0;
      const sharedWeight = SHARED_CORRIDOR_HALF_WEIGHT;
      const sharedOffset = piece.shared ? offsetSign * sharedWeight * SHARED_CORRIDOR_OFFSET_RATIO : 0;
      const layer = L.polyline(canonicalLatLngs(piece.points, piece.shared), {
        pane: piece.shared ? "sharedCorridorPane" : "overlayPane",
        color: day.color,
        weight: piece.shared ? sharedWeight : 4.5,
        opacity: .92,
        offset: sharedOffset,
        offsetSign,
        sharedCorridor: piece.shared,
        sharedPairKey: piece.pairKey || null,
        sharedSourcePoints: piece.shared ? piece.sourcePoints : null,
        smoothFactor: piece.shared ? 0 : 1,
        lineCap: "round",
        lineJoin: "round",
        interactive: true,
        className: `route-line route-${day.dayKey.replace(".", "-")}${piece.shared ? " shared-corridor" : ""}`
      });
      group.addLayer(layer);
      return layer;
    });
    route.layer = group;
  }
  group.on("mouseover", () => styleDayRoute(day, { opacity: 1, weight: 7 }));
  group.on("mouseout", refreshRouteStyles);
  group.on("click", event => {
    L.DomEvent.stopPropagation(event);
    selectRoute(day);
  });
  group.addTo(map);
  day.layer = group;
  day.displayOpacity = .92;
  day.displayWeight = 4.5;
}

function createDayCallouts() {
  if (!map.getPane("dayCalloutPane")) {
    map.createPane("dayCalloutPane");
    map.getPane("dayCalloutPane").style.zIndex = "425";
    map.getPane("dayCalloutPane").style.pointerEvents = "none";
  }

  state.days.forEach((day, index) => {
    const points = day.points.filter(point => Number.isFinite(point.latitude) && Number.isFinite(point.longitude));
    const anchor = points[Math.floor(points.length / 2)];
    if (!anchor) return;
    day.callout = L.marker([anchor.latitude, anchor.longitude], {
      pane: "dayCalloutPane",
      interactive: false,
      icon: L.divIcon({
        className: "day-callout",
        html: `<span style="--day-color:${day.color}"><i></i>Day ${index + 1}</span>`,
        iconSize: [72, 38],
        iconAnchor: [36, 72]
      })
    }).addTo(map);
  });
}

function setDayCalloutFocus(dayKey = "all") {
  for (const day of state.days) {
    day.callout?.setOpacity(dayKey === "all" || day.dayKey === dayKey ? 1 : .25);
  }
}

function clearRouteDrawingStyles(day) {
  day.layer.eachLayer(layer => {
    const path = layer._path;
    if (!path) return;
    path.getAnimations?.().forEach(animation => animation.cancel());
    path.style.strokeDasharray = "";
    path.style.strokeDashoffset = "";
  });
}

function removeJourneyVehicle() {
  if (!state.journeyVehicle) return;
  state.journeyVehicle.remove();
  state.journeyVehicle = null;
}

function createJourneyVehicle() {
  if (!map.getPane("journeyVehiclePane")) {
    map.createPane("journeyVehiclePane");
    map.getPane("journeyVehiclePane").style.zIndex = "440";
    map.getPane("journeyVehiclePane").style.pointerEvents = "none";
  }
  removeJourneyVehicle();
  state.journeyVehicle = L.marker(MONGOLIA_CENTER, {
    pane: "journeyVehiclePane",
    interactive: false,
    keyboard: false,
    icon: L.divIcon({
      className: "journey-vehicle-icon",
      iconSize: [48, 68],
      iconAnchor: [24, 38],
      html: `
        <div class="journey-vehicle-stage" aria-hidden="true">
          <span class="journey-vehicle-ground-shadow"></span>
          <div class="journey-vehicle-upright">
            <div class="journey-vehicle">
              <svg viewBox="0 0 48 68" role="presentation">
                <g class="journey-vehicle-wheels">
                  <path d="M7 22l5-2 2 12-5 3z"/><path d="M8 45l5-2 2 13-5 3z"/>
                  <path d="M36 22l5 3-1 12-5-3z"/><path d="M34 48l5 2-2 12-5-3z"/>
                </g>
                <path class="journey-vehicle-side" d="M31 13l10 10-2 32-10 9-3-35z"/>
                <path class="journey-vehicle-front" d="M13 16l9-10 9 7-3 13-15 5-5-5z"/>
                <path class="journey-vehicle-body" d="M13 16l9-10 9 7 7 13-3 29-10 9-13-8-4-30z"/>
                <path class="journey-vehicle-hood" d="M11 17l11-8 8 6-3 11-14 4-5-5z"/>
                <path class="journey-vehicle-glass" d="M14 31l4-12 10-3 7 11-3 9-15 3z"/>
                <path class="journey-vehicle-roof" d="M17 39l15-3 2 15-8 9-11-6z"/>
                <path class="journey-vehicle-side-glass" d="M35 28l4-3-1 12-4-1z"/>
                <path class="journey-vehicle-detail" d="M13 31l4 8-2 15M32 36l3 19M12 46l23 9M18 19l10-3"/>
                <path class="journey-vehicle-grille" d="M10 17l12-9 7 5-1.5 3-14.5 6z"/>
                <g class="journey-vehicle-lights"><path d="M12 16l5-4 2 2-5 4z"/><path d="M23 8l5 4-2 2-5-4z"/></g>
              </svg>
            </div>
          </div>
        </div>`
    })
  }).addTo(map);
  return state.journeyVehicle;
}

function svgPointAtLength(path, length) {
  return path.getPointAtLength(Math.max(0, Math.min(path.getTotalLength(), length)));
}

function placeJourneyVehicle(item, progress) {
  if (!state.journeyVehicle) return;
  const routeLength = item.length * progress;
  const tip = svgPointAtLength(item.path, routeLength);
  const directionPoint = svgPointAtLength(item.path, progress < .02
    ? Math.min(item.length, routeLength + 5)
    : Math.max(0, routeLength - 5));
  const deltaX = progress < .02 ? directionPoint.x - tip.x : tip.x - directionPoint.x;
  const deltaY = progress < .02 ? directionPoint.y - tip.y : tip.y - directionPoint.y;
  const heading = Math.atan2(deltaY, deltaX) * 180 / Math.PI + 90;
  state.journeyVehicle.setLatLng(map.layerPointToLatLng(L.point(tip.x, tip.y)));
  state.journeyVehicle.getElement()?.querySelector(".journey-vehicle-stage")
    ?.style.setProperty("--vehicle-heading", `${heading}deg`);
}

function setJourneyLanding() {
  const app = document.getElementById("app");
  app.classList.add("journey-landing");
  app.classList.remove("journey-started", "journey-tilted");
  delete app.dataset.journeyAnimation;
  state.journeyStarted = false;
  state.journeyAnimating = false;
  state.selectedRoute = null;
  state.activeDay = "all";
  removeJourneyVehicle();

  for (const day of state.days) {
    clearRouteDrawingStyles(day);
    styleDayRoute(day, { opacity: 0, weight: 4.5 });
    day.callout?.setOpacity(0);
  }
  map.setView(MONGOLIA_CENTER, 5, { animate: false });
}

function moveMapToDay(day, instant = false) {
  const bounds = day.layer.getBounds();
  if (!bounds.isValid()) return Promise.resolve();
  if (instant || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    map.fitBounds(bounds, { padding: [90, 90], maxZoom: 8, animate: false });
    return Promise.resolve();
  }

  return new Promise(resolve => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      map.off("moveend", finish);
      resolve();
    };
    map.once("moveend", finish);
    map.flyToBounds(bounds, { padding: [90, 90], maxZoom: 8, duration: 1.35 });
    window.setTimeout(finish, 1_800);
  });
}

function animateRoutePath(item, duration, onProgress) {
  return new Promise(resolve => {
    const startedAt = performance.now();
    const drawFrame = now => {
      const elapsed = Math.min(1, (now - startedAt) / duration);
      const progress = -(Math.cos(Math.PI * elapsed) - 1) / 2;
      item.path.style.strokeDashoffset = `${item.length * (1 - progress)}`;
      onProgress(progress);
      if (elapsed < 1) requestAnimationFrame(drawFrame);
      else resolve();
    };
    requestAnimationFrame(drawFrame);
  });
}

async function startJourney({ instant = false } = {}) {
  if (state.journeyStarted || state.journeyAnimating || !state.days.length) return;
  state.journeyStarted = true;
  state.journeyAnimating = true;
  const app = document.getElementById("app");
  app.classList.add("journey-started", "journey-tilted");
  const firstDay = state.days[0];

  try {
    await moveMapToDay(firstDay, instant);
    map.invalidateSize(false);

    const paths = firstDay.layer.getLayers().map(layer => {
      const path = layer._path;
      if (!path) return null;
      const length = Math.max(1, path.getTotalLength());
      path.style.strokeDasharray = `${length} ${length}`;
      path.style.strokeDashoffset = `${length}`;
      return { layer, path, length };
    }).filter(Boolean);

    styleDayRoute(firstDay, { opacity: 1, weight: 5 });
    createJourneyVehicle();
    const totalLength = paths.reduce((total, item) => total + item.length, 0) || 1;
    for (const item of paths) {
      placeJourneyVehicle(item, 0);
      const duration = instant ? 0 : Math.max(720, DAY_ONE_DRAW_DURATION * item.length / totalLength);
      if (duration) await animateRoutePath(item, duration, progress => placeJourneyVehicle(item, progress));
      else placeJourneyVehicle(item, 1);
      item.path.style.strokeDasharray = "";
      item.path.style.strokeDashoffset = "";
    }

    firstDay.callout?.setOpacity(1);
    state.activeDay = firstDay.dayKey;
    app.dataset.journeyAnimation = "complete";
  } finally {
    state.journeyAnimating = false;
  }
}

function showFullJournal() {
  const app = document.getElementById("app");
  app.classList.remove("journey-landing", "journey-started", "journey-tilted");
  delete app.dataset.journeyAnimation;
  state.journeyStarted = false;
  state.journeyAnimating = false;
  state.selectedRoute = null;
  state.activeDay = "all";
  removeJourneyVehicle();
  state.days.forEach(clearRouteDrawingStyles);
  refreshRouteStyles();
}

function renderDayRail() {
  els["day-list"].innerHTML = state.days.map(day => `
    <button class="day-button" type="button" data-day="${day.key}" aria-label="Show ${formatDay(day.key)}">
      <i style="background:${day.color}"></i>${day.key}
    </button>
  `).join("");
  document.querySelectorAll("[data-day]").forEach(button => {
    button.addEventListener("click", () => selectDay(button.dataset.day));
  });
}

function selectDay(dayKey) {
  state.activeDay = dayKey;
  document.querySelectorAll("[data-day]").forEach(button => button.classList.toggle("active", button.dataset.day === dayKey));
  refreshRouteStyles();
  const days = dayKey === "all" ? state.days : state.days.filter(day => day.dayKey === dayKey);
  const bounds = L.featureGroup(days.map(day => day.layer)).getBounds();
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [70, 70], maxZoom: dayKey === "all" ? 7 : 10 });
  els["intro-card"].classList.add("hidden");
  if (dayKey === "all") {
    if (state.selectedRoute) closePanel();
  } else {
    selectRoute(state.days.find(day => day.key === dayKey));
  }
}

function highlightSelected(day) {
  refreshRouteStyles();
}

function metric(label, value) {
  return `<div class="metric"><b>${value}</b><small>${label}</small></div>`;
}

async function selectRoute(routeOrDay) {
  const day = routeOrDay.routes ? routeOrDay : state.days.find(item => item.key === routeOrDay.dayKey);
  if (!day) return;
  state.selectedRoute = day;
  state.activeDay = day.dayKey;
  state.page = 1;
  highlightSelected(day);
  document.querySelectorAll("[data-day]").forEach(button => button.classList.toggle("active", button.dataset.day === day.dayKey));
  els["intro-card"].classList.add("hidden");
  els["panel-color"].style.background = day.color;
  const dayIndex = state.days.findIndex(item => item.key === day.dayKey) + 1;
  els["panel-eyebrow"].textContent = `Day ${dayIndex} · Full day`;
  els["panel-title"].textContent = formatDay(day.dayKey);
  const recordings = `${day.recordedCount} ${day.recordedCount === 1 ? "recording" : "recordings"}`;
  const connectors = day.connectorCount ? ` + ${day.connectorCount} connected gap${day.connectorCount === 1 ? "" : "s"}` : "";
  const times = day.stats.start ? ` · ${formatTime(day.stats.start)}–${formatTime(day.stats.end)} UTC` : "";
  els["panel-subtitle"].textContent = `${recordings}${connectors}${times}`;
  els["metric-grid"].innerHTML = [
    metric("Daily distance", `${formatNumber(day.stats.distance, 1)} km`),
    metric("Recorded time", formatDuration(day.stats.durationMs)),
    metric("Elevation gain", `${formatNumber(day.stats.ascent)} m`),
    metric("Highest point", `${formatNumber(day.stats.maxElevation)} m`),
    metric("Average speed", day.stats.speed ? `${formatNumber(day.stats.speed, 1)} km/h` : "—"),
    metric("Track points", formatNumber(day.stats.pointCount))
  ].join("");
  const savedNote = await loadNote(day.baseName);
  els["route-note"].textContent = savedNote || tripContent.notes[day.dayKey] || "No field notes have been added for this day yet.";
  els["route-note-input"].value = els["route-note"].textContent;
  document.querySelector(".story-section").classList.remove("editing");
  els["detail-panel"].classList.add("open");
  els["detail-panel"].setAttribute("aria-hidden", "false");
  await renderMedia(day.baseName);
}

function closePanel() {
  els["detail-panel"].classList.remove("open");
  els["detail-panel"].setAttribute("aria-hidden", "true");
  state.selectedRoute = null;
  state.activeDay = "all";
  document.querySelectorAll("[data-day]").forEach(button => button.classList.toggle("active", button.dataset.day === "all"));
  refreshRouteStyles();
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => els.toast.classList.remove("show"), 2400);
}

async function detectStorageBackend() {
  try {
    const response = await fetch("/api/config", { headers: { accept: "application/json" } });
    const contentType = response.headers.get("content-type") || "";
    if (!response.ok || !contentType.includes("application/json")) return;
    const config = await response.json();
    state.backend = {
      cloudStorage: Boolean(config.cloudStorage),
      editorProtected: Boolean(config.editorProtected),
      uploadLimitMb: Number(config.uploadLimitMb) || 95
    };
  } catch {
    state.backend.cloudStorage = false;
  }
  els["upload-note"].textContent = state.backend.cloudStorage
    ? "Shared with everyone who can view this journey"
    : "Saved privately in this browser for now";
}

function editorKey() {
  if (!state.backend.cloudStorage) return "";
  let key = sessionStorage.getItem("mongolia-editor-key") || "";
  if (!key) {
    key = window.prompt("Enter the private editor key to publish this change:")?.trim() || "";
    if (key) sessionStorage.setItem("mongolia-editor-key", key);
  }
  if (!key) throw new Error("An editor key is required to publish changes.");
  return key;
}

async function cloudRequest(url, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("authorization", `Bearer ${editorKey()}`);
  const response = await fetch(url, { ...options, headers });
  let result = null;
  try { result = await response.json(); } catch { /* The error response may not be JSON. */ }
  if (response.status === 401) sessionStorage.removeItem("mongolia-editor-key");
  if (!response.ok) throw new Error(result?.error || `The server returned ${response.status}.`);
  return result;
}

async function loadNote(routeKey) {
  if (!state.backend.cloudStorage) return localStorage.getItem(`mongolia-note:${routeKey}`);
  try {
    const response = await fetch(`/api/note?route=${encodeURIComponent(routeKey)}`);
    if (!response.ok) return null;
    return (await response.json()).note;
  } catch {
    return null;
  }
}

async function saveNote(routeKey, note) {
  if (!state.backend.cloudStorage) {
    localStorage.setItem(`mongolia-note:${routeKey}`, note);
    return;
  }
  await cloudRequest(`/api/note?route=${encodeURIComponent(routeKey)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ note })
  });
}

function openMediaDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("mongolia-trip-media", 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("media", { keyPath: "id" });
      store.createIndex("routeKey", "routeKey");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function mediaRecords(routeKey) {
  if (state.backend.cloudStorage) {
    const response = await fetch(`/api/media?route=${encodeURIComponent(routeKey)}`);
    if (!response.ok) throw new Error("Shared media could not be loaded.");
    return (await response.json()).items || [];
  }
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("media", "readonly").objectStore("media").index("routeKey").getAll(routeKey);
    request.onsuccess = () => resolve(request.result.sort((a, b) => a.createdAt - b.createdAt));
    request.onerror = () => reject(request.error);
  });
}

async function saveMedia(routeKey, files) {
  if (state.backend.cloudStorage) {
    for (const file of files) {
      if (file.size > state.backend.uploadLimitMb * 1024 * 1024) {
        throw new Error(`${file.name} is larger than the ${state.backend.uploadLimitMb} MB upload limit.`);
      }
      await cloudRequest(`/api/media?route=${encodeURIComponent(routeKey)}&name=${encodeURIComponent(file.name)}`, {
        method: "PUT",
        headers: { "content-type": file.type },
        body: file
      });
    }
    return;
  }
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("media", "readwrite");
    const store = transaction.objectStore("media");
    for (const file of files) {
      store.put({
        id: `${routeKey}:${Date.now()}:${crypto.randomUUID()}`,
        routeKey,
        name: file.name,
        type: file.type,
        size: file.size,
        blob: file,
        createdAt: Date.now()
      });
    }
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

async function removeMedia(id, routeKey) {
  if (state.backend.cloudStorage) {
    await cloudRequest(`/api/media?route=${encodeURIComponent(routeKey)}&id=${encodeURIComponent(id)}`, { method: "DELETE" });
    return;
  }
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("media", "readwrite").objectStore("media").delete(id);
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
  });
}

function clearObjectUrls() {
  state.objectUrls.forEach(url => URL.revokeObjectURL(url));
  state.objectUrls = [];
}

async function renderMedia(routeKey) {
  clearObjectUrls();
  const day = state.days.find(item => item.baseName === routeKey);
  const records = [...(day?.builtInMedia || []), ...await mediaRecords(routeKey)];
  if (!records.length) {
    els["media-grid"].innerHTML = '<div class="media-empty">No photographs here yet.<br />Add images or a short film from this day.</div>';
    return;
  }
  els["media-grid"].innerHTML = "";
  for (const record of records) {
    const url = record.url || URL.createObjectURL(record.blob);
    if (!record.url) state.objectUrls.push(url);
    const item = document.createElement("div");
    item.className = "media-item";
    item.title = record.name;
    item.innerHTML = record.type.startsWith("video/")
      ? `<video src="${url}" preload="metadata" muted></video><span class="video-badge">▶</span>`
      : `<img src="${url}" alt="${escapeHtml(record.name)}" />`;
    if (!record.builtIn) {
      const remove = document.createElement("button");
      remove.className = "remove-media";
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${record.name}`);
      remove.textContent = "×";
      remove.addEventListener("click", async event => {
        event.stopPropagation();
        await removeMedia(record.id, routeKey);
        await renderMedia(routeKey);
        showToast("Media removed");
      });
      item.appendChild(remove);
    }
    item.addEventListener("click", () => window.open(url, "_blank", "noopener"));
    els["media-grid"].appendChild(item);
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);
}

function openDataModal() {
  const day = state.selectedRoute;
  if (!day) return;
  els["data-modal-title"].textContent = `${formatDay(day.dayKey)} · complete day`;
  els["download-gpx-list"].innerHTML = day.routes.map(route => `
    <a class="secondary-button" href="${route.url}" download="${escapeHtml(route.fileName)}">Download ${escapeHtml(route.baseName)}</a>
  `).join("");
  const metadataPills = day.routes.flatMap(route => Object.entries(route.metadata)
    .filter(([, value]) => value && value !== "—")
    .map(([key, value]) => `<span class="data-pill"><b>${escapeHtml(route.baseName)} · ${escapeHtml(key.replaceAll("_", " "))}:</b> ${escapeHtml(value)}</span>`));
  els["data-summary"].innerHTML = [
    `<span class="data-pill"><b>daily distance:</b> ${formatNumber(day.stats.distance, 2)} km</span>`,
    `<span class="data-pill"><b>source files:</b> ${day.routes.length}</span>`,
    `<span class="data-pill"><b>points:</b> ${formatNumber(day.points.length)}</span>`,
    `<span class="data-pill"><b>segments:</b> ${day.stats.segmentCount}</span>`,
    ...metadataPills
  ].join("");
  els["table-caption"].textContent = `Every point from all ${day.routes.length} GPX files for this day, with its source recording. Showing ${PAGE_SIZE} rows per page.`;
  state.page = 1;
  renderPointTable();
  els["modal-backdrop"].hidden = false;
  els["data-modal"].hidden = false;
}

function dataColumns(points) {
  const preferred = ["recording", "route_type", "segment", "point", "latitude", "longitude", "ele", "time", "hr"];
  const found = new Set(points.flatMap(point => Object.keys(point)));
  return [...preferred.filter(key => found.has(key)), ...[...found].filter(key => !preferred.includes(key))];
}

function displayCell(key, value) {
  if (value === undefined || value === null || value === "") return "—";
  if ((key === "latitude" || key === "longitude") && Number.isFinite(value)) return value.toFixed(6);
  if (key === "ele" && Number.isFinite(Number(value))) return Number(value).toFixed(1);
  return String(value);
}

function renderPointTable() {
  const route = state.selectedRoute;
  if (!route) return;
  const columns = dataColumns(route.points);
  const start = (state.page - 1) * PAGE_SIZE;
  const pagePoints = route.points.slice(start, start + PAGE_SIZE);
  els["data-table-head"].innerHTML = `<tr>${columns.map(column => `<th>${escapeHtml(column)}</th>`).join("")}</tr>`;
  els["data-table-body"].innerHTML = pagePoints.map(point => `<tr>${columns.map(column => `<td>${escapeHtml(displayCell(column, point[column]))}</td>`).join("")}</tr>`).join("");
  renderPagination(Math.ceil(route.points.length / PAGE_SIZE));
}

function renderPagination(pageCount) {
  const current = state.page;
  const candidates = [...new Set([1, Math.max(1, current - 1), current, Math.min(pageCount, current + 1), pageCount])].sort((a, b) => a - b);
  const parts = [];
  let previous = 0;
  for (const page of candidates) {
    if (page - previous > 1) parts.push("<span>…</span>");
    parts.push(`<button type="button" data-page="${page}" class="${page === current ? "active" : ""}">${page}</button>`);
    previous = page;
  }
  els.pagination.innerHTML = parts.join("");
  els.pagination.querySelectorAll("button").forEach(button => button.addEventListener("click", () => {
    state.page = Number(button.dataset.page);
    renderPointTable();
    document.querySelector(".data-table-wrap").scrollTop = 0;
  }));
}

function closeModal() {
  els["data-modal"].hidden = true;
  els["about-modal"].hidden = true;
  els["modal-backdrop"].hidden = true;
}

function wireEvents() {
  els["start-travel"].addEventListener("click", () => startJourney());
  els["explore-button"].addEventListener("click", () => selectDay("all"));
  els["reset-map"].addEventListener("click", () => selectDay("all"));
  document.querySelector(".brand").addEventListener("click", event => {
    event.preventDefault();
    closePanel();
    selectDay("all");
    els["intro-card"].classList.remove("hidden");
  });
  els["panel-close"].addEventListener("click", closePanel);
  els["edit-note-button"].addEventListener("click", () => document.querySelector(".story-section").classList.add("editing"));
  els["cancel-note"].addEventListener("click", () => document.querySelector(".story-section").classList.remove("editing"));
  els["save-note"].addEventListener("click", async () => {
    if (!state.selectedRoute) return;
    const note = els["route-note-input"].value.trim();
    try {
      await saveNote(state.selectedRoute.baseName, note);
      els["route-note"].textContent = note || "No field notes have been added for this day yet.";
      document.querySelector(".story-section").classList.remove("editing");
      showToast(state.backend.cloudStorage ? "Field note published" : "Field note saved in this browser");
    } catch (error) {
      console.error(error);
      showToast(error.message);
    }
  });
  els["media-upload"].addEventListener("change", async event => {
    if (!state.selectedRoute || !event.target.files.length) return;
    const files = [...event.target.files].filter(file => file.type.startsWith("image/") || file.type.startsWith("video/"));
    try {
      await saveMedia(state.selectedRoute.baseName, files);
      await renderMedia(state.selectedRoute.baseName);
      showToast(`${files.length} ${files.length === 1 ? "item" : "items"} added`);
    } catch (error) {
      console.error(error);
      showToast(error.message || "The selected media could not be stored");
    }
    event.target.value = "";
  });
  els["see-more-button"].addEventListener("click", openDataModal);
  els["modal-close"].addEventListener("click", closeModal);
  els["modal-backdrop"].addEventListener("click", closeModal);
  els["about-button"].addEventListener("click", () => {
    els["modal-backdrop"].hidden = false;
    els["about-modal"].hidden = false;
  });
  els["about-close"].addEventListener("click", closeModal);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      if (!els["modal-backdrop"].hidden) closeModal();
      else closePanel();
    }
  });
}

async function initialise() {
  wireEvents();
  await detectStorageBackend();
  const infos = Object.entries(gpxAssets)
    .map(([path, url]) => fileInfo(path, url))
    .filter(Boolean)
    .sort((a, b) => daySortValue(a.dayKey) - daySortValue(b.dayKey) || a.part - b.part || Number(a.isConnector) - Number(b.isConnector));

  const dayKeys = [...new Set(infos.map(info => info.dayKey))];
  const builtInMedia = assignBuiltInMedia(dayKeys);
  state.days = dayKeys.map((key, index) => ({ key, color: DAY_COLORS[index % DAY_COLORS.length] }));
  const colorByDay = Object.fromEntries(state.days.map(day => [day.key, day.color]));
  const parsed = await Promise.all(infos.map(async info => {
    const response = await fetch(info.url);
    if (!response.ok) throw new Error(`Could not load ${info.fileName}`);
    const route = parseGpx(await response.text(), info);
    route.color = colorByDay[route.dayKey];
    route.stats = routeStats(route);
    return route;
  }));
  state.routes = parsed;
  state.days = state.days.map(day => aggregateDay(
    day,
    state.routes.filter(route => route.dayKey === day.key),
    builtInMedia[day.key] || []
  ));
  prepareDisplaySegments();
  state.days.forEach(createDayRouteLayer);
  map.on("zoomend", refreshSharedCorridorGeometry);
  createDayCallouts();
  state.fullBounds = L.featureGroup(state.days.map(day => day.layer)).getBounds();
  renderDayRail();

  const totalDistance = state.routes.reduce((sum, route) => sum + route.stats.distance, 0);
  const totalPoints = state.routes.reduce((sum, route) => sum + route.stats.pointCount, 0);
  els["trip-distance"].textContent = formatNumber(totalDistance);
  els["trip-days"].textContent = state.days.length;
  els["trip-day-word"].textContent = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][state.days.length] || state.days.length;
  els["trip-points"].textContent = formatNumber(totalPoints);
  setJourneyLanding();
  if (import.meta.env.DEV) window.__tripJournal = { map, state, selectRoute, selectDay, startJourney, showFullJournal };
  setTimeout(() => els["loading-screen"].classList.add("done"), 350);
}

initialise().catch(error => {
  console.error(error);
  els["loading-screen"].innerHTML = `<span class="loading-mark">!</span><p>${escapeHtml(error.message)}</p>`;
});
