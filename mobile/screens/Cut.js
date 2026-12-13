// CUT sur téléphone : créer un TikTok en quatre gestes (le son, la phrase qui ouvre, les fonds, l'aperçu), l'atelier du
// serveur le monte dans le style des derniers montages ; retrouver ses vidéos, les envoyer vers TikTok ou Instagram ;
// nourrir sa banque de fonds avec la galerie. Le montage plan par plan reste sur ordinateur.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { call, copy, full, shareVideo, upload } from '../api';
import { Button, C, Card, Chip, Empty, F, Failed, Field, H1, H2, Kicker, Loading, ND, P, Page, Press, Rise, Segments, Small, buzz, plural, shared, since, tap, useA, useBreath, useToast } from '../ui';
import { Aurora, Fade, Orbit, Shine, Sphere, Tilt, useSpin } from '../fx';

const library = shared('/api/cut/library');
const useLibrary = () => library.use(call);
const confirm = (title, text, ok) => (Platform.OS === 'web' ? Promise.resolve(window.confirm(`${title}\n\n${text}`))
  : new Promise((done) => Alert.alert(title, text, [{ text: 'Annuler', style: 'cancel', onPress: () => done(false) }, { text: ok, style: 'destructive', onPress: () => done(true) }])));
const mb = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1).replace('.', ',')} Go` : `${Math.round(b / 1024 ** 2)} Mo`);
const isImage = (b) => b.type.startsWith('image/');

/** Les commandes à l'atelier : relues toutes les 20 s tant qu'une vidéo se monte. */
function useOrders() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = () => call('/api/cut/commande').then((d) => { setData(d); setError(null); return d; }, setError);
  useEffect(() => { load(); }, []);
  const waiting = data?.orders.some((o) => o.status === 'demandee' || o.status === 'en cours');
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(() => load().then((d) => { if (d?.orders.some((o) => o.status === 'prete')) library.reload(call); }), 20_000);
    return () => clearInterval(t);
  }, [waiting]); // eslint-disable-line
  return { data, error, load };
}

export function Cut({ navigation }) {
  const [tab, setTab] = useState('videos');
  const orders = useOrders();
  useEffect(() => navigation.addListener('focus', () => { orders.load(); library.reload(call).catch(() => {}); }), [navigation]); // eslint-disable-line
  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <Aurora height={380} strength={0.22} />
      <Page onRefresh={() => Promise.all([library.reload(call), orders.load()])} style={{ backgroundColor: 'transparent' }}>
        <CreateCard onPress={() => navigation.navigate('Creer')} orders={orders.data} />
        <Orders data={orders.data} navigation={navigation} />
        <Rise delay={120}><Segments value={tab} onChange={setTab} items={[['videos', 'Mes vidéos'], ['fonds', 'Mes fonds']]} /></Rise>
        {tab === 'videos' ? <Videos navigation={navigation} /> : <Backgrounds />}
      </Page>
    </View>
  );
}

/** Le grand bouton « Créer une vidéo » : un reflet qui passe, une pastille qui respire. */
function CreateCard({ onPress, orders }) {
  const A = useA();
  const b = useBreath(1500);
  const off = orders && !orders.atelier;
  return (
    <Rise>
      <Tilt x={7} y={5} duration={5200}>
      <Press onPress={onPress} style={[c.create, { borderColor: A.a(0.5) }]} accessibilityLabel="Créer une vidéo TikTok" scaleTo={0.97}>
        <LinearGradient colors={[A.a(0.55), A.aLo(0.9)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <Shine width={420} />
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={c.createKicker}>{off ? 'Atelier éteint' : 'Nouveau TikTok'}</Text>
          <Text style={c.createTitle}>Créer une vidéo</Text>
          <Text style={c.createLine}>Un son, une phrase, tes fonds : l’atelier la monte pour toi.</Text>
        </View>
        <Animated.View style={[c.plus, { transform: [{ scale: b.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] }]}>
          <Text style={{ color: A.acc, fontSize: 30, lineHeight: 34, fontWeight: '300' }}>+</Text>
        </Animated.View>
      </Press>
      </Tilt>
    </Rise>
  );
}

/** Une pellicule qui défile : l'atelier travaille. */
function Film({ height = 22 }) {
  const A = useA();
  const t = useSpin(1800);
  return (
    <View style={{ height, overflow: 'hidden', borderRadius: 4, marginTop: 8, backgroundColor: 'rgba(0,0,0,0.35)' }}>
      <Animated.View style={{ flexDirection: 'row', gap: 4, paddingVertical: 4, transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, -36] }) }] }}>
        {Array.from({ length: 16 }, (_, i) => <View key={i} style={{ width: 32, height: height - 8, borderRadius: 3, backgroundColor: i % 3 === 0 ? A.a(0.7) : A.a(0.28) }} />)}
      </Animated.View>
    </View>
  );
}

const ORDER = { demandee: 'En file d’attente', 'en cours': 'L’atelier la monte', prete: 'Prête', echec: 'Pas montée', annulee: 'Annulée' };
function Orders({ data, navigation }) {
  const A = useA();
  const list = (data?.orders || []).filter((o) => o.status !== 'annulee' && (o.status !== 'prete' || o.createdAt > Date.now() - 864e5)).slice(0, 4);
  if (!list.length) return null;
  return (
    <Rise delay={60} style={{ gap: 10 }}>
      {list.map((o) => {
        const busy = o.status === 'demandee' || o.status === 'en cours';
        return (
          <Press key={o.id} disabled={o.status !== 'prete'} onPress={() => navigation.navigate('Video', { id: o.videoId })} style={[c.order, o.status === 'prete' && { borderColor: A.a(0.5) }]}
            accessibilityLabel={`${ORDER[o.status]} : ${o.phrase}`}>
            {busy ? <Shine width={420} /> : null}
            <View style={[c.orderIcon, { backgroundColor: o.status === 'echec' ? 'rgba(229,56,74,0.16)' : A.a(0.16) }]}>
              <Text style={{ color: o.status === 'echec' ? C.emberHi : A.hi, fontSize: 18 }}>{o.status === 'prete' ? '✓' : o.status === 'echec' ? '!' : '✂'}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[c.orderState, { color: o.status === 'echec' ? C.emberHi : A.hi }]}>{ORDER[o.status]}</Text>
              <Text style={c.orderText} numberOfLines={1}>« {o.phrase} »</Text>
              {o.status === 'echec' && o.error ? <Small numberOfLines={2}>{o.error}</Small> : busy ? <><Small>Quelques minutes. Elle arrivera dans Mes vidéos.</Small><Film /></> : null}
            </View>
            {o.status === 'prete' ? <Text style={{ color: C.muted, fontSize: 24 }}>›</Text> : null}
          </Press>
        );
      })}
    </Rise>
  );
}

function Videos({ navigation }) {
  const A = useA();
  const { data, error, reload } = useLibrary();
  const { width } = useWindowDimensions();
  const [filter, setFilter] = useState('todo');
  const [song, setSong] = useState('');
  const list = useMemo(() => (data?.videos || [])
    .filter((v) => (filter === 'todo' ? !v.tiktokAt : filter === 'done' ? !!v.tiktokAt : true))
    .filter((v) => !song || v.song === song), [data, filter, song]);
  if (!data) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  const songs = [...new Map(data.videos.filter((v) => v.song && v.songTitle).map((v) => [v.song, v.songTitle])).entries()];
  const tile = (width - 36 - 12) / 2;

  return (
    <>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {[['todo', `À publier · ${data.videos.filter((v) => !v.tiktokAt).length}`], ['done', 'Publiées'], ['all', 'Toutes']].map(([k, label]) => (
          <Pill key={k} label={label} on={filter === k} onPress={() => setFilter(k)} />
        ))}
      </View>
      {songs.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -18 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 18 }}>
          {[['', 'Tous les sons'], ...songs].map(([k, label]) => <Pill key={k || 'all'} label={label} on={song === k} onPress={() => setSong(k)} />)}
        </ScrollView>
      )}
      {list.length === 0 ? (
        <Empty title={filter === 'todo' ? 'Tout est publié' : 'Aucune vidéo'} text="Crée une vidéo avec le bouton du haut : l’atelier la monte et elle arrive ici." />
      ) : (
        <View style={c.grid}>
          {list.map((v, i) => (
            <Rise key={v.id} delay={Math.min(i, 8) * 50} style={{ width: tile }}>
              <Press onPress={() => navigation.navigate('Video', { id: v.id })} accessibilityLabel={`${v.name}${v.tiktokAt ? ', publiée' : ''}`}>
                <View style={[c.poster, { width: tile, height: tile * 16 / 9, transform: [{ perspective: 800 }, { rotateY: i % 2 ? '-6deg' : '6deg' }] }]}>
                  <Text style={c.ph}>▶</Text>
                  <Image source={full(v.poster)} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} recyclingKey={String(v.id)} />
                  <Fade from="transparent" to="rgba(9,8,10,0.8)" style={{ top: '55%' }} />
                  {v.tiktokAt ? <View style={[c.badge, { backgroundColor: 'rgba(30,110,70,0.9)' }]}><Text style={c.badgeText}>✓ Publiée</Text></View>
                    : v.scheduledDay ? <View style={[c.badge, { backgroundColor: A.a(0.9) }]}><Text style={[c.badgeText, { color: A.on }]}>{new Date(`${v.scheduledDay}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })}</Text></View> : null}
                  <Text style={c.posterName} numberOfLines={2}>{v.name}</Text>
                </View>
                {!!v.songTitle && <Small numberOfLines={1} style={{ marginTop: 6 }}>{v.songTitle}</Small>}
              </Press>
            </Rise>
          ))}
        </View>
      )}
    </>
  );
}

