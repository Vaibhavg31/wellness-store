import PDFDocument from 'pdfkit';
import { SettingsRepository } from '../repositories/settingsRepository.js';

/**
 * Table export (CSV + PDF). Mirrors backend/lib/ExportHelper.php's intent,
 * a simple bordered table, landscape, paginated for wide exports, built
 * with pdfkit's drawing primitives instead of porting dompdf+HTML/CSS (a
 * headless-browser-sized dependency for one admin export feature).
 *
 * Also fixes a stale leftover: the PHP version's PDF footer literally says
 * "Krivéa Studio" (the brand this project was before the wellness/Chikit
 * rebrands), this version uses the real brand name from site settings.
 */
export async function exportTablePdf(res, filename, title, headers, rows) {
    let brand = 'Chikit';
    try {
        const settings = await new SettingsRepository().get();
        brand = settings.brandName || brand;
    } catch {
        // keep default
    }

    const landscape = true;
    const doc = new PDFDocument({ size: headers.length > 15 ? 'A3' : 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 24 });

    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    doc.pipe(res);

    const fontSize = headers.length > 18 ? 6 : headers.length > 12 ? 7 : headers.length > 8 ? 8 : 9;
    doc.fontSize(14).text(title, { continued: false });
    doc.fontSize(8).fillColor('#666').text(`Generated ${new Date().toLocaleString('en-GB')} · ${brand}`);
    doc.moveDown(0.5);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const colWidth = pageWidth / headers.length;
    const rowHeight = fontSize + 10;

    function drawRow(cells, y, isHeader) {
        doc.fontSize(fontSize);
        let x = doc.page.margins.left;
        for (const cell of cells) {
            doc.rect(x, y, colWidth, rowHeight).stroke('#cccccc');
            if (isHeader) doc.rect(x, y, colWidth, rowHeight).fill('#f3f3f3').fillColor('#000').stroke('#cccccc');
            doc.fillColor('#222').text(String(cell ?? ''), x + 3, y + 4, { width: colWidth - 6, height: rowHeight - 6, ellipsis: true });
            x += colWidth;
        }
    }

    let y = doc.y;
    drawRow(headers, y, true);
    y += rowHeight;

    for (const row of rows) {
        if (y + rowHeight > doc.page.height - doc.page.margins.bottom) {
            doc.addPage({ size: headers.length > 15 ? 'A3' : 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 24 });
            y = doc.page.margins.top;
            drawRow(headers, y, true);
            y += rowHeight;
        }
        drawRow(row, y, false);
        y += rowHeight;
    }

    doc.end();
}

/** A report cell as printed on paper: rupees with two decimals (no symbol, the standard PDF font has none), percent with a sign, blanks as a dash. */
export function reportCell(value, kind) {
    if (value === null || value === undefined || value === '') return kind === 'text' ? '' : '-';
    if (kind === 'money') return Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (kind === 'percent') return `${value}%`;
    if (kind === 'int') return Number(value).toLocaleString('en-IN');
    return String(value);
}

/**
 * A whole report (lib/reportBuilders.js) as one PDF: a title, the headline figures, then each section as its own table.
 * Wide tables get a bigger sheet; text columns get more room than number columns.
 */
export async function exportReportPdf(res, filename, report) {
    let brand = 'Chikit';
    try {
        brand = (await new SettingsRepository().get()).brandName || brand;
    } catch {
        // keep default
    }
    const widest = Math.max(...report.sections.map((s) => s.columns.length));
    const size = widest > 10 ? 'A3' : 'A4';
    const doc = new PDFDocument({ size, layout: 'landscape', margin: 28 });
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    doc.pipe(res);

    const left = doc.page.margins.left;
    const usable = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const bottom = () => doc.page.height - doc.page.margins.bottom;

    doc.fontSize(16).fillColor('#111').text(report.title);
    doc.fontSize(9).fillColor('#555').text(report.subtitle, { width: usable() });
    doc.fontSize(8).fillColor('#888').text(`Generated ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' })} (India time) · ${brand} · Amounts in rupees`);
    doc.moveDown(0.8);

    // headline figures, four to a row
    const per = 4;
    const cardW = (usable() - (per - 1) * 8) / per;
    report.cards.forEach((card, i) => {
        if (i % per === 0 && i > 0) doc.y += 50;
        const x = left + (i % per) * (cardW + 8);
        const y = doc.y;
        doc.rect(x, y, cardW, 42).stroke('#dddddd');
        doc.fontSize(7).fillColor('#666').text(card.label, x + 6, y + 5, { width: cardW - 12, height: 9, ellipsis: true });
        doc.fontSize(13).fillColor('#111').text(reportCell(card.value, card.kind), x + 6, y + 17, { width: cardW - 12, height: 16, ellipsis: true });
        doc.y = y;
    });
    doc.y += 56;

    for (const section of report.sections) {
        const cols = section.columns;
        if (cols.length === 0) continue;
        const weights = cols.map((c) => (c.kind === 'text' ? 2.2 : 1));
        const totalW = weights.reduce((a, b) => a + b, 0);
        const widths = weights.map((w) => (w / totalW) * usable());
        const fontSize = cols.length > 11 ? 6.5 : cols.length > 8 ? 7.5 : 8.5;
        const rowH = fontSize + 9;

        const drawRow = (cells, y, style) => {
            let x = left;
            cells.forEach((cell, i) => {
                if (style === 'head') doc.rect(x, y, widths[i], rowH).fillAndStroke('#f1f1f1', '#cccccc');
                else doc.rect(x, y, widths[i], rowH).stroke('#e2e2e2');
                doc.fontSize(fontSize).fillColor(style === 'head' ? '#111' : '#222');
                doc.text(style === 'head' ? String(cell) : reportCell(cell, cols[i].kind), x + 3, y + 4, {
                    width: widths[i] - 6, height: rowH - 5, ellipsis: true, align: style !== 'head' && cols[i].kind !== 'text' ? 'right' : 'left',
                });
                x += widths[i];
            });
        };

        if (doc.y + 70 > bottom()) doc.addPage();
        doc.fontSize(11).fillColor('#111').text(section.title, left, doc.y);
        if (section.note) doc.fontSize(7.5).fillColor('#777').text(section.note, left, doc.y, { width: usable() });
        doc.moveDown(0.3);
        let y = doc.y;
        drawRow(cols.map((c) => c.label), y, 'head');
        y += rowH;
        const rows = section.rows.length ? section.rows : [cols.map((_, i) => (i === 0 ? 'Nothing in these dates' : ''))];
        for (const row of rows) {
            if (y + rowH > bottom()) {
                doc.addPage();
                y = doc.page.margins.top;
                drawRow(cols.map((c) => c.label), y, 'head');
                y += rowH;
            }
            drawRow(row, y, 'row');
            y += rowH;
        }
        if (section.totals) {
            if (y + rowH > bottom()) { doc.addPage(); y = doc.page.margins.top; }
            drawRow(section.totals, y, 'row');
            y += rowH;
        }
        doc.y = y + 16;
        doc.x = left;
    }
    doc.end();
}
