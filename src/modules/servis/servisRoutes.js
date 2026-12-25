'use strict';

const express = require('express');
const servisService = require('./servisService');

function createServisRoutes() {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      const tab = String(req.query.tab || 'diagnostika').trim().toLowerCase();
      const nivo1Id = String(req.query.nivo1Id || '').trim();
      const q = String(req.query.q || '').trim();
      const gisCenikId = String(req.query.gisCenikId || '').trim();
      const hisObratId = String(req.query.hisObratId || '').trim();
      const pogodbaId = String(req.query.pogodbaId || '999999').trim();

      const [diag, prenosStoritve, gisHis] = await Promise.all([
        servisService.runFullDiagnostics(),
        tab === 'storitve'
          ? servisService.previewPrenosNivo4Storitve({ nivo1Id, q })
          : Promise.resolve(null),
        tab === 'gishis'
          ? servisService.previewCenikGisHis({ gisCenikId, hisObratId, pogodbaId })
          : Promise.resolve(null)
      ]);

      return res.render('moduli/servis/index', {
        title: 'Servis, Diagnostika in Prenosi',
        tab,
        diag,
        prenosStoritve,
        gisHis,
        filters: { nivo1Id, q, gisCenikId, hisObratId, pogodbaId },
        msg: String(req.query.msg || ''),
        err: String(req.query.err || '')
      });
    } catch (e) {
      return next(e);
    }
  });

  router.post('/izvedi/:actionKey', async (req, res, next) => {
    try {
      const out = await servisService.executeServisAction(req.params.actionKey, req.session?.user || null);
      if (!out.ok) {
        return res.redirect('/moduli/servis?err=' + encodeURIComponent(out.message || 'Akcija ni uspela.'));
      }
      return res.redirect('/moduli/servis?msg=' + encodeURIComponent(out.message));
    } catch (e) {
      return next(e);
    }
  });

  router.post('/prenos-storitve', async (req, res, next) => {
    try {
      const out = await servisService.executePrenosNivo4Storitve(req.body.nivo4Ids || [], req.session?.user || null);
      if (!out.ok) {
        return res.redirect('/moduli/servis?tab=storitve&err=' + encodeURIComponent(out.message || 'Prenos ni uspel.'));
      }
      return res.redirect('/moduli/servis?tab=storitve&msg=' + encodeURIComponent(out.message));
    } catch (e) {
      return next(e);
    }
  });

  return router;
}

module.exports = { createServisRoutes };