function Pill({ label, on, onPress }) {
  const A = useA();
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={[c.pill, on && { borderColor: A.acc, backgroundColor: A.a(0.16) }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[c.pillText, on && { color: C.bone }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function Video({ route, navigation }) {
  const { data, error, reload } = useLibrary();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const v = data?.videos.find((x) => x.id === route.params.id);
  const [caption, setCaption] = useState(v?.caption || '');
  const [busy, setBusy] = useState('');
  const player = useVideoPlayer(v ? full(v.url) : null, (p) => { p.loop = true; p.play(); });
  useEffect(() => { if (v) setCaption(v.caption); }, [v?.id]); // eslint-disable-line

  if (!data) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  if (!v) return <Empty title="Vidéo introuvable" text="Elle a peut-être été supprimée." />;
  const vh = Math.min(height * 0.66, width * 16 / 9);
  const run = (key, fn, done) => async () => { setBusy(key); try { if (await fn() !== false && done) { buzz(); toast(done); } } catch (e) { if (!/cancel/i.test(e.message)) toast(e.message, true); } finally { setBusy(''); } };

  const share = run('share', async () => { if (caption.trim()) await copy(caption.trim()); player.pause(); await shareVideo(v.downloadUrl || v.url, `${v.name}.mp4`); }, caption.trim() ? 'Description copiée' : null);
  const save = run('caption', () => call(`/api/cut/library/${v.id}`, { caption }, 'PATCH').then(reload), 'Description gardée');
  const posted = run('posted', async () => { await call(`/api/cockpit/pilot/${v.id}/posted`, {}); await reload(); }, 'Notée comme publiée');
  const remove = run('remove', async () => {
    if (!await confirm('Supprimer cette vidéo ?', 'Seul ce fichier part : les fonds et les clips dont elle est faite restent.', 'Supprimer')) return false;
    await call(`/api/cut/library/${v.id}`, null, 'DELETE');
    await reload();
    navigation.goBack();
  }, 'Vidéo supprimée');

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.night }} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }} keyboardShouldPersistTaps="handled">
      <View style={{ height: vh, backgroundColor: '#000' }}>
        <Image source={full(v.poster)} style={StyleSheet.absoluteFill} blurRadius={30} contentFit="cover" />
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />
        <Fade from="transparent" to={C.night} style={{ top: vh * 0.82 }} />
      </View>
      <View style={{ padding: 18, gap: 16, marginTop: -10 }}>
        <Rise style={{ gap: 8 }}>
          <H1 style={{ fontSize: 21, lineHeight: 27 }}>{v.name}</H1>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {v.tiktokAt ? <Chip label={`Publiée ${since(v.tiktokAt)}`} tone="ok" /> : <Chip label="Pas encore publiée" tone="ember" />}
            {v.songTitle ? <Chip label={v.songTitle} /> : null}
            {v.origin === 'cockpit' && <Chip label="Atelier" />}
          </View>
        </Rise>
        <Rise delay={60}><Button kind="main" icon="↗" label="Envoyer vers TikTok, Insta…" onPress={share} busy={busy === 'share'}><Shine /></Button></Rise>
        <Rise delay={110}>
          <Card>
            <Field label="Description" value={caption} onChangeText={setCaption} multiline placeholder="Sans description" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button style={{ flex: 1 }} small label="Copier" onPress={run('copy', () => copy(caption), 'Copiée')} disabled={!caption.trim()} />
              <Button style={{ flex: 1 }} small label="Garder" onPress={save} busy={busy === 'caption'} disabled={caption === v.caption} />
            </View>
          </Card>
        </Rise>
        {!v.tiktokAt && <Button label="Je l’ai publiée sur TikTok" icon="✓" onPress={posted} busy={busy === 'posted'} />}
        <Small style={{ textAlign: 'center' }}>{[plural(Math.round(v.duration || 0), 'seconde'), mb(v.size || 0), `montée ${since(v.createdAt)}`].join(' · ')}</Small>
        <Button kind="quiet" label="Supprimer la vidéo" onPress={remove} busy={busy === 'remove'} style={{ opacity: 0.8 }} />
      </View>
    </ScrollView>
  );
}

