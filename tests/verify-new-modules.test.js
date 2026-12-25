'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const iconv = require('iconv-lite');

const { getSifrantBySlug } = require('../src/services/sifrantiCatalog');
const { SIDEBAR_MENU_GROUPS } = require('../src/config/menuConfig');
const { createApp } = require('../src/app');

const bazenService = require('../src/modules/bazen/bazenService');
const mobileService = require('../src/modules/mobile/mobileModuleService');
const narocilaService = require('../src/modules/narocila-storitve/narocilaStoritveService');
const boniSlabitevService = require('../src/modules/boni/boniSlabitevService');
const kadrisService = require('../src/modules/kadris/kadrisUvozService');
const lojalnostService = require('../src/modules/lojalnost/lojalnostService');
const likvidacijaService = require('../src/modules/likvidacija/likvidacijaService');
const dnService = require('../src/modules/delovni-nalogi/delovniNalogiService');
const jedilniService = require('../src/modules/jedilni-listi/jedilniListiService');

test('1. Vseh 9 novih sklopov je registriranih v levem meniju (menuConfig.js) in v katalogu šifrantov (@ros/skupni)', () => {
  const expectedMenuKeys = [
    'mnuBazen',
    'mnuMobile',
    'mnuNarocilaStoritve',
    'mnuBoni',
    'mnuKadris',
    'mnuLojalnost',
    'mnuLikvidacija',
    'mnuDelovniNalogi',
    'mnuJedilniListi'
  ];
  const groupKeys = new Set(SIDEBAR_MENU_GROUPS.map((g) => g.menuKey));
  for (const mk of expectedMenuKeys) {
    assert.ok(groupKeys.has(mk), `Menijska skupina ${mk} mora obstajati v menuConfig.js`);
  }

  // Kasa & Mobile meni mora vsebovati vseh 9 prvotnih Mobile postavk + 3 Kasa/Gastro šifrante (skupaj 12)
  const mnuMobile = SIDEBAR_MENU_GROUPS.find((g) => g.menuKey === 'mnuMobile');
  assert.equal(mnuMobile.items.length, 12);
  for (const href of [
    '/moduli/mobile/prodajna-mesta',
    '/moduli/mobile/hitre-tipke',
    '/moduli/mobile/web-print',
    '/moduli/mobile/aktivacija',
    '/sifranti/mobile-naprave',
    '/sifranti/mobile-placila',
    '/sifranti/mobile-printer-naroc',
    '/sifranti/pos-tiskalniki',
    '/sifranti/pos-vrste-tiskalnikov',
    '/sifranti/vrste-placil',
    '/sifranti/np-makro',
    '/sifranti/pos-dodatki'
  ]) {
    assert.ok(mnuMobile.items.some((i) => i.href === href), `mnuMobile mora vsebovati ${href}`);
  }

  // Likvidacija meni mora imeti natanko 5 postavk kot na sliki priloge
  const mnuLikv = SIDEBAR_MENU_GROUPS.find((g) => g.menuKey === 'mnuLikvidacija');
  assert.equal(mnuLikv.items.length, 5);

  // Naročila storitve meni mora imeti natanko 2 postavki kot na sliki priloge
  const mnuNar = SIDEBAR_MENU_GROUPS.find((g) => g.menuKey === 'mnuNarocilaStoritve');
  assert.equal(mnuNar.items.length, 2);

  // Vsi novi 1-tabelni šifranti v @ros/skupni
  const requiredSlugs = [
    'mobile-naprave',
    'mobile-placila',
    'mobile-printer-naroc',
    'pos-tiskalniki',
    'pos-vrste-tiskalnikov',
    'klavzule',
    'boni',
    'lojalnost-br',
    'lojalnost-tip',
    'lojalnost-natakar',
    'likv-tip-faktur',
    'likv-besedila',
    'likv-vrste-prometa',
    'konti',
    'delovna-mesta',
    'dn-vrste',
    'dn-statusi'
  ];
  for (const slug of requiredSlugs) {
    const def = getSifrantBySlug(slug);
    assert.ok(def, `Šifrant "${slug}" mora obstajati v katalogu`);
  }

  const likvVp = getSifrantBySlug('likv-vrste-prometa');
  assert.deepEqual(likvVp.fixedWhere, { SKUPINA_PROMETA_ID: 10 });
  assert.equal(likvVp.autoMaxCol, 'VRSTA_PROMETA_ID');

  const mobilePl = getSifrantBySlug('mobile-placila');
  assert.ok(mobilePl.joins.some((j) => j.sql.includes('NACPLAC')), 'MOBILE_SETUP_PLACILA mora uporabljati tabelo NACPLAC');
});

