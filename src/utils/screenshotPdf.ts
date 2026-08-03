import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char));
}

/** Render detected slide/screen changes as one image per A4 PDF page. */
export async function createScreenshotPdf(imagePaths: string[], outputPath: string, title = "Screenshot Perubahan Slide"): Promise<void> {
  if (imagePaths.length === 0) throw new Error("Cannot create screenshot PDF without images.");
  const pages = imagePaths.map((imagePath, index) => {
    const data = fs.readFileSync(imagePath).toString("base64");
    const ext = path.extname(imagePath).toLowerCase() === ".png" ? "image/png" : "image/jpeg";
    return `<section><h1>${escapeHtml(title)}</h1><p>Perubahan visual ${index + 1}</p><img src="data:${ext};base64,${data}" /></section>`;
  }).join("\n");
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: Arial, sans-serif; margin: 0; color: #111; }
    section { break-after: page; page-break-after: always; }
    section:last-child { break-after: auto; page-break-after: auto; }
    h1 { font-size: 15pt; margin: 0 0 3mm; } p { margin: 0 0 6mm; color: #555; }
    img { display: block; width: 100%; height: calc(100vh - 35mm); object-fit: contain; }
  </style></head><body>${pages}</body></html>`;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  // This VPS disables unprivileged user namespaces; Chromium needs these flags in its isolated server environment.
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    await page.pdf({ path: outputPath, format: "A4", landscape: true, printBackground: true });
  } finally {
    await browser.close();
  }
}
