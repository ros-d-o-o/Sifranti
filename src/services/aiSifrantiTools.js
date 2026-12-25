'use strict';

const { iniService, gdprService, queryRunner, dbManager, viesService } = require('@ros/core');
const { createKronologijaAiTool, createAiWizardEngine } = require('@ros/ai-assistant');
const {
  ALL_SIFRANTI_DEFINITIONS,
  getSifrantBySlug
} = require('./sifrantiCatalog');
const { sifrantiWizardConfig } = require('../ai/sifrantiWizardConfig');
const nivo4ModuleService = require('../modules/nivo4/nivo4ModuleService');
const nivo4ExtendedService = require('../modules/nivo4/nivo4ExtendedService');
const receptureService = require('../modules/recepture/receptureService');
const cenikiService = require('../modules/ceniki/cenikiService');
const servisService = require('../modules/servis/servisService');
const boniSlabitevService = require('../modules/boni/boniSlabitevService');
const jedilniListiService = require('../modules/jedilni-listi/jedilniListiService');
const mobileModuleService = require('../modules/mobile/mobileModuleService');
const sifrantiDecisionService = require('./sifrantiDecisionService');

const sifrantiWizard = createAiWizardEngine(sifrantiWizardConfig);

const BLOCKED_WRITE_SLUGS = new Set(['osebje', 'prioritete', 'uporabniki', 'firme']);
const NIVO1234_SLUGS = new Set(['nivo1', 'nivo2', 'nivo3', 'nivo4', 'nivo4a']);

const SIFRANTI_AI_SYSTEM_PROMPT = `Si ROS AI Pomočnik v spletni aplikaciji ROS Web Šifranti (centralno upravljanje 74+ šifrantov, artiklov NIVO1–NIVO4, Where-Used uporabe, receptur, cenikov in kalkulacij marže, jedilnih listov, bonov, bazenskih kart, mobilnih blagajn ROS Kasa/MOBINI, delovnih nalogov, likvidacije in diagnostičnega servisa).

Tvoje zmogljivosti in stroga pravila:
1. Vedno odgovarjaj v jasni, jedrnati slovenščini. Cene navajaj v EUR z dvema decimalkama.
2. Za pregled registra šifrantov, iskanje zapisov, artiklov NIVO4, Where-Used uporabe (\`kje_je_artikel_uporabljen\`), kalkulacije marž in kontrole receptur (\`analiza_marze_in_kontrola_receptur\`), primerjave cen med ceniki (\`primerjaj_cene_artikla_med_ceniki\`), jedilnih listov, simulacije bonov, diagnostike mobilnih blagajn (MOBINI) in EU VIES/duplikatov uporabi bralna orodja.
3. UPRAVLJANJE ZASLONA IN FILTROV (STROGA PREDNOST!):
   - Če je na zaslonu odprta tabela (npr. vrstice odprtega cenika, sestavine recepture, seznam šifranta) in uporabnik napiše "prikaži ...", "filtriraj ...", "poišči ..." brez zahteve po drugem modulu/ceniku, VEDNO uporabi \`filtriraj_trenutno_tabelo\` (ostani na trenutni strani!) oz. \`pocisti_filtre_tabele\` za počistitev filtrov.
   - Orodje \`odpri_ali_filtriraj_sifrant\` uporabi IZKLJUČNO takrat, ko uporabnik izrecno želi odpreti DRUG šifrant ali DRUG modul.
4. NAVODILA IN INTERAKTIVNI VODIČI:
   - Kadar uporabnik vpraša "kako naredim ...", "kje je gumb ...", "kaj pomeni ..." ali "zaženi vodič", najprej pokliči \`poisci_navodilo\`, po potrebi osvetli element z \`osvetli_element_na_zaslonu\` ali zaženi turo z \`zazeni_uvodni_vodic\`.
5. Pisalne akcije (shranjevanje zapisa šifranta, vnos novega artikla NIVO4, posodobitev cene, masovna sprememba cen s faktorjem, urejanje sestavine recepture, kopiranje cenika) delujejo IZKLJUČNO prek potrditvene kartice (preview -> uporabnik klikne Potrdi). Nikoli ne trdi, da je bila akcija že izvedena pred klikom na Potrdi.
6. STROGE OMEJITVE:
   - Brisanje šifrantnih zapisov, posegi v uporabnike/gesla (OSEBJE) ali pravice (PRIORITETE) preko AI niso dovoljeni.
   - Če je v SIFRANTIINI vklopljen parameter Nivo1234ReadOnly = 1, urejanje NIVO1–NIVO4 ni dovoljeno.
   - Vse spremembe gredo skozi obstoječe poslovne kontrole aplikacije ROS Šifranti in se beležijo v KRONOLOGIJA.`;

const SIFRANTI_TRANSCRIBE_PROMPT =
  'Si natančen prepisovalec slovenskega govora za poslovno aplikacijo ROS Web Šifranti (šifranti, artikli, NIVO1, NIVO2, NIVO3, NIVO4, recepture, normativi, ceniki, cene, marža, Food Cost, jedilni listi, boni slabitev, mobilne blagajne MOBINI, VIES, tarife DDV, enote mere kg kos liter, partnerji, stroškovna mesta). Vrni IZKLJUČNO čisto prepisano slovensko besedilo brez narekovajev, brez uvoda in brez dodatnih komentarjev.';

const SIFRANTI_QUICK_PROMPTS = [
  'Kje vse je uporabljen artikel NIVO4 (recepture, ceniki, jedilni listi)?',
  'Preveri kontrolo receptur in morebitne napake',
  'Prikaži aktivne cenike ali analiziraj maržo odprtega cenika',
  'Preveri partnerja v VIES in poišči potencialne duplikate',
  'Kako ustvarim nov artikel NIVO4 ali kopiram cenik?'
];

function formatSifrantiScreenContext(screenContext = {}, req = null) {
  return sifrantiWizard.formatScreenContext(screenContext, req);
}

function authorizeSifrantiTool({ tool, args, context }) {
  const user = context?.user;
  if (!user) {
    return { ok: false, error: 'Zahtevana je prijava.' };
  }
  const params = iniService.getParams() || {};
  if (params.sifrantiAiEnabled === false) {
    return { ok: false, error: 'AI pomočnik v Šifrantih je izklopljen v SIFRANTIINI.' };
  }
  if (tool.mode === 'confirm') {
    if (user.readOnly) {
      return { ok: false, error: 'Vaš račun ima samo pravico vpogleda (brez pisalnih akcij).' };
    }
    const slug = String(args?.slug || '').trim().toLowerCase();
    if (tool.name === 'shrani_zapis_sifranta') {
      if (BLOCKED_WRITE_SLUGS.has(slug)) {
        return { ok: false, error: `Urejanje občutljivega šifranta "${slug}" preko AI ni dovoljeno.` };
      }
      if (params.nivo1234ReadOnly && NIVO1234_SLUGS.has(slug)) {
        return { ok: false, error: 'Parameter SIFRANTIINI Nivo1234ReadOnly = 1 prepoveduje urejanje NIVO1–NIVO4.' };
      }
    }
  }
  return { ok: true };
}

