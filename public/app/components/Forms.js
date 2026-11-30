import { h, useState } from '../lib.js';

/**
 * Champs de formulaire réutilisables.
 *
 * Tous les contrôles sont dimensionnés pour un pouce : hauteur de 46 px minimum
 * et `font-size: 16px`, ce qui empêche aussi Safari iOS de zoomer tout seul
 * quand le champ reçoit le focus.
 */

export function Field({ label, hint = null, children, key = null }) {
  return h('label', { key, className: 'field' },
    h('span', { className: 'field-label' }, label),
    children,
    hint && h('span', { className: 'field-hint' }, hint),
  );
}

export function TextInput({ value = '', onInput = null, placeholder = '', type = 'text', inputMode = null, autoComplete = 'off', inputRef = null, ...rest }) {
  return h('input', {
    className: 'input',
    type,
    value,
    placeholder,
    inputMode: inputMode || undefined,
    autoComplete,
    autoCapitalize: 'off',
    spellCheck: false,
    ref: inputRef || undefined,
    onChange: (event) => onInput && onInput(event.target.value),
    ...rest,
  });
}

export function TextArea({ value = '', onInput = null, placeholder = '', rows = 6, inputRef = null }) {
  return h('textarea', {
    className: 'input textarea',
    value,
    rows,
    placeholder,
    spellCheck: false,
    autoCapitalize: 'off',
    ref: inputRef || undefined,
    onChange: (event) => onInput && onInput(event.target.value),
  });
}

export function Select({ value, onInput = null, options = [] }) {
  return h('select', {
    className: 'input select',
    value,
    onChange: (event) => onInput && onInput(event.target.value),
  }, options.map((option) => h('option', { key: option.value, value: option.value }, option.label)));
}

/** Bouton d'action pleine largeur, avec état « en cours ». */
export function PrimaryButton({ children, onClick = null, disabled = false, busy = false, tone = 'violet', type = 'button', key = null, ...rest }) {
  return h('button', {
    key,
    type,
    className: `btn btn-${tone}`,
    onClick: disabled || busy ? undefined : onClick,
    disabled: disabled || busy,
    ...rest,
  }, busy ? 'En cours…' : children);
}

export function SecondaryButton({ children, onClick = null, disabled = false, key = null, ...rest }) {
  return h('button', {
    key,
    type: 'button',
    className: 'btn btn-ghost',
    onClick: disabled ? undefined : onClick,
    disabled,
    ...rest,
  }, children);
}

/**
 * Formulaire d'une cible Instagram (ajout ou modification).
 *
 * Le **mode de lancement** n'est volontairement pas ici : il se choisit dans
 * l'onglet « Lancer », au moment de démarrer. Le demander aussi à la création
 * obligeait à le régler deux fois, et le second réglage écrasait le premier en
 * silence. La cible ne porte donc que son identité : pseudo, lien, libellé.
 */
export function TargetForm({ onSubmit = null, busy = false, maxTargets = 50, initial = null, submitLabel = null } = {}) {
  // `initial` sert à l'édition : le formulaire s'ouvre pré-rempli avec ce que
  // la cible contient déjà, plutôt que de forcer l'utilisateur à tout retaper.
  const [pseudo, setPseudo] = useState(initial?.pseudo || '');
  const [url, setUrl] = useState(initial?.url || '');
  const [label, setLabel] = useState(initial?.link_label || '');
  const [days, setDays] = useState(String(initial?.duration_days || 7));

  const submit = () => {
    if (!onSubmit) return;
    // Création : le serveur exige un mode et un objectif. On envoie un plan
    // neutre (objectif de 100 clics, le minimum du barème) ; le mode réellement
    // utilisé est fixé dans « Lancer », qui met la cible à jour avant de
    // démarrer. Édition : on conserve le plan existant pour ne pas le réinitialiser
    // en changeant simplement le libellé.
    const target = {
      pseudo: pseudo.trim(),
      url: url.trim(),
      linkLabel: label.trim(),
      mode: initial?.mode === 'interval' ? 'interval' : 'goal',
      executionTarget: Number(initial?.execution_target) || 100,
      durationDays: Math.max(1, Math.floor(Number(days) || 7)),
    };
    onSubmit(target);
  };

  return h('div', { className: 'form' },
    h(Field, { key: 'pseudo', label: 'Pseudo Instagram', hint: 'Sans le @.' },
      h(TextInput, { value: pseudo, onInput: setPseudo, placeholder: 'nasara.shop' })),
    h(Field, { key: 'url', label: 'Lien à visiter', hint: 'Le lien en bio, complet.' },
      h(TextInput, { value: url, onInput: setUrl, placeholder: 'https://exemple.fr/offre', type: 'url', inputMode: 'url' })),
    h(Field, { key: 'label', label: 'Libellé du bouton', hint: 'Laisse vide pour cliquer le lien principal.' },
      h(TextInput, { value: label, onInput: setLabel, placeholder: 'Acheter maintenant' })),

    // À la création, aucun mode à régler : il sera choisi dans « Lancer ».
    // En modification, la durée reste utile pour une cible en mode intervalle.
    initial && h(Field, { key: 'days', label: 'Sur combien de jours (mode intervalle)' },
      h(TextInput, { value: days, onInput: setDays, inputMode: 'numeric', placeholder: '7' })),

    h('p', { className: 'form-note' },
      'Pour lancer, va dans l’onglet « Lancer » et choisis le mode : Objectif, Intervalle ou Palier.'),

    h(PrimaryButton, { key: 'submit', onClick: submit, busy, disabled: !pseudo.trim() || !url.trim() },
      submitLabel || (initial ? 'Enregistrer les modifications' : 'Ajouter la cible')),
  );
}

/**
 * Import d'une liste de proxys, une ligne par proxy.
 *
 * Le format est celui que l'utilisateur colle depuis son fournisseur :
 * `hôte:port:identifiant:motdepasse` ou `identifiant:motdepasse@hôte:port`.
 */
export function ProxyForm({ onSubmit = null, onClear = null, busy = false, count = 0 } = {}) {
  const [text, setText] = useState('');
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean).length;
  return h('div', { className: 'form' },
    h(Field, {
      key: 'text',
      label: 'Colle tes proxys',
      hint: 'Une ligne par proxy : hôte:port:identifiant:motdepasse',
    },
      h(TextArea, {
        value: text,
        onInput: setText,
        rows: 6,
        placeholder: 'us.rayobyte.com:8000:nasara:motdepasse\nus2.rayobyte.com:8000:nasara:motdepasse',
      })),
    h('div', { className: 'form-note' }, lines ? `${lines} ligne(s) prête(s) à l’import.` : 'Aucune ligne pour le moment.'),
    h(PrimaryButton, { key: 'submit', onClick: () => onSubmit && onSubmit(text), busy, disabled: !lines },
      count ? 'Remplacer la liste' : 'Importer les proxys'),
    count > 0 && h(SecondaryButton, { key: 'clear', onClick: onClear }, `Supprimer les ${count} proxys`),
  );
}
