// La D.A ONIRIQUE « Nuit & Braise » adaptée au téléphone : noir profond, verre sombre, une seule couleur vive (celle du
// compte, la braise par défaut), blanc rosé pour ce qui compte. Unbounded pour les titres, JetBrains Mono pour les
// surtitres, la police du système pour lire.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

export const C = {
  night: '#09080A', deep: '#121012', glass: 'rgba(255,255,255,0.045)', glassHi: 'rgba(255,255,255,0.08)',
  ember: '#E5384A', emberHi: '#FF8E9A', blood: '#7A0D1C',
  bone: '#F4ECEC', text: '#cdb8bb', haze: '#a8939a', muted: '#7d6a6e',
  line: 'rgba(255,235,238,0.10)', lineStrong: 'rgba(255,235,238,0.18)', ok: '#7fd8a6', warn: '#e0a458',
};
export const F = { display: 'Unbounded', semi: 'HankenGrotesk', mono: 'JetBrainsMono' };
export const ND = Platform.OS !== 'web'; // les animations natives n'existent pas dans le navigateur
// Les vibrations (réglables dans Réglages, gardées sur le téléphone).
let feel = true;
export const feelOn = () => feel;
export const setFeel = (on) => { feel = on; };
export const tap = () => { if (ND && feel) Haptics.selectionAsync().catch(() => {}); };
export const buzz = () => { if (ND && feel) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); };

// ——— La couleur du compte (Paramètres du compte, sur le site comme ici) : mêmes choix et même calcul que site/assets/accent.js ———
export const DEFAULT_ACCENT = '#e5384a';
export const CHOICES = [['#e5384a', 'Braise'], ['#ff6a3d', 'Corail'], ['#e8b33a', 'Or'], ['#22c28a', 'Émeraude'], ['#2bb8d6', 'Lagon'],
  ['#3d7bff', 'Océan'], ['#8b5cf6', 'Améthyste'], ['#e64aa8', 'Fuchsia'], ['#a3a3a3', 'Acier']];
/** Les trois teintes [r, g, b] d'une couleur, gardée lisible sur la nuit (le calcul du site). */
export function palette(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(String(hex)) || hex.toLowerCase() === DEFAULT_ACCENT) return { acc: [229, 56, 74], hi: [255, 142, 154], lo: [122, 13, 28] };
  const x = parseInt(hex.slice(1), 16), r = (x >> 16) / 255, g = ((x >> 8) & 255) / 255, b = (x & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let hue = 0, sat = 0;
  if (d) {
    sat = d / (1 - Math.abs(2 * l - 1));
    hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hue = (hue * 60 + 360) % 360;
  }
  const rgb = (H, S, L) => {
    const c = (1 - Math.abs(2 * L - 1)) * S, k = c * (1 - Math.abs(((H / 60) % 2) - 1)), m = L - c / 2;
    const [a, bb, cc] = H < 60 ? [c, k, 0] : H < 120 ? [k, c, 0] : H < 180 ? [0, c, k] : H < 240 ? [0, k, c] : H < 300 ? [k, 0, c] : [c, 0, k];
    return [a, bb, cc].map((v) => Math.round((v + m) * 255));
  };
  const S = sat < 0.08 ? 0 : Math.max(0.55, Math.min(0.9, sat));
  return { acc: rgb(hue, S, Math.max(0.5, Math.min(0.62, l))), hi: rgb(hue, S ? Math.min(1, S + 0.1) : 0, 0.76), lo: rgb(hue, S, 0.26) };
}
const luminance = (c) => c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
export function accentOf(hex) {
  const p = palette(hex), css = (c, a = 1) => `rgba(${c.join(',')},${a})`;
  return {
    hex: /^#[0-9a-f]{6}$/i.test(String(hex)) ? hex.toLowerCase() : DEFAULT_ACCENT,
    acc: css(p.acc), hi: css(p.hi), lo: css(p.lo),
    a: (o) => css(p.acc, o), aHi: (o) => css(p.hi, o), aLo: (o) => css(p.lo, o),
    on: luminance(p.acc) > 0.36 ? C.night : C.bone, // le texte posé sur la couleur : sombre sur l'or, clair sur la braise
  };
}
const AccentCtx = createContext(accentOf(DEFAULT_ACCENT));
export const useA = () => useContext(AccentCtx);
export function AccentProvider({ hex, children }) {
  const value = useMemo(() => accentOf(hex), [hex]);
  return <AccentCtx.Provider value={value}>{children}</AccentCtx.Provider>;
}

