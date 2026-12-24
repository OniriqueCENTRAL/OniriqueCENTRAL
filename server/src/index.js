import fs from 'node:fs';
import inspector from 'node:inspector';
import path from 'node:path';
import { config } from './config.js';
import { createApp, enCours } from './app.js';
import { publishDue } from './youtube.js';
import { pollComments } from './social.js';
import { remindReleases, purgeTrash } from './sounds.js';
import { sweepMediaGently } from './sweep.js';
import { remindCut, remindTiktok, publishDueReels } from './cut.js';
import { remindCockpit } from './cockpit.js';
import { remindReleases as remindCockpitReleases } from './sorties.js';
import { remindContacts } from './reseau.js';
import { collectDue } from './cockpitauto.js';
import { workshop, listenDue, judgeDue, sortDue, remindDay } from './pilote.js';
import { followDue as tiktokFollowDue } from './tiktok.js';
import { demarrerRelais } from './vpn.js';
import { appliquerPrixApres } from './soldes.js';
import { offrirNoel } from './noel.js';
import { faireReleve } from './releve.js';
import { syncStripeHooks } from './payments.js';

// En local seulement : le public passe par nginx (sinon, joint directement, l'API croirait l'adresse IP qu'on lui annonce).
createApp().listen(config.port, '127.0.0.1', () => {
  console.log(`ONIRIQUE CENTRAL — API sur ${config.publicUrl} (paiements : ${config.paymentsMode})`);
  if (config.paymentsMode === 'demo') {
    console.warn('Mode démo : les achats sont accordés sans paiement. À ne pas exposer au public.');
  }
});

// Détecteur de blocage : un calcul qui tient le serveur plus d'une seconde fige tout le site (connexion comprise).
// Il est noté dans le journal avec les demandes qui tournaient ; aucune demande, c'est une tâche de fond (setInterval).
let tic = performance.now();
setInterval(() => {
  const late = performance.now() - tic - 500;
  tic = performance.now();
  if (late > 1000) console.warn(`Serveur bloqué ${Math.round(late)} ms ; demandes en cours : ${[...enCours].join(', ') || 'aucune'}`);
}, 500).unref();
// Pour trouver ce qui bloque sans demande en cours : avec le fichier profil-demarrage dans DATA_DIR, les 90 premières
// secondes sont profilées dans profil-demarrage.cpuprofile (une seule fois : le fichier-témoin est retiré).
const profilTemoin = path.join(config.dataDir, 'profil-demarrage');
if (fs.existsSync(profilTemoin)) {
  fs.rmSync(profilTemoin);
  const session = new inspector.Session();
  session.connect();
  session.post('Profiler.enable', () => session.post('Profiler.start', () => setTimeout(() => session.post('Profiler.stop', (error, result) => {
    if (!error) fs.writeFileSync(`${profilTemoin}.cpuprofile`, JSON.stringify(result.profile));
    session.disconnect();
  }), 90_000)));
}

// Le relais du VPN d'ONIRIQUE Navigateur.
demarrerRelais();

// Les Shorts YouTube programmés partent à leur heure, à la minute près.
setInterval(() => publishDue().catch(console.error), 60_000);
// Les Reels Instagram programmés depuis ONIRIQUE CUT, de même.
setInterval(() => publishDueReels().catch(console.error), 60_000);

// Réponses automatiques : les commentaires des publications visées sont relus toutes les deux minutes.
setInterval(() => pollComments().catch(console.error), 120_000);

// Les rappels de sortie des projets ONIRIQUE CLOUD (sept jours avant et la veille), vérifiés toutes les heures.
setInterval(() => remindReleases().catch(console.error), 3600_000);
// La corbeille d'ONIRIQUE CLOUD : les titres supprimés il y a plus de 30 jours sont effacés, vérifié toutes les heures.
setInterval(() => { try { purgeTrash(); } catch (error) { console.error('Corbeille :', error.message); } }, 3600_000);

