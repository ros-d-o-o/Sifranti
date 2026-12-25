'use strict';

const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const compression = require('compression');
const ejs = require('ejs');
const {
  localConfig,
  dbManager,
  iniService,
  queryRunner,
  seqService,
  authMiddleware,
  sessionMiddleware,
  kronologijaService,
  readinessService,
  errorHandler,
  securityMiddleware
} = require('@ros/core');
const rosSkupni = require('@ros/skupni');
const rosUiAssets = require('@ros/ui-assets');
const rosAiAssistant = require('@ros/ai-assistant');
const { sifrantiWizardConfig } = require('./ai/sifrantiWizardConfig');
const { ROSKASA_AI_SYSTEM_PROMPT, rosKasaWizardConfig } = require('./ai/rosKasaWizardConfig');
const {
  SIFRANTI_AI_SYSTEM_PROMPT,
  SIFRANTI_TRANSCRIBE_PROMPT,
  SIFRANTI_QUICK_PROMPTS,
  formatSifrantiScreenContext,
  authorizeSifrantiTool,
  getSifrantiAiTools
} = require('./services/aiSifrantiTools');

const { initSifrantiConfig } = require('./config/bootConfig');
const { filterMenuForUser, getMenuDefinitionsForPrioritete } = require('./config/menuConfig');
const {
  SIFRANTI_CATEGORIES,
  ALL_SIFRANTI_DEFINITIONS,
  getSifrantBySlug,
  getSifrantiByCategory
} = require('./services/sifrantiCatalog');
const setupRoutes = require('./routes/setupRoutes');
const { createNivo4ModuleRoutes } = require('./modules/nivo4/nivo4ModuleRoutes');
const { createReceptureRoutes } = require('./modules/recepture/receptureRoutes');
const { createCenikiRoutes } = require('./modules/ceniki/cenikiRoutes');
const { createBazenRoutes } = require('./modules/bazen/bazenRoutes');
const { createMobileModuleRoutes } = require('./modules/mobile/mobileModuleRoutes');
const { createNarocilaStoritveRoutes } = require('./modules/narocila-storitve/narocilaStoritveRoutes');
const { createBoniSlabitevRoutes } = require('./modules/boni/boniSlabitevRoutes');
const { createKadrisUvozRoutes } = require('./modules/kadris/kadrisUvozRoutes');
const { createLojalnostRoutes } = require('./modules/lojalnost/lojalnostRoutes');
const { createLikvidacijaRoutes } = require('./modules/likvidacija/likvidacijaRoutes');
const { createDelovniNalogiRoutes } = require('./modules/delovni-nalogi/delovniNalogiRoutes');
const { createJedilniListiRoutes } = require('./modules/jedilni-listi/jedilniListiRoutes');
const { createServisRoutes } = require('./modules/servis/servisRoutes');

