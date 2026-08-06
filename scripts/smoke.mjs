import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

await mkdir("artifacts", { recursive: true });
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true
});

const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
const page = await context.newPage();
const errors = [];
page.on("console", message => {
  const text = message.text();
  const expectedResourceFailure = text.startsWith("Failed to load resource:");
  if (message.type() === "error" && !expectedResourceFailure) errors.push(text);
});
page.on("pageerror", error => errors.push(error.message));

await page.goto("http://127.0.0.1:5173", { waitUntil: "domcontentloaded", timeout: 30_000 });
try {
  await page.waitForFunction(() => window.__tripJournal?.state?.routes?.length === 13, null, { timeout: 30_000 });
} catch (error) {
  throw new Error(`${error.message}\nBrowser errors:\n${errors.join("\n")}`);
}
await page.locator("#loading-screen.done").waitFor({ timeout: 30_000 });
await page.waitForTimeout(600);
await page.screenshot({ path: "artifacts/mvp-landing.png", fullPage: true });

const summary = await page.evaluate(() => ({
  routes: window.__tripJournal.state.routes.length,
  days: window.__tripJournal.state.days.length,
  points: window.__tripJournal.state.routes.reduce((total, route) => total + route.points.length, 0),
  distance: window.__tripJournal.state.routes.reduce((total, route) => total + route.stats.distance, 0),
  connectorCount: window.__tripJournal.state.routes.filter(route => route.isConnector).length,
  solidConnectors: window.__tripJournal.state.routes.filter(route => route.isConnector && !route.layer.options.dashArray).length,
  builtInPictures: window.__tripJournal.state.days.reduce((total, day) => total + day.builtInMedia.length, 0),
  minimumPicturesPerDay: Math.min(...window.__tripJournal.state.days.map(day => day.builtInMedia.length)),
  offlineBasemapLabels: document.querySelectorAll(".country-label").length
}));

if (summary.builtInPictures !== 40) throw new Error(`Expected 40 supplied pictures, received ${summary.builtInPictures}`);
if (summary.minimumPicturesPerDay < 5) throw new Error("At least one day has fewer than five supplied pictures");
if (summary.solidConnectors !== summary.connectorCount) throw new Error("At least one connector is still styled as a dashed line");
if (summary.offlineBasemapLabels < 5) throw new Error("The bundled offline basemap labels did not render");

await page.locator("#explore-button").click();
await page.evaluate(() => { window.__tripJournal.state.routes.find(route => route.dayKey === "12.07").layer.fire("click"); });
await page.locator("#detail-panel.open").waitFor();
const dailySelection = await page.evaluate(() => ({
  sourceFiles: window.__tripJournal.state.selectedRoute.routes.length,
  connectorFiles: window.__tripJournal.state.selectedRoute.connectorCount,
  panelDistance: document.querySelector("#metric-grid .metric b")?.textContent,
  expectedDistance: `${window.__tripJournal.state.selectedRoute.stats.distance.toLocaleString("en-GB", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km`
}));
if (dailySelection.sourceFiles !== 3 || dailySelection.connectorFiles !== 1) throw new Error("A split day was not selected as one combined day");
if (dailySelection.panelDistance !== dailySelection.expectedDistance) throw new Error("The panel does not show the combined daily distance");
await page.locator("#edit-note-button").click();
await page.locator("#route-note-input").fill("Smoke-test field note");
await page.locator("#save-note").click();
if ((await page.locator("#route-note").textContent()) !== "Smoke-test field note") throw new Error("Field note did not save");

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
await page.locator("#media-upload").setInputFiles({ name: "test-road.png", mimeType: "image/png", buffer: png });
await page.locator('.media-item img[alt="test-road.png"]').waitFor();

await page.locator("#see-more-button").click();
await page.locator("#data-modal:not([hidden])").waitFor();
const tableRows = await page.locator("#data-table-body tr").count();
if (tableRows !== 100) throw new Error(`Expected 100 point rows, received ${tableRows}`);
const downloadCount = await page.locator("#download-gpx-list a").count();
if (downloadCount !== 3) throw new Error(`Expected 3 GPX downloads for the selected day, received ${downloadCount}`);
await page.locator("#modal-close").click();
await page.screenshot({ path: "artifacts/mvp-desktop.png", fullPage: true });

await page.setViewportSize({ width: 390, height: 844 });
await page.locator("#panel-close").click();
await page.locator(".brand").click();
await page.waitForFunction(() => !document.getElementById("detail-panel").classList.contains("open"));
await page.waitForTimeout(2600);
await page.screenshot({ path: "artifacts/mvp-mobile.png", fullPage: true });

await browser.close();
if (errors.length) throw new Error(`Browser errors:\n${errors.join("\n")}`);
console.log(JSON.stringify({ ...summary, ...dailySelection, tableRows, downloadCount, screenshots: 3 }, null, 2));