test('2. Sklop 1 — Bazen (FormBazenKarte): validacija, paketno generiranje serijskih kart in Code128 SVG črtna koda', () => {
  const valid = bazenService.validateBazenKarta({
    BKARTA_ID: 998101,
    VRSTAKARTE: 3,
    AKTIVEN: 1,
    NIVO4_ID: 998401,
    CENA: 25.5,
    DATUM_OD: '2026-01-01',
    DATUM_DO: '2026-12-31'
  });
  assert.equal(valid.ok, true);

  const batch = bazenService.buildBatchCardIds({ odKarte: 998101, doKarte: 998105 });
  assert.equal(batch.ok, true);
  assert.deepEqual(batch.ids, [998101, 998102, 998103, 998104, 998105]);

  const svg = bazenService.buildCode128Svg('998101');
  assert.match(svg, /<svg\b/);
  assert.match(svg, /<rect\b/);

  // Opcijski datumski filter: privzeto DATUM_OD = date - 1, DATUM_DO = date + 30
  const defDates = bazenService.buildDefaultBazenDateFilter(new Date(2026, 11, 11)); // 11.12.2026
  assert.equal(defDates.datumOdIso, '2026-12-10');
  assert.equal(defDates.datumDoIso, '2027-01-10');
  assert.equal(defDates.datumOdSlo, '10.12.2026');
  assert.equal(defDates.datumDoSlo, '10.01.2027');
});

test('3. Sklop 2 — Mobile: MOBINI JSON parser/serializer, F7 brisanje ključa, paleta barv HT in Oracle/MSSQL verzije', () => {
  const raw = '{"mobini":[{"naziv":"TIPKE_POS_ID","vrednost":"998201","opis":"Hitre tipke čšž"},{"naziv":"TEST","vrednost":"1","opis":""}]}';
  const parsed = mobileService.parseMobIniJson(raw);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].naziv, 'TIPKE_POS_ID');
  assert.equal(parsed[0].opis, 'Hitre tipke čšž');

  const afterRemove = mobileService.removeMobIniKey(raw, 'TIPKE_POS_ID');
  const reparsed = mobileService.parseMobIniJson(typeof afterRemove === 'string' ? afterRemove : afterRemove.json);
  assert.equal(reparsed.length, 1);
  assert.equal(reparsed[0].naziv, 'TEST');

  const palette = mobileService.getHtColorPalette();
  assert.ok(palette.length >= 30);
  assert.match(mobileService.delphiColorToHex(1), /^#[0-9a-f]{6}$/i);

  const oraQ = mobileService.buildVerzijeQuery({ isOracle: true }, 'apk');
  const msQ = mobileService.buildVerzijeQuery({ isOracle: false }, 'apk');
  assert.match(oraQ.sql, /INSTR/i);
  assert.match(msQ.sql, /CHARINDEX/i);
});

