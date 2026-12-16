// Applies the saved light or dark theme before the first paint, so the page
// never flashes the other one. A classic (blocking) script in <head>; app.js
// has the control and saves the choice in the same place.
(function () {
  try {
    var prefs = JSON.parse(localStorage.getItem('logviewer.prefs') || '{}');
    if (prefs && (prefs.theme === 'light' || prefs.theme === 'dark')) {
      document.documentElement.setAttribute('data-theme', prefs.theme);
    }
  } catch {
    // Storage refused or unreadable: the system's theme applies.
  }
})();
