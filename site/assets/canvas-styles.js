/* Les styles du Canvas Spotify (canvas-spotify.js) : [clé, nom, description, corps du shader]. Chaque corps calcule c, la couleur,
   à partir de q (x de -0,5 à 0,5 ; y de -0,889 à 0,889, vers le bas), t (la phase en radians), m (le mouvement, 0 à 1) et uP (la
   phase, 0 à 1). Tout doit revenir à son départ quand uP passe de 1 à 0 : des sinus de k × t (k entier), un nombre entier de
   cases ou de tours par boucle. Pas de flash ni de coupe (règle de Spotify). */
export const BASE = [
  ["souffle", "Souffle", "La pochette plein écran, un zoom lent", `
  float z = 1.02 + m * .16 * (.5 - .5 * cos(t));
  c = fill(q, z, m * .012 * vec2(sin(t), sin(t * 2.) * .5));`],
  ["travelling", "Travelling", "La pochette plein écran, un glissement lent", `
  vec2 room = max((full() - vec2(1., 16. / 9.)) * .5, 0.);
  float z = 1.06;
  vec2 pan = room.x > room.y ? vec2(sin(t) * room.x * min(1., .3 + m * .6), 0.) : vec2(0., sin(t) * room.y * min(1., .3 + m * .6));
  c = fill(q, z, pan);`],
  ["fondu", "Fondu", "La pochette entière, fondue dans ses couleurs", `
  vec2 o = q - vec2(0., -.1);
  float z = 1. + m * .05 * (.5 - .5 * cos(t));
  vec3 front = square(clamp(o / z + .5, 0., 1.));
  // Hors de la pochette, son reflet flouté : la matière continue de part et d'autre, sans bord.
  vec2 far = mirrored(o + .5 + m * .03 * vec2(sin(t + o.y * 3.), cos(t + o.x * 2.)));
  vec3 around = mix(texture(uBlur, far).rgb, back(q, m), smoothstep(.45, .95, abs(o.y))) * .86;
  c = mix(around, front, smoothstep(.5, .24, abs(o.y)));`],
  ["cadre", "Cadre", "La pochette encadrée qui flotte", `
  vec3 bg = back(q, m);
  c = bg * mix(.62, .34, smoothstep(0., .9, length(q * vec2(1.2, .8))));
  vec2 o = q - vec2(0., -.1 + m * .016 * sin(t));
  float ax = m * .13 * sin(t), ay = m * .17 * cos(t);
  // La pochette est un plan incliné dans l'espace : on cherche où le regard le touche.
  vec3 nx = vec3(cos(ay), 0., sin(ay)), ny = vec3(sin(ax) * sin(ay), cos(ax), -sin(ax) * cos(ay)), nz = cross(nx, ny);
  vec3 eye = vec3(0., 0., -2.6), ray = vec3(o, 2.6);
  vec3 hit = eye + ray * (-dot(eye, nz) / dot(ray, nz));
  vec2 u = vec2(dot(hit, nx), dot(hit, ny));
  float shade = box(o - vec2(-ay * .12, .05 + ax * .1), vec2(.37), .06);
  c *= 1. - .62 * smoothstep(.15, -.06, shade);
  float d = box(u, vec2(.385), .018), e = 1.6 / uSize.x;
  vec3 front = square(u / .77 + .5);
  front += .10 * pow(max(0., 1. - abs(u.x + u.y * .6 - ay * 3.4) * 2.2), 2.);
  c = mix(c, front, smoothstep(e, -e, d));
  c += .10 * smoothstep(e * 2., 0., abs(d + e)) * step(d, 0.);`],
  ["aura", "Aura", "Seulement ses couleurs, en mouvement", `
  vec2 w = q * .62;
  w += m * .16 * vec2(sin(t + w.y * 3.4), cos(t + w.x * 3.));
  w += m * .09 * vec2(cos(t * 2. + w.y * 5. + 1.), sin(t + w.x * 4.6 + 2.));
  vec3 a = texture(uBlur, mirrored(w * rot(.5) + .5)).rgb;
  vec3 b = texture(uBlur, mirrored(w * rot(-.9 + .35 * m * sin(t)) * 1.35 + vec2(.2, .75))).rgb;
  c = mix(a, b, .5 + .5 * sin(q.y * 1.9 + q.x * 1.1 + t));
  float l = dot(c, vec3(.299, .587, .114));
  c = clamp(mix(vec3(l), c, 1.3), 0., 1.);
  c *= mix(1., .5, smoothstep(.3, 1.05, length(q * vec2(.9, .95))));`],
  ["reflet", "Reflet", "La pochette posée sur l’eau", `
  float side = .8, line = .2;
  vec2 top = vec2(0., line - side * .5);
  vec3 bg = back(q, m * .6);
  c = bg * .34;
  float e = 1.6 / uSize.x, d = box(q - top, vec2(side * .5), .006);
  if (q.y <= line) c = mix(c, square((q - top) / side + .5), smoothstep(e, -e, d));
  else {
    float deep = q.y - line;
    vec2 r = vec2(q.x, line - deep * 1.06);
    float amp = m * (.004 + deep * .045);
    r.x += amp * (sin(deep * 46. - t * 2.) + .5 * sin(deep * 91. + q.x * 9. - t * 3.));
    r.y += amp * .7 * sin(deep * 60. + q.x * 6. - t * 2.);
    vec3 w = square((r - top) / side + .5);
    float in_ = smoothstep(e * 3., -e * 3., box(r - top, vec2(side * .5), .006));
    c = mix(bg * .26, w * .72 + bg * .05, in_ * exp(-deep * 3.1));
    c += bg * .10 * exp(-deep * 60.);
  }`],
  ["verre", "Verre cannelé", "La pochette derrière un verre strié", `
  float ribs = 15., f = fract(q.x * ribs) - .5;
  float bend = f * (.085 + .05 * m) + f * f * f * .16;
  vec2 pan = m * vec2(.10 * sin(t), .03 * sin(t + 1.2));
  vec2 o = vec2(q.x - f / ribs + bend, q.y);
  float s = .012;
  c = (fill(o, 1.12, pan) * 2. + fill(o + vec2(0., s), 1.12, pan) + fill(o - vec2(0., s), 1.12, pan)) * .25;
  c *= .86 + .2 * smoothstep(-.5, .5, f);
  c += .07 * exp(-pow((f - .36) * 11., 2.)) - .10 * exp(-pow((f + .46) * 15., 2.));`],
  ["vinyle", "Vinyle", "Un disque qui tourne, la pochette au centre", `
  vec3 bg = back(q, m);
  c = bg * mix(.5, .2, smoothstep(0., .95, length(q)));
  vec2 o = q - vec2(0., -.1);
  float r = length(o), R = .445, e = 1.6 / uSize.x;
  c *= 1. - .6 * smoothstep(.1, -.05, length(o - vec2(0., .035)) - R);
  float a = atan(o.y, o.x);
  float groove = .5 + .5 * sin(r * 780.);
  float gap = smoothstep(.004, .0, abs(r - .30)) + smoothstep(.003, .0, abs(r - .375));
  vec3 disc = vec3(.022 + .012 * groove);
  float shine = pow(abs(cos(a - .9)), 18.) + .55 * pow(abs(cos(a - 2.35)), 30.);
  disc += shine * (.19 + .08 * groove) * mix(vec3(1.), bg * 1.6, .55) * smoothstep(.17, .25, r);
  disc *= 1. - .45 * gap;
  vec2 u = o * rot(-TAU * uP * uTurns);
  float label = .17;
  vec3 front = square(u / (label * 2.) + .5);
  disc = mix(disc, front, smoothstep(e, -e, r - label));
  disc = mix(disc, vec3(.0), smoothstep(e, -e, abs(r - label) - .0022) * .6);
  disc = mix(disc, bg * .12, smoothstep(e, -e, r - .011));
  c = mix(c, disc, smoothstep(e, -e, r - R));`],
  ["lumiere", "Lumière", "Une lumière douce passe sur la pochette", `
  vec3 base = fill(q, 1.03 + m * .03 * (.5 - .5 * cos(t)), vec2(0.));
  vec2 l = vec2(.34 * sin(t), -.18 + .42 * cos(t)) * (.35 + .65 * m);
  float spot = exp(-dot((q - l) * vec2(1.25, .95), (q - l) * vec2(1.25, .95)) * 3.4);
  vec2 w = q * rot(.5);
  float beam = smoothstep(.55, 0., abs(w.x - .42 * m * sin(t)));
  c = base * (.30 + .72 * spot + .30 * beam);
  c += vec3(1., .86, .68) * (.055 * spot + .035 * beam * beam);`],
];