test('4. Sklop 3 — Naročila storitve: izračun rabata, DDV in izhodne cene ter roka dobave', () => {
  const calc = narocilaService.calculateNarociloVrAmounts({
    KOLICINA: 2,
    VHODNA_CENA: 100,
    RABAT_PROCENT: 10,
    DAVEK_PROCENT: 22
  });
  // 2 * 100 = 200; rabat 10% = 20 -> osnova 180; DDV 22% od 180 = 39.60
  assert.equal(Number(calc.RABAT_ZNESEK.toFixed(2)), 20.00);
  assert.equal(Number(calc.IZHODNA_CENA.toFixed(2)), 180.00);
  assert.equal(Number(calc.DAVEK_ZNESEK.toFixed(2)), 39.60);

  const dokdaj = narocilaService.computeDatumDokdaj('2026-05-10', 7);
  assert.equal(narocilaService.formatIsoDate(dokdaj), '2026-05-17');
});

test('5. Sklop 4 — Boni slabitev (FormSlabitve): faktor oslabitve in simulacija nove osnove za davek', () => {
  const f = boniSlabitevService.parseSlabitevFactor('50');
  assert.equal(f.ok, true);
  assert.equal(f.faktor, 0.5);

  const saldo = boniSlabitevService.calculateSlabitevSaldo({ saldo: 80, faktor: 0.5 });
  assert.equal(Number(saldo.saldoFaktor ?? saldo.saldofaktor), 40);
  assert.equal(Number(saldo.razlika), 40);

  const sim = boniSlabitevService.calculateSlabitevSimulation({
    saldoprej: 100,
    slabitevprej: 50,
    saldonovi: 80,
    faktor: 0.5,
    datumOd: '2026-01-01',
    datumDo: '2026-12-31',
    distinctSdatumCount: 2
  });
  assert.equal(sim.saldofaktornovi, 40);
  assert.ok(Array.isArray(sim.memoLines) && sim.memoLines.length >= 4);
});

test('6. Sklop 5 — Kadris uvoz osebja (FormUvoz4pot): CP1250 CSV dekodiranje, diff s konflikti kartic in CP1250 izvoz', () => {
  const csvSample = 'MS;ID16ROS;IME;PRIIMEK;DAVCNA;AKTIVNOST\r\nMS998601;CARD_NEW_01;Špela;Černe;12345678;DA\r\nMS998602;CARD_DUP_99;Žan;Štrukelj;87654321;DA\r\n';
  const cp1250Buf = iconv.encode(csvSample, 'win1250');

  const parsed = kadrisService.parseKadrisCsv(cp1250Buf, { separator: ';', hasHeader: true, encoding: 'auto' });
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].ime, 'Špela');
  assert.equal(parsed.rows[0].priimek, 'Černe');
  assert.equal(parsed.rows[0].raw.IME, 'Špela');

  const existingOsebje = [
    { OSEBA_ID: 998601, KNJIG_SIFRA: 'MS998601', NAZIV: 'Špela Černe', KARTICA_ID: 'OLD_CARD_01', DAVCNAST: '12345678', V_UPORABI: 1 },
    { OSEBA_ID: 777, KNJIG_SIFRA: 'MS_OTHER', NAZIV: 'Druga Oseba', KARTICA_ID: 'CARD_DUP_99', DAVCNAST: '11111111', V_UPORABI: 1 }
  ];

  const diff = kadrisService.computeKadrisDiff(parsed, existingOsebje, { prepisi: true });
  assert.equal(diff.summary.total, 2);
  assert.equal(diff.summary.matched, 1);
  assert.equal(diff.summary.collisions, 1);

  const exported = kadrisService.serializeKadrisCsvCp1250(parsed, existingOsebje);
  assert.ok(Buffer.isBuffer(exported.buffer));
  // Preveri, da v izvoženem CP1250 CSV ni UTF-8 BOM in so šumniki ohranjeni
  assert.notEqual(exported.buffer[0], 0xef);
  const decodedBack = iconv.decode(exported.buffer, 'win1250');
  assert.match(decodedBack, /OLD_CARD_01/);
  assert.match(decodedBack, /Špela/);
  assert.match(decodedBack, /Černe/);
});

