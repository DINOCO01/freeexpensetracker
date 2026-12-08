import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as XLSX from 'xlsx';
import { buildDebtSnowballWorkbook } from '../src/utils/debtExcelWorkbook.ts';

// Minimal zero-dependency ZIP reader/writer for injecting OOXML styles, freeze panes,
// data validation dropdowns, and conditional formatting into SheetJS .xlsx output.
function parseZip(buf) {
  const entries = [];
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error('Invalid ZIP: EOCD not found');
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const totalEntries = buf.readUInt16LE(eocd + 10);
  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) throw new Error('Invalid central directory header');
    const method = buf.readUInt16LE(pos + 10);
    const crc = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const rawData = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 8 ? zlib.inflateRawSync(rawData) : rawData;
    entries.push({ name, data, crc, uncompSize });
  }
  return entries;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const comp = zlib.deflateRawSync(e.data, { level: 9 });
    const crc = crc32(e.data);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    locals.push(local, comp);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);

    offset += local.length + comp.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

const wb = buildDebtSnowballWorkbook(XLSX);
const rawBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true, cellStyles: true });
const entries = parseZip(rawBuf);

// Enhance sheet XMLs with frozen headers, data validation dropdown, and conditional formatting
const patchSheet = (sheetFile, { freezeRow, dataValidationXml = '', condFmtXml = '' }) => {
  const ent = entries.find((e) => e.name === sheetFile);
  if (!ent) return;
  let xml = ent.data.toString('utf8');

  if (freezeRow > 0) {
    const paneXml = `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${freezeRow}" topLeftCell="A${freezeRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
    if (xml.includes('<sheetViews>')) {
      xml = xml.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, paneXml);
    } else {
      xml = xml.replace('<sheetData>', `${paneXml}<sheetData>`);
    }
  }

  const extraXml = `${dataValidationXml}${condFmtXml}`;
  if (extraXml) {
    if (xml.includes('<pageMargins')) {
      xml = xml.replace('<pageMargins', `${extraXml}<pageMargins`);
    } else {
      xml = xml.replace('</worksheet>', `${extraXml}</worksheet>`);
    }
  }
  ent.data = Buffer.from(xml, 'utf8');
};

// Sheet 1: Dashboard (freeze header row 12, conditional formatting on A3)
patchSheet('xl/worksheets/sheet1.xml', {
  freezeRow: 12,
  condFmtXml:
    '<conditionalFormatting sqref="A3"><cfRule type="containsText" dxfId="0" priority="1" operator="containsText" text="WARNING"><formula>NOT(ISERROR(SEARCH("WARNING",A3)))</formula></cfRule></conditionalFormatting>'
});

// Sheet 2: Debt Inputs (freeze row 7, Snowball/Avalanche dropdown on B4)
patchSheet('xl/worksheets/sheet2.xml', {
  freezeRow: 7,
  dataValidationXml:
    '<dataValidations count="1"><dataValidation type="list" allowBlank="0" showInputMessage="1" showErrorMessage="1" sqref="B4"><formula1>"Snowball,Avalanche"</formula1></dataValidation></dataValidations>'
});

// Sheet 3: Repayment Schedule (freeze row 4)
patchSheet('xl/worksheets/sheet3.xml', {
  freezeRow: 4
});

// Sheet 4: Strategy Comparison (freeze row 4, conditional formatting on B5:D5)
patchSheet('xl/worksheets/sheet4.xml', {
  freezeRow: 4,
  condFmtXml:
    '<conditionalFormatting sqref="B5:D5"><cfRule type="cellIs" dxfId="0" priority="1" operator="equal"><formula>"Negative Amortization"</formula></cfRule></conditionalFormatting>'
});

// Sheet 5: Instructions (freeze row 1)
patchSheet('xl/worksheets/sheet5.xml', {
  freezeRow: 1
});

// Add red alert dxf + bold/blue style definitions in xl/styles.xml
const stylesEnt = entries.find((e) => e.name === 'xl/styles.xml');
if (stylesEnt) {
  let sXml = stylesEnt.data.toString('utf8');
  if (sXml.includes('<dxfs count="0"/>')) {
    sXml = sXml.replace(
      '<dxfs count="0"/>',
      '<dxfs count="1"><dxf><font><b/><color rgb="FF991B1B"/></font><fill><patternFill patternType="solid"><bgColor rgb="FFFEE2E2"/></patternFill></fill></dxf></dxfs>'
    );
  }
  stylesEnt.data = Buffer.from(sXml, 'utf8');
}

const outBuf = buildZip(entries);
const outPath = path.resolve('public/templates/02_US_Debt_Snowball.xlsx');
fs.writeFileSync(outPath, outBuf);
console.log(`Generated ${outPath}: ${outBuf.length} bytes (${(outBuf.length / (1024 * 1024)).toFixed(2)} MB)`);