/** Une page qui défile, tirer pour rafraîchir, avec de la place en bas pour le mini-lecteur. */
export function Page({ children, onRefresh, pad = true, footer = 0, style, contentStyle, onScroll, scrollRef }) {
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();
  const A = useA();
  const refresh = onRefresh && (async () => { setBusy(true); try { await onRefresh(); } finally { setBusy(false); } });
  return (
    <ScrollView ref={scrollRef} style={[s.page, style]} contentContainerStyle={[pad && s.pagePad, { paddingBottom: insets.bottom + 32 + footer }, contentStyle]}
      keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={16}
      refreshControl={refresh ? <RefreshControl refreshing={busy} onRefresh={refresh} tintColor={A.acc} colors={[A.acc]} progressBackgroundColor={C.deep} /> : undefined}>
      {children}
    </ScrollView>
  );
}

export const Kicker = ({ children, style, accent }) => { const A = useA(); return <Text style={[s.kicker, accent && { color: A.hi }, style]}>{children}</Text>; };
export const H1 = ({ children, style, ...rest }) => <Text style={[s.h1, style]} accessibilityRole="header" {...rest}>{children}</Text>;
export const H2 = ({ children, style }) => <Text style={[s.h2, style]} accessibilityRole="header">{children}</Text>;
export const P = ({ children, style, muted, ...rest }) => <Text style={[s.p, muted && { color: C.haze }, style]} {...rest}>{children}</Text>;
export const Small = ({ children, style, ...rest }) => <Text style={[s.small, style]} {...rest}>{children}</Text>;

export function Card({ children, style, glow }) {
  const A = useA();
  return <View style={[s.card, glow && { borderColor: A.a(0.42), backgroundColor: A.a(0.07) }, style]}>{children}</View>;
}

/** Bouton : main (couleur pleine), ghost (contour) ou quiet (texte seul). Il s'enfonce un peu sous le doigt. */
export function Button({ label, onPress, kind = 'ghost', icon, busy, disabled, small, style, accessibilityLabel, children }) {
  const A = useA();
  const off = disabled || busy;
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v) => Animated.spring(scale, { toValue: v, useNativeDriver: ND, speed: 40, bounciness: v === 1 ? 8 : 0 }).start();
  const color = kind === 'main' ? A.on : kind === 'quiet' ? A.hi : C.bone;
  return (
    <Animated.View style={[{ transform: [{ scale }] }, off && { opacity: 0.45 }, style]}>
      <Pressable onPress={async () => { tap(); await onPress?.(); }} onPressIn={() => to(0.96)} onPressOut={() => to(1)} disabled={off}
        accessibilityRole="button" accessibilityLabel={accessibilityLabel || label} accessibilityState={{ disabled: !!off, busy: !!busy }} hitSlop={small ? 6 : 0}
        style={[s.btn, small && s.btnSmall, s[kind], kind === 'main' && { backgroundColor: A.acc, shadowColor: A.acc }]}>
        {children}
        {busy ? <ActivityIndicator color={kind === 'main' ? A.on : A.acc} /> : (
          <Text style={[s.btnText, small && { fontSize: 14 }, { color }]} numberOfLines={1}>{icon ? `${icon}  ` : ''}{label}</Text>
        )}
      </Pressable>
    </Animated.View>
  );
}

