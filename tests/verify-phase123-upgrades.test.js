'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const { initSifrantiConfig } = require('../src/config/bootConfig');
const {
  ALL_SIFRANTI_DEFINITIONS,
  getSifrantBySlug
} = require('../src/services/sifrantiCatalog');
const { SIDEBAR_MENU_GROUPS } = require('../src/config/menuConfig');
const { createApp } = require('../src/app');
const { calcMarginRow } = require('../src/modules/ceniki/cenikiService');
const {
  parseCsvLines,
  buildImportTemplateWorkbookBuffer,
  parseNivo4ImportBuffer
} = require('../src/modules/nivo4/nivo4ExtendedService');
const {
  getSifrantiAiTools,
  authorizeSifrantiTool,
  formatSifrantiScreenContext
} = require('../src/services/aiSifrantiTools');
const { tutorialKnowledgeService } = require('@ros/ai-assistant');
const { createSharedSifrantiService } = require('@ros/skupni');

test('1. Vseh 16 novih 1-tabelnih šifrantov iz @ros/skupni je registriranih v katalogu, meniju in F2 lookupu jezik', () => {
  initSifrantiConfig();
  assert.ok(
    ALL_SIFRANTI_DEFINITIONS.length >= 70,
    `Pričakovanih >= 70 šifrantov po fazi 3, najdenih ${ALL_SIFRANTI_DEFINITIONS.length}`
  );

  const newSlugs = [
    'vrste-placil',
    'np-makro',
    'pos-dodatki',
    'nivo4-tuji-nazivi',
    'partner-ziro',
    'lasten-ziro',
    'poslovni-prostori',
    'department',
    'destinacije',
    'tip-partner',
    'tip-aktivnosti',
    'odbitni-delez',
    'osebje-funkcije',
    'osebje-dm',
    'sifre-urs',
    'tip-dz'
  ];

  const allMenuHrefs = new Set(SIDEBAR_MENU_GROUPS.flatMap((g) => g.items.map((i) => i.href)));
  for (const slug of newSlugs) {
    const def = getSifrantBySlug(slug);
    assert.ok(def, `Šifrant "${slug}" mora obstajati v ALL_SIFRANTI_DEFINITIONS`);
    assert.ok(allMenuHrefs.has(`/sifranti/${slug}`), `Meni mora vsebovati /sifranti/${slug}`);
  }

  // NIVO4 mora imeti rowAction za Where-Used
  const nivo4 = getSifrantBySlug('nivo4');
  assert.ok(
    nivo4.rowActions.some((a) => String(a.hrefTemplate).includes('/moduli/nivo4/uporaba')),
    'NIVO4 mora imeti rowAction za Where-Used (/moduli/nivo4/uporaba)'
  );

  // Novi moduli v meniju
  for (const href of [
    '/moduli/nivo4/uporaba',
    '/moduli/nivo4/uvoz',
    '/moduli/ceniki/po-artiklu',
    '/moduli/servis'
  ]) {
    assert.ok(allMenuHrefs.has(href), `Levi meni mora vsebovati ${href}`);
  }

  // Skupni F2 lookup za 'jezik' obstaja v @ros/skupni
  const svc = createSharedSifrantiService({ definitions: ALL_SIFRANTI_DEFINITIONS });
  assert.equal(typeof svc.searchSifrantLookup, 'function');
  const tuji = getSifrantBySlug('nivo4-tuji-nazivi');
  assert.equal(tuji.columns.find((c) => c.name === 'JEZIKOVNA_SKUPINA')?.lookup, 'jezik');
});

