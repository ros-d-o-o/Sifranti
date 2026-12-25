'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isMeaningfulVat,
  areSameVat,
  detectPotentialDuplicates,
  buildDuplicateScanGroups,
  suggestArticleCategory
} = require('../src/services/sifrantiDecisionService');

test('sifrantiDecisionService.detectPotentialDuplicates najde duplikate nad pragom, primerja NAS_ULICA + NAZIVPOSTA in filtrira nizke', async () => {
  let captured = null;
  const res = await detectPotentialDuplicates({
    entityType: 'PARTNER',
    candidate: {
      naziv: 'Mercator d.o.o.',
      nasUlica: 'Dunajska cesta 107',
      nazivPosta: 'Ljubljana',
      davcna: 'SI45884595'
    },
    existing: [
      {
        id: '101',
        naziv: 'Mercator, d.o.o., Ljubljana',
        nasUlica: 'Dunajska c. 107',
        nazivPosta: 'Ljubljana',
        davcna: ''
      },
      {
        id: '102',
        naziv: 'Spar Slovenija d.o.o.',
        nasUlica: 'Letališka cesta 26',
        nazivPosta: 'Ljubljana',
        davcna: 'SI32156782'
      }
    ],
    settingsOverride: { enabled: true, apiKey: 'sk-test' },
    fetchImpl: async (url, opts) => {
      captured = { url, headers: opts.headers, body: JSON.parse(opts.body) };
      return {
        ok: true,
        json: async () => ({
          answers: {
            dup_101: { noul: true, confidence: 0.95 },
            dup_102: { noul: false, confidence: 0.98 }
          },
          usage: { total_input_tokens: 150, total_output_tokens: 0 }
        })
      };
    }
  });

  assert.equal(res.ok, true);
  assert.match(captured.url, /\/v1beta\/decisions/);
  assert.equal(captured.headers['x-goog-api-key'], 'sk-test');
  assert.match(captured.body.input, /Dunajska cesta 107/);
  assert.match(captured.body.input, /Ljubljana/);
  const q101 = String(captured.body.questions?.dup_101?.instructions || '');
  assert.match(q101, /NAS_ULICA="Dunajska cesta 107"/);
  assert.match(q101, /NAZIVPOSTA="Ljubljana"/);
  assert.equal(res.duplicates.length, 1);
  assert.equal(res.duplicates[0].id, '101');
  assert.equal(res.duplicates[0].nasUlica, 'Dunajska c. 107');
  assert.equal(res.duplicates[0].nazivPosta, 'Ljubljana');
  assert.equal(res.duplicates[0].exactVatMatch, false);
  assert.equal(res.duplicates[0].tier, 'auto');
});

