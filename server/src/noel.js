import { now } from './db.js';

// Le décor des fêtes, du 24 décembre au 1er janvier inclus : la neige et la guirlande du site (site/assets/fetes.js). Le
// script n'est demandé que pendant ces jours-là, une fois la page affichée : le reste de l'année, il ne coûte rien.
// L'application a les mêmes dates (app/renderer/ouverture.js).
export const FETES = { debut: Date.parse('2026-12-24T00:00:00+01:00'), fin: Date.parse('2027-01-02T00:00:00+01:00') };
export const fetesDuSite = (at = now()) => (at < FETES.debut || at >= FETES.fin ? '' : `(function(){var d=document,f=function(){setTimeout(function(){`
  + `var s=d.createElement("script");s.src="/assets/fetes.js?v=1";s.async=true;d.head.appendChild(s)},1500)};d.readyState==="complete"?f():addEventListener("load",f)})();`);