/** Un bloc touchable qui s'enfonce sous le doigt (cartes, tuiles). */
export function Press({ onPress, onLongPress, children, style, outer, scaleTo = 0.97, disabled, ...rest }) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v) => Animated.spring(scale, { toValue: v, useNativeDriver: ND, speed: 40, bounciness: v === 1 ? 7 : 0 }).start();
  return (
    <Pressable onPress={onPress && (() => { tap(); onPress(); })} onLongPress={onLongPress} onPressIn={() => to(scaleTo)} onPressOut={() => to(1)} disabled={disabled}
      accessibilityRole="button" style={outer} {...rest}>
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

/** Une ligne qu'on touche : à gauche un visuel, au milieu titre et détail, à droite un mot ou un bouton (à côté, jamais dedans). */
export function Row({ title, detail, left, right, onPress, active, last, accessibilityLabel }) {
  const A = useA();
  const main = (
    <>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.rowTitle, active && { color: A.hi }]} numberOfLines={1}>{title}</Text>
        {!!detail && <Text style={s.rowDetail} numberOfLines={2}>{detail}</Text>}
      </View>
    </>
  );
  return (
    <View style={[s.row, !last && s.rowLine]}>
      {onPress ? (
        <Pressable onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={accessibilityLabel || title}
          style={({ pressed }) => [s.rowMain, pressed && { opacity: 0.6 }]}>{main}</Pressable>
      ) : <View style={s.rowMain}>{main}</View>}
      {typeof right === 'string' ? <Text style={s.rowRight}>{right}</Text> : right}
    </View>
  );
}

export function Chip({ label, tone, style }) {
  const A = useA();
  const t = { ember: [A.a(0.15), A.hi], ok: ['rgba(127,216,166,0.12)', C.ok], warn: ['rgba(224,164,88,0.14)', C.warn], solid: [A.acc, A.on] }[tone] || [C.glassHi, C.haze];
  return <View style={[s.chip, { backgroundColor: t[0] }, style]}><Text style={[s.chipText, { color: t[1] }]} numberOfLines={1}>{label}</Text></View>;
}

