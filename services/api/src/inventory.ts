/**
 * Pure Web-Standard digital inventory helpers:
 *   - RFC-4180 aware CSV bulk import parser (zero dependencies)
 *   - Manual line-based code parser
 *   - Duplicate preview normalization matching HMAC fingerprint rules
 *   - Formula-injection safe CSV cell escaping for exports
 */

export interface InvalidImportRow {
  line: number;
  reason: string;
}

export interface ParsedCodeImport {
  codes: string[];
  invalidRows: InvalidImportRow[];
  totalNonEmptyRows: number;
  inBatchDuplicates: number;
  headerSkipped: boolean;
}

const MAX_IMPORT_ROWS = 500;
const MIN_CODE_LENGTH = 4;
const MAX_CODE_LENGTH = 256;
const KNOWN_CODE_HEADERS = new Set([
  'code',
  'codes',
  'key',
  'keys',
  'serial',
  'pin',
  'voucher',
  'digital_code',
  'license',
  'license_key',
  'token',
]);

export function normalizeCodeForComparison(raw: string): string {
  return raw.trim().replace(/\s+/g, '').toUpperCase();
}

/** Parses a single CSV line handling double-quoted values and escaped quotes (""). */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

export function parseCodeLines(rawText: string, maxRows = MAX_IMPORT_ROWS): ParsedCodeImport {
  const lines = rawText.split(/\r?\n/);
  const codes: string[] = [];
  const invalidRows: InvalidImportRow[] = [];
  const seen = new Set<string>();
  let totalNonEmptyRows = 0;
  let inBatchDuplicates = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    totalNonEmptyRows += 1;

    if (codes.length >= maxRows) {
      invalidRows.push({
        line: i + 1,
        reason: `Batch limit exceeded (max ${maxRows} codes per import)`,
      });
      continue;
    }

    if (trimmed.length < MIN_CODE_LENGTH || trimmed.length > MAX_CODE_LENGTH) {
      invalidRows.push({
        line: i + 1,
        reason: `Code length must be between ${MIN_CODE_LENGTH} and ${MAX_CODE_LENGTH} characters`,
      });
      continue;
    }

    const normalized = normalizeCodeForComparison(trimmed);
    if (seen.has(normalized)) {
      inBatchDuplicates += 1;
    } else {
      seen.add(normalized);
    }
    codes.push(trimmed);
  }

  return {
    codes,
    invalidRows,
    totalNonEmptyRows,
    inBatchDuplicates,
    headerSkipped: false,
  };
}

export function parseCodeCsv(csvText: string, maxRows = MAX_IMPORT_ROWS): ParsedCodeImport {
  const cleanedText = csvText.replace(/^\uFEFF/, '');
  const lines = cleanedText.split(/\r?\n/);
  const codes: string[] = [];
  const invalidRows: InvalidImportRow[] = [];
  const seen = new Set<string>();

  let codeColumnIndex = 0;
  let headerSkipped = false;
  let headerChecked = false;
  let totalNonEmptyRows = 0;
  let inBatchDuplicates = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    if (!rawLine.trim()) continue;

    const cells = parseCsvLine(rawLine).map((c) => c.trim());

    if (!headerChecked) {
      headerChecked = true;
      const detectedIndex = cells.findIndex((c) => KNOWN_CODE_HEADERS.has(c.toLowerCase()));
      if (detectedIndex !== -1) {
        codeColumnIndex = detectedIndex;
        headerSkipped = true;
        continue;
      }
    }

    totalNonEmptyRows += 1;
    if (codes.length >= maxRows) {
      invalidRows.push({
        line: i + 1,
        reason: `Batch limit exceeded (max ${maxRows} codes per import)`,
      });
      continue;
    }

    const candidate = (cells[codeColumnIndex] ?? '').trim();
    if (!candidate) {
      invalidRows.push({ line: i + 1, reason: 'Missing digital code value in CSV row' });
      continue;
    }
    if (candidate.length < MIN_CODE_LENGTH || candidate.length > MAX_CODE_LENGTH) {
      invalidRows.push({
        line: i + 1,
        reason: `Code length must be between ${MIN_CODE_LENGTH} and ${MAX_CODE_LENGTH} characters`,
      });
      continue;
    }

    const normalized = normalizeCodeForComparison(candidate);
    if (seen.has(normalized)) {
      inBatchDuplicates += 1;
    } else {
      seen.add(normalized);
    }
    codes.push(candidate);
  }

  return {
    codes,
    invalidRows,
    totalNonEmptyRows,
    inBatchDuplicates,
    headerSkipped,
  };
}

/**
 * Neutralizes CSV formula injection (CWE-1236) when exporting reports.
 */
export function buildInventoryCsvSafeCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}
