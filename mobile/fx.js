// Les effets de l'appli : anneau de progression, halo de couleur, reflet qui passe sur un bouton, forme d'onde.
import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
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
        {marks.map((m, i) => <View key={i} style={{ position: 'absolute', top: 5, left: m * width - 3, width: 6, height: 6, borderRadius: 3, backgroundColor: A.hi }} />)}
      </View>
    </View>
  );
}
