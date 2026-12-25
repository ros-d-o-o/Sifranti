'use strict';

/**
 * Poslovni servis za Google Gemini Decisions API v aplikaciji ROS Web Šifranti.
 *
 * Scenariji (human-in-the-loop):
 *  - Detekcija potencialnih in 100% zagotovih duplikatov za:
 *      * PARTNER: 100% če je DAVCNAST enaka in DAVCNASTSKUPINA IS NULL; AI primerja NAZIV, NAS_ULICA, NAZIVPOSTA, DAVCNAST, DAVCNASTSKUPINA.
 *      * GOST: 100% če je enak ID_OS_DOK ali enak PRIIMEK + DAT_ROJSTVA; AI primerja IME, PRIIMEK, SPOL, DAT_ROJSTVA, ID_OS_DOK, NAS_ULICA, NAS_KRAJ, EMAIL.
 *      * NIVO4: AI primerjava artiklov.
 *  - Skeniranje obstoječih zapisov v bazi (`scanExistingDuplicates`) za PARTNER in GOST.
 *  - Semantični predlog razvrstitve novega artikla v skupino `NIVO1..NIVO3` (`choice` + `NONE`).
 *
 * Nikoli ne nadomešča SQL/INI kontekstnih filtrov (`nivo4FilterService`) ali davčnih checksumov.
 */

const { localConfig, iniService, queryRunner, dbManager } = require('@ros/core');
const {
  noulQuestion,
  choiceQuestion,
  classifyByConfidence,
  resolveDecisionSettings,
  safeCreateDecision
} = require('@ros/ai-assistant');

function getSifrantiDecisionSettings(override = null) {
  const base = resolveDecisionSettings({
    getConfig: localConfig.loadConfig,
    getIniParams: () => iniService.getParams()
  });
  if (!override || typeof override !== 'object') return base;
  return {
    ...base,
    ...override,
    available: Boolean((override.enabled ?? base.enabled) && (override.apiKey ?? base.apiKey))
  };
}

function isNullOrEmptyField(val) {
  return val === null || val === undefined || String(val).trim() === '';
}

function normalizeVatForCompare(raw) {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s\-./]+/g, '');
}

/**
 * Vrne true samo, če je davčna številka dejansko vnešena (ni prazna in ni placeholder
 * tipa '0', '00000000', 'SI000000', 'SI00000000', 'HR00000000000', 'ATU00000000', 'NEZNANO', 'XXXX').
 */
function isMeaningfulVat(raw) {
  const v = normalizeVatForCompare(raw);
  if (!v || v.length < 5) return false;
  if (/^(NA|NONE|NULL|BREZ|NEZNANO|UNKNOWN|TEST|X+)$/.test(v)) return false;
  const body = v.replace(/^(?:ATU|[A-Z]{2})/, '');
  if (!body || body.length < 4) return false;
  if (/^0+$/.test(body) || /^X+$/.test(body)) return false;
  if (!/[1-9]/.test(body)) return false;
  return true;
}

function areSameVat(vatA, vatB) {
  if (!isMeaningfulVat(vatA) || !isMeaningfulVat(vatB)) return false;
  const a = normalizeVatForCompare(vatA);
  const b = normalizeVatForCompare(vatB);
  if (a === b) return true;
  const stripSi = (v) => (/^SI\d{8}$/.test(v) ? v.slice(2) : v);
  const sa = stripSi(a);
  const sb = stripSi(b);
  return /^\d{8}$/.test(sa) && sa === sb;
}

function canonicalVatKey(raw) {
  if (!isMeaningfulVat(raw)) return '';
  const v = normalizeVatForCompare(raw);
  return /^SI\d{8}$/.test(v) ? v.slice(2) : v;
}

function normalizeDocId(raw) {
  const v = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s\-./]+/g, '');
  if (!v || v.length < 3) return '';
  if (/^0+$/.test(v) || /^X+$/.test(v) || /^(NA|NONE|NULL|BREZ|NEZNANO)$/.test(v)) return '';
  return v;
}

function normalizeNameToken(raw) {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/Đ/g, 'D')
    .replace(/\s+/g, ' ');
}

function normalizeSpol(raw) {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return '';
  if (s === 'Ž' || s === 'Z' || s === 'F' || s === 'ZENSKA' || s === 'ŽENSKA') return 'Z';
  if (s === 'M' || s === 'MOSKI' || s === 'MOŠKI') return 'M';
  return s.charAt(0);
}

