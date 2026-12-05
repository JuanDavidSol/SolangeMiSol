/* Preferencia visual compartida por todas las páginas de Solange. */
(() => {
  'use strict';
  const root = document.documentElement;
  const key = 'solange-theme';
  const page = document.currentScript.dataset.page;
  root.dataset.solangePage = page;
  let dark = false;
  try { dark = localStorage.getItem(key) === 'dark'; } catch (_) {}
  let button;
  function apply(value) {
    dark = value;
    root.dataset.solangeTheme = dark ? 'dark' : 'light';
    if (button) {
      button.setAttribute('aria-pressed', String(dark));
      button.querySelector('.solange-theme-icon').textContent = dark ? '☀' : '☾';
      const label = dark ? 'Activar modo claro' : 'Activar modo oscuro';
      button.setAttribute('aria-label', label);
      button.title = label;
      button.querySelector('.solange-theme-label').textContent = dark ? 'Modo claro' : 'Modo oscuro';
    }
  }
  apply(dark);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) apply(event.newValue === 'dark');
  });
  // El modo se hereda también en los juegos incrustados; no duplicar el control.
  function mount() {
    if (window.self !== window.top) return;
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'solange-theme-toggle';
    const icon = document.createElement('span');
    icon.className = 'solange-theme-icon';
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'solange-theme-label';
    label.setAttribute('aria-hidden', 'true');
    button.append(icon, label);
    button.addEventListener('click', () => {
      apply(!dark);
      try { localStorage.setItem(key, dark ? 'dark' : 'light'); } catch (_) {}
    });
    document.body.append(button);
    apply(dark);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