// Le rappel quotidien « poste ton TikTok » des fondateurs (ONIRIQUE CUT), à leur heure, vérifié chaque minute.
setInterval(() => { try { remindCut(); } catch (error) { console.error('Rappel CUT :', error.message); } }, 60_000);
// Le rappel d'une vidéo à envoyer sur TikTok, à l'heure de son Short ou à l'heure choisie (Mes vidéos, Cockpit).
setInterval(() => { try { remindTiktok(); } catch (error) { console.error('Rappel TikTok :', error.message); } }, 60_000);
// Les rappels du Cockpit : à 13 h si rien n'est publié, à 21 h si le minimum n'est pas fait, le lundi à 10 h pour le bilan.
setInterval(() => { try { remindCockpit(); } catch (error) { console.error('Rappel Cockpit :', error.message); } }, 60_000);
setInterval(() => { try { remindCockpitReleases(); remindContacts(); } catch (error) { console.error('Rappels de sortie et du réseau :', error.message); } }, 60_000);
// Le relevé du Cockpit (abonnés, vidéos, chiffres, radar des films) à 5 h et 17 h, heure de Paris.
setInterval(() => collectDue().catch((error) => console.error('Relevé du Cockpit :', error.message)), 60_000);
// Le pilote du Cockpit : un montage à la fois pour les jours qui viennent, les accroches notées la nuit, la journée annoncée à 9 h.
setInterval(() => workshop().catch((error) => console.error('Atelier du Cockpit :', error.message)), 60_000);
setInterval(() => listenDue().catch((error) => console.error('Écoute des films :', error.message)), 60_000);
setInterval(() => sortDue().catch((error) => console.error('Tri des fonds :', error.message)), 60_000);
setInterval(() => judgeDue().catch((error) => console.error('Juge du Cockpit :', error.message)), 60_000);
setInterval(() => { try { remindDay(); } catch (error) { console.error('Journée du Cockpit :', error.message); } }, 60_000);
setInterval(() => tiktokFollowDue().catch((error) => console.error('Publication TikTok :', error.message)), 60_000);

// Le ménage de media/ (images et démos que plus rien ne cite), une minute après le démarrage puis chaque jour.
const sweep = async () => { try { const r = await sweepMediaGently(); if (r.files) console.log(`Ménage de media/ : ${r.files} fichiers, ${Math.round(r.bytes / 1048576)} Mo libérés`); } catch (error) { console.error('Ménage de media/ :', error.message); } };
setTimeout(sweep, 60_000);
setInterval(sweep, 86400_000);

// Les nouveaux prix du lendemain des soldes (soldes.js), au démarrage puis toutes les heures.
const prixApres = () => { try { const n = appliquerPrixApres(); if (n) console.log(`Fin des soldes : ${n} prix mis à jour`); } catch (error) { console.error('Prix après les soldes :', error.message); } };
prixApres();
setInterval(prixApres, 3600_000);

// Noël (noel.js) : VOCAL MINI offert du 25 au 31 décembre, au démarrage puis toutes les 10 minutes.
const noel = () => { try { const n = offrirNoel(); if (n) console.log(`Noël : VOCAL MINI offert à ${n} compte(s)`); } catch (error) { console.error('Noël :', error.message); } };
noel();
setInterval(noel, 600_000);
// La relève (releve.js) : à l'heure dite, SLIDE FX devient public et RISER prend sa retraite.
const releve = () => { try { if (faireReleve()) console.log('Relève : SLIDE FX est public, RISER est à la retraite'); } catch (error) { console.error('Relève :', error.message); } };
releve();
setInterval(releve, 20_000).unref();

// Les webhooks Stripe déjà branchés reçoivent aussi les événements ajoutés depuis (les mensualités du paiement en plusieurs fois).
syncStripeHooks().catch((error) => console.error('Webhooks Stripe :', error.message));
