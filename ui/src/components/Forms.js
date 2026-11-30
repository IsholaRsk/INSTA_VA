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
 * Formulaire d'ajout d'une cible Instagram.
 *
 * Les trois modes correspondent à ce que le moteur sait réellement faire :
 *   - `goal`      : N clics enchaînés, en une série continue ;
 *   - `interval`  : N clics répartis sur D jours, sans plafond quotidien ;
 *   - `progressive`: une journée à la fois, en visant un palier du barème
 *     (100, 150, 200… clics/jour).
 */
export function TargetForm({ onSubmit = null, busy = false, maxTargets = 50 } = {}) {
  const [pseudo, setPseudo] = useState('');
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [mode, setMode] = useState('goal');
  const [clicks, setClicks] = useState('100');
  const [days, setDays] = useState('7');

  const submit = () => {
    if (!onSubmit) return;
    const target = {
      pseudo: pseudo.trim(),
      url: url.trim(),
      linkLabel: label.trim(),
      mode: mode === 'progressive' ? 'goal' : mode,
      executionTarget: Math.max(1, Math.floor(Number(clicks) || 0)),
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

    h(Field, { key: 'mode', label: 'Mode de lancement' },
      h(Select, {
        value: mode,
        onInput: setMode,
        options: [
          { value: 'goal', label: 'Objectif — N clics d’affilée' },
          { value: 'interval', label: 'Intervalle — N clics sur D jours' },
          { value: 'progressive', label: 'Palier — viser un rang du barème' },
        ],
      })),

    h('div', { className: 'field-row' },
      h(Field, { key: 'clicks', label: 'Nombre de clics' },
        h(TextInput, { value: clicks, onInput: setClicks, inputMode: 'numeric', placeholder: '100' })),
      mode === 'interval' && h(Field, { key: 'days', label: 'Sur combien de jours' },
        h(TextInput, { value: days, onInput: setDays, inputMode: 'numeric', placeholder: '7' })),
    ),

    mode === 'progressive' && h('p', { className: 'form-note' },
      `Le bot enchaîne les clics jusqu’à atteindre l’objectif, puis s’arrête. Maximum ${maxTargets} cibles enregistrées.`),

    h(PrimaryButton, { key: 'submit', onClick: submit, busy, disabled: !pseudo.trim() || !url.trim() },
      'Ajouter la cible'),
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
