import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as XLSX from 'xlsx';
import { buildDebtSnowballWorkbook, enhanceDebtSnowballXlsxBytes } from '../src/utils/debtExcelWorkbook.ts';

const wb = buildDebtSnowballWorkbook(XLSX);
const rawBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true, cellStyles: true });

const outBytes = await enhanceDebtSnowballXlsxBytes(rawBuf, {
  inflateRaw: (d) => zlib.inflateRawSync(d),
  deflateRaw: (d) => zlib.deflateRawSync(d, { level: 9 })
});

const outPath = path.resolve('public/templates/02_US_Debt_Snowball.xlsx');
fs.writeFileSync(outPath, outBytes);
console.log(`Generated ${outPath}: ${outBytes.length} bytes (${(outBytes.length / (1024 * 1024)).toFixed(2)} MB)`);
