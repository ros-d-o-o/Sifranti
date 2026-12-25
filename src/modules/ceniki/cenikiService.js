'use strict';

const { queryRunner, iniService, kronologijaService } = require('@ros/core');
const { nivo4FilterService } = require('@ros/skupni');

// ---------------------------------------------------------------------------
// Pomožne funkcije za tipkanje, zaokroževanje in datume
// ---------------------------------------------------------------------------

function toInt(val, def = 0) {
  if (val === undefined || val === null || val === '') return def;
  const n = parseInt(String(val).trim(), 10);
  return Number.isFinite(n) ? n : def;
}

function toNullableInt(val) {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const n = parseInt(String(val).trim(), 10);
  return Number.isFinite(n) ? n : null;
}

function toNum(val, def = 0) {
  if (val === undefined || val === null || val === '') return def;
  const n = Number(String(val).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : def;
}

function round4(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

function toDateOnly(val) {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return new Date(val.getFullYear(), val.getMonth(), val.getDate());
  }
  const s = String(val).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const slo = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
  if (slo) return new Date(Number(slo[3]), Number(slo[2]) - 1, Number(slo[1]));
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function formatIsoDate(d) {
  const dt = toDateOnly(d);
  if (!dt) return '';
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatSloDate(d) {
  const dt = toDateOnly(d);
  if (!dt) return '';
  return `${String(dt.getDate()).padStart(2, '0')}.${String(dt.getMonth() + 1).padStart(2, '0')}.${dt.getFullYear()}`;
}

function formatSloDateTime(val) {
  if (!val) return '';
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Konstante in spustni seznami (iz DialogCenikGl.dfm / DialogCenikVr.dfm)
// ---------------------------------------------------------------------------

const TIP_CENIKA_OPTIONS = [
  { value: 1, label: 'Normal' },
  { value: 2, label: 'Happy hour' },
  { value: 3, label: 'Ostalo' }
];

const IZPIS_NAROCILA_OPTIONS = [
  { value: 0, label: 'Privzeto (»Izpis blok«)' },
  { value: 1, label: 'Ni izpisa' },
  { value: 2, label: 'Izpis Kuhinja 1' },
  { value: 3, label: 'Izpis Kuhinja 2' }
];

const SKUPINE_IZPISA_OPTIONS = Array.from({ length: 11 }, (_, i) => ({
  value: i,
  label: `Skupina ${i}`
}));

const PAKET_OPTIONS = [
  { value: 0, label: 'Normal' },
  { value: 1, label: 'Paket' },
  { value: 2, label: 'Mix & Match' }
];

const IZPIS_MOBILE_OPTIONS = [
  { value: 0, label: 'Ni izpisa' },
  { value: 1, label: 'Privzeto (»Izpis blok«)' },
  { value: 2, label: 'Izpis Kuhinja 1' },
  { value: 3, label: 'Izpis Kuhinja 2' }
];

const WEB_OPTIONS = [
  { value: '', label: 'Ni web' },
  { value: '0', label: 'Ni web prodaje' },
  { value: '1', label: 'WEB prodaja' }
];

const NACIN_PRODAJE_LABELS = {
  0: 'Ni določeno',
  1: 'Prodaja po kosih',
  2: 'Prodaja na težo',
  3: 'Prodaja na liter',
  6: 'Prodaja po kosih'
};

function getCenikiOptions() {
  return {
    tipCenika: TIP_CENIKA_OPTIONS,
    izpisNarocila: IZPIS_NAROCILA_OPTIONS,
    skupineIzpisa: SKUPINE_IZPISA_OPTIONS,
    paket: PAKET_OPTIONS,
    izpisMobile: IZPIS_MOBILE_OPTIONS,
    web: WEB_OPTIONS
  };
}

function getCenikiIniRules() {
  const g = (sec, key, def) => iniService.getIni(sec, key, def);
  return {
    filterStrmZaCenike: Boolean(g('PARAMETRI', 'FilterStrmZaCenike', false)),
    filterStrmZaCenikeZaOsebo: Boolean(g('PARAMETRI', 'FilterStrmZaCenikeZaOsebo', false)),
    firma: String(g('PARAMETRI', 'firma', '') || '').trim(),
    modelIzvorStrm: toInt(g('PARAMETRI', 'ModelIzvorStrm', 1), 1),
    privzetaValuta: toInt(g('PARAMETRI', 'DomacaValutaId', 978), 978),
    privzetaVrstaCene: String(g('PARAMETRI', 'VrstaCene', '03') || '03').trim() || '03'
  };
}

// ---------------------------------------------------------------------------
// Čiste funkcije (enotsko testirljive brez baze)
// ---------------------------------------------------------------------------

/**
 * Izračuna vrstične in skupne vrednosti za paketno sestavo CENIKVR_VR
 * (retrogradni DDV iz CENA1 * KOLICINA po DAVEK_PROC, enako DialogCenikVr.pas).
 */
function calcVrVrTotals(rows = []) {
  let sumOsnova = 0;
  let sumDdv = 0;
  let sumSCena1 = 0;
  let sumSCena2 = 0;

  const enriched = rows.map((r) => {
    const kol = toNum(r.KOLICINA, 0);
    const cena1 = toNum(r.CENA1, 0);
    const cena2 = toNum(r.CENA2, 0);
    const davekProc = toNum(r.DAVEK_PROC, 0);

    const sCena1 = round4(kol * cena1);
    const osnova = davekProc > 0 ? round4(sCena1 / (1 + davekProc / 100)) : sCena1;
    const ddv = round4(sCena1 - osnova);
    const sCena2 = round4(kol * cena2);

    sumOsnova = round4(sumOsnova + osnova);
    sumDdv = round4(sumDdv + ddv);
    sumSCena1 = round4(sumSCena1 + sCena1);
    sumSCena2 = round4(sumSCena2 + sCena2);

    return {
      ...r,
      KOLICINA: kol,
      CENA1: cena1,
      CENA2: cena2,
      DAVEK_PROC: davekProc,
      S_CENA1: sCena1,
      OSNOVA: osnova,
      DDV: ddv,
      S_CENA2: sCena2
    };
  });

  return {
    rows: enriched,
    totals: {
      osnova: sumOsnova,
      ddv: sumDdv,
      sCena1: sumSCena1,
      sCena2: sumSCena2
    }
  };
}

/**
 * Validacija glave cenika CENIKGL.
 */
function validateCenikGl(payload = {}) {
  const errors = [];
  const strmId = toInt(payload.STROSKOVNO_ID, 0);
  const naziv = String(payload.NAZIV || '').trim();
  const opis = String(payload.OPISCENIKA || '').trim();
  const datum = toDateOnly(payload.DATUM);

  if (strmId <= 0) errors.push('Stroškovno mesto (STRM) je obvezno.');
  if (!datum) errors.push('Datum veljavnosti cenika je obvezen.');
  if (!naziv) errors.push('Naziv cenika je obvezen.');
  if (naziv.length > 20) errors.push('Naziv cenika sme imeti največ 20 znakov.');
  if (opis.length > 240) errors.push('Opis cenika sme imeti največ 240 znakov.');

  return { valid: errors.length === 0, errors };
}

/**
 * Validacija vrstice cenika CENIKVR.
 */
function validateCenikVr(payload = {}) {
  const errors = [];
  const nivo4Id = toInt(payload.NIVO4_ID, 0);
  const naziv = String(payload.NAZIV || '').trim();
  const nazivZaRac = String(payload.NAZIV_ZA_RAC || '').trim();
  const bazenItem = String(payload.BAZENITEM || '').trim();
  const vrstaCene = String(payload.VRSTA_CENE || '03').trim();

  if (nivo4Id <= 0) errors.push('Šifra artikla (NIVO4_ID) je obvezna.');
  if (!naziv) errors.push('Naziv artikla (NAZIV) je obvezen.');
  if (naziv.length > 50) errors.push('Naziv artikla sme imeti največ 50 znakov.');
  if (!nazivZaRac) errors.push('Kratek naziv za račun (NAZIV_ZA_RAC) je obvezen.');
  if (nazivZaRac.length > 20) errors.push('Kratek naziv za račun sme imeti največ 20 znakov.');
  if (bazenItem.length > 15) errors.push('ID bazen (BAZENITEM) sme imeti največ 15 znakov.');
  if (vrstaCene.length > 3) errors.push('Vrsta cene sme imeti največ 3 znake.');

  return { valid: errors.length === 0, errors };
}

/**
 * Validacija paketne sestave CENIKVR_VR.
 * Strogo upošteva Oracle ENABLE VALIDATE omejitve (IZVOR_STRM_ID NOT NULL AND <> 0)
 * in pravilo, da mora biti NIVO4_ID iz istega CENIKVR (in ne sme biti enak nadrejenemu).
 */
function validateCenikVrVr(payload = {}, ctx = {}) {
  const errors = [];
  const cenikVrNivo4Id = toInt(ctx.cenikVrNivo4Id ?? payload.CENIKVRNIVO4_ID, 0);
  const nivo4Id = toInt(payload.NIVO4_ID, 0);
  const izvorStrmId = toInt(payload.IZVOR_STRM_ID, 0);
  const kolicina = toNum(payload.KOLICINA, 0);

  if (nivo4Id <= 0) {
    errors.push('Šifra artikla sestave (NIVO4_ID) je obvezna.');
  }
  if (cenikVrNivo4Id > 0 && nivo4Id > 0 && nivo4Id === cenikVrNivo4Id) {
    errors.push('Artikel v sestavi ne more biti enak nadrejenemu paketnemu artiklu (rekurzija ni dovoljena).');
  }
  if (ctx.existsInSameCenikVr === false) {
    errors.push(`Artikel [${nivo4Id}] ne obstaja v vrsticah tega cenika (CENIKVR). Sestava je lahko samo iz istega cenika.`);
  }
  if (ctx.targetIsPaket === true) {
    errors.push(`Artikel [${nivo4Id}] je paket (PAKET <> 0) in ne more biti del paketne sestave.`);
  }
  if (izvorStrmId <= 0) {
    errors.push('Izvorno stroškovno mesto (IZVOR_STRM_ID) je obvezno in mora biti različno od 0 (Oracle omejitev).');
  }
  if (kolicina <= 0) {
    errors.push('Količina v sestavi mora biti večja od 0.');
  }

  return { valid: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Seznami cenikov (Vsi ceniki + Aktivni ceniki)
// ---------------------------------------------------------------------------

function buildStrmFilterClause(alias, params, rules, user) {
  // Če je nastavljen filter po firmi v INI
  const clauses = [];
  if (rules.firma && rules.filterStrmZaCenike) {
    clauses.push(`${alias}.FIRMA = :iniFirma`);
    params.iniFirma = rules.firma;
  }
  return clauses.length ? ` AND ${clauses.join(' AND ')}` : '';
}

async function listAllCeniki({ q = '', limit = 1000, user = null } = {}) {
  const dialect = queryRunner.getActiveDialect();
  const rules = getCenikiIniRules();
  const params = {};
  const where = ['1=1'];

  const strmExtra = buildStrmFilterClause('B', params, rules, user);
  const cleanQ = String(q || '').trim();
  if (cleanQ) {
    params.qLike = `%${cleanQ.toUpperCase()}%`;
    where.push(
      `(${dialect.castVarchar('A.CENIK_ID', 30)} LIKE :qLike` +
      ` OR UPPER(COALESCE(A.NAZIV, '')) LIKE :qLike` +
      ` OR ${dialect.castVarchar('A.STROSKOVNO_ID', 30)} LIKE :qLike` +
      ` OR UPPER(COALESCE(B.NAZIV, '')) LIKE :qLike` +
      ` OR UPPER(COALESCE(A.OPISCENIKA, '')) LIKE :qLike)`
    );
  }

  const baseSql = `
    SELECT
      A.CENIK_ID,
      A.DATUM,
      A.NAZIV,
      A.STROSKOVNO_ID,
      B.NAZIV AS STRMNAZIV,
      B.V_UPORABI,
      A.TIP_CENIKA,
      A.PARTNER_ID,
      A.UPDATE_DATUM,
      A.UPDATE_OSEBA,
      A.OPISCENIKA
    FROM CENIKGL A
    LEFT JOIN STR_MESTO B ON B.STR_MESTO_ID = A.STROSKOVNO_ID
    WHERE ${where.join(' AND ')}${strmExtra}
    ORDER BY A.DATUM DESC, A.CENIK_ID DESC
  `;

  const sql = typeof dialect.limitQuery === 'function' ? dialect.limitQuery(baseSql, limit) : baseSql;
  const rows = await queryRunner.query(sql, params, { db: 'GASTRO' });
  return rows.map(decorateCenikGlRow);
}

/**
 * Seznam aktivnih cenikov — natančen port SQL iz DataCenikAktivni.dfm + FormCenikAktivni.pas.
 */
async function listActiveCeniki({ datum = null, q = '', limit = 1000, user = null } = {}) {
  const dialect = queryRunner.getActiveDialect();
  const rules = getCenikiIniRules();
  const dt = toDateOnly(datum) || toDateOnly(new Date());
  const params = { datum: dt };

  const strmExtra = buildStrmFilterClause('B', params, rules, user);
  const outerWhere = ['1=1'];
  const cleanQ = String(q || '').trim();
  if (cleanQ) {
    params.qLike = `%${cleanQ.toUpperCase()}%`;
    outerWhere.push(
      `(${dialect.castVarchar('T.CENIK_ID', 30)} LIKE :qLike` +
      ` OR UPPER(COALESCE(T.NAZIV, '')) LIKE :qLike` +
      ` OR ${dialect.castVarchar('T.STROSKOVNO_ID', 30)} LIKE :qLike` +
      ` OR UPPER(COALESCE(T.STRMNAZIV, '')) LIKE :qLike` +
      ` OR UPPER(COALESCE(T.OPISCENIKA, '')) LIKE :qLike)`
    );
  }

  const baseSql = `
    SELECT * FROM (
      SELECT
        A.CENIK_ID,
        A.DATUM,
        A.NAZIV,
        A.STROSKOVNO_ID,
        B.NAZIV AS STRMNAZIV,
        B.V_UPORABI,
        A.TIP_CENIKA,
        A.PARTNER_ID,
        A.UPDATE_DATUM,
        A.UPDATE_OSEBA,
        A.OPISCENIKA
      FROM CENIKGL A
      JOIN STR_MESTO B ON A.STROSKOVNO_ID = B.STR_MESTO_ID
      WHERE A.DATUM >= :datum AND B.V_UPORABI = 1${strmExtra}
      UNION
      SELECT
        A.CENIK_ID,
        A.DATUM,
        A.NAZIV,
        A.STROSKOVNO_ID,
        B.NAZIV AS STRMNAZIV,
        B.V_UPORABI,
        A.TIP_CENIKA,
        A.PARTNER_ID,
        A.UPDATE_DATUM,
        A.UPDATE_OSEBA,
        A.OPISCENIKA
      FROM CENIKGL A
      JOIN STR_MESTO B ON A.STROSKOVNO_ID = B.STR_MESTO_ID
      WHERE A.CENIK_ID = (
        SELECT MAX(C.CENIK_ID)
        FROM CENIKGL C
        WHERE C.DATUM <= :datum AND C.STROSKOVNO_ID = A.STROSKOVNO_ID
      )
      AND B.V_UPORABI = 1${strmExtra}
    ) T
    WHERE ${outerWhere.join(' AND ')}
    ORDER BY T.DATUM DESC, T.CENIK_ID DESC
  `;

  const sql = typeof dialect.limitQuery === 'function' ? dialect.limitQuery(baseSql, limit) : baseSql;
  const rows = await queryRunner.query(sql, params, { db: 'GASTRO' });
  return rows.map(decorateCenikGlRow);
}

function decorateCenikGlRow(r) {
  const tipObj = TIP_CENIKA_OPTIONS.find((t) => Number(t.value) === Number(r.TIP_CENIKA));
  return {
    ...r,
    DATUM_ISO: formatIsoDate(r.DATUM),
    DATUM_SLO: formatSloDate(r.DATUM),
    UPDATE_DATUM_SLO: formatSloDateTime(r.UPDATE_DATUM),
    TIP_CENIKA_LABEL: tipObj ? tipObj.label : (r.TIP_CENIKA ? String(r.TIP_CENIKA) : 'Normal')
  };
}

// ---------------------------------------------------------------------------
// Glava cenika (CENIKGL) + vrstice (CENIKVR)
// ---------------------------------------------------------------------------

async function loadCenikDetail(cenikId, { hideZero = false } = {}) {
  const id = toInt(cenikId, 0);
  if (id <= 0) return null;

  const glava = await queryRunner.queryOne(
    `SELECT
       A.CENIK_ID, A.STROSKOVNO_ID, A.DATUM, A.NAZIV, A.OPISCENIKA,
       A.REKLAMA1, A.REKLAMA2, A.REKLAMA3,
       A.UPDATE_OSEBA, A.UPDATE_DATUM, A.TIP_CENIKA, A.PARTNER_ID,
       B.NAZIV AS STRMNAZIV,
       P.NAZIV AS PARTNER_NAZIV
     FROM CENIKGL A
     LEFT JOIN STR_MESTO B ON B.STR_MESTO_ID = A.STROSKOVNO_ID
     LEFT JOIN PARTNER P ON P.PARTNER_ID = A.PARTNER_ID
     WHERE A.CENIK_ID = :id`,
    { id },
    { db: 'GASTRO' }
  );

  if (!glava) return null;

  const zeroFilter = hideZero
    ? ' AND (COALESCE(V.CENA1, 0) <> 0 OR COALESCE(V.CENA2, 0) <> 0)'
    : '';

  const vrstice = await queryRunner.query(
    `SELECT
       V.CENIK_ID, V.NIVO4_ID, V.STROSKOVNO_ID, V.DATUM,
       V.NAZIV_ZA_RAC, V.NAZIV, V.PLU,
       V.VALUTA1_ID, V.CENA1, V.VALUTA2_ID, V.CENA2,
       V.TARIFA_ID, V.VRSTA_CENE, V.IZVOR_STRM_ID, V.IZVOR_PRIHODEK_ID,
       V.PAKET, V.TISKALNIK, V.BAZENITEM, V.WEBP,
       N.ENOTA_MERE_ID AS EM_ID,
       COALESCE(EM.NAZIV, EM.ENOTA_NAZIV, '') AS EM_NAZIV,
       N.SIFRA_RECEPTURE,
       (SELECT COUNT(*) FROM CENIKVR_VR CV WHERE CV.CENIK_ID = V.CENIK_ID AND CV.CENIKVRNIVO4_ID = V.NIVO4_ID) AS SESTAVA_CNT
     FROM CENIKVR V
     LEFT JOIN NIVO4 N ON N.NIVO4_ID = V.NIVO4_ID
     LEFT JOIN EMEREDAT EM ON EM.EMERE_ID = N.ENOTA_MERE_ID
     WHERE V.CENIK_ID = :id${zeroFilter}
     ORDER BY V.NIVO4_ID ASC`,
    { id },
    { db: 'GASTRO' }
  );

  return {
    glava: decorateCenikGlRow(glava),
    vrstice: vrstice.map((v) => {
      const paketObj = PAKET_OPTIONS.find((p) => Number(p.value) === Number(v.PAKET || 0));
      return {
        ...v,
        RECEPT_LABEL: toInt(v.SIFRA_RECEPTURE, 0) > 0 ? 'Da' : 'Ne',
        PAKET_LABEL: paketObj ? paketObj.label : 'Normal',
        SESTAVA_CNT: toInt(v.SESTAVA_CNT, 0)
      };
    })
  };
}

async function touchCenikGlUpdate(cenikId, user) {
  const osebaId = toInt(user?.osebaId || user?.id, 0) || null;
  const now = new Date();
  await queryRunner.execute(
    'UPDATE CENIKGL SET UPDATE_OSEBA = :osebaId, UPDATE_DATUM = :now WHERE CENIK_ID = :cenikId',
    { osebaId, now, cenikId: toInt(cenikId, 0) },
    { db: 'GASTRO' }
  ).catch(() => {});
}

async function logCenikKronologija(actionText, user, tabela = 'CENIKGL') {
  try {
    if (kronologijaService && typeof kronologijaService.logKronologija === 'function') {
      await kronologijaService.logKronologija({
        osebaId: toInt(user?.osebaId || user?.id, 0),
        opis: `[${tabela}] ${String(actionText || '')}`,
        force: true
      });
    }
  } catch (_) {}
}

async function saveCenikGl(payload = {}, user = null) {
  const check = validateCenikGl(payload);
  if (!check.valid) {
    return { ok: false, errors: check.errors };
  }

  const isEdit = toInt(payload._origCenikId, 0) > 0;
  const strmId = toInt(payload.STROSKOVNO_ID, 0);
  const datum = toDateOnly(payload.DATUM);
  const naziv = String(payload.NAZIV || '').trim().slice(0, 20);
  const opis = String(payload.OPISCENIKA || '').trim().slice(0, 240) || null;
  const reklama1 = String(payload.REKLAMA1 || '').trim().slice(0, 40) || null;
  const reklama2 = String(payload.REKLAMA2 || '').trim().slice(0, 40) || null;
  const reklama3 = String(payload.REKLAMA3 || '').trim().slice(0, 40) || null;
  const tipCenika = toInt(payload.TIP_CENIKA, 1);
  const partnerId = toNullableInt(payload.PARTNER_ID);
  const osebaId = toInt(user?.osebaId || user?.id, 0) || null;
  const now = new Date();

  let cenikId;
  if (isEdit) {
    cenikId = toInt(payload._origCenikId, 0);
    const beforeGl = await queryRunner.queryOne(
      'SELECT * FROM CENIKGL WHERE CENIK_ID = :cenikId',
      { cenikId },
      { db: 'GASTRO' }
    ).catch(() => null);
    await queryRunner.execute(
      `UPDATE CENIKGL
       SET STROSKOVNO_ID = :strmId,
           DATUM = :datum,
           NAZIV = :naziv,
           OPISCENIKA = :opis,
           REKLAMA1 = :reklama1,
           REKLAMA2 = :reklama2,
           REKLAMA3 = :reklama3,
           TIP_CENIKA = :tipCenika,
           PARTNER_ID = :partnerId,
           UPDATE_OSEBA = :osebaId,
           UPDATE_DATUM = :now
       WHERE CENIK_ID = :cenikId`,
      { strmId, datum, naziv, opis, reklama1, reklama2, reklama3, tipCenika, partnerId, osebaId, now, cenikId },
      { db: 'GASTRO' }
    );
    await kronologijaService.logDetailedDiff({
      osebaId: toInt(user?.osebaId || user?.id, 0),
      prefix: `CENIKGL EDIT #${cenikId} (${naziv})`,
      beforeRow: beforeGl,
      afterRow: {
        STROSKOVNO_ID: strmId, DATUM: datum, NAZIV: naziv, OPISCENIKA: opis,
        REKLAMA1: reklama1, REKLAMA2: reklama2, REKLAMA3: reklama3,
        TIP_CENIKA: tipCenika, PARTNER_ID: partnerId
      },
      priorityFields: ['NAZIV', 'DATUM', 'STROSKOVNO_ID', 'TIP_CENIKA', 'PARTNER_ID'],
      force: true
    }).catch(() => {});
  } else {
    const maxRow = await queryRunner.queryOne(
      'SELECT COALESCE(MAX(CENIK_ID), 0) AS MAXID FROM CENIKGL',
      {},
      { db: 'GASTRO' }
    );
    cenikId = toInt(maxRow?.MAXID, 0) + 1;
    await queryRunner.execute(
      `INSERT INTO CENIKGL (
         CENIK_ID, STROSKOVNO_ID, DATUM, NAZIV, OPISCENIKA,
         REKLAMA1, REKLAMA2, REKLAMA3, TIP_CENIKA, PARTNER_ID,
         UPDATE_OSEBA, UPDATE_DATUM
       ) VALUES (
         :cenikId, :strmId, :datum, :naziv, :opis,
         :reklama1, :reklama2, :reklama3, :tipCenika, :partnerId,
         :osebaId, :now
       )`,
      { cenikId, strmId, datum, naziv, opis, reklama1, reklama2, reklama3, tipCenika, partnerId, osebaId, now },
      { db: 'GASTRO' }
    );
    await logCenikKronologija(`Nov cenik ${cenikId} (${naziv}, STRM ${strmId})`, user, 'CENIKGL');
  }

  return { ok: true, cenikId };
}

/**
 * Kopiranje celotnega cenika (CENIKGL + CENIKVR + CENIKVR_VR) z opcijskim faktorjem za CENA1 / CENA2.
 * Port iz DataCenikGl.KopirajCenik.
 */
async function copyCenik(sourceCenikId, opts = {}, user = null) {
  const srcId = toInt(sourceCenikId, 0);
  if (srcId <= 0) return { ok: false, errors: ['Izvorni cenik ni veljaven.'] };

  const srcGl = await queryRunner.queryOne(
    'SELECT * FROM CENIKGL WHERE CENIK_ID = :srcId',
    { srcId },
    { db: 'GASTRO' }
  );
  if (!srcGl) return { ok: false, errors: [`Cenik [${srcId}] ne obstaja.`] };

  const targetStrmId = toInt(opts.targetStrmId, toInt(srcGl.STROSKOVNO_ID, 0));
  const targetDatum = toDateOnly(opts.targetDatum) || toDateOnly(new Date());
  const targetNaziv = String(opts.targetNaziv || srcGl.NAZIV || '').trim().slice(0, 20);
  const faktor1 = toNum(opts.faktor1, 1) || 1;
  const faktor2 = toNum(opts.faktor2, 1) || 1;

  if (targetStrmId <= 0) return { ok: false, errors: ['Ciljno stroškovno mesto je obvezno.'] };
  if (!targetNaziv) return { ok: false, errors: ['Naziv novega cenika je obvezen.'] };

  const maxRow = await queryRunner.queryOne('SELECT COALESCE(MAX(CENIK_ID), 0) AS MAXID FROM CENIKGL', {}, { db: 'GASTRO' });
  const newId = toInt(maxRow?.MAXID, 0) + 1;
  const osebaId = toInt(user?.osebaId || user?.id, 0) || null;
  const now = new Date();

  await queryRunner.execute(
    `INSERT INTO CENIKGL (
       CENIK_ID, STROSKOVNO_ID, DATUM, NAZIV, OPISCENIKA,
       REKLAMA1, REKLAMA2, REKLAMA3, TIP_CENIKA, PARTNER_ID,
       UPDATE_OSEBA, UPDATE_DATUM
     ) VALUES (
       :newId, :targetStrmId, :targetDatum, :targetNaziv, :opis,
       :reklama1, :reklama2, :reklama3, :tipCenika, :partnerId,
       :osebaId, :now
     )`,
    {
      newId,
      targetStrmId,
      targetDatum,
      targetNaziv,
      opis: srcGl.OPISCENIKA || null,
      reklama1: srcGl.REKLAMA1 || null,
      reklama2: srcGl.REKLAMA2 || null,
      reklama3: srcGl.REKLAMA3 || null,
      tipCenika: toInt(srcGl.TIP_CENIKA, 1),
      partnerId: toNullableInt(srcGl.PARTNER_ID),
      osebaId,
      now
    },
    { db: 'GASTRO' }
  );

  // Kopiraj CENIKVR
  const srcVr = await queryRunner.query('SELECT * FROM CENIKVR WHERE CENIK_ID = :srcId', { srcId }, { db: 'GASTRO' });
  for (const v of srcVr) {
    const newCena1 = v.CENA1 !== null && v.CENA1 !== undefined ? round4(toNum(v.CENA1, 0) * faktor1) : null;
    const newCena2 = v.CENA2 !== null && v.CENA2 !== undefined ? round4(toNum(v.CENA2, 0) * faktor2) : null;
    const newIzvorStrm = toInt(v.IZVOR_STRM_ID, 0) === toInt(srcGl.STROSKOVNO_ID, 0)
      ? targetStrmId
      : toNullableInt(v.IZVOR_STRM_ID);
    const newIzvorPrih = toInt(v.IZVOR_PRIHODEK_ID, 0) === toInt(srcGl.STROSKOVNO_ID, 0)
      ? targetStrmId
      : toNullableInt(v.IZVOR_PRIHODEK_ID);

    await queryRunner.execute(
      `INSERT INTO CENIKVR (
         CENIK_ID, NIVO4_ID, STROSKOVNO_ID, DATUM, NAZIV_ZA_RAC, NAZIV, PLU,
         VALUTA1_ID, CENA1, VALUTA2_ID, CENA2, VALUTA3_ID, CENA3, VALUTA4_ID, CENA4,
         TARIFA_ID, NIVO1_ID, NIVO2_ID, VRSTA_CENE, CENA5,
         IZVOR_STRM_ID, PAKET, TISKALNIK, BAZENITEM, WEBP, IZVOR_PRIHODEK_ID
       ) VALUES (
         :newId, :nivo4Id, :targetStrmId, :targetDatum, :nazivZaRac, :naziv, :plu,
         :valuta1, :cena1, :valuta2, :cena2, :valuta3, :cena3, :valuta4, :cena4,
         :tarifaId, :nivo1Id, :nivo2Id, :vrstaCene, :cena5,
         :izvorStrmId, :paket, :tiskalnik, :bazenItem, :webp, :izvorPrihodekId
       )`,
      {
        newId,
        nivo4Id: toInt(v.NIVO4_ID, 0),
        targetStrmId,
        targetDatum,
        nazivZaRac: String(v.NAZIV_ZA_RAC || '').slice(0, 20),
        naziv: String(v.NAZIV || '').slice(0, 50),
        plu: toNullableInt(v.PLU),
        valuta1: toNullableInt(v.VALUTA1_ID),
        cena1: newCena1,
        valuta2: toNullableInt(v.VALUTA2_ID),
        cena2: newCena2,
        valuta3: toNullableInt(v.VALUTA3_ID),
        cena3: v.CENA3 ?? null,
        valuta4: toNullableInt(v.VALUTA4_ID),
        cena4: v.CENA4 ?? null,
        tarifaId: toNullableInt(v.TARIFA_ID),
        nivo1Id: toNullableInt(v.NIVO1_ID),
        nivo2Id: toNullableInt(v.NIVO2_ID),
        vrstaCene: v.VRSTA_CENE || '03',
        cena5: v.CENA5 ?? null,
        izvorStrmId: newIzvorStrm,
        paket: toInt(v.PAKET, 0),
        tiskalnik: toInt(v.TISKALNIK, 0),
        bazenItem: v.BAZENITEM || null,
        webp: toNullableInt(v.WEBP),
        izvorPrihodekId: newIzvorPrih
      },
      { db: 'GASTRO' }
    );
  }

  // Kopiraj CENIKVR_VR
  const srcVrVr = await queryRunner.query('SELECT * FROM CENIKVR_VR WHERE CENIK_ID = :srcId', { srcId }, { db: 'GASTRO' });
  for (const s of srcVrVr) {
    const newCena1 = s.CENA1 !== null && s.CENA1 !== undefined ? round4(toNum(s.CENA1, 0) * faktor1) : 0;
    const newCena2 = s.CENA2 !== null && s.CENA2 !== undefined ? round4(toNum(s.CENA2, 0) * faktor2) : 0;
    const newIzvorStrm = toInt(s.IZVOR_STRM_ID, 0) === toInt(srcGl.STROSKOVNO_ID, 0)
      ? targetStrmId
      : (toInt(s.IZVOR_STRM_ID, 0) || targetStrmId);
    const newIzvorPrih = toInt(s.IZVOR_PRIHODEK_ID, 0) === toInt(srcGl.STROSKOVNO_ID, 0)
      ? targetStrmId
      : toNullableInt(s.IZVOR_PRIHODEK_ID);

    await queryRunner.execute(
      `INSERT INTO CENIKVR_VR (
         CENIK_ID, CENIKVRNIVO4_ID, NIVO4_ID, KOLICINA,
         VALUTA1_ID, CENA1, VALUTA2_ID, CENA2,
         POPUST_DANE, IZVOR_STRM_ID, VRSTA_CENE, ZAP_MESTO, IZVOR_PRIHODEK_ID
       ) VALUES (
         :newId, :cenikVrNivo4Id, :nivo4Id, :kolicina,
         :valuta1, :cena1, :valuta2, :cena2,
         :popustDane, :izvorStrmId, :vrstaCene, :zapMesto, :izvorPrihodekId
       )`,
      {
        newId,
        cenikVrNivo4Id: toInt(s.CENIKVRNIVO4_ID, 0),
        nivo4Id: toInt(s.NIVO4_ID, 0),
        kolicina: toNum(s.KOLICINA, 1),
        valuta1: toNullableInt(s.VALUTA1_ID),
        cena1: newCena1,
        valuta2: toNullableInt(s.VALUTA2_ID),
        cena2: newCena2,
        popustDane: toInt(s.POPUST_DANE, 0),
        izvorStrmId: newIzvorStrm,
        vrstaCene: s.VRSTA_CENE || '03',
        zapMesto: toNullableInt(s.ZAP_MESTO),
        izvorPrihodekId: newIzvorPrih
      },
      { db: 'GASTRO' }
    );
  }

  await logCenikKronologija(`Kopiran cenik ${srcId} -> ${newId} (${targetNaziv}, STRM ${targetStrmId}, vrstic: ${srcVr.length})`, user, 'CENIKGL');
  return { ok: true, cenikId: newId, copiedVr: srcVr.length, copiedVrVr: srcVrVr.length };
}

// ---------------------------------------------------------------------------
// Vrstica cenika (CENIKVR) + paketna sestava (CENIKVR_VR)
// ---------------------------------------------------------------------------

/**
 * Ob izbiri NIVO4 v vrstici cenika samodejno napolni atribute iz NIVO4, EMEREDAT, TARIFA
 * ter določi privzeti IZVOR_STRM_ID (ModelIzvorStrm / STRM_IZVOR).
 */
async function resolveNivo4ForCenikVr(cenikId, nivo4Id) {
  const cId = toInt(cenikId, 0);
  const nId = toInt(nivo4Id, 0);
  if (nId <= 0) return { ok: false, error: 'NIVO4_ID mora biti pozitiven.' };

  const [art, glava] = await Promise.all([
    queryRunner.queryOne(
      `SELECT
         N.NIVO4_ID, N.NAZIV, N.NAZIV_ZA_RAC, N.PLU_CODE,
         N.ENOTA_MERE_ID, COALESCE(EM.NAZIV, EM.ENOTA_NAZIV, '') AS EM_NAZIV,
         N.TARIFA_ID, COALESCE(T.DAVEK_PROC, 0) AS DAVEK_PROC, COALESCE(T.NAZIV, '') AS TARIFA_NAZIV,
         N.NIVO1_ID, N.NIVO2_ID, N.NIVO3_ID, N.NACIN_PRODAJE, N.PAKET, N.IZPIS_NAROCILA,
         N.POLNJENJE, N.SIFRA_RECEPTURE
       FROM NIVO4 N
       LEFT JOIN EMEREDAT EM ON EM.EMERE_ID = N.ENOTA_MERE_ID
       LEFT JOIN TARIFA T ON T.TARIFA_ID = N.TARIFA_ID
       WHERE N.NIVO4_ID = :nId`,
      { nId },
      { db: 'GASTRO' }
    ),
    cId > 0
      ? queryRunner.queryOne('SELECT CENIK_ID, STROSKOVNO_ID, DATUM FROM CENIKGL WHERE CENIK_ID = :cId', { cId }, { db: 'GASTRO' })
      : Promise.resolve(null)
  ]);

  if (!art) return { ok: false, error: `Artikel NIVO4 [${nId}] ne obstaja.` };

  const rules = getCenikiIniRules();
  const glStrmId = toInt(glava?.STROSKOVNO_ID, 0);
  let izvorStrmId = glStrmId;

  // ModelIzvorStrm (1 = STRM glave, 2/3 = tabela STRM_IZVOR po NIVO2/NIVO3/NIVO4)
  if (glStrmId > 0 && rules.modelIzvorStrm >= 2) {
    try {
      const izRow = await queryRunner.queryOne(
        `SELECT IZVOR_STRM_ID
         FROM STRM_IZVOR
         WHERE STR_MESTO_ID = :glStrmId
           AND (NIVO4_ID = :nId OR NIVO3_ID = :n3 OR NIVO2_ID = :n2)
         ORDER BY CASE WHEN NIVO4_ID = :nId THEN 1 WHEN NIVO3_ID = :n3 THEN 2 ELSE 3 END`,
        { glStrmId, nId, n3: toInt(art.NIVO3_ID, 0), n2: toInt(art.NIVO2_ID, 0) },
        { db: 'GASTRO' }
      );
      if (toInt(izRow?.IZVOR_STRM_ID, 0) > 0) {
        izvorStrmId = toInt(izRow.IZVOR_STRM_ID, 0);
      }
    } catch (_) {
      // Tabela STRM_IZVOR morda ne obstaja v vsaki shemi
    }
  }

  const naziv = String(art.NAZIV || '').trim().slice(0, 50);
  const nazivZaRac = String(art.NAZIV_ZA_RAC || naziv).trim().slice(0, 20);

  return {
    ok: true,
    item: {
      NIVO4_ID: art.NIVO4_ID,
      NAZIV: naziv,
      NAZIV_ZA_RAC: nazivZaRac,
      PLU: toInt(art.PLU_CODE, 0) || '',
      EM_ID: art.ENOTA_MERE_ID ?? '',
      EM_NAZIV: art.EM_NAZIV || '',
      TARIFA_ID: art.TARIFA_ID ?? '',
      TARIFA_NAZIV: art.TARIFA_NAZIV || '',
      DAVEK_PROC: toNum(art.DAVEK_PROC, 0),
      NIVO1_ID: art.NIVO1_ID ?? null,
      NIVO2_ID: art.NIVO2_ID ?? null,
      NACIN_PRODAJE: toInt(art.NACIN_PRODAJE, 0),
      NACIN_PRODAJE_LABEL: NACIN_PRODAJE_LABELS[toInt(art.NACIN_PRODAJE, 0)] || String(art.NACIN_PRODAJE ?? ''),
      PAKET: toInt(art.PAKET, 0),
      VALUTA4_ID: toInt(art.IZPIS_NAROCILA, 0),
      IZVOR_STRM_ID: izvorStrmId || '',
      IZVOR_PRIHODEK_ID: glStrmId || '',
      SIFRA_RECEPTURE: toInt(art.SIFRA_RECEPTURE, 0)
    }
  };
}

async function loadCenikVrDetail(cenikId, nivo4Id = null) {
  const cId = toInt(cenikId, 0);
  const nId = toInt(nivo4Id, 0);
  if (cId <= 0) return null;

  const glava = await queryRunner.queryOne(
    `SELECT A.CENIK_ID, A.STROSKOVNO_ID, A.DATUM, A.NAZIV, B.NAZIV AS STRMNAZIV
     FROM CENIKGL A
     LEFT JOIN STR_MESTO B ON B.STR_MESTO_ID = A.STROSKOVNO_ID
     WHERE A.CENIK_ID = :cId`,
    { cId },
    { db: 'GASTRO' }
  );
  if (!glava) return null;

  const rules = getCenikiIniRules();
  const isEdit = nId > 0;
  let vrstica = null;
  let sestavaData = { rows: [], totals: { osnova: 0, ddv: 0, sCena1: 0, sCena2: 0 } };

  if (isEdit) {
    vrstica = await queryRunner.queryOne(
      `SELECT
         V.*,
         N.ENOTA_MERE_ID AS EM_ID,
         COALESCE(EM.NAZIV, EM.ENOTA_NAZIV, '') AS EM_NAZIV,
         N.NACIN_PRODAJE,
         N.SIFRA_RECEPTURE,
         COALESCE(T.DAVEK_PROC, 0) AS DAVEK_PROC,
         COALESCE(T.NAZIV, '') AS TARIFA_NAZIV,
         COALESCE(S1.NAZIV, '') AS IZVOR_STRM_NAZIV,
         COALESCE(S2.NAZIV, '') AS IZVOR_PRIHODEK_NAZIV
       FROM CENIKVR V
       LEFT JOIN NIVO4 N ON N.NIVO4_ID = V.NIVO4_ID
       LEFT JOIN EMEREDAT EM ON EM.EMERE_ID = N.ENOTA_MERE_ID
       LEFT JOIN TARIFA T ON T.TARIFA_ID = V.TARIFA_ID
       LEFT JOIN STR_MESTO S1 ON S1.STR_MESTO_ID = V.IZVOR_STRM_ID
       LEFT JOIN STR_MESTO S2 ON S2.STR_MESTO_ID = V.IZVOR_PRIHODEK_ID
       WHERE V.CENIK_ID = :cId AND V.NIVO4_ID = :nId`,
      { cId, nId },
      { db: 'GASTRO' }
    );

    if (!vrstica) return null;

    vrstica.DATUM_ISO = formatIsoDate(vrstica.DATUM);
    vrstica.NACIN_PRODAJE_LABEL = NACIN_PRODAJE_LABELS[toInt(vrstica.NACIN_PRODAJE, 0)] || String(vrstica.NACIN_PRODAJE ?? '');

    const rawVrVr = await queryRunner.query(
      `SELECT
         S.CENIK_ID, S.CENIKVRNIVO4_ID, S.NIVO4_ID, S.KOLICINA,
         S.VALUTA1_ID, S.CENA1, S.VALUTA2_ID, S.CENA2,
         S.POPUST_DANE, S.IZVOR_STRM_ID, S.VRSTA_CENE, S.ZAP_MESTO, S.IZVOR_PRIHODEK_ID,
         COALESCE(CV.NAZIV, N.NAZIV, '') AS NAZIV,
         COALESCE(CV.CENA1, 0) AS PRODAJNA_CENA1,
         COALESCE(CV.CENA2, 0) AS PRODAJNA_CENA2,
         COALESCE(T.DAVEK_PROC, 0) AS DAVEK_PROC,
         N.POLNJENJE,
         COALESCE(S1.NAZIV, '') AS IZVOR_STRM_NAZIV,
         COALESCE(S2.NAZIV, '') AS IZVOR_PRIHODEK_NAZIV
       FROM CENIKVR_VR S
       LEFT JOIN CENIKVR CV ON CV.CENIK_ID = S.CENIK_ID AND CV.NIVO4_ID = S.NIVO4_ID
       LEFT JOIN NIVO4 N ON N.NIVO4_ID = S.NIVO4_ID
       LEFT JOIN TARIFA T ON T.TARIFA_ID = COALESCE(CV.TARIFA_ID, N.TARIFA_ID)
       LEFT JOIN STR_MESTO S1 ON S1.STR_MESTO_ID = S.IZVOR_STRM_ID
       LEFT JOIN STR_MESTO S2 ON S2.STR_MESTO_ID = S.IZVOR_PRIHODEK_ID
       WHERE S.CENIK_ID = :cId AND S.CENIKVRNIVO4_ID = :nId
       ORDER BY COALESCE(S.ZAP_MESTO, 999999) ASC, S.NIVO4_ID ASC`,
      { cId, nId },
      { db: 'GASTRO' }
    );

    sestavaData = calcVrVrTotals(rawVrVr);
  } else {
    vrstica = {
      CENIK_ID: cId,
      NIVO4_ID: '',
      STROSKOVNO_ID: glava.STROSKOVNO_ID,
      DATUM: glava.DATUM,
      DATUM_ISO: formatIsoDate(glava.DATUM),
      NAZIV: '',
      NAZIV_ZA_RAC: '',
      PLU: '',
      EM_ID: '',
      EM_NAZIV: '',
      TARIFA_ID: '',
      TARIFA_NAZIV: '',
      DAVEK_PROC: 0,
      VALUTA1_ID: rules.privzetaValuta,
      CENA1: 0,
      VALUTA2_ID: rules.privzetaValuta,
      CENA2: 0,
      VALUTA4_ID: 0,
      CENA4: 0,
      VRSTA_CENE: rules.privzetaVrstaCene,
      IZVOR_STRM_ID: glava.STROSKOVNO_ID,
      IZVOR_STRM_NAZIV: glava.STRMNAZIV || '',
      IZVOR_PRIHODEK_ID: glava.STROSKOVNO_ID,
      IZVOR_PRIHODEK_NAZIV: glava.STRMNAZIV || '',
      NACIN_PRODAJE: 0,
      NACIN_PRODAJE_LABEL: '',
      PAKET: 0,
      TISKALNIK: 0,
      BAZENITEM: '',
      WEBP: '',
      SIFRA_RECEPTURE: 0
    };
  }

  return {
    isEdit,
    glava: decorateCenikGlRow(glava),
    vrstica,
    sestava: sestavaData.rows,
    sestavaTotals: sestavaData.totals,
    options: getCenikiOptions()
  };
}

async function saveCenikVr(cenikId, payload = {}, user = null) {
  const cId = toInt(cenikId, 0);
  if (cId <= 0) return { ok: false, errors: ['Neveljaven CENIK_ID.'] };

  const check = validateCenikVr(payload);
  if (!check.valid) return { ok: false, errors: check.errors };

  const glava = await queryRunner.queryOne(
    'SELECT CENIK_ID, STROSKOVNO_ID, DATUM FROM CENIKGL WHERE CENIK_ID = :cId',
    { cId },
    { db: 'GASTRO' }
  );
  if (!glava) return { ok: false, errors: [`Cenik [${cId}] ne obstaja.`] };

  const rules = getCenikiIniRules();
  const origNivo4Id = toInt(payload._origNivo4Id, 0);
  const isEdit = origNivo4Id > 0;
  const nivo4Id = toInt(payload.NIVO4_ID, 0);
  const keyChanged = isEdit && nivo4Id !== origNivo4Id;

  if (!isEdit || keyChanged) {
    // Ekvivalent DataNivo4LookUp.SifraZaFilter + UpostevajFilterCenik
    const cenikFilter = nivo4FilterService.buildNivo4ContextFilter('cenik');
    if (cenikFilter.upostevajFilterCenik) {
      const allowed = await nivo4FilterService.checkNivo4MatchesContext(nivo4Id, 'cenik', { db: 'GASTRO' });
      if (!allowed) {
        return {
          ok: false,
          errors: [`Artikel [${nivo4Id}] ni dovoljen v ceniku (ne ustreza filtru FilterCenik / DataNivo4LookUp.PostaviZaCenik).`]
        };
      }
    }

    const exists = await queryRunner.queryOne(
      'SELECT 1 AS X FROM CENIKVR WHERE CENIK_ID = :cId AND NIVO4_ID = :nivo4Id',
      { cId, nivo4Id },
      { db: 'GASTRO' }
    );
    if (exists) {
      return { ok: false, errors: [`Artikel [${nivo4Id}] je že vnesen v ta cenik.`] };
    }
  }

  // Pridobi NIVO1_ID / NIVO2_ID iz NIVO4 (če nista podana)
  const art = await queryRunner.queryOne(
    'SELECT NIVO1_ID, NIVO2_ID FROM NIVO4 WHERE NIVO4_ID = :nivo4Id',
    { nivo4Id },
    { db: 'GASTRO' }
  ).catch(() => null);

  const strmId = toInt(glava.STROSKOVNO_ID, 0);
  const datum = toDateOnly(payload.DATUM) || toDateOnly(glava.DATUM) || new Date();
  const naziv = String(payload.NAZIV || '').trim().slice(0, 50);
  const nazivZaRac = String(payload.NAZIV_ZA_RAC || '').trim().slice(0, 20);
  const plu = toNullableInt(payload.PLU);
  const valuta1 = toInt(payload.VALUTA1_ID, rules.privzetaValuta);
  const cena1 = round4(toNum(payload.CENA1, 0));
  const valuta2 = toInt(payload.VALUTA2_ID, rules.privzetaValuta);
  const cena2 = round4(toNum(payload.CENA2, 0));
  const valuta4 = toInt(payload.VALUTA4_ID, 0);
  const cena4 = toNum(payload.CENA4, 0);
  const tarifaId = toNullableInt(payload.TARIFA_ID);
  const vrstaCene = String(payload.VRSTA_CENE || rules.privzetaVrstaCene).trim().slice(0, 3) || '03';
  const izvorStrmRaw = toInt(payload.IZVOR_STRM_ID, 0);
  const izvorStrmId = izvorStrmRaw > 0 ? izvorStrmRaw : strmId;
  // Pravilo iz DataCenikVr.BeforePost: če je IZVOR_PRIHODEK_ID = 0 -> STROSKOVNO_ID
  const izvorPrihRaw = toInt(payload.IZVOR_PRIHODEK_ID, 0);
  const izvorPrihodekId = izvorPrihRaw > 0 ? izvorPrihRaw : strmId;
  const paket = toInt(payload.PAKET, 0);
  const tiskalnik = toInt(payload.TISKALNIK, 0);
  const bazenItem = String(payload.BAZENITEM || '').trim().slice(0, 15) || null;
  const webp = toNullableInt(payload.WEBP);
  const nivo1Id = toNullableInt(art?.NIVO1_ID);
  const nivo2Id = toNullableInt(art?.NIVO2_ID);

  if (isEdit) {
    const beforeVr = await queryRunner.queryOne(
      'SELECT * FROM CENIKVR WHERE CENIK_ID = :cId AND NIVO4_ID = :origNivo4Id',
      { cId, origNivo4Id },
      { db: 'GASTRO' }
    ).catch(() => null);
    await queryRunner.execute(
      `UPDATE CENIKVR
       SET NIVO4_ID = :nivo4Id,
           DATUM = :datum,
           NAZIV = :naziv,
           NAZIV_ZA_RAC = :nazivZaRac,
           PLU = :plu,
           VALUTA1_ID = :valuta1,
           CENA1 = :cena1,
           VALUTA2_ID = :valuta2,
           CENA2 = :cena2,
           VALUTA4_ID = :valuta4,
           CENA4 = :cena4,
           TARIFA_ID = :tarifaId,
           NIVO1_ID = :nivo1Id,
           NIVO2_ID = :nivo2Id,
           VRSTA_CENE = :vrstaCene,
           IZVOR_STRM_ID = :izvorStrmId,
           IZVOR_PRIHODEK_ID = :izvorPrihodekId,
           PAKET = :paket,
           TISKALNIK = :tiskalnik,
           BAZENITEM = :bazenItem,
           WEBP = :webp
       WHERE CENIK_ID = :cId AND NIVO4_ID = :origNivo4Id`,
      {
        nivo4Id, datum, naziv, nazivZaRac, plu,
        valuta1, cena1, valuta2, cena2, valuta4, cena4,
        tarifaId, nivo1Id, nivo2Id, vrstaCene, izvorStrmId, izvorPrihodekId,
        paket, tiskalnik, bazenItem, webp, cId, origNivo4Id
      },
      { db: 'GASTRO' }
    );
    if (keyChanged) {
      await queryRunner.execute(
        'UPDATE CENIKVR_VR SET CENIKVRNIVO4_ID = :nivo4Id WHERE CENIK_ID = :cId AND CENIKVRNIVO4_ID = :origNivo4Id',
        { nivo4Id, cId, origNivo4Id },
        { db: 'GASTRO' }
      ).catch(() => {});
      await queryRunner.execute(
        'UPDATE CENIKVR_VR SET NIVO4_ID = :nivo4Id WHERE CENIK_ID = :cId AND NIVO4_ID = :origNivo4Id',
        { nivo4Id, cId, origNivo4Id },
        { db: 'GASTRO' }
      ).catch(() => {});
    }
    await kronologijaService.logDetailedDiff({
      osebaId: toInt(user?.osebaId || user?.id, 0),
      prefix: `CENIKVR EDIT cenik=${cId} artikel=${nivo4Id} (${naziv})`,
      beforeRow: beforeVr,
      afterRow: {
        NIVO4_ID: nivo4Id, DATUM: datum,
        NAZIV: naziv, NAZIV_ZA_RAC: nazivZaRac, PLU: plu,
        VALUTA1_ID: valuta1, CENA1: cena1, VALUTA2_ID: valuta2, CENA2: cena2,
        VALUTA4_ID: valuta4, CENA4: cena4, TARIFA_ID: tarifaId,
        NIVO1_ID: nivo1Id, NIVO2_ID: nivo2Id, VRSTA_CENE: vrstaCene,
        IZVOR_STRM_ID: izvorStrmId, IZVOR_PRIHODEK_ID: izvorPrihodekId,
        PAKET: paket, TISKALNIK: tiskalnik, BAZENITEM: bazenItem, WEBP: webp
      },
      priorityFields: ['CENA1', 'CENA2', 'CENA4', 'TARIFA_ID', 'NAZIV', 'NAZIV_ZA_RAC', 'IZVOR_STRM_ID'],
      force: true
    }).catch(() => {});
  } else {
    await queryRunner.execute(
      `INSERT INTO CENIKVR (
         CENIK_ID, NIVO4_ID, STROSKOVNO_ID, DATUM, NAZIV_ZA_RAC, NAZIV, PLU,
         VALUTA1_ID, CENA1, VALUTA2_ID, CENA2, VALUTA4_ID, CENA4,
         TARIFA_ID, NIVO1_ID, NIVO2_ID, VRSTA_CENE,
         IZVOR_STRM_ID, PAKET, TISKALNIK, BAZENITEM, WEBP, IZVOR_PRIHODEK_ID
       ) VALUES (
         :cId, :nivo4Id, :strmId, :datum, :nazivZaRac, :naziv, :plu,
         :valuta1, :cena1, :valuta2, :cena2, :valuta4, :cena4,
         :tarifaId, :nivo1Id, :nivo2Id, :vrstaCene,
         :izvorStrmId, :paket, :tiskalnik, :bazenItem, :webp, :izvorPrihodekId
       )`,
      {
        cId, nivo4Id, strmId, datum, nazivZaRac, naziv, plu,
        valuta1, cena1, valuta2, cena2, valuta4, cena4,
        tarifaId, nivo1Id, nivo2Id, vrstaCene,
        izvorStrmId, paket, tiskalnik, bazenItem, webp, izvorPrihodekId
      },
      { db: 'GASTRO' }
    );
    await logCenikKronologija(`CENIKVR nov: cenik ${cId}, artikel ${nivo4Id}, cena1=${cena1}, cena2=${cena2}`, user, 'CENIKVR');
  }

  await touchCenikGlUpdate(cId, user);
  return { ok: true, cenikId: cId, nivo4Id };
}

async function deleteCenikVr(cenikId, nivo4Id, user = null) {
  const cId = toInt(cenikId, 0);
  const nId = toInt(nivo4Id, 0);
  if (cId <= 0 || nId <= 0) return { ok: false, errors: ['Neveljaven ključ vrstice cenika.'] };

  // Kaskadno briši paketno sestavo CENIKVR_VR (kjer je ta artikel nosilec ali sestavina v tem ceniku)
  await queryRunner.execute(
    'DELETE FROM CENIKVR_VR WHERE CENIK_ID = :cId AND (CENIKVRNIVO4_ID = :nId OR NIVO4_ID = :nId)',
    { cId, nId },
    { db: 'GASTRO' }
  );
  await queryRunner.execute(
    'DELETE FROM CENIKVR WHERE CENIK_ID = :cId AND NIVO4_ID = :nId',
    { cId, nId },
    { db: 'GASTRO' }
  );

  await touchCenikGlUpdate(cId, user);
  await logCenikKronologija(`CENIKVR izbrisan: cenik ${cId}, artikel ${nId}`, user, 'CENIKVR');
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Paketna sestava (CENIKVR_VR) — F2 omejen IZKLJUČNO na isti CENIKVR!
// ---------------------------------------------------------------------------

async function searchCenikVrItems(cenikId, excludeNivo4Id = 0, q = '', limit = 100) {
  const cId = toInt(cenikId, 0);
  const exId = toInt(excludeNivo4Id, 0);
  if (cId <= 0) return [];

  const dialect = queryRunner.getActiveDialect();
  const cleanQ = String(q || '').trim();
  const params = { cId, exId };
  let qClause = '';
  if (cleanQ) {
    params.qLike = `%${cleanQ.toUpperCase()}%`;
    qClause = ` AND (${dialect.castVarchar('V.NIVO4_ID', 30)} LIKE :qLike OR UPPER(COALESCE(V.NAZIV, '')) LIKE :qLike OR ${dialect.castVarchar('V.PLU', 30)} LIKE :qLike)`;
  }

  const baseSql = `
    SELECT
      V.NIVO4_ID AS ID,
      V.NAZIV,
      V.CENA1,
      V.CENA2,
      V.VALUTA1_ID,
      V.VALUTA2_ID,
      V.VRSTA_CENE,
      V.IZVOR_STRM_ID,
      V.IZVOR_PRIHODEK_ID,
      COALESCE(T.DAVEK_PROC, 0) AS DAVEK_PROC,
      N.POLNJENJE
    FROM CENIKVR V
    LEFT JOIN NIVO4 N ON N.NIVO4_ID = V.NIVO4_ID
    LEFT JOIN TARIFA T ON T.TARIFA_ID = COALESCE(V.TARIFA_ID, N.TARIFA_ID)
    WHERE V.CENIK_ID = :cId
      AND V.NIVO4_ID <> :exId
      AND COALESCE(V.PAKET, 0) = 0${qClause}
    ORDER BY V.NAZIV ASC, V.NIVO4_ID ASC
  `;

  const sql = typeof dialect.limitQuery === 'function' ? dialect.limitQuery(baseSql, limit) : baseSql;
  return queryRunner.query(sql, params, { db: 'GASTRO' });
}

async function saveCenikVrVr(cenikId, cenikVrNivo4Id, payload = {}, user = null) {
  const cId = toInt(cenikId, 0);
  const parentId = toInt(cenikVrNivo4Id, 0);
  const origSestavaNivo4Id = toInt(payload._origSestavaNivo4Id, 0);
  const isEdit = origSestavaNivo4Id > 0;
  const nivo4Id = toInt(payload.NIVO4_ID, 0);
  const keyChanged = isEdit && nivo4Id !== origSestavaNivo4Id;

  if (cId <= 0 || parentId <= 0) {
    return { ok: false, errors: ['Neveljaven cenik ali nadrejeni artikel.'] };
  }

  // Strogo pravilo: artikel MORA obstajati v istem CENIKVR in NE sme biti paket (PAKET = 0 ali NULL)!
  const inSameCenik = await queryRunner.queryOne(
    'SELECT NIVO4_ID, STROSKOVNO_ID, IZVOR_STRM_ID, IZVOR_PRIHODEK_ID, PAKET FROM CENIKVR WHERE CENIK_ID = :cId AND NIVO4_ID = :nivo4Id',
    { cId, nivo4Id },
    { db: 'GASTRO' }
  );

  const check = validateCenikVrVr(payload, {
    cenikVrNivo4Id: parentId,
    existsInSameCenikVr: Boolean(inSameCenik),
    targetIsPaket: Boolean(inSameCenik && toInt(inSameCenik.PAKET, 0) !== 0)
  });
  if (!check.valid) return { ok: false, errors: check.errors };

  if (!isEdit || keyChanged) {
    const dup = await queryRunner.queryOne(
      'SELECT 1 AS X FROM CENIKVR_VR WHERE CENIK_ID = :cId AND CENIKVRNIVO4_ID = :parentId AND NIVO4_ID = :nivo4Id',
      { cId, parentId, nivo4Id },
      { db: 'GASTRO' }
    );
    if (dup) {
      return { ok: false, errors: [`Artikel [${nivo4Id}] je že v paketni sestavi.`] };
    }
  }

  const rules = getCenikiIniRules();
  const kolicina = round4(toNum(payload.KOLICINA, 1));
  const valuta1 = toInt(payload.VALUTA1_ID, rules.privzetaValuta);
  const cena1 = round4(toNum(payload.CENA1, 0));
  const valuta2 = toInt(payload.VALUTA2_ID, rules.privzetaValuta);
  const cena2 = round4(toNum(payload.CENA2, 0));
  const popustDane = toInt(payload.POPUST_DANE, 0) ? 1 : 0;
  const izvorStrmId = toInt(payload.IZVOR_STRM_ID, 0);
  const izvorPrihRaw = toInt(payload.IZVOR_PRIHODEK_ID, 0);
  const izvorPrihodekId = izvorPrihRaw > 0
    ? izvorPrihRaw
    : (toInt(inSameCenik?.IZVOR_PRIHODEK_ID, 0) || toInt(inSameCenik?.STROSKOVNO_ID, 0) || null);
  const vrstaCene = String(payload.VRSTA_CENE || rules.privzetaVrstaCene).trim().slice(0, 3) || '03';
  const zapMesto = toNullableInt(payload.ZAP_MESTO);

  if (isEdit) {
    await queryRunner.execute(
      `UPDATE CENIKVR_VR
       SET NIVO4_ID = :nivo4Id,
           KOLICINA = :kolicina,
           VALUTA1_ID = :valuta1,
           CENA1 = :cena1,
           VALUTA2_ID = :valuta2,
           CENA2 = :cena2,
           POPUST_DANE = :popustDane,
           IZVOR_STRM_ID = :izvorStrmId,
           VRSTA_CENE = :vrstaCene,
           ZAP_MESTO = :zapMesto,
           IZVOR_PRIHODEK_ID = :izvorPrihodekId
       WHERE CENIK_ID = :cId AND CENIKVRNIVO4_ID = :parentId AND NIVO4_ID = :origSestavaNivo4Id`,
      {
        nivo4Id, kolicina, valuta1, cena1, valuta2, cena2,
        popustDane, izvorStrmId, vrstaCene, zapMesto, izvorPrihodekId,
        cId, parentId, origSestavaNivo4Id
      },
      { db: 'GASTRO' }
    );
  } else {
    await queryRunner.execute(
      `INSERT INTO CENIKVR_VR (
         CENIK_ID, CENIKVRNIVO4_ID, NIVO4_ID, KOLICINA,
         VALUTA1_ID, CENA1, VALUTA2_ID, CENA2,
         POPUST_DANE, IZVOR_STRM_ID, VRSTA_CENE, ZAP_MESTO, IZVOR_PRIHODEK_ID
       ) VALUES (
         :cId, :parentId, :nivo4Id, :kolicina,
         :valuta1, :cena1, :valuta2, :cena2,
         :popustDane, :izvorStrmId, :vrstaCene, :zapMesto, :izvorPrihodekId
       )`,
      {
        cId, parentId, nivo4Id, kolicina,
        valuta1, cena1, valuta2, cena2,
        popustDane, izvorStrmId, vrstaCene, zapMesto, izvorPrihodekId
      },
      { db: 'GASTRO' }
    );
  }

  await touchCenikGlUpdate(cId, user);
  await logCenikKronologija(`CENIKVR_VR shranjen: cenik ${cId}, paket ${parentId}, artikel ${nivo4Id}, kol=${kolicina}, cena1=${cena1}`, user, 'CENIKVR_VR');
  return { ok: true };
}

async function deleteCenikVrVr(cenikId, cenikVrNivo4Id, nivo4Id, user = null) {
  const cId = toInt(cenikId, 0);
  const parentId = toInt(cenikVrNivo4Id, 0);
  const nId = toInt(nivo4Id, 0);
  if (cId <= 0 || parentId <= 0 || nId <= 0) {
    return { ok: false, errors: ['Neveljaven ključ sestave.'] };
  }

  await queryRunner.execute(
    'DELETE FROM CENIKVR_VR WHERE CENIK_ID = :cId AND CENIKVRNIVO4_ID = :parentId AND NIVO4_ID = :nId',
    { cId, parentId, nId },
    { db: 'GASTRO' }
  );
  await touchCenikGlUpdate(cId, user);
  await logCenikKronologija(`CENIKVR_VR izbrisan: cenik ${cId}, paket ${parentId}, artikel ${nId}`, user, 'CENIKVR_VR');
  return { ok: true };
}

/**
 * Gumb "Sum" iz DialogCenikVr: sešteje S cena1 in S cena2 iz CENIKVR_VR in zapiše v CENIKVR.CENA1 / CENA2.
 */
async function applyVrVrSumToCenikVr(cenikId, cenikVrNivo4Id, user = null) {
  const cId = toInt(cenikId, 0);
  const parentId = toInt(cenikVrNivo4Id, 0);
  if (cId <= 0 || parentId <= 0) return { ok: false, errors: ['Neveljaven ključ vrstice cenika.'] };

  const rows = await queryRunner.query(
    'SELECT KOLICINA, CENA1, CENA2 FROM CENIKVR_VR WHERE CENIK_ID = :cId AND CENIKVRNIVO4_ID = :parentId',
    { cId, parentId },
    { db: 'GASTRO' }
  );
  const { totals } = calcVrVrTotals(rows);

  await queryRunner.execute(
    'UPDATE CENIKVR SET CENA1 = :c1, CENA2 = :c2 WHERE CENIK_ID = :cId AND NIVO4_ID = :parentId',
    { c1: totals.sCena1, c2: totals.sCena2, cId, parentId },
    { db: 'GASTRO' }
  );
  await touchCenikGlUpdate(cId, user);
  await logCenikKronologija(`CENIKVR Sum: cenik ${cId}, paket ${parentId} -> cena1=${totals.sCena1}, cena2=${totals.sCena2}`, user, 'CENIKVR');
  return { ok: true, cena1: totals.sCena1, cena2: totals.sCena2 };
}

// ---------------------------------------------------------------------------
// Napredna orodja za cenike (FormCenikPoNivo4, FormCenikEdit, FormKalkulacije)
// ---------------------------------------------------------------------------

function roundTo(val, decimals = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  const f = Math.pow(10, Math.max(0, Math.min(4, Number(decimals) || 0)));
  return Math.round((n + Number.EPSILON) * f) / f;
}

/**
 * Čist izračun marže, pribitka, faktorja in Food Cost % za kalkulacijo cenika (enotsko testirljiv).
 */
function calcMarginRow({ cena1 = 0, davekProc = 0, nabavnaCena = 0 } = {}) {
  const c1 = toNum(cena1, 0);
  const ddv = Math.max(0, toNum(davekProc, 0));
  const nab = Math.max(0, toNum(nabavnaCena, 0));
  const prodNeto = ddv > 0 ? round4(c1 / (1 + ddv / 100)) : round4(c1);
  const marzaEur = round4(prodNeto - nab);
  const foodCostPct = prodNeto > 0 ? roundTo((nab / prodNeto) * 100, 2) : 0;
  const marzaPct = prodNeto > 0 ? roundTo((marzaEur / prodNeto) * 100, 2) : 0;
  const pribitekPct = nab > 0 ? roundTo(((prodNeto - nab) / nab) * 100, 2) : 0;
  const faktor = nab > 0 ? roundTo(prodNeto / nab, 3) : 0;
  return {
    cena1: c1,
    davekProc: ddv,
    nabavnaCena: round4(nab),
    prodNeto,
    marzaEur,
    foodCostPct,
    marzaPct,
    pribitekPct,
    faktor,
    status: nab <= 0 ? 'NO_COST' : (marzaEur < 0 ? 'NEGATIVE' : (foodCostPct > 40 ? 'HIGH_FC' : 'OK'))
  };
}

/**
 * Pregled cen enega artikla NIVO4 čez vse cenike / stroškovna mesta (FormCenikPoNivo4).
 */
async function listCenikiByNivo4(nivo4Id, { onlyActive = true, datumOd = null } = {}) {
  const id = toInt(nivo4Id, 0);
  if (id <= 0) return { ok: false, error: 'Vnesite veljavno šifro artikla (NIVO4_ID).' };

  const article = await queryRunner
    .queryOne(
      `SELECT N.NIVO4_ID, N.NAZIV, N.TARIFA_ID, COALESCE(T.DAVEK_PROC, 0) AS DAVEK_PROC,
              COALESCE(EM.NAZIV, EM.ENOTA_NAZIV, '') AS EM_NAZIV
       FROM NIVO4 N
       LEFT JOIN TARIFA T ON T.TARIFA_ID = N.TARIFA_ID
       LEFT JOIN EMEREDAT EM ON EM.EMERE_ID = N.ENOTA_MERE_ID
       WHERE N.NIVO4_ID = :id`,
      { id },
      { db: 'GASTRO' }
    )
    .catch(() => null);
  if (!article) return { ok: false, error: `Artikel NIVO4 [${id}] ne obstaja.` };

  const dtOd = toDateOnly(datumOd);
  const params = { id };
  let whereExtra = '';
  if (onlyActive) {
    params.today = toDateOnly(new Date());
    whereExtra = ` AND (
      G.DATUM >= :today
      OR G.CENIK_ID = (
        SELECT MAX(C.CENIK_ID) FROM CENIKGL C
        WHERE C.DATUM <= :today AND C.STROSKOVNO_ID = G.STROSKOVNO_ID
      )
    ) AND COALESCE(S.V_UPORABI, 1) = 1`;
  } else if (dtOd) {
    params.dtOd = dtOd;
    whereExtra = ' AND G.DATUM >= :dtOd';
  }

  const rows = await queryRunner.query(
    `SELECT V.CENIK_ID, G.DATUM, G.NAZIV AS CENIK_NAZIV, G.STROSKOVNO_ID,
            COALESCE(S.NAZIV, '') AS STRM_NAZIV,
            V.NIVO4_ID, V.NAZIV, V.PLU, V.CENA1, V.CENA2, V.PAKET
     FROM CENIKVR V
     JOIN CENIKGL G ON G.CENIK_ID = V.CENIK_ID
     LEFT JOIN STR_MESTO S ON S.STR_MESTO_ID = G.STROSKOVNO_ID
     WHERE V.NIVO4_ID = :id${whereExtra}
     ORDER BY G.STROSKOVNO_ID ASC, G.DATUM DESC, V.CENIK_ID DESC`,
    params,
    { db: 'GASTRO' }
  );

  return {
    ok: true,
    article,
    rows: (rows || []).map((r) => ({
      ...r,
      DATUM_SLO: formatSloDate(r.DATUM)
    }))
  };
}

/**
 * Paketna posodobitev cene izbranega artikla NIVO4 v več cenikih hkrati (FormCenikPoNivo4.btnUpdateClick).
 */
async function bulkUpdatePriceAcrossCeniki({ nivo4Id, cenikIds = [], cena1 = null, cena2 = null } = {}, user = null) {
  const nId = toInt(nivo4Id, 0);
  const ids = (Array.isArray(cenikIds) ? cenikIds : [cenikIds])
    .map((x) => toInt(x, 0))
    .filter((x) => x > 0);
  if (nId <= 0) return { ok: false, errors: ['Manjka šifra artikla NIVO4_ID.'] };
  if (ids.length === 0) return { ok: false, errors: ['Označite vsaj en cenik za posodobitev.'] };

  const hasC1 = cena1 !== null && cena1 !== undefined && String(cena1).trim() !== '';
  const hasC2 = cena2 !== null && cena2 !== undefined && String(cena2).trim() !== '';
  if (!hasC1 && !hasC2) return { ok: false, errors: ['Vnesite novo vrednost za Cena 1 ali Cena 2.'] };

  const c1Val = hasC1 ? round4(toNum(cena1, -1)) : null;
  const c2Val = hasC2 ? round4(toNum(cena2, -1)) : null;
  if (hasC1 && c1Val < 0) return { ok: false, errors: ['Cena 1 ne sme biti negativna.'] };
  if (hasC2 && c2Val < 0) return { ok: false, errors: ['Cena 2 ne sme biti negativna.'] };

  let updated = 0;
  for (const cId of ids) {
    const sets = [];
    const binds = { cId, nId };
    if (hasC1) { sets.push('CENA1 = :c1'); binds.c1 = c1Val; }
    if (hasC2) { sets.push('CENA2 = :c2'); binds.c2 = c2Val; }
    const res = await queryRunner.execute(
      `UPDATE CENIKVR SET ${sets.join(', ')} WHERE CENIK_ID = :cId AND NIVO4_ID = :nId`,
      binds,
      { db: 'GASTRO' }
    );
    if ((res?.rowsAffected ?? 1) > 0) {
      updated++;
      await touchCenikGlUpdate(cId, user);
    }
  }

  await logCenikKronologija(
    `PO_ARTIKLU NIVO4=${nId} posodobljenih cenikov=${updated} (${hasC1 ? 'C1=' + c1Val : ''} ${hasC2 ? 'C2=' + c2Val : ''})`.trim(),
    user,
    'CENIKVR'
  );
  return { ok: true, updated };
}

/**
 * Hitri tabelarični Quick Edit (FormCenikEdit): shrani več spremenjenih vrstic (CENA1, CENA2, PLU) naenkrat.
 */
async function applyQuickEditCenik(cenikId, updates = [], user = null) {
  const cId = toInt(cenikId, 0);
  if (cId <= 0) return { ok: false, errors: ['Neveljaven CENIK_ID.'] };
  const list = Array.isArray(updates) ? updates : [];
  if (list.length === 0) return { ok: true, updated: 0 };

  let updated = 0;
  for (const row of list) {
    const nId = toInt(row.nivo4Id ?? row.NIVO4_ID, 0);
    if (nId <= 0) continue;
    const c1 = round4(toNum(row.cena1 ?? row.CENA1, 0));
    const c2 = round4(toNum(row.cena2 ?? row.CENA2, 0));
    const plu = toNullableInt(row.plu ?? row.PLU);
    if (c1 < 0 || c2 < 0) continue;
    await queryRunner.execute(
      'UPDATE CENIKVR SET CENA1 = :c1, CENA2 = :c2, PLU = :plu WHERE CENIK_ID = :cId AND NIVO4_ID = :nId',
      { c1, c2, plu, cId, nId },
      { db: 'GASTRO' }
    );
    updated++;
  }

  if (updated > 0) {
    await touchCenikGlUpdate(cId, user);
    await logCenikKronologija(`QUICK_EDIT cenik=${cId}, posodobljenih vrstic=${updated}`, user, 'CENIKVR');
  }
  return { ok: true, updated };
}

/**
 * Predogled in izvedba masovne spremembe cen v ceniku za % faktor (DialogCenikFaktor).
 */
async function previewBulkFactorCenik(cenikId, { nivo1Id = 0, nivo2Id = 0, q = '', faktor1 = 1, faktor2 = 1, roundDecimals = 2 } = {}) {
  const detail = await loadCenikDetail(cenikId, { hideZero: false });
  if (!detail) return { ok: false, error: `Cenik [${cenikId}] ne obstaja.` };

  const f1 = toNum(faktor1, 1);
  const f2 = toNum(faktor2, 1);
  if (!Number.isFinite(f1) || f1 <= 0 || !Number.isFinite(f2) || f2 <= 0) {
    return { ok: false, error: 'Faktorja za ceno morata biti pozitivni števili (npr. 1.05 za +5 %).' };
  }

  const n1 = toInt(nivo1Id, 0);
  const n2 = toInt(nivo2Id, 0);
  const needle = String(q || '').trim().toLowerCase();

  const vrWithGroups = await queryRunner
    .query(
      `SELECT V.NIVO4_ID, V.NAZIV, V.CENA1, V.CENA2,
              COALESCE(V.NIVO1_ID, N.NIVO1_ID) AS NIVO1_ID,
              COALESCE(V.NIVO2_ID, N.NIVO2_ID) AS NIVO2_ID
       FROM CENIKVR V
       LEFT JOIN NIVO4 N ON N.NIVO4_ID = V.NIVO4_ID
       WHERE V.CENIK_ID = :cId
       ORDER BY V.NIVO4_ID ASC`,
      { cId: toInt(cenikId, 0) },
      { db: 'GASTRO' }
    )
    .catch(() => detail.vrstice || []);

  const matched = (vrWithGroups || []).filter((v) => {
    if (n1 > 0 && toInt(v.NIVO1_ID, 0) !== n1) return false;
    if (n2 > 0 && toInt(v.NIVO2_ID, 0) !== n2) return false;
    if (needle) {
      const hay = `${v.NIVO4_ID} ${v.NAZIV || ''}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  const dec = Math.max(0, Math.min(4, toInt(roundDecimals, 2)));
  const changes = matched.map((v) => {
    const oldC1 = toNum(v.CENA1, 0);
    const oldC2 = toNum(v.CENA2, 0);
    const newC1 = f1 !== 1 ? roundTo(oldC1 * f1, dec) : oldC1;
    const newC2 = f2 !== 1 ? roundTo(oldC2 * f2, dec) : oldC2;
    return {
      nivo4Id: toInt(v.NIVO4_ID, 0),
      naziv: v.NAZIV || '',
      oldC1,
      newC1,
      oldC2,
      newC2,
      changed: oldC1 !== newC1 || oldC2 !== newC2
    };
  }).filter((c) => c.changed);

  return {
    ok: true,
    glava: detail.glava,
    faktor1: f1,
    faktor2: f2,
    roundDecimals: dec,
    matchedCount: matched.length,
    changedCount: changes.length,
    changes
  };
}

async function applyBulkFactorCenik(cenikId, opts = {}, user = null) {
  const prev = await previewBulkFactorCenik(cenikId, opts);
  if (!prev.ok) return { ok: false, errors: [prev.error] };
  const cId = toInt(cenikId, 0);
  let updated = 0;
  for (const ch of prev.changes) {
    await queryRunner.execute(
      'UPDATE CENIKVR SET CENA1 = :c1, CENA2 = :c2 WHERE CENIK_ID = :cId AND NIVO4_ID = :nId',
      { c1: ch.newC1, c2: ch.newC2, cId, nId: ch.nivo4Id },
      { db: 'GASTRO' }
    );
    updated++;
  }
  if (updated > 0) {
    await touchCenikGlUpdate(cId, user);
    await logCenikKronologija(
      `FAKTOR cenik=${cId} (F1=${prev.faktor1}, F2=${prev.faktor2}, zaokr=${prev.roundDecimals}): spremenjenih vrstic=${updated}`,
      user,
      'CENIKVR'
    );
  }
  return { ok: true, updated, glava: prev.glava };
}

/**
 * Kalkulacija marže in Food Cost % za cenik (FormKalkulacije.pas):
 * primerja prodajno ceno brez DDV z nabavno ceno artikla (MATE_NCENE_GL) ali recepture (ARECEPT).
 */
async function loadCenikKalkulacija(cenikId, { skladStrmId = 0, samoZRecepturo = false } = {}) {
  const detail = await loadCenikDetail(cenikId, { hideZero: false });
  if (!detail) return null;

  const strm = toInt(skladStrmId, 0) || toInt(iniService.getIni('PARAMETRI', 'SKLADSTRM', 0), 0) || toInt(detail.glava.STROSKOVNO_ID, 0);
  const [strmList, rawRows] = await Promise.all([
    queryRunner
      .query('SELECT STR_MESTO_ID, NAZIV FROM STR_MESTO WHERE COALESCE(V_UPORABI,1) = 1 ORDER BY STR_MESTO_ID', {}, { db: 'GASTRO' })
      .catch(() => []),
    queryRunner
      .query(
        `SELECT V.NIVO4_ID, V.NAZIV, V.CENA1, V.CENA2, V.TARIFA_ID,
                COALESCE(T.DAVEK_PROC, 0) AS DAVEK_PROC,
                N.SIFRA_RECEPTURE,
                COALESCE(EM.NAZIV, EM.ENOTA_NAZIV, '') AS EM_NAZIV,
                COALESCE(M.NABAVNA_CENA, N.CENA, 0) AS DIR_NABAVNA_CENA,
                (
                  SELECT SUM(ABS(COALESCE(A.KOLICINA, 0)) * COALESCE(M2.NABAVNA_CENA, A.CENA, 0))
                  FROM ARECEPT A
                  LEFT JOIN MATE_NCENE_GL M2 ON M2.NIVO4_ID = A.NIVO4_ID AND M2.STR_MESTO_ID = :strm
                  WHERE A.RECEPTURA_ID = N.SIFRA_RECEPTURE
                    AND A.VELJA_DO IS NULL
                ) AS REC_NABAVNA_CENA
         FROM CENIKVR V
         LEFT JOIN NIVO4 N ON N.NIVO4_ID = V.NIVO4_ID
         LEFT JOIN TARIFA T ON T.TARIFA_ID = COALESCE(V.TARIFA_ID, N.TARIFA_ID)
         LEFT JOIN EMEREDAT EM ON EM.EMERE_ID = N.ENOTA_MERE_ID
         LEFT JOIN MATE_NCENE_GL M ON M.NIVO4_ID = V.NIVO4_ID AND M.STR_MESTO_ID = :strm
         WHERE V.CENIK_ID = :cId
         ORDER BY V.NIVO4_ID ASC`,
        { cId: toInt(cenikId, 0), strm },
        { db: 'GASTRO' }
      )
      .catch(() => [])
  ]);

  let rows = (rawRows || []).map((r) => {
    const hasRec = toInt(r.SIFRA_RECEPTURE, 0) > 0;
    const recCost = toNum(r.REC_NABAVNA_CENA, 0);
    const dirCost = toNum(r.DIR_NABAVNA_CENA, 0);
    const nabavnaCena = hasRec && recCost > 0 ? recCost : dirCost;
    const calc = calcMarginRow({
      cena1: r.CENA1,
      davekProc: r.DAVEK_PROC,
      nabavnaCena
    });
    return {
      NIVO4_ID: toInt(r.NIVO4_ID, 0),
      NAZIV: r.NAZIV || '',
      EM_NAZIV: r.EM_NAZIV || '',
      HAS_RECEPTURA: hasRec,
      SIFRA_RECEPTURE: toInt(r.SIFRA_RECEPTURE, 0),
      COST_SOURCE: hasRec && recCost > 0 ? 'Receptura' : (dirCost > 0 ? 'Skladišče/N4' : 'Manjka'),
      ...calc
    };
  });

  if (samoZRecepturo) {
    rows = rows.filter((r) => r.HAS_RECEPTURA);
  }

  const withCost = rows.filter((r) => r.nabavnaCena > 0 && r.prodNeto > 0);
  const avgFoodCostPct = withCost.length > 0
    ? roundTo(withCost.reduce((s, x) => s + x.foodCostPct, 0) / withCost.length, 2)
    : 0;

  return {
    glava: detail.glava,
    skladStrmId: strm,
    strmList,
    samoZRecepturo: Boolean(samoZRecepturo),
    rows,
    summary: {
      total: rows.length,
      negativeCount: rows.filter((r) => r.status === 'NEGATIVE').length,
      highFoodCostCount: rows.filter((r) => r.status === 'HIGH_FC').length,
      noCostCount: rows.filter((r) => r.status === 'NO_COST').length,
      avgFoodCostPct
    }
  };
}

module.exports = {
  getCenikiOptions,
  getCenikiIniRules,
  calcVrVrTotals,
  calcMarginRow,
  validateCenikGl,
  validateCenikVr,
  validateCenikVrVr,
  listAllCeniki,
  listActiveCeniki,
  loadCenikDetail,
  saveCenikGl,
  copyCenik,
  resolveNivo4ForCenikVr,
  loadCenikVrDetail,
  saveCenikVr,
  deleteCenikVr,
  searchCenikVrItems,
  saveCenikVrVr,
  deleteCenikVrVr,
  applyVrVrSumToCenikVr,
  listCenikiByNivo4,
  bulkUpdatePriceAcrossCeniki,
  applyQuickEditCenik,
  previewBulkFactorCenik,
  applyBulkFactorCenik,
  loadCenikKalkulacija,
  formatIsoDate,
  formatSloDate
};
