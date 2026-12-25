'use strict';

const express = require('express');
const rosSkupni = require('@ros/skupni');
const cenikiService = require('./cenikiService');

function createCenikiRoutes() {
  const router = express.Router();

  // 1. Seznam vseh cenikov (DESC)
  router.get('/', async (req, res, next) => {
    try {
      const q = String(req.query.q || '').trim();
      const rows = await cenikiService.listAllCeniki({ q, limit: 1000, user: req.session?.user });
      res.render('moduli/cenikiList', {
        title: 'Ceniki — Seznam vseh cenikov',
        mode: 'all',
        datumIso: cenikiService.formatIsoDate(new Date()),
        q,
        rows,
        msg: String(req.query.msg || ''),
        err: String(req.query.err || '')
      });
    } catch (err) {
      next(err);
    }
  });

  // 2. Seznam aktivnih cenikov (DataCenikAktivni SQL, DESC)
  router.get('/aktivni', async (req, res, next) => {
    try {
      const q = String(req.query.q || '').trim();
      const datumIso = String(req.query.datum || '').trim() || cenikiService.formatIsoDate(new Date());
      const rows = await cenikiService.listActiveCeniki({
        datum: datumIso,
        q,
        limit: 1000,
        user: req.session?.user
      });
      res.render('moduli/cenikiList', {
        title: 'Ceniki — Aktivni ceniki',
        mode: 'active',
        datumIso,
        q,
        rows,
        msg: String(req.query.msg || ''),
        err: String(req.query.err || '')
      });
    } catch (err) {
      next(err);
    }
  });

  // 2b. Ceniki po artiklu NIVO4 čez vsa STRM (FormCenikPoNivo4)
  router.get('/po-artiklu', async (req, res, next) => {
    try {
      const nivo4Id = String(req.query.nivo4Id || '').trim();
      const onlyActive = req.query.onlyActive !== '0';
      const datumOd = String(req.query.datumOd || '').trim();
      let result = null;
      let err = String(req.query.err || '');
      if (nivo4Id) {
        const out = await cenikiService.listCenikiByNivo4(nivo4Id, { onlyActive, datumOd });
        if (out.ok) result = out;
        else err = out.error || 'Artikel ni najden.';
      }
      return res.render('moduli/cenikPoArtiklu', {
        title: result?.article ? `Ceniki po artiklu [${result.article.NIVO4_ID}] ${result.article.NAZIV}` : 'Ceniki — Pregled po artiklu (NIVO4)',
        nivo4Id,
        onlyActive,
        datumOd,
        result,
        msg: String(req.query.msg || ''),
        err
      });
    } catch (e) {
      return next(e);
    }
  });

  router.post('/po-artiklu/posodobi', async (req, res, next) => {
    try {
      const nivo4Id = String(req.body.nivo4Id || '').trim();
      const onlyActive = req.body.onlyActive === '0' ? '0' : '1';
      const datumOd = String(req.body.datumOd || '').trim();
      const out = await cenikiService.bulkUpdatePriceAcrossCeniki(
        {
          nivo4Id,
          cenikIds: req.body.cenikIds || [],
          cena1: req.body.cena1,
          cena2: req.body.cena2
        },
        req.session?.user
      );
      const backQs = `nivo4Id=${encodeURIComponent(nivo4Id)}&onlyActive=${onlyActive}&datumOd=${encodeURIComponent(datumOd)}`;
      if (!out.ok) {
        return res.redirect(`/moduli/ceniki/po-artiklu?${backQs}&err=${encodeURIComponent(out.errors.join(' '))}`);
      }
      return res.redirect(`/moduli/ceniki/po-artiklu?${backQs}&msg=${encodeURIComponent(`Posodobljenih cenikov: ${out.updated}.`)}`);
    } catch (e) {
      return next(e);
    }
  });

  // 3. Izvoz seznama v CSV (EE8MSWIN1250 preko @ros/skupni exportService, če obstaja)
  router.get('/export.csv', async (req, res, next) => {
    try {
      const mode = String(req.query.mode || 'all');
      const q = String(req.query.q || '').trim();
      const datumIso = String(req.query.datum || '').trim() || cenikiService.formatIsoDate(new Date());
      const rows = mode === 'active'
        ? await cenikiService.listActiveCeniki({ datum: datumIso, q, limit: 5000, user: req.session?.user })
        : await cenikiService.listAllCeniki({ q, limit: 5000, user: req.session?.user });

      const headers = ['CENIK_ID', 'DATUM', 'NAZIV', 'STROSKOVNO_ID', 'STRMNAZIV', 'TIP_CENIKA', 'PARTNER_ID', 'UPDATE_DATUM', 'OPISCENIKA'];
      const mapped = rows.map((r) => ({
        CENIK_ID: r.CENIK_ID,
        DATUM: r.DATUM_SLO,
        NAZIV: r.NAZIV || '',
        STROSKOVNO_ID: r.STROSKOVNO_ID,
        STRMNAZIV: r.STRMNAZIV || '',
        TIP_CENIKA: r.TIP_CENIKA_LABEL || '',
        PARTNER_ID: r.PARTNER_ID || '',
        UPDATE_DATUM: r.UPDATE_DATUM_SLO || '',
        OPISCENIKA: r.OPISCENIKA || ''
      }));

      const filename = mode === 'active' ? `ceniki_aktivni_${datumIso}.csv` : 'ceniki_vsi.csv';
      if (rosSkupni.exportService && typeof rosSkupni.exportService.sendCsv === 'function') {
        return rosSkupni.exportService.sendCsv(res, { filename, columns: headers, rows: mapped });
      }
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [headers.join(';'), ...mapped.map((m) => headers.map((h) => esc(m[h])).join(';'))].join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  // 4. Nov cenik (glava CENIKGL)
  router.get('/nov', (_req, res) => {
    const todayIso = cenikiService.formatIsoDate(new Date());
    res.render('moduli/cenikDetail', {
      title: 'Nov cenik',
      isNew: true,
      hideZero: false,
      glava: {
        CENIK_ID: '',
        DATUM_ISO: todayIso,
        NAZIV: '',
        STROSKOVNO_ID: '',
        STRMNAZIV: '',
        OPISCENIKA: '',
        REKLAMA1: '',
        REKLAMA2: '',
        REKLAMA3: '',
        TIP_CENIKA: 1,
        PARTNER_ID: '',
        PARTNER_NAZIV: '',
        UPDATE_DATUM_SLO: '',
        UPDATE_OSEBA: ''
      },
      vrstice: [],
      options: cenikiService.getCenikiOptions(),
      msg: '',
      err: ''
    });
  });

  // 5. Shrani glavo cenika (CENIKGL)
  router.post('/glava/save', async (req, res, next) => {
    try {
      const result = await cenikiService.saveCenikGl(req.body, req.session?.user);
      if (!result.ok) {
        const backId = Number(req.body._origCenikId || 0);
        const errText = encodeURIComponent(result.errors.join(' '));
        return res.redirect(backId > 0 ? `/moduli/ceniki/${backId}?err=${errText}` : `/moduli/ceniki/nov?err=${errText}`);
      }
      return res.redirect(`/moduli/ceniki/${result.cenikId}?msg=${encodeURIComponent('Glava cenika je shranjena.')}`);
    } catch (err) {
      next(err);
    }
  });

  // 6. JSON API: auto-fill iz NIVO4 pri vnosu vrstice CENIKVR
  router.get('/api/:cenikId/nivo4-info/:nivo4Id', async (req, res) => {
    try {
      const out = await cenikiService.resolveNivo4ForCenikVr(req.params.cenikId, req.params.nivo4Id);
      res.json(out);
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 7. JSON API: F2 iskalnik za paketno sestavo CENIKVR_VR (OMEJEN izključno na isti CENIKVR!)
  router.get('/api/:cenikId/cenikvr-lookup', async (req, res) => {
    try {
      const exclude = Number(req.query.exclude || 0);
      const q = String(req.query.q || '').trim();
      const items = await cenikiService.searchCenikVrItems(req.params.cenikId, exclude, q, 100);
      res.json({ ok: true, items });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message, items: [] });
    }
  });

  // 8. Podrobnosti cenika (CENIKGL + CENIKVR grid)
  router.get('/:cenikId', async (req, res, next) => {
    try {
      const hideZero = req.query.hideZero === '1';
      const detail = await cenikiService.loadCenikDetail(req.params.cenikId, { hideZero });
      if (!detail) {
        return res.status(404).send(`Cenik [${req.params.cenikId}] ne obstaja.`);
      }
      res.render('moduli/cenikDetail', {
        title: `Cenik ${detail.glava.CENIK_ID} — ${detail.glava.NAZIV || ''}`,
        isNew: false,
        hideZero,
        glava: detail.glava,
        vrstice: detail.vrstice,
        options: cenikiService.getCenikiOptions(),
        msg: String(req.query.msg || ''),
        err: String(req.query.err || '')
      });
    } catch (err) {
      next(err);
    }
  });

  // 8b. Kalkulacija marže in Food Cost % za cenik (FormKalkulacije)
  router.get('/:cenikId/kalkulacija', async (req, res, next) => {
    try {
      const skladStrmId = Number(req.query.skladStrmId || 0);
      const samoZRecepturo = req.query.samoZRecepturo === '1';
      const data = await cenikiService.loadCenikKalkulacija(req.params.cenikId, { skladStrmId, samoZRecepturo });
      if (!data) return res.status(404).send(`Cenik [${req.params.cenikId}] ne obstaja.`);
      return res.render('moduli/cenikKalkulacija', {
        title: `Kalkulacija marže — Cenik ${data.glava.CENIK_ID}`,
        ...data
      });
    } catch (e) {
      return next(e);
    }
  });

  router.get('/:cenikId/kalkulacija/export.csv', async (req, res, next) => {
    try {
      const skladStrmId = Number(req.query.skladStrmId || 0);
      const samoZRecepturo = req.query.samoZRecepturo === '1';
      const data = await cenikiService.loadCenikKalkulacija(req.params.cenikId, { skladStrmId, samoZRecepturo });
      if (!data) return res.status(404).send(`Cenik [${req.params.cenikId}] ne obstaja.`);
      return rosSkupni.exportService.sendCsv(res, {
        filename: `cenik_${data.glava.CENIK_ID}_kalkulacija.csv`,
        columns: ['NIVO4_ID', 'NAZIV', 'COST_SOURCE', 'CENA1', 'DAVEK_PROC', 'PROD_NETO', 'NABAVNA_CENA', 'MARZA_EUR', 'FOOD_COST_PCT', 'PRIBITEK_PCT', 'FAKTOR'],
        rows: data.rows.map((r) => ({
          NIVO4_ID: r.NIVO4_ID,
          NAZIV: r.NAZIV,
          COST_SOURCE: r.COST_SOURCE,
          CENA1: r.cena1.toFixed(2),
          DAVEK_PROC: r.davekProc,
          PROD_NETO: r.prodNeto.toFixed(4),
          NABAVNA_CENA: r.nabavnaCena.toFixed(4),
          MARZA_EUR: r.marzaEur.toFixed(4),
          FOOD_COST_PCT: r.foodCostPct.toFixed(2),
          PRIBITEK_PCT: r.pribitekPct.toFixed(2),
          FAKTOR: r.faktor.toFixed(3)
        }))
      });
    } catch (e) {
      return next(e);
    }
  });

  // 8c. Quick Edit (hitro inline urejanje cen/PLU) & Masovni % faktor
  router.post('/:cenikId/quick-edit', async (req, res, next) => {
    try {
      let updates = [];
      if (typeof req.body.updatesJson === 'string' && req.body.updatesJson.trim()) {
        updates = JSON.parse(req.body.updatesJson);
      }
      const out = await cenikiService.applyQuickEditCenik(req.params.cenikId, updates, req.session?.user);
      if (!out.ok) {
        return res.redirect(`/moduli/ceniki/${req.params.cenikId}?err=${encodeURIComponent(out.errors.join(' '))}`);
      }
      return res.redirect(`/moduli/ceniki/${req.params.cenikId}?msg=${encodeURIComponent(`Quick Edit shranjen (posodobljenih vrstic: ${out.updated}).`)}`);
    } catch (e) {
      return next(e);
    }
  });

  router.post('/:cenikId/faktor', async (req, res, next) => {
    try {
      const out = await cenikiService.applyBulkFactorCenik(
        req.params.cenikId,
        {
          nivo1Id: req.body.nivo1Id,
          nivo2Id: req.body.nivo2Id,
          q: req.body.q,
          faktor1: req.body.faktor1,
          faktor2: req.body.faktor2,
          roundDecimals: req.body.roundDecimals
        },
        req.session?.user
      );
      if (!out.ok) {
        return res.redirect(`/moduli/ceniki/${req.params.cenikId}?err=${encodeURIComponent(out.errors.join(' '))}`);
      }
      return res.redirect(`/moduli/ceniki/${req.params.cenikId}?msg=${encodeURIComponent(`Faktor cen uporabljen na ${out.updated} vrsticah.`)}`);
    } catch (e) {
      return next(e);
    }
  });

  // 9. Kopiranje cenika (CENIKGL + CENIKVR + CENIKVR_VR)
  router.post('/:cenikId/kopiraj', async (req, res, next) => {
    try {
      const out = await cenikiService.copyCenik(req.params.cenikId, req.body, req.session?.user);
      if (!out.ok) {
        return res.redirect(`/moduli/ceniki/${req.params.cenikId}?err=${encodeURIComponent(out.errors.join(' '))}`);
      }
      return res.redirect(
        `/moduli/ceniki/${out.cenikId}?msg=${encodeURIComponent(`Cenik uspešno kopiran (vrstic: ${out.copiedVr}, sestav: ${out.copiedVrVr}).`)}`
      );
    } catch (err) {
      next(err);
    }
  });

  // 10. Nova vrstica cenika (CENIKVR)
  router.get('/:cenikId/vrstica/nova', async (req, res, next) => {
    try {
      const data = await cenikiService.loadCenikVrDetail(req.params.cenikId, null);
      if (!data) return res.status(404).send(`Cenik [${req.params.cenikId}] ne obstaja.`);
      res.render('moduli/cenikVrEdit', {
        title: `Nova vrstica — Cenik ${data.glava.CENIK_ID}`,
        ...data,
        msg: String(req.query.msg || ''),
        err: String(req.query.err || '')
      });
    } catch (err) {
      next(err);
    }
  });

  // 11. Urejanje vrstice cenika (CENIKVR + CENIKVR_VR)
  router.get('/:cenikId/vrstica/:nivo4Id', async (req, res, next) => {
    try {
      const data = await cenikiService.loadCenikVrDetail(req.params.cenikId, req.params.nivo4Id);
      if (!data) return res.status(404).send(`Vrstica [${req.params.nivo4Id}] v ceniku [${req.params.cenikId}] ne obstaja.`);
      res.render('moduli/cenikVrEdit', {
        title: `Vrstica ${data.vrstica.NIVO4_ID} — Cenik ${data.glava.CENIK_ID}`,
        ...data,
        msg: String(req.query.msg || ''),
        err: String(req.query.err || '')
      });
    } catch (err) {
      next(err);
    }
  });

  // 12. Shrani vrstico cenika (CENIKVR)
  router.post('/:cenikId/vrstica/save', async (req, res, next) => {
    try {
      const out = await cenikiService.saveCenikVr(req.params.cenikId, req.body, req.session?.user);
      if (!out.ok) {
        const origId = Number(req.body._origNivo4Id || 0);
        const target = origId > 0
          ? `/moduli/ceniki/${req.params.cenikId}/vrstica/${origId}`
          : `/moduli/ceniki/${req.params.cenikId}/vrstica/nova`;
        return res.redirect(`${target}?err=${encodeURIComponent(out.errors.join(' '))}`);
      }
      if (req.body.stayOnPage === '1') {
        return res.redirect(
          `/moduli/ceniki/${out.cenikId}/vrstica/${out.nivo4Id}?msg=${encodeURIComponent('Vrstica cenika je shranjena.')}`
        );
      }
      return res.redirect(`/moduli/ceniki/${out.cenikId}?msg=${encodeURIComponent(`Vrstica [${out.nivo4Id}] je shranjena.`)}`);
    } catch (err) {
      next(err);
    }
  });

  // 13. Briši vrstico cenika (CENIKVR + kaskadno CENIKVR_VR)
  router.post('/:cenikId/vrstica/delete', async (req, res, next) => {
    try {
      const out = await cenikiService.deleteCenikVr(req.params.cenikId, req.body.NIVO4_ID, req.session?.user);
      if (!out.ok) {
        return res.redirect(`/moduli/ceniki/${req.params.cenikId}?err=${encodeURIComponent(out.errors.join(' '))}`);
      }
      return res.redirect(`/moduli/ceniki/${req.params.cenikId}?msg=${encodeURIComponent(`Vrstica [${req.body.NIVO4_ID}] je izbrisana.`)}`);
    } catch (err) {
      next(err);
    }
  });

  // 14. Shrani paketno sestavo (CENIKVR_VR)
  router.post('/:cenikId/vrstica/:nivo4Id/sestava/save', async (req, res, next) => {
    try {
      const out = await cenikiService.saveCenikVrVr(req.params.cenikId, req.params.nivo4Id, req.body, req.session?.user);
      if (!out.ok) {
        return res.redirect(
          `/moduli/ceniki/${req.params.cenikId}/vrstica/${req.params.nivo4Id}?err=${encodeURIComponent(out.errors.join(' '))}`
        );
      }
      return res.redirect(
        `/moduli/ceniki/${req.params.cenikId}/vrstica/${req.params.nivo4Id}?msg=${encodeURIComponent('Postavka paketne sestave je shranjena.')}`
      );
    } catch (err) {
      next(err);
    }
  });

  // 15. Briši paketno sestavo (CENIKVR_VR)
  router.post('/:cenikId/vrstica/:nivo4Id/sestava/delete', async (req, res, next) => {
    try {
      const out = await cenikiService.deleteCenikVrVr(
        req.params.cenikId,
        req.params.nivo4Id,
        req.body.NIVO4_ID,
        req.session?.user
      );
      if (!out.ok) {
        return res.redirect(
          `/moduli/ceniki/${req.params.cenikId}/vrstica/${req.params.nivo4Id}?err=${encodeURIComponent(out.errors.join(' '))}`
        );
      }
      return res.redirect(
        `/moduli/ceniki/${req.params.cenikId}/vrstica/${req.params.nivo4Id}?msg=${encodeURIComponent('Postavka sestave je izbrisana.')}`
      );
    } catch (err) {
      next(err);
    }
  });

  // 16. Gumb "Sum" — prenese vsoto S cena1 / S cena2 iz CENIKVR_VR v CENIKVR
  router.post('/:cenikId/vrstica/:nivo4Id/sestava/sum', async (req, res, next) => {
    try {
      const out = await cenikiService.applyVrVrSumToCenikVr(req.params.cenikId, req.params.nivo4Id, req.session?.user);
      if (!out.ok) {
        return res.redirect(
          `/moduli/ceniki/${req.params.cenikId}/vrstica/${req.params.nivo4Id}?err=${encodeURIComponent(out.errors.join(' '))}`
        );
      }
      return res.redirect(
        `/moduli/ceniki/${req.params.cenikId}/vrstica/${req.params.nivo4Id}?msg=${encodeURIComponent(`Vsota sestave prenesena v vrstico (Cena 1 = ${out.cena1.toFixed(4)}, Cena 2 = ${out.cena2.toFixed(4)}).`)}`
      );
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createCenikiRoutes };