test('2. Kalkulacija marže in Food Cost % (cenikiService.calcMarginRow) pravilno izračuna statuse', () => {
  // Normalna pozitivna marža: cena1=12.20 EUR z 22% DDV -> prodNeto = 10.00 EUR; nabavna = 3.00 EUR -> FC = 30%, marža = 70%
  const okRow = calcMarginRow({ cena1: 12.2, davekProc: 22, nabavnaCena: 3.0 });
  assert.equal(okRow.prodNeto, 10);
  assert.equal(okRow.marzaEur, 7);
  assert.equal(okRow.foodCostPct, 30);
  assert.equal(okRow.marzaPct, 70);
  assert.equal(okRow.status, 'OK');

  // Visok Food Cost (> 40%)
  const highFc = calcMarginRow({ cena1: 10.0, davekProc: 0, nabavnaCena: 5.5 });
  assert.equal(highFc.foodCostPct, 55);
  assert.equal(highFc.status, 'HIGH_FC');

  // Negativna marža (prodajna neto pod nabavno)
  const neg = calcMarginRow({ cena1: 5.0, davekProc: 22, nabavnaCena: 4.5 });
  assert.ok(neg.marzaEur < 0);
  assert.equal(neg.status, 'NEGATIVE');

  // Brez nabavne cene / recepture
  const noCost = calcMarginRow({ cena1: 10.0, davekProc: 22, nabavnaCena: 0 });
  assert.equal(noCost.status, 'NO_COST');
});

test('3. Excel / CSV uvoz NIVO4: round-trip generiranja XLSX predloge in razčlenjevanja CSV/XLSX', async () => {
  const csvSample = 'NIVO4_ID;NAZIV;NIVO3_ID;TARIFA_ID;ENOTA_MERE_ID;EAN_KODA\n991001;Kava espresso;10;1;1;3830001234567\n991002;Čaj zeliščni;10;1;1;';
  const csvRows = parseCsvLines(csvSample);
  assert.equal(csvRows.length, 2);
  assert.equal(csvRows[0].NIVO4_ID, '991001');
  assert.equal(csvRows[0].NAZIV, 'Kava espresso');
  assert.equal(csvRows[1].NAZIV, 'Čaj zeliščni');

  const xlsxBuf = await buildImportTemplateWorkbookBuffer();
  assert.ok(Buffer.isBuffer(xlsxBuf) && xlsxBuf.length > 500, 'XLSX predloga mora biti neprazen Buffer');
  const parsed = await parseNivo4ImportBuffer({ buffer: xlsxBuf, fileName: 'predloga.xlsx' });
  assert.ok(parsed.length >= 1, 'Razčlenjena XLSX predloga mora vsebovati vsaj 1 vzorčno vrstico');
  assert.ok(parsed[0].NAZIV, 'Vzorčna vrstica mora vsebovati NAZIV');
});

test('4. AI Pomočnik: vseh 10 novih orodij je registriranih, pisalna orodja imajo mode=confirm in spoštujejo readOnly', () => {
  initSifrantiConfig();
  const dummySifrantiService = {};
  const tools = getSifrantiAiTools({ sifrantiService: dummySifrantiService });
  const byName = new Map(tools.map((t) => [t.name, t]));

  const expectedReadTools = [
    'kje_je_artikel_uporabljen',
    'analiza_marze_in_kontrola_receptur',
    'primerjaj_cene_artikla_med_ceniki',
    'pregled_jedilnega_lista_in_surovin',
    'simulacija_slabitve_bonov',
    'diagnostika_mobile_blagajn',
    'preveri_partnerja_vies_in_duplikate'
  ];
  const expectedConfirmTools = [
    'ustvari_artikel_nivo4_carovnik',
    'masovna_sprememba_cen_v_ceniku',
    'dodaj_ali_posodobi_sestavino_recepture'
  ];

  for (const name of expectedReadTools) {
    assert.ok(byName.has(name), `Bralno AI orodje ${name} mora obstajati`);
    assert.equal(byName.get(name).mode, 'read', `${name} mora imeti mode='read'`);
  }
  for (const name of expectedConfirmTools) {
    assert.ok(byName.has(name), `Potrditveno AI orodje ${name} mora obstajati`);
    assert.equal(byName.get(name).mode, 'confirm', `${name} mora imeti mode='confirm'`);

    const roCheck = authorizeSifrantiTool({
      tool: byName.get(name),
      args: {},
      context: { user: { username: 'TEST', readOnly: true } }
    });
    assert.equal(roCheck.ok, false, `readOnly uporabnik ne sme izvajati ${name}`);

    const rwCheck = authorizeSifrantiTool({
      tool: byName.get(name),
      args: {},
      context: { user: { username: 'ADMIN', readOnly: false } }
    });
    assert.equal(rwCheck.ok, true, `Polni uporabnik lahko sproži preview za ${name}`);
  }

  // Novi zasloni v sifrantiWizardConfig so prepoznani v formatSifrantiScreenContext
  const ctxServis = formatSifrantiScreenContext({ path: '/moduli/servis' }).join('\n');
  assert.match(ctxServis, /Servis/i);
  const ctxKalk = formatSifrantiScreenContext({ path: '/moduli/ceniki/42/kalkulacija' }).join('\n');
  assert.match(ctxKalk, /42/);
});

