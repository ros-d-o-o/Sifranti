'use strict';

const { getSifrantBySlug } = require('../services/sifrantiCatalog');

/**
 * Deklarativna konfiguracija Kontekstnega AI Wizarda za ROS Web Šifranti.
 * Opisuje vse zaslone, privzete stolpce za lokalno filtriranje in logične poslovne poteke.
 */
const sifrantiWizardConfig = {
  appCode: 'SIFRANTI',
  appName: 'ROS Web Šifranti',
  screens: [
    {
      id: 'cenik_kalkulacija',
      match: /^\/moduli\/ceniki\/(\d+)\/kalkulacija/i,
      entityGroup: 1,
      title: (m) => `Kalkulacija marže in Food Cost — Cenik #${m[1]}`,
      hint: (m) => `Uporabnik pregleduje kalkulacijo marže cenika #${m[1]}. Za filtriranje tabele uporabi \`filtriraj_trenutno_tabelo\`, za analizo negativnih marž ali visokega Food Costa pa \`analiza_marze_in_kontrola_receptur\` s cenikId=${m[1]}.`,
      defaultFilterColumn: 'Naziv artikla'
    },
    {
      id: 'cenik_po_artiklu',
      match: /^\/moduli\/ceniki\/po-artiklu/i,
      title: 'Ceniki po artiklu (NIVO4 čez vsa STRM)',
      hint: 'Uporabnik pregleduje ali masovno posodablja ceno enega artikla čez vsa prodajna mesta. Za primerjavo cen artikla uporabi `primerjaj_cene_artikla_med_ceniki`.',
      defaultFilterColumn: 'Naziv STRM'
    },
    {
      id: 'cenik_vr_edit',
      match: /^\/moduli\/ceniki\/(\d+)\/vrstica\/(\d+|nova)$/i,
      entityGroup: 1,
      subEntityGroup: 2,
      title: (m) => `Urejanje vrstice cenika #${m[1]} (artikel ${m[2]})`,
      hint: 'Uporabnik ureja vrstico cenika (CENIKVR) in spodaj njeno paketno sestavo (CENIKVR_VR). Če reče "filtriraj / prikaži ...", filtriraj tabelo sestave (CENIKVR_VR) z `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'cenik_detail',
      match: /^\/moduli\/ceniki\/(\d+)$/i,
      entityGroup: 1,
      title: (m) => `Cenik #${m[1]} — vrstice cenika (CENIKVR)`,
      hint: (m) =>
        `Uporabnik gleda vrstice cenika CENIK_ID=${m[1]}. Če vpiše "prikaži ...", "filtriraj ..." ali "poišči ..." (npr. "bazen", "kava", "pivo"), VEDNO uporabi \`filtriraj_trenutno_tabelo\` na trenutni tabeli vrstic (NE skači na seznam cenikov!). Za analizo (npr. cene 0, število paketov) uporabi \`pregled_vrstic_odprtega_cenika\` s cenikId=${m[1]}.`,
      defaultFilterColumn: 'Naziv',
      quickPrompts: [
        'Filtriraj vrstice po "kava"',
        'Prikaži artikle v tem ceniku s ceno 0',
        'Počisti filter tabele',
        'Kopiraj ta cenik na drugo stroškovno mesto'
      ]
    },
    {
      id: 'ceniki_aktivni',
      match: /^\/moduli\/ceniki\/aktivni$/i,
      title: 'Seznam aktivnih cenikov',
      hint: 'Uporabnik gleda seznam aktivnih cenikov (CENIKGL). Za filtriranje po nazivu, STRM ali opisu uporabi `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'Naziv STRM'
    },
    {
      id: 'ceniki_list',
      match: /^\/moduli\/ceniki$/i,
      title: 'Seznam vseh cenikov',
      hint: 'Uporabnik gleda seznam vseh cenikov (CENIKGL). Za filtriranje po nazivu, STRM ali šifri uporabi `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'receptura_detail',
      match: /^\/moduli\/recepture\/(\d+)$/i,
      entityGroup: 1,
      title: (m) => `Receptura #${m[1]} — sestavine (ARECEPT)`,
      hint: (m) =>
        `Uporabnik gleda sestavine recepture RECEPTURA_ID=${m[1]}. Če reče "filtriraj / prikaži ...", uporabi \`filtriraj_trenutno_tabelo\` na tabeli sestavin.`,
      defaultFilterColumn: 'NAZIVNIVO4'
    },
    {
      id: 'recepture_list',
      match: /^\/moduli\/recepture$/i,
      title: 'Seznam receptur (GLRECEPT)',
      hint: 'Uporabnik gleda seznam receptur. Za filtriranje uporabi `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'NAZIV'
    },
    {
      id: 'nivo4_uporaba',
      match: /^\/moduli\/nivo4\/uporaba/i,
      title: 'NIVO4 — Kje je artikel uporabljen (Where-Used)',
      hint: 'Uporabnik preverja, v katerih recepturah, cenikih, paketih in jedilnih listih nastopa izbran artikel NIVO4. Za novo poizvedbo uporabi `kje_je_artikel_uporabljen`.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'nivo4_uvoz',
      match: /^\/moduli\/nivo4\/uvoz/i,
      title: 'NIVO4 — Uvoz artiklov iz Excela / CSV',
      hint: 'Uporabnik uvaža artikle NIVO4 iz Excela (.xlsx) ali CSV z vmesnim predogledom in validacijo.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'servis_center',
      match: /^\/moduli\/servis/i,
      title: 'Servis, Diagnostika in Prenosi (GIS-HIS / Storitve)',
      hint: 'Uporabnik izvaja diagnostiko receptur, cenikov, tarif NIVO4 ali prenose v Storitve recepcije / HIS.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'nivo4_vnos',
      match: /^\/moduli\/nivo4(?:\/vnos)?(?:\/(\d+))?$/i,
      entityGroup: 1,
      title: (m) => (m[1] ? `NIVO4 Vnos — artikel #${m[1]}` : 'NIVO4 — Artikli / Nov vnos'),
      hint: 'Uporabnik je na obrazcu kompleksnega vnosa NIVO4. Za iskanje črtnih kod ali NIVO4A v podtabelah uporabi `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'bazen_karte',
      match: /^\/moduli\/bazen/i,
      title: 'Bazenske karte (BAZENKARTE)',
      hint: 'Uporabnik ureja ali pregleduje bazenske karte (enkratne, časovne, serijske, abonma, zaposleni). Za lokalno filtriranje tabele uporabi `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'Priimek'
    },
    {
      id: 'mobile_prodajna_mesta',
      match: /^\/moduli\/mobile\/prodajna-mesta/i,
      title: 'Mobile — Prodajna mesta, Mize in MOBINI',
      hint: 'Uporabnik ureja prodajna mesta (MOBILE_SETUP), mize (MOBILE_SETUP_MIZE) in JSON parametre MOBINI. Za filtriranje uporabi `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'mobile_hitre_tipke',
      match: /^\/moduli\/mobile\/hitre-tipke/i,
      title: 'Mobile — Hitre tipke (HITRETIPKE)',
      hint: 'Uporabnik ureja mrežo hitrih tipk na mobilni blagajni po STRM in skupinah. Za filtriranje tabele tipk uporabi `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'mobile_web_print',
      match: /^\/moduli\/mobile\/web-print/i,
      title: 'Mobile — WEB print test tiskalnikov',
      hint: 'Uporabnik testira mrežne POS tiskalnike prek SOAP servisa PosPrinterTestPrint.',
      defaultFilterColumn: 'Lokacija'
    },
    {
      id: 'mobile_aktivacija',
      match: /^\/moduli\/mobile\/aktivacija/i,
      title: 'Mobile — (De)aktiviraj napravo in verzije APK/EXE',
      hint: 'Uporabnik pregleduje aktivnost mobilnih naprav (MOBILE) ter zadnje instalirane verzije APK in EXE iz kronologije.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'narocila_storitve',
      match: /^\/moduli\/narocila-storitve/i,
      title: 'Naročila storitve (NAROC_GL / NAROC_VR)',
      hint: 'Uporabnik ureja ali pregleduje naročila storitev (glava NAROC_GL in postavke NAROC_VR). Za filtriranje tabele na zaslonu uporabi `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'Partner'
    },
    {
      id: 'boni_slabitev',
      match: /^\/moduli\/boni-slabitev/i,
      title: 'Boni — Slabitev (DBRECEPC.BONI)',
      hint: 'Uporabnik izvaja pregled salda, zgodovine, simulacijo ali knjigovodsko oslabitev darilnih/vrednostnih bonov.',
      defaultFilterColumn: 'Datum'
    },
    {
      id: 'kadris_uvoz',
      match: /^\/moduli\/kadris-uvoz/i,
      title: 'Kadris — Uvoz osebja (4. pot CSV <-> OSEBJE)',
      hint: 'Uporabnik primerja in sinhronizira kartice ter matične podatke osebja iz CSV datoteke Kadris/4. pot v DBRECEPC.OSEBJE.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'lojalnost_shema',
      match: /^\/moduli\/lojalnost/i,
      title: 'Lojalnostna shema (LOJALNOSTNA_SHEMA)',
      hint: 'Uporabnik ureja popuste in e-denar lojalnostne sheme po NIVO1–NIVO4, bonitetnih razredih in tipih lojalnosti.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'likvidacija_vzorci',
      match: /^\/moduli\/likvidacija\/vzorci/i,
      title: 'Likvidacija — Vzorci knjiženja (VZORCI)',
      hint: 'Uporabnik ureja ali kopira vzorce knjiženja likvidacije prejetih faktur.',
      defaultFilterColumn: 'Opis'
    },
    {
      id: 'delovni_nalogi',
      match: /^\/moduli\/delovni-nalogi/i,
      title: 'Delovni nalogi (DN_GL / DN_VR)',
      hint: 'Uporabnik ureja delovne naloge in njihove postavke. Za filtriranje tabele uporabi `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'jedilni_listi',
      match: /^\/moduli\/jedilni-listi/i,
      title: 'Jedilni listi (JEDILNI_GL / JEDILNI_VR)',
      hint: 'Uporabnik ureja jedilne liste po STRM in datumu, izvaja polnjenje Od–Do ali izpis internih naročil z granulacijo receptur.',
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'sifrant_grid',
      match: /^\/sifranti\/([^/?#]+)$/i,
      entityGroup: 1,
      title: (m) => {
        const def = getSifrantBySlug(m[1]);
        return def ? `Šifrant: ${def.title} (${def.table})` : `Šifrant: ${m[1]}`;
      },
      hint: (m) =>
        `Uporabnik gleda tabelo šifranta "${m[1]}". Če reče "filtriraj / prikaži ...", uporabi \`filtriraj_trenutno_tabelo\` na trenutni tabeli (brez ponovnega nalaganja strani).`,
      defaultFilterColumn: 'Naziv'
    },
    {
      id: 'register',
      match: /^\/register$/i,
      title: 'Centralni register vseh šifrantov',
      hint: 'Uporabnik gleda tabelo vseh šifrantov. Za filtriranje registra uporabi `filtriraj_trenutno_tabelo`.',
      defaultFilterColumn: 'Šifrant'
    },
    {
      id: 'home',
      match: /^\/$/,
      title: 'Naslovna stran ROS Web Šifranti',
      hint: 'Uporabnik je na naslovni strani. Lahko odpreš želeni šifrant, cenik ali recepturo.'
    }
  ],
  flows: [
    {
      name: 'Lokalno filtriranje tabele',
      screens: [
        'cenik_detail', 'cenik_vr_edit', 'ceniki_list', 'ceniki_aktivni',
        'receptura_detail', 'recepture_list', 'bazen_karte',
        'mobile_prodajna_mesta', 'mobile_hitre_tipke', 'mobile_web_print', 'mobile_aktivacija',
        'narocila_storitve', 'boni_slabitev', 'kadris_uvoz', 'lojalnost_shema',
        'likvidacija_vzorci', 'delovni_nalogi', 'jedilni_listi', 'sifrant_grid', 'register'
      ],
      instruction: 'Uporabi `filtriraj_trenutno_tabelo` za takojšnji filter brez zapuščanja zaslona in `pocisti_filtre_tabele` za izbris filtra.'
    },
    {
      name: 'Analiza odprtega cenika',
      screens: ['cenik_detail'],
      instruction: 'Za vprašanja o cenah 0, paketih, povprečni ceni ali seznamu artiklov v odprtem ceniku uporabi `pregled_vrstic_odprtega_cenika`.'
    },
    {
      name: 'Čarovnik za kopiranje cenika',
      screens: ['cenik_detail', 'ceniki_list', 'ceniki_aktivni'],
      instruction: 'Če uporabnik želi kopirati cenik (npr. na drug STRM ali s faktorjem/odstotkom), zberi izvorni cenikId (privzeto odprti cenik), ciljni STRM, datum, naziv in faktor ter uporabi `kopiraj_cenik_carovnik` (vedno s potrditveno kartico).'
    },
    {
      name: 'Čarovnik za spremembo cene vrstice',
      screens: ['cenik_detail', 'cenik_vr_edit'],
      instruction: 'Če uporabnik želi spremeniti Ceno 1 artikla v odprtem ceniku, uporabi `posodobi_ceno_v_ceniku` (s potrditveno kartico). Za masovno spremembo cen skupine artiklov za % faktor uporabi `masovna_sprememba_cen_v_ceniku`.'
    },
    {
      name: 'Analiza uporabe artikla (Where-Used) in nov artikel',
      screens: ['nivo4_vnos', 'nivo4_uporaba', 'sifrant_grid'],
      instruction: 'Za vprašanja "kje se uporablja artikel X" uporabi `kje_je_artikel_uporabljen`. Za vnos novega artikla z AI preverjanjem duplikatov in predlogom NIVO3 uporabi `preveri_partnerja_vies_in_duplikate` ali `ustvari_artikel_nivo4_carovnik`.'
    }
  ]
};

module.exports = {
  sifrantiWizardConfig
};
