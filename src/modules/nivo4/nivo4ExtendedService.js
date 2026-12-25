'use strict';

const ExcelJS = require('exceljs');
const iconv = require('iconv-lite');
const { queryRunner, dbManager, kronologijaService } = require('@ros/core');
const nivo4ModuleService = require('./nivo4ModuleService');

function toInt(val, def = 0) {
  if (val === undefined || val === null || val === '') return def;
  const n = parseInt(String(val).trim(), 10);
  return Number.isFinite(n) ? n : def;
}

function toNum(val, def = 0) {
  if (val === undefined || val === null || val === '') return def;
  const n = Number(String(val).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : def;
}

function parseDateSafe(val) {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return new Date(val.getFullYear(), val.getMonth(), val.getDate());
  }
  const s = String(val).trim();
  const slo = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
  if (slo) return new Date(Number(slo[3]), Number(slo[2]) - 1, Number(slo[1]));
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  return null;
}

function fmtSloDate(val) {
  const dt = parseDateSafe(val);
  if (!dt) return '';
  return `${String(dt.getDate()).padStart(2, '0')}.${String(dt.getMonth() + 1).padStart(2, '0')}.${dt.getFullYear()}`;
}

/**
 * Port FormIsciNivo4All.pas/.dfm — "Kje je artikel uporabljen (Where-Used)"
 * Preveri recepture (ARECEPT), cenike (CENIKVR + CENIKVR_VR), jedilne liste (JEDILNI_VR),
 * črtne kode (NIVO4BAR) in nabavne artikle (NIVO4A).
 */