test('7. Sklop 6 & 7 — Lojalnost (datumska prekrivanja, NIVOROS 1..4) in Likvidacija Vzorci (validacija & prekrivanja)', () => {
  const badLojal = lojalnostService.validateLojalnostRow({ TIP_LOJALNOSTI: '', NIVOROS: 9, SIFRAROS: 0 });
  assert.equal(badLojal.ok, false);

  const okLojal = lojalnostService.validateLojalnostRow({
    TIP_LOJALNOSTI: '1',
    NIVOROS: 4,
    SIFRAROS: 998401,
    BONITETNI_RAZRED: 1,
    DATUM_VELJA_OD: '2026-01-01',
    DATUM_VELJA_DO: '2026-12-31',
    PROCENT_POPUSTA: 15
  });
  assert.equal(okLojal.ok, true);
  assert.equal(lojalnostService.hasDateOverlap('2026-01-01', '2026-06-30', '2026-06-01', '2026-12-31'), true);
  assert.equal(lojalnostService.hasDateOverlap('2026-01-01', '2026-05-31', '2026-06-01', '2026-12-31'), false);

  const okVzorec = likvidacijaService.validateVzorec({
    PROJEKT_ID: '1',
    KONTO_ID: '412000',
    KONTO_PREDZNAK: '+',
    KONTO_BRDO: 'D',
    PKONTO_ID: '220000',
    PKONTO_PREDZNAK: '-',
    PKONTO_BRDO: 'B',
    OPIS_VZORCA: 'Vzorec likvidacije ČŠŽ'
  });
  assert.equal(okVzorec.ok, true);
});

test('8. Sklop 8 & 9 — Delovni nalogi (DN_ID številčenje + kalkulacija) in Jedilni listi (zaklep + rekurzivna granulacija receptur)', () => {
  assert.equal(dnService.formatDnId(998101, 'SN', 1, ''), 'SN00998101');
  assert.equal(dnService.formatDnId(998101, 'SN', 2, ''), '998101');
  assert.equal(dnService.formatDnId(998101, 'SN', 3, 'CUSTOM-1'), 'CUSTOM-1');

  const dnCalc = dnService.calculateDnVrAmounts({
    KOLICINA: 3,
    NETOCENA: 50,
    POPUST_PROC: 10,
    DAVEK_PROC: 22
  });
  assert.equal(Number(dnCalc.POPUST.toFixed(2)), 15.00);
  assert.equal(Number(dnCalc.NETOZNESEK.toFixed(2)), 135.00);
  assert.equal(Number(dnCalc.DAVEK.toFixed(2)), 29.70);
  assert.equal(Number(dnCalc.BRUTOZNESEK.toFixed(2)), 164.70);

  // Zaklepanje jedilnega lista (ZAKLENJENO = 2)
  assert.equal(jedilniService.isJedilnikLocked({ ZAKLENJENO: 2, DATUM: '2099-01-01' }, { user: { isAdmin: false } }), true);
  assert.equal(jedilniService.isJedilnikLocked({ ZAKLENJENO: 0, DATUM: '2099-01-01' }, { user: { isAdmin: false } }), false);

  // Rekurzivna granulacija receptur (Jed -> Polizdelek -> Surovine, z zaščito pred cikli)
  const menuLines = [
    { JEDILNI_ID: 1, NIVO4_ID: 100, NAZIV: 'Goveji golaž', KOLICINA: 1, KOL_PLAN: 1, ST_OBROKOV: 10, SIFRA_RECEPTURE: 100 }
  ];
  const recipeMap = new Map([
    [100, [
      { NIVO4_ID: 200, NAZIV: 'Osnova za golaž', KOLICINA: 0.5, SIFRA_RECEPTURE: 200 },
      { NIVO4_ID: 301, NAZIV: 'Govedina (kg)', KOLICINA: 0.2, SIFRA_RECEPTURE: 0 }
    ]],
    [200, [
      { NIVO4_ID: 302, NAZIV: 'Čebula (kg)', KOLICINA: 0.4, SIFRA_RECEPTURE: 0 },
      { NIVO4_ID: 301, NAZIV: 'Govedina (kg)', KOLICINA: 0.1, SIFRA_RECEPTURE: 0 }
    ]]
  ]);
  const granulated = jedilniService.granulateMenuRecipes(menuLines, recipeMap);
  assert.deepEqual(granulated.cyclesDetected, []);
  const govedina = granulated.items.find((r) => Number(r.NIVO4_ID) === 301);
  const cebula = granulated.items.find((r) => Number(r.NIVO4_ID) === 302);
  assert.ok(govedina && cebula, 'Receptura mora biti razčlenjena do osnovnih surovin');
  // Govedina: (0.2 + 0.5 * 0.1) = 0.25 na obrok * 10 obrokov = 2.5 kg
  assert.equal(Number(govedina.SKUPAJ_KOLICINA.toFixed(4)), 2.5);
  // Čebula: (0.5 * 0.4) = 0.20 na obrok * 10 obrokov = 2.0 kg
  assert.equal(Number(cebula.SKUPAJ_KOLICINA.toFixed(4)), 2.0);
});

