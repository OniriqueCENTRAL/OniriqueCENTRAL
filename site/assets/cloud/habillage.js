// L'application CENTRAL pose son habillage sur la page, tout en « !important » (app/main/tool-skin.css). Recopiée de même dans une couche, la
// feuille de la nouvelle interface repasse devant : entre deux règles importantes, celle qui est dans une couche l'emporte. Les variables
// n'y vont pas (la couleur d'accent choisie dans l'application doit gagner), ni l'affichage et la taille, que la page change en direct.
const ASPECT = /([{;]\s*(?:background|border|box-shadow|backdrop-filter|padding|max-width|font|letter-spacing|color|outline)[\w-]*\s*:[^;{}!]+)(?=[;}])/g;
export const enCouche = (css) => "@layer nouvelle {" + css.replace(/--[\w-]+\s*:[^;{}]*;/g, "").replace(ASPECT, "$1 !important") + "}";
