// L'entrée de l'appli : la connexion, l'accueil à trois portes (CLOUD, COCKPIT, CUT) et les réglages du compte.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { call, full, store, token, tz } from '../api';
import { Button, C, CHOICES, Card, Chip, F, Field, Kicker, ND, P, Page, Press, Rise, Row, Small, buzz, feelOn, plural, setFeel, tap, useA, useBreath, useToast } from '../ui';
import { Aurora, Dust, OrbitRing, Shine, Sphere, Tilt } from '../fx';
import { usePlayer, MINI_HEIGHT } from '../player';

const LOGOS = { Cloud: require('../assets/cloud.png'), Cockpit: require('../assets/cockpit.png'), Cut: require('../assets/cut.png') };

/** Un logo qui flotte doucement, décalé selon `phase`. */
function Float({ children, phase = 0, amp = 5 }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 2600, delay: phase, easing: Easing.inOut(Easing.sin), useNativeDriver: ND }),
      Animated.timing(v, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: ND }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [phase, v]);
  return <Animated.View style={{ transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [amp, -amp] }) }] }}>{children}</Animated.View>;
}

export function Login({ onDone }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [twoFactor, setTwoFactor] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();

  const submit = async () => {
    if (!email || !password) return setError('Entre ton e-mail et ton mot de passe.');
    setBusy(true); setError('');
    try {
      const { token: t } = await call('/api/auth/login', { email: email.trim(), password, ...(twoFactor ? { code } : {}) });
      await token.set(t);
      await onDone();
    } catch (e) {
      if (e.data?.twoFactor) setTwoFactor(true);
      setError(e.message);
    } finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.night }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Aurora height={520} strength={0.3} />
      <View style={[l.wrap, { paddingTop: insets.top + 44, paddingBottom: insets.bottom + 24 }]}>
        <View style={l.logos}>
          {Object.values(LOGOS).map((src, i) => (
            <Rise key={i} delay={i * 120}><Float phase={i * 500}><Image source={src} style={l.logo} contentFit="contain" /></Float></Rise>
          ))}
        </View>
        <Rise delay={380}><Text style={l.brand}>ONIRIQUE</Text></Rise>
        <Rise delay={460}><P muted style={{ textAlign: 'center', marginBottom: 28 }}>Connecte-toi avec ton compte onirique.store.</P></Rise>
        <Rise delay={540} style={{ gap: 12 }}>
          <Field placeholder="E-mail" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email"
            textContentType="username" value={email} onChangeText={setEmail} returnKeyType="next" accessibilityLabel="E-mail" />
          <Field placeholder="Mot de passe" secureTextEntry autoComplete="password" textContentType="password" value={password}
            onChangeText={setPassword} onSubmitEditing={submit} returnKeyType="go" accessibilityLabel="Mot de passe" />
          {twoFactor && <Field placeholder="Code à 6 chiffres" keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code"
            maxLength={6} value={code} onChangeText={setCode} onSubmitEditing={submit} autoFocus accessibilityLabel="Code de double authentification" />}
          {!!error && <Text style={l.error} accessibilityLiveRegion="polite">{error}</Text>}
          <Button kind="main" label="Se connecter" onPress={submit} busy={busy} style={{ marginTop: 6 }} />
        </Rise>
        <Small style={{ textAlign: 'center', marginTop: 'auto' }}>Pas encore de compte ? Il se crée sur onirique.store.</Small>
      </View>
    </KeyboardAvoidingView>
  );
}

/** Une pastille qui pulse : il y a quelque chose qui attend derrière la porte. */
function Live({ color }) {
  const b = useBreath(900);
  return (
    <View style={{ width: 10, height: 10, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: color, opacity: b.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }), transform: [{ scale: b.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }) }] }} />
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
    </View>
  );
}

/** Une petite flamme qui vacille (la série de jours tenus). */
export function Flame({ color, size = 14 }) {
  const b = useBreath(450);
  return (
    <Animated.View style={{ transformOrigin: 'bottom', transform: [{ scaleY: b.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.12] }) }, { rotate: b.interpolate({ inputRange: [0, 1], outputRange: ['-4deg', '4deg'] }) }] }}>
      <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M12 2c1.5 5 6 6 6 12a6 6 0 0 1-12 0c0-3.5 2.5-5 2.5-8.5C11 7 12 9 12 11c1-2 0-6 0-9z" fill={color} /></Svg>
    </Animated.View>
  );
}

/** Les jours tenus d'affilée, jusqu'à aujourd'hui (aujourd'hui compte s'il est déjà tenu). */
export const streakOf = (week, today) => {
  const days = (week?.days || []).filter((d) => d.day <= today);
  let k = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (d.status === 'ok' || d.status === 'joker' || d.status === 'pause') { if (d.status === 'ok') k++; continue; }
    if (d.day === today) continue;
    break;
  }
  return k;
};

