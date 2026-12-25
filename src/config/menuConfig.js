'use strict';

/**
 * Hierarhična definicija levega menija aplikacije ROS Web Šifranti
 * (po zgledu Delphi MainFormSifranti.MainMenu).
 *
 * Vsaka skupina in postavka ima stabilen `menuKey`, ki se povezuje na
 * sistem prioritet (PRIORITETE_PROJEKTOV / PRIORITETE_OSEBJA / PRIORITETE_SKUPINE).
 */
const SIDEBAR_MENU_GROUPS = [
  {
    menuKey: 'mnuPregled',
    label: 'Pregled',
    icon: '🏠',
    defaultOpen: true,
    items: [
      { menuKey: 'mnuDomov', label: 'Naslovna stran', href: '/', icon: '🏠', exact: true, alwaysVisible: true },
      { menuKey: 'mnuRegister', label: 'Centralni register', href: '/register', icon: '📚', badgeKey: 'totalSifrantiCount' }
    ]
  },
  {
    menuKey: 'mnuSplosni',
    label: 'Splošni',
    icon: '🗂️',
    items: [
      { menuKey: 'mnuSplosniPartnerji', label: 'Partnerji', href: '/sifranti/partnerji' },
      { menuKey: 'mnuSplosniGosti', label: 'Gostje (GOST)', href: '/sifranti/gosti' },
      { menuKey: 'mnuSplosniStrm', label: 'Stroškovna mesta (STRM)', href: '/sifranti/strm' },
      { menuKey: 'mnuSplosniOsebje', label: 'Osebje', href: '/sifranti/osebje' },
      { menuKey: 'mnuSplosniTarife', label: 'Tarife (DDV)', href: '/sifranti/tarife' },
      { menuKey: 'mnuSplosniEnoteMere', label: 'Enote mere', href: '/sifranti/enote-mere' },
      { menuKey: 'mnuSplosniVrstePrometa', label: 'Vrste prometa', href: '/sifranti/vrste-prometa' },
      { menuKey: 'mnuSplosniValute', label: 'Valute / Tečajnica', href: '/sifranti/valute' },
      { menuKey: 'mnuSplosniDrzave', label: 'Države', href: '/sifranti/drzave' },
      { menuKey: 'mnuSplosniPoste', label: 'Pošte', href: '/sifranti/poste' },
      { menuKey: 'mnuSplosniRegije', label: 'Regije', href: '/sifranti/regije' },
      { menuKey: 'mnuSplosniKonti', label: 'Kontni plan', href: '/sifranti/konti' },
      { menuKey: 'mnuSplosniPakiranje', label: 'Pakiranje', href: '/sifranti/pakiranje' },
      { menuKey: 'mnuSplosniVezneSifre', label: 'Vezne šifre', href: '/sifranti/vezne-sifre' },
      { menuKey: 'mnuSplosniPartnerZiro', label: 'Partnerji — Žiro računi', href: '/sifranti/partner-ziro' },
      { menuKey: 'mnuSplosniLastenZiro', label: 'Lastni žiro računi', href: '/sifranti/lasten-ziro' },
      { menuKey: 'mnuSplosniPoslovniProstori', label: 'Poslovni prostori (FURS)', href: '/sifranti/poslovni-prostori' },
      { menuKey: 'mnuSplosniDepartment', label: 'Department (USALI)', href: '/sifranti/department' },
      { menuKey: 'mnuSplosniDestinacije', label: 'Destinacije', href: '/sifranti/destinacije' },
      { menuKey: 'mnuSplosniTipPartner', label: 'Tip partnerja', href: '/sifranti/tip-partner' },
      { menuKey: 'mnuSplosniTipAktivnosti', label: 'Tipi aktivnosti', href: '/sifranti/tip-aktivnosti' },
      { menuKey: 'mnuSplosniOdbitniDelez', label: 'Odbitni deleži', href: '/sifranti/odbitni-delez' },
      { menuKey: 'mnuSplosniOsebjeFunkcije', label: 'Osebje — Funkcije', href: '/sifranti/osebje-funkcije' },
      { menuKey: 'mnuSplosniOsebjeDm', label: 'Osebje — Delovna mesta', href: '/sifranti/osebje-dm' },
      { menuKey: 'mnuSplosniSifreUrs', label: 'Šifre URS', href: '/sifranti/sifre-urs' },
      { menuKey: 'mnuSplosniTipDz', label: 'Tip davčnega zavezanca', href: '/sifranti/tip-dz' },
      { menuKey: 'mnuSplosniBazenKarte', label: 'Bazenske karte', href: '/moduli/bazen' }
    ]
  },
  {
    menuKey: 'mnuMateriali',
    label: 'Materiali (NIVO)',
    icon: '📦',
    items: [
      { menuKey: 'mnuNivo1', label: 'Nivo 1', href: '/sifranti/nivo1' },
      { menuKey: 'mnuNivo2', label: 'Nivo 2', href: '/sifranti/nivo2' },
      { menuKey: 'mnuNivo3', label: 'Nivo 3', href: '/sifranti/nivo3' },
      { menuKey: 'mnuNivo4Pregled', label: 'Nivo 4 — Pregled', href: '/sifranti/nivo4' },
      { menuKey: 'mnuNivo4Vnos', label: 'Nivo 4 — Novi vnos', href: '/moduli/nivo4/vnos' },
      { menuKey: 'mnuNivo4Uporaba', label: 'Kje je artikel uporabljen', href: '/moduli/nivo4/uporaba' },
      { menuKey: 'mnuNivo4Uvoz', label: 'Uvoz NIVO4 (Excel/CSV)', href: '/moduli/nivo4/uvoz' },
      { menuKey: 'mnuNivo4TujiNazivi', label: 'Nivo 4 — Tuji nazivi', href: '/sifranti/nivo4-tuji-nazivi' },
      { menuKey: 'mnuNivo5', label: 'Nivo 5 (Črtne kode)', href: '/sifranti/nivo5' },
      { menuKey: 'mnuNivo4a', label: 'Nivo 4a', href: '/sifranti/nivo4a' }
    ]
  },
  {
    menuKey: 'mnuNormativi',
    label: 'Normativi',
    icon: '🍲',
    items: [
      { menuKey: 'mnuReceptureVnos', label: 'Vnos receptur', href: '/moduli/recepture' }
    ]
  },
  {
    menuKey: 'mnuJedilniListi',
    label: 'Jedilni listi',
    icon: '🍽️',
    items: [
      { menuKey: 'mnuJedilniVnos', label: 'Vnos jedilnih listov', href: '/moduli/jedilni-listi', exact: true },
      { menuKey: 'mnuJedilniPolnjenje', label: 'Polnjenje Od — Do', href: '/moduli/jedilni-listi/polnjenje' },
      { menuKey: 'mnuJedilniIzpisi', label: 'Izpisi & Naročilo s sestavo', href: '/moduli/jedilni-listi/izpisi' }
    ]
  },
  {
    menuKey: 'mnuCenik',
    label: 'Cenik',
    icon: '🏷️',
    items: [
      { menuKey: 'mnuCenikVnos', label: 'Vsi ceniki', href: '/moduli/ceniki', exact: true },
      { menuKey: 'mnuCenikAktivni', label: 'Aktivni ceniki', href: '/moduli/ceniki/aktivni' },
      { menuKey: 'mnuCenikPoArtiklu', label: 'Po artiklu (NIVO4)', href: '/moduli/ceniki/po-artiklu' },
      { menuKey: 'mnuCenikNov', label: '+ Nov cenik', href: '/moduli/ceniki/nov' }
    ]
  },
  {
    menuKey: 'mnuBazen',
    label: 'Bazen',
    icon: '🏊',
    items: [
      { menuKey: 'mnuBazenKarte', label: 'Bazenske karte', href: '/moduli/bazen' }
    ]
  },
  {
    menuKey: 'mnuMobile',
    label: 'Kasa & Mobile',
    icon: '📱',
    items: [
      { menuKey: 'mnuKasaVrstePlacil', label: 'Vrste plačil (NACPLAC)', href: '/sifranti/vrste-placil' },
      { menuKey: 'mnuKasaNpMakro', label: 'NP Makro', href: '/sifranti/np-makro' },
      { menuKey: 'mnuKasaPosDodatki', label: 'Dodatki za POS', href: '/sifranti/pos-dodatki' },
      { menuKey: 'mnuMobileNaprave', label: 'Naprave', href: '/sifranti/mobile-naprave' },
      { menuKey: 'mnuMobileProdajnaMesta', label: 'Prodajna mesta', href: '/moduli/mobile/prodajna-mesta' },
      { menuKey: 'mnuMobileHitreTipke', label: 'Hitre tipke', href: '/moduli/mobile/hitre-tipke' },
      { menuKey: 'mnuMobilePlacila', label: 'Prodajno mesto plačila', href: '/sifranti/mobile-placila' },
      { menuKey: 'mnuMobileTiskalnikNarocila', label: 'Prodajno mesto tiskalnik naročila', href: '/sifranti/mobile-printer-naroc' },
      { menuKey: 'mnuMobileTiskalniki', label: 'Tiskalniki', href: '/sifranti/pos-tiskalniki' },
      { menuKey: 'mnuMobileVrsteTiskalnikov', label: 'Vrste tiskalnikov', href: '/sifranti/pos-vrste-tiskalnikov' },
      { menuKey: 'mnuMobileWebPrint', label: 'WEB print', href: '/moduli/mobile/web-print' },
      { menuKey: 'mnuMobileAktiviraj', label: '(De)aktiviraj napravo', href: '/moduli/mobile/aktivacija' }
    ]
  },
  {
    menuKey: 'mnuNarocilaStoritve',
    label: 'Naročila storitve',
    icon: '📑',
    items: [
      { menuKey: 'mnuNarocilaStoritveVnos', label: 'Naročila', href: '/moduli/narocila-storitve' },
      { menuKey: 'mnuNarocilaStoritveKlavzule', label: 'Klavzule', href: '/sifranti/klavzule' }
    ]
  },
  {
    menuKey: 'mnuBoni',
    label: 'Boni',
    icon: '🎁',
    items: [
      { menuKey: 'mnuBoniSlabitev', label: 'Slabitev', href: '/moduli/boni-slabitev' },
      { menuKey: 'mnuBoniSifrant', label: 'Boni (pregled in vnos)', href: '/sifranti/boni' }
    ]
  },
  {
    menuKey: 'mnuKadris',
    label: 'Kadris',
    icon: '🪪',
    items: [
      { menuKey: 'mnuKadrisUvozOsebja', label: 'Uvoz osebja Kadris', href: '/moduli/kadris-uvoz' }
    ]
  },
  {
    menuKey: 'mnuLojalnost',
    label: 'Lojalnost',
    icon: '🏅',
    items: [
      { menuKey: 'mnuLojalnostShema', label: 'Lojalnost shema', href: '/moduli/lojalnost' },
      { menuKey: 'mnuLojalnostNatakar', label: 'Lojalnost natakar', href: '/sifranti/lojalnost-natakar' },
      { menuKey: 'mnuLojalnostBr', label: 'Lojalnost BR', href: '/sifranti/lojalnost-br' },
      { menuKey: 'mnuLojalnostTip', label: 'Lojalnost Tip', href: '/sifranti/lojalnost-tip' }
    ]
  },
  {
    menuKey: 'mnuLikvidacija',
    label: 'Likv.',
    icon: '📥',
    items: [
      { menuKey: 'mnuLikvTipFaktur', label: 'Tip pr. faktur', href: '/sifranti/likv-tip-faktur' },
      { menuKey: 'mnuLikvVzorci', label: 'Vzorci', href: '/moduli/likvidacija/vzorci' },
      { menuKey: 'mnuLikvBesedila', label: 'Besedila', href: '/sifranti/likv-besedila' },
      { menuKey: 'mnuLikvKonti', label: 'Konti', href: '/sifranti/konti' },
      { menuKey: 'mnuLikvVrstePrometa', label: 'Vrste prometa', href: '/sifranti/likv-vrste-prometa' }
    ]
  },
  {
    menuKey: 'mnuDelovniNalogi',
    label: 'DN (Delovni nalogi)',
    icon: '🛠️',
    items: [
      { menuKey: 'mnuDnNalogi', label: 'Delovni nalogi', href: '/moduli/delovni-nalogi' },
      { menuKey: 'mnuDnDelovnaMesta', label: 'Delovna mesta', href: '/sifranti/delovna-mesta' },
      { menuKey: 'mnuDnVrste', label: 'Vrste DN', href: '/sifranti/dn-vrste' },
      { menuKey: 'mnuDnStatusi', label: 'Statusi DN', href: '/sifranti/dn-statusi' }
    ]
  },
  {
    menuKey: 'mnuOstaliRegistri',
    label: 'Področni šifranti',
    icon: '🧩',
    items: [
      { menuKey: 'mnuSifrantiNabava', label: 'Nabava / Naročila', href: '/register?kat=nabava' },
      { menuKey: 'mnuSifrantiFakture', label: 'Fakturiranje', href: '/register?kat=fakture' },
      { menuKey: 'mnuSifrantiCrm', label: 'CRM / Program zvestobe', href: '/register?kat=crm' }
    ]
  },
  {
    menuKey: 'mnuSetup',
    label: 'Servis / Admin',
    icon: '⚙️',
    requiresAdmin: true,
    items: [
      { menuKey: 'mnuServisCenter', label: 'Servis, Diagnostika & Prenosi', href: '/moduli/servis', requiresAdmin: true },
      { menuKey: 'mnuKronologija', label: 'Kronologija', href: '/kronologija', requiresAdmin: true },
      { menuKey: 'mnuAdminIni', label: 'INI nastavitve', href: '/admin/ini', requiresAdmin: true },
      { menuKey: 'mnuAdminPrioritete', label: 'Prioritete', href: '/admin/prioritete', requiresAdmin: true },
      { menuKey: 'mnuAdminAiPravila', label: 'AI Pravila', href: '/admin/ai-pravila', requiresAdmin: true },
      { menuKey: 'mnuAdminSetup', label: 'Setup baz', href: '/setup', requiresAdmin: true }
    ]
  }
];

