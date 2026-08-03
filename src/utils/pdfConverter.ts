import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer';
import { marked } from 'marked';

/**
 * Converts Markdown text into a formal academic HTML document layout (dokumen karya ilmiah).
 */
export function convertMarkdownToFormalAcademicHtml(markdown: string): {
  html: string;
  title: string;
} {
  let titleText = 'LAPORAN NOTULENSI & PROSIDING DOKUMENTASI';
  const lines = markdown.split(/\r?\n/);
  for (const line of lines) {
    if (line.trim().startsWith('# ')) {
      titleText = line.trim().substring(2).replace(/[\*\_]/g, '').trim();
      break;
    }
  }

  // Parse Markdown using marked
  let rawHtml = marked.parse(markdown) as string;

  // Remove top-level <h1> since it is presented in the formal document-header banner
  rawHtml = rawHtml.replace(/<h1[^>]*>[\s\S]*?<\/h1>/i, '');

  // Post-process HTML to attach academic document CSS classes
  let processedHtml = rawHtml
    .replace(/<h2>/g, '<h2 class="section-heading">')
    .replace(/<h3>/g, '<h3 class="subsection-heading">')
    .replace(/<h4>/g, '<h4 class="sub-subsection-heading">')
    .replace(/<table>/g, '<table class="academic-table">')
    .replace(/<ul>/g, '<ul class="academic-list">')
    .replace(/<ol>/g, '<ol class="academic-list">')
    .replace(/<p>/g, '<p class="academic-paragraph">')
    .replace(/<pre>/g, '<pre class="academic-codeblock">')
    .replace(/<hr\s*\/?>/g, '<hr class="academic-hr" />');

  // Format Abstract / Executive Summary boxes
  processedHtml = processedHtml.replace(
    /(<h2 class="section-heading"[^>]*>[\s\S]*?(?:ABSTRAK|EXECUTIVE SUMMARY)[\s\S]*?<\/h2>)\s*(<p class="academic-paragraph"[\s\S]*?<\/p>)/gi,
    '$1\n<div class="abstract-box">$2</div>'
  );

  const fullHtml = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <title>${titleText}</title>
  <style>
    @page {
      size: A4;
      margin: 25mm 25mm 25mm 25mm;
    }

    body {
      font-family: 'Times New Roman', Times, 'Liberation Serif', Georgia, serif;
      font-size: 12pt;
      line-height: 1.5;
      color: #111111;
      background-color: #ffffff;
      margin: 0;
      padding: 0;
      text-align: justify;
      text-justify: inter-word;
    }

    /* Document Header Area */
    .document-header {
      text-align: center;
      margin-bottom: 20px;
      padding-bottom: 12px;
      border-bottom: 1.5pt solid #000000;
    }

    .institution-tag {
      font-size: 9.5pt;
      font-weight: bold;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      color: #444444;
      margin-bottom: 6px;
    }

    .paper-title {
      font-size: 15pt;
      font-weight: bold;
      text-align: center;
      text-transform: uppercase;
      margin: 0 0 6px 0;
      line-height: 1.3;
      letter-spacing: 0.3px;
      color: #000000;
    }

    .doc-meta-bar {
      font-size: 9pt;
      color: #555555;
      font-style: italic;
      margin-top: 4px;
    }

    /* Headings */
    .section-heading {
      font-size: 13pt;
      font-weight: bold;
      text-transform: uppercase;
      margin-top: 18px;
      margin-bottom: 8px;
      border-bottom: 1px solid #222222;
      padding-bottom: 3px;
      page-break-after: avoid;
      break-after: avoid;
      color: #000000;
    }

    .subsection-heading {
      font-size: 12pt;
      font-weight: bold;
      margin-top: 14px;
      margin-bottom: 6px;
      page-break-after: avoid;
      break-after: avoid;
      color: #111111;
    }

    .sub-subsection-heading {
      font-size: 11pt;
      font-weight: bold;
      font-style: italic;
      margin-top: 10px;
      margin-bottom: 4px;
      page-break-after: avoid;
      break-after: avoid;
    }

    /* Body Paragraphs */
    .academic-paragraph {
      text-indent: 1cm;
      margin-top: 0;
      margin-bottom: 8px;
      line-height: 1.5;
    }

    /* Academic Abstract Box */
    .abstract-box {
      margin: 12px 0 16px 0;
      padding: 12px 16px;
      background-color: #fafafa;
      border: 1px solid #dddddd;
      border-left: 4px solid #111111;
      font-size: 11pt;
      line-height: 1.45;
      text-align: justify;
    }

    /* Academic Lists */
    .academic-list {
      margin-top: 2px;
      margin-bottom: 8px;
      padding-left: 20px;
    }

    .academic-list li {
      margin-bottom: 3px;
      line-height: 1.45;
      text-indent: 0;
    }

    /* Publication Grade Academic Table */
    .academic-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 14px;
      margin-bottom: 18px;
      font-size: 10.5pt;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    .academic-table th {
      border-top: 1.5pt solid #000000;
      border-bottom: 1.5pt solid #000000;
      padding: 6px 8px;
      text-align: left;
      font-weight: bold;
      background-color: #f4f4f4;
      text-transform: uppercase;
      font-size: 9.5pt;
      letter-spacing: 0.3px;
    }

    .academic-table td {
      border-bottom: 1pt solid #dddddd;
      padding: 6px 8px;
      text-align: left;
      vertical-align: top;
    }

    .academic-table tr:last-child td {
      border-bottom: 1.5pt solid #000000;
    }

    blockquote {
      font-style: italic;
      margin: 12px 0;
      padding: 8px 14px;
      background-color: #f8f8f8;
      border-left: 3px solid #444444;
      font-size: 11pt;
    }

    code {
      font-family: 'Courier New', Courier, monospace;
      font-size: 9.5pt;
      background-color: #f3f3f3;
      padding: 2px 5px;
      border-radius: 3px;
      color: #b01030;
    }

    .academic-codeblock {
      background-color: #f8f9fa;
      border: 1px solid #e1e4e8;
      border-radius: 4px;
      padding: 10px 14px;
      font-family: 'Courier New', Courier, monospace;
      font-size: 9.5pt;
      line-height: 1.4;
      overflow-x: auto;
      margin: 12px 0;
      page-break-inside: avoid;
    }

    .academic-codeblock code {
      background-color: transparent;
      padding: 0;
      color: #24292e;
    }

    .academic-hr {
      border: none;
      border-top: 1px solid #cccccc;
      margin: 18px 0;
    }

    strong {
      font-weight: bold;
      color: #000000;
    }

    em {
      font-style: italic;
    }
  </style>
</head>
<body>
  <div class="document-header">
    <div class="institution-tag">NOTULENSI & PROSIDING RESMI AKADEMIK</div>
    <h1 class="paper-title">${titleText}</h1>
    <div class="doc-meta-bar">Dokumen Resmi Prosiding dan Notulensi Hasil Sesi</div>
  </div>
  ${processedHtml}
</body>
</html>`;

  return { html: fullHtml, title: titleText };
}

/**
 * Converts Markdown content directly into a formal, neat PDF file using Puppeteer.
 */
export async function convertMarkdownToPdf(
  markdown: string,
  outputPath: string
): Promise<void> {
  const { html, title } = convertMarkdownToFormalAcademicHtml(markdown);

  let browser;
  try {
    browser = await puppeteer.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'domcontentloaded' });

    await page.pdf({
      path: outputPath,
      format: 'A4',
      margin: {
        top: '25mm',
        bottom: '25mm',
        left: '25mm',
        right: '25mm',
      },
      displayHeaderFooter: true,
      headerTemplate: `
        <div style="font-family: 'Times New Roman', Times, serif; font-size: 8pt; color: #555555; width: 100%; text-align: right; padding-right: 25mm; border-bottom: 0.5pt solid #cccccc; margin-bottom: 5mm; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
          <span>NOTULIC: ${title}</span>
        </div>
      `,
      footerTemplate: `
        <div style="font-family: 'Times New Roman', Times, serif; font-size: 8pt; color: #555555; width: 100%; text-align: center; border-top: 0.5pt solid #cccccc; padding-top: 2mm;">
          <span>Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></span>
        </div>
      `,
    });
  } catch (error: any) {
    console.warn('[PDF Export Warning]:', error.message || error);
    // Fallback: create HTML file if PDF rendering fails
    const htmlPath = outputPath.replace(/\.pdf$/i, '.html');
    fs.writeFileSync(htmlPath, html, 'utf-8');
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}