const Pill = ({ children }) => <View style={h.pill}>{children}</View>;

/** Une porte : un panneau en verre teinté, le logo qui flotte devant, un reflet qui passe. */
function Door({ d, i, hint, open, onPress }) {
  const A = useA();
  const { width } = useWindowDimensions();
  const bob = useBreath(2600 + i * 300);
  const first = i === 0;
  return (
    <Rise delay={220 + i * 120} y={30} style={{ flex: 1 }}>
      <Press onPress={onPress} accessibilityLabel={`${d.name}. ${d.line}. ${hint?.text || ''}`} outer={{ flex: 1 }} scaleTo={0.96}
        style={[h.door, { borderColor: first ? A.a(0.45) : 'rgba(255,255,255,0.08)', shadowColor: first ? A.acc : '#000' }]}>
        <LinearGradient colors={first ? [A.a(0.42), 'rgba(20,16,20,0.95)'] : ['rgba(30,24,28,0.96)', 'rgba(16,13,16,0.96)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 30 }]} />
        <View style={[StyleSheet.absoluteFill, { borderRadius: 30, overflow: 'hidden' }]}><Shine width={width} /></View>
        <Animated.View style={{ transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [4, -5] }) }, { rotate: bob.interpolate({ inputRange: [0, 1], outputRange: ['-4deg', '4deg'] }) }, { scale: 1.06 }] }}>
          <Image source={LOGOS[d.key]} style={h.doorLogo} contentFit="contain" />
        </Animated.View>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={h.doorName}>{d.name}</Text>
          <Text style={h.doorLine} numberOfLines={2}>{hint?.line || d.line}</Text>
          {open ? (hint ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 }}>
              {hint.live ? <Live color={A.hi} /> : null}
              <Text style={[h.hint, { color: A.hi }]} numberOfLines={1}>{hint.text}</Text>
            </View>
          ) : null) : <Chip label="Pas inclus" />}
        </View>
        <Text style={h.arrow}>›</Text>
      </Press>
    </Rise>
  );
}

/** L'accueil : trois portes en relief qui oscillent, avec ce qui attend derrière chacune. */
export function Home({ navigation, me }) {
  const insets = useSafeAreaInsets();
  const A = useA();
  const player = usePlayer();
  const rights = me.rights || [];
  const [hints, setHints] = useState({});
  const [today, setToday] = useState({});
  const first = (me.user.name || '').split(/\s+/)[0];

  useEffect(() => {
    const load = () => {
      call('/api/me/sounds').then((d) => {
        const projects = d.projects.filter((p) => p.kind !== 'covers' && p.kind !== 'trash');
        setHints((x) => ({ ...x, Cloud: { text: `${plural(projects.length, 'projet')} · ${plural(projects.reduce((s, p) => s + p.tracks.length, 0), 'titre')}` } }));
      }).catch(() => {});
      if (!rights.includes('cockpit')) return;
      call(`/api/cockpit/pilot?tz=${encodeURIComponent(tz)}`).then((d) => {
        const ready = d.items.filter((i) => i.state === 'ready').length, total = d.items.length + d.done.length;
        setToday((x) => ({ ...x, ready }));
        setHints((x) => ({ ...x, Cockpit: { text: total ? `${d.done.length} / ${total} publiées` : 'Journée à jour', line: ready ? 'Ta promo du jour, prête à poster' : null, live: ready > 0 } }));
      }).catch(() => {});
      call(`/api/cockpit?tz=${encodeURIComponent(tz)}`).then((s) => setToday((x) => ({ ...x, streak: streakOf(s.week, s.today.day) }))).catch(() => {});
      call('/api/cut/library').then((d) => {
        const waiting = d.videos.filter((v) => !v.tiktokAt).length;
        setHints((x) => ({ ...x, Cut: { text: waiting ? `${plural(waiting, 'vidéo')} en attente` : '+ Créer une vidéo', live: waiting > 0 } }));
      }).catch(() => {});
    };
    load();
    return navigation.addListener('focus', load);
  }, [navigation]); // eslint-disable-line

  const doors = [
    { key: 'Cloud', name: 'CLOUD', line: 'Tes sons, tes projets, tes collabs', right: null },
    { key: 'Cockpit', name: 'COCKPIT', line: 'Ta promo du jour', right: 'cockpit' },
    { key: 'Cut', name: 'CUT', line: 'Un son, une phrase, tes fonds : c’est monté', right: 'cockpit' },
  ];
  const hour = new Date().getHours();
  const now = player?.now;
  if (now && !hints.Cloud?.line) hints.Cloud = { ...hints.Cloud, line: `Reprends ${now.track.title}`, live: player.status.playing };
  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <Aurora height={480} strength={0.34} />
      <Dust height={520} />
      <View style={{ flex: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 + (now ? MINI_HEIGHT : 0), paddingHorizontal: 18 }}>
        <View style={h.top}>
          <Text style={h.brand} accessibilityRole="header">ONIRIQUE</Text>
          <Press onPress={() => navigation.navigate('Moi')} hitSlop={10} accessibilityLabel="Réglages et couleur" scaleTo={0.9}>
            <View style={[h.avatarRing, { borderColor: A.acc, shadowColor: A.acc }]}>
              {me.user.avatar ? <Image source={full(me.user.avatar)} style={h.avatar} />
                : <View style={[h.avatar, { backgroundColor: A.lo, alignItems: 'center', justifyContent: 'center' }]}><Text style={h.initialText}>{(first[0] || 'O').toUpperCase()}</Text></View>}
            </View>
          </Press>
        </View>
        <Rise delay={60}><Kicker accent style={{ marginTop: 16 }}>{new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</Kicker></Rise>
        <Rise delay={120}><Text style={h.hello}>{hour < 5 || hour >= 18 ? 'Bonsoir' : 'Salut'}{first ? ` ${first}` : ''}</Text></Rise>
        {(today.streak >= 2 || today.ready > 0) && (
          <Rise delay={170} style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
            {today.streak >= 2 ? <Pill><Flame color={A.hi} /><Text style={h.pillText}>Série de {today.streak} jours</Text></Pill> : null}
            {today.ready > 0 ? <Pill><Text style={h.pillText}>{plural(today.ready, 'TikTok')} à poster</Text></Pill> : null}
          </Rise>
        )}
        <Tilt x={7} y={6} duration={5200} style={{ flex: 1, gap: 14 }}>
          {doors.map((d, i) => (
            <Door key={d.key} d={d} i={i} hint={hints[d.key]} open={!d.right || rights.includes(d.right)} onPress={() => navigation.navigate(d.key)} />
          ))}
        </Tilt>
      </View>
    </View>
  );
}

