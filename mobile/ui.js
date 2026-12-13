// La D.A ONIRIQUE « Nuit & Braise » adaptée au téléphone : noir profond, verre sombre, une seule couleur vive (la braise),
// blanc rosé pour ce qui compte. Unbounded pour les titres, JetBrains Mono pour les surtitres, la police du système pour lire.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

export const C = {
  night: '#09080A', deep: '#121012', glass: 'rgba(255,255,255,0.045)', glassHi: 'rgba(255,255,255,0.08)',
  ember: '#E5384A', emberHi: '#FF8E9A', blood: '#7A0D1C', emberSoft: 'rgba(229,56,74,0.14)',
  bone: '#F4ECEC', text: '#cdb8bb', haze: '#a8939a', muted: '#7d6a6e',
  line: 'rgba(255,235,238,0.10)', lineStrong: 'rgba(255,235,238,0.18)', ok: '#7fd8a6',
};
export const F = { display: 'Unbounded', semi: 'HankenGrotesk', mono: 'JetBrainsMono' };
export const tap = () => { if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {}); };

/** Une page qui défile, tirer pour rafraîchir, avec de la place en bas pour le mini-lecteur. */
export function Page({ children, onRefresh, pad = true, footer = 0 }) {
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();
  const refresh = onRefresh && (async () => { setBusy(true); try { await onRefresh(); } finally { setBusy(false); } });
  return (
    <ScrollView style={s.page} contentContainerStyle={[pad && s.pagePad, { paddingBottom: insets.bottom + 32 + footer }]}
      keyboardShouldPersistTaps="handled" refreshControl={refresh ? <RefreshControl refreshing={busy} onRefresh={refresh} tintColor={C.ember} colors={[C.ember]} /> : undefined}>
      {children}
    </ScrollView>
  );
}

export const Kicker = ({ children, style }) => <Text style={[s.kicker, style]}>{children}</Text>;
export const H1 = ({ children, style }) => <Text style={[s.h1, style]} accessibilityRole="header">{children}</Text>;
export const H2 = ({ children, style }) => <Text style={[s.h2, style]} accessibilityRole="header">{children}</Text>;
export const P = ({ children, style, muted, ...rest }) => <Text style={[s.p, muted && { color: C.haze }, style]} {...rest}>{children}</Text>;
export const Small = ({ children, style, ...rest }) => <Text style={[s.small, style]} {...rest}>{children}</Text>;

export function Card({ children, style, glow }) {
  return <View style={[s.card, glow && s.glow, style]}>{children}</View>;
}

/** Bouton : main (braise pleine), ghost (contour) ou quiet (texte seul). */
export function Button({ label, onPress, kind = 'ghost', icon, busy, disabled, small, style, accessibilityLabel }) {
  const off = disabled || busy;
  return (
    <Pressable onPress={async () => { tap(); await onPress?.(); }} disabled={off} accessibilityRole="button" accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ disabled: !!off, busy: !!busy }} hitSlop={small ? 6 : 0}
      style={({ pressed }) => [s.btn, small && s.btnSmall, s[kind], off && { opacity: 0.45 }, pressed && { opacity: 0.75, transform: [{ scale: 0.98 }] }, style]}>
      {busy ? <ActivityIndicator color={kind === 'main' ? C.bone : C.ember} /> : (
        <Text style={[s.btnText, small && { fontSize: 14 }, kind === 'quiet' && { color: C.emberHi }]} numberOfLines={1}>{icon ? `${icon}  ` : ''}{label}</Text>
      )}
    </Pressable>
  );
}

/** Une ligne qu'on touche : à gauche un visuel, au milieu titre et détail, à droite un mot ou une flèche. */
// Le bouton de droite (s'il y en a un) reste à côté de la ligne touchable, jamais dedans.
export function Row({ title, detail, left, right, onPress, active, last, accessibilityLabel }) {
  const main = (
    <>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.rowTitle, active && { color: C.ember }]} numberOfLines={1}>{title}</Text>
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

export function Chip({ label, tone }) {
  const t = { ember: [C.emberSoft, C.emberHi], ok: ['rgba(127,216,166,0.12)', C.ok] }[tone] || [C.glassHi, C.haze];
  return <View style={[s.chip, { backgroundColor: t[0] }]}><Text style={[s.chipText, { color: t[1] }]} numberOfLines={1}>{label}</Text></View>;
}

/** Choix entre quelques vues (segmenté, comme sur iOS). */
export function Segments({ items, value, onChange }) {
  return (
    <View style={s.seg} accessibilityRole="tablist">
      {items.map(([key, label, badge]) => {
        const on = key === value;
        return (
          <Pressable key={key} onPress={() => { tap(); onChange(key); }} style={[s.segItem, on && s.segOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
            <Text style={[s.segText, on && { color: C.bone }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Text>
            {!!badge && <View style={s.badge}><Text style={s.badgeText}>{badge}</Text></View>}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ label, style, ...props }) {
  return (
    <View style={{ gap: 6 }}>
      {!!label && <Text style={s.label}>{label}</Text>}
      <TextInput placeholderTextColor={C.muted} selectionColor={C.ember} style={[s.input, props.multiline && { minHeight: 88, textAlignVertical: 'top' }, style]} {...props} />
    </View>
  );
}

export const Loading = () => <View style={s.center}><ActivityIndicator color={C.ember} size="large" /></View>;

export function Empty({ title, text, action }) {
  return (
    <View style={[s.center, { paddingVertical: 48, gap: 10 }]}>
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

// Messages brefs en bas de l'écran.
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }) {
  const [msg, setMsg] = useState(null);
  const fade = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();
  const timer = useRef(0);
  const show = useCallback((text, error = false) => {
    setMsg({ text, error });
    if (error && Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: Platform.OS !== 'web' }).start();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: Platform.OS !== 'web' }).start(() => setMsg(null)), error ? 5000 : 2400);
  }, [fade]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <Animated.View pointerEvents="none" style={[s.toast, msg.error && { borderColor: C.ember }, { bottom: insets.bottom + 90, opacity: fade }]} accessibilityLiveRegion="polite">
          <Text style={s.toastText}>{msg.text}</Text>
        </Animated.View>
      )}
    </ToastCtx.Provider>
  );
}

export const n = (x) => (x == null ? '—' : Math.round(x).toLocaleString('fr-FR'));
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
  glow: { borderColor: 'rgba(229,56,74,0.45)', backgroundColor: 'rgba(229,56,74,0.07)' },
  btn: { minHeight: 50, borderRadius: 999, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  btnSmall: { minHeight: 38, paddingHorizontal: 14 },
  main: { backgroundColor: C.ember },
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
  segItem: { flex: 1, minHeight: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 6 },
  segOn: { backgroundColor: C.glassHi, borderWidth: 1, borderColor: C.lineStrong },
  segText: { fontFamily: F.semi, fontSize: 14, color: C.haze },
  badge: { minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.ember, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: C.bone, fontSize: 11, fontWeight: '700' },
  input: { backgroundColor: C.deep, borderColor: C.lineStrong, borderWidth: 1, borderRadius: 14, color: C.bone, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16 },
  toast: { position: 'absolute', left: 20, right: 20, backgroundColor: '#1b1518', borderColor: C.lineStrong, borderWidth: 1, borderRadius: 16, paddingVertical: 13, paddingHorizontal: 16 },
  toastText: { color: C.bone, fontSize: 15, textAlign: 'center' },
});