test('sifrantiDecisionService.detectPotentialDuplicates: enaka DAVCNAST in DAVCNASTSKUPINA IS NULL je zagotov duplikat (tudi brez AI)', async () => {
  let fetchCalled = false;
  const res = await detectPotentialDuplicates({
    entityType: 'PARTNER',
    candidate: {
      naziv: 'Povsem drug naziv d.o.o.',
      davcna: 'SI 12345678',
      davcnaStSkupina: null,
      nasUlica: 'Slovenska 1',
      nazivPosta: 'Maribor'
    },
    existing: [
      {
        id: '501',
        naziv: 'Obstoječe podjetje d.o.o.',
        davcna: '12345678',
        davcnaStSkupina: null,
        nasUlica: 'Tržaška 5',
        nazivPosta: 'Ljubljana'
      }
    ],
    settingsOverride: { enabled: false, apiKey: '' },
    fetchImpl: async () => {
      fetchCalled = true;
      throw new Error('Ne bi smel klicati AI za determinističen VAT duplikat');
    }
  });

  assert.equal(fetchCalled, false);
  assert.equal(res.ok, true);
  assert.equal(res.duplicates.length, 1);
  assert.equal(res.duplicates[0].id, '501');
  assert.equal(res.duplicates[0].exactVatMatch, true);
  assert.equal(res.duplicates[0].confidence, 1);
  assert.equal(res.duplicates[0].tier, 'auto');

  // Če je DAVCNASTSKUPINA izpolnjena (davčna skupina), enaka DAVCNAST NI avtomatičen zagotov duplikat
  let groupFetchCalled = false;
  const groupRes = await detectPotentialDuplicates({
    entityType: 'PARTNER',
    candidate: {
      naziv: 'Hčerinska družba B d.o.o.',
      davcna: 'SI12345678',
      davcnaStSkupina: null,
      nasUlica: 'Celovška 10',
      nazivPosta: 'Ljubljana'
    },
    existing: [
      {
        id: '502',
        naziv: 'Hčerinska družba A d.o.o.',
        davcna: 'SI12345678',
        davcnaStSkupina: 'SI99999999',
        nasUlica: 'Dunajska 20',
        nazivPosta: 'Ljubljana'
      }
    ],
    settingsOverride: { enabled: true, apiKey: 'sk-test' },
    fetchImpl: async () => {
      groupFetchCalled = true;
      return {
        ok: true,
        json: async () => ({
          answers: { dup_502: { noul: false, confidence: 0.92 } }
        })
      };
    }
  });

  assert.equal(groupFetchCalled, true);
  assert.equal(groupRes.ok, true);
  assert.equal(groupRes.duplicates.length, 0);

  // Placeholder / prazna davčna številka (SI000000, SI00000000, 00000000, 0, ...) NI duplikat sama po sebi!
  for (const fakeVat of ['', '0', '000000', '00000000', 'SI000000', 'SI 00000000', 'HR00000000000', 'ATU00000000', 'NEZNANO', '----']) {
    assert.equal(isMeaningfulVat(fakeVat), false, `Placeholder DŠ "${fakeVat}" ne sme veljati za vnešeno`);
    assert.equal(areSameVat(fakeVat, fakeVat), false, `areSameVat("${fakeVat}") mora biti false`);
  }
  assert.equal(isMeaningfulVat('SI12345678'), true);
  assert.equal(areSameVat('SI 12345678', '12345678'), true);

  let placeholderCaptured = null;
  const fakeVatRes = await detectPotentialDuplicates({
    entityType: 'PARTNER',
    candidate: {
      naziv: 'Pekarna Sonce d.o.o.',
      davcna: 'SI000000',
      davcnaStSkupina: null,
      nasUlica: 'Glavna 1',
      nazivPosta: 'Celje'
    },
    existing: [
      {
        id: '503',
        naziv: 'Avtoservis Luna d.o.o.',
        davcna: 'SI000000',
        davcnaStSkupina: null,
        nasUlica: 'Industrijska 9',
        nazivPosta: 'Koper'
      }
    ],
    settingsOverride: { enabled: true, apiKey: 'sk-test' },
    fetchImpl: async (_url, opts) => {
      placeholderCaptured = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({
          answers: { dup_503: { noul: false, confidence: 0.99 } }
        })
      };
    }
  });
  assert.equal(fakeVatRes.ok, true);
  assert.equal(fakeVatRes.duplicates.length, 0, 'Dva različna partnerja z SI000000 ne smeta biti duplikat');
  assert.match(String(placeholderCaptured.questions?.dup_503?.instructions || ''), /DAVCNAST="\(ni vnešena\)"/);
  const parsedPlaceholderInput = JSON.parse(placeholderCaptured.input);
  assert.equal(parsedPlaceholderInput.newRecord.davcna, '');
  assert.equal(parsedPlaceholderInput.existingCandidates[0].davcna, '');

  // Tudi pri skeniranju baze (buildDuplicateScanGroups) SI000000 / 00000000 NE ustvarijo 100% skupine
  const scanWithFakeVat = buildDuplicateScanGroups('PARTNER', [
    { PARTNER_ID: 10, NAZIV: 'Pekarna Sonce', DAVCNAST: 'SI000000', DAVCNASTSKUPINA: null, NAS_ULICA: 'Glavna 1', NAZIVPOSTA: 'Celje' },
    { PARTNER_ID: 11, NAZIV: 'Avtoservis Luna', DAVCNAST: 'SI000000', DAVCNASTSKUPINA: null, NAS_ULICA: 'Industrijska 9', NAZIVPOSTA: 'Koper' },
    { PARTNER_ID: 12, NAZIV: 'Frizerski salon', DAVCNAST: '00000000', DAVCNASTSKUPINA: null, NAS_ULICA: 'Cesta 5', NAZIVPOSTA: 'Maribor' }
  ]);
  assert.equal(scanWithFakeVat.exactGroups.length, 0);
});