function Backgrounds() {
  const A = useA();
  const toast = useToast();
  const { width } = useWindowDimensions();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [folder, setFolder] = useState(null);
  const [sending, setSending] = useState('');
  const [open, setOpen] = useState(null);
  const load = () => call('/api/cut/backgrounds').then((d) => { setData(d); setError(null); }, setError);
  useEffect(() => { load(); }, []);
  const fill = useRef(new Animated.Value(0)).current;
  const ratio = data?.max ? Math.min(1, data.used / data.max) : 0;
  useEffect(() => { Animated.timing(fill, { toValue: ratio, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(); }, [ratio, fill]);
  if (!data) return error ? <Failed error={error} retry={load} /> : <Loading />;
  const list = data.backgrounds;
  const tile = (width - 36 - 24) / 4;
  const inFolder = (b) => folder === null || b.folderId === folder;

  const add = async () => {
    if (ND) {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return toast('Autorise l’accès à tes photos dans les réglages du téléphone.', true);
    }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos', 'images'], allowsMultipleSelection: true, selectionLimit: 20, quality: 1, videoExportPreset: ImagePicker.VideoExportPreset?.Passthrough });
    if (r.canceled) return;
    let k = 0;
    for (const a of r.assets) {
      setSending(`Envoi ${k + 1}/${r.assets.length}…`);
      const name = (a.fileName || `${a.type === 'video' ? 'Vidéo' : 'Photo'} ${new Date().toLocaleDateString('fr-FR')}`).replace(/\.[a-z0-9]{2,5}$/i, '');
      try { await upload(`/api/cut/backgrounds?name=${encodeURIComponent(name)}${folder ? `&folder=${folder}` : ''}`, a); k++; } catch (e) { toast(e.message, true); break; }
    }
    setSending('');
    await load();
    if (k) { buzz(); toast(plural(k, 'fond ajouté', 'fonds ajoutés')); }
  };
  const remove = async (b) => {
    if (!await confirm('Retirer ce fond ?', `« ${b.name} » quitte ta banque de fonds.`, 'Retirer')) return;
    try { await call(`/api/cut/backgrounds/${b.id}`, null, 'DELETE'); setOpen(null); await load(); } catch (e) { toast(e.message, true); }
  };

  return (
    <>
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View>
            <Kicker>Banque de fonds</Kicker>
            <Text style={c.bankCount}>{plural(data.backgrounds.length, 'fond')}</Text>
          </View>
          <Small>{data.max ? `${mb(data.used)} sur ${mb(data.max)}` : mb(data.used)}</Small>
        </View>
        {data.max ? <View style={c.bar}><Animated.View style={[c.barFill, { backgroundColor: A.acc, width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} /></View> : null}
        <Button kind="main" icon="＋" label={sending || 'Ajouter depuis ma galerie'} busy={!!sending} onPress={add} />
        <Small>Tes vidéos et photos : l’atelier monte tes TikTok dessus.</Small>
      </Card>
      {data.folders.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -18 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 18 }}>
          {[{ id: null, name: 'Tout' }, ...data.folders].map((f) => <Pill key={f.id ?? 'all'} label={f.name} on={folder === f.id} onPress={() => setFolder(f.id)} />)}
        </ScrollView>
      )}
      {list.length === 0 ? <Empty title="Aucun fond ici" text="Ajoute des vidéos ou des photos depuis ta galerie." /> : (
        <Tilt x={4} y={5} duration={6000} style={[c.grid, { gap: 8 }]}>
          {list.map((b, i) => (
            <Rise key={b.id} delay={Math.min(i, 12) * 35} style={{ width: tile }}>
              <Press onPress={() => setOpen(b)} onLongPress={() => remove(b)} accessibilityLabel={`${b.name}. Toucher pour voir, appui long pour retirer.`}
                style={{ opacity: inFolder(b) ? 1 : 0.22, transform: [{ perspective: 700 }, { rotateY: `${[16, 6, -6, -16][i % 4]}deg` }, { scale: inFolder(b) ? 1 : 0.94 }] }}>
                <BgTile b={b} w={tile} h={tile * 1.5} />
                <Text style={c.bgName} numberOfLines={1}>{b.name}</Text>
              </Press>
            </Rise>
          ))}
        </Tilt>
      )}
      <Modal visible={!!open} transparent animationType="fade" onRequestClose={() => setOpen(null)}>
        {open && <BgPreview b={open} onClose={() => setOpen(null)} onRemove={() => remove(open)} />}
      </Modal>
    </>
  );
}

function BgTile({ b, w, h }) {
  const A = useA();
  return isImage(b) ? <Image source={full(b.url)} style={[c.bg, { width: w, height: h }]} contentFit="cover" recyclingKey={String(b.id)} transition={150} />
    : (
      <View style={[c.bg, c.bgVideo, { width: w, height: h }]}>
        <LinearGradient colors={[A.a(0.22), 'transparent']} style={StyleSheet.absoluteFill} />
        <Text style={{ color: A.hi, fontSize: 22 }}>▶</Text>
        <Text style={c.bgKind}>VIDÉO</Text>
      </View>
    );
}
function BgPreview({ b, onClose, onRemove }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.94)' }}>
      {isImage(b) ? <Image source={full(b.url)} style={StyleSheet.absoluteFill} contentFit="contain" /> : <PreviewVideo url={full(b.url)} />}
      <View style={[c.previewBar, { paddingTop: insets.top + 8 }]}>
        <Text style={c.previewName} numberOfLines={1}>{b.name}</Text>
        <Pressable onPress={() => { tap(); onClose(); }} hitSlop={12} accessibilityRole="button" accessibilityLabel="Fermer"><Text style={{ color: C.bone, fontSize: 24 }}>✕</Text></Pressable>
      </View>
      <View style={{ position: 'absolute', left: 18, right: 18, bottom: insets.bottom + 18 }}>
        <Button label="Retirer de ma banque" onPress={onRemove} />
      </View>
    </View>
  );
}
function PreviewVideo({ url }) {
  const p = useVideoPlayer(url, (x) => { x.loop = true; x.muted = true; x.play(); });
  return <VideoView player={p} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />;
}