/** Les autres styles, derrière « En voir plus », rangés par famille. */
export const FAMILIES = [
  ["Plein écran", [
    ["derive", "Dérive", "La pochette tourne doucement autour d’elle-même", `
  q *= rot(m * .03 * sin(t));
  c = fill(q, 1.16, m * .045 * vec2(cos(t), sin(t)));`],
    ["bascule", "Bascule", "Un balancement lent, comme un mobile", `
  c = fill(q * rot(m * .075 * sin(t)), 1.2 + m * .03 * cos(t * 2.), vec2(0.));`],
    ["infini", "Infini", "La pochette dans la pochette, sans fin", `
  for (float k = -1.; k < 5.; k++) {
    float z = pow(3., uP - k) * .66, e = 1.6 / uSize.x;
    float d = box(q, vec2(z * .5), 0.);
    if (d < e) { vec3 s = square(q / z + .5); c = k < 0. ? s : mix(c, s, smoothstep(e, -e, d)); }
    else if (k >= 0.) c *= 1. - .35 * exp(-max(d, 0.) * 9. / z);
  }`],
    ["miseaupoint", "Mise au point", "Du flou à la netteté, comme un objectif", `
  c = soft(q, 1.06 + .03 * m * cos(t), vec2(0.), (.004 + .05 * m) * pow(.5 - .5 * cos(t), 1.5));`],
    ["relief", "Relief", "La pochette prend de la profondeur", `
  float d = lum(blurAt(q, 1.12, vec2(0.))) - .45;
  c = fill(q + d * m * .075 * vec2(cos(t), .7 * sin(t)), 1.12, vec2(0.));`],
    ["miroir", "Miroir", "Une symétrie parfaite qui respire", `
  vec2 o = vec2(abs(q.x), q.y);
  c = fill(o, 1.06, vec2(m * .13 * sin(t) - .12, .02 * m * cos(t)));
  c *= 1. - .25 * exp(-abs(q.x) * 70.);`],
    ["double", "Double exposition", "Deux plans de la pochette superposés", `
  vec3 a = fill(q, 1.1, m * .05 * vec2(sin(t), cos(t))), b = fill(vec2(-q.x, q.y), 1.75, m * .09 * vec2(cos(t + 1.), sin(t)));
  c = 1. - (1. - a * .78) * (1. - b * .42);
  c = mix(c, c * c * (3. - 2. * c), .45);`],
    ["triptyque", "Triptyque", "Trois bandes qui glissent à leur rythme", `
  float i = floor((q.y / 1.7778 + .5) * 3.), f = fract((q.y / 1.7778 + .5) * 3.);
  vec2 room = max((full() * 1.12 - vec2(1.)) * .5, 0.);
  c = fill(q, 1.12, vec2(sin(t + i * 2.1) * min(room.x, .34) * m, 0.));
  c *= smoothstep(0., .012, f) * smoothstep(1., .988, f) * (.94 + .06 * cos(i * 2.));`],
    ["balayage", "Balayage", "La couleur passe sur une pochette éteinte", `
  vec3 a = fill(q, 1.04 + .02 * m * cos(t), vec2(0.));
  float x = q.x * .9 + q.y * .35, k = smoothstep(.62, .05, abs(x - .5 * sin(t)));
  c = mix(vec3(lum(a)) * .34, a * 1.05, k);`],
  ]],
  ["Lumière", [
    ["projecteur", "Projecteur", "Un faisceau descend et balaie la pochette", `
  vec3 a = fill(q, 1.04, vec2(0.));
  vec2 o = q - vec2(0., -1.15);
  float w = atan(o.x, o.y) - m * .42 * sin(t), beam = smoothstep(.34, .0, abs(w)) * smoothstep(2.6, .4, length(o));
  float haze = .6 + .4 * fbm(o * 2.2 + .6 * vec2(cos(t), sin(t)));
  c = a * (.16 + 1.15 * beam) + vec3(1., .93, .84) * beam * beam * .10 * haze;`],
    ["persiennes", "Persiennes", "Le soleil à travers un store", `
  vec3 a = fill(q, 1.04, vec2(0.));
  vec2 w = q * rot(-.32);
  float slat = smoothstep(-.25, .35, sin(w.y * 34. + m * 1.6 * sin(t)));
  float win = smoothstep(.62, .25, abs(w.x - .12 * m * sin(t))) * smoothstep(1., .45, abs(w.y));
  c = a * (.34 + .85 * slat * win) + vec3(1., .72, .42) * slat * win * .05;`],
    ["feuillage", "Feuillage", "L’ombre d’un arbre sur la pochette", `
  vec3 a = fill(q, 1.04, vec2(0.));
  vec2 w = q * 2.1 + m * .22 * vec2(sin(t), cos(t) * .6);
  float n = fbm(w + .35 * vec2(fbm(w * 1.7 + 3.), fbm(w * 1.7 + 8. + .25 * m * vec2(cos(t), sin(t)))));
  float s = smoothstep(.40, .58, n);
  c = a * (.40 + .72 * s) + vec3(1., .88, .62) * s * .035;`],
    ["fuite", "Fuite de lumière", "Une lueur chaude sur les bords, comme en argentique", `
  vec3 a = fill(q, 1.04 + .02 * m * cos(t), vec2(0.));
  float l = exp(-length((q - vec2(.62, -.25 + .5 * m * sin(t))) * vec2(1.5, .75)) * 2.6), r = exp(-length((q - vec2(-.66, .3 + .4 * m * cos(t))) * vec2(1.6, .7)) * 3.1);
  vec3 glow = vec3(1., .42, .14) * l * .85 + vec3(1., .2, .32) * r * .55;
  c = 1. - (1. - a * .92) * (1. - glow);`],
    ["bougie", "Bougie", "Une lueur chaude qui vacille à peine", `
  vec3 a = fill(q, 1.04, vec2(0.));
  float f = 1. + m * (.045 * sin(t * 5.) + .03 * sin(t * 8. + 1.) + .02 * sin(t * 13. + 2.));
  vec2 o = q - vec2(.02 * sin(t * 3.) * m, .28);
  float k = exp(-dot(o, o) * 2.2 / f) * f;
  c = a * (.14 + 1.05 * k) * mix(vec3(1.), vec3(1.12, .9, .66), .75);`],
    ["caustiques", "Caustiques", "La lumière de l’eau sur la pochette", `
  vec3 a = fill(q + m * .006 * vec2(sin(q.y * 9. + t), cos(q.x * 9. + t)), 1.05, vec2(0.));
  vec2 w = q * 3.2, v = .55 * vec2(cos(t), sin(t));
  float n = 1. - abs(2. * fbm(w + v + fbm(w * 1.2 - v)) - 1.);
  c = a * .72 + (a * .5 + vec3(.5, .8, .9) * .25) * pow(n, 7.) * (.35 + .65 * m);`],
    ["aurore", "Aurore", "Des voiles de lumière à ses couleurs", `
  vec3 mean = meanColor();
  vec3 sky = mix(vec3(.012, .014, .03), mean * .16, smoothstep(-.9, .9, q.y));
  for (float i = 0.; i < 3.; i++) {
    float y = -.42 + i * .22 + .13 * sin(q.x * 2.6 + t + i * 1.9) + .07 * sin(q.x * 6. - t + i);
    float d = q.y - y, v = fbm(vec2(q.x * 5. + i * 7., 0.) + .5 * vec2(cos(t + i), sin(t + i)));
    vec3 k = texture(uBlur, vec2(.2 + .3 * i, .5 + .25 * sin(t + i))).rgb;
    k = k / max(.2, max(k.r, max(k.g, k.b)));
    sky += k * exp(-abs(d) * (d < 0. ? 3.4 : 13.)) * (.15 + .7 * v) * (.35 + .3 * m);
  }
  vec2 o = q - vec2(0., .28);
  float e = 1.6 / uSize.x, b = box(o, vec2(.33), .012);
  c = mix(sky, square(o / .66 + .5), smoothstep(e, -e, b));`],
  ]],
  ["Objets", [
    ["cd", "CD", "Un disque irisé imprimé de la pochette", `
  vec3 bg = back(q, m);
  c = bg * mix(.5, .2, smoothstep(0., .95, length(q)));
  vec2 o = q - vec2(0., -.1);
  float r = length(o), R = .445, e = 1.6 / uSize.x, a = atan(o.y, o.x);
  c *= 1. - .55 * smoothstep(.1, -.05, length(o - vec2(0., .035)) - R);
  vec2 u = o * rot(-TAU * uP * uTurns);
  vec3 disc = square(u / (R * 2.) + .5) * .86;
  float s = pow(abs(cos(a - .8)), 8.) + .7 * pow(abs(cos(a - 2.3)), 12.);
  vec3 rainbow = .5 + .5 * cos(TAU * (r * 2.6 + vec3(0., .33, .67)) + a * 2.);
  disc += s * rainbow * .20 + s * .07;
  disc = mix(disc, vec3(.75), smoothstep(e, -e, r - .075) * .75);
  disc = mix(disc, vec3(.55), smoothstep(e * 1.5, 0., abs(r - .075)) * .6);
  disc = mix(disc, bg * .22, smoothstep(e, -e, r - .03));
  disc += smoothstep(.006, 0., abs(r - R + .004)) * .18;
  c = mix(c, disc, smoothstep(e, -e, r - R));`],
    ["polaroid", "Polaroid", "Une photo suspendue qui se balance", `
  vec3 bg = back(q, m);
  c = bg * mix(.6, .32, smoothstep(0., .95, length(q)));
  vec2 o = (q - vec2(0., -1.5)) * rot(-m * .05 * sin(t)) + vec2(0., -1.5) + vec2(0., .14);
  float e = 1.6 / uSize.x, d = box(o, vec2(.39, .455), .012);
  c *= 1. - .55 * smoothstep(.09, -.05, box(o - vec2(.0, .035), vec2(.38, .445), .03));
  vec3 card = vec3(.93, .915, .88) * (.97 + .03 * fbm(o * 40.));
  vec2 w = o - vec2(0., -.05);
  float b = box(w, vec2(.345), .004);
  card = mix(card, square(w / .69 + .5) * .97 + .015, smoothstep(e, -e, b));
  card *= 1. - .16 * smoothstep(e * 3., 0., abs(b)) * step(0., b);
  c = mix(c, card, smoothstep(e, -e, d));`],
    ["cube", "Cube", "Un cube qui tourne, la pochette sur chaque face", `
  vec3 bg = back(q, m);
  c = bg * mix(.5, .22, smoothstep(0., .95, length(q)));
  c *= 1. - .6 * exp(-dot((q - vec2(0., .42)) * vec2(2., 7.), (q - vec2(0., .42)) * vec2(2., 7.)));
  float a = uP * TAU * .25, ti = .34, ca = cos(a), sa = sin(a), ct = cos(ti), st = sin(ti);
  vec3 ro = vec3(0., 0., -3.2), rd = normalize(vec3(q - vec2(0., -.08), 2.45));
  ro.yz = mat2(ct, -st, st, ct) * ro.yz; rd.yz = mat2(ct, -st, st, ct) * rd.yz;
  ro.xz = mat2(ca, -sa, sa, ca) * ro.xz; rd.xz = mat2(ca, -sa, sa, ca) * rd.xz;
  vec3 iv = 1. / rd, n0 = -ro * iv, k = abs(iv) * .42, t1 = n0 - k, t2 = n0 + k;
  float tn = max(max(t1.x, t1.y), t1.z), tf = min(min(t2.x, t2.y), t2.z);
  if (tn < tf && tn > 0.) {
    vec3 h = ro + rd * tn, nr = -sign(rd) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz);
    // Le dessus reste uni : seules les quatre faces, identiques, se suivent à chaque quart de tour.
    vec3 face = abs(nr.y) > .5 ? meanColor() * .6 : square(vec2(nr.x * h.z - nr.z * h.x, h.y) / .84 + .5);
    vec3 world = nr; world.xz = mat2(ca, sa, -sa, ca) * world.xz; world.yz = mat2(ct, st, -st, ct) * world.yz;
    c = face * (.42 + .78 * max(0., dot(world, normalize(vec3(-.45, -.55, -.75)))));
  }`],
    ["eclipse", "Éclipse", "La pochette en astre, sa couronne de lumière", `
  vec3 mean = meanColor();
  vec2 o = q - vec2(0., -.1);
  float r = length(o), R = .33, a = atan(o.y, o.x), e = 1.6 / uSize.x;
  vec3 tint = mix(vec3(1., .95, .9), mean / max(.12, max(mean.r, max(mean.g, mean.b))), .6);
  float rays = fbm(vec2(cos(a), sin(a)) * 2.4 + .45 * vec2(cos(t), sin(t)) + r);
  float d = max(r - R, 0.);
  c = mean * .06 + tint * (exp(-d * 22.) * .75 + exp(-d * 5.) * (.1 + .55 * rays) * (.5 + .4 * m));
  vec3 inside = square(o / (R * 2.06) * rot(m * .05 * sin(t)) + .5) * mix(1., .55, smoothstep(R * .5, R, r));
  c = mix(c, inside, smoothstep(e, -e, r - R));`],
    ["hublot", "Hublot", "La pochette dans un cercle, son anneau tourne", `
  vec3 bg = back(q, m);
  c = bg * mix(.55, .25, smoothstep(0., .95, length(q)));
  vec2 o = q - vec2(0., -.1);
  float r = length(o), R = .4, e = 1.6 / uSize.x, a = atan(o.y, o.x);
  c *= 1. - .5 * smoothstep(.12, -.05, length(o - vec2(0., .03)) - R);
  c = mix(c, square(o / (R * 2.) / (1.02 + m * .1 * (.5 - .5 * cos(t))) + .5), smoothstep(e, -e, r - R));
  float ring = smoothstep(e * 1.6, 0., abs(r - R - .028) - .0012);
  c += ring * (.14 + .8 * pow(.5 + .5 * cos(a - t), 6.));`],
    ["affiche", "Affiche", "Une affiche au mur, la lumière d’une fenêtre", `
  vec3 mean = meanColor();
  vec3 wall = mix(vec3(.36), mean, .35) * (.62 + .10 * fbm(q * 9.) + .05 * fbm(q * 40.));
  vec2 o = q - vec2(0., -.1);
  float e = 1.6 / uSize.x, d = box(o, vec2(.37), .003);
  wall *= 1. - .4 * smoothstep(.05, -.02, box(o - vec2(.018, .024), vec2(.37), .02));
  c = mix(wall, square(o / .74 + .5) * .95, smoothstep(e, -e, d));
  vec2 w = (q - vec2(.16 * m * sin(t), .05 * m * cos(t))) * mat2(1., .0, -.42, 1.);
  vec2 pane = abs(w - vec2(0., -.05));
  float sun = smoothstep(.06, -.06, box(w - vec2(0., -.05), vec2(.34, .52), .02)) * smoothstep(.012, .035, pane.x) * smoothstep(.012, .035, abs(pane.y - .0));
  c *= .40 + .85 * sun;
  c += vec3(1., .82, .55) * sun * .03;`],
    ["neon", "Néon", "Un cadre de lumière autour de la pochette", `
  vec3 mean = meanColor(), tint = mean / max(.1, max(mean.r, max(mean.g, mean.b)));
  tint = clamp(mix(vec3(lum(tint)), tint, 1.9), 0., 1.2);
  vec2 o = q - vec2(0., -.1);
  float e = 1.6 / uSize.x, d = box(o, vec2(.36), .02), on = .82 + .18 * m * sin(t);
  c = back(q, m) * .14 + tint * exp(-max(d - .03, 0.) * 5.5) * .22 * on;
  c = mix(c, square(o / .72 + .5), smoothstep(e, -e, d));
  float l = abs(d - .035);
  c += tint * exp(-l * 60.) * .55 * on + mix(tint, vec3(1.), .75) * smoothstep(.0055, .0015, l) * on;`],
    ["echo", "Écho", "La pochette se répète dans la profondeur", `
  c = back(q, m) * .2;
  float e = 1.6 / uSize.x;
  for (float i = 6.; i >= 0.; i--) {
    float s = .31 + i * .085;
    vec2 o = q - vec2(0., -.1) - m * .03 * i / 6. * vec2(sin(t - i * .5), cos(t - i * .5));
    float d = box(o, vec2(s), .012);
    c *= 1. - .35 * smoothstep(.05, 0., max(d, 0.)) * step(0., d);
    c = mix(c, square(o / (s * 2.) + .5) * (i < .5 ? 1. : .62 - .075 * i), smoothstep(e, -e, d));
  }`],
    ["mur", "Mur", "Un mur de pochettes qui défile en biais", `
  vec2 o = q * rot(-.2) / .42;
  float col = floor(o.x + .5), dir = mod(col, 2.) < .5 ? 1. : -1.;
  o.y += dir * uP + col * .37;
  vec2 f = fract(vec2(o.x + .5, o.y)) - .5;
  float e = 4. / uSize.x, d = box(f, vec2(.465), .03);
  c = mix(vec3(.015), square(f / .93 + .5), smoothstep(e, -e, d));
  c *= mix(1., .28, smoothstep(.2, 1., length(q * vec2(1.1, .85))));`],
    ["defile", "Défilé", "Une pellicule de pochettes qui monte", `
  vec3 bg = back(q, m);
  c = bg * .28;
  float y = (q.y + uP * .92) / .92, e = 1.6 / uSize.x;
  vec2 o = vec2(q.x, (fract(y) - .5) * .92);
  float d = box(o, vec2(.41), .016);
  c = mix(c, square(o / .82 + .5), smoothstep(e, -e, d));
  c *= mix(1., .35, smoothstep(.25, .9, abs(q.y + .1)));`],
  ]],
  ["Atmosphère", [
    ["brume", "Brume", "Un voile de brouillard traverse la pochette", `
  vec3 a = fill(q, 1.05, vec2(0.));
  float n = fbm(q * vec2(1.6, 2.4) + m * .55 * vec2(cos(t), sin(t) * .4) + .6 * fbm(q * 2. - .4 * vec2(sin(t), cos(t))));
  float k = smoothstep(.32, .85, n) * mix(.35, .95, smoothstep(-.6, .8, q.y));
  c = mix(a, mix(vec3(.72), meanColor() + .25, .5), k * .8);`],
    ["fumee", "Fumée", "Des volutes lentes dans le noir", `
  vec3 a = fill(q, 1.05, vec2(0.));
  vec2 w = q * 1.8 + vec2(0., .2), v = .5 * m * vec2(cos(t), sin(t));
  float f1 = fbm(w + v), n = fbm(w + 1.6 * vec2(f1, fbm(w + 4.2 - v)));
  float k = smoothstep(.42, .78, n);
  c = a * mix(.5, .85, k) + vec3(.62, .62, .66) * k * k * .30;`],
    ["pluie", "Pluie", "Des gouttes glissent sur une vitre", `
  vec2 off = vec2(0.);
  float wet = 0.;
  for (float i = 0.; i < 2.; i++) {
    vec2 g = q * (8. + i * 5.) + i * 3.7, id, f; // gouttes posées
    id = floor(g); f = fract(g) - .5;
    vec2 h = vec2(hash(id + i), hash(id + 31. + i));
    float l = fract(uP + h.x), r = .26 * h.y * smoothstep(0., .15, l) * smoothstep(1., .75, l);
    vec2 d = f - (h - .5) * .5;
    if (length(d) < r) { off += d / max(r, .01) * .022; wet = 1.; }
  }
  vec2 g = vec2(q.x * 7., q.y * 1.35); // gouttes qui coulent
  float col = floor(g.x), hc = hash(vec2(col, 7.)), y = g.y - uP * 3. + hc * 3.;
  vec2 id = vec2(col, mod(floor(y), 3.)), h = vec2(hash(id + 3.), hash(id + 17.));
  vec2 f = vec2(fract(g.x) - .5 - (h.x - .5) * .5 - .06 * sin(g.y * 5.), fract(y) - .75);
  vec2 d = vec2(f.x / 7., f.y / 1.35);
  float r = .012 + .010 * h.y;
  if (h.x > .35 || hc > .5) {
    if (length(d) < r) { off += d / r * .028; wet = 1.; }
    float trail = smoothstep(r * .7, 0., abs(d.x)) * step(d.y, 0.) * smoothstep(-.42, 0., d.y);
    wet = max(wet, trail * .85); off.x += d.x * trail * .5;
  }
  vec3 blur = soft(q, 1.1, vec2(0.), .022) * .74, sharp = fill(q - off * 2.2, 1.1, vec2(0.));
  c = mix(blur, sharp, wet) + wet * .02;`],
    ["buee", "Buée", "Une vitre embuée qui se dégage", `
  float n = fbm(q * 2.3 + .4 * m * vec2(cos(t), sin(t)));
  float clear = smoothstep(.62, .18, length(q - vec2(.1 * m * sin(t), -.1 + .06 * m * cos(t))) + (n - .5) * .5);
  vec3 fog = soft(q, 1.06, vec2(0.), .03) * .72 + .11;
  c = mix(fog, fill(q, 1.06, vec2(0.)), clear);`],
    ["neige", "Neige", "Quelques flocons, doucement", `
  c = fill(q, 1.05 + .02 * m * cos(t), vec2(0.)) * .8;
  for (float i = 0.; i < 4.; i++) {
    float S = 5. + i * 2.6, N = 8. + i; // un nombre entier de cases par boucle : la chute se referme
    vec2 g = vec2(q.x * S + .25 * sin(t + i * 2. + q.y * 3.), q.y * S - uP * N);
    vec2 id = vec2(floor(g.x), mod(floor(g.y), N)), h = vec2(hash(id + i * 9.), hash(id + 41. + i));
    float r = (.05 + .07 * h.x) * (.5 + .5 * h.y);
    c += smoothstep(r, r * .15, length(fract(g) - .5 - (h - .5) * .55)) * (.75 - .13 * i) * step(.35, h.y);
  }`],
    ["poussiere", "Poussière", "Des grains de lumière en suspension", `
  c = fill(q, 1.05 + .02 * m * cos(t), vec2(0.)) * .72;
  float k = motes(q, 4., vec2(.5, -.7), .10, 1.) + .7 * motes(q + 3.3, 8., vec2(-.5, -.6), .13, 1.);
  c += vec3(1., .93, .8) * k * (.45 + .5 * m);`],
    ["braises", "Braises", "Des étincelles montent devant la pochette", `
  c = fill(q, 1.05, vec2(0.)) * mix(.75, .5, smoothstep(-.5, .9, q.y));
  float k = motes(q, 4., vec2(.35, -2.2), .07, 1.) + motes(q + 7.7, 7., vec2(-.3, -2.4), .09, 1.);
  c += vec3(1., .42, .1) * k * 1.1 + vec3(1., .3, .08) * exp(-(.9 - q.y) * 3.) * .16 * (.8 + .2 * sin(t));`],
    ["bokeh", "Bokeh", "De grands ronds de lumière à ses couleurs", `
  c = back(q, m) * .42;
  for (float i = 0.; i < 3.; i++) {
    float S = 2. + i * 1.1;
    vec2 g = q * S + i * 5.3, b = floor(g), f = fract(g);
    for (float y = -1.; y <= 1.; y++) for (float x = -1.; x <= 1.; x++) {
      vec2 id = b + vec2(x, y), h = vec2(hash(id + i), hash(id + 57. + i));
      float l = fract(uP + h.x), life = sin(l * 3.14159);
      vec2 p2 = vec2(x, y) + .5 + (h - .5) * .7 + m * vec2(.5 * sin(t + h.y * 6.), .6 * (.5 - l)) - f;
      float r = .20 + .22 * h.y, d = length(p2) - r;
      vec3 k = texture(uBlur, mirrored((id + .5 - i * 5.3) / S * .5 + .5)).rgb * 1.5 + .05;
      c += k * life * life * (smoothstep(.02, -.02, d) * .13 + smoothstep(.03, 0., abs(d)) * .07);
    }
  }`],
    ["etoiles", "Étoiles", "La pochette dans un ciel qui scintille", `
  vec3 mean = meanColor();
  c = mix(vec3(.01, .012, .025), mean * .14, smoothstep(-.9, .9, q.y)) + mean * .10 * fbm(q * 2.4 + .2 * vec2(cos(t), sin(t)));
  for (float i = 0.; i < 3.; i++) {
    vec2 g = q * (14. + i * 13.), id = floor(g), h = vec2(hash(id + i), hash(id + 71. + i));
    float d = length(fract(g) - .5 - (h - .5) * .7);
    c += smoothstep(.09, 0., d) * step(.55, h.x) * (.35 + .55 * sin(t * (1. + floor(h.y * 3.)) + h.x * 40.) * m + .2) * (.9 - .2 * i);
  }
  vec2 o = q - vec2(0., -.1);
  float e = 1.6 / uSize.x, d = box(o, vec2(.34), .012);
  c *= 1. - .5 * smoothstep(.12, 0., d);
  c = mix(c, square(o / .68 / (1. + .03 * m * cos(t)) + .5), smoothstep(e, -e, d));`],
  ]],
  ["Matière", [
    ["vagues", "Vagues", "La pochette ondule comme un tissu", `
  float w = sin(q.y * 5.5 + t) + .5 * sin(q.y * 9. - t + q.x * 2.);
  c = fill(q + m * .022 * vec2(w, .5 * sin(q.x * 6. + t)), 1.12, vec2(0.));
  c *= 1. + m * .09 * cos(q.y * 5.5 + t + q.x);`],
    ["ondes", "Ondes", "Des cercles dans l’eau, depuis le centre", `
  vec2 o = q - vec2(0., -.1);
  float r = length(o), w = sin(r * 30. - t * 2.) * exp(-r * 1.7);
  c = fill(q + o / max(r, .02) * w * .02 * m, 1.1, vec2(0.));
  c += w * .07 * m;`],
    ["liquide", "Liquide", "Ses couleurs coulent lentement", `
  vec2 u = q;
  for (float i = 1.; i < 4.; i++) u += m * .085 / i * vec2(sin(u.y * 3.2 * i + t + i), cos(u.x * 3.2 * i - t + i * 2.));
  c = fill(u, 1.28, vec2(0.));`],
    ["mirage", "Mirage", "L’air chaud fait trembler le bas de l’image", `
  float k = smoothstep(-.35, .9, q.y);
  float w = sin(q.y * 70. - t * 3. + 2. * sin(q.x * 8. + t)) + .6 * sin(q.y * 41. - t * 2. + q.x * 12.);
  c = fill(q + vec2(w * .0065 * m * k, w * .004 * m * k), 1.06, vec2(0.));`],
    ["lamelles", "Lamelles", "Des lames verticales qui montent et descendent", `
  float N = 9., i = floor(q.x * N), f = fract(q.x * N);
  c = fill(q, 1.16, vec2(0., m * .11 * sin(t + i * .75)));
  c *= .9 + .1 * smoothstep(0., .12, f) - .22 * smoothstep(.9, 1., f);`],
    ["mosaique", "Mosaïque", "Des carreaux qui respirent en vague", `
  float N = 7.; vec2 g = q * N, id = floor(g), f = fract(g) - .5;
  float s = 1. - .22 * m * (.5 + .5 * sin(t - length(id + .5) * .75));
  float e = 12. / uSize.x, d = box(f / s, vec2(.485), .03);
  c = mix(vec3(.012), fill((id + .5 + f / s * .99) / N, 1.04, vec2(0.)), smoothstep(e, -e, d));`],
    ["bulle", "Bulle", "Une bille de verre se promène sur la pochette", `
  vec2 o = q - m * vec2(.2 * sin(t), .34 * sin(t * 2.) * .5 + .1 * cos(t));
  float r = length(o), R = .27, e = 1.6 / uSize.x;
  c = soft(q, 1.06, vec2(0.), .006) * .74;
  c *= 1. - .45 * smoothstep(.12, 0., length(o - vec2(.02, .05)) - R + .02);
  if (r < R + e) {
    float z = sqrt(max(0., 1. - r * r / (R * R)));
    vec3 g = fill(q - o * (1.35 - 1.1 * z), 1.06, vec2(0.));
    g = g * (.82 + .25 * z) + pow(1. - z, 4.) * .22 + pow(max(0., dot(normalize(vec3(o / R, z)), normalize(vec3(-.5, -.6, .65)))), 40.) * .6;
    c = mix(c, g, smoothstep(e, -e, r - R));
  }`],
    ["kaleido", "Kaléidoscope", "Une rosace lente, taillée dans la pochette", `
  vec2 o = q - vec2(0., -.1);
  float a = atan(o.y, o.x), n = TAU / 10.;
  a = abs(mod(a + .12 * m * sin(t), n) - n * .5);
  vec2 u = length(o) * vec2(cos(a), sin(a));
  c = square(mirrored(u * .8 + .5 + m * .16 * vec2(sin(t), cos(t))));
  c *= mix(1., .55, smoothstep(.35, 1., length(o)));`],
    ["pixels", "Pixels", "Des carrés se forment et se défont", `
  float N = 22.; vec2 id = floor(q * N), mid = (id + .5) / N;
  float k = smoothstep(.15, .6, m * sin(t + hash(id) * 2.2 + fbm(mid * 2.5) * 9.));
  c = mix(fill(q, 1.04, vec2(0.)), fill(mid, 1.04, vec2(0.)), k);`],
    ["soie", "Soie", "Un drapé brillant par-dessus la pochette", `
  vec2 w = q * rot(.5);
  float n = sin(w.x * 7. + 2.4 * sin(w.y * 2.1 + t) + 1.2 * fbm(q * 2. + .3 * vec2(cos(t), sin(t))) * 3.);
  c = fill(q + m * .02 * n * vec2(.9, .4), 1.1, vec2(0.));
  c *= .72 + .38 * n * n * sign(n) * m + .12;
  c += pow(max(n, 0.), 10.) * .10 * m;`],
  ]],
  ["Pellicule", [
    ["argentique", "Argentique", "Un vieux film : grain, tremblement, rayures", `
  float n = floor(uP * 12. * 8.), j = hash(vec2(n, 3.));
  vec2 shake = m * .0035 * (vec2(hash(vec2(n, 1.)), hash(vec2(n, 2.))) - .5);
  vec3 a = fill(q + shake, 1.04, vec2(0.));
  c = mix(vec3(lum(a)), a, .55) * vec3(1.05, .98, .84) + .02;
  c *= mix(1.04, .45, smoothstep(.25, 1.02, length(q * vec2(1.15, .95))));
  float line = step(.86, j) * smoothstep(.0016, 0., abs(q.x - (hash(vec2(n, 5.)) - .5)));
  c += line * .12;
  c += (hash(floor((q + n * .37) * 420.)) - .5) * .06;`],
    ["noirblanc", "Noir et blanc", "Contrasté, un zoom lent, rien d’autre", `
  float l = lum(fill(q, 1.03 + m * .12 * (.5 - .5 * cos(t)), vec2(0.)));
  c = vec3(smoothstep(.02, .92, l));
  c *= mix(1.04, .5, smoothstep(.3, 1.05, length(q * vec2(1.1, .95))));`],
    ["duotone", "Duotone", "Deux encres tirées de la pochette", `
  vec3 mean = meanColor(), ink = clamp(mix(vec3(lum(mean)), mean, 2.4) / max(.12, max(mean.r, max(mean.g, mean.b))), 0., 1.);
  float l = smoothstep(.02, .95, lum(fill(q, 1.04 + m * .08 * (.5 - .5 * cos(t)), m * .02 * vec2(sin(t), 0.))));
  c = mix(ink * .07, mix(ink, vec3(1.), l * l * .55), l);`],
    ["trame", "Trame", "Imprimée en points, comme une affiche", `
  vec3 mean = meanColor(), ink = clamp(mix(vec3(lum(mean)), mean, 1.6), 0., 1.) * .35;
  vec2 g = q * rot(.5) * 62., id = floor(g) + .5;
  float l = lum(fill(id / 62. * rot(-.5), 1.06 + m * .07 * cos(t), m * .02 * vec2(sin(t), cos(t))));
  float e = 62. * 1.4 / uSize.x;
  c = mix(vec3(.91, .89, .85), ink, smoothstep(e, -e, length(fract(g) - .5) - .70 * sqrt(1. - l)));`],
    ["vhs", "VHS", "Une cassette usée, sans en faire trop", `
  float y = q.y / 1.7778 + .5, tr = fract(y - uP), band = exp(-tr * tr * 900.);
  float jit = (hash(vec2(floor(y * 240.), floor(uP * 96.))) - .5) * .0022 * m + band * .016 * m * sin(y * 90.);
  vec2 o = q + vec2(jit, 0.);
  float s = .0035 + .003 * m * (.5 + .5 * sin(t));
  c = vec3(fill(o + vec2(s, 0.), 1.04, vec2(0.)).r, fill(o, 1.04, vec2(0.)).g, fill(o - vec2(s, 0.), 1.04, vec2(0.)).b);
  c = mix(vec3(lum(c)), c, .86) * .94 + vec3(.018, .016, .03);
  c *= .95 + .05 * sin(y * 1500.);
  c += band * .06;`],
    ["aberration", "Aberration", "Les couleurs se séparent et se rejoignent", `
  float s = m * .022 * (.5 - .5 * cos(t)) + .002;
  vec2 d = q * (.35 + dot(q, q));
  c = vec3(fill(q + d * s, 1.06, vec2(0.)).r, fill(q, 1.06, vec2(0.)).g, fill(q - d * s, 1.06, vec2(0.)).b);`],
    ["esquisse", "Esquisse", "Ses contours se dessinent puis s’effacent", `
  float z = 1.05, h = .0045, l[4];
  l[0] = lum(fill(q + vec2(h, 0.), z, vec2(0.))); l[1] = lum(fill(q - vec2(h, 0.), z, vec2(0.)));
  l[2] = lum(fill(q + vec2(0., h), z, vec2(0.))); l[3] = lum(fill(q - vec2(0., h), z, vec2(0.)));
  float g = smoothstep(.05, .32, length(vec2(l[0] - l[1], l[2] - l[3])));
  vec3 a = fill(q, z, vec2(0.)), mean = meanColor();
  c = mix(mean * .10 + g * mix(vec3(.95), mean + .35, .35), a, .12 + .75 * smoothstep(.25, .85, .5 - .5 * cos(t + q.y * 1.2 * m)));`],
    ["nuit", "Nuit", "Plongée dans le bleu, une lune de lumière", `
  vec3 a = fill(q, 1.04, vec2(0.));
  float k = exp(-dot((q - vec2(.1 * m * sin(t), -.35)) * vec2(1.3, 1.), (q - vec2(.1 * m * sin(t), -.35)) * vec2(1.3, 1.)) * 3.2);
  c = mix(vec3(lum(a)), a, .35) * mix(vec3(.16, .22, .42), vec3(.95, 1., 1.1), k) + vec3(.01, .015, .04);`],
  ]],
];