function getSifrantiAiTools({ sifrantiService }) {
  return [
    ...sifrantiWizard.createStandardGridWizardTools(),
    {
      name: 'pregled_vrstic_odprtega_cenika',
      label: 'Pregled vrstic cenika',
      mode: 'read',
      description:
        'Prebere in analizira vrstice (CENIKVR) konkretnega cenika (privzeto trenutno odprtega na zaslonu). Uporabi za vprašanja kot "kateri artikli imajo ceno 0", "kateri so paketi", "poišči artikel v tem ceniku".',
      parameters: {
        type: 'object',
        properties: {
          cenikId: { type: 'integer', description: 'CENIK_ID (opcijsko — če ni podan, se vzame iz trenutno odprtega zaslona)' },
          q: { type: 'string', description: 'Opcijski filter po nazivu, šifri NIVO4 ali PLU' },
          samoCeneNic: { type: 'boolean', description: 'Če true, vrne samo vrstice s Cena 1 = 0' },
          samoPaketi: { type: 'boolean', description: 'Če true, vrne samo vrstice s PAKET > 0' }
        }
      },
      execute: async (args, context) => {
        const matched = sifrantiWizard.matchScreen(context?.screenContext || {});
        const cenikId = Number(args.cenikId || (matched.screenId.startsWith('cenik') ? matched.entityId : 0) || 0);
        if (!cenikId) {
          return { ok: false, summary: 'Navedite CENIK_ID ali najprej odprite cenik.' };
        }
        const detail = await cenikiService.loadCenikDetail(cenikId, { hideZero: false });
        if (!detail) {
          return { ok: false, summary: `Cenik #${cenikId} ne obstaja.` };
        }
        const q = String(args.q || '').trim().toLowerCase();
        let rows = detail.vrstice || [];
        if (q) {
          rows = rows.filter(
            (v) =>
              String(v.NIVO4_ID || '').includes(q) ||
              String(v.PLU || '').includes(q) ||
              String(v.NAZIV || '').toLowerCase().includes(q) ||
              String(v.BAZENITEM || '').toLowerCase().includes(q)
          );
        }
        if (args.samoCeneNic) {
          rows = rows.filter((v) => Number(v.CENA1 || 0) === 0);
        }
        if (args.samoPaketi) {
          rows = rows.filter((v) => Number(v.PAKET || 0) > 0);
        }
        return {
          ok: true,
          cenikId,
          cenikNaziv: detail.glava?.NAZIV || '',
          totalInCenik: (detail.vrstice || []).length,
          matchedCount: rows.length,
          summary: `V ceniku #${cenikId} (${detail.glava?.NAZIV || ''}) najdenih ${rows.length} od ${(detail.vrstice || []).length} vrstic.`,
          items: rows.slice(0, 40).map((v) => ({
            nivo4Id: v.NIVO4_ID,
            plu: v.PLU ?? '',
            naziv: v.NAZIV || '',
            cena1: Number(v.CENA1 || 0),
            cena2: Number(v.CENA2 || 0),
            paket: v.PAKET_LABEL || 'Normal',
            recept: v.RECEPT_LABEL || 'Ne',
            sestavaCnt: Number(v.SESTAVA_CNT || 0)
          }))
        };
      }
    },
    {
      name: 'seznam_sifrantov',
      label: 'Register šifrantov',
      mode: 'read',
      description: 'Poišče razpoložljive šifrante v aplikaciji ROS Šifranti po nazivu, kategoriji ali imenu tabele.',
      parameters: {
        type: 'object',
        properties: {
          q: { type: 'string', description: 'Iskalni niz po nazivu, slugu ali tabeli (opcijsko)' },
          kategorija: { type: 'string', description: 'Filter po kategoriji (opcijsko)' }
        }
      },
      execute: async (args) => {
        const q = String(args.q || '').trim().toLowerCase();
        const kat = String(args.kategorija || '').trim().toLowerCase();
        const list = ALL_SIFRANTI_DEFINITIONS.filter((d) => {
          if (kat && String(d.category || '').toLowerCase() !== kat) return false;
          if (!q) return true;
          return (
            String(d.slug || '').toLowerCase().includes(q) ||
            String(d.title || '').toLowerCase().includes(q) ||
            String(d.table || '').toLowerCase().includes(q) ||
            String(d.description || '').toLowerCase().includes(q)
          );
        });
        return {
          count: list.length,
          summary: `Najdenih ${list.length} šifrantov.`,
          items: list.slice(0, 40).map((d) => ({
            slug: d.slug,
            naziv: d.title,
            tabela: d.table,
            kategorija: d.category || '',
            url: `/sifranti/${d.slug}`
          }))
        };
      }
    },
    {
      name: 'isci_v_sifrantu',
      label: 'Iskanje v šifrantu',
      mode: 'read',
      description: 'Preišče zapise v izbranem šifrantu (po slugu, npr. partnerji, str-mesto, tarife, drzave, nivo1, nivo2, nivo3, nivo4).',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'Slug šifranta (npr. partnerji, str-mesto, tarife, nivo4)' },
          q: { type: 'string', description: 'Iskalni niz (opcijsko)' },
          limit: { type: 'integer', description: 'Največ vrstic (privzeto 20, največ 50)' }
        },
        required: ['slug']
      },
      execute: async (args, context) => {
        const slug = String(args.slug || '').trim().toLowerCase();
        const def = getSifrantBySlug(slug);
        if (!def) throw new Error(`Šifrant "${slug}" ne obstaja. Uporabite orodje seznam_sifrantov za točen slug.`);
        const limit = Math.min(50, Math.max(1, Number(args.limit || 20)));
        const rows = await sifrantiService.listSifrantRows(
          slug,
          { q: String(args.q || '').trim(), limit },
          context?.user || null
        );
        const list = Array.isArray(rows) ? rows : rows?.rows || [];
        if (slug === 'partnerji' && list.length > 0) {
          const params = iniService.getParams() || {};
          if (params.gdprPartner !== false && gdprService && typeof gdprService.logPartnerView === 'function') {
            await gdprService.logPartnerView({
              osebaId: context?.user?.osebaId || context?.user?.id || 0,
              partnerId: list[0].PARTNER_ID || 0,
              izvor: 'SIFRANTI_AI'
            }).catch(() => {});
          }
        }
        return {
          slug,
          naziv: def.title,
          count: list.length,
          summary: `Šifrant ${def.title}: najdenih ${list.length} zapisov.`,
          items: list.slice(0, limit)
        };
      }
    },
    {
      name: 'isci_artikel_nivo4',
      label: 'Iskanje artiklov NIVO4',
      mode: 'read',
      description: 'Poišče artikle v šifrantu NIVO4 po šifri ali nazivu.',
      parameters: {
        type: 'object',
        properties: {
          q: { type: 'string', description: 'Del naziva ali šifre artikla NIVO4' },
          limit: { type: 'integer', description: 'Največ zadetkov (privzeto 20)' }
        },
        required: ['q']
      },
      execute: async (args, context) => {
        const limit = Math.min(50, Math.max(1, Number(args.limit || 20)));
        const rows = await sifrantiService.listSifrantRows(
          'nivo4',
          { q: String(args.q || '').trim(), limit },
          context?.user || null
        );
        const list = Array.isArray(rows) ? rows : rows?.rows || [];
        return {
          count: list.length,
          summary: `Najdenih ${list.length} artiklov NIVO4 za "${args.q}".`,
          items: list.slice(0, limit).map((r) => ({
            nivo4Id: r.NIVO4_ID,
            naziv: r.NAZIV,
            nivo3Id: r.NIVO3_ID,
            emId: r.ENOTAMERE_ID || r.EM_ID,
            tarifaId: r.TARIFA_ID,
            receptura: r.RECEPTURA
          }))
        };
      }
    },
    {
      name: 'pregled_recepture',
      label: 'Pregled receptur',
      mode: 'read',
      description: 'Poišče recepture po nazivu/šifri ali prikaže podrobno sestavo (sestavine, količine, cene) za izbran recepturaId.',
      parameters: {
        type: 'object',
        properties: {
          recepturaId: { type: 'integer', description: 'NIVO4_ID recepture za podroben pregled sestavin (opcijsko)' },
          q: { type: 'string', description: 'Iskalni niz za seznam receptur (opcijsko)' },
          limit: { type: 'integer', description: 'Največ receptur na seznamu (privzeto 20)' }
        }
      },
      execute: async (args) => {
        if (args.recepturaId && Number(args.recepturaId) > 0) {
          const detail = await receptureService.loadRecepturaDetail(Number(args.recepturaId));
          if (!detail || !detail.header) throw new Error(`Receptura ID=${args.recepturaId} ne obstaja.`);
          const vrstice = (detail.vrstice || detail.rows || []).slice(0, 40);
          return {
            summary: `Receptura [${detail.header.NIVO4_ID}] ${detail.header.NAZIV} (${vrstice.length} sestavin).`,
            header: detail.header,
            sestavine: vrstice
          };
        }
        const limit = Math.min(40, Math.max(1, Number(args.limit || 20)));
        const list = await receptureService.listRecepture({ q: String(args.q || '').trim(), limit });
        const rows = Array.isArray(list) ? list : list?.rows || [];
        return {
          count: rows.length,
          summary: `Najdenih ${rows.length} receptur.`,
          items: rows.slice(0, limit)
        };
      }
    },
    {
      name: 'pregled_cenika',
      label: 'Pregled cenikov',
      mode: 'read',
      description: 'Prikaže aktivne cenike ali postavke in cene izbranega cenika (po cenikId).',
      parameters: {
        type: 'object',
        properties: {
          cenikId: { type: 'integer', description: 'CENIK_ID za podroben pregled postavk cenika (opcijsko)' },
          q: { type: 'string', description: 'Iskalni niz po nazivu cenika ali artikla (opcijsko)' },
          limit: { type: 'integer', description: 'Največ zapisov (privzeto 25)' }
        }
      },
      execute: async (args, context) => {
        const limit = Math.min(50, Math.max(1, Number(args.limit || 25)));
        if (args.cenikId && Number(args.cenikId) > 0) {
          const detail = await cenikiService.loadCenikDetail(Number(args.cenikId));
          if (!detail || !detail.header) throw new Error(`Cenik ID=${args.cenikId} ne obstaja.`);
          const q = String(args.q || '').trim().toLowerCase();
          let items = detail.vrstice || detail.items || [];
          if (q) {
            items = items.filter(
              (r) =>
                String(r.NAZIV || r.ARTIKEL_NAZIV || '').toLowerCase().includes(q) ||
                String(r.NIVO4_ID || '').includes(q)
            );
          }
          return {
            summary: `Cenik [${detail.header.CENIK_ID}] ${detail.header.NAZIV || ''}: ${items.length} postavk.`,
            header: detail.header,
            postavke: items.slice(0, limit)
          };
        }
        const rows = await cenikiService.listActiveCeniki({
          q: String(args.q || '').trim(),
          limit,
          user: context?.user || null
        });
        const list = Array.isArray(rows) ? rows : rows?.rows || [];
        return {
          count: list.length,
          summary: `Najdenih ${list.length} aktivnih cenikov.`,
          items: list.slice(0, limit)
        };
      }
    },
    {
      name: 'odpri_ali_filtriraj_sifrant',
      label: 'Odpri ali filtriraj šifrant na zaslonu',
      mode: 'read',
      description: 'Odpre izbran šifrant (/sifranti/:slug) ali modul (nivo4, recepture, ceniki) v brskalniku in po potrebi nastavi iskalni filter q.',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'Slug šifranta (npr. partnerji, str-mesto, tarife, nivo4) ali modul (recepture, ceniki, register)' },
          q: { type: 'string', description: 'Iskalni filter na zaslonu (opcijsko)' }
        },
        required: ['slug']
      },
      execute: async (args) => {
        const slug = String(args.slug || '').trim().toLowerCase();
        const q = String(args.q || '').trim();
        const qs = q ? `?q=${encodeURIComponent(q)}` : '';
        let url = '';
        const MODULE_ROUTES = {
          register: '/register',
          recepture: '/moduli/recepture',
          ceniki: '/moduli/ceniki',
          'ceniki-aktivni': '/moduli/ceniki/aktivni',
          'ceniki-po-artiklu': '/moduli/ceniki/po-artiklu',
          'nivo4-vnos': '/moduli/nivo4/vnos',
          uporaba: '/moduli/nivo4/uporaba',
          'where-used': '/moduli/nivo4/uporaba',
          uvoz: '/moduli/nivo4/uvoz',
          servis: '/moduli/servis',
          'jedilni-listi': '/moduli/jedilni-listi',
          bazen: '/moduli/bazen',
          'boni-slabitev': '/moduli/boni-slabitev',
          mobile: '/moduli/mobile/prodajna-mesta',
          'hitre-tipke': '/moduli/mobile/hitre-tipke',
          'delovni-nalogi': '/moduli/delovni-nalogi',
          likvidacija: '/moduli/likvidacija/vzorci',
          lojalnost: '/moduli/lojalnost',
          'narocila-storitve': '/moduli/narocila-storitve',
          kadris: '/moduli/kadris-uvoz',
          kronologija: '/kronologija'
        };
        if (MODULE_ROUTES[slug]) {
          url = `${MODULE_ROUTES[slug]}${qs}`;
        } else {
          const def = getSifrantBySlug(slug);
          if (!def) throw new Error(`Šifrant ali modul "${slug}" ne obstaja.`);
          url = `/sifranti/${def.slug}${qs}`;
        }
        return {
          ok: true,
          url,
          summary: `Odpiram ${url}.`,
          uiEffect: { type: 'navigate', url }
        };
      }
    },
    createKronologijaAiTool({
      db: 'GASTRO',
      authDb: 'DBRECEPC',
      tableName: 'KRONOLOGIJA',
      projektId: () => Number(iniService.getParams()?.projektNo || 90),
      kronologijaPath: '/kronologija',
      queryRunner,
      dbManager
    }),
    {
      name: 'shrani_zapis_sifranta',
      label: 'Shrani zapis v šifrant',
      mode: 'confirm',
      description: 'Pripravi dodajanje ali posodobitev zapisa v standardnem šifrantu. Vedno prikaže predogled in zahteva potrditev uporabnika.',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'Slug šifranta (npr. drzave, poste, tarife, enote-mere)' },
          isEdit: { type: 'boolean', description: 'true za posodobitev obstoječega zapisa, false za nov zapis' },
          poljaJson: { type: 'string', description: 'JSON niz s pari polje:vrednost zapisa (npr. {"NAZIV":"Slovenija"})' }
        },
        required: ['slug', 'poljaJson']
      },
      preview: async (args) => {
        const slug = String(args.slug || '').trim().toLowerCase();
        const def = getSifrantBySlug(slug);
        if (!def) throw new Error(`Šifrant "${slug}" ne obstaja.`);
        if (BLOCKED_WRITE_SLUGS.has(slug)) {
          throw new Error(`Urejanje občutljivega šifranta "${slug}" preko AI ni dovoljeno.`);
        }
        const params = iniService.getParams() || {};
        if (params.nivo1234ReadOnly && NIVO1234_SLUGS.has(slug)) {
          throw new Error('Parameter Nivo1234ReadOnly = 1 prepoveduje urejanje NIVO1–NIVO4.');
        }
        let polja = args.polja && typeof args.polja === 'object' ? args.polja : {};
        if (typeof args.poljaJson === 'string' && args.poljaJson.trim()) {
          try {
            polja = JSON.parse(args.poljaJson);
          } catch (_) {
            throw new Error('Neveljaven JSON v poljaJson.');
          }
        }
        const isEdit = Boolean(args.isEdit);
        return {
          title: `${isEdit ? 'Posodobitev' : 'Nov zapis'} v šifrantu ${def.title}`,
          summary: `${isEdit ? 'Posodobi' : 'Dodaj'} zapis v ${def.title} (${def.table}).`,
          details: { slug, tabela: def.table, isEdit, ...polja }
        };
      },
      execute: async (args, context) => {
        const slug = String(args.slug || '').trim().toLowerCase();
        const def = getSifrantBySlug(slug);
        if (!def) throw new Error(`Šifrant "${slug}" ne obstaja.`);
        let polja = args.polja && typeof args.polja === 'object' ? args.polja : {};
        if (typeof args.poljaJson === 'string' && args.poljaJson.trim()) {
          polja = JSON.parse(args.poljaJson);
        }
        const res = await sifrantiService.saveSifrantRow(
          slug,
          polja,
          Boolean(args.isEdit),
          context?.user || null
        );
        return {
          ok: true,
          message: `Zapis v šifrantu ${def.title} je bil uspešno shranjen.`,
          reloadPage: true,
          result: res
        };
      }
    },
    {
      name: 'posodobi_ceno_v_ceniku',
      label: 'Posodobi ceno v ceniku',
      mode: 'confirm',
      description: 'Pripravi spremembo prodajne cene obstoječega artikla (NIVO4_ID) v izbranem ceniku (CENIK_ID). Zahteva potrditev uporabnika.',
      parameters: {
        type: 'object',
        properties: {
          cenikId: { type: 'integer', description: 'CENIK_ID cenika' },
          nivo4Id: { type: 'integer', description: 'NIVO4_ID artikla v ceniku' },
          novaCena: { type: 'number', description: 'Nova prodajna cena v EUR' }
        },
        required: ['cenikId', 'nivo4Id', 'novaCena']
      },
      preview: async (args, context) => {
        const matched = sifrantiWizard.matchScreen(context?.screenContext || {});
        const cenikId = Number(args.cenikId || (matched.screenId.startsWith('cenik') ? matched.entityId : 0) || 0);
        const nivo4Id = Number(args.nivo4Id || 0);
        const novaCena = Number(args.novaCena);
        if (!cenikId || !nivo4Id || !Number.isFinite(novaCena) || novaCena < 0) {
          throw new Error('Navedite veljaven cenikId, nivo4Id in nenegativno novaCena.');
        }
        const vr = await cenikiService.loadCenikVrDetail(cenikId, nivo4Id);
        if (!vr || !vr.vrstica) {
          throw new Error(`Artikel NIVO4_ID=${nivo4Id} ne obstaja v ceniku CENIK_ID=${cenikId}.`);
        }
        const staraCena = Number(vr.vrstica.CENA1 || 0);
        return {
          title: `Sprememba cene v ceniku #${cenikId}`,
          summary: `Artikel [${nivo4Id}] ${vr.vrstica.NAZIV || ''}: ${staraCena.toFixed(2)} EUR → ${novaCena.toFixed(2)} EUR.`,
          rows: [
            { label: 'Cenik', value: `#${cenikId} ${vr.glava?.NAZIV || ''}` },
            { label: 'Artikel', value: `[${nivo4Id}] ${vr.vrstica.NAZIV || ''}` },
            { label: 'Stara Cena 1', value: `${staraCena.toFixed(2)} EUR` },
            { label: 'Nova Cena 1', value: `${novaCena.toFixed(2)} EUR` }
          ]
        };
      },
      execute: async (args, context) => {
        const matched = sifrantiWizard.matchScreen(context?.screenContext || {});
        const cenikId = Number(args.cenikId || (matched.screenId.startsWith('cenik') ? matched.entityId : 0) || 0);
        const nivo4Id = Number(args.nivo4Id || 0);
        const novaCena = Number(args.novaCena);
        const vr = await cenikiService.loadCenikVrDetail(cenikId, nivo4Id);
        if (!vr || !vr.vrstica) {
          throw new Error(`Artikel NIVO4_ID=${nivo4Id} ne obstaja v ceniku CENIK_ID=${cenikId}.`);
        }
        const payload = {
          ...vr.vrstica,
          _origNivo4Id: nivo4Id,
          NIVO4_ID: nivo4Id,
          CENA1: novaCena
        };
        const out = await cenikiService.saveCenikVr(cenikId, payload, context?.user || null);
        if (!out.ok) {
          throw new Error((out.errors || ['Napaka pri shranjevanju cene.']).join(' '));
        }
        return {
          ok: true,
          message: `Cena 1 artikla [${nivo4Id}] v ceniku #${cenikId} je posodobljena na ${novaCena.toFixed(2)} EUR.`,
          refreshPage: true
        };
      }
    },
    {
      name: 'kopiraj_cenik_carovnik',
      label: 'Čarovnik: Kopiraj cenik',
      mode: 'confirm',
      description:
        'Kopira celoten cenik (glavo CENIKGL, vse vrstice CENIKVR in paketne sestave CENIKVR_VR) na izbrano ciljno stroškovno mesto, datum in naziv z opcijskim faktorjem za cene (npr. 1.05 za +5 %). Zahteva potrditev uporabnika.',
      parameters: {
        type: 'object',
        properties: {
          sourceCenikId: { type: 'integer', description: 'Izvorni CENIK_ID (če ni podan, se vzame trenutno odprti cenik)' },
          targetStrmId: { type: 'integer', description: 'Ciljno stroškovno mesto (STR_MESTO_ID)' },
          targetDatum: { type: 'string', description: 'Datum veljavnosti novega cenika (YYYY-MM-DD ali DD.MM.YYYY)' },
          targetNaziv: { type: 'string', description: 'Naziv novega cenika (največ 20 znakov)' },
          faktor1: { type: 'number', description: 'Faktor za Cena 1 (privzeto 1, npr. 1.05 za +5 %)' },
          faktor2: { type: 'number', description: 'Faktor za Cena 2 (privzeto 1)' }
        },
        required: ['targetStrmId', 'targetDatum', 'targetNaziv']
      },
      preview: async (args, context) => {
        const matched = sifrantiWizard.matchScreen(context?.screenContext || {});
        const srcId = Number(args.sourceCenikId || (matched.screenId.startsWith('cenik') ? matched.entityId : 0) || 0);
        if (!srcId) throw new Error('Navedite izvorni sourceCenikId ali najprej odprite cenik.');
        const detail = await cenikiService.loadCenikDetail(srcId, { hideZero: false });
        if (!detail) throw new Error(`Izvorni cenik #${srcId} ne obstaja.`);
        const f1 = Number(args.faktor1 || 1) || 1;
        const f2 = Number(args.faktor2 || 1) || 1;
        return {
          title: `Kopiranje cenika #${srcId} → ${String(args.targetNaziv || '').slice(0, 20)}`,
          summary: `Kopiral bom ${(detail.vrstice || []).length} vrstic iz cenika #${srcId} na STRM ${args.targetStrmId} (datum ${args.targetDatum}, faktor C1=${f1}, C2=${f2}).`,
          rows: [
            { label: 'Izvorni cenik', value: `#${srcId} ${detail.glava?.NAZIV || ''}` },
            { label: 'Ciljni STRM', value: String(args.targetStrmId) },
            { label: 'Nov datum', value: String(args.targetDatum) },
            { label: 'Nov naziv', value: String(args.targetNaziv || '').slice(0, 20) },
            { label: 'Faktor Cena 1 / 2', value: `${f1} / ${f2}` },
            { label: 'Št. vrstic za kopiranje', value: String((detail.vrstice || []).length) }
          ]
        };
      },
      execute: async (args, context) => {
        const matched = sifrantiWizard.matchScreen(context?.screenContext || {});
        const srcId = Number(args.sourceCenikId || (matched.screenId.startsWith('cenik') ? matched.entityId : 0) || 0);
        const out = await cenikiService.copyCenik(srcId, args, context?.user || null);
        if (!out.ok) {
          throw new Error((out.errors || ['Kopiranje cenika ni uspelo.']).join(' '));
        }
        return {
          ok: true,
          cenikId: out.cenikId,
          message: `Nov cenik #${out.cenikId} je ustvarjen (kopiranih vrstic: ${out.copiedVr}, sestav: ${out.copiedVrVr}).`,
          uiEffect: { type: 'navigate', url: `/moduli/ceniki/${out.cenikId}` }
        };
      }
    },
    // =========================================================================
    // NOVA NAPREDNA BRALNA IN POTRDITVENA AI ORODJA (Faza 1 + 2)
    // =========================================================================
    {
      name: 'kje_je_artikel_uporabljen',
      label: 'Kje je artikel uporabljen (Where-Used)',
      mode: 'read',
      description:
        'Preveri, v katerih recepturah (ARECEPT), prodajnih cenikih (CENIKVR), paketnih sestavah (CENIKVR_VR), jedilnih listih (JEDILNI_VR), črtnih kodah (NIVO4BAR) in NIVO4A se uporablja izbrani artikel NIVO4_ID.',
      parameters: {
        type: 'object',
        properties: {
          nivo4Id: { type: 'integer', description: 'Šifra artikla NIVO4_ID (če ni podana, uporabi odprti artikel na zaslonu)' },
          datumCeniki: { type: 'string', description: 'Opcijski začetni datum za cenike (dd.mm.yyyy ali YYYY-MM-DD)' },
          odpriNaZaslonu: { type: 'boolean', description: 'true = odpri pregled Where-Used tudi v brskalniku' }
        }
      },
      execute: async (args, context) => {
        const sc = context?.screenContext || {};
        const matched = sifrantiWizard.matchScreen(sc);
        const id = Number(args.nivo4Id || sc.nivo4Id || (matched.screenId === 'nivo4_vnos' ? matched.entityId : 0) || 0);
        if (!id) return { ok: false, summary: 'Navedite šifro artikla NIVO4_ID (ali prej poiščite artikel z isci_artikel_nivo4).' };
        const res = await nivo4ExtendedService.findArticleWhereUsed(id, { datumCeniki: args.datumCeniki || null, limit: 60 });
        if (!res.ok) return { ok: false, summary: res.error || `Artikel [${id}] ne obstaja.` };
        const out = {
          ok: true,
          nivo4Id: id,
          naziv: res.article.NAZIV,
          counts: res.counts,
          recepture: res.recepture.slice(0, 15).map((r) => ({ id: r.RECEPTURA_ID, naziv: r.RECEPTURA_NAZIV, kolicina: r.KOLICINA })),
          ceniki: res.ceniki.slice(0, 15).map((c) => ({ cenikId: c.CENIK_ID, datum: c.DATUM_SLO, strm: `${c.STROSKOVNO_ID} ${c.STRM_NAZIV}`, cena1: Number(c.CENA1 || 0) })),
          jedilni: res.jedilni.slice(0, 10).map((j) => ({ jedilniId: j.JEDILNI_ID, datum: j.DATUM_SLO, strm: j.STR_MESTO_ID, naziv: j.JEDILNI_NAZIV })),
          summary: `Artikel [${id}] ${res.article.NAZIV} je uporabljen v ${res.counts.recepture} recepturah, ${res.counts.ceniki} cenikih (${res.counts.paketi} paketih), ${res.counts.jedilni} jedilnih listih in ${res.counts.barCodes} črtnih kodah.`
        };
        if (args.odpriNaZaslonu) {
          out.uiEffect = { type: 'navigate', url: `/moduli/nivo4/uporaba?nivo4Id=${id}` };
        }
        return out;
      }
    },
    {
      name: 'analiza_marze_in_kontrola_receptur',
      label: 'Analiza marže cenika in kontrola receptur',
      mode: 'read',
      description:
        'Izvede kalkulacijo marže in Food Cost % za izbrani ali trenutno odprti cenik (išče negativne marže in visok Food Cost) ali izvede sistemsko kontrolo napak v recepturah (manjkajoči GRECEPT, rekurzije, sirote, cene 0).',
      parameters: {
        type: 'object',
        properties: {
          cenikId: { type: 'integer', description: 'CENIK_ID za kalkulacijo marže (opcijsko — če je podan ali odprt na zaslonu, analizira maržo tega cenika)' },
          skladStrmId: { type: 'integer', description: 'Skladišče STRM za nabavne cene (opcijsko)' },
          kontrolaReceptur: { type: 'boolean', description: 'true = izvedi diagnostiko napak receptur (GRECEPT/ARECEPT) in cenikov' }
        }
      },
      execute: async (args, context) => {
        const sc = context?.screenContext || {};
        const matched = sifrantiWizard.matchScreen(sc);
        const cid = Number(args.cenikId || sc.cenikId || (matched.screenId.startsWith('cenik') ? matched.entityId : 0) || 0);
        if (cid > 0 && !args.kontrolaReceptur) {
          const data = await cenikiService.loadCenikKalkulacija(cid, { skladStrmId: Number(args.skladStrmId || 0) });
          if (!data) return { ok: false, summary: `Cenik #${cid} ne obstaja.` };
          const problematic = data.rows
            .filter((r) => r.status === 'NEGATIVE' || r.status === 'HIGH_FC')
            .sort((a, b) => b.foodCostPct - a.foodCostPct)
            .slice(0, 20);
          return {
            ok: true,
            cenikId: cid,
            cenikNaziv: data.glava.NAZIV,
            skladStrmId: data.skladStrmId,
            summaryStats: data.summary,
            problematicniArtikli: problematic.map((r) => ({
              nivo4Id: r.NIVO4_ID,
              naziv: r.NAZIV,
              cena1: r.cena1,
              nabavnaCena: r.nabavnaCena,
              marzaEur: r.marzaEur,
              foodCostPct: r.foodCostPct,
              status: r.status
            })),
            summary: `Cenik #${cid} (${data.glava.NAZIV}): povpr. Food Cost ${data.summary.avgFoodCostPct} %, negativnih marž: ${data.summary.negativeCount}, visok Food Cost (>40 %): ${data.summary.highFoodCostCount}, brez nab. cene: ${data.summary.noCostCount}.`
          };
        }
        const diag = await servisService.runFullDiagnostics();
        return {
          ok: true,
          recepture: {
            manjkajociGrecept: diag.recepture.missingGrecept.length,
            rekurzije: diag.recepture.recursions.length,
            siroteBrezNivo4: diag.recepture.orphanNivo4.length,
            sestavineCenaNic: diag.recepture.zeroPrice.length,
            primeriManjkajocih: diag.recepture.missingGrecept.slice(0, 10)
          },
          cenikiInNivo4: {
            neaktivniVCeniku: diag.cenikiNivo4.inactiveInCenik.length,
            pluNivoOdstopanja: diag.cenikiNivo4.pluMismatchCount,
            tarifeNivo4VsNivo3: diag.cenikiNivo4.tarifaMismatch.length,
            manjkajociNivo5: diag.cenikiNivo4.missingNivo5Count
          },
          jedilniKrozne: diag.jedilni.selfRef.length,
          summary: `Diagnostika: ${diag.recepture.missingGrecept.length} manjkajočih glav receptur, ${diag.recepture.recursions.length + diag.recepture.orphanNivo4.length} napak ARECEPT, ${diag.cenikiNivo4.tarifaMismatch.length} odstopanj tarif NIVO4/NIVO3, ${diag.cenikiNivo4.inactiveInCenik.length} neaktivnih artiklov v cenikih.`
        };
      }
    },
    {
      name: 'primerjaj_cene_artikla_med_ceniki',
      label: 'Primerjava cen artikla po cenikih / STRM',
      mode: 'read',
      description: 'Prikaže in primerja prodajne cene (Cena 1, Cena 2) izbranega artikla NIVO4 čez vse aktivne cenike oziroma vsa stroškovna mesta (STRM).',
      parameters: {
        type: 'object',
        properties: {
          nivo4Id: { type: 'integer', description: 'Šifra artikla NIVO4_ID' },
          onlyActive: { type: 'boolean', description: 'true = samo aktivni ceniki po STRM (privzeto true)' },
          odpriNaZaslonu: { type: 'boolean', description: 'true = odpri pogled /moduli/ceniki/po-artiklu v brskalniku' }
        },
        required: ['nivo4Id']
      },
      execute: async (args) => {
        const id = Number(args.nivo4Id || 0);
        const onlyActive = args.onlyActive !== false;
        const res = await cenikiService.listCenikiByNivo4(id, { onlyActive });
        if (!res.ok) return { ok: false, summary: res.error || 'Artikel ni najden.' };
        const prices = res.rows.map((r) => Number(r.CENA1 || 0)).filter((n) => n > 0);
        const minC = prices.length ? Math.min(...prices) : 0;
        const maxC = prices.length ? Math.max(...prices) : 0;
        const out = {
          ok: true,
          nivo4Id: id,
          naziv: res.article.NAZIV,
          count: res.rows.length,
          minCena1: minC,
          maxCena1: maxC,
          items: res.rows.slice(0, 30).map((r) => ({
            cenikId: r.CENIK_ID,
            strmId: r.STROSKOVNO_ID,
            strmNaziv: r.STRM_NAZIV,
            datum: r.DATUM_SLO,
            cena1: Number(r.CENA1 || 0),
            cena2: Number(r.CENA2 || 0)
          })),
          summary: `Artikel [${id}] ${res.article.NAZIV} najden v ${res.rows.length} ${onlyActive ? 'aktivnih ' : ''}cenikih (Cena 1: ${minC.toFixed(2)}–${maxC.toFixed(2)} EUR).`
        };
        if (args.odpriNaZaslonu) {
          out.uiEffect = { type: 'navigate', url: `/moduli/ceniki/po-artiklu?nivo4Id=${id}&onlyActive=${onlyActive ? '1' : '0'}` };
        }
        return out;
      }
    },
    {
      name: 'pregled_jedilnega_lista_in_surovin',
      label: 'Pregled jedilnih listov in surovin',
      mode: 'read',
      description: 'Prikaže jedilne liste (JEDILNI_GL) za izbrani STRM ali datumsko obdobje, ali pa surovinsko granulacijo za izbrani jedilniId.',
      parameters: {
        type: 'object',
        properties: {
          jedilniId: { type: 'integer', description: 'JEDILNI_ID za podroben pregled vrstic jedilnika (opcijsko)' },
          strmId: { type: 'integer', description: 'STR_MESTO_ID kuhinje/enote (opcijsko)' },
          datumOd: { type: 'string', description: 'Začetni datum dd.mm.yyyy ali YYYY-MM-DD (opcijsko)' },
          datumDo: { type: 'string', description: 'Končni datum dd.mm.yyyy ali YYYY-MM-DD (opcijsko)' }
        }
      },
      execute: async (args) => {
        if (args.jedilniId && Number(args.jedilniId) > 0) {
          const det = await jedilniListiService.loadJedilnikDetail(Number(args.jedilniId));
          if (!det || !det.glava) return { ok: false, summary: `Jedilni list #${args.jedilniId} ne obstaja.` };
          return {
            ok: true,
            glava: det.glava,
            vrstice: (det.vrstice || []).slice(0, 35),
            summary: `Jedilni list #${det.glava.JEDILNI_ID} (${det.glava.NAZIV || ''}, STRM ${det.glava.STR_MESTO_ID}): ${(det.vrstice || []).length} vrstic.`
          };
        }
        const list = await jedilniListiService.listJedilniListi({
          strmId: args.strmId ? Number(args.strmId) : 0,
          datumOd: args.datumOd || '',
          datumDo: args.datumDo || ''
        });
        const rows = Array.isArray(list) ? list : (list?.rows || []);
        return {
          ok: true,
          count: rows.length,
          items: rows.slice(0, 25),
          summary: `Najdenih ${rows.length} jedilnih listov.`
        };
      }
    },
    {
      name: 'simulacija_slabitve_bonov',
      label: 'Simulacija slabitve darilnih bonov',
      mode: 'read',
      description: 'Izvede bralno simulacijo knjigovodske slabitve darilnih/vrednostnih bonov (DBRECEPC.BONI) za izbrano obdobje in odstotek slabitve.',
      parameters: {
        type: 'object',
        properties: {
          datumOd: { type: 'string', description: 'Datum od (dd.mm.yyyy ali YYYY-MM-DD; opcijsko)' },
          datumDo: { type: 'string', description: 'Datum do (dd.mm.yyyy ali YYYY-MM-DD; opcijsko)' },
          procent: { type: 'number', description: 'Odstotek slabitve (npr. 100 za 100 %; privzeto 100)' }
        }
      },
      execute: async (args) => {
        const defRange = boniSlabitevService.resolveDefaultDateRange();
        const sim = await boniSlabitevService.runSlabitevSimulation({
          datumOd: args.datumOd || defRange.datumOdIso,
          datumDo: args.datumDo || defRange.datumDoIso,
          procent: args.procent ?? 100
        });
        if (!sim || !sim.ok) {
          return { ok: false, summary: (sim?.errors || ['Simulacija bonov ni uspela.']).join(' ') };
        }
        return {
          ok: true,
          steviloBonov: sim.count ?? sim.rows?.length ?? 0,
          skupajSaldo: sim.totalSaldo ?? sim.sumSaldo ?? 0,
          skupajSlabitev: sim.totalSlabitev ?? sim.sumSlabitev ?? 0,
          memo: String(sim.memoText || '').slice(0, 1200),
          summary: `Simulacija slabitve bonov (${args.datumOd || defRange.datumOdIso} – ${args.datumDo || defRange.datumDoIso}, ${args.procent ?? 100} %): najdenih ${sim.count ?? sim.rows?.length ?? 0} bonov.`
        };
      }
    },
    {
      name: 'diagnostika_mobile_blagajn',
      label: 'Diagnostika Mobile / ROS Kasa in MOBINI',
      mode: 'read',
      description: 'Prikaže seznam mobilnih prodajnih mest (MOBILE_SETUP), naprav (MOBILE), njihovih statusov (A/N) ali poišče konkretne JSON parametre v MOBINI.',
      parameters: {
        type: 'object',
        properties: {
          q: { type: 'string', description: 'Iskalni niz po nazivu prodajnega mesta, naprave ali MOBINI ključu (opcijsko)' },
          samoNeaktivne: { type: 'boolean', description: 'true = prikaži samo neaktivne mobilne naprave' }
        }
      },
      execute: async (args) => {
        const q = String(args.q || '').trim().toLowerCase();
        const [setups, devices] = await Promise.all([
          mobileModuleService.listMobileSetups().catch(() => []),
          mobileModuleService.listMobileDevicesForActivation().catch(() => [])
        ]);
        let filtSetups = Array.isArray(setups) ? setups : [];
        let filtDevices = Array.isArray(devices) ? devices : [];
        if (args.samoNeaktivne) {
          filtDevices = filtDevices.filter((d) => String(d.AKTIVNOST || '').toUpperCase() !== 'A');
        }
        if (q) {
          filtSetups = filtSetups.filter((s) =>
            `${s.MOBILE_SETUP_ID} ${s.NAZIV || ''} ${s.MOBINI || ''}`.toLowerCase().includes(q)
          );
          filtDevices = filtDevices.filter((d) =>
            `${d.MOBILE_ID} ${d.NAZIV || ''} ${d.OPOMBA || ''}`.toLowerCase().includes(q)
          );
        }
        return {
          ok: true,
          prodajnaMestaCount: filtSetups.length,
          napraveCount: filtDevices.length,
          prodajnaMesta: filtSetups.slice(0, 15).map((s) => ({ id: s.MOBILE_SETUP_ID, naziv: s.NAZIV, tocilnicaId: s.TOCILNICA_ID })),
          naprave: filtDevices.slice(0, 20).map((d) => ({ id: d.MOBILE_ID, naziv: d.NAZIV, aktivnost: d.AKTIVNOST, setupId: d.MOBILE_SETUP_ID })),
          summary: `Mobile diagnostika: ${filtSetups.length} prodajnih mest in ${filtDevices.length} mobilnih naprav${q ? ` za "${args.q}"` : ''}.`
        };
      }
    },
    {
      name: 'preveri_partnerja_vies_in_duplikate',
      label: 'VIES kontrola in AI detekcija duplikatov (Partnerji, Gostje, NIVO4)',
      mode: 'read',
      description:
        'Preveri EU davčno številko partnerja v sistemu VIES, poišče 100% in AI duplikate za PARTNER (NAZIV, NAS_ULICA, NAZIVPOSTA, DAVCNAST brez DAVCNASTSKUPINA), GOST (100%: ID_OS_DOK ali PRIIMEK + DAT_ROJSTVA; AI: IME, SPOL, PRIIMEK, NAS_ULICA, NAS_KRAJ, EMAIL) ali NIVO4, ter opcijsko poskenira celotno bazo za duplikate (`skenirajBazo: true`).',
      parameters: {
        type: 'object',
        properties: {
          entityType: { type: 'string', enum: ['PARTNER', 'GOST', 'NIVO4'], description: 'Tip entitete: PARTNER, GOST ali NIVO4' },
          skenirajBazo: { type: 'boolean', description: 'Če true (za PARTNER ali GOST), poskenira obstoječe zapise v bazi in vrne 100% ter AI skupine duplikatov.' },
          q: { type: 'string', description: 'Opcijski filter pri skeniranju baze (npr. priimek, kraj, naziv)' },
          naziv: { type: 'string', description: 'Predlagani naziv partnerja, gosta ali novega artikla' },
          davcnaSt: { type: 'string', description: 'EU davčna številka za VIES kontrolo in primerjavo (npr. SI12345678; za PARTNER)' },
          davcnaStSkupina: { type: 'string', description: 'Davčna številka skupine (DAVCNASTSKUPINA), če je partner član davčne skupine' },
          nasUlica: { type: 'string', description: 'Ulica in hišna številka (NAS_ULICA — za PARTNER ali GOST)' },
          nazivPosta: { type: 'string', description: 'Pošta / kraj partnerja (NAZIVPOSTA)' },
          priimek: { type: 'string', description: 'Priimek gosta (PRIIMEK — za GOST)' },
          ime: { type: 'string', description: 'Ime gosta (IME — za GOST)' },
          spol: { type: 'string', description: 'Spol gosta: M ali Z (SPOL — za GOST)' },
          datRojstva: { type: 'string', description: 'Datum rojstva gosta dd.mm.yyyy ali yyyy-mm-dd (DAT_ROJSTVA — za GOST)' },
          idOsDok: { type: 'string', description: 'Številka osebnega dokumenta gosta (ID_OS_DOK — za GOST)' },
          nasKraj: { type: 'string', description: 'Kraj bivanja gosta (NAS_KRAJ — za GOST)' },
          email: { type: 'string', description: 'E-pošta gosta (EMAIL — za GOST)' }
        },
        required: ['entityType']
      },
      execute: async (args, context) => {
        const entityType = String(args.entityType || 'PARTNER').toUpperCase();
        if (args.skenirajBazo && (entityType === 'PARTNER' || entityType === 'GOST')) {
          const scan = await sifrantiDecisionService.scanExistingDuplicates({
            entityType,
            q: String(args.q || args.priimek || args.naziv || '').trim(),
            limit: 25
          });
          return {
            ok: Boolean(scan.ok),
            entityType,
            scannedRows: scan.scannedRows || 0,
            exactGroups: scan.exactGroups || [],
            aiGroups: scan.aiGroups || [],
            summary: scan.ok
              ? `Skeniranje duplikatov (${entityType}, pregledanih ${scan.scannedRows} zapisov): najdenih ${(scan.exactGroups || []).length} 100% zagotovih skupin in ${(scan.aiGroups || []).length} potencialnih AI skupin.`
              : `Napaka pri skeniranju duplikatov: ${scan.error}`
          };
        }

        const naziv = String(args.naziv || '').trim();
        const davcnaSt = String(args.davcnaSt || '').trim();
        const davcnaStSkupina = String(args.davcnaStSkupina || '').trim();
        let nasUlica = String(args.nasUlica || '').trim();
        let nazivPosta = String(args.nazivPosta || '').trim();
        const priimek = String(args.priimek || '').trim();
        const ime = String(args.ime || '').trim();
        const spol = String(args.spol || '').trim();
        const datRojstva = String(args.datRojstva || '').trim();
        const idOsDok = String(args.idOsDok || '').trim();
        const nasKraj = String(args.nasKraj || '').trim();
        const email = String(args.email || '').trim();

        let vies = null;
        if (entityType === 'PARTNER' && davcnaSt && viesService?.checkVat) {
          vies = await viesService.checkVat(davcnaSt).catch((e) => ({ valid: false, errorMessage: e.message }));
          if (vies?.valid && vies.address && (!nasUlica || !nazivPosta) && typeof viesService.parseAddress === 'function') {
            const parsedAddr = viesService.parseAddress(vies.address);
            if (!nasUlica && parsedAddr?.street) nasUlica = parsedAddr.street;
            if (!nazivPosta && parsedAddr?.city) nazivPosta = parsedAddr.city;
          }
        }

        let dupOut = null;
        let catOut = null;
        const effectiveNaziv = naziv || (entityType === 'GOST' ? `${priimek} ${ime}`.trim() : (vies?.valid ? String(vies.name || '').trim() : ''));
        const hasLookupInput =
          effectiveNaziv.length >= 2 ||
          (entityType === 'PARTNER' && davcnaSt.length >= 4) ||
          (entityType === 'GOST' && (priimek.length >= 2 || idOsDok.length >= 3 || email.length >= 4));

        if (hasLookupInput) {
          const lookupType = entityType === 'NIVO4' ? 'nivo4' : (entityType === 'GOST' ? 'gost' : 'partner');
          const tokens = [];
          if (entityType === 'GOST') {
            if (idOsDok.length >= 3) tokens.push(idOsDok.replace(/[\s\-./]+/g, ''));
            if (priimek.length >= 2) tokens.push(priimek);
            else if (effectiveNaziv.length >= 2) tokens.push(effectiveNaziv.split(/\s+/)[0]);
            if (email.length >= 4) tokens.push(email);
          } else {
            if (effectiveNaziv.length >= 2) {
              tokens.push(effectiveNaziv.split(/\s+/).find((w) => w.length >= 3) || effectiveNaziv.slice(0, 6));
            }
            if (entityType === 'PARTNER' && sifrantiDecisionService.isMeaningfulVat(davcnaSt)) {
              const vatClean = davcnaSt.replace(/[\s-]+/g, '');
              tokens.push(vatClean);
              const vatDigits = vatClean.replace(/^[A-Z]{2}/i, '');
              if (vatDigits.length >= 6 && vatDigits !== vatClean) tokens.push(vatDigits);
            }
          }
          const uniqueTokens = Array.from(new Set(tokens.filter(Boolean)));
          const lookups = await Promise.all(
            uniqueTokens.map((tok) => sifrantiService.searchSifrantLookup(lookupType, tok, context?.user || null, 25).catch(() => []))
          );
          const seen = new Set();
          const existing = [];
          for (const batch of lookups) {
            for (const it of batch || []) {
              const idStr = String(it.ID ?? '').trim();
              if (!idStr || seen.has(idStr)) continue;
              seen.add(idStr);
              if (entityType === 'GOST') {
                existing.push({
                  id: it.ID,
                  naziv: it.NAZIV,
                  priimek: it.PRIIMEK || '',
                  ime: it.IME || '',
                  spol: it.SPOL || '',
                  datRojstva: it.DAT_ROJSTVA || '',
                  idOsDok: it.ID_OS_DOK || '',
                  nasUlica: it.NAS_ULICA || '',
                  nasKraj: it.NAS_KRAJ || it.EXTRA || '',
                  email: it.EMAIL || ''
                });
              } else {
                existing.push({
                  id: it.ID,
                  naziv: it.NAZIV,
                  davcna: it.DAVCNAST || '',
                  davcnaStSkupina: it.DAVCNASTSKUPINA ?? null,
                  nasUlica: it.NAS_ULICA || '',
                  nazivPosta: it.NAZIVPOSTA || it.EXTRA || '',
                  extra: it.DAVCNAST || it.EXTRA || ''
                });
              }
              if (existing.length >= 30) break;
            }
            if (existing.length >= 30) break;
          }
          dupOut = await sifrantiDecisionService.detectPotentialDuplicates({
            entityType,
            candidate:
              entityType === 'GOST'
                ? { priimek, ime, naziv: effectiveNaziv, spol, datRojstva, idOsDok, nasUlica, nasKraj, email }
                : { naziv: effectiveNaziv, davcna: davcnaSt, davcnaStSkupina: davcnaStSkupina || null, nasUlica, nazivPosta },
            existing
          });
          if (entityType === 'NIVO4' && effectiveNaziv.length >= 2) {
            const n3Rows = await sifrantiService.searchSifrantLookup('nivo3', '', context?.user || null, 180).catch(() => []);
            const categories = (n3Rows || []).map((c) => ({ id: c.ID, naziv: c.NAZIV }));
            catOut = await sifrantiDecisionService.suggestArticleCategory({ article: { naziv: effectiveNaziv }, categories });
          }
        }

        const dups = dupOut?.duplicates || [];
        const exactCount = dups.filter((d) => d.exactMatch || d.exactVatMatch).length;
        return {
          ok: true,
          entityType,
          vies: vies ? { valid: Boolean(vies.valid), vatId: vies.fullVatNumber || davcnaSt, name: vies.name || '', address: vies.address || '', error: vies.errorMessage || null } : null,
          duplicates: dups,
          suggestedNivo3: catOut?.result || null,
          summary:
            (vies ? `VIES (${davcnaSt}): ${vies.valid ? 'VELJAVNA (' + vies.name + ')' : (vies.errorMessage || 'NEVELJAVNA')}. ` : '') +
            (exactCount > 0 ? `100% ZAGOTOV DUPLIKAT (${entityType}): ${exactCount}. ` : '') +
            `Skupaj najdenih potencialnih duplikatov (${entityType}): ${dups.length}` +
            (catOut?.result?.matched ? ` | AI predlog NIVO3: [${catOut.result.suggestedId}] (${Math.round(catOut.result.confidence * 100)} %).` : '.')
        };
      }
    },
    {
      name: 'ustvari_artikel_nivo4_carovnik',
      label: 'Čarovnik: Nov artikel NIVO4',
      mode: 'confirm',
      description:
        'Pripravi vnos novega artikla NIVO4 s kaskadnim polnjenjem iz NIVO3 (avtomatska šifra NIVO4_ID, NIVO1/2, DDV tarifa, EM, konti) in validacijo vseh poslovnih pravil. Vedno zahteva potrditev uporabnika.',
      parameters: {
        type: 'object',
        properties: {
          nivo3Id: { type: 'integer', description: 'Skupina NIVO3_ID (obvezno)' },
          naziv: { type: 'string', description: 'Naziv novega artikla (obvezno)' },
          nazivZaRac: { type: 'string', description: 'Kratek naziv za račun (opcijsko)' },
          barCode: { type: 'string', description: 'Črtna koda EAN (opcijsko)' },
          enotaMereId: { type: 'integer', description: 'Override EM ID (opcijsko — sicer se prenese iz NIVO3)' },
          tarifaId: { type: 'integer', description: 'Override TARIFA_ID (opcijsko — sicer se prenese iz NIVO3)' }
        },
        required: ['nivo3Id', 'naziv']
      },
      preview: async (args, context) => {
        const params = iniService.getParams() || {};
        if (params.nivo1234ReadOnly) {
          throw new Error('Parameter Nivo1234ReadOnly = 1 prepoveduje dodajanje NIVO4.');
        }
        const isAdmin = Boolean(context?.user?.isAdmin || context?.user?.isXXL);
        const casc = await nivo4ModuleService.resolveNivo3Cascade(Number(args.nivo3Id), { isEdit: false, isAdmin });
        if (!casc.ok) throw new Error(casc.error || 'Skupina NIVO3 ni najdena.');
        const f = casc.fields;
        const naziv = String(args.naziv || '').trim();
        const payload = {
          ...f,
          _isEdit: '0',
          NAZIV: naziv,
          NAZIV_ZA_RAC: String(args.nazivZaRac || naziv).trim().slice(0, 60),
          BAR_CODE: String(args.barCode || '').trim(),
          ENOTA_MERE_ID: args.enotaMereId ? Number(args.enotaMereId) : f.ENOTA_MERE_ID,
          TARIFA_ID: args.tarifaId ? Number(args.tarifaId) : f.TARIFA_ID,
          V_UPORABI: 1
        };
        const check = nivo4ModuleService.validateNivo4BusinessRules(payload, { isEdit: false, isAdmin });
        if (!check.ok) throw new Error(check.errors.join(' '));
        return {
          title: `Nov artikel NIVO4 [${payload.NIVO4_ID}]`,
          summary: `Ustvaril bom nov artikel "${payload.NAZIV}" v skupini NIVO3 [${args.nivo3Id}] (${casc.nivo3?.NAZIV || ''}).`,
          rows: [
            { label: 'Predlagan NIVO4_ID', value: `${payload.NIVO4_ID} (${casc.numbering?.strategy || ''})` },
            { label: 'Hierarhija', value: `N1=${payload.NIVO1_ID} / N2=${payload.NIVO2_ID} / N3=${payload.NIVO3_ID}` },
            { label: 'Naziv', value: payload.NAZIV },
            { label: 'EM / Tarifa ID', value: `EM=${payload.ENOTA_MERE_ID} · Tarifa=${payload.TARIFA_ID}` },
            { label: 'Črtna koda', value: payload.BAR_CODE || '—' }
          ]
        };
      },
      execute: async (args, context) => {
        const isAdmin = Boolean(context?.user?.isAdmin || context?.user?.isXXL);
        const casc = await nivo4ModuleService.resolveNivo3Cascade(Number(args.nivo3Id), { isEdit: false, isAdmin });
        if (!casc.ok) throw new Error(casc.error || 'Skupina NIVO3 ni najdena.');
        const f = casc.fields;
        const naziv = String(args.naziv || '').trim();
        const payload = {
          ...f,
          _isEdit: '0',
          NAZIV: naziv,
          NAZIV_ZA_RAC: String(args.nazivZaRac || naziv).trim().slice(0, 60),
          BAR_CODE: String(args.barCode || '').trim(),
          ENOTA_MERE_ID: args.enotaMereId ? Number(args.enotaMereId) : f.ENOTA_MERE_ID,
          TARIFA_ID: args.tarifaId ? Number(args.tarifaId) : f.TARIFA_ID,
          V_UPORABI: 1
        };
        const res = await nivo4ModuleService.saveNivo4WithRules(payload, context?.user || null);
        if (!res.ok) throw new Error((res.errors || ['Shranjevanje NIVO4 ni uspelo.']).join(' '));
        return {
          ok: true,
          nivo4Id: res.nivo4Id,
          summary: `Artikel NIVO4 [${res.nivo4Id}] "${naziv}" je uspešno ustvarjen.`,
          uiEffect: { type: 'navigate', url: `/moduli/nivo4/vnos/${res.nivo4Id}` }
        };
      }
    },
    {
      name: 'masovna_sprememba_cen_v_ceniku',
      label: 'Masovna sprememba cen v ceniku (% faktor)',
      mode: 'confirm',
      description:
        'Preračuna prodajne cene v izbranem ali trenutno odprtem ceniku z množenjem s faktorjem (npr. 1.05 za +5 %) za cel cenik, NIVO1/NIVO2 skupino ali filter po nazivu. Vedno prikaže predogled spremenjenih cen pred potrditvijo.',
      parameters: {
        type: 'object',
        properties: {
          cenikId: { type: 'integer', description: 'CENIK_ID (če ni podan, uporabi odprti cenik na zaslonu)' },
          faktor1: { type: 'number', description: 'Faktor za Cena 1 (npr. 1.05 za +5 %, 0.90 za -10 %)' },
          faktor2: { type: 'number', description: 'Faktor za Cena 2 (privzeto 1 = brez spremembe)' },
          nivo1Id: { type: 'integer', description: 'Opcijski filter NIVO1_ID' },
          nivo2Id: { type: 'integer', description: 'Opcijski filter NIVO2_ID' },
          q: { type: 'string', description: 'Opcijski filter po nazivu artikla (npr. "kava")' },
          roundDecimals: { type: 'integer', description: 'Število decimalk zaokrožitve (privzeto 2)' }
        },
        required: ['faktor1']
      },
      preview: async (args, context) => {
        const matched = sifrantiWizard.matchScreen(context?.screenContext || {});
        const cid = Number(args.cenikId || context?.screenContext?.cenikId || (matched.screenId.startsWith('cenik') ? matched.entityId : 0) || 0);
        if (!cid) throw new Error('Navedite cenikId ali najprej odprite cenik.');
        const prev = await cenikiService.previewBulkFactorCenik(cid, args);
        if (!prev.ok) throw new Error(prev.error || 'Predogled ni uspel.');
        if (prev.changedCount === 0) throw new Error('Za izbrane pogoje se ne bi spremenila nobena vrstica cenika.');
        return {
          title: `Masovna sprememba cen — Cenik #${cid} (${prev.glava.NAZIV})`,
          summary: `Spremenil bom ${prev.changedCount} vrstic (faktor C1=${prev.faktor1}, C2=${prev.faktor2}, zaokr. na ${prev.roundDecimals} dec.).`,
          rows: prev.changes.slice(0, 12).map((c) => ({
            label: `[${c.nivo4Id}] ${c.naziv}`,
            value: `${c.oldC1.toFixed(2)} → ${c.newC1.toFixed(2)} EUR`
          }))
        };
      },
      execute: async (args, context) => {
        const matched = sifrantiWizard.matchScreen(context?.screenContext || {});
        const cid = Number(args.cenikId || context?.screenContext?.cenikId || (matched.screenId.startsWith('cenik') ? matched.entityId : 0) || 0);
        const out = await cenikiService.applyBulkFactorCenik(cid, args, context?.user || null);
        if (!out.ok) throw new Error((out.errors || ['Napaka pri posodobitvi cenika.']).join(' '));
        return {
          ok: true,
          summary: `Uspešno posodobljenih ${out.updated} vrstic v ceniku #${cid}.`,
          refreshPage: true
        };
      }
    },
    {
      name: 'dodaj_ali_posodobi_sestavino_recepture',
      label: 'Dodaj / posodobi sestavino recepture',
      mode: 'confirm',
      description:
        'Pripravi dodajanje ali spremembo količine sestavine (NIVO4_ID) v izbrani ali trenutno odprti recepturi (ARECEPT) ob popolnem spoštovanju časovnega verziranja RecepturePoCasu in kontrole rekurzije.',
      parameters: {
        type: 'object',
        properties: {
          recepturaId: { type: 'integer', description: 'RECEPTURA_ID (če ni podan, uporabi odprto recepturo na zaslonu)' },
          nivo4Id: { type: 'integer', description: 'NIVO4_ID sestavine' },
          kolicina: { type: 'number', description: 'Količina sestavine (mora biti različna od 0)' },
          isEdit: { type: 'boolean', description: 'true = posodobi obstoječo sestavino, false = dodaj novo sestavino' },
          opomba: { type: 'string', description: 'Opcijska opomba vrstice' }
        },
        required: ['nivo4Id', 'kolicina']
      },
      preview: async (args, context) => {
        const matched = sifrantiWizard.matchScreen(context?.screenContext || {});
        const recId = Number(args.recepturaId || (matched.screenId === 'receptura_detail' ? matched.entityId : 0) || 0);
        if (!recId) throw new Error('Navedite recepturaId ali najprej odprite recepturo.');
        const val = receptureService.validateRecepturaVrstica({
          recepturaId: recId,
          nivo4Id: args.nivo4Id,
          kolicina: args.kolicina
        });
        if (!val.ok) throw new Error(val.errors.join(' '));
        const rules = receptureService.getReceptureIniRules();
        return {
          title: `${args.isEdit ? 'Posodobitev' : 'Dodajanje'} sestavine v recepturo #${recId}`,
          summary: `Sestavina NIVO4 [${args.nivo4Id}], količina ${args.kolicina}${rules.recepturePoCasu ? ' (časovno verziranje SCD2 je AKTIVNO)' : ''}.`,
          rows: [
            { label: 'Receptura ID', value: String(recId) },
            { label: 'Sestavina NIVO4_ID', value: String(args.nivo4Id) },
            { label: 'Količina', value: String(args.kolicina) },
            { label: 'Način', value: rules.recepturePoCasu ? 'RecepturePoCasu (SCD Type 2)' : 'Klasični' }
          ]
        };
      },
      execute: async (args, context) => {
        const matched = sifrantiWizard.matchScreen(context?.screenContext || {});
        const recId = Number(args.recepturaId || (matched.screenId === 'receptura_detail' ? matched.entityId : 0) || 0);
        const out = await receptureService.saveRecepturaVrstica(
          recId,
          {
            _isEdit: args.isEdit ? '1' : '0',
            _origNivo4Id: args.nivo4Id,
            NIVO4_ID: args.nivo4Id,
            KOLICINA: args.kolicina,
            OPOMBA: args.opomba || ''
          },
          context?.user || null
        );
        if (!out.ok) throw new Error(out.error || 'Shranjevanje sestavine recepture ni uspelo.');
        return {
          ok: true,
          summary: `Sestavina [${args.nivo4Id}] v recepturi #${recId} je shranjena (količina ${args.kolicina}).`,
          refreshPage: true
        };
      }
    }
  ];
}

module.exports = {
  SIFRANTI_AI_SYSTEM_PROMPT,
  SIFRANTI_TRANSCRIBE_PROMPT,
  SIFRANTI_QUICK_PROMPTS,
  formatSifrantiScreenContext,
  authorizeSifrantiTool,
  getSifrantiAiTools
};