/** Un interrupteur qui glisse. */
function Toggle({ on, onPress, label }) {
  const A = useA();
  const v = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => { Animated.spring(v, { toValue: on ? 1 : 0, useNativeDriver: false, speed: 16, bounciness: 10 }).start(); }, [on, v]);
  return (
    <Pressable onPress={() => { onPress(); tap(); }} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={label} hitSlop={8}>
      <Animated.View style={[r.toggle, { backgroundColor: v.interpolate({ inputRange: [0, 1], outputRange: ['rgba(255,255,255,0.16)', A.acc] }) }]}>
        <Animated.View style={[r.knob, { transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }] }]} />
      </Animated.View>
    </Pressable>
  );
}

/** Les réglages : le compte dans une sphère de sa couleur, la couleur (la même que sur le site), les vibrations, l'abonnement. */
export function Me({ me, onLogout, onAccent }) {
  const A = useA();
  const toast = useToast();
  const sub = me.subscription;
  const [busy, setBusy] = useState(false);
  const [feel, setFeelState] = useState(feelOn());
  const player = usePlayer();
  const first = (me.user.name || '').split(/\s+/)[0];
  const float = useBreath(2600);
  const current = CHOICES.find(([hex]) => hex === A.hex);
  const logout = async () => {
    setBusy(true);
    player?.stop();
    await call('/api/auth/logout', {}).catch(() => {});
    await token.clear();
    onLogout();
  };
  const pick = async (hex, name) => {
    if (hex === A.hex) return;
    try { await onAccent(hex); toast(`${name} : sur l’appli et sur le site`); } catch (e) { toast(e.message, true); }
  };
  const vibrations = () => { const on = !feel; setFeel(on); setFeelState(on); store.set('onirique-vibrations', on ? 'oui' : 'non').catch(() => {}); if (on) buzz(); };
  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <Aurora height={420} strength={0.36} />
      <Page style={{ backgroundColor: 'transparent' }}>
        <Rise style={{ alignItems: 'center', gap: 8, paddingTop: 6 }}>
          <View style={{ width: 230, height: 176, alignItems: 'center', justifyContent: 'center' }}>
            <OrbitRing size={210} color={A.a(0.7)} />
            <Animated.View style={{ transform: [{ translateY: float.interpolate({ inputRange: [0, 1], outputRange: [5, -6] }) }] }}>
              <Sphere size={128} hex={A.hex} style={{ shadowColor: A.acc, shadowOpacity: 0.7, shadowRadius: 30, shadowOffset: { width: 0, height: 14 } }}>
                {me.user.avatar ? <Image source={full(me.user.avatar)} style={r.avatarImg} /> : <Text style={r.initial}>{(first[0] || 'O').toUpperCase()}</Text>}
              </Sphere>
            </Animated.View>
          </View>
          <Text style={r.name}>{me.user.name}</Text>
          <Small>{me.user.email}</Small>
        </Rise>
        <Rise delay={80}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Kicker>Couleur du compte</Kicker>
              <Text style={{ fontFamily: F.semi, fontSize: 14, color: A.hi }}>{current ? current[1] : 'Personnalisée'}</Text>
            </View>
            <View style={r.swatches} accessibilityRole="radiogroup">
              {CHOICES.map(([hex, name]) => <Swatch key={hex} hex={hex} name={name} on={hex === A.hex} onPress={() => pick(hex, name)} />)}
            </View>
            <Small>La même que sur onirique.store : la changer ici la change aussi sur le site, et inversement.</Small>
          </Card>
        </Rise>
        <Rise delay={140}>
          <Card style={{ paddingVertical: 6 }}>
            <View style={r.line}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={r.lineTitle}>Vibrations</Text>
                <Small>Un petit retour à chaque geste</Small>
              </View>
              <Toggle on={feel} onPress={vibrations} label="Vibrations" />
            </View>
          </Card>
        </Rise>
        <Rise delay={200}>
          <Card>
            <Kicker>Abonnement</Kicker>
            <P style={{ color: C.bone }}>{sub && sub.status === 'active' ? sub.planName : 'Aucun abonnement en cours'}</P>
            {sub?.status === 'active' && sub.currentPeriodEnd ? <Small>{sub.cancelAtPeriodEnd ? 'Se termine' : 'Se renouvelle'} le {new Date(sub.currentPeriodEnd).toLocaleDateString('fr-FR')}</Small> : null}
          </Card>
        </Rise>
        {me.licenses.length > 0 && (
          <Rise delay={250}>
            <Card style={{ paddingVertical: 6 }}>
              <Kicker style={{ paddingTop: 10 }}>Mes plugins</Kicker>
              {me.licenses.map((lic, i) => <Row key={lic.id} title={lic.productName} detail={lic.type === 'trial' ? 'Essai' : null} last={i === me.licenses.length - 1} />)}
            </Card>
          </Rise>
        )}
        <Button label="Se déconnecter" onPress={logout} busy={busy} />
      </Page>
    </View>
  );
}

