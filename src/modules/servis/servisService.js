'use strict';

const { queryRunner, dbManager, iniService, kronologijaService } = require('@ros/core');

function toInt(val, def = 0) {
  if (val === undefined || val === null || val === '') return def;
  const n = parseInt(String(val).trim(), 10);
  return Number.isFinite(n) ? n : def;
}

async function safeLog(user, opis) {
  await kronologijaService
    .logKronologija({
      osebaId: toInt(user?.osebaId || user?.id, 0),
      opis: String(opis || '').slice(0, 240),
      force: true
    })
    .catch(() => {});
}

function limitSql(sql, n = 100) {
  const dialect = dbManager.getActiveDialect();
  return typeof dialect.limitQuery === 'function' ? dialect.limitQuery(sql, n) : sql;
}

/**
 * 1. Kontrola receptur (port MainSifranti Kontrolareceptur1Click, AutoCreateRecepture1Click, BrisanjeNIVO4izvrsticreceptur1Click).
 */
async function diagnoseRecepture() {
  const [recursions, orphanNivo4, missingGrecept, zeroPrice] = await Promise.all([
    queryRunner
      .query(
        limitSql(
          `SELECT A.RECEPTURA_ID, COALESCE(G.NAZIV, '') AS RECEPTURA_NAZIV, A.NIVO4_ID, A.KOLICINA
           FROM ARECEPT A
           LEFT JOIN GRECEPT G ON G.RECEPTURA_ID = A.RECEPTURA_ID
           WHERE A.NIVO4_ID = A.RECEPTURA_ID
              OR EXISTS (SELECT 1 FROM NIVO4 N WHERE N.SIFRA_RECEPTURE = A.RECEPTURA_ID AND N.NIVO4_ID = A.NIVO4_ID)`
        ),
        {},
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query(
        limitSql(
          `SELECT A.RECEPTURA_ID, COALESCE(G.NAZIV, '') AS RECEPTURA_NAZIV, A.NIVO4_ID, A.KOLICINA
           FROM ARECEPT A
           LEFT JOIN GRECEPT G ON G.RECEPTURA_ID = A.RECEPTURA_ID
           WHERE A.NIVO4_ID NOT IN (SELECT NIVO4_ID FROM NIVO4)`
        ),
        {},
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query(
        limitSql(
          `SELECT N.NIVO4_ID, N.SIFRA_RECEPTURE, N.NAZIV
           FROM NIVO4 N
           WHERE COALESCE(N.SIFRA_RECEPTURE, 0) <> 0
             AND N.SIFRA_RECEPTURE NOT IN (SELECT RECEPTURA_ID FROM GRECEPT)`
        ),
        {},
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query(
        limitSql(
          `SELECT A.RECEPTURA_ID, COALESCE(G.NAZIV, '') AS RECEPTURA_NAZIV, A.NIVO4_ID,
                  COALESCE(N.NAZIV, '') AS SESTAVINA_NAZIV, A.KOLICINA
           FROM ARECEPT A
           LEFT JOIN GRECEPT G ON G.RECEPTURA_ID = A.RECEPTURA_ID
           LEFT JOIN NIVO4 N ON N.NIVO4_ID = A.NIVO4_ID
           WHERE A.VELJA_DO IS NULL AND COALESCE(A.CENA, 0) = 0`
        ),
        {},
        { db: 'GASTRO' }
      )
      .catch(() => [])
  ]);

  return {
    recursions: recursions || [],
    orphanNivo4: orphanNivo4 || [],
    missingGrecept: missingGrecept || [],
    zeroPrice: zeroPrice || []
  };
}

/**
 * 2. Kontrola sestave jedilnih listov (port FormKontrolaSestave.dfm).
 */
async function diagnoseJedilniListi() {
  const selfRef = await queryRunner
    .query(
      limitSql(
        `SELECT JV.JEDILNI_ID, JG.DATUM, JG.STR_MESTO_ID, JG.NAZIV AS JEDILNI_NAZIV,
                JV.NIVO4_ID, COALESCE(N.NAZIV, '') AS ARTIKEL_NAZIV, JV.KOLICINA
         FROM JEDILNI_VR JV
         JOIN JEDILNI_GL JG ON JG.JEDILNI_ID = JV.JEDILNI_ID
         LEFT JOIN NIVO4 N ON N.NIVO4_ID = JV.NIVO4_ID
         WHERE JV.NIVO4_ID = JG.VEZA_NIVO4_ID
         ORDER BY JG.DATUM DESC`
      ),
      {},
      { db: 'GASTRO' }
    )
    .catch(() => []);
  return { selfRef: selfRef || [] };
}

/**
 * 3. Diagnostika Cenikov in NIVO4 (PLU/NIVO1/NIVO2 neusklajenost, neaktivni V_UPORABI=2 v cenikih, tarife NIVO4 vs NIVO3, manjkajoči NIVO5).
 */
async function diagnoseCenikiAndNivo4() {
  const [inactiveInCenik, pluMismatch, tarifaMismatch, missingNivo5] = await Promise.all([
    queryRunner
      .query(
        limitSql(
          `SELECT V.CENIK_ID, COALESCE(G.NAZIV, '') AS CENIK_NAZIV, V.NIVO4_ID, V.NAZIV, V.CENA1
           FROM CENIKVR V
           JOIN NIVO4 N ON N.NIVO4_ID = V.NIVO4_ID
           LEFT JOIN CENIKGL G ON G.CENIK_ID = V.CENIK_ID
           WHERE N.V_UPORABI = 2`
        ),
        {},
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .queryOne(
        `SELECT COUNT(*) AS CNT
         FROM CENIKVR V
         JOIN NIVO4 N ON N.NIVO4_ID = V.NIVO4_ID
         WHERE COALESCE(V.PLU, -1) <> COALESCE(N.PLU_CODE, -1)
            OR COALESCE(V.NIVO1_ID, -1) <> COALESCE(N.NIVO1_ID, -1)
            OR COALESCE(V.NIVO2_ID, -1) <> COALESCE(N.NIVO2_ID, -1)`,
        {},
        { db: 'GASTRO' }
      )
      .catch(() => ({ CNT: 0 })),
    queryRunner
      .query(
        limitSql(
          `SELECT N.NIVO4_ID, N.NAZIV, N.NIVO3_ID,
                  N.TARIFA_ID AS N4_TARIFA, N3.TARIFA_ID AS N3_TARIFA,
                  N.NABAVNA_TARIFA_ID AS N4_NAB_TARIFA, N3.NABAVNA_TARIFA_ID AS N3_NAB_TARIFA
           FROM NIVO4 N
           JOIN NIVO3 N3 ON N3.NIVO3_ID = N.NIVO3_ID
           WHERE COALESCE(N.TARIFA_ID, -1) <> COALESCE(N3.TARIFA_ID, -1)
              OR COALESCE(N.NABAVNA_TARIFA_ID, -1) <> COALESCE(N3.NABAVNA_TARIFA_ID, -1)`
        ),
        {},
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .queryOne(
        `SELECT COUNT(*) AS CNT
         FROM NIVO4 N
         WHERE COALESCE(N.V_UPORABI, 1) = 1
           AND N.NIVO4_ID NOT IN (SELECT NIVO4_ID FROM NIVO4BAR)`,
        {},
        { db: 'GASTRO' }
      )
      .catch(() => ({ CNT: 0 }))
  ]);

  return {
    inactiveInCenik: inactiveInCenik || [],
    pluMismatchCount: toInt(pluMismatch?.CNT, 0),
    tarifaMismatch: tarifaMismatch || [],
    missingNivo5Count: toInt(missingNivo5?.CNT, 0)
  };
}

async function runFullDiagnostics() {
  const [recepture, jedilni, cenikiNivo4] = await Promise.all([
    diagnoseRecepture(),
    diagnoseJedilniListi(),
    diagnoseCenikiAndNivo4()
  ]);
  return { recepture, jedilni, cenikiNivo4 };
}

/**
 * Izvedba izbrane servisne obdelave (vedno z zapisom v KRONOLOGIJA).
 */
async function executeServisAction(actionKey, user = null) {
  const key = String(actionKey || '').trim().toLowerCase();
  const dialect = dbManager.getActiveDialect();
  const nowSql = dialect.isOracle ? 'SYSDATE' : 'GETDATE()';

  if (key === 'auto-create-recepture') {
    const res = await queryRunner.execute(
      `INSERT INTO GRECEPT (RECEPTURA_ID, NAZIV, DATUM, OPOMBA)
       SELECT DISTINCT N.SIFRA_RECEPTURE, N.NAZIV, ${nowSql}, 'ROS WEB AUTO INSERT'
       FROM NIVO4 N
       WHERE COALESCE(N.SIFRA_RECEPTURE, 0) <> 0
         AND N.SIFRA_RECEPTURE NOT IN (SELECT RECEPTURA_ID FROM GRECEPT)`,
      {},
      { db: 'GASTRO' }
    );
    const affected = res?.rowsAffected ?? 0;
    await safeLog(user, `SERVIS AUTO_CREATE_RECEPTURE: kreiranih glav GRECEPT=${affected}`);
    return { ok: true, affected, message: `Ustvarjenih manjkajočih glav receptur (GRECEPT): ${affected}.` };
  }

  if (key === 'clean-recepture-errors') {
    const r1 = await queryRunner.execute(
      `DELETE FROM ARECEPT
       WHERE NIVO4_ID = RECEPTURA_ID
          OR NIVO4_ID NOT IN (SELECT NIVO4_ID FROM NIVO4)`,
      {},
      { db: 'GASTRO' }
    );
    const affected = r1?.rowsAffected ?? 0;
    await safeLog(user, `SERVIS CLEAN_ARECEPT: izbrisanih rekurzij/sirot=${affected}`);
    return { ok: true, affected, message: `Odstranjenih neveljavnih vrstic ARECEPT (rekurzije/sirote): ${affected}.` };
  }

  if (key === 'sync-cenik-plu-nivo') {
    const r1 = await queryRunner.execute(
      `UPDATE CENIKVR
       SET PLU = (SELECT B.PLU_CODE FROM NIVO4 B WHERE B.NIVO4_ID = CENIKVR.NIVO4_ID),
           NIVO1_ID = (SELECT B.NIVO1_ID FROM NIVO4 B WHERE B.NIVO4_ID = CENIKVR.NIVO4_ID),
           NIVO2_ID = (SELECT B.NIVO2_ID FROM NIVO4 B WHERE B.NIVO4_ID = CENIKVR.NIVO4_ID)
       WHERE EXISTS (SELECT 1 FROM NIVO4 B WHERE B.NIVO4_ID = CENIKVR.NIVO4_ID)`,
      {},
      { db: 'GASTRO' }
    );
    const affected = r1?.rowsAffected ?? 0;
    await safeLog(user, `SERVIS SYNC_CENIK_PLU_NIVO: posodobljenih vrstic CENIKVR=${affected}`);
    return { ok: true, affected, message: `Usklajenih vrstic CENIKVR (PLU, NIVO1, NIVO2): ${affected}.` };
  }

  if (key === 'clean-inactive-cenik') {
    const r1 = await queryRunner.execute(
      `DELETE FROM CENIKVR WHERE NIVO4_ID IN (SELECT NIVO4_ID FROM NIVO4 WHERE V_UPORABI = 2)`,
      {},
      { db: 'GASTRO' }
    );
    const affected = r1?.rowsAffected ?? 0;
    await safeLog(user, `SERVIS CLEAN_INACTIVE_CENIKVR: odstranjenih neaktivnih vrstic=${affected}`);
    return { ok: true, affected, message: `Odstranjenih vrstic CENIKVR z neaktivnim NIVO4 (V_UPORABI=2): ${affected}.` };
  }

  if (key === 'sync-nivo4-tarife-from-nivo3') {
    const r1 = await queryRunner.execute(
      `UPDATE NIVO4
       SET TARIFA_ID = (SELECT N3.TARIFA_ID FROM NIVO3 N3 WHERE N3.NIVO3_ID = NIVO4.NIVO3_ID),
           NABAVNA_TARIFA_ID = (SELECT N3.NABAVNA_TARIFA_ID FROM NIVO3 N3 WHERE N3.NIVO3_ID = NIVO4.NIVO3_ID),
           DATUM = ${nowSql}
       WHERE EXISTS (
         SELECT 1 FROM NIVO3 N3
         WHERE N3.NIVO3_ID = NIVO4.NIVO3_ID
           AND (COALESCE(N3.TARIFA_ID, -1) <> COALESCE(NIVO4.TARIFA_ID, -1)
             OR COALESCE(N3.NABAVNA_TARIFA_ID, -1) <> COALESCE(NIVO4.NABAVNA_TARIFA_ID, -1))
       )`,
      {},
      { db: 'GASTRO' }
    );
    const affected = r1?.rowsAffected ?? 0;
    await safeLog(user, `SERVIS SYNC_NIVO4_TARIFE_NIVO3: posodobljenih artiklov=${affected}`);
    return { ok: true, affected, message: `Usklajenih davčnih tarif NIVO4 iz NIVO3: ${affected} artiklov.` };
  }

  if (key === 'sync-nivo5-missing') {
    const r1 = await queryRunner.execute(
      `INSERT INTO NIVO4BAR (NIVO4_ID, BAR_CODE, NAZIV, PLU_CODE, POLNJENJE, PARTNER_ID, V_UPORABI)
       SELECT NIVO4_ID, COALESCE(BAR_CODE, '0000000000000'), NAZIV, PLU_CODE, COALESCE(POLNJENJE, 1), 0, 1
       FROM NIVO4
       WHERE COALESCE(V_UPORABI, 1) = 1
         AND NIVO4_ID NOT IN (SELECT NIVO4_ID FROM NIVO4BAR)`,
      {},
      { db: 'GASTRO' }
    );
    const affected = r1?.rowsAffected ?? 0;
    await safeLog(user, `SERVIS SYNC_NIVO5: vstavljenih vrstic NIVO4BAR=${affected}`);
    return { ok: true, affected, message: `Vstavljenih manjkajočih zapisov NIVO5 (NIVO4BAR): ${affected}.` };
  }

  return { ok: false, message: `Neznana servisna akcija: ${actionKey}` };
}

// ============================================================================
// PRENOSI: NIVO4 -> STORITVE RECEPCIJE & CENIK GIS -> HIS
// ============================================================================

async function previewPrenosNivo4Storitve({ nivo1Id = 0, q = '', limit = 150 } = {}) {
  const n1 = toInt(nivo1Id, 0);
  const needle = String(q || '').trim().toUpperCase();
  const params = {};
  const where = ['COALESCE(N.V_UPORABI, 1) = 1'];
  if (n1 > 0) {
    where.push('N.NIVO1_ID = :n1');
    params.n1 = n1;
  }
  if (needle) {
    const dialect = dbManager.getActiveDialect();
    where.push(`(UPPER(N.NAZIV) LIKE :q OR ${dialect.castVarchar('N.NIVO4_ID', 30)} LIKE :q)`);
    params.q = `%${needle}%`;
  }

  const [nivo4Rows, existingStoritve] = await Promise.all([
    queryRunner
      .query(
        limitSql(
          `SELECT N.NIVO4_ID, N.NAZIV, N.TARIFA_ID, N.NIVO1_ID, N.NIVO2_ID, N.KONTO_ID
           FROM NIVO4 N
           WHERE ${where.join(' AND ')}
           ORDER BY N.NIVO4_ID ASC`,
          limit
        ),
        params,
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query('SELECT STORITEV_ID, NAZIV, TARIFA_ID FROM STORITEV WHERE VRSTA_STORITVE = 8', {}, { db: 'DBRECEPC' })
      .catch(() => [])
  ]);

  const existingSet = new Set((existingStoritve || []).map((s) => toInt(s.STORITEV_ID, 0)));
  const items = (nivo4Rows || []).map((r) => ({
    ...r,
    existsInHis: existingSet.has(toInt(r.NIVO4_ID, 0))
  }));
  return {
    items,
    missingCount: items.filter((i) => !i.existsInHis).length,
    existingCount: items.filter((i) => i.existsInHis).length
  };
}

async function executePrenosNivo4Storitve(nivo4Ids = [], user = null) {
  const ids = (Array.isArray(nivo4Ids) ? nivo4Ids : [nivo4Ids])
    .map((x) => toInt(x, 0))
    .filter((x) => x > 0);
  if (ids.length === 0) return { ok: false, message: 'Označite vsaj en artikel NIVO4 za prenos v DBRECEPC.STORITEV.' };

  let inserted = 0;
  let skipped = 0;
  for (const id of ids) {
    const n4 = await queryRunner
      .queryOne('SELECT NIVO4_ID, NAZIV, TARIFA_ID, KONTO_ID FROM NIVO4 WHERE NIVO4_ID = :id', { id }, { db: 'GASTRO' })
      .catch(() => null);
    if (!n4) { skipped++; continue; }
    const ex = await queryRunner
      .queryOne('SELECT STORITEV_ID FROM STORITEV WHERE VRSTA_STORITVE = 8 AND STORITEV_ID = :id', { id }, { db: 'DBRECEPC' })
      .catch(() => null);
    if (ex) { skipped++; continue; }
    await queryRunner.execute(
      `INSERT INTO STORITEV (VRSTA_STORITVE, STORITEV_ID, NAZIV, TARIFA_ID, STS_AKT, ZZZS_ID)
       VALUES (8, :id, :naziv, :tarifaId, '0', 1)`,
      { id, naziv: String(n4.NAZIV || '').slice(0, 60), tarifaId: toInt(n4.TARIFA_ID, 0) || null },
      { db: 'DBRECEPC' }
    );
    inserted++;
  }

  await safeLog(user, `PRENOS NIVO4->STORITEV (vrsta 8): dodanih=${inserted}, preskocenih=${skipped}`);
  return { ok: true, inserted, skipped, message: `Prenesenih artiklov v DBRECEPC.STORITEV (Gastro): ${inserted} (preskočenih: ${skipped}).` };
}

/**
 * Predogled prenosa cenika GIS -> HIS (FormCenikGisHis.pas).
 */
async function previewCenikGisHis({ gisCenikId = 0, hisObratId = 0, pogodbaId = 999999 } = {}) {
  const defaults = {
    gisCenikId: toInt(gisCenikId, 0) || toInt(iniService.getIni('PARAMETRI', 'KopiGisCenikID', 0), 0),
    hisObratId: toInt(hisObratId, 0) || toInt(iniService.getIni('PARAMETRI', 'KopiHisCenikStrm', 0), 0),
    pogodbaId: toInt(pogodbaId, 999999) || 999999
  };
  if (defaults.gisCenikId <= 0) {
    return { ok: true, defaults, rows: [], summary: { total: 0, ready: 0 } };
  }

  const [gisRows, hisStoritve] = await Promise.all([
    queryRunner
      .query(
        `SELECT V.NIVO4_ID, V.NAZIV, V.CENA1, V.CENA2, V.TARIFA_ID, G.DATUM
         FROM CENIKVR V
         JOIN CENIKGL G ON G.CENIK_ID = V.CENIK_ID
         WHERE V.CENIK_ID = :cId AND COALESCE(V.CENA1, 0) > 0
         ORDER BY V.NIVO4_ID ASC`,
        { cId: defaults.gisCenikId },
        { db: 'GASTRO' }
      )
      .catch(() => []),
    queryRunner
      .query('SELECT STORITEV_ID FROM STORITEV WHERE VRSTA_STORITVE = 8', {}, { db: 'DBRECEPC' })
      .catch(() => [])
  ]);

  const hisSet = new Set((hisStoritve || []).map((s) => toInt(s.STORITEV_ID, 0)));
  const rows = (gisRows || []).map((r) => ({
    ...r,
    hasHisStoritev: hisSet.has(toInt(r.NIVO4_ID, 0))
  }));

  return {
    ok: true,
    defaults,
    rows,
    summary: {
      total: rows.length,
      ready: rows.filter((r) => r.hasHisStoritev).length,
      missingStoritev: rows.filter((r) => !r.hasHisStoritev).length
    }
  };
}

module.exports = {
  diagnoseRecepture,
  diagnoseJedilniListi,
  diagnoseCenikiAndNivo4,
  runFullDiagnostics,
  executeServisAction,
  previewPrenosNivo4Storitve,
  executePrenosNivo4Storitve,
  previewCenikGisHis
};
