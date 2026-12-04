import type { Configuration, PriceQuote, ProductDefinition } from '../types';
import { formatMoney } from '../pricing/pricingService';
import { fontFamily } from '../render/layerGeometry';

export interface PdfPanelImage {
  id: string;
  label: string;
  color: string;
  dataUrl: string;
  /** height / width of the image */
  ratio: number;
}

export interface ProductionPdfInput {
  product: ProductDefinition;
  config: Configuration;
  quote: PriceQuote;
  configurationId: string;
  views: { name: string; dataUrl: string }[];
  atlasDataUrl: string;
  panels: PdfPanelImage[];
}

/** Standard PDF fonts only cover WinAnsi; normalise a few common characters. */
const pdfSafe = (s: string) =>
  s
    .replace(/[–—]/g, '-')
    .replace(/×/g, 'x')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/·/g, '-')
    .replace(/[^\x20-\x7E\n -ÿ]/g, '?');

const INK = '#1a1a1a';
const MUTED = '#6b6b6b';
const ACCENT = '#F0B041';

/**
 * Generates the production summary PDF. Structured so the same document can
 * later be uploaded and linked to the Shopify order through the
 * `_configuration_id` line item property.
 */
export async function generateProductionPdf(input: ProductionPdfInput): Promise<Blob> {
  const { jsPDF } = await import('jspdf'); // lazy: keeps the main bundle small
  const { product, config, quote } = input;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 14;
  const createdAt = new Date();
  const money = (n: number) => formatMoney(n, quote.currency);
  const optionLabel = (id: string) => {
    const opt = product.options.find((o) => o.id === id);
    return opt?.values.find((v) => v.id === config.options[id])?.label ?? config.options[id];
  };

  const header = (title: string) => {
    doc.setFillColor(INK);
    doc.rect(0, 0, W, 22, 'F');
    doc.setFillColor(ACCENT);
    doc.rect(0, 22, W, 1.2, 'F');
    doc.setTextColor('#ffffff');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(pdfSafe(title), M, 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`Config ID: ${input.configurationId}`, W - M, 10, { align: 'right' });
    doc.text(createdAt.toLocaleString('en-US'), W - M, 15.5, { align: 'right' });
    doc.setTextColor(INK);
  };
  const sectionTitle = (text: string, y: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(INK);
    doc.text(pdfSafe(text.toUpperCase()), M, y);
    doc.setDrawColor('#dddddd');
    doc.line(M, y + 1.8, W - M, y + 1.8);
    doc.setFont('helvetica', 'normal');
  };
  const row = (label: string, value: string, y: number, opts: { bold?: boolean; x2?: number } = {}) => {
    doc.setFontSize(9.5);
    doc.setTextColor(MUTED);
    doc.text(pdfSafe(label), M, y);
    doc.setTextColor(INK);
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
    doc.text(pdfSafe(value), opts.x2 ?? W - M, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');
  };

  /* ---------------- Page 1: overview ---------------- */
  header(`Production Summary - ${product.title}`);
  let y = 32;
  const [hero, ...others] = input.views;
  if (hero) {
    const hw = W - 2 * M;
    const hh = hw * 0.62;
    doc.addImage(hero.dataUrl, 'JPEG', M, y, hw, hh, undefined, 'FAST');
    y += hh + 3;
  }
  if (others.length) {
    const gap = 3;
    const tw = (W - 2 * M - gap * (others.length - 1)) / others.length;
    const th = tw * 0.78;
    others.forEach((v, i) => {
      const x = M + i * (tw + gap);
      doc.addImage(v.dataUrl, 'JPEG', x, y, tw, th, undefined, 'FAST');
      doc.setFontSize(8);
      doc.setTextColor(MUTED);
      doc.text(pdfSafe(v.name), x, y + th + 4);
    });
    y += th + 10;
  }

  sectionTitle('Order details', y);
  y += 8;
  const details: [string, string][] = [
    ['Product', product.title],
    ...product.options.map((o) => [o.label, optionLabel(o.id)] as [string, string]),
    ['Quantity', String(quote.quantity)],
    ['SKU', quote.sku ?? '-'],
    ['Shopify variant ID', quote.variantId ?? '-'],
  ];
  for (const [k, v] of details) {
    row(k, v, y);
    y += 5.6;
  }

  /* ---------------- Page 2: price + specification ---------------- */
  doc.addPage();
  header('Pricing & Specification');
  y = 34;
  sectionTitle('Price breakdown (per unit)', y);
  y += 8;
  for (const line of quote.lines) {
    row(line.label, money(line.amount), y);
    y += 5.6;
  }
  doc.setDrawColor('#e5e5e5');
  doc.line(M, y - 2, W - M, y - 2);
  row('Unit price', money(quote.unitPrice), y + 2, { bold: true });
  y += 7.6;
  row(`Quantity`, `x ${quote.quantity}`, y);
  y += 5.6;
  if (quote.discountAmount > 0) {
    row(`Volume discount (${quote.discountPercent}%)`, `-${money(quote.discountAmount)}`, y);
    y += 5.6;
  }
  row('Order total', money(quote.total), y + 1, { bold: true });
  y += 6;
  doc.setFontSize(7.5);
  doc.setTextColor(MUTED);
  doc.text(pdfSafe(`Quoted ${new Date(quote.quotedAt).toLocaleString('en-US')} via ${quote.source}`), M, y + 2);
  y += 12;

  sectionTitle('Panel specification', y);
  y += 8;
  const colX = [M, M + 46, M + 76];
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.text('Panel', colX[0], y);
  doc.text('Base colour', colX[1], y);
  doc.text('Artwork', colX[2], y);
  doc.setFont('helvetica', 'normal');
  y += 5;
  for (const section of product.sections) {
    const color = config.sections[section.id]?.color ?? product.defaultSectionColor;
    const layers = config.layers.filter((l) => l.sectionId === section.id);
    const desc = layers.length
      ? layers.map((l) =>
          l.type === 'text'
            ? `Text "${l.text.replace(/\n/g, ' ')}" - ${fontFamily(product, l.fontId)}${l.bold ? ' Bold' : ''}${l.italic ? ' Italic' : ''}, ${l.color.toUpperCase()}`
            : `Image "${config.assets[l.assetId]?.name ?? l.assetId}"`,
        )
      : ['Solid colour, no artwork'];
    const wrapped = desc.flatMap((d) => doc.splitTextToSize(pdfSafe(d), W - M - colX[2]) as string[]);
    if (y + wrapped.length * 4.2 > H - 20) {
      doc.addPage();
      header('Panel specification (cont.)');
      y = 34;
    }
    doc.setFontSize(8.5);
    doc.setTextColor(INK);
    doc.text(pdfSafe(section.label), colX[0], y);
    doc.setFillColor(color);
    doc.setDrawColor('#999999');
    doc.rect(colX[1], y - 3, 4, 4, 'FD');
    doc.text(color.toUpperCase(), colX[1] + 6, y);
    doc.setTextColor('#333333');
    doc.text(wrapped, colX[2], y);
    y += Math.max(6, wrapped.length * 4.2 + 1.8);
  }
  if (config.notes.trim()) {
    y += 3;
    sectionTitle('Customer notes', y);
    y += 7;
    doc.setFontSize(9);
    doc.text(doc.splitTextToSize(pdfSafe(config.notes), W - 2 * M) as string[], M, y);
  }

  /* ---------------- Page 3: print artwork ---------------- */
  doc.addPage();
  header('Print Artwork (per panel, upright)');
  y = 32;
  const cols = 2;
  const gap = 6;
  const cellW = (W - 2 * M - gap) / cols;
  let col = 0;
  let rowH = 0;
  for (const p of input.panels) {
    const imgW = cellW;
    const imgH = Math.min(imgW * p.ratio, 60);
    const drawW = imgH / p.ratio;
    if (y + imgH + 10 > H - 14) {
      doc.addPage();
      header('Print Artwork (cont.)');
      y = 32;
      col = 0;
      rowH = 0;
    }
    const x = M + col * (cellW + gap);
    doc.setFontSize(8.5);
    doc.setTextColor(INK);
    doc.setFont('helvetica', 'bold');
    doc.text(pdfSafe(p.label), x, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.addImage(p.dataUrl, 'PNG', x, y + 5, drawW, imgH, undefined, 'FAST');
    rowH = Math.max(rowH, imgH + 10);
    col++;
    if (col === cols) {
      col = 0;
      y += rowH;
      rowH = 0;
    }
  }

  doc.addPage();
  header('Full Print Layout (UV atlas)');
  const size = Math.min(W - 2 * M, H - 60);
  doc.addImage(input.atlasDataUrl, 'JPEG', (W - size) / 2, 34, size, size, undefined, 'FAST');
  doc.setFontSize(8);
  doc.setTextColor(MUTED);
  doc.text(
    pdfSafe('Texture-space layout used for the 3D preview. Production should use the per-panel artwork pages.'),
    M,
    34 + size + 6,
  );

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(MUTED);
    doc.text(pdfSafe(`${product.title} - Shopify line property _configuration_id=${input.configurationId}`), M, H - 8);
    doc.text(`Page ${i} / ${pages}`, W - M, H - 8, { align: 'right' });
  }
  return doc.output('blob');
}