test('5. SOP navodila (docs/navodila/sifranti in roskasa) se naložijo in vrnejo zadetke prek tutorialKnowledgeService', () => {
  const docsDir = path.resolve(__dirname, '..', 'docs', 'navodila');
  const sifrantiDir = path.join(docsDir, 'sifranti');
  const roskasaDir = path.join(docsDir, 'roskasa');
  const sifrantiFiles = fs.readdirSync(sifrantiDir).filter((f) => f.endsWith('.md'));
  const roskasaFiles = fs.readdirSync(roskasaDir).filter((f) => f.endsWith('.md'));
  assert.equal(sifrantiFiles.length, 7, 'Pričakovanih 7 SOP datotek za Šifrante');
  assert.equal(roskasaFiles.length, 1, 'Pričakovana 1 SOP datoteka za ROS Kasa');

  const dirs = [sifrantiDir, roskasaDir];
  const hitsWhereUsed = tutorialKnowledgeService.searchTutorials(dirs, {
    query: 'Where-Used NIVO4 uporaba',
    limit: 5
  });
  assert.ok(hitsWhereUsed.length >= 1, 'Iskanje "Where-Used" mora najti navodilo');

  const hitsQuickEdit = tutorialKnowledgeService.searchTutorials(dirs, {
    query: 'Quick Edit faktor cen kalkulacija',
    limit: 5
  });
  assert.ok(hitsQuickEdit.length >= 1, 'Iskanje "Quick Edit" mora najti navodilo za cenike');

  const hitsVies = tutorialKnowledgeService.searchTutorials(dirs, {
    query: 'VIES DDV partnerji duplikati',
    limit: 5
  });
  assert.ok(hitsVies.length >= 1, 'Iskanje "VIES" mora najti navodilo');

  const hitsRecepture = tutorialKnowledgeService.searchTutorials(dirs, {
    query: 'RecepturePoCasu normativ',
    limit: 5
  });
  assert.ok(hitsRecepture.length >= 1, 'Iskanje "RecepturePoCasu" mora najti navodilo');
});

test('6. Nove HTTP poti in statični RosTour skript (/js/sifranti-tours.js) so registrirani in pravilno zaščiteni', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const base = `http://127.0.0.1:${server.address().port}`;

    // RosTour definicije morajo biti dostopne kot statičen JS
    const tourRes = await fetch(`${base}/js/sifranti-tours.js`);
    assert.equal(tourRes.status, 200);
    const tourJs = await tourRes.text();
    assert.match(tourJs, /window\.RosTour\.registerTours/);
    assert.match(tourJs, /sifranti-home/);
    assert.match(tourJs, /servis-center/);

    // Vse nove zaščitene poti morajo vrniti 302 -> /login ali /setup (nikoli 404)
    const protectedGetPaths = [
      '/moduli/nivo4/uporaba',
      '/moduli/nivo4/uvoz',
      '/moduli/nivo4/uvoz/predloga.xlsx',
      '/moduli/ceniki/po-artiklu',
      '/moduli/ceniki/1/kalkulacija',
      '/moduli/servis',
      '/api/vies-check?vat=SI12345678',
      '/sifranti/gosti',
      '/sifranti/vrste-placil',
      '/sifranti/nivo4-tuji-nazivi',
      '/sifranti/poslovni-prostori'
    ];
    for (const p of protectedGetPaths) {
      const res = await fetch(`${base}${p}`, { redirect: 'manual' });
      assert.equal(res.status, 302, `GET ${p} mora vrniti 302 za neprijavljenega (dobil ${res.status})`);
      assert.match(res.headers.get('location') || '', /^\/(login|setup)$/);
    }

    // POST /select-firma mora biti zaščiten (302)
    const firmaRes = await fetch(`${base}/select-firma`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'firma=1',
      redirect: 'manual'
    });
    assert.equal(firmaRes.status, 302);
    assert.match(firmaRes.headers.get('location') || '', /^\/(login|setup)$/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