// ——— Créer une vidéo : quatre étapes, puis l'atelier ———
const STEPS = ['Le son', 'L’accroche', 'Les fonds', 'Aperçu'];

export function Creer({ navigation }) {
  const A = useA();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [view, setView] = useState(null);
  const [bank, setBank] = useState(null);
  const [error, setError] = useState(null);
  const [step, setStep] = useState(0);
  const [song, setSong] = useState(null);
  const [phrase, setPhrase] = useState(null);
  const [folder, setFolder] = useState(''); // '' : toute la banque
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const slide = useRef(new Animated.Value(0)).current;
  const load = () => Promise.all([call('/api/cut/commande'), call('/api/cut/backgrounds')]).then(([v, b]) => { setView(v); setBank(b); setError(null); }, setError);
  useEffect(() => { load(); }, []);
  useEffect(() => { Animated.timing(slide, { toValue: step, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: ND }).start(); }, [step, slide]);

  if (!view || !bank) return error ? <Failed error={error} retry={load} /> : <Loading />;
  if (!view.songs.length) return <Empty title="Aucun morceau en campagne" text="Mets un morceau en campagne dans le Cockpit sur onirique.store, avec ses paroles calées dans le Cloud : ses meilleures phrases apparaîtront ici." action={<Button label="Fermer" onPress={() => navigation.goBack()} />} />;
  if (!bank.backgrounds.length) return <Empty title="Ta banque de fonds est vide" text="Ajoute d’abord des vidéos ou des photos dans CUT, onglet Mes fonds : l’atelier monte dessus." action={<Button label="Fermer" onPress={() => navigation.goBack()} />} />;
  const s = view.songs.find((x) => x.key === song);
  const ph = s?.phrases.find((x) => x.id === phrase);
  const can = [!!s, !!ph, true, !sending][step];
  const pool = bank.backgrounds.filter((b) => !folder || bank.folders.find((f) => f.id === b.folderId)?.name === folder);

  const submit = async () => {
    setSending(true);
    try {
      await call('/api/cut/commande', { phraseId: ph.id, folder });
      buzz();
      setDone(true);
    } catch (e) { toast(e.message, true); setSending(false); }
  };
  if (done) return <Sent phrase={ph.text} onBack={() => navigation.goBack()} />;

  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <Aurora height={300} strength={0.2} />
      <View style={{ paddingHorizontal: 18, paddingTop: 10, gap: 10 }}>
        {!view.atelier && <Card glow><P style={{ color: C.bone }}>L’atelier du Cockpit est éteint pour ton compte : rallume le pilote dans le Cockpit sur onirique.store pour qu’il monte tes vidéos.</P></Card>}
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {STEPS.map((label, i) => (
            <Pressable key={label} style={{ flex: 1, gap: 6 }} onPress={() => i < step && setStep(i)} accessibilityRole="button" accessibilityLabel={`Étape ${i + 1} : ${label}`}>
              <View style={[c.stepBar, i <= step && { backgroundColor: A.acc }]} />
              <Text style={[c.stepText, i === step && { color: C.bone }]} numberOfLines={1}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <Animated.View style={{ flexDirection: 'row', width: width * 4, flex: 1, transform: [{ translateX: Animated.multiply(slide, -width) }] }}>
          <Pane width={width}>
            <H1 style={c.q}>Quel son tu pousses ?</H1>
            {view.songs.map((x, i) => (
              <Rise key={x.key} delay={i * 60}>
                <Choice on={song === x.key} onPress={() => { setSong(x.key); setPhrase(null); }} title={x.title} detail={plural(x.phrases.length, 'phrase prête', 'phrases prêtes')} />
              </Rise>
            ))}
          </Pane>
          <Pane width={width}>
            <H1 style={c.q}>La phrase qui ouvre</H1>
            <Small style={{ marginTop: -6 }}>Les meilleures d’abord : ce sont elles qui accrochent.</Small>
            {(s?.phrases || []).map((x, i) => (
              <Rise key={x.id} delay={i * 40}>
                <Choice on={phrase === x.id} onPress={() => setPhrase(x.id)} quote={x.text} detail={x.at != null ? `à ${Math.floor(x.at / 60)}:${String(Math.floor(x.at % 60)).padStart(2, '0')} dans le son` : null} />
              </Rise>
            ))}
          </Pane>
          <Pane width={width}>
            <H1 style={c.q}>Sur quels fonds ?</H1>
            <FolderChoice name="Toute ma banque" count={bank.backgrounds.length} items={bank.backgrounds} on={!folder} onPress={() => setFolder('')} />
            {bank.folders.map((f) => {
              const items = bank.backgrounds.filter((b) => b.folderId === f.id);
              return items.length ? <FolderChoice key={f.id} name={f.name} count={items.length} items={items} on={folder === f.name} onPress={() => setFolder(f.name)} /> : null;
            })}
          </Pane>
          <Pane width={width} center>
            {step === 3 && ph ? <Preview phrase={ph.text} pool={pool} title={s.title} /> : null}
            <Small style={{ textAlign: 'center', marginTop: 12 }}>Aperçu. L’atelier choisit les plans, les paroles mot à mot et le style de tes derniers montages.</Small>
          </Pane>
        </Animated.View>
      </View>
      <View style={[c.footer, { paddingBottom: insets.bottom + 12 }]}>
        {step > 0 ? <Button label="Retour" onPress={() => setStep(step - 1)} style={{ flex: 0.6 }} /> : <Button label="Fermer" onPress={() => navigation.goBack()} style={{ flex: 0.6 }} />}
        {step < 3 ? <Button kind="main" label="Suivant" disabled={!can} onPress={() => setStep(step + 1)} style={{ flex: 1 }} />
          : <Button kind="main" icon="✂" label="Monter ma vidéo" busy={sending} disabled={!view.atelier} onPress={submit} style={{ flex: 1 }}><Shine /></Button>}
      </View>
    </View>
  );
}

const Pane = ({ width, children, center }) => (
  <ScrollView style={{ width }} contentContainerStyle={[{ padding: 18, gap: 12, paddingBottom: 30 }, center && { alignItems: 'center' }]} showsVerticalScrollIndicator={false}>{children}</ScrollView>
);

function Choice({ on, onPress, title, quote, detail }) {
  const A = useA();
  const v = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => { Animated.spring(v, { toValue: on ? 1 : 0, useNativeDriver: ND, speed: 16, bounciness: 12 }).start(); }, [on, v]);
  return (
    <Press onPress={onPress} style={[c.choice, on && { borderColor: A.acc, backgroundColor: A.a(0.1) }]} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={title || quote}>
      <View style={{ flex: 1, gap: 4 }}>
        {title ? <Text style={c.choiceTitle}>{title}</Text> : <Text style={c.quote}>« {quote} »</Text>}
        {!!detail && <Small>{detail}</Small>}
      </View>
      <View style={[c.radio, on && { borderColor: A.acc }]}>
        <Animated.View style={[c.radioDot, { backgroundColor: A.acc, transform: [{ scale: v }] }]} />
      </View>
    </Press>
  );
}

function FolderChoice({ name, count, items, on, onPress }) {
  const A = useA();
  const pics = items.filter(isImage).slice(0, 3);
  return (
    <Press onPress={onPress} style={[c.folder, on && { borderColor: A.acc, backgroundColor: A.a(0.1) }]} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${name}, ${plural(count, 'fond')}`}>
      <View style={c.stack}>
        {[0, 1, 2].map((k) => (
          <View key={k} style={[c.stackCard, { transform: [{ rotate: `${(k - 1) * 8}deg` }, { translateX: (k - 1) * 10 }], zIndex: k === 1 ? 2 : 1 }]}>
            {pics[k] ? <Image source={full(pics[k].url)} style={StyleSheet.absoluteFill} contentFit="cover" />
              : <LinearGradient colors={[A.a(0.35 - k * 0.08), A.aLo(0.6)]} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}><Text style={{ color: A.hi }}>▶</Text></LinearGradient>}
          </View>
        ))}
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={c.choiceTitle}>{name}</Text>
        <Small>{plural(count, 'fond')}</Small>
      </View>
      <View style={[c.radio, on && { borderColor: A.acc }]}>{on ? <View style={[c.radioDot, { backgroundColor: A.acc }]} /> : null}</View>
    </Press>
  );
}

/** L'aperçu : un écran de téléphone, les fonds qui défilent, la phrase qui s'écrit mot à mot comme sur TikTok. */
function Preview({ phrase, pool, title }) {
  const A = useA();
  const { width, height } = useWindowDimensions();
  const w = Math.min(width * 0.56, (height * 0.44) * 9 / 16), h = w * 16 / 9;
  const words = phrase.split(/\s+/);
  const [k, setK] = useState(0);
  const [shot, setShot] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setK((x) => (x >= words.length + 6 ? 0 : x + 1)), 320);
    const u = setInterval(() => setShot((x) => x + 1), 1600);
    return () => { clearInterval(t); clearInterval(u); };
  }, [words.length]);
  const b = pool[shot % Math.max(1, pool.length)];
  const t = useSpin(12000);
  const thumbs = pool.slice(0, 6).map((x) => <BgTile key={x.id} b={x} w={54} h={84} />);
  const orbit = { items: thumbs, t, radius: (width - 36) / 2 - 30, top: h / 2 - 42, itemW: 54, itemH: 84 };
  return (
    <View style={{ width: width - 36, height: h + 34, alignItems: 'center', justifyContent: 'center' }}>
    {thumbs.length > 1 ? <Orbit {...orbit} layer="back" /> : null}
    <Tilt x={6} y={12} duration={4800}>
    <Rise style={[c.phone, { width: w + 14, height: h + 14, borderColor: A.a(0.5), shadowColor: A.acc }]}>
      <View style={{ width: w, height: h, borderRadius: 26, overflow: 'hidden', backgroundColor: '#000' }}>
        {b ? (isImage(b) ? <Image key={b.id} source={full(b.url)} style={StyleSheet.absoluteFill} contentFit="cover" transition={400} /> : <PreviewVideo key={b.id} url={full(b.url)} />) : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.25)' }]} />
        <View style={c.caption}>
          <Text style={c.captionText}>
            {words.map((x, i) => <Text key={i} style={{ opacity: i < k ? 1 : 0.0 }}>{x}{i < words.length - 1 ? ' ' : ''}</Text>)}
          </Text>
        </View>
        <View style={c.tiktokSide}>{['♥', '💬', '↗'].map((x) => <Text key={x} style={{ color: '#fff', fontSize: 18, opacity: 0.85 }}>{x}</Text>)}</View>
        <Text style={c.sound} numberOfLines={1}>♪ {title}</Text>
      </View>
    </Rise>
    </Tilt>
    {thumbs.length > 1 ? <Orbit {...orbit} layer="front" /> : null}
    </View>
  );
}

/** La commande est partie : une sphère cochée, la pellicule qui défile, et le retour à CUT. */
function Sent({ phrase, onBack }) {
  const A = useA();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(v, { toValue: 1, useNativeDriver: ND, speed: 8, bounciness: 14 }).start(); }, [v]);
  return (
    <View style={{ flex: 1, backgroundColor: C.night, alignItems: 'center', justifyContent: 'center', padding: 30, gap: 16 }}>
      <Aurora height={600} strength={0.35} />
      <Animated.View style={{ transform: [{ scale: v }] }}>
        <Tilt x={10} y={16}>
          <Sphere size={120} hex={A.hex} style={{ shadowColor: A.acc, shadowOpacity: 0.8, shadowRadius: 40 }}><Text style={{ color: '#fff', fontSize: 48, fontWeight: '700' }}>✓</Text></Sphere>
        </Tilt>
      </Animated.View>
      <Animated.View style={{ opacity: v, alignItems: 'center', gap: 8 }}>
        <H2 style={{ textAlign: 'center' }}>C’est parti</H2>
        <P muted style={{ textAlign: 'center' }}>L’atelier monte « {phrase} ». Elle arrive dans Mes vidéos d’ici quelques minutes.</P>
        <View style={{ width: 220 }}><Film height={26} /></View>
      </Animated.View>
      <Animated.View style={{ opacity: v, alignSelf: 'stretch', marginTop: 12 }}><Button kind="main" label="Retour à CUT" onPress={onBack} /></Animated.View>
    </View>
  );
}

const c = StyleSheet.create({
  create: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 20, borderRadius: 28, borderWidth: 1, overflow: 'hidden', minHeight: 128 },
  createKicker: { fontFamily: F.mono, fontSize: 11, letterSpacing: 1.8, textTransform: 'uppercase', color: 'rgba(255,255,255,0.8)' },
  createTitle: { fontFamily: F.display, fontSize: 24, lineHeight: 30, color: '#fff' },
  createLine: { fontSize: 14.5, lineHeight: 20, color: 'rgba(255,255,255,0.85)' },
  plus: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  order: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: 'rgba(18,16,18,0.85)', overflow: 'hidden' },
  orderIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  orderState: { fontFamily: F.mono, fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase' },
  orderText: { fontFamily: F.semi, fontSize: 15, color: C.bone, marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  poster: { borderRadius: 18, overflow: 'hidden', backgroundColor: C.deep, borderWidth: 1, borderColor: C.line },
  ph: { position: 'absolute', alignSelf: 'center', top: '44%', color: C.muted, fontSize: 26 },
  posterName: { position: 'absolute', left: 10, right: 10, bottom: 10, fontFamily: F.semi, fontSize: 13.5, lineHeight: 17, color: C.bone },
  badge: { position: 'absolute', left: 8, top: 8, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { color: C.bone, fontSize: 11.5, fontFamily: F.semi },
  pill: { paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: C.lineStrong, backgroundColor: C.glass },
  pillText: { fontFamily: F.semi, fontSize: 14, color: C.haze, maxWidth: 200 },
  bankCount: { fontFamily: F.display, fontSize: 20, color: C.bone, marginTop: 4 },
  bar: { height: 6, borderRadius: 3, backgroundColor: C.lineStrong, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  bg: { borderRadius: 14, backgroundColor: C.deep, overflow: 'hidden' },
  bgVideo: { alignItems: 'center', justifyContent: 'center', gap: 4, borderWidth: 1, borderColor: C.line },
  bgKind: { fontFamily: F.mono, fontSize: 10, letterSpacing: 1.5, color: C.haze },
  bgName: { fontSize: 12.5, color: C.text, marginTop: 5 },
  previewBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18 },
  previewName: { flex: 1, fontFamily: F.semi, fontSize: 16, color: C.bone },
  stepBar: { height: 4, borderRadius: 2, backgroundColor: C.lineStrong },
  stepText: { fontFamily: F.mono, fontSize: 10.5, color: C.haze, letterSpacing: 0.6 },
  q: { fontSize: 24, lineHeight: 30, marginBottom: 4 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.glass },
  choiceTitle: { fontFamily: F.display, fontSize: 17, color: C.bone },
  quote: { fontFamily: F.semi, fontSize: 18, lineHeight: 25, color: C.bone },
  radio: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: C.lineStrong, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 13, height: 13, borderRadius: 7 },
  folder: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.glass },
  stack: { width: 86, height: 70, alignItems: 'center', justifyContent: 'center' },
  stackCard: { position: 'absolute', width: 46, height: 64, borderRadius: 9, overflow: 'hidden', borderWidth: 1.5, borderColor: C.night, backgroundColor: C.deep },
  phone: { borderRadius: 32, borderWidth: 1.5, padding: 6, backgroundColor: '#050405', shadowOpacity: 0.6, shadowRadius: 30, shadowOffset: { width: 0, height: 10 }, elevation: 12 },
  caption: { position: 'absolute', left: 14, right: 40, top: '38%' },
  captionText: { fontFamily: F.display, fontSize: 20, lineHeight: 27, color: '#fff', textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 8 },
  tiktokSide: { position: 'absolute', right: 10, bottom: 70, gap: 16, alignItems: 'center' },
  sound: { position: 'absolute', left: 12, right: 50, bottom: 14, color: '#fff', fontSize: 12, fontFamily: F.semi },
  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.lineStrong, backgroundColor: C.night },
});