function extractAllowedMenuSet(user) {
  const raw = user?.allowedMenus || user?.privileges?.menus || null;
  if (!raw) return null;
  if (raw instanceof Set) return raw.size > 0 ? raw : null;
  if (Array.isArray(raw)) return raw.length > 0 ? new Set(raw.map(String)) : null;
  if (typeof raw === 'object') {
    const keys = Object.keys(raw).filter((k) => Boolean(raw[k]));
    return keys.length > 0 ? new Set(keys) : null;
  }
  return null;
}

function filterMenuForUser(user) {
  const isAdmin = Boolean(user && (user.isAdmin || user.isXXL));
  const allowedSet = isAdmin ? null : extractAllowedMenuSet(user);

  const out = [];
  for (const grp of SIDEBAR_MENU_GROUPS) {
    if (grp.requiresAdmin && !isAdmin) continue;
    const items = (grp.items || []).filter((item) => {
      if (item.requiresAdmin && !isAdmin) return false;
      if (!allowedSet) return true;
      if (item.alwaysVisible) return true;
      return allowedSet.has(item.menuKey) || allowedSet.has(grp.menuKey);
    });
    if (items.length > 0) {
      out.push({ ...grp, items });
    }
  }
  return out;
}

const { SIFRANTI_PRIVILEGE_KEYS } = require('@ros/skupni');

function getMenuDefinitionsForPrioritete() {
  const defs = [
    { name: SIFRANTI_PRIVILEGE_KEYS.EDIT_ALL, caption: 'Šifranti — Dodajanje in urejanje zapisov' },
    { name: SIFRANTI_PRIVILEGE_KEYS.DELETE_ALL, caption: 'Šifranti — Brisanje zapisov' }
  ];
  for (const grp of SIDEBAR_MENU_GROUPS) {
    defs.push({ name: grp.menuKey, caption: `[Skupina] ${grp.label}` });
    for (const item of grp.items || []) {
      defs.push({ name: item.menuKey, caption: `${grp.label} — ${item.label}` });
    }
  }
  return defs;
}

module.exports = {
  SIDEBAR_MENU_GROUPS,
  filterMenuForUser,
  getMenuDefinitionsForPrioritete
};