/** Une couleur du compte : une petite sphère qui se soulève quand on la choisit. */
function Swatch({ hex, name, on, onPress }) {
  const v = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => { Animated.spring(v, { toValue: on ? 1 : 0, useNativeDriver: ND, speed: 16, bounciness: 12 }).start(); }, [on, v]);
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={name} hitSlop={4} style={r.sw}>
      <Animated.View style={[r.ring, { borderColor: hex, opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }]} />
      <Animated.View style={{ transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }] }}>
        <Sphere size={30} hex={hex} />
      </Animated.View>
    </Pressable>
  );
}

const l = StyleSheet.create({
  wrap: { flex: 1, paddingHorizontal: 24 },
  logos: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginBottom: 22 },
  logo: { width: 58, height: 58 },
  brand: { fontFamily: F.display, fontSize: 36, letterSpacing: 4, color: C.bone, textAlign: 'center', marginBottom: 8 },
  error: { color: C.emberHi, fontSize: 15, lineHeight: 21 },
});
const h = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 48 },
  brand: { fontFamily: F.display, fontSize: 17, letterSpacing: 3, color: C.bone },
  avatarRing: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.8, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } },
  avatar: { width: 38, height: 38, borderRadius: 19 },
  initialText: { fontFamily: F.display, fontSize: 15, color: C.bone },
  hello: { fontFamily: F.display, fontSize: 30, lineHeight: 38, color: C.bone, marginTop: 4, marginBottom: 12 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  pillText: { fontFamily: F.semi, fontSize: 13, color: C.bone },
  door: { flex: 1, minHeight: 112, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, borderRadius: 30, borderWidth: 1,
    shadowOpacity: 0.55, shadowRadius: 26, shadowOffset: { width: 0, height: 18 }, elevation: 10 },
  doorLogo: { width: 78, height: 78 },
  doorName: { fontFamily: F.display, fontSize: 23, letterSpacing: 1.6, color: C.bone },
  doorLine: { fontSize: 14.5, lineHeight: 20, color: C.text },
  hint: { fontFamily: F.mono, fontSize: 12 },
  arrow: { fontSize: 30, color: C.muted, marginTop: -4 },
});
const r = StyleSheet.create({
  avatarImg: { width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: 'rgba(255,255,255,0.5)' },
  initial: { fontFamily: F.display, fontSize: 44, color: '#fff', textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 12 },
  name: { fontFamily: F.display, fontSize: 21, color: C.bone },
  swatches: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  sw: { width: 34, height: 40, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 38, height: 38, borderRadius: 19, borderWidth: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  lineTitle: { fontFamily: F.semi, fontSize: 15.5, color: C.bone },
  toggle: { width: 50, height: 30, borderRadius: 15, padding: 3 },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#fff' },
});
