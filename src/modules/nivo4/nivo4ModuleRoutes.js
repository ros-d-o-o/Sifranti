'use strict';

const crypto = require('crypto');
const express = require('express');
const rosSkupni = require('@ros/skupni');
const nivo4ExtendedService = require('./nivo4ExtendedService');

// Enotna skupna implementacija NIVO4 rut iz @ros/skupni + Where-Used in Excel/CSV uvoz
function createNivo4ModuleRoutes() {
  const router = express.Router();

  // 1. Where-Used: Kje je artikel NIVO4 uporabljen (FormIsciNivo4All)
  router.get('/uporaba', async (req, res, next) => {
    try {
      const nivo4Id = String(req.query.nivo4Id || '').trim();
      const datumCeniki = String(req.query.datumCeniki || '').trim();
      const datumJedilni = String(req.query.datumJedilni || '').trim();
      let result = null;
      let err = '';
      if (nivo4Id) {
        const out = await nivo4ExtendedService.findArticleWhereUsed(nivo4Id, { datumCeniki, datumJedilni });
        if (out.ok) result = out;
        else err = out.error || 'Artikel ni najden.';
      }
      return res.render('moduli/nivo4/uporaba', {
        title: result?.article ? `Kje se uporablja [${result.article.NIVO4_ID}] ${result.article.NAZIV}` : 'NIVO4 — Kje je artikel uporabljen',
        nivo4Id,
        datumCeniki,
        datumJedilni,
        result,
        err
      });
    } catch (e) {
      return next(e);
    }
  });

  router.get('/uporaba/export.csv', async (req, res, next) => {
    try {
      const nivo4Id = String(req.query.nivo4Id || '').trim();
      const datumCeniki = String(req.query.datumCeniki || '').trim();
      const datumJedilni = String(req.query.datumJedilni || '').trim();
      const out = await nivo4ExtendedService.findArticleWhereUsed(nivo4Id, { datumCeniki, datumJedilni, limit: 1000 });
      if (!out.ok) return res.status(404).send(out.error || 'Artikel ni najden.');
      const rows = [
        ...out.recepture.map((r) => ({
          TIP: 'RECEPTURA',
          ID: r.RECEPTURA_ID,
          NAZIV: r.RECEPTURA_NAZIV || '',
          STRM: r.FIRMA || '',
          DATUM: r.VELJA_OD_SLO || '',
          VREDNOST: r.KOLICINA ?? ''
        })),
        ...out.ceniki.map((c) => ({
          TIP: 'CENIK',
          ID: c.CENIK_ID,
          NAZIV: c.CENIK_NAZIV || '',
          STRM: `${c.STROSKOVNO_ID || ''} ${c.STRM_NAZIV || ''}`.trim(),
          DATUM: c.DATUM_SLO || '',
          VREDNOST: c.CENA1 ?? ''
        })),
        ...out.paketi.map((p) => ({
          TIP: 'CENIK_PAKET',
          ID: p.CENIK_ID,
          NAZIV: `[${p.PAKET_NIVO4_ID}] ${p.PAKET_NAZIV || ''}`,
          STRM: `${p.STROSKOVNO_ID || ''} ${p.STRM_NAZIV || ''}`.trim(),
          DATUM: p.DATUM_SLO || '',
          VREDNOST: p.CENA1 ?? ''
        })),
        ...out.jedilni.map((j) => ({
          TIP: 'JEDILNI_LIST',
          ID: j.JEDILNI_ID,
          NAZIV: j.JEDILNI_NAZIV || '',
          STRM: `${j.STR_MESTO_ID || ''} ${j.STRM_NAZIV || ''}`.trim(),
          DATUM: j.DATUM_SLO || '',
          VREDNOST: j.KOLICINA ?? ''
        }))
      ];
      return rosSkupni.exportService.sendCsv(res, {
        filename: `nivo4_uporaba_${out.article.NIVO4_ID}.csv`,
        columns: ['TIP', 'ID', 'NAZIV', 'STRM', 'DATUM', 'VREDNOST'],
        rows
      });
    } catch (e) {
      return next(e);
    }
  });

  // 2. Excel/CSV uvoz artiklov NIVO4 (FormUvozExcel)
  router.get('/uvoz', (req, res) => {
    res.render('moduli/nivo4/uvoz', {
      title: 'NIVO4 — Uvoz iz Excela / CSV',
      defaultNivo3Id: '',
      allowUpdateExisting: false,
      csvText: '',
      preview: null,
      previewToken: '',
      msg: String(req.query.msg || ''),
      err: String(req.query.err || '')
    });
  });

  router.get('/uvoz/predloga.xlsx', async (_req, res, next) => {
    try {
      const buf = await nivo4ExtendedService.buildImportTemplateWorkbookBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="nivo4_uvoz_predloga.xlsx"');
      return res.send(Buffer.from(buf));
    } catch (e) {
      return next(e);
    }
  });

  router.post('/uvoz/predogled', async (req, res, next) => {
    try {
      const defaultNivo3Id = String(req.body.defaultNivo3Id || '').trim();
      const allowUpdateExisting = req.body.allowUpdateExisting === '1';
      const csvText = String(req.body.csvText || '');
      const fileName = String(req.body.fileName || '');
      const fileBase64 = String(req.body.fileBase64 || '').trim();
      const buffer = fileBase64 ? Buffer.from(fileBase64, 'base64') : null;

      const parsedRows = await nivo4ExtendedService.parseNivo4ImportBuffer({ buffer, csvText, fileName });
      if (!parsedRows.length) {
        return res.render('moduli/nivo4/uvoz', {
          title: 'NIVO4 — Uvoz iz Excela / CSV',
          defaultNivo3Id,
          allowUpdateExisting,
          csvText,
          preview: null,
          previewToken: '',
          msg: '',
          err: 'V datoteki ali besedilu ni najdenih podatkovnih vrstic (preverite glavo stolpcev).'
        });
      }

      const preview = await nivo4ExtendedService.previewNivo4Import(parsedRows, {
        defaultNivo3Id,
        allowUpdateExisting
      });
      const token = crypto.randomBytes(8).toString('hex');
      if (req.session) {
        req.session.nivo4ImportPreview = { token, createdAt: Date.now(), rows: preview.rows };
      }
      return res.render('moduli/nivo4/uvoz', {
        title: 'NIVO4 — Predogled uvoza',
        defaultNivo3Id,
        allowUpdateExisting,
        csvText,
        preview,
        previewToken: token,
        msg: '',
        err: ''
      });
    } catch (e) {
      return next(e);
    }
  });

  router.post('/uvoz/izvedi', async (req, res, next) => {
    try {
      const token = String(req.body.previewToken || '').trim();
      const cached = req.session?.nivo4ImportPreview;
      if (!cached || cached.token !== token || !Array.isArray(cached.rows)) {
        return res.redirect('/moduli/nivo4/uvoz?err=' + encodeURIComponent('Predogled uvoza je potekel. Ponovite nalaganje datoteke.'));
      }
      delete req.session.nivo4ImportPreview;
      const out = await nivo4ExtendedService.commitNivo4Import(cached.rows, req.session?.user || null);
      if (out.failed > 0) {
        return res.redirect(
          '/moduli/nivo4/uvoz?msg=' + encodeURIComponent(`Uvoženih artiklov: ${out.saved}.`) +
          '&err=' + encodeURIComponent(`Napak (${out.failed}): ${out.errors.slice(0, 3).join(' | ')}`)
        );
      }
      return res.redirect('/moduli/nivo4/uvoz?msg=' + encodeURIComponent(`Uspešno uvoženih artiklov NIVO4: ${out.saved}.`));
    } catch (e) {
      return next(e);
    }
  });

  // 3. Skupne NIVO4 vnos/urejanje rute iz @ros/skupni
  router.use(
    '/',
    rosSkupni.createSharedNivo4Routes({
      basePath: '/moduli/nivo4',
      listUrl: '/sifranti/nivo4',
      nivo4aUrl: '/sifranti/nivo4a',
      nivo5Url: '/sifranti/nivo5',
      recepturaBaseUrl: '/moduli/recepture',
      whereUsedUrl: '/moduli/nivo4/uporaba'
    })
  );

  return router;
}

module.exports = { createNivo4ModuleRoutes };