test('sifrantiDecisionService.suggestArticleCategory upošteva NONE in graceful fallback', async () => {
  const skipped = await suggestArticleCategory({
    article: { naziv: 'Kava Espresso 1kg', em: 'kg' },
    categories: [{ id: '1', naziv: 'Hrana' }, { id: '2', naziv: 'Pijača' }],
    settingsOverride: { enabled: false, apiKey: 'sk-test' }
  });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.reason, 'AI_DECISIONS_DISABLED');

  const ok = await suggestArticleCategory({
    article: { naziv: 'Kava Espresso 1kg', em: 'kg' },
    categories: [{ id: '1', naziv: 'Hrana' }, { id: '2', naziv: 'Pijača' }],
    settingsOverride: { enabled: true, apiKey: 'sk-test' },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        answers: { category: { choice: '2', confidence: 0.89 } },
        usage: { total_input_tokens: 120, total_output_tokens: 0 }
      })
    })
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.result.suggestedId, '2');
  assert.equal(ok.result.matched, true);
  assert.equal(ok.result.tier, 'auto');
});

test('sifrantiDecisionService.detectPotentialDuplicates za GOST: 100% po ID_OS_DOK in po PRIIMEK + DAT_ROJSTVA ter AI po IME/SPOL/NAS_ULICA/NAS_KRAJ/EMAIL', async () => {
  // 1) 100% po ID_OS_DOK (tudi brez AI in z drugačnim priimkom)
  const docRes = await detectPotentialDuplicates({
    entityType: 'GOST',
    candidate: {
      priimek: 'Kovačič',
      ime: 'Ana',
      spol: 'Z',
      datRojstva: '12.03.1985',
      idOsDok: 'PB-9876543',
      nasUlica: 'Glavna 1',
      nasKraj: 'Celje',
      email: 'ana@example.si'
    },
    existing: [
      {
        id: '9001',
        priimek: 'Novak',
        ime: 'Ana',
        spol: 'Z',
        datRojstva: '1985-03-12',
        idOsDok: 'pb 9876543',
        nasUlica: 'Stara 2',
        nasKraj: 'Maribor',
        email: 'ana.old@example.si'
      }
    ],
    settingsOverride: { enabled: false, apiKey: '' }
  });
  assert.equal(docRes.ok, true);
  assert.equal(docRes.duplicates.length, 1);
  assert.equal(docRes.duplicates[0].id, '9001');
  assert.equal(docRes.duplicates[0].exactMatch, true);
  assert.equal(docRes.duplicates[0].exactIdDocMatch, true);
  assert.equal(docRes.duplicates[0].confidence, 1);

  // 2) 100% po PRIIMEK + DAT_ROJSTVA (brez ID_OS_DOK, različni šumniki, EU vs ISO datum)
  const dobRes = await detectPotentialDuplicates({
    entityType: 'GOST',
    candidate: {
      priimek: 'Kovač',
      ime: 'Janez',
      spol: 'M',
      datRojstva: '05.11.1978',
      idOsDok: '',
      nasUlica: 'Trg 5',
      nasKraj: 'Ljubljana',
      email: ''
    },
    existing: [
      {
        id: '9002',
        priimek: 'KOVAC',
        ime: 'Janez',
        spol: 'M',
        datRojstva: '1978-11-05',
        idOsDok: '',
        nasUlica: 'Trg 5',
        nasKraj: 'Ljubljana',
        email: 'janez.kovac@example.si'
      }
    ],
    settingsOverride: { enabled: false, apiKey: '' }
  });
  assert.equal(dobRes.ok, true);
  assert.equal(dobRes.duplicates.length, 1);
  assert.equal(dobRes.duplicates[0].exactMatch, true);
  assert.equal(dobRes.duplicates[0].exactNameDobMatch, true);
  assert.equal(dobRes.duplicates[0].confidence, 1);

  // 3) AI primerjava vključuje IME, SPOL, PRIIMEK, NAS_ULICA, NAS_KRAJ, EMAIL
  let captured = null;
  const aiRes = await detectPotentialDuplicates({
    entityType: 'GOST',
    candidate: {
      priimek: 'Horvat',
      ime: 'Maja',
      spol: 'Z',
      datRojstva: '',
      idOsDok: '',
      nasUlica: 'Cesta 12',
      nasKraj: 'Ptuj',
      email: 'maja.horvat@test.si'
    },
    existing: [
      {
        id: '9003',
        priimek: 'Horvat',
        ime: 'Maja',
        spol: 'Z',
        datRojstva: '1990-04-01',
        idOsDok: 'OI555',
        nasUlica: 'Cesta 12',
        nasKraj: 'Ptuj',
        email: 'maja.horvat@test.si'
      }
    ],
    settingsOverride: { enabled: true, apiKey: 'sk-test' },
    fetchImpl: async (_url, opts) => {
      captured = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({
          answers: { dup_9003: { noul: true, confidence: 0.94 } }
        })
      };
    }
  });
  assert.equal(aiRes.ok, true);
  assert.equal(aiRes.duplicates.length, 1);
  const q9003 = String(captured.questions?.dup_9003?.instructions || '');
  assert.match(q9003, /IME="Maja"/);
  assert.match(q9003, /SPOL="Z"/);
  assert.match(q9003, /PRIIMEK="Horvat"/);
  assert.match(q9003, /NAS_ULICA="Cesta 12"/);
  assert.match(q9003, /NAS_KRAJ="Ptuj"/);
  assert.match(q9003, /EMAIL="maja\.horvat@test\.si"/);

  // 4) Skeniranje skupin v bazi (buildDuplicateScanGroups za PARTNER in GOST)
  const partnerScan = buildDuplicateScanGroups('PARTNER', [
    { PARTNER_ID: 1, NAZIV: 'Firma A', DAVCNAST: 'SI12345678', DAVCNASTSKUPINA: null, NAS_ULICA: 'Ulica 1', NAZIVPOSTA: 'Celje' },
    { PARTNER_ID: 2, NAZIV: 'Firma A d.o.o.', DAVCNAST: '12345678', DAVCNASTSKUPINA: '', NAS_ULICA: 'Ulica 1', NAZIVPOSTA: 'Celje' },
    { PARTNER_ID: 3, NAZIV: 'Skupina X', DAVCNAST: 'SI99999999', DAVCNASTSKUPINA: 'SI88888888', NAS_ULICA: 'Trg 1', NAZIVPOSTA: 'Koper' },
    { PARTNER_ID: 4, NAZIV: 'Skupina Y', DAVCNAST: 'SI99999999', DAVCNASTSKUPINA: 'SI88888888', NAS_ULICA: 'Trg 2', NAZIVPOSTA: 'Kranj' }
  ]);
  assert.equal(partnerScan.exactGroups.length, 1);
  assert.equal(partnerScan.exactGroups[0].records.length, 2);

  const gostScan = buildDuplicateScanGroups('GOST', [
    { GOST_ID: 10, PRIIMEK: 'Novak', IME: 'Peter', SPOL: 'M', DAT_ROJSTVA: '1980-05-15', ID_OS_DOK: 'PB111', NAS_ULICA: 'Pot 1', NAS_KRAJ: 'Bled', EMAIL: 'p@x.si' },
    { GOST_ID: 11, PRIIMEK: 'Novak', IME: 'Peter', SPOL: 'M', DAT_ROJSTVA: '1980-05-15', ID_OS_DOK: 'PB111', NAS_ULICA: 'Pot 1', NAS_KRAJ: 'Bled', EMAIL: 'p@x.si' },
    { GOST_ID: 12, PRIIMEK: 'Zupan', IME: 'Miha', SPOL: 'M', DAT_ROJSTVA: '1992-07-20', ID_OS_DOK: '', NAS_ULICA: 'Cesta 2', NAS_KRAJ: 'Kranj', EMAIL: '' },
    { GOST_ID: 13, PRIIMEK: 'ZUPAN', IME: 'Miha', SPOL: 'M', DAT_ROJSTVA: '20.07.1992', ID_OS_DOK: '', NAS_ULICA: 'Cesta 2', NAS_KRAJ: 'Kranj', EMAIL: 'm@x.si' }
  ]);
  assert.equal(gostScan.exactGroups.length, 2);
});
