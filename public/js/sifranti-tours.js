(function () {
  'use strict';

  function initSifrantiTours() {
    if (!window.RosTour || typeof window.RosTour.registerTours !== 'function') return;

    window.RosTour.registerTours([
      {
        id: 'sifranti-home',
        match: /^\/(?:register)?\/?$/i,
        steps: [
          {
            selector: 'aside nav',
            title: 'Hierarhični meni šifrantov',
            description: 'Vsi splošni šifranti, materiali NIVO, recepture, ceniki, jedilni listi, boni, mobilne blagajne in servis so urejeni po skupinah glede na vaše pravice (PRIORITETE).'
          },
          {
            selector: 'header select[name="firmaId"]',
            fallbackSelectors: ['header'],
            title: 'Aktivna firma (podjetje)',
            description: 'Če delate za več podjetij, lahko v zgornji vrstici hitro preklopite aktivno firmo.'
          },
          {
            selector: 'header button[title*="AI pomočnik"]',
            fallbackSelectors: ['#chatbot-dock'],
            title: 'AI Pomočnik za Šifrante',
            description: 'Vprašajte AI pomočnika v slovenščini ali z glasom: filtrira tabele, preveri Where-Used uporabo artikla, izračuna maržo cenika, preveri VIES in pripravi varne predoglede sprememb.'
          }
        ]
      },
      {
        id: 'sifranti-grid',
        match: /^\/sifranti\/[^/]+\/?$/i,
        steps: [
          {
            selector: 'button:has-text("Dodaj"), a[href*="/nivo4/vnos"]',
            fallbackSelectors: ['main button.bg-blue-600', 'main a.bg-blue-600'],
            title: 'Dodajanje novega zapisa',
            description: 'Nov zapis dodate levo/desno zgoraj. Pri partnerjih sta v modalnem oknu vgrajena EU VIES kontrola davčne številke in AI preverjanje duplikatov.'
          },
          {
            selector: 'table[data-grid-filter="true"], table[data-grid-sort="true"]',
            fallbackSelectors: ['main table'],
            title: 'Stolpčno filtriranje brez šumnikov',
            description: 'V vrstici pod glavami stolpcev lahko takoj filtrirate po poljubnem polju (c=č, s=š, z=ž). Pritisnite Enter za iskanje v celotni bazi.'
          }
        ]
      },
      {
        id: 'nivo4-vnos',
        match: /^\/moduli\/nivo4\/vnos/i,
        steps: [
          {
            selector: '#inpNivo3Id',
            title: '1. Najprej izberite NIVO3 (F2)',
            description: 'Izbira skupine NIVO3 samodejno kaskadno napolni NIVO2, NIVO1, tarifo DDV, enoto mere, konte in predlaga naslednjo prosto šifro NIVO4_ID.'
          },
          {
            selector: '#btnAiNivo4Assist',
            fallbackSelectors: ['#inpNaziv'],
            title: '2. AI Duplikati & Predlog NIVO3',
            description: 'Vpišite naziv novega artikla in kliknite AI Duplikati & NIVO3 — sistem preveri podobne obstoječe artikle in predlaga pravo skupino NIVO3.'
          },
          {
            selector: 'button[form="nivo4VnosForm"]',
            title: '3. Shranjevanje s poslovnimi kontrolami',
            description: 'Pred shranjevanjem se preverijo črtne kode, PLU, konsignacija, krožne recepture in zaklepi ob prometu.'
          }
        ]
      },
      {
        id: 'ceniki-detail',
        match: /^\/moduli\/ceniki\/\d+\/?$/i,
        steps: [
          {
            selector: 'a[href$="/vrstica/nova"]',
            title: 'Dodajanje vrstic in paketov',
            description: 'Dodajte nov artikel v cenik (z upoštevanjem FilterCenik) ali kliknite Uredi na vrstici za sestavo paketov (CENIKVR_VR).'
          },
          {
            selector: 'button:has-text("Quick Edit")',
            fallbackSelectors: ['a[href$="/kalkulacija"]'],
            title: 'Quick Edit, Faktor cen in Kalkulacija marže',
            description: 'Z gumbom Quick Edit hitro popravite več cen neposredno v tabeli; s Faktor cen preračunate skupino za %; s Kalkulacija & Marža preverite Food Cost %.'
          },
          {
            selector: 'table[data-grid-filter="true"]',
            title: 'Vrstice cenika s filtri',
            description: 'Filtrirajte vrstice po nazivu, šifri NIVO4 ali PLU — ali naročite AI pomočniku "prikaži kave" oziroma "poišči cene 0".'
          }
        ]
      },
      {
        id: 'servis-center',
        match: /^\/moduli\/servis/i,
        steps: [
          {
            selector: 'main h1',
            title: 'Diagnostični center s predogledom',
            description: 'Vsaka servisna kontrola najprej izpiše natančno število odkritih nepravilnosti (manjkajoče glave receptur, tarife NIVO4/NIVO3, neaktivni artikli v cenikih) in zahteva potrditev pred zapisom.'
          }
        ]
      }
    ]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSifrantiTours);
  } else {
    initSifrantiTours();
  }
})();
