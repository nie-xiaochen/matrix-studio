// Apply saved appearance before the first paint.
try {
  const root = document.documentElement;
  if (localStorage.getItem('flowdeck.theme') === 'dark') root.dataset.theme = 'dark';
  if (localStorage.getItem('flowdeck.rail') === 'mini') root.dataset.rail = 'mini';
} catch { /* Storage may be disabled. */ }
