import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { call, full, token, tz } from '../api';
import { Button, C, Card, Chip, F, Field, H1, Kicker, P, Page, Row, Small, plural, tap } from '../ui';
import { usePlayer, MINI_HEIGHT } from '../player';

const LOGOS = { Cloud: require('../assets/cloud.png'), Cockpit: require('../assets/cockpit.png'), Cut: require('../assets/cut.png') };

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
      <View style={[l.wrap, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }]}>
        <View style={l.logos}>
          {Object.values(LOGOS).map((src, i) => <Image key={i} source={src} style={l.logo} contentFit="contain" />)}
        </View>
        <Text style={l.brand}>ONIRIQUE</Text>
        <P muted style={{ textAlign: 'center', marginBottom: 28 }}>Connecte-toi avec ton compte onirique.store.</P>
        <View style={{ gap: 12 }}>
          <Field placeholder="E-mail" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email"
            textContentType="username" value={email} onChangeText={setEmail} returnKeyType="next" accessibilityLabel="E-mail" />
          <Field placeholder="Mot de passe" secureTextEntry autoComplete="password" textContentType="password" value={password}
            onChangeText={setPassword} onSubmitEditing={submit} returnKeyType="go" accessibilityLabel="Mot de passe" />
          {twoFactor && <Field placeholder="Code à 6 chiffres" keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code"
            maxLength={6} value={code} onChangeText={setCode} onSubmitEditing={submit} autoFocus accessibilityLabel="Code de double authentification" />}
          {!!error && <Text style={l.error} accessibilityLiveRegion="polite">{error}</Text>}
          <Button kind="main" label="Se connecter" onPress={submit} busy={busy} style={{ marginTop: 6 }} />
        </View>
        <Small style={{ textAlign: 'center', marginTop: 'auto' }}>Pas encore de compte ? Il se crée sur onirique.store.</Small>
      </View>
    </KeyboardAvoidingView>
  );
}

