// Les effets de l'appli : anneau de progression, halo de couleur, reflet, forme d'onde, et les pièces en 3D (vinyle,
// sphère, plan qui oscille, poussière qui monte, colonne en relief, orbite).
import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, RadialGradient, Stop } from 'react-native-svg';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { C, ND, useA, useBreath } from './ui';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Un anneau qui se remplit jusqu'à `progress` (0 à 1), le contenu au centre. */
export function Ring({ size = 120, stroke = 10, progress = 0, children, delay = 150 }) {
  const A = useA();
  const v = useRef(new Animated.Value(0)).current;
  const r = (size - stroke) / 2, len = 2 * Math.PI * r;
  useEffect(() => { Animated.timing(v, { toValue: Math.max(0, Math.min(1, progress)), duration: 1100, delay, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(); }, [progress]); // eslint-disable-line
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <SvgGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={A.hi} />
            <Stop offset="1" stopColor={A.acc} />
          </SvgGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={C.line} strokeWidth={stroke} fill="none" />
        <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke="url(#ring)" strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${len} ${len}`} strokeDashoffset={v.interpolate({ inputRange: [0, 1], outputRange: [len, 0] })}
          transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      {children}
    </View>
  );
}

/** Le halo de couleur en haut d'un écran, qui respire lentement. */
export function Aurora({ height = 420, strength = 0.32, style }) {
  const A = useA();
  const b = useBreath(4200);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { height }, style]}>
      <LinearGradient colors={[A.a(strength), A.a(strength * 0.45), A.a(strength * 0.12), A.a(0)]} locations={[0, 0.4, 0.75, 1]} style={StyleSheet.absoluteFill} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: b }]}>
        <LinearGradient colors={[A.aHi(strength * 0.5), A.aHi(0)]} start={{ x: 1, y: 0 }} end={{ x: 0.2, y: 0.8 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}

/** Un reflet qui traverse un bouton de temps en temps (à poser dans un bouton « main »). */
export function Shine({ width = 360 }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.quad), useNativeDriver: ND }),
      Animated.delay(2200),
      Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: ND }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 90, left: 0, transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-120, width] }) }, { skewX: '-20deg' }] }}>
      <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.32)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

/** Une ombre douce vers la nuit (le bas d'une image de fond, sous un texte). */
export const Fade = ({ from = 'transparent', to = C.night, style }) => <LinearGradient pointerEvents="none" colors={[from, to]} style={[StyleSheet.absoluteFill, style]} />;

/** Le pseudo-hasard stable d'un titre : une forme d'onde quand le son n'a pas la sienne. */
const fakePeaks = (seed, count) => Array.from({ length: count }, (_, i) => {
  const x = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453;
  return 0.25 + 0.55 * Math.abs(Math.sin(i / 3.1 + seed)) * (0.6 + 0.4 * (x - Math.floor(x)));
});

/** La forme d'onde du titre : la partie écoutée en couleur ; toucher ou glisser déplace la lecture. Les retours se posent dessus. */
export function Wave({ peaks, progress, width, height = 56, seed = 1, marks = [], onSeek }) {
  const A = useA();
  const count = Math.max(20, Math.floor(width / 5));
  const src = peaks?.length ? peaks : fakePeaks(seed, count);
  const bars = Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * src.length) / count), to = Math.max(from + 1, Math.floor(((i + 1) * src.length) / count));
    let m = 0; for (let k = from; k < to; k++) m = Math.max(m, src[k] || 0);
    return Math.max(0.08, m);
  });
  const played = progress * count;
  const seek = (e) => onSeek?.(Math.max(0, Math.min(1, e.nativeEvent.locationX / width)));
  return (
    <View onStartShouldSetResponder={() => !!onSeek} onMoveShouldSetResponder={() => !!onSeek} onResponderGrant={seek} onResponderMove={seek} onResponderTerminationRequest={() => false}
      style={{ width, height: height + 14 }} accessibilityRole="adjustable" accessibilityLabel="Position dans le titre">
      <View style={{ flexDirection: 'row', alignItems: 'center', height, gap: 2 }} pointerEvents="none">
        {bars.map((b, i) => (
          <View key={i} style={{ flex: 1, height: Math.max(3, b * height), borderRadius: 2, backgroundColor: i < played ? (i > played - 1.5 ? A.hi : A.acc) : 'rgba(255,235,238,0.22)' }} />
        ))}
      </View>
      <View style={{ height: 14 }} pointerEvents="none">
        {marks.map((m, i) => <View key={i} style={{ position: 'absolute', top: 5, left: m * width - 3, width: 6, height: 6, borderRadius: 3, backgroundColor: '#e8b33a' }} />)}
      </View>
    </View>
  );
}

/** Une valeur qui tourne de 0 à 1 en boucle ; quand `on` passe à faux, elle s'arrête où elle en est et repart de là. */
export function useSpin(duration = 4000, on = true) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!on) { v.stopAnimation(); return undefined; }
    let alive = true;
    const run = (from) => {
      v.setValue(from);
      Animated.timing(v, { toValue: 1, duration: duration * (1 - from), easing: Easing.linear, useNativeDriver: ND }).start(({ finished }) => { if (finished && alive) run(0); });
    };
    v.stopAnimation((cur) => run((cur || 0) % 1));
    return () => { alive = false; v.stopAnimation(); };
  }, [on, duration, v]);
  return v;
}

// Une fonction d'angle (sin, cos…) échantillonnée sur un tour : de quoi faire tourner des objets en 3D sans perdre
// les animations natives.
const STEPS = 24;
const TURN = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);
export const around = (v, fn) => v.interpolate({ inputRange: TURN, outputRange: TURN.map((x) => fn(x * 2 * Math.PI)) });

/** Un plan qui oscille doucement en 3D. */
export function Tilt({ children, x = 6, y = 7, duration = 5000, style }) {
  const b = useBreath(duration);
  return (
    <Animated.View style={[style, { transform: [{ perspective: 900 },
      { rotateX: b.interpolate({ inputRange: [0, 1], outputRange: [`${x}deg`, `${x * 0.35}deg`] }) },
      { rotateY: b.interpolate({ inputRange: [0, 1], outputRange: [`${-y}deg`, `${y}deg`] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** Un vinyle : sillons, reflet fixe, étiquette (la pochette, sinon la couleur du compte) ; il tourne quand `spinning`. */
export function Vinyl({ size, image, spinning = true, duration = 3200 }) {
  const A = useA();
  const t = useSpin(duration, spinning);
  const label = size * 0.38;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.7, shadowRadius: 20, shadowOffset: { width: 0, height: 12 }, elevation: 10 }}>
      <Animated.View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#0c0b0c', alignItems: 'center', justifyContent: 'center',
        transform: [{ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
        {[0.96, 0.88, 0.8, 0.72, 0.64, 0.56, 0.48].map((k) => (
          <View key={k} style={{ position: 'absolute', width: size * k, height: size * k, borderRadius: (size * k) / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' }} />
        ))}
        {image ? <Image source={image} style={{ width: label, height: label, borderRadius: label / 2 }} contentFit="cover" />
          : <View style={{ width: label, height: label, borderRadius: label / 2, backgroundColor: A.acc }} />}
        <View style={{ position: 'absolute', width: size * 0.045, height: size * 0.045, borderRadius: size, backgroundColor: '#09080a' }} />
      </Animated.View>
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.16)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0.07)', 'rgba(255,255,255,0)']}
        locations={[0, 0.35, 0.6, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** Une sphère éclairée en haut à gauche, de la couleur donnée ; le contenu au centre. */
export function Sphere({ size, hex, children, style }) {
  const id = `sp${hex.replace('#', '')}${Math.round(size)}`;
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id={id} cx="34%" cy="28%" r="78%">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
            <Stop offset="0.16" stopColor={hex} stopOpacity="1" />
            <Stop offset="0.62" stopColor={hex} stopOpacity="0.85" />
            <Stop offset="1" stopColor="#000000" stopOpacity="1" />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} />
      </Svg>
      {children}
    </View>
  );
}

/** Un anneau couché qui tourne autour d'un objet (une orbite vue de biais). */
export function OrbitRing({ size, color, duration = 6000 }) {
  const t = useSpin(duration);
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 1.5, borderColor: color, borderTopColor: 'transparent',
      transform: [{ perspective: 600 }, { rotateX: '72deg' }, { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }} />
  );
}

function Mote({ x, delay, height, color }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: 7000, easing: Easing.linear, useNativeDriver: ND }),
      Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: ND }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [delay, v]);
  return (
    <Animated.View style={{ position: 'absolute', left: x, bottom: 0, width: 3, height: 3, borderRadius: 2, backgroundColor: color,
      opacity: v.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 0.9, 0.4, 0] }),
      transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -height] }) }, { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, 18] }) }] }} />
  );
}
/** Des grains de lumière qui montent lentement du bas de l'écran. */
export function Dust({ count = 7, height = 320, width = 360 }) {
  const A = useA();
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height }}>
      {Array.from({ length: count }, (_, i) => <Mote key={i} x={(i * 53 + 20) % width} delay={i * 1000} height={height} color={A.hi} />)}
    </View>
  );
}

/** Une colonne en relief (face, dessus, côté) qui pousse du sol jusqu'à `h`. */
export function Cube({ w = 24, d = 12, h, color, delay = 0, glow }) {
  const g = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(g, { toValue: 1, delay, speed: 5, bounciness: 9, useNativeDriver: false }).start(); }, [h]); // eslint-disable-line
  const hh = g.interpolate({ inputRange: [0, 1], outputRange: [2, Math.max(2, h)] });
  return (
    <View style={{ width: w + d, height: h + d, justifyContent: 'flex-end' }}>
      <Animated.View style={{ width: w + d, height: Animated.add(hh, d) }}>
        <View style={{ position: 'absolute', top: 0, left: d / 2, width: w, height: d, backgroundColor: color, opacity: 0.95, transform: [{ skewX: '-45deg' }] }}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.28)' }]} />
        </View>
        <Animated.View style={{ position: 'absolute', top: d / 2, left: w, width: d, height: hh, backgroundColor: color, transform: [{ skewY: '-45deg' }] }}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)' }]} />
        </Animated.View>
        <Animated.View style={{ position: 'absolute', left: 0, bottom: 0, width: w, height: hh, backgroundColor: color,
          shadowColor: color, shadowOpacity: glow ? 0.9 : 0, shadowRadius: 16, shadowOffset: { width: 0, height: 0 } }}>
          <LinearGradient colors={['rgba(255,255,255,0.16)', 'rgba(0,0,0,0.25)']} style={StyleSheet.absoluteFill} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/**
 * Des objets en orbite autour d'un centre, vus de biais. Deux couches (`layer`) : celle de derrière se pose avant
 * l'objet central, celle de devant après ; chaque objet n'est visible que dans la sienne.
 */
export function Orbit({ items, t, radius = 160, layer = 'front', top = 0, itemW = 64, itemH = 100 }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}>
      {items.map((node, i) => {
        const phase = (i / items.length) * 2 * Math.PI;
        const front = (a) => Math.cos(a + phase);
        return (
          <Animated.View key={i} style={{ position: 'absolute', top, width: itemW, height: itemH,
            opacity: around(t, (a) => (layer === 'front' ? (front(a) >= 0 ? 0.55 + 0.45 * front(a) : 0) : (front(a) < 0 ? 0.25 + 0.3 * (1 + front(a)) : 0))),
            transform: [
              { translateX: around(t, (a) => radius * Math.sin(a + phase)) },
              { translateY: around(t, (a) => 26 * front(a)) },
              { scale: around(t, (a) => 0.72 + 0.28 * (front(a) + 1) / 2) },
              { perspective: 600 },
              { rotateY: around(t, (a) => `${(Math.sin(a + phase) * 55).toFixed(1)}deg`) },
            ] }}>
            {node}
          </Animated.View>
        );
      })}
    </View>
  );
}