async function findArticleWhereUsed(nivo4Id, { datumCeniki = null, datumJedilni = null, limit = 250 } = {}) {
  const id = toInt(nivo4Id, 0);
  if (id <= 0) {
    return {
      ok: false,
      error: 'Vnesite veljavno šifro artikla (NIVO4_ID).'
    };
  }

  const dialect = dbManager.getActiveDialect();
  const cap = (sql) => (typeof dialect.limitQuery === 'function' ? dialect.limitQuery(sql, limit) : sql);

  const article = await queryRunner
    .queryOne(
      `SELECT N.NIVO4_ID, N.NAZIV, N.NAZIV_ZA_RAC, N.NIVO1_ID, N.NIVO2_ID, N.NIVO3_ID,
              N.ENOTA_MERE_ID, COALESCE(EM.NAZIV, EM.ENOTA_NAZIV, '') AS EM_NAZIV,
              N.TARIFA_ID, COALESCE(T.DAVEK_PROC, 0) AS DAVEK_PROC,
              N.SIFRA_RECEPTURE, N.V_UPORABI, N.BAR_CODE, N.PLU_CODE,
              COALESCE(N1.NAZIV, '') AS NIVO1_NAZIV,
              COALESCE(N2.NAZIV, '') AS NIVO2_NAZIV,
              COALESCE(N3.NAZIV, '') AS NIVO3_NAZIV
       FROM NIVO4 N
       LEFT JOIN EMEREDAT EM ON EM.EMERE_ID = N.ENOTA_MERE_ID
       LEFT JOIN TARIFA T ON T.TARIFA_ID = N.TARIFA_ID
       LEFT JOIN NIVO1 N1 ON N1.NIVO1_ID = N.NIVO1_ID
       LEFT JOIN NIVO2 N2 ON N2.NIVO2_ID = N.NIVO2_ID
       LEFT JOIN NIVO3 N3 ON N3.NIVO3_ID = N.NIVO3_ID
       WHERE N.NIVO4_ID = :id`,
      { id },
      { db: 'GASTRO' }
    )
    .catch(() => null);

  if (!article) {
    return { ok: false, error: `Artikel NIVO4 [${id}] ne obstaja.` };
  }

  const dtCen = parseDateSafe(datumCeniki);
  const dtJed = parseDateSafe(datumJedilni);

  const cenBinds = dtCen ? { id, dtCen } : { id };
  const cenWhere = dtCen ? ' AND G.DATUM >= :dtCen' : '';

  const jedBinds = dtJed ? { id, dtJed } : { id };
  const jedWhere = dtJed ? ' AND G.DATUM >= :dtJed' : '';

  const [recepture, ceniki, paketi, jedilni, barCodes, nivo4a] = await Promise.all([
    queryRunner
      .query(
        cap(`SELECT A.RECEPTURA_ID, COALESCE(G.NAZIV, '') AS RECEPTURA_NAZIV, A.KOLICINA,
                    A.FIRMA, A.VELJA_OD, A.VELJA_DO, A.CENA, A.ZNESEK
             FROM ARECEPT A
             LEFT JOIN GRECEPT G ON G.RECEPTURA_ID = A.RECEPTURA_ID
             WHERE A.NIVO4_ID = :id
             ORDER BY A.RECEPTURA_ID ASC, A.VELJA_OD DESC`),
        { id },
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query(
        cap(`SELECT V.CENIK_ID, COALESCE(G.NAZIV, '') AS CENIK_NAZIV, G.STROSKOVNO_ID,
                    COALESCE(S.NAZIV, '') AS STRM_NAZIV, G.DATUM,
                    V.CENA1, V.CENA2, V.PLU, V.PAKET
             FROM CENIKVR V
             JOIN CENIKGL G ON G.CENIK_ID = V.CENIK_ID
             LEFT JOIN STR_MESTO S ON S.STR_MESTO_ID = G.STROSKOVNO_ID
             WHERE V.NIVO4_ID = :id${cenWhere}
             ORDER BY G.DATUM DESC, V.CENIK_ID DESC`),
        cenBinds,
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query(
        cap(`SELECT CV.CENIK_ID, CV.CENIKVRNIVO4_ID AS PAKET_NIVO4_ID,
                    COALESCE(P.NAZIV, '') AS PAKET_NAZIV,
                    COALESCE(G.NAZIV, '') AS CENIK_NAZIV, G.STROSKOVNO_ID,
                    COALESCE(S.NAZIV, '') AS STRM_NAZIV, G.DATUM,
                    CV.KOLICINA, CV.CENA1
             FROM CENIKVR_VR CV
             JOIN CENIKGL G ON G.CENIK_ID = CV.CENIK_ID
             LEFT JOIN CENIKVR P ON P.CENIK_ID = CV.CENIK_ID AND P.NIVO4_ID = CV.CENIKVRNIVO4_ID
             LEFT JOIN STR_MESTO S ON S.STR_MESTO_ID = G.STROSKOVNO_ID
             WHERE CV.NIVO4_ID = :id${cenWhere}
             ORDER BY G.DATUM DESC, CV.CENIK_ID DESC`),
        cenBinds,
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query(
        cap(`SELECT V.JEDILNI_ID, COALESCE(G.NAZIV, '') AS JEDILNI_NAZIV,
                    G.STR_MESTO_ID, COALESCE(S.NAZIV, '') AS STRM_NAZIV,
                    G.DATUM, G.VEZA_NIVO4_ID, V.KOLICINA
             FROM JEDILNI_VR V
             JOIN JEDILNI_GL G ON G.JEDILNI_ID = V.JEDILNI_ID
             LEFT JOIN STR_MESTO S ON S.STR_MESTO_ID = G.STR_MESTO_ID
             WHERE V.NIVO4_ID = :id${jedWhere}
             ORDER BY G.DATUM DESC, V.JEDILNI_ID DESC`),
        jedBinds,
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query(
        cap(`SELECT B.BAR_CODE, B.NAZIV, B.PARTNER_ID, COALESCE(P.NAZIV, '') AS PARTNER_NAZIV, B.CENA, B.V_UPORABI
             FROM NIVO4BAR B
             LEFT JOIN PARTNER P ON P.PARTNER_ID = B.PARTNER_ID
             WHERE B.NIVO4_ID = :id
             ORDER BY B.BAR_CODE ASC`),
        { id },
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query(
        cap(`SELECT A.NIVO4A_ID, A.NAZIV, A.ENOTA_MERE_ID, A.V_UPORABI
             FROM NIVO4A A
             WHERE A.NIVO4_ID = :id
             ORDER BY A.NIVO4A_ID ASC`),
        { id },
        { db: 'GASTRO' }
      )
      .catch(() => [])
  ]);

  const fmtRows = (arr, dateCols = ['DATUM']) =>
    (arr || []).map((r) => {
      const out = { ...r };
      for (const col of dateCols) {
        if (out[col]) out[`${col}_SLO`] = fmtSloDate(out[col]);
      }
      return out;
    });

  return {
    ok: true,
    article,
    recepture: fmtRows(recepture, ['VELJA_OD', 'VELJA_DO']),
    ceniki: fmtRows(ceniki, ['DATUM']),
    paketi: fmtRows(paketi, ['DATUM']),
    jedilni: fmtRows(jedilni, ['DATUM']),
    barCodes: barCodes || [],
    nivo4a: nivo4a || [],
    counts: {
      recepture: (recepture || []).length,
      ceniki: (ceniki || []).length,
      paketi: (paketi || []).length,
      jedilni: (jedilni || []).length,
      barCodes: (barCodes || []).length,
      nivo4a: (nivo4a || []).length
    }
  };
}

// ============================================================================
// EXCEL / CSV UVOZ ARTIKLOV NIVO4 (port FormUvozExcel.pas)
// ============================================================================

const IMPORT_COL_MAP = {
  NIVO4_ID: ['NIVO4_ID', 'SIFRA', 'ID', 'ARTIKEL_ID', 'SIFRA_NIVO4'],
  NIVO3_ID: ['NIVO3_ID', 'NIVO3', 'SKUPINA', 'N3'],
  NAZIV: ['NAZIV', 'NAZIV_ARTIKLA', 'IME', 'ARTIKEL'],
  NAZIV_ZA_RAC: ['NAZIV_ZA_RAC', 'KRATEK_NAZIV', 'RACUN_NAZIV'],
  ENOTA_MERE_ID: ['ENOTA_MERE_ID', 'EM_ID', 'EM'],
  TARIFA_ID: ['TARIFA_ID', 'TARIFA', 'DDV_ID'],
  BAR_CODE: ['BAR_CODE', 'BARKODA', 'EAN', 'CRTNA_KODA'],
  PLU_CODE: ['PLU_CODE', 'PLU'],
  CENA: ['CENA', 'NABAVNA_CENA', 'PLANSKA_CENA'],
  V_UPORABI: ['V_UPORABI', 'AKTIVEN', 'STATUS']
};

function normalizeHeaderName(raw) {
  const norm = String(raw || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  for (const [canon, aliases] of Object.entries(IMPORT_COL_MAP)) {
    if (aliases.includes(norm)) return canon;
  }
  return norm;
}

function parseCsvLines(text) {
  const lines = String(text || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];
  const delim = lines[0].includes(';') ? ';' : (lines[0].includes('\t') ? '\t' : ',');
  const splitLine = (line) => {
    const cols = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQ = !inQ;
        }
      } else if (ch === delim && !inQ) {
        cols.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  };
  const headers = splitLine(lines[0]).map(normalizeHeaderName);
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = splitLine(lines[i]);
    const obj = { _rowNum: i + 1 };
    headers.forEach((h, idx) => {
      if (h) obj[h] = vals[idx] ?? '';
    });
    out.push(obj);
  }
  return out;
}

async function parseNivo4ImportBuffer({ buffer = null, csvText = '', fileName = '' } = {}) {
  if (csvText && String(csvText).trim()) {
    return parseCsvLines(csvText);
  }
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    return [];
  }
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.xlsx') || (buffer[0] === 0x50 && buffer[1] === 0x4b)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    if (!ws) return [];
    const headers = [];
    ws.getRow(1).eachCell({ includeEmpty: true }, (cell, colNumber) => {
      headers[colNumber] = normalizeHeaderName(cell.text || cell.value || '');
    });
    const out = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const obj = { _rowNum: rowNumber };
      let hasAny = false;
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const h = headers[colNumber];
        if (!h) return;
        const v = cell.value && typeof cell.value === 'object' && cell.value.result !== undefined
          ? cell.value.result
          : (cell.text !== undefined ? cell.text : cell.value);
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          obj[h] = String(v).trim();
          hasAny = true;
        }
      });
      if (hasAny) out.push(obj);
    });
    return out;
  }
  // CSV: zazna UTF-8 ali Windows-1250
  const utf8Str = buffer.toString('utf8');
  const decoded = utf8Str.includes('\uFFFD') ? iconv.decode(buffer, 'win1250') : utf8Str;
  return parseCsvLines(decoded);
}