/** L'accueil : trois grandes portes, avec ce qui attend derrière chacune. */
export function Home({ navigation, me }) {
  const insets = useSafeAreaInsets();
  const player = usePlayer();
  const rights = me.rights || [];
  const [hints, setHints] = useState({});
  const first = (me.user.name || '').split(/\s+/)[0];

  useEffect(() => {
    const load = () => {
      if (rights.includes('cockpit')) {
        call(`/api/cockpit/pilot?tz=${encodeURIComponent(tz)}`).then((d) => {
          const ready = d.items.filter((i) => i.state === 'ready').length;
          setHints((h) => ({ ...h, Cockpit: ready ? `${plural(ready, 'vidéo')} à publier` : d.items.length ? 'L’atelier monte tes vidéos' : 'Journée à jour' }));
        }).catch(() => {});
        call('/api/cut/library').then((d) => {
          const waiting = d.videos.filter((v) => !v.tiktokAt).length;
          setHints((h) => ({ ...h, Cut: waiting ? `${plural(waiting, 'vidéo')} pas encore publiée${waiting > 1 ? 's' : ''}` : `${plural(d.videos.length, 'vidéo')}` }));
        }).catch(() => {});
      }
    };
    load();
    return navigation.addListener('focus', load);
  }, [navigation]); // eslint-disable-line

  const doors = [
    { key: 'Cloud', name: 'CLOUD', line: 'Tes sons, tes projets, tes collabs', right: null },
    { key: 'Cockpit', name: 'COCKPIT', line: 'Ta promo du jour, prête à poster', right: 'cockpit' },
    { key: 'Cut', name: 'CUT', line: 'Tes vidéos montées et tes fonds', right: 'cockpit' },
  ];
  return (
    <View style={{ flex: 1, backgroundColor: C.night, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 + (player?.now ? MINI_HEIGHT : 0), paddingHorizontal: 18 }}>
      <View style={h.top}>
        <Text style={h.brand} accessibilityRole="header">ONIRIQUE</Text>
        <Pressable onPress={() => { tap(); navigation.navigate('Moi'); }} hitSlop={10} accessibilityRole="button" accessibilityLabel="Mon compte">
          {me.user.avatar ? <Image source={full(me.user.avatar)} style={h.avatar} /> : <View style={[h.avatar, h.initial]}><Text style={h.initialText}>{(first[0] || 'O').toUpperCase()}</Text></View>}
        </Pressable>
      </View>
      <Kicker style={{ marginTop: 18 }}>{new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</Kicker>
      <H1 style={{ marginTop: 6, marginBottom: 18 }}>{first ? `Salut ${first}` : 'Salut'}</H1>
      <View style={{ flex: 1, gap: 12 }}>
        {doors.map((d) => {
          const open = !d.right || rights.includes(d.right);
          return (
            <Pressable key={d.key} onPress={() => { tap(); navigation.navigate(d.key); }} accessibilityRole="button"
              accessibilityLabel={`${d.name}. ${d.line}. ${hints[d.key] || ''}`}
              style={({ pressed }) => [h.door, pressed && { transform: [{ scale: 0.985 }], backgroundColor: C.glassHi }]}>
              <View style={h.glowLine} />
              <Image source={LOGOS[d.key]} style={h.doorLogo} contentFit="contain" />
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <Text style={h.doorName}>{d.name}</Text>
                <Text style={h.doorLine} numberOfLines={2}>{d.line}</Text>
                {open ? (hints[d.key] ? <Text style={h.hint} numberOfLines={1}>{hints[d.key]}</Text> : null) : <Chip label="Pas inclus" />}
              </View>
              <Text style={h.arrow}>›</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Me({ me, onLogout }) {
  const sub = me.subscription;
  const [busy, setBusy] = useState(false);
  const player = usePlayer();
  const logout = async () => {
    setBusy(true);
    player?.stop();
    await call('/api/auth/logout', {}).catch(() => {});
    await token.clear();
    onLogout();
  };
  return (
    <Page>
      <Card>
        <Text style={{ fontFamily: F.display, fontSize: 18, color: C.bone }}>{me.user.name}</Text>
        <Small>{me.user.email}</Small>
      </Card>
      <Card>
        <Kicker>Abonnement</Kicker>
        <P>{sub && sub.status === 'active' ? sub.planName : 'Aucun abonnement en cours'}</P>
        {sub?.status === 'active' && sub.currentPeriodEnd ? <Small>{sub.cancelAtPeriodEnd ? 'Se termine' : 'Se renouvelle'} le {new Date(sub.currentPeriodEnd).toLocaleDateString('fr-FR')}</Small> : null}
      </Card>
      {me.licenses.length > 0 && (
        <Card>
          <Kicker>Mes plugins</Kicker>
          {me.licenses.map((lic, i) => <Row key={lic.id} title={lic.productName} detail={lic.type === 'trial' ? 'Essai' : null} last={i === me.licenses.length - 1} />)}
        </Card>
      )}
      <Button label="Se déconnecter" onPress={logout} busy={busy} />
    </Page>
  );
}

const l = StyleSheet.create({
  wrap: { flex: 1, paddingHorizontal: 24 },
  logos: { flexDirection: 'row', justifyContent: 'center', gap: 14, marginBottom: 22 },
  logo: { width: 54, height: 54 },
  brand: { fontFamily: F.display, fontSize: 34, letterSpacing: 4, color: C.bone, textAlign: 'center', marginBottom: 8 },
  error: { color: C.emberHi, fontSize: 15, lineHeight: 21 },
});
const h = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 48 },
  brand: { fontFamily: F.display, fontSize: 17, letterSpacing: 2.6, color: C.bone },
  avatar: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: C.lineStrong },
  initial: { backgroundColor: C.blood, alignItems: 'center', justifyContent: 'center' },
  initialText: { fontFamily: F.display, fontSize: 15, color: C.bone },
  door: { flex: 1, minHeight: 110, maxHeight: 190, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 18, borderRadius: 26,
    backgroundColor: C.glass, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  glowLine: { position: 'absolute', top: 0, left: 24, right: 24, height: 1, backgroundColor: 'rgba(255,142,154,0.35)' },
  doorLogo: { width: 72, height: 72 },
  doorName: { fontFamily: F.display, fontSize: 22, letterSpacing: 1.5, color: C.bone },
  doorLine: { fontSize: 14.5, lineHeight: 20, color: C.text },
  hint: { fontFamily: F.mono, fontSize: 12, color: C.emberHi, marginTop: 2 },
  arrow: { fontSize: 30, color: C.muted, marginTop: -4 },
});
