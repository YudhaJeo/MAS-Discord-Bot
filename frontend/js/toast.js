// D:\Modern Analyst Society\Trade Bot MAS\frontend\js\toast.js
/**
 * Simple toast notifications for MAS Bot Client.
 * Usage: PthToast.show('Pesan', 'error' | 'success' | 'info')
 */
(function (global) {
  const CONTAINER_ID = 'mas-toast-container';
  const DEFAULT_MS = 4200;

  function ensureContainer() {
    let el = document.getElementById(CONTAINER_ID);
    if (el) return el;
    el = document.createElement('div');
    el.id = CONTAINER_ID;
    el.className = 'toast-container';
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
    return el;
  }

  function show(message, type = 'info', duration = DEFAULT_MS) {
    if (!message) return;
    const container = ensureContainer();
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    container.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add('is-visible'));

    const hide = () => {
      toast.classList.remove('is-visible');
      toast.classList.add('is-hiding');
      setTimeout(() => toast.remove(), 280);
    };

    const timer = setTimeout(hide, duration);
    toast.addEventListener('click', () => {
      clearTimeout(timer);
      hide();
    });
  }

  global.PthToast = { show };
})(window);