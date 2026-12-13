// L'entrée de l'appli : la connexion, l'accueil à trois portes (CLOUD, COCKPIT, CUT) et les réglages du compte.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { call, full, token, tz } from '../api';
import { Button, C, CHOICES, Card, Chip, F, Field, Kicker, ND, P, Page, Press, Rise, Row, Small, plural, tap, useA, useBreath, useToast } from '../ui';
import { Aurora } from '../fx';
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

/** L'accueil : trois grandes portes, avec ce qui attend derrière chacune. */
export function Home({ navigation, me }) {
  const insets = useSafeAreaInsets();
  const A = useA();
  const player = usePlayer();
  const rights = me.rights || [];
  const [hints, setHints] = useState({});
  const first = (me.user.name || '').split(/\s+/)[0];

  useEffect(() => {
    const load = () => {
      call('/api/me/sounds').then((d) => {
        const projects = d.projects.filter((p) => p.kind !== 'covers' && p.kind !== 'trash');
        setHints((h) => ({ ...h, Cloud: { text: `${plural(projects.length, 'projet')} · ${plural(projects.reduce((s, p) => s + p.tracks.length, 0), 'titre')}` } }));
      }).catch(() => {});
      if (!rights.includes('cockpit')) return;
      call(`/api/cockpit/pilot?tz=${encodeURIComponent(tz)}`).then((d) => {
        const ready = d.items.filter((i) => i.state === 'ready').length;
        setHints((h) => ({ ...h, Cockpit: { text: ready ? `${plural(ready, 'vidéo')} à publier` : d.items.length ? 'L’atelier monte tes vidéos' : 'Journée à jour', live: ready > 0 } }));
      }).catch(() => {});
      call('/api/cut/library').then((d) => {
        const waiting = d.videos.filter((v) => !v.tiktokAt).length;
        setHints((h) => ({ ...h, Cut: { text: waiting ? `${plural(waiting, 'vidéo')} en attente` : plural(d.videos.length, 'vidéo'), live: waiting > 0 } }));
      }).catch(() => {});
    };
    load();
    return navigation.addListener('focus', load);
  }, [navigation]); // eslint-disable-line

  const doors = [
    { key: 'Cloud', name: 'CLOUD', line: 'Tes sons, tes projets, tes collabs', right: null },
    { key: 'Cockpit', name: 'COCKPIT', line: 'Ta promo du jour, prête à poster', right: 'cockpit' },
    { key: 'Cut', name: 'CUT', line: 'Tes TikTok, montés depuis tes fonds', right: 'cockpit' },
  ];
  const hour = new Date().getHours();
  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <Aurora height={460} strength={0.26} />
      <View style={{ flex: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 + (player?.now ? MINI_HEIGHT : 0), paddingHorizontal: 18 }}>
        <View style={h.top}>
          <Text style={h.brand} accessibilityRole="header">ONIRIQUE</Text>
          <Press onPress={() => navigation.navigate('Moi')} hitSlop={10} accessibilityLabel="Réglages et compte" scaleTo={0.9}>
            {me.user.avatar ? <Image source={full(me.user.avatar)} style={[h.avatar, { borderColor: A.a(0.6) }]} />
              : <View style={[h.avatar, { backgroundColor: A.lo, borderColor: A.a(0.6), alignItems: 'center', justifyContent: 'center' }]}><Text style={h.initialText}>{(first[0] || 'O').toUpperCase()}</Text></View>}
          </Press>
        </View>
        <Rise delay={60}><Kicker accent style={{ marginTop: 18 }}>{new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</Kicker></Rise>
        <Rise delay={120}><Text style={h.hello}>{hour < 5 || hour >= 18 ? 'Bonsoir' : 'Salut'}{first ? ` ${first}` : ''}</Text></Rise>
        <View style={{ flex: 1, gap: 12 }}>
          {doors.map((d, i) => {
            const open = !d.right || rights.includes(d.right), hint = hints[d.key];
            return (
              <Rise key={d.key} delay={200 + i * 110} style={{ flex: 1 }}>
                <Press onPress={() => navigation.navigate(d.key)} accessibilityLabel={`${d.name}. ${d.line}. ${hint?.text || ''}`} style={[h.door, { borderColor: A.a(0.22) }]} outer={{ flex: 1 }} scaleTo={0.975}>
                  <LinearGradient colors={[A.a(0.16), 'rgba(255,255,255,0.025)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <LinearGradient colors={['transparent', A.aHi(0.55), 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={h.glowLine} />
                  <Float phase={i * 700} amp={3}><Image source={LOGOS[d.key]} style={h.doorLogo} contentFit="contain" /></Float>
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <Text style={h.doorName}>{d.name}</Text>
                    <Text style={h.doorLine} numberOfLines={2}>{d.line}</Text>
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
          })}
        </View>
      </View>
    </View>
  );
}

/** Les réglages : le compte, la couleur de l'appli (la même que sur le site), l'abonnement, les plugins. */
export function Me({ me, onLogout, onAccent }) {
  const A = useA();
  const toast = useToast();
  const sub = me.subscription;
  const [busy, setBusy] = useState(false);
  const player = usePlayer();
  const first = (me.user.name || '').split(/\s+/)[0];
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
  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <Aurora height={360} strength={0.24} />
      <Page style={{ backgroundColor: 'transparent' }}>
        <Rise style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
          {me.user.avatar ? <Image source={full(me.user.avatar)} style={[r.avatar, { borderColor: A.acc }]} />
            : <View style={[r.avatar, { backgroundColor: A.lo, borderColor: A.acc }]}><Text style={r.initial}>{(first[0] || 'O').toUpperCase()}</Text></View>}
          <Text style={r.name}>{me.user.name}</Text>
          <Small>{me.user.email}</Small>
        </Rise>
        <Rise delay={80}>
          <Card>
            <Kicker>Couleur de l’appli</Kicker>
            <View style={r.swatches}>
              {CHOICES.map(([hex, name]) => <Swatch key={hex} hex={hex} name={name} on={hex === A.hex} onPress={() => pick(hex, name)} />)}
            </View>
            <Small>La même que sur onirique.store : la changer ici la change aussi sur le site, et inversement.</Small>
          </Card>
        </Rise>
        <Rise delay={140}>
          <Card>
            <Kicker>Abonnement</Kicker>
            <P style={{ color: C.bone }}>{sub && sub.status === 'active' ? sub.planName : 'Aucun abonnement en cours'}</P>
            {sub?.status === 'active' && sub.currentPeriodEnd ? <Small>{sub.cancelAtPeriodEnd ? 'Se termine' : 'Se renouvelle'} le {new Date(sub.currentPeriodEnd).toLocaleDateString('fr-FR')}</Small> : null}
          </Card>
        </Rise>
        {me.licenses.length > 0 && (
          <Rise delay={200}>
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

function Swatch({ hex, name, on, onPress }) {
  const v = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => { Animated.spring(v, { toValue: on ? 1 : 0, useNativeDriver: ND, speed: 16, bounciness: 10 }).start(); }, [on, v]);
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={name} style={{ alignItems: 'center', gap: 6, width: '20%', paddingVertical: 4 }}>
      <Animated.View style={[r.ring, { borderColor: hex, opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }] }]} />
      <View style={[r.swatch, { backgroundColor: hex }]}>{on ? <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>✓</Text> : null}</View>
      <Text style={[r.swName, on && { color: C.bone }]} numberOfLines={1}>{name}</Text>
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
  brand: { fontFamily: F.display, fontSize: 17, letterSpacing: 2.6, color: C.bone },
  avatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5 },
  initialText: { fontFamily: F.display, fontSize: 15, color: C.bone },
  hello: { fontFamily: F.display, fontSize: 30, lineHeight: 38, color: C.bone, marginTop: 4, marginBottom: 18 },
  door: { flex: 1, minHeight: 112, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 18, borderRadius: 28, borderWidth: 1, overflow: 'hidden', backgroundColor: C.deep },
  glowLine: { position: 'absolute', top: 0, left: 20, right: 20, height: 1 },
  doorLogo: { width: 76, height: 76 },
  doorName: { fontFamily: F.display, fontSize: 23, letterSpacing: 1.6, color: C.bone },
  doorLine: { fontSize: 14.5, lineHeight: 20, color: C.text },
  hint: { fontFamily: F.mono, fontSize: 12 },
  arrow: { fontSize: 30, color: C.muted, marginTop: -4 },
});
const r = StyleSheet.create({
  avatar: { width: 84, height: 84, borderRadius: 42, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  initial: { fontFamily: F.display, fontSize: 30, color: C.bone },
  name: { fontFamily: F.display, fontSize: 20, color: C.bone },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, marginHorizontal: -4 },
  ring: { position: 'absolute', top: -1, width: 50, height: 50, borderRadius: 25, borderWidth: 2 },
  swatch: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  swName: { fontFamily: F.semi, fontSize: 11.5, color: C.haze },
});