function normalizeDateIso(val) {
  if (!val) return '';
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return '';
    return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
  }
  const s = String(val).trim();
  if (!s) return '';
  const eu = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
  if (eu) {
    return `${eu[3]}-${eu[2].padStart(2, '0')}-${eu[1].padStart(2, '0')}`;
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  return '';
}

function formatDateEu(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

function normalizePartnerRecord(raw = {}) {
  return {
    id: String(raw.id ?? raw.sifra ?? raw.PARTNER_ID ?? '').trim(),
    naziv: String(raw.naziv ?? raw.NAZIV ?? '').trim(),
    davcna: String(raw.davcna ?? raw.DAVCNAST ?? '').trim(),
    davcnaStSkupina: isNullOrEmptyField(raw.davcnaStSkupina ?? raw.DAVCNASTSKUPINA)
      ? null
      : String(raw.davcnaStSkupina ?? raw.DAVCNASTSKUPINA).trim(),
    nasUlica: String(raw.nasUlica ?? raw.NAS_ULICA ?? raw.ulica ?? '').trim(),
    nazivPosta: String(raw.nazivPosta ?? raw.NAZIVPOSTA ?? raw.kraj ?? raw.posta ?? raw.extra ?? '').trim()
  };
}

function normalizeGostRecord(raw = {}) {
  let priimek = String(raw.priimek ?? raw.PRIIMEK ?? '').trim();
  let ime = String(raw.ime ?? raw.IME ?? '').trim();
  let naziv = String(raw.naziv ?? raw.NAZIV ?? '').trim();
  if (!priimek && !ime && naziv) {
    const parts = naziv.split(/\s+/);
    priimek = parts[0] || '';
    ime = parts.slice(1).join(' ');
  }
  if (!naziv && (priimek || ime)) {
    naziv = `${priimek} ${ime}`.trim();
  }
  const datRojstva = normalizeDateIso(raw.datRojstva ?? raw.DAT_ROJSTVA);
  return {
    id: String(raw.id ?? raw.sifra ?? raw.GOST_ID ?? '').trim(),
    naziv,
    priimek,
    ime,
    spol: normalizeSpol(raw.spol ?? raw.SPOL),
    datRojstva,
    datRojstvaEu: formatDateEu(datRojstva),
    idOsDok: String(raw.idOsDok ?? raw.ID_OS_DOK ?? '').trim(),
    nasUlica: String(raw.nasUlica ?? raw.NAS_ULICA ?? '').trim(),
    nasKraj: String(raw.nasKraj ?? raw.NAS_KRAJ ?? raw.kraj ?? raw.extra ?? '').trim(),
    email: String(raw.email ?? raw.EMAIL ?? '').trim()
  };
}

function evaluateGostExactRule(cand, ex) {
  const docA = normalizeDocId(cand.idOsDok);
  const docB = normalizeDocId(ex.idOsDok);
  const sameDoc = Boolean(docA && docB && docA === docB);

  const priA = normalizeNameToken(cand.priimek);
  const priB = normalizeNameToken(ex.priimek);
  const dobA = cand.datRojstva;
  const dobB = ex.datRojstva;
  const samePriimekDob = Boolean(priA && priB && priA === priB && dobA && dobB && dobA === dobB);

  if (!sameDoc && !samePriimekDob) return null;

  let reason = '';
  if (sameDoc && samePriimekDob) {
    reason = 'Enak osebni dokument (ID_OS_DOK) ter priimek in datum rojstva (PRIIMEK + DAT_ROJSTVA).';
  } else if (sameDoc) {
    reason = 'Enaka številka osebnega dokumenta (ID_OS_DOK).';
  } else {
    reason = 'Enak priimek in datum rojstva (PRIIMEK + DAT_ROJSTVA).';
    const imeA = normalizeNameToken(cand.ime);
    const imeB = normalizeNameToken(ex.ime);
    const diffIme = Boolean(imeA && imeB && imeA !== imeB);
    const diffSpol = Boolean(cand.spol && ex.spol && cand.spol !== ex.spol);
    if (diffIme || diffSpol) {
      reason += ' (Opomba: različno ime ali spol — preverite možnost dvojčka.)';
    }
  }

  return {
    exactMatch: true,
    exactIdDocMatch: sameDoc,
    exactNameDobMatch: samePriimekDob,
    reason
  };
}

/**
 * Primerja predlagan nov zapis (PARTNER, GOST ali NIVO4) z SQL/FTS vrnjenimi kandidati
 * in oceni verjetnost podvojitve (100% deterministična pravila + Gemini Decisions `noul`).
 */
async function detectPotentialDuplicates({ entityType = 'PARTNER', candidate = {}, existing = [], settingsOverride = null, fetchImpl = null } = {}) {
  const settings = getSifrantiDecisionSettings(settingsOverride);
  const typeUpper = String(entityType || 'PARTNER').toUpperCase();
  const isPartner = typeUpper === 'PARTNER';
  const isGost = typeUpper === 'GOST';

  const normCandidate = isPartner
    ? normalizePartnerRecord(candidate)
    : isGost
      ? normalizeGostRecord(candidate)
      : {
          naziv: String(candidate?.naziv ?? candidate?.NAZIV ?? '').trim(),
          extra: String(candidate?.extra ?? candidate?.em ?? '').trim()
        };

  const validExisting = (Array.isArray(existing) ? existing : [])
    .map((ex) => {
      if (isPartner) return normalizePartnerRecord(ex);
      if (isGost) return normalizeGostRecord(ex);
      return {
        id: String(ex.id ?? ex.sifra ?? ex.NIVO4_ID ?? '').trim(),
        naziv: String(ex.naziv ?? ex.NAZIV ?? '').trim(),
        extra: String(ex.extra ?? ex.davcna ?? ex.em ?? '').trim()
      };
    })
    .filter((ex) => ex.id && (ex.naziv || (isGost && (ex.priimek || ex.idOsDok))))
    .slice(0, 30);

  const hasCandidateSignal = isPartner
    ? Boolean(normCandidate.naziv || normCandidate.davcna || normCandidate.nasUlica)
    : isGost
      ? Boolean(normCandidate.priimek || normCandidate.ime || normCandidate.naziv || normCandidate.idOsDok || normCandidate.email)
      : Boolean(normCandidate.naziv);

  if (!hasCandidateSignal || validExisting.length === 0) {
    return { ok: true, skipped: false, duplicates: [], meta: { comparedCount: 0, latencyMs: 0, model: settings.model } };
  }

  // 1. 100% deterministična pravila (brez potrebe po AI klicu)
  const exactDuplicates = [];
  const remainingForAi = [];

  for (const ex of validExisting) {
    if (
      isPartner &&
      areSameVat(normCandidate.davcna, ex.davcna) &&
      isNullOrEmptyField(ex.davcnaStSkupina) &&
      isNullOrEmptyField(normCandidate.davcnaStSkupina)
    ) {
      exactDuplicates.push({
        id: ex.id,
        naziv: ex.naziv,
        davcna: ex.davcna,
        davcnaStSkupina: ex.davcnaStSkupina,
        nasUlica: ex.nasUlica,
        nazivPosta: ex.nazivPosta,
        isDuplicate: true,
        exactMatch: true,
        exactVatMatch: true,
        confidence: 1,
        tier: 'auto',
        reason: 'Enaka davčna številka (DAVCNAST) brez davčne skupine (DAVCNASTSKUPINA je prazna).'
      });
      continue;
    }

    if (isGost) {
      const gostExact = evaluateGostExactRule(normCandidate, ex);
      if (gostExact) {
        exactDuplicates.push({
          ...ex,
          isDuplicate: true,
          exactMatch: true,
          exactIdDocMatch: gostExact.exactIdDocMatch,
          exactNameDobMatch: gostExact.exactNameDobMatch,
          confidence: 1,
          tier: 'auto',
          reason: gostExact.reason
        });
        continue;
      }
    }

    remainingForAi.push(ex);
  }

  if (remainingForAi.length === 0) {
    return {
      ok: true,
      skipped: false,
      duplicates: exactDuplicates,
      meta: { comparedCount: validExisting.length, exactMatches: exactDuplicates.length, latencyMs: 0, model: settings.model }
    };
  }

  if (!settings.available) {
    return {
      ok: exactDuplicates.length > 0,
      skipped: true,
      reason: !settings.enabled ? 'AI_DECISIONS_DISABLED' : 'API_KEY_MISSING',
      duplicates: exactDuplicates,
      meta: { comparedCount: validExisting.length, exactMatches: exactDuplicates.length, latencyMs: 0, model: settings.model }
    };
  }

  const questions = {};
  for (const ex of remainingForAi) {
    if (isPartner) {
      const candVatDisplay = isMeaningfulVat(normCandidate.davcna) ? normCandidate.davcna : '(ni vnešena)';
      const exVatDisplay = isMeaningfulVat(ex.davcna) ? ex.davcna : '(ni vnešena)';
      questions[`dup_${ex.id}`] = noulQuestion(
        `Ali novi partner ("${normCandidate.naziv}", NAS_ULICA="${normCandidate.nasUlica}", NAZIVPOSTA="${normCandidate.nazivPosta}", DAVCNAST="${candVatDisplay}", DAVCNASTSKUPINA="${normCandidate.davcnaStSkupina || 'NULL'}") predstavlja ISTO poslovno entiteto (duplikat) kot obstoječi partner id="${ex.id}" ("${ex.naziv}", NAS_ULICA="${ex.nasUlica}", NAZIVPOSTA="${ex.nazivPosta}", DAVCNAST="${exVatDisplay}", DAVCNASTSKUPINA="${ex.davcnaStSkupina || 'NULL'}")?`,
        {
          true_description: 'Gre za istega partnerja: ujemata se naziv in naslov (NAS_ULICA, NAZIVPOSTA) ali veljavna davčna številka (razlike le v kraticah, vrstnem redu besed, šumnikih, pravni obliki d.o.o./s.p. ali zapisu ulice/hišne številke).',
          false_description: 'Gre za drugega partnerja ali ločeno enoto/člana davčne skupine (različen naziv, različna ulica NAS_ULICA, druga pošta NAZIVPOSTA; nevnešena ali ničelna davčna številka kot SI000000 ni znak duplikata).'
        }
      );
    } else if (isGost) {
      questions[`dup_${ex.id}`] = noulQuestion(
        `Ali novi gost (PRIIMEK="${normCandidate.priimek}", IME="${normCandidate.ime}", SPOL="${normCandidate.spol}", DAT_ROJSTVA="${normCandidate.datRojstvaEu || normCandidate.datRojstva}", ID_OS_DOK="${normCandidate.idOsDok}", NAS_ULICA="${normCandidate.nasUlica}", NAS_KRAJ="${normCandidate.nasKraj}", EMAIL="${normCandidate.email}") predstavlja ISTO osebo (duplikat) kot obstoječi gost id="${ex.id}" (PRIIMEK="${ex.priimek}", IME="${ex.ime}", SPOL="${ex.spol}", DAT_ROJSTVA="${ex.datRojstvaEu || ex.datRojstva}", ID_OS_DOK="${ex.idOsDok}", NAS_ULICA="${ex.nasUlica}", NAS_KRAJ="${ex.nasKraj}", EMAIL="${ex.email}")?`,
        {
          true_description: 'Gre za isto fizično osebo (gosta): ujemajo se ime, priimek, spol, naslov (NAS_ULICA, NAS_KRAJ), e-pošta (EMAIL) ali datum rojstva (razlike le v šumnikih, zatipkih, zamenjanem vrstnem redu ime/priimek ali okrajšavi ulice).',
          false_description: 'Gre za drugo osebo (npr. zakonec ali otrok na istem naslovu — drugačno ime, drug spol ali različen datum rojstva).'
        }
      );
    } else {
      questions[`dup_${ex.id}`] = noulQuestion(
        `Ali novi zapis ${typeUpper} ("${normCandidate.naziv}") predstavlja ISTO poslovno entiteto (duplikat) kot obstoječi zapis id="${ex.id}" ("${ex.naziv}")?`,
        {
          true_description: 'Gre za isti artikel ali isto entiteto (razlika le v kraticah, vrstnem redu besed ali šumnikih).',
          false_description: 'Gre za različen artikel (druga velikost/okus/pakiranje) ali drugo entiteto.'
        }
      );
    }
  }

  const contextStr = isPartner
    ? 'ROS Šifranti: zaznava potencialnih duplikatov za PARTNER. Vedno primerjaj NAZIV, NAS_ULICA, NAZIVPOSTA, DAVCNAST in DAVCNASTSKUPINA. Če je DAVCNAST prazna ali placeholder (npr. SI000000, 00000000), to NIKOLI ne pomeni duplikata samo po sebi — v tem primeru odločaj izključno po podobnosti NAZIV, NAS_ULICA in NAZIVPOSTA.'
    : isGost
      ? 'ROS Šifranti: zaznava potencialnih duplikatov za GOST (fizične osebe). Vedno primerjaj IME, PRIIMEK, SPOL, DAT_ROJSTVA, ID_OS_DOK, NAS_ULICA, NAS_KRAJ in EMAIL. Pazi, da ne zamenjaš zakoncev ali družinskih članov na istem naslovu (različno ime/spol/datum rojstva = false).'
      : `ROS Šifranti: zaznava potencialnih duplikatov za tip entitete ${typeUpper}.`;

  const aiNewRecord = isPartner
    ? { ...normCandidate, davcna: isMeaningfulVat(normCandidate.davcna) ? normCandidate.davcna : '' }
    : normCandidate;
  const aiExistingCandidates = isPartner
    ? remainingForAi.map((ex) => ({ ...ex, davcna: isMeaningfulVat(ex.davcna) ? ex.davcna : '' }))
    : remainingForAi;

  const dec = await safeCreateDecision({
    enabled: settings.enabled,
    apiKey: settings.apiKey,
    model: settings.model,
    input: JSON.stringify({
      context: contextStr,
      newRecord: aiNewRecord,
      existingCandidates: aiExistingCandidates
    }),
    questions,
    timeoutMs: settings.timeoutMs,
    fetchImpl
  });

  if (!dec.ok) {
    return {
      ok: exactDuplicates.length > 0,
      skipped: dec.skipped,
      reason: dec.reason,
      duplicates: exactDuplicates,
      meta: { comparedCount: validExisting.length, exactMatches: exactDuplicates.length, latencyMs: dec.latencyMs || 0, model: settings.model }
    };
  }

  const aiDuplicates = remainingForAi
    .map((ex) => {
      const ans = dec.answers[`dup_${ex.id}`] || null;
      const isDuplicate = Boolean(ans?.noul ?? ans?.value);
      const confidence = Number(ans?.confidence ?? 0);
      return {
        ...(isPartner || isGost ? ex : { id: ex.id, naziv: ex.naziv }),
        isDuplicate,
        exactMatch: false,
        exactVatMatch: false,
        confidence,
        tier: classifyByConfidence(ans, {
          autoThreshold: settings.minConfidenceAuto,
          warnThreshold: settings.minConfidenceWarn
        })
      };
    })
    .filter((d) => d.isDuplicate && d.tier !== 'low')
    .sort((a, b) => b.confidence - a.confidence);

  const duplicates = [...exactDuplicates, ...aiDuplicates];

  return {
    ok: true,
    skipped: false,
    duplicates,
    meta: {
      comparedCount: validExisting.length,
      exactMatches: exactDuplicates.length,
      latencyMs: dec.latencyMs || 0,
      model: dec.model || settings.model,
      cost: dec.cost || null
    }
  };
}

/**
 * Čista funkcija (testirljiva brez baze): iz seznama zapisov PARTNER ali GOST
 * združi 100% zagotove skupine duplikatov in pripravi potencialne pare za AI oceno.
 */
function buildDuplicateScanGroups(entityType, rawRows = []) {
  const typeUpper = String(entityType || 'PARTNER').toUpperCase();
  const exactGroups = [];
  const candidateBuckets = [];
  const exactPairedIds = new Set();

  if (typeUpper === 'PARTNER') {
    const rows = (rawRows || []).map(normalizePartnerRecord).filter((r) => r.id);
    // 100% pravilo: enaka DAVCNAST in DAVCNASTSKUPINA IS NULL
    const byVat = new Map();
    for (const r of rows) {
      const vk = canonicalVatKey(r.davcna);
      if (vk && isNullOrEmptyField(r.davcnaStSkupina)) {
        if (!byVat.has(vk)) byVat.set(vk, []);
        byVat.get(vk).push(r);
      }
    }
    for (const [vk, list] of byVat.entries()) {
      if (list.length >= 2) {
        list.forEach((r) => exactPairedIds.add(r.id));
        exactGroups.push({
          matchKey: `DŠ: ${list[0].davcna || vk}`,
          reason: 'Enaka davčna številka (DAVCNAST) brez davčne skupine (DAVCNASTSKUPINA IS NULL)',
          records: list
        });
      }
    }

    // Potencialni pari za AI: enak kraj + enaka prva beseda naziva ALI enaka ulica + kraj
    const byNameCity = new Map();
    for (const r of rows) {
      const firstWord = normalizeNameToken(r.naziv).split(' ')[0];
      const city = normalizeNameToken(r.nazivPosta);
      const street = normalizeNameToken(r.nasUlica);
      const keys = [];
      if (firstWord && firstWord.length >= 3 && city) keys.push(`NC:${firstWord}|${city}`);
      if (street && street.length >= 4 && city) keys.push(`SC:${street}|${city}`);
      for (const k of keys) {
        if (!byNameCity.has(k)) byNameCity.set(k, []);
        byNameCity.get(k).push(r);
      }
    }
    const seenPair = new Set();
    for (const list of byNameCity.values()) {
      if (list.length < 2) continue;
      const base = list[0];
      const others = list.slice(1).filter((o) => {
        const pk = [base.id, o.id].sort().join(':');
        if (seenPair.has(pk)) return false;
        if (exactPairedIds.has(base.id) && exactPairedIds.has(o.id)) return false;
        seenPair.add(pk);
        return true;
      });
      if (others.length > 0) {
        candidateBuckets.push({ base, others: others.slice(0, 5), reason: 'Podoben naziv / ulica (NAS_ULICA) in pošta (NAZIVPOSTA)' });
      }
    }
  } else if (typeUpper === 'GOST') {
    const rows = (rawRows || []).map(normalizeGostRecord).filter((r) => r.id);
    // 100% pravilo A: enak ID_OS_DOK
    const byDoc = new Map();
    for (const r of rows) {
      const dk = normalizeDocId(r.idOsDok);
      if (dk) {
        if (!byDoc.has(dk)) byDoc.set(dk, []);
        byDoc.get(dk).push(r);
      }
    }
    for (const [dk, list] of byDoc.entries()) {
      if (list.length >= 2) {
        list.forEach((r) => exactPairedIds.add(r.id));
        exactGroups.push({
          matchKey: `ID_OS_DOK: ${list[0].idOsDok || dk}`,
          reason: 'Enaka številka osebnega dokumenta (ID_OS_DOK)',
          records: list
        });
      }
    }

    // 100% pravilo B: enak PRIIMEK + DAT_ROJSTVA
    const byPriDob = new Map();
    for (const r of rows) {
      const pk = normalizeNameToken(r.priimek);
      if (pk && r.datRojstva) {
        const key = `${pk}|${r.datRojstva}`;
        if (!byPriDob.has(key)) byPriDob.set(key, []);
        byPriDob.get(key).push(r);
      }
    }
    for (const [, list] of byPriDob.entries()) {
      if (list.length >= 2) {
        const ids = list.map((r) => r.id).sort().join(',');
        // Če je bila popolnoma enaka skupina že zajeta prek ID_OS_DOK, je ne podvajamo
        const alreadySame = exactGroups.some((g) => g.records.map((r) => r.id).sort().join(',') === ids);
        if (!alreadySame) {
          list.forEach((r) => exactPairedIds.add(r.id));
          exactGroups.push({
            matchKey: `${list[0].priimek} · ${list[0].datRojstvaEu}`,
            reason: 'Enak priimek in datum rojstva (PRIIMEK + DAT_ROJSTVA)',
            records: list
          });
        }
      }
    }

    // Potencialni pari za AI: enak EMAIL ali enak PRIIMEK + NAS_KRAJ ali enak PRIIMEK + IME
    const bySoft = new Map();
    for (const r of rows) {
      const pri = normalizeNameToken(r.priimek);
      const ime = normalizeNameToken(r.ime);
      const kraj = normalizeNameToken(r.nasKraj);
      const email = String(r.email || '').trim().toLowerCase();
      const keys = [];
      if (email && email.includes('@')) keys.push(`EM:${email}`);
      if (pri && ime) keys.push(`PI:${pri}|${ime}`);
      if (pri && kraj) keys.push(`PK:${pri}|${kraj}`);
      for (const k of keys) {
        if (!bySoft.has(k)) bySoft.set(k, []);
        bySoft.get(k).push(r);
      }
    }
    const seenPair = new Set();
    for (const list of bySoft.values()) {
      if (list.length < 2) continue;
      const base = list[0];
      const others = list.slice(1).filter((o) => {
        const pk = [base.id, o.id].sort().join(':');
        if (seenPair.has(pk)) return false;
        if (exactPairedIds.has(base.id) && exactPairedIds.has(o.id)) return false;
        seenPair.add(pk);
        return true;
      });
      if (others.length > 0) {
        candidateBuckets.push({ base, others: others.slice(0, 5), reason: 'Podobni podatki gosta (ime, priimek, spol, naslov, kraj, email)' });
      }
    }
  }

  return { exactGroups, candidateBuckets };
}

/**
 * Skenira obstoječe zapise v bazi (GASTRO.PARTNER ali DBRECEPC.GOST) in vrne:
 *  - `exactGroups`: 100% zagotove skupine duplikatov
 *  - `aiGroups`: potencialne skupine, potrjene prek Gemini Decisions API (če je vklopljen)
 */
async function scanExistingDuplicates({ entityType = 'PARTNER', q = '', limit = 60, settingsOverride = null, fetchImpl = null } = {}) {
  const typeUpper = String(entityType || 'PARTNER').toUpperCase();
  if (!['PARTNER', 'GOST'].includes(typeUpper)) {
    return { ok: false, error: 'Podprta tipa za skeniranje duplikatov sta PARTNER in GOST.' };
  }
  const maxGroups = Math.max(5, Math.min(Number(limit) || 60, 100));
  const dialect = dbManager.getActiveDialect();
  const cv = (expr, len = 120) => dialect.castVarchar(expr, len);
  const cleanQ = String(q || '').trim();
  const hasQ = cleanQ ? 1 : 0;
  const qLike = `%${cleanQ}%`;

  let rows = [];
  if (typeUpper === 'PARTNER') {
    const sql = `SELECT PARTNER_ID, NAZIV, DAVCNAST, DAVCNASTSKUPINA, NAS_ULICA, NAZIVPOSTA
                 FROM PARTNER
                 WHERE COALESCE(V_UPORABI, 1) = 1
                   AND (:hasQ = 0
                        OR UPPER(${cv('NAZIV', 120)}) LIKE UPPER(:qLike)
                        OR UPPER(${cv('DAVCNAST', 40)}) LIKE UPPER(:qLike)
                        OR UPPER(${cv('NAS_ULICA', 100)}) LIKE UPPER(:qLike)
                        OR UPPER(${cv('NAZIVPOSTA', 80)}) LIKE UPPER(:qLike))
                 ORDER BY DAVCNAST, NAZIV`;
    rows = await queryRunner.query(dialect.limitQuery(sql, 2000), { hasQ, qLike }, { db: 'GASTRO' });
  } else {
    const sql = `SELECT GOST_ID, NAZIV, PRIIMEK, IME, SPOL, DAT_ROJSTVA, ID_OS_DOK, NAS_ULICA, NAS_KRAJ, EMAIL
                 FROM GOST
                 WHERE (:hasQ = 0
                        OR UPPER(${cv('NAZIV', 120)}) LIKE UPPER(:qLike)
                        OR UPPER(${cv('PRIIMEK', 80)}) LIKE UPPER(:qLike)
                        OR UPPER(${cv('IME', 80)}) LIKE UPPER(:qLike)
                        OR UPPER(${cv('ID_OS_DOK', 50)}) LIKE UPPER(:qLike)
                        OR UPPER(${cv('EMAIL', 120)}) LIKE UPPER(:qLike)
                        OR UPPER(${cv('NAS_ULICA', 100)}) LIKE UPPER(:qLike)
                        OR UPPER(${cv('NAS_KRAJ', 80)}) LIKE UPPER(:qLike))
                 ORDER BY PRIIMEK, IME`;
    rows = await queryRunner.query(dialect.limitQuery(sql, 2500), { hasQ, qLike }, { db: 'DBRECEPC' });
  }

  const { exactGroups, candidateBuckets } = buildDuplicateScanGroups(typeUpper, rows);
  const aiGroups = [];
  let aiSkipped = false;
  const settings = getSifrantiDecisionSettings(settingsOverride);

  // Do 8 najbolj verjetnih skupin ocenimo z AI Decisions (da ostane odziv hiter)
  const bucketsToEval = candidateBuckets.slice(0, 8);
  if (!settings.available) {
    aiSkipped = true;
    for (const b of bucketsToEval) {
      aiGroups.push({
        confidence: 0,
        reason: `${b.reason} (SQL kandidat — AI ni aktiven)`,
        records: [b.base, ...b.others]
      });
    }
  } else {
    for (const b of bucketsToEval) {
      const dec = await detectPotentialDuplicates({
        entityType: typeUpper,
        candidate: b.base,
        existing: b.others,
        settingsOverride,
        fetchImpl
      });
      if (dec.skipped) {
        aiSkipped = true;
        break;
      }
      if (dec.ok && Array.isArray(dec.duplicates) && dec.duplicates.length > 0) {
        const topConf = Math.max(...dec.duplicates.map((d) => Number(d.confidence || 0)));
        aiGroups.push({
          confidence: topConf,
          reason: b.reason,
          records: [b.base, ...dec.duplicates]
        });
      }
    }
  }

  return {
    ok: true,
    entityType: typeUpper,
    scannedRows: rows.length,
    aiSkipped,
    exactGroups: exactGroups.slice(0, maxGroups),
    aiGroups: aiGroups.slice(0, maxGroups)
  };
}

/**
 * Predlaga skupino (NIVO1 / NIVO2 / NIVO3) za nov artikel na podlagi zaprtega seznama skupin.
 */
async function suggestArticleCategory({ article = {}, categories = [], settingsOverride = null, fetchImpl = null } = {}) {
  const settings = getSifrantiDecisionSettings(settingsOverride);
  const validCategories = (Array.isArray(categories) ? categories : [])
    .map((c) => ({
      id: String(c.id ?? c.sifra ?? '').trim(),
      naziv: String(c.naziv ?? '').trim()
    }))
    .filter((c) => c.id && c.naziv)
    .slice(0, 200);

  if (!article?.naziv || validCategories.length === 0) {
    return { ok: true, skipped: false, result: null, meta: { latencyMs: 0, model: settings.model } };
  }

  if (!settings.available) {
    return {
      ok: false,
      skipped: true,
      reason: !settings.enabled ? 'AI_DECISIONS_DISABLED' : 'API_KEY_MISSING',
      result: null,
      meta: { latencyMs: 0, model: settings.model }
    };
  }

  const criteria = {};
  for (const c of validCategories) {
    criteria[c.id] = `${c.id} - ${c.naziv}`;
  }
  criteria.NONE = 'Nobena od ponujenih skupin ni primerna za ta artikel.';

  const dec = await safeCreateDecision({
    enabled: settings.enabled,
    apiKey: settings.apiKey,
    model: settings.model,
    input: JSON.stringify({
      context: 'ROS Šifranti: semantična razvrstitev novega artikla v skupino NIVO1-NIVO3.',
      article
    }),
    questions: {
      category: choiceQuestion(
        `V katero skupino najbolj sodi artikel "${article.naziv}" (EM="${article.em || ''}")?`,
        criteria
      )
    },
    timeoutMs: settings.timeoutMs,
    fetchImpl
  });

  if (!dec.ok) {
    return {
      ok: false,
      skipped: dec.skipped,
      reason: dec.reason,
      result: null,
      meta: { latencyMs: dec.latencyMs || 0, model: settings.model }
    };
  }

  const ans = dec.answers.category || null;
  const suggestedId = ans?.choice || ans?.value || 'NONE';

  return {
    ok: true,
    skipped: false,
    result: {
      suggestedId,
      matched: suggestedId !== 'NONE',
      confidence: Number(ans?.confidence ?? 0),
      tier: classifyByConfidence(ans, {
        autoThreshold: settings.minConfidenceAuto,
        warnThreshold: settings.minConfidenceWarn
      })
    },
    meta: {
      latencyMs: dec.latencyMs || 0,
      model: dec.model || settings.model,
      cost: dec.cost || null
    }
  };
}

module.exports = {
  getSifrantiDecisionSettings,
  isMeaningfulVat,
  areSameVat,
  normalizeDateIso,
  detectPotentialDuplicates,
  buildDuplicateScanGroups,
  scanExistingDuplicates,
  suggestArticleCategory
};