/** Choix entre quelques vues : une pastille qui glisse sous le choix (comme sur iOS). */
export function Segments({ items, value, onChange, style }) {
  const A = useA();
  const [w, setW] = useState(0);
  const index = Math.max(0, items.findIndex(([k]) => k === value));
  const x = useRef(new Animated.Value(index)).current;
  useEffect(() => { Animated.spring(x, { toValue: index, useNativeDriver: ND, speed: 18, bounciness: 6 }).start(); }, [index, x]);
  const item = w ? (w - 10) / items.length : 0;
  return (
    <View style={[s.seg, style]} accessibilityRole="tablist" onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {item > 0 && <Animated.View style={[s.segPill, { width: item, transform: [{ translateX: Animated.multiply(x, item) }] }]} />}
      {items.map(([key, label, badge]) => {
        const on = key === value;
        return (
          <Pressable key={key} onPress={() => { tap(); onChange(key); }} style={s.segItem} accessibilityRole="tab" accessibilityState={{ selected: on }}>
            <Text style={[s.segText, on && { color: C.bone }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Text>
            {!!badge && <View style={[s.badge, { backgroundColor: A.acc }]}><Text style={[s.badgeText, { color: A.on }]}>{badge}</Text></View>}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ label, style, ...props }) {
  const A = useA();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {!!label && <Text style={s.label}>{label}</Text>}
      <TextInput placeholderTextColor={C.muted} selectionColor={A.acc} cursorColor={A.acc}
        {...props} style={[s.input, props.multiline && { minHeight: 88, textAlignVertical: 'top' }, focus && { borderColor: A.a(0.6) }, style]}
        onFocus={(e) => { setFocus(true); props.onFocus?.(e); }} onBlur={(e) => { setFocus(false); props.onBlur?.(e); }} />
    </View>
  );
}

export const Loading = () => { const A = useA(); return <View style={s.center}><ActivityIndicator color={A.acc} size="large" /></View>; };

export function Empty({ title, text, action }) {
  return (
    <View style={[s.center, { paddingVertical: 48, gap: 10, backgroundColor: 'transparent' }]}>
      <Text style={[s.h2, { textAlign: 'center' }]}>{title}</Text>
      {!!text && <P muted style={{ textAlign: 'center', maxWidth: 300 }}>{text}</P>}
      {action}
    </View>
  );
}

export function Failed({ error, retry }) {
  return <Empty title={error.status === 403 ? 'Pas inclus dans ton compte' : 'Ça n’a pas chargé'} text={error.message}
    action={retry && error.status !== 403 ? <Button label="Réessayer" onPress={retry} /> : null} />;
}

/** Charge une donnée ; reload() la relit sans tout effacer. */
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null });
  const live = useRef(true);
  const reload = useCallback(() => fn().then((data) => live.current && setState({ data, error: null }), (error) => live.current && setState((x) => ({ data: x.data, error }))), deps); // eslint-disable-line
  useEffect(() => { live.current = true; reload(); return () => { live.current = false; }; }, [reload]);
  return { ...state, reload, set: (data) => setState({ data, error: null }) };
}

/** Une liste partagée entre plusieurs écrans : lue une fois, relue à la demande, chaque écran abonné suit. */
export function shared(path) {
  let cache = null, pending = null;
  const listeners = new Set();
  const reload = (call) => (pending ||= call(path).then((d) => { cache = d; listeners.forEach((f) => f(d)); return d; }).finally(() => { pending = null; }));
  return { reload, use(call) {
    const [data, setData] = useState(cache);
    const [error, setError] = useState(null);
    useEffect(() => { listeners.add(setData); reload(call).then(() => setError(null), setError); return () => listeners.delete(setData); }, []); // eslint-disable-line
    return { data, error, reload: () => reload(call).then(() => setError(null), setError) };
  } };
}

// Messages brefs en bas de l'écran : ils montent, restent un peu, redescendent.
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }) {
  const [msg, setMsg] = useState(null);
  const fade = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();
  const timer = useRef(0);
  const show = useCallback((text, error = false) => {
    setMsg({ text, error });
    if (error && ND) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    Animated.spring(fade, { toValue: 1, useNativeDriver: ND, speed: 16, bounciness: 8 }).start();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: ND }).start(() => setMsg(null)), error ? 5000 : 2400);
  }, [fade]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <Animated.View pointerEvents="none" accessibilityLiveRegion="polite"
          style={[s.toast, msg.error && { borderColor: C.ember }, { bottom: insets.bottom + 90, opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }] }]}>
          <Text style={s.toastText}>{msg.text}</Text>
        </Animated.View>
      )}
    </ToastCtx.Provider>
  );
}

/** Un compteur qui monte jusqu'à sa valeur. */
export function CountUp({ value, style, format = (x) => n(x), duration = 900, delay = 0 }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const to = Number(value) || 0, start = Date.now() + delay;
    let raf;
    const step = () => {
      const k = Math.min(1, Math.max(0, (Date.now() - start) / duration)), e = 1 - (1 - k) ** 3;
      setShown(to * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, delay]);
  return <Text style={style} accessibilityLabel={String(format(value))}>{format(shown)}</Text>;
}

/** Un bloc qui arrive : il monte un peu en apparaissant, après `delay` ms (pour faire entrer une liste en cascade). */
export function Rise({ children, delay = 0, style, y = 16 }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 560, delay, easing: Easing.out(Easing.cubic), useNativeDriver: ND }).start(); }, []); // eslint-disable-line
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [y, 0] }) }] }]}>{children}</Animated.View>;
}

/** Une valeur qui respire en boucle entre 0 et 1 (halo, pastille « en direct »). */
export function useBreath(duration = 1800, on = true) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!on) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: ND }),
      Animated.timing(v, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: ND }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [duration, on, v]);
  return v;
}