test('9. HTTP E2E preizkus: vsi novi /moduli/* endpointi so priključeni v Express app in zaščiteni z avtentikacijo (brez 404)', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const protectedPaths = [
      '/moduli/bazen',
      '/moduli/mobile/prodajna-mesta',
      '/moduli/mobile/api/mobini/setup/0',
      '/moduli/mobile/hitre-tipke',
      '/moduli/mobile/web-print',
      '/moduli/mobile/aktivacija',
      '/moduli/narocila-storitve',
      '/moduli/boni-slabitev',
      '/moduli/kadris-uvoz',
      '/moduli/lojalnost',
      '/moduli/likvidacija/vzorci',
      '/moduli/delovni-nalogi',
      '/moduli/jedilni-listi',
      '/moduli/jedilni-listi/polnjenje',
      '/moduli/jedilni-listi/izpisi'
    ];

    for (const p of protectedPaths) {
      const res = await fetch(`${base}${p}`, { redirect: 'manual' });
      assert.equal(res.status, 302, `Pot ${p} mora vrniti 302 za neprijavljenega uporabnika (dobljeno ${res.status})`);
      assert.match(res.headers.get('location') || '', /^\/(login|setup)$/);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('10. Regresijski SQL paket (sql/regression_test_pack) vsebuje vse 4 skripte v čisti kodni tabeli EE8MSWIN1250 brez UTF-8 BOM', () => {
  const packDir = path.join(__dirname, '..', 'sql', 'regression_test_pack');
  const files = [
    '01_seed_test_data_oracle.sql',
    '01_seed_test_data_mssql.sql',
    '02_snapshot_and_compare.sql',
    '03_reset_for_rerun.sql',
    '04_cleanup_all_test_data.sql'
  ];

  for (const fname of files) {
    const full = path.join(packDir, fname);
    assert.equal(fs.existsSync(full), true, `Manjka regresijska SQL datoteka: ${fname}`);
    const buf = fs.readFileSync(full);
    assert.ok(buf.length > 500, `Regresijska SQL datoteka ${fname} je prazna ali prekratka`);

    // Stroga prepoved UTF-8 BOM (EF BB BF) in UTF-16 BOM
    const hasUtf8Bom = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    assert.equal(hasUtf8Bom, false, `Datoteka ${fname} NE SME imeti UTF-8 BOM!`);

    // Preveri, da vsebuje prave 1-bajtne CP1250 šumnike (npr. č=0xE8, š=0x9A, ž=0x9E, Č=0xC8, Š=0x8A, Ž=0x8E)
    const hasCp1250Sumnik = buf.some((b) => b === 0xe8 || b === 0x9a || b === 0x9e || b === 0xc8 || b === 0x8a || b === 0x8e);
    assert.equal(hasCp1250Sumnik, true, `Datoteka ${fname} mora biti shranjena v izvorni kodni tabeli EE8MSWIN1250 (CP1250)!`);

    const decoded = iconv.decode(buf, 'win1250');
    assert.match(decoded, /EE8MSWIN1250/);
  }
});

test('11. SharedSifrantiService pravilno uveljavi fixedWhere (SKUPINA_PROMETA_ID=10) in autoMaxCol pri Likvidacija Vrste prometa', async () => {
  const rosSkupni = require('@ros/skupni');
  const { getDialect } = require('@ros/core').dialect || { getDialect: () => ({ isOracle: true, castVarchar: (e) => `TO_CHAR(${e})`, limitQuery: (s) => s }) };
  const executedQueries = [];

  const mockRunner = {
    getActiveDialect: () => getDialect('ORACLE'),
    query: async (sql, binds) => {
      executedQueries.push({ type: 'query', sql, binds });
      return [{ SKUPINA_PROMETA_ID: 10, VRSTA_PROMETA_ID: 998, NAZIV: 'Likvidacija nabave ČŠŽ' }];
    },
    queryOne: async (sql, binds) => {
      executedQueries.push({ type: 'queryOne', sql, binds });
      return { NEXT_ID: 42 };
    },
    execute: async (sql, binds) => {
      executedQueries.push({ type: 'execute', sql, binds });
      return { rowsAffected: 1 };
    }
  };

  const svc = rosSkupni.createSharedSifrantiService({
    getDefBySlug: getSifrantBySlug,
    queryRunner: mockRunner,
    defaultDb: 'GASTRO'
  });

  const adminUser = { osebaId: 1, isAdmin: true, isXXL: true };
  const list = await svc.listSifrantRows('likv-vrste-prometa', {}, adminUser);
  assert.equal(list.length, 1);
  assert.match(executedQueries[0].sql, /T\.SKUPINA_PROMETA_ID = :fw_0/);
  assert.equal(executedQueries[0].binds.fw_0, 10);

  const saved = await svc.saveSifrantRow('likv-vrste-prometa', { NAZIV: 'Nova VP likvidacije', KONTO: '220000' }, false, adminUser);
  assert.equal(saved.SKUPINA_PROMETA_ID, 10);
  assert.equal(saved.VRSTA_PROMETA_ID, 42);
});

test('12. Mobile MOBINI CLOB JSON: lepo formatiranje (pretty-print), polni opisi > 150 znakov in veliki CLOB zapisi > 10 KB', () => {
  const longDesc = 'Parameter za nastavitev obnašanja mobilne blagajne pri tiskanju davčno potrjenih računov s šumniki čšžČŠŽ in narekovaji "test" ter \'enojni\' (več kot 150 znakov opisa brez rezanja).';
  const entries = [];
  for (let i = 1; i <= 45; i += 1) {
    entries.push({
      naziv: `PARAM_CLOB_KLJUC_${i}`,
      vrednost: `https://pos-tiskalnik.lokalno:8443/api/v1/print/endpoint/${i}?token=abcdef1234567890`,
      opis: longDesc
    });
  }
  const compactSingleLineClob = JSON.stringify({ mobini: entries });
  assert.ok(compactSingleLineClob.length > 10000, 'Testni CLOB mora presegati 10.000 znakov (> 4000 VARCHAR2)');

  const pretty = mobileService.formatPrettyMobIniJson(compactSingleLineClob);
  assert.match(pretty, /^\{\n  "mobini": \[\n    \{\n      "naziv": "PARAM_CLOB_KLJUC_1"/);

  const parsed = mobileService.parseMobIniJson(compactSingleLineClob);
  assert.equal(parsed.length, 45);
  assert.equal(parsed[0].opis, longDesc, 'Dolgi opisi v MOBINI CLOB se ne smejo porezati na 80 znakov');

  const checkSetup = mobileService.validateMobileSetup({
    MOBILE_SETUP_ID: 1,
    NAZIV: 'Točilnica 1',
    MOBINI: pretty
  });
  assert.equal(checkSetup.valid, true, 'MOBILE_SETUP mora sprejeti lepo formatiran CLOB JSON > 10.000 znakov');

  // Preveri podporo za MOBILE_SETUP_ID = 0 (Default prodajno mesto v GASTRO.MOBILE_SETUP)
  const checkSetupZero = mobileService.validateMobileSetup({
    MOBILE_SETUP_ID: 0,
    NAZIV: 'Default',
    MOBINI: pretty
  });
  assert.equal(checkSetupZero.valid, true, 'MOBILE_SETUP mora sprejeti tudi MOBILE_SETUP_ID = 0 (Default)');

  // Preveri upsertMobIniKey (urejanje obstoječe vrstice v gridu in dodajanje nove vrstice z zapisom v formatiran JSON)
  const up1 = mobileService.upsertMobIniKey(pretty, {
    origNaziv: 'PARAM_CLOB_KLJUC_2',
    naziv: 'PARAM_CLOB_KLJUC_2',
    vrednost: '192.168.4.14',
    opis: 'IP naslov in port SixPay POS terminala'
  });
  assert.equal(up1.ok, true);
  assert.equal(up1.items.length, 45);
  assert.equal(up1.items[1].vrednost, '192.168.4.14');
  assert.match(up1.json, /"vrednost": "192\.168\.4\.14"/);

  const up2 = mobileService.upsertMobIniKey(up1.json, {
    origNaziv: '',
    naziv: 'WINDOWSPRINTER',
    vrednost: 'D',
    opis: 'Tiskanje prek Windows tiskalniškega gonilnika'
  });
  assert.equal(up2.ok, true);
  assert.equal(up2.items.length, 46);
  assert.equal(up2.items[45].naziv, 'WINDOWSPRINTER');
});

test('13. Regresijska zaščita EJS predlog: brez surovega JSON v x-data/@click in čisto upodabljanje Mobile MOBINI ter Hitre tipke', async () => {
  const ejs = require('ejs');
  const viewsDirs = [
    path.join(__dirname, '..', 'views'),
    path.join(__dirname, '..', '..', 'ros-node-shared', 'packages', 'skupni', 'views')
  ];

  function walkEjs(dir, acc = []) {
    if (!fs.existsSync(dir)) return acc;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walkEjs(full, acc);
      else if (ent.name.endsWith('.ejs')) acc.push(full);
    }
    return acc;
  }

  for (const dir of viewsDirs) {
    for (const file of walkEjs(dir)) {
      const src = fs.readFileSync(file, 'utf8');
      // Preveri, da noben x-data="..." ali x-data='...' ne vsebuje surovega <%- JSON.stringify(...) %>
      const badXData = /x-data\s*=\s*"[^"]*<%-[\s\S]*?%>/m.test(src) || /x-data\s*=\s*'[^']*<%-(?![^%]*&#39;)[\s\S]*?%>/m.test(src);
      assert.equal(badXData, false, `Datoteka ${file} ne sme vsebovati neubežanega <%- ... %> znotraj x-data atributa!`);

      // Preveri, da @click="..." ne vsebuje neubežanega <%- ... %> (brez &quot;) in @click='...' ne vsebuje surovega JSON.stringify brez &#39;
      for (const line of src.split(/\r?\n/)) {
        if (/@click(?:\.[a-z]+)*\s*=\s*"[^"]*<%-/.test(line) && !line.includes('&quot;')) {
          assert.fail(`Datoteka ${file} vsebuje neubežan <%- ... %> v dvojnih narekovajih @click="...": ${line.trim()}`);
        }
        if (/@click(?:\.[a-z]+)*\s*=\s*'[^']*<%-\s*JSON\.stringify/.test(line) && !line.includes('&#39;')) {
          assert.fail(`Datoteka ${file} vsebuje JSON.stringify brez &#39; v enojnih narekovajih @click='...': ${line.trim()}`);
        }
      }
    }
  }

  // 1) Upodobi prodajnaMesta.ejs v načinu ?napravaMobini=6 z enovrstičnim CLOB JSON in narekovaji
  const pmTemplate = path.join(__dirname, '..', 'views', 'moduli', 'mobile', 'prodajnaMesta.ejs');
  const compactClob = JSON.stringify({
    mobini: [
      { naziv: 'TISKALNIK_IP', vrednost: '192.168.1.50', opis: 'Glavni "POS" tiskalnik \'šank\' čšž z dolgim opisom nad osemdeset znakov za preverjanje CLOB prikaza' }
    ]
  });

  const pmHtml = await ejs.renderFile(pmTemplate, {
    viewMode: 'seznam',
    activeTab: 'mobini',
    isNew: false,
    filters: { firma: '', q: '', mobiniQ: '', mobiniNotIn: false },
    setups: [],
    activeSetup: null,
    mize: [],
    nextMizaOd: 1,
    nextMizaDo: 10,
    deviceMobini: {
      MOBILE_ID: 6,
      NAZIV: 'Marjan PC home',
      MOBILE_SETUP_ID: 1,
      SETUP_NAZIV: 'točilnica 1',
      MOBINI: compactClob,
      MOBINI_ITEMS: mobileService.parseMobIniJson(compactClob),
      MOBINI_PRETTY: mobileService.formatPrettyMobIniJson(compactClob)
    },
    matrixRows: [],
    msg: '',
    err: ''
  });

  const pmVisibleHtml = pmHtml.replace(/<script[\s\S]*?<\/script>/gi, '');
  assert.equal(pmVisibleHtml.includes('markMobiniDirty'), false, 'JS koda ne sme uiti v vidni HTML na MOBINI naprave');
  assert.equal(pmVisibleHtml.includes('String(r.naziv'), false, 'JS koda ne sme uiti v vidni HTML na Prodajnih mestih');
  assert.match(pmHtml, /"prettyMobini":\s*"\{\\n  \\"mobini\\": \[\\n    \{/);
  assert.match(pmHtml, /id="devMobiniEditGrid"/);
  assert.match(pmHtml, /Dalje \(Shrani v MOBINI\)/);

  // 2) Upodobi hitreTipke.ejs s 36 ploščicami in narekovaji v NAZIV
  const htTemplate = path.join(__dirname, '..', 'views', 'moduli', 'mobile', 'hitreTipke.ejs');
  const palette = mobileService.getHtColorPalette();
  const sampleTile = {
    STRM_ID: 101,
    SKUPINA_ID: 1,
    TIPKA_ID: 100,
    NIVO4_ID: -2,
    NIVO4_NAZIV: '',
    NAZIV: 'BREZALKOHOLNE "PIJAČE" \'6\'',
    ENOTA_PRODAJE: 1,
    BARVA: 1,
    MOBILE: 1,
    DODATEK_ID: null,
    isOccupied: true,
    isSystemShortcut: false,
    IS_GROUP_JUMP: true,
    TARGET_GROUP: 2,
    COLOR_HEX: '#EEE8AA',
    COLOR_TEXT_HEX: '#0F172A'
  };

  const htHtml = await ejs.renderFile(htTemplate, {
    strmId: 101,
    strmNaziv: 'Točilnica 1',
    skupinaId: 1,
    gridMode: { key: '6x6', cols: 6, rows: 6, total: 36, label: 'Tipke 6×6 (36)' },
    gridModes: [{ key: '6x6', cols: 6, rows: 6, total: 36, label: 'Tipke 6×6 (36)' }],
    onlyMobile: false,
    totalCount: 73,
    groups: [{ id: 1, label: 'Skupina 1 (Osnovna)', count: 15 }],
    groupRows: [sampleTile],
    tiles: [sampleTile],
    allRows: [sampleTile],
    palette,
    selectedTipkaId: 0,
    msg: '',
    err: ''
  });

  const htVisibleHtml = htHtml.replace(/<script[\s\S]*?<\/script>/gi, '');
  assert.equal(htVisibleHtml.includes('Number(p.id) === code'), false, 'JS koda ne sme uiti v vidni HTML na Hitrih tipkah');
  assert.equal(htVisibleHtml.includes('selectTileForEdit'), false, 'JS metoda selectTileForEdit ne sme uiti v vidni HTML');
});
