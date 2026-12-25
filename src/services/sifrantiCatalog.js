'use strict';

const {
  SHARED_SIFRANTI_DEFINITIONS,
  ARTIKLI_SIFRANTI_DEFINITIONS,
  NABAVA_SIFRANTI_DEFINITIONS,
  FAKTURE_SHARED_SIFRANTI_DEFINITIONS,
  CRM_SIFRANTI_DEFINITIONS,
  MOBILE_SIFRANTI_DEFINITIONS,
  LOJALNOST_SIFRANTI_DEFINITIONS,
  LIKVIDACIJA_SIFRANTI_DEFINITIONS,
  DN_SIFRANTI_DEFINITIONS,
  BONI_SIFRANTI_DEFINITIONS,
  KASA_GASTRO_SIFRANTI_DEFINITIONS,
  SPLOSNI_DODATNI_SIFRANTI_DEFINITIONS,
  findInListBySlugOrAlias
} = require('@ros/skupni');

const SIFRANTI_CATEGORIES = [
  { id: 'splosni', title: 'Splošni šifranti (@ros/skupni)', icon: '🌐', description: 'Skupni matični podatki vseh ROS aplikacij (PARTNER, STR_MESTO, OSEBJE, POŠTE, TARIFE, KONTI, ...)' },
  { id: 'artikli', title: 'Artikli in NIVO (GASTRO)', icon: '📦', description: 'NIVO1, NIVO2, NIVO3, NIVO4 (pregled + kompleksni vnos), NIVO4A, NIVO4BAR (Nivo5), VEZANIVO4, PAKIRANJE' },
  { id: 'nabava', title: 'Naročila in nabava (GASTRO)', icon: '🛒', description: 'Klavzule (GASTRO), vrste naročil, kvaliteta, prazniki, embalaža, paritete, plačila, skladišča, dostavna mesta' },
  { id: 'fakture', title: 'Fakturiranje (DBFAKT)', icon: '🧾', description: 'Skupine faktur, INIFAKT, popusti, provizije, vrste prometa, vzorci, tuji nazivi, cenik' },
  { id: 'crm', title: 'CRM / Program zvestobe (DBRECEPC)', icon: '⭐', description: 'Nivo članstva, vrste opomb, ponudbe (Zanima me), PZ popusti, vrednost točk in storitev' },
  { id: 'mobile', title: 'Kasa, Mobile & POS (GASTRO)', icon: '📱', description: 'Vrste plačil (NACPLAC), NP Makro, POS dodatki, mobilne naprave, prodajna mesta plačila, tiskalniki naročil, POS tiskalniki' },
  { id: 'lojalnost', title: 'Lojalnost na blagajni (GASTRO)', icon: '🏅', description: 'Bonitetni razredi, tipi lojalnosti in dodelitev natakarjev lojalnostni shemi' },
  { id: 'likvidacija', title: 'Likvidacija prejetih faktur (GASTRO)', icon: '📥', description: 'Tipi prejetih faktur, standardna besedila, vrste prometa likvidacije (skupina 10) in vzorci' },
  { id: 'dn', title: 'Delovni nalogi (GASTRO)', icon: '🛠️', description: 'Delovna mesta, vrste delovnih nalogov s predponami in statusi delovnih nalogov' },
  { id: 'boni', title: 'Darilni in vrednostni boni (DBRECEPC)', icon: '🎁', description: 'Šifrant in pregled izdanih darilnih/vrednostnih bonov ter oslabitve' }
];

const ALL_SIFRANTI_DEFINITIONS = [
  ...SHARED_SIFRANTI_DEFINITIONS.map((def) => {
    if (def.slug === 'nivo4') {
      return {
        ...def,
        category: 'artikli',
        rowActions: [
          ...(def.rowActions || []),
          {
            label: '🔍 Kje se uporablja',
            hrefTemplate: '/moduli/nivo4/uporaba?nivo4Id={NIVO4_ID}',
            title: 'Pregled receptur, cenikov in jedilnih listov, kjer se ta artikel uporablja (Where-Used)'
          }
        ]
      };
    }
    return { ...def, category: 'splosni' };
  }),
  ...SPLOSNI_DODATNI_SIFRANTI_DEFINITIONS.map((def) => ({ ...def, category: 'splosni' })),
  ...ARTIKLI_SIFRANTI_DEFINITIONS.map((def) => ({ ...def, category: 'artikli' })),
  ...KASA_GASTRO_SIFRANTI_DEFINITIONS.filter((d) => d.slug === 'nivo4-tuji-nazivi').map((def) => ({ ...def, category: 'artikli' })),
  ...NABAVA_SIFRANTI_DEFINITIONS.map((def) => ({ ...def, category: 'nabava' })),
  ...FAKTURE_SHARED_SIFRANTI_DEFINITIONS.map((def) => ({ ...def, category: 'fakture' })),
  ...CRM_SIFRANTI_DEFINITIONS.map((def) => ({ ...def, category: 'crm' })),
  ...MOBILE_SIFRANTI_DEFINITIONS.map((def) => ({ ...def, category: 'mobile' })),
  ...KASA_GASTRO_SIFRANTI_DEFINITIONS.filter((d) => d.slug !== 'nivo4-tuji-nazivi').map((def) => ({ ...def, category: 'mobile' })),
  ...LOJALNOST_SIFRANTI_DEFINITIONS.map((def) => ({ ...def, category: 'lojalnost' })),
  ...LIKVIDACIJA_SIFRANTI_DEFINITIONS.map((def) => ({ ...def, category: 'likvidacija' })),
  ...DN_SIFRANTI_DEFINITIONS.map((def) => ({ ...def, category: 'dn' })),
  ...BONI_SIFRANTI_DEFINITIONS.map((def) => ({ ...def, category: 'boni' }))
];

function getSifrantBySlug(slug) {
  return findInListBySlugOrAlias(ALL_SIFRANTI_DEFINITIONS, slug);
}

function getSifrantiByCategory(filterCategoryId = '') {
  const target = String(filterCategoryId || '').trim().toLowerCase();
  return SIFRANTI_CATEGORIES
    .filter((cat) => !target || cat.id === target)
    .map((cat) => ({
      ...cat,
      items: ALL_SIFRANTI_DEFINITIONS.filter((d) => d.category === cat.id)
    }));
}

function findSifrantByTable(tableName) {
  const needle = String(tableName || '').trim().toUpperCase();
  return ALL_SIFRANTI_DEFINITIONS.filter((d) => String(d.table || '').trim().toUpperCase() === needle);
}

module.exports = {
  SIFRANTI_CATEGORIES,
  ALL_SIFRANTI_DEFINITIONS,
  getSifrantBySlug,
  getSifrantiByCategory,
  findSifrantByTable
};