/**
 * Validira in pripravi predogled uvoza vrstic NIVO4 (brez pisanja v bazo!).
 */
async function previewNivo4Import(rawRows = [], { defaultNivo3Id = 0, allowUpdateExisting = false } = {}) {
  const rows = (Array.isArray(rawRows) ? rawRows : []).slice(0, 500);
  const defN3 = toInt(defaultNivo3Id, 0);

  const [nivo3Rows, existingNivo4Rows] = await Promise.all([
    queryRunner
      .query(
        `SELECT N3.NIVO3_ID, N3.NAZIV, N3.NIVO2_ID, N2.NIVO1_ID, N3.ENOTA_MERE_ID, N3.TARIFA_ID, N3.NABAVNA_TARIFA_ID
         FROM NIVO3 N3
         LEFT JOIN NIVO2 N2 ON N2.NIVO2_ID = N3.NIVO2_ID`,
        {},
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query('SELECT NIVO4_ID, NAZIV, NIVO1_ID, NIVO2_ID, NIVO3_ID FROM NIVO4', {}, { db: 'GASTRO' })
      .catch(() => [])
  ]);

  const n3Map = new Map((nivo3Rows || []).map((r) => [toInt(r.NIVO3_ID), r]));
  const n4Map = new Map((existingNivo4Rows || []).map((r) => [toInt(r.NIVO4_ID), r]));

  let maxId = 0;
  for (const k of n4Map.keys()) {
    if (k > maxId) maxId = k;
  }

  const preview = [];
  let validCount = 0;
  let errorCount = 0;
  let insertCount = 0;
  let updateCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {};
    const errors = [];
    const nivo3Id = toInt(r.NIVO3_ID, defN3);
    const n3 = n3Map.get(nivo3Id) || null;
    if (nivo3Id <= 0) {
      errors.push('Manjka NIVO3_ID.');
    } else if (n3Map.size > 0 && !n3) {
      errors.push(`NIVO3_ID=${nivo3Id} ne obstaja v bazi.`);
    }

    let nivo4Id = toInt(r.NIVO4_ID, 0);
    const exists = nivo4Id > 0 && n4Map.has(nivo4Id);
    let action = 'INSERT';

    if (exists) {
      if (allowUpdateExisting) {
        action = 'UPDATE';
      } else {
        errors.push(`NIVO4_ID=${nivo4Id} že obstaja (vklopite "Dovoli posodobitev obstoječih").`);
      }
    } else if (nivo4Id <= 0) {
      maxId += 1;
      nivo4Id = maxId;
    }

    const naziv = String(r.NAZIV || '').trim();
    if (naziv.length < 2) errors.push('Naziv mora imeti vsaj 2 znaka.');

    const payload = {
      _isEdit: action === 'UPDATE' ? '1' : '0',
      NIVO4_ID: nivo4Id,
      NIVO3_ID: action === 'UPDATE' && exists ? n4Map.get(nivo4Id).NIVO3_ID : nivo3Id,
      NIVO2_ID: action === 'UPDATE' && exists ? n4Map.get(nivo4Id).NIVO2_ID : (n3 ? n3.NIVO2_ID : ''),
      NIVO1_ID: action === 'UPDATE' && exists ? n4Map.get(nivo4Id).NIVO1_ID : (n3 ? n3.NIVO1_ID : ''),
      NAZIV: naziv,
      NAZIV_ZA_RAC: String(r.NAZIV_ZA_RAC || naziv).trim().slice(0, 60),
      ENOTA_MERE_ID: toInt(r.ENOTA_MERE_ID, n3 ? toInt(n3.ENOTA_MERE_ID, 1) : 1),
      TARIFA_ID: toInt(r.TARIFA_ID, n3 ? toInt(n3.TARIFA_ID, 0) : 0) || '',
      NABAVNA_TARIFA_ID: toInt(r.TARIFA_ID, n3 ? toInt(n3.NABAVNA_TARIFA_ID || n3.TARIFA_ID, 0) : 0) || '',
      BAR_CODE: String(r.BAR_CODE || '').trim(),
      PLU_CODE: toInt(r.PLU_CODE, 0),
      CENA: r.CENA !== undefined && r.CENA !== '' ? toNum(r.CENA, 0) : '',
      V_UPORABI: r.V_UPORABI !== undefined && r.V_UPORABI !== '' ? toInt(r.V_UPORABI, 1) : 1
    };

    const biz = nivo4ModuleService.validateNivo4BusinessRules(payload, {
      isEdit: action === 'UPDATE',
      original: exists ? n4Map.get(nivo4Id) : null
    });
    if (!biz.ok) errors.push(...biz.errors);

    const ok = errors.length === 0;
    if (ok) {
      validCount++;
      if (action === 'UPDATE') updateCount++;
      else insertCount++;
    } else {
      errorCount++;
    }

    preview.push({
      rowNum: r._rowNum || (i + 2),
      action,
      ok,
      errors,
      nivo3Naziv: n3 ? n3.NAZIV : '',
      payload
    });
  }

  return {
    rows: preview,
    summary: {
      total: preview.length,
      validCount,
      errorCount,
      insertCount,
      updateCount
    }
  };
}