function createApp(options = {}) {
  if (!options.skipConfigInit) {
    initSifrantiConfig();
  }

  const app = express();
  const viewsRoot = path.join(__dirname, '..', 'views');
  const viewRoots = [viewsRoot, rosSkupni.VIEWS_DIR, rosAiAssistant.VIEWS_DIR];
  const layoutFile = path.join(viewsRoot, 'layouts', 'main.ejs');

  app.set('trust proxy', 1);
  app.set('views', viewRoots);
  app.set('view engine', 'ejs');
  app.set('view cache', false);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      strictTransportSecurity: false
    })
  );
  app.use(securityMiddleware.createSecurityHeadersMiddleware());
  app.use(securityMiddleware.createLoginRateLimiter());
  app.use(compression());
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));
  app.use(express.json({ limit: '25mb' }));

  // Offline UI knjižnice (@ros/ui-assets + @ros/ai-assistant)
  app.use('/vendor', express.static(rosUiAssets.VENDOR_DIR));
  app.use('/vendor/ai', express.static(rosAiAssistant.PUBLIC_DIR));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // Trajne seje + Keep-Alive + Idle Timeout
  const appSessionMiddleware = sessionMiddleware.createSessionMiddleware({ session, cookieName: 'sifranti.sid' });
  app.use(appSessionMiddleware);
  app.use(sessionMiddleware.enforceIdleTimeout);

  // Layout middleware (razen auth/*, setup/*, layout: false, hx-request)
  app.use((req, res, next) => {
    const origRender = res.render.bind(res);
    res.render = (view, renderOpts = {}, cb) => {
      const opts = { ...renderOpts };
      const skipLayout =
        opts.layout === false ||
        Boolean(req.headers['hx-request']) ||
        String(view).startsWith('auth/') ||
        String(view).startsWith('setup/');
      if (skipLayout) {
        return origRender(view, opts, cb);
      }
      return origRender(view, opts, (err, bodyHtml) => {
        if (err) {
          if (cb) return cb(err);
          return next(err);
        }
        const layoutLocals = {
          ...res.locals,
          ...opts,
          body: bodyHtml
        };
        ejs.renderFile(layoutFile, layoutLocals, { views: viewRoots }, (lErr, fullHtml) => {
          if (lErr) {
            if (cb) return cb(lErr);
            return next(lErr);
          }
          if (cb) return cb(null, fullHtml);
          return res.send(fullHtml);
        });
      });
    };
    next();
  });

  // Predpomnilnik seznama podjetij (FIRME) za glavo aplikacije (MainSifranti.edFirma)
  let _firmeCache = { loadedAt: 0, items: [] };
  async function loadAvailableFirme() {
    const now = Date.now();
    if (now - _firmeCache.loadedAt < 60_000 && _firmeCache.items.length > 0) {
      return _firmeCache.items;
    }
    if (!dbManager.isDbReady()) return _firmeCache.items;
    try {
      const rows = await queryRunner.query(
        'SELECT FIRMA, NAZIV FROM FIRME ORDER BY FIRMA ASC',
        {},
        { db: 'GASTRO', skipAudit: true }
      );
      _firmeCache = {
        loadedAt: now,
        items: (rows || []).map((r) => ({ id: String(r.FIRMA || '').trim(), naziv: String(r.NAZIV || '').trim() })).filter((f) => f.id)
      };
    } catch (_) {}
    return _firmeCache.items;
  }

  // Globalne spremenljivke za EJS
  app.use(async (req, res, next) => {
    res.locals.user = req.session?.user || null;
    res.locals.currentUser = req.session?.user || null;
    res.locals.currentPath = req.path;
    res.locals.currentUrl = req.originalUrl;
    res.locals.basePath = localConfig.getBasePath() || '';
    res.locals.categories = SIFRANTI_CATEGORIES;
    res.locals.totalSifrantiCount = ALL_SIFRANTI_DEFINITIONS.length;
    res.locals.sidebarMenu = filterMenuForUser(req.session?.user);
    res.locals.dbStatuses = dbManager.getPoolStatus();
    const iniParams = iniService.getParams() || {};
    res.locals.iniParams = iniParams;
    const firme = req.session?.user ? await loadAvailableFirme() : [];
    res.locals.availableFirme = firme;
    let activeFirma = req.session?.activeFirma || null;
    if (!activeFirma && req.session?.user) {
      const iniFirma = String(iniService.getIni ? iniService.getIni('PARAMETRI', 'firma', '') : '' || '').trim();
      const userFirma = String(req.session.user.firma || '').trim();
      const targetId = userFirma || iniFirma;
      const found = targetId ? firme.find((f) => String(f.id) === targetId) : null;
      activeFirma = found || { id: '0', naziv: 'Vse firme' };
    }
    res.locals.activeFirma = activeFirma || { id: '0', naziv: 'Vse firme' };
    if (req.session?.user) {
      req.session.user.activeFirma = res.locals.activeFirma;
    }
    res.locals.aiAssistantEnabled = rosAiAssistant.isAiFeatureEnabled({
      envKey: 'AI_ASSISTANT_ENABLED',
      iniParamKey: 'sifrantiAiEnabled',
      getIniParams: iniService.getParams,
      getConfig: localConfig.loadConfig,
      defaultEnabled: true
    });
    res.locals.aiAssistantConfigured = Boolean(
      rosAiAssistant.resolveGeminiApiKey({ getConfig: localConfig.loadConfig })
    );
    res.locals.aiQuickPrompts = SIFRANTI_QUICK_PROMPTS;
    res.locals.aiAllowModelSwitch = true;
    next();
  });

  // Healthcheck in readiness status (/api/ready dostopen tudi za zaslon "Nalaga...")
  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'ros-web-sifranti',
      configured: localConfig.isConfigured(),
      dbReady: dbManager.isDbReady(),
      dbType: dbManager.getDbType(),
      pools: dbManager.getPoolStatus(),
      sifrantiCount: ALL_SIFRANTI_DEFINITIONS.length,
      timestamp: new Date().toISOString()
    });
  });
  app.get('/api/ready', (_req, res) => {
    const st = readinessService.getReadinessStatus({ requireDb: true });
    res.status(st.ready ? 200 : 503).json(st);
  });

  // Setup čarovnik za baze
  app.use('/setup', setupRoutes);

  // Enotna prijava, menjava gesla, odjava in Keep-Alive (@ros/skupni)
  app.use(
    '/',
    rosSkupni.createSharedAuthRoutes({
      appBadge: 'ROS ŠIFRANTI',
      appTitle: 'Prijava — ROS Web Šifranti',
      appSubtitle: 'Centralno upravljanje šifrantov vseh ROS aplikacij',
      defaultRedirect: '/',
      tabStorageKey: 'sifranti_tab_active'
    })
  );

  // Vse ostale poti zahtevajo prijavo in polno pripravljenost modulov / DB
  app.use(authMiddleware.requireAuth);
  app.use(readinessService.createReadinessMiddleware({ appTitle: 'ROS Šifranti', requireDb: true }));

  // Skupni F2 iskalniki (@ros/skupni: /lookup/*)
  app.use(
    '/lookup',
    rosSkupni.createSkupniLookupRoutes({
      queryRunner,
      defaultDb: 'GASTRO',
      authDb: 'DBRECEPC',
      getIniParams: iniService.getParams
    })
  );

  // Naslovna stran (levi meni + pregledna vstopna stran po prioritetah uporabnika)
  app.get('/', (req, res) => {
    const selectedCategory = String(req.query.kat || '').trim().toLowerCase();
    if (selectedCategory) {
      return res.redirect(`/register?kat=${encodeURIComponent(selectedCategory)}`);
    }
    return res.render('dashboard/home', {
      title: 'ROS Šifranti — Naslovna stran'
    });
  });

  // Centralni register vseh šifrantov (po kategorijah + hitro iskanje)
  app.get('/register', (req, res) => {
    const selectedCategory = String(req.query.kat || '').trim().toLowerCase();
    res.render('dashboard/index', {
      title: 'ROS Šifranti — Centralni register',
      selectedCategory,
      groupedSifranti: getSifrantiByCategory(selectedCategory)
    });
  });

  // Preklop aktivnega podjetja (FIRMA — po vzoru Delphi MainSifranti.edFirma)
  app.post('/select-firma', async (req, res) => {
    const firmaId = String(req.body?.firmaId || '0').trim();
    const rawReturn = String(req.body?.returnTo || '/').trim();
    const safeReturn = rawReturn.startsWith('/') && !rawReturn.startsWith('//') ? rawReturn : '/';
    if (firmaId === '0' || !firmaId) {
      req.session.activeFirma = { id: '0', naziv: 'Vse firme' };
    } else {
      const firme = await loadAvailableFirme();
      const found = firme.find((f) => String(f.id) === firmaId);
      req.session.activeFirma = found || { id: firmaId, naziv: `Firma ${firmaId}` };
    }
    if (req.session?.user) {
      req.session.user.activeFirma = req.session.activeFirma;
    }
    return res.redirect(safeReturn);
  });

  // Kompleksni moduli (ločeni od standardnega pregleda/izbora šifranta!)
  app.use('/moduli/nivo4', createNivo4ModuleRoutes());
  app.use('/moduli/recepture', createReceptureRoutes());
  app.use('/moduli/ceniki', createCenikiRoutes());
  app.use('/moduli/bazen', createBazenRoutes());
  app.use('/moduli/mobile', createMobileModuleRoutes());
  app.use('/moduli/narocila-storitve', createNarocilaStoritveRoutes());
  app.use('/moduli/boni-slabitev', createBoniSlabitevRoutes());
  app.use('/moduli/kadris-uvoz', createKadrisUvozRoutes());
  app.use('/moduli/lojalnost', createLojalnostRoutes());
  app.use('/moduli/likvidacija', createLikvidacijaRoutes());
  app.use('/moduli/delovni-nalogi', createDelovniNalogiRoutes());
  app.use('/moduli/jedilni-listi', createJedilniListiRoutes());
  app.use('/moduli/servis', createServisRoutes());

  // Centralni pogon za vse šifrante (vsi znani šifranti prek @ros/skupni)
  app.get('/sifranti', (_req, res) => res.redirect('/register'));

  // Kronologija (dnevnik dogodkov s filtri na gridu)
  app.get('/kronologija', async (req, res) => {
    const parseAnyDate = (v, endOfDay = false) => {
      const s = String(v || '').trim();
      if (!s) return null;
      let y; let m; let d;
      const slo = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
      const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
      if (slo) { d = Number(slo[1]); m = Number(slo[2]); y = Number(slo[3]); }
      else if (iso) { y = Number(iso[1]); m = Number(iso[2]); d = Number(iso[3]); }
      else return null;
      return endOfDay ? new Date(y, m - 1, d, 23, 59, 59) : new Date(y, m - 1, d, 0, 0, 0);
    };
    const fmtSlo = (dt) => `${String(dt.getDate()).padStart(2, '0')}.${String(dt.getMonth() + 1).padStart(2, '0')}.${dt.getFullYear()}`;
    const today = new Date();
    const defOdDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 30);
    const rawOd = String(req.query.datumOd || '').trim();
    const rawDo = String(req.query.datumDo || '').trim();
    const dtOd = parseAnyDate(rawOd, false) || defOdDate;
    const dtDo = parseAnyDate(rawDo, true) || new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59);
    const datumOd = fmtSlo(dtOd);
    const datumDo = fmtSlo(dtDo);
    const q = String(req.query.q || '').trim();
    const projektId = Number(iniService.getParams?.().projektNo || 90);
    let rows = [];
    let error = null;
    try {
      const dialect = dbManager.getActiveDialect();
      const binds = { projektId };
      const where = ['K.PROJEKT_ID = :projektId'];
      if (dtOd) { binds.dtOd = dtOd; where.push('K.DATUM_URA >= :dtOd'); }
      if (dtDo) { binds.dtDo = dtDo; where.push('K.DATUM_URA <= :dtDo'); }
      if (q) { binds.qLike = `%${q}%`; where.push("UPPER(COALESCE(K.OPIS_OPERACIJE, '')) LIKE UPPER(:qLike)"); }
      const sql = dialect.limitQuery(
        `SELECT K.KRONOLOG_AI, K.DATUM_URA, K.OSEBA_ID, K.OBRAT_ID, K.PROJEKT_ID, K.OPIS_OPERACIJE
         FROM KRONOLOGIJA K
         WHERE ${where.join(' AND ')}
         ORDER BY K.DATUM_URA DESC, K.KRONOLOG_AI DESC`,
        300
      );
      rows = await queryRunner.query(sql, binds, { db: 'GASTRO', skipAudit: true });
    } catch (err) {
      error = err.message;
    }
    res.render('kronologija/index', {
      title: 'Kronologija — ROS Šifranti',
      rows,
      filters: { datumOd, datumDo, q, projektId },
      error
    });
  });

  const sifrantiService = rosSkupni.createSharedSifrantiService({
    getDefBySlug: getSifrantBySlug,
    defaultDb: 'GASTRO',
    seqService,
    logKronologija: kronologijaService.logKronologija
  });

  // Skupni AI pomočnik (@ros/ai-assistant + Gemini Live WebSocket)
  const logSifrantiAiTurn = async ({ user, inputType, prompt, toolLogs, pendingCount }) => {
    const toolsStr = (toolLogs || []).map((t) => `${t.name}:${t.ok ? 'OK' : 'ERR'}`).join(',');
    const opis = `AI [${inputType}]${toolsStr ? ` (${toolsStr})` : ''}${pendingCount ? ` [potrd:${pendingCount}]` : ''}: ${String(prompt || '').slice(0, 140)}`;
    await kronologijaService.logKronologija({
      osebaId: user?.osebaId || user?.id || 0,
      opis: opis.slice(0, 240),
      level: 1
    }).catch(() => {});
  };

  const sifrantiTutorialDocsDirs = [path.resolve(__dirname, '..', 'docs', 'navodila', 'sifranti')];
  const roskasaTutorialDocsDirs = [path.resolve(__dirname, '..', 'docs', 'navodila', 'roskasa')];
  const sifrantiWizard = rosAiAssistant.createAiWizardEngine(sifrantiWizardConfig);
  const sifrantiAiTools = [
    ...getSifrantiAiTools({ sifrantiService }),
    ...rosAiAssistant.createTutorialAiTools({
      docsDirs: sifrantiTutorialDocsDirs,
      appName: 'ROS Web Šifranti',
      matchScreenFn: sifrantiWizard.matchScreen
    })
  ];

  app.use(
    '/ai',
    rosAiAssistant.createAiRoutes({
      appName: 'ros-web-sifranti',
      envKey: 'AI_ASSISTANT_ENABLED',
      iniParamKey: 'sifrantiAiEnabled',
      defaultEnabled: true,
      getConfig: localConfig.loadConfig,
      getIniParams: iniService.getParams,
      liveSupported: true,
      systemPrompt: () => rosAiAssistant.aiRulesService.resolveSystemPrompt('SIFRANTI', SIFRANTI_AI_SYSTEM_PROMPT),
      transcribeContextPrompt: SIFRANTI_TRANSCRIBE_PROMPT,
      formatScreenContext: formatSifrantiScreenContext,
      tutorialDocsDirs: sifrantiTutorialDocsDirs,
      getTools: () => sifrantiAiTools,
      authorizeTool: authorizeSifrantiTool,
      requireAuth: authMiddleware.requireAuth,
      logAction: async ({ user, toolName }) => {
        await kronologijaService.logKronologija({
          osebaId: user?.osebaId || user?.id || 0,
          opis: `AI pomočnik izvedel potrjeno akcijo: ${toolName}`,
          level: 1
        }).catch(() => {});
      },
      logTurn: logSifrantiAiTurn,
      enableDecisionRouter: true,
      decisionIntents: {
        sifranti_search: 'Iskanje, filtriranje, primerjava in pregled zapisov v šifrantih (partnerji, VIES, artikli, pošte, konti, plačila)',
        sifranti_edit: 'Dodajanje, urejanje, masovna sprememba cen, preverjanje duplikatov ali nastavitev atributov šifrantov',
        nivo4_manage: 'Upravljanje artiklov NIVO4/NIVO4A, Where-Used uporaba, ceniki, kalkulacije marže, recepture/normativi, jedilni listi',
        operativa_moduli: 'Darilni boni in slabitev, bazenske karte, mobilne blagajne (MOBILE/MOBINI/hitre tipke), delovni nalogi, likvidacija, lojalnost, servisna diagnostika',
        help_tutorial: 'Navodila za uporabo aplikacije ROS Šifranti, vodiči zaslonov, filtrov ali poslovnih pravil',
        out_of_scope: 'Nepovezana tema ali poskus zlorabe izven aplikacije ROS Šifranti'
      }
    })
  );

  app.attachAiLive = (httpServer) =>
    rosAiAssistant.attachAiLiveServer({
      server: httpServer,
      getBasePath: () => localConfig.getBasePath() || '',
      sessionMiddleware: appSessionMiddleware,
      isFeatureEnabled: () =>
        rosAiAssistant.isAiFeatureEnabled({
          envKey: 'AI_ASSISTANT_ENABLED',
          iniParamKey: 'sifrantiAiEnabled',
          getIniParams: iniService.getParams,
          getConfig: localConfig.loadConfig,
          defaultEnabled: true
        }),
      resolveApiKey: () => rosAiAssistant.resolveGeminiApiKey({ getConfig: localConfig.loadConfig }),
      getConfig: localConfig.loadConfig,
      getIniParams: iniService.getParams,
      systemPrompt: () => rosAiAssistant.aiRulesService.resolveSystemPrompt('SIFRANTI', SIFRANTI_AI_SYSTEM_PROMPT),
      formatScreenContext: formatSifrantiScreenContext,
      getTools: () => sifrantiAiTools,
      authorizeTool: authorizeSifrantiTool,
      logTurn: logSifrantiAiTurn
    });
  app.use(
    '/sifranti',
    rosSkupni.createSharedSifrantiRoutes({
      service: sifrantiService,
      getDefBySlug: getSifrantBySlug,
      getAllDefinitions: () => ALL_SIFRANTI_DEFINITIONS,
      projektIdResolver: () => Number(iniService.getParams().projektNo || 90),
      basePath: '/sifranti',
      overviewTitle: 'Centralni šifranti',
      overviewSubtitle: 'Vsi šifranti ROS aplikacij (Splošni, Artikli/NIVO, Nabava, Fakture, CRM)',
      nivo4Options: {
        nivo4aUrl: '/sifranti/nivo4a',
        nivo5Url: '/sifranti/nivo5',
        recepturaBaseUrl: '/moduli/recepture',
        whereUsedUrl: '/moduli/nivo4/uporaba'
      }
    })
  );

  // Skupne projektne prioritete (PRIORITETE_PROJEKTOV / OSEBJA / SKUPINE, PROJEKT_ID = 90)
  // Opomba: zapis menijev v PRIORITETE_PROJEKTOV je trenutno na pavzi (allowMenuSync = false).
  const requireAdmin = (req, res, next) => {
    const u = req.session?.user;
    if (u && (u.isAdmin || u.isXXL)) return next();
    return res.status(403).send('Dostop do nastavitev prioritet je dovoljen samo skrbnikom (XXL).');
  };
  app.use(
    '/admin/ini',
    requireAdmin,
    rosSkupni.createSharedIniRoutes({
      appTitle: 'ROS Web Šifranti',
      basePath: '/admin/ini',
      tableName: 'SIFRANTIINI',
      setupUrl: '/setup'
    })
  );

  app.use(
    '/admin/prioritete',
    requireAdmin,
    rosSkupni.createSharedPrioriteteRoutes({
      appTitle: 'ROS Web Šifranti',
      basePath: '/admin/prioritete',
      authDb: 'DBRECEPC',
      allowMenuSync: false,
      getProjektId: () => Number(iniService.getParams().projektNo || 90),
      menuDefinitions: getMenuDefinitionsForPrioritete()
    })
  );

  app.use(
    '/admin/ai-pravila',
    requireAdmin,
    rosAiAssistant.createSharedAiAdminRoutes({
      appCode: 'SIFRANTI',
      appTitle: 'ROS Web Šifranti',
      basePath: '/admin/ai-pravila',
      systemPrompt: SIFRANTI_AI_SYSTEM_PROMPT,
      wizardConfig: sifrantiWizardConfig,
      tutorialDocsDirs: sifrantiTutorialDocsDirs,
      getTools: () => sifrantiAiTools,
      extraApps: [
        {
          appCode: 'ROSKASA',
          appTitle: 'ROS Kasa (Mobilna blagajna)',
          systemPrompt: ROSKASA_AI_SYSTEM_PROMPT,
          wizardConfig: rosKasaWizardConfig,
          tutorialDocsDirs: roskasaTutorialDocsDirs,
          getTools: () => []
        }
      ]
    })
  );

  // Gemini Decisions API (human-in-the-loop detekcija duplikatov in predlog NIVO1-3)
  const { createAiDecisionsRoutes } = require('./routes/aiDecisionsRoutes');
  app.use('/api/ai-decisions', authMiddleware.requireAuth, createAiDecisionsRoutes());

  // 404
  app.use((req, res) => {
    res.status(404).render('errors/404', { title: 'Stran ne obstaja', url: req.originalUrl });
  });

  // Globalni error handler (lep modalni dialog / errorPage.ejs namesto surove napake)
  app.use(errorHandler.createErrorHandler({ homeHref: '/' }));

  return app;
}

module.exports = { createApp };
