export { bootApp } from '../js/app.js';

import('../js/app.js').then(({ bootApp }) => {
  if (typeof bootApp === 'function') bootApp();
}).catch((error) => {
  console.error('[Compat app.js] Falha ao carregar módulo principal:', error);
});