async function commitNivo4Import(previewRows = [], user = null) {
  let saved = 0;
  let failed = 0;
  const errors = [];

  for (const item of previewRows) {
    if (!item || !item.ok || !item.payload) continue;
    const res = await nivo4ModuleService.saveNivo4WithRules(item.payload, user);
    if (res && res.ok) {
      saved++;
    } else {
      failed++;
      errors.push(`Vrstica ${item.rowNum} [${item.payload.NIVO4_ID}]: ${(res?.errors || ['Napaka']).join(' ')}`);
    }
  }

  await kronologijaService
    .logKronologija({
      osebaId: toInt(user?.osebaId || user?.id, 0),
      opis: `NIVO4 EXCEL/CSV UVOZ: shranjenih=${saved}, napak=${failed}`.slice(0, 240),
      force: true
    })
    .catch(() => {});

  return { ok: failed === 0, saved, failed, errors };
}

async function buildImportTemplateWorkbookBuffer() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('NIVO4_UVOZ');
  ws.columns = [
    { header: 'NIVO4_ID', key: 'NIVO4_ID', width: 14 },
    { header: 'NIVO3_ID', key: 'NIVO3_ID', width: 14 },
    { header: 'NAZIV', key: 'NAZIV', width: 34 },
    { header: 'NAZIV_ZA_RAC', key: 'NAZIV_ZA_RAC', width: 22 },
    { header: 'ENOTA_MERE_ID', key: 'ENOTA_MERE_ID', width: 15 },
    { header: 'TARIFA_ID', key: 'TARIFA_ID', width: 12 },
    { header: 'BAR_CODE', key: 'BAR_CODE', width: 18 },
    { header: 'PLU_CODE', key: 'PLU_CODE', width: 12 },
    { header: 'CENA', key: 'CENA', width: 12 },
    { header: 'V_UPORABI', key: 'V_UPORABI', width: 12 }
  ];
  ws.addRow({
    NIVO4_ID: '',
    NIVO3_ID: 10,
    NAZIV: 'Primer artikla 0,5l',
    NAZIV_ZA_RAC: 'Primer 0,5l',
    ENOTA_MERE_ID: 1,
    TARIFA_ID: 1,
    BAR_CODE: '3830000000011',
    PLU_CODE: 0,
    CENA: 2.5,
    V_UPORABI: 1
  });
  return wb.xlsx.writeBuffer();
}

module.exports = {
  findArticleWhereUsed,
  parseCsvLines,
  parseNivo4ImportBuffer,
  previewNivo4Import,
  commitNivo4Import,
  buildImportTemplateWorkbookBuffer
};
