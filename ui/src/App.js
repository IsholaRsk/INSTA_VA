import { h, useState, useEffect, useMemo } from './lib.js';
import { createApi } from './api.js';
import { BalanceCard } from './components/BalanceCard.js';
import { QuickActions } from './components/QuickActions.js';
import { ClicksByTarget, RecentActivity } from './components/ActivityList.js';
import { TabBar } from './components/TabBar.js';
import { LoginScreen } from './components/LoginScreen.js';
import { ClicksScreen, AccountScreen } from './components/Screens.js';
import { CiblesScreen, ProxysScreen } from './components/CiblesScreen.js';
import { LaunchPanel, WorkerStatus } from './components/BotPanel.js';
import { earningsFromDailyClicks } from './domain/earnings.js';
import { IconMenu, IconBell } from './components/icons.js';
import { initials } from './domain/format.js';

/**
 * Application principale.
 *
 * Trois états : chargement, non connecté, connecté. Le solde est calculé à
 * partir du total de clics renvoyé par /api/visits — aucune valeur inventée.
 */
export function App({ api = createApi() } = {}) {
  const [status, setStatus] = useState('loading'); // loading | anonymous | ready
  const [server, setServer] = useState(null);
  const [user, setUser] = useState(null);
  const [tab, setTab] = useState('home');
  const [data, setData] = useState({
    visits: [], clicksByTarget: [], clicksTotal: 0, todayTotal: 0, targets: [],
    worker: null, proxies: [], proxyTotals: null, dailyClicks: [], timeZone: null, today: null,
  });
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  const notify = (message, isError = false) => {
    setToast({ message, isError, id: Date.now() });
  };

  const refresh = async () => {
    try {
      const [visits, targets, health, proxyList] = await Promise.all([
        api.visits().catch(() => ({})),
        api.targets().catch(() => ({ targets: [] })),
        api.health().catch(() => null),
        api.proxies().catch(() => ({ proxies: [], totals: null })),
      ]);
      setData({
        visits: visits.visits || [],
        clicksByTarget: visits.clicksByTarget || [],
        clicksTotal: Number(visits.clicksTotal || 0),
        todayTotal: Number(visits.todayTotal || 0),
        today: visits.today || null,
        targets: targets.targets || [],
        worker: health?.worker || null,
        proxies: proxyList.proxies || [],
        proxyTotals: proxyList.totals || null,
        dailyClicks: (visits.clicksByTarget || []).flatMap((item) => item.history || []),
        timeZone: health?.timeZone || null,
      });
    } catch (error) {
      notify(error.message, true);
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const health = await api.health().catch(() => null);
      if (!alive) return;
      setServer(health);
      if (!health?.ok) { setStatus('anonymous'); return; }
      const session = await api.me().catch(() => null);
      if (!alive) return;
      if (session?.user) {
        setUser(session.user);
        setStatus('ready');
      } else {
        setStatus('anonymous');
      }
    })();
    return () => { alive = false; };
    // Une seule initialisation : l'API est stable pour la durée de vie de l'app.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (status !== 'ready') return undefined;
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const signIn = async (credentials) => {
    setBusy(true);
    try {
      const result = credentials.mode === 'register'
        ? await api.register(credentials.email, credentials.password, credentials.signupCode)
        : await api.login(credentials.email, credentials.password);
      setUser(result.user);
      setStatus('ready');
      notify('Connexion réussie.');
    } catch (error) {
      notify(error.message, true);
    } finally { setBusy(false); }
  };

  const signOut = async () => {
    await api.logout().catch(() => null);
    setUser(null);
    setStatus('anonymous');
  };

  /**
   * Lancement : le mode choisi s'applique à toutes les cibles enregistrées.
   * « palier » n'est pas un mode du moteur, c'est un objectif quotidien : on
   * l'envoie donc comme une cible de type « objectif » avec le nombre de clics
   * visés, ce que le moteur sait exécuter sans plafond.
   */
  const launch = async (options = {}) => {
    const targets = data.targets.filter((target) => target.enabled !== false);
    if (!targets.length) { notify('Ajoute d’abord une cible.', true); return; }
    setBusy(true);
    try {
      if (options.executionTarget) {
        // On met à jour le plan de chaque cible avant de lancer, sinon le
        // moteur rejouerait l'ancien nombre de clics.
        for (const target of targets) {
          await api.updateTarget({
            id: target.id,
            pseudo: target.pseudo,
            url: target.url,
            linkLabel: target.link_label || '',
            mode: options.mode === 'interval' ? 'interval' : 'goal',
            executionTarget: options.executionTarget,
            durationDays: options.durationDays || target.duration_days || 1,
          });
        }
      }
      const result = await api.start(targets.map((target) => target.id), false);
      notify(`${result.targets?.length || targets.length} cible(s) programmée(s).`);
      refresh();
    } catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };

  const stop = async () => {
    setBusy(true);
    try {
      const result = await api.stop();
      notify(result.message || 'Arrêt demandé.');
      refresh();
    } catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };

  const createTarget = async (target) => {
    setBusy(true);
    try {
      await api.addTarget(target);
      notify(`Cible « ${target.pseudo} » ajoutée.`);
      setTab('cibles');
      refresh();
    } catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };

  const updateTarget = async (id, target) => {
    setBusy(true);
    try {
      const result = await api.updateTarget({ id, ...target });
      // `replanned` vient du serveur : il dit combien de visites en attente ont
      // été recréées avec le nouveau plan. Le taire laisserait croire que le
      // changement ne s'applique qu'au prochain lancement.
      notify(result?.replanned
        ? `Cible modifiée · ${result.replanned} visite(s) replanifiée(s).`
        : 'Cible modifiée.');
      refresh();
    } catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };

  const deleteTarget = async (id) => {
    setBusy(true);
    try {
      await api.removeTarget(id);
      notify('Cible supprimée.');
      refresh();
    } catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };

  const importProxies = async (text) => {
    setBusy(true);
    try {
      const result = await api.importProxies(text);
      notify(result.message || `${result.added} proxy(s) importé(s).`);
      refresh();
    } catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };

  const clearProxies = async () => {
    setBusy(true);
    try {
      const result = await api.clearProxies();
      notify(result.message || 'Liste vidée.');
      refresh();
    } catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };

  const byTarget = useMemo(
    () => data.clicksByTarget.map((item) => ({ ...item })),
    [data.clicksByTarget],
  );

  // Historique journalier consolidé : le bilan du barème se calcule sur la
  // moyenne, jamais sur la seule journée en cours (un pic isolé ne paie pas).
  const earnings = useMemo(
    () => earningsFromDailyClicks(byTarget.flatMap((item) => item.history || [])),
    [byTarget],
  );

  if (status === 'loading') {
    return h('div', { className: 'app' }, h('p', { className: 'empty' }, 'Chargement…'));
  }

  if (status === 'anonymous') {
    return h(LoginScreen, {
      firstRun: Boolean(server?.firstRun),
      signupOpen: Boolean(server?.setupOpen),
      busy,
      onSubmit: signIn,
      toast,
    });
  }

  return h('div', { className: 'app' },
    h('header', { className: 'topbar' },
      h('button', { className: 'icon-button', type: 'button', 'aria-label': 'Menu', onClick: () => setTab('account') }, h(IconMenu)),
      h('div', { className: 'topbar-right' },
        h('button', { className: 'icon-button', type: 'button', 'aria-label': 'Notifications', onClick: () => notify('Aucune nouvelle notification.') }, h(IconBell)),
        h('div', { className: 'avatar', title: user?.email || '' }, initials(user?.email)),
      ),
    ),

    h('div', { className: 'greeting' },
      h('h1', null, `Bonjour ${String(user?.email || '').split('@')[0] || 'toi'} !`),
      h('p', null, data.todayTotal > 0
        ? `${data.todayTotal} clic(s) aujourd’hui — le solde monte tout seul.`
        : 'Ton bot travaille pendant que tu dors.'),
    ),

    h('div', { className: 'wallet' },
      h(BalanceCard, { clicks: data.clicksTotal, dailyAverage: earnings.average, user, onTopUp: launch, now: new Date() }),
      h(QuickActions, {
        busy,
        onRun: launch,
        onRefresh: () => { refresh(); notify('Données actualisées.'); },
        onProxies: () => setTab('bot'),
        onMore: () => setTab('clicks'),
      }),
    ),

    h('div', { className: 'secondary' },
      tab === 'home' && h(ClicksByTarget, { targets: byTarget, onViewAll: () => setTab('clicks') }),
      tab === 'home' && h(RecentActivity, { visits: data.visits }),

      tab === 'clicks' && h(ClicksScreen, { earnings, clicksTotal: data.clicksTotal, targets: byTarget, todayTotal: data.todayTotal }),
      tab === 'bot' && h('div', { className: 'stack' },
        h(LaunchPanel, {
          targets: data.targets,
          dailyAverage: earnings.average,
          busy,
          running: Boolean(data.worker?.running),
          onLaunch: launch,
          onStop: stop,
        }),
        h('section', { className: 'section' },
          h('div', { className: 'section-head' }, h('h2', null, 'Moteur')),
          h('div', { className: 'row-list' },
            h(WorkerStatus, { worker: data.worker }),
            h('div', { className: 'row-item' },
              h('div', { className: 'row-main' },
                h('strong', null, 'Clics aujourd’hui'),
                h('small', null, `Remis à zéro à minuit · ${data.timeZone || 'fuseau du serveur'}`),
              ),
              h('span', { className: 'row-amount' }, String(data.todayTotal)),
            ),
          ),
        ),
      ),
      tab === 'cibles' && h(CiblesScreen, {
        targets: data.targets, onCreate: createTarget, onUpdate: updateTarget, onDelete: deleteTarget, busy,
      }),
      tab === 'proxys' && h(ProxysScreen, {
        proxies: data.proxies, totals: data.proxyTotals,
        onImport: importProxies, onClear: clearProxies, busy,
      }),
      tab === 'account' && h(AccountScreen, { user, onSignOut: signOut, server }),
    ),

    h(TabBar, { active: tab, onChange: setTab }),

    toast && h('div', {
      className: `toast show${toast.isError ? ' error' : ''}`,
      role: 'status',
      'aria-live': 'polite',
    }, toast.message),
  );
}
