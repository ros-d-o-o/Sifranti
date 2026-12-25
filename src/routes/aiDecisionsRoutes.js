'use strict';

const express = require('express');
const {
  detectPotentialDuplicates,
  scanExistingDuplicates,
  suggestArticleCategory
} = require('../services/sifrantiDecisionService');

/**
 * API poti za Gemini Decisions API v aplikaciji ROS Web Šifranti.
 * Vedno human-in-the-loop (ne zapisuje v bazo).
 */
function createAiDecisionsRoutes() {
  const router = express.Router();

  router.post('/duplicates', async (req, res) => {
    try {
      const { entityType = 'PARTNER', candidate = {}, existing = [] } = req.body || {};
      const result = await detectPotentialDuplicates({ entityType, candidate, existing });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ ok: false, skipped: false, reason: err.message, duplicates: [] });
    }
  });

  router.post('/scan-duplicates', async (req, res) => {
    try {
      const { entityType = 'PARTNER', q = '', limit = 60 } = req.body || {};
      const result = await scanExistingDuplicates({ entityType, q, limit });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message, exactGroups: [], aiGroups: [] });
    }
  });

  router.post('/suggest-category', async (req, res) => {
    try {
      const { article = {}, categories = [] } = req.body || {};
      const result = await suggestArticleCategory({ article, categories });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ ok: false, skipped: false, reason: err.message, result: null });
    }
  });

  return router;
}

module.exports = { createAiDecisionsRoutes };