/** Trois barres qui dansent : ce titre joue. */
export function Bars({ playing, color, size = 14 }) {
  const vs = useRef([0, 1, 2].map(() => new Animated.Value(0.4))).current;
  useEffect(() => {
    if (!playing) { vs.forEach((v) => v.setValue(0.35)); return undefined; }
    const loops = vs.map((v, i) => Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 260 + i * 90, useNativeDriver: ND }),
      Animated.timing(v, { toValue: 0.25, duration: 300 + i * 70, useNativeDriver: ND }),
    ])));
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [playing, vs]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: size, width: size + 2 }}>
      {vs.map((v, i) => <Animated.View key={i} style={{ width: 3, height: size, borderRadius: 1.5, backgroundColor: color, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [size / 2, 0] }) }, { scaleY: v }] }} />)}
    </View>
  );
}

export const n = (x) => (x == null ? '—' : Math.round(x).toLocaleString('fr-FR'));
export const short = (x) => (x == null ? '—' : x >= 1e6 ? `${(x / 1e6).toFixed(1).replace('.', ',').replace(',0', '')} M` : x >= 1e4 ? `${Math.round(x / 1e3)} k` : n(x));
export const plural = (k, one, many = `${one}s`) => `${k} ${k > 1 ? many : one}`;
export const hm = (ms) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
export const dayName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
export const since = (ms) => {
  const d = Math.round((Date.now() - ms) / 86400000);
  return d <= 0 ? 'aujourd’hui' : d === 1 ? 'hier' : d < 30 ? `il y a ${d} jours` : new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const clock = (sec) => { const t = Math.max(0, Math.floor(sec || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

export const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.night },
  pagePad: { padding: 18, gap: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: C.night },
  kicker: { fontFamily: F.mono, fontSize: 11.5, letterSpacing: 1.8, textTransform: 'uppercase', color: C.haze },
  h1: { fontFamily: F.display, fontSize: 26, lineHeight: 32, color: C.bone, letterSpacing: -0.2 },
  h2: { fontFamily: F.display, fontSize: 17, lineHeight: 23, color: C.bone },
  p: { fontSize: 16, lineHeight: 23, color: C.text },
  small: { fontSize: 13.5, lineHeight: 19, color: C.haze },
  label: { fontFamily: F.semi, fontSize: 13.5, color: C.haze },
  card: { backgroundColor: C.glass, borderColor: C.line, borderWidth: 1, borderRadius: 22, padding: 16, gap: 10, overflow: 'hidden' },
  btn: { minHeight: 52, borderRadius: 999, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', overflow: 'hidden' },
  btnSmall: { minHeight: 40, paddingHorizontal: 14 },
  main: { shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  ghost: { borderWidth: 1, borderColor: C.lineStrong, backgroundColor: C.glass },
  quiet: { backgroundColor: 'transparent' },
  btnText: { fontFamily: F.semi, fontSize: 16, color: C.bone },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, minWidth: 0 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.lineStrong },
  rowTitle: { fontFamily: F.semi, fontSize: 16, color: C.bone },
  rowDetail: { fontSize: 13.5, lineHeight: 18, color: C.haze, marginTop: 2 },
  rowRight: { fontFamily: F.mono, fontSize: 12.5, color: C.haze },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  chipText: { fontFamily: F.mono, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' },
  seg: { flexDirection: 'row', backgroundColor: C.deep, borderRadius: 999, padding: 4, borderWidth: 1, borderColor: C.line },
  segPill: { position: 'absolute', top: 4, bottom: 4, left: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: C.lineStrong },
  segItem: { flex: 1, minHeight: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 6 },
  segText: { fontFamily: F.semi, fontSize: 14, color: C.haze },
  badge: { minWidth: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  input: { backgroundColor: C.deep, borderColor: C.lineStrong, borderWidth: 1, borderRadius: 14, color: C.bone, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16 },
  toast: { position: 'absolute', left: 20, right: 20, backgroundColor: '#1b1518', borderColor: C.lineStrong, borderWidth: 1, borderRadius: 16, paddingVertical: 13, paddingHorizontal: 16,
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 20, elevation: 10 },
  toastText: { color: C.bone, fontSize: 15, textAlign: 'center' },
});
