// CUT sur téléphone : le montage se fait sur ordinateur (il lui faut l'écran et la puissance). Ici, ce qui sert le
// téléphone en main : retrouver ses vidéos montées, les envoyer vers TikTok ou Instagram, et nourrir sa banque de
// fonds avec les vidéos et photos de la galerie.
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import * as ImagePicker from 'expo-image-picker';
import { call, copy, full, shareVideo, upload } from '../api';
import { Button, C, Card, Chip, Empty, F, Failed, Field, H1, Kicker, Loading, P, Page, Segments, Small, plural, since, tap, useToast } from '../ui';

let cache = null, pending = null;
const listeners = new Set();
const reloadLib = () => (pending ||= call('/api/cut/library').then((d) => { cache = d; listeners.forEach((f) => f(d)); return d; }).finally(() => { pending = null; }));
function useLibrary() {
  const [data, setData] = useState(cache);
  const [error, setError] = useState(null);
  useEffect(() => { listeners.add(setData); reloadLib().then(() => setError(null), setError); return () => listeners.delete(setData); }, []);
  return { data, error, reload: () => reloadLib().then(() => setError(null), setError) };
}
const confirm = (title, text, ok) => (Platform.OS === 'web' ? Promise.resolve(window.confirm(`${title}\n\n${text}`))
  : new Promise((done) => Alert.alert(title, text, [{ text: 'Annuler', style: 'cancel', onPress: () => done(false) }, { text: ok, style: 'destructive', onPress: () => done(true) }])));
const mb = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1).replace('.', ',')} Go` : `${Math.round(b / 1024 ** 2)} Mo`);

export function Cut({ navigation }) {
  const [tab, setTab] = useState('videos');
  return (
    <Page onRefresh={tab === 'videos' ? reloadLib : undefined}>
      <Segments value={tab} onChange={setTab} items={[['videos', 'Mes vidéos'], ['fonds', 'Mes fonds']]} />
      {tab === 'videos' ? <Videos navigation={navigation} /> : <Backgrounds />}
    </Page>
  );
}

function Videos({ navigation }) {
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
      <Segments value={filter} onChange={setFilter} items={[['todo', 'À publier', data.videos.filter((v) => !v.tiktokAt).length], ['done', 'Publiées'], ['all', 'Toutes']]} />
      {songs.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginHorizontal: -18 }} contentInset={{ left: 18, right: 18 }}>
          <View style={{ width: Platform.OS === 'ios' ? 0 : 10 }} />
          {[['', 'Tous les sons'], ...songs].map(([k, label]) => (
            <Pressable key={k || 'all'} onPress={() => { tap(); setSong(k); }} style={[st.pill, song === k && st.pillOn]} accessibilityRole="button" accessibilityState={{ selected: song === k }}>
              <Text style={[st.pillText, song === k && { color: C.bone }]} numberOfLines={1}>{label}</Text>
            </Pressable>
          ))}
          <View style={{ width: 10 }} />
        </ScrollView>
      )}
      {list.length === 0 ? (
        <Empty title={filter === 'todo' ? 'Tout est publié' : 'Aucune vidéo'} text="Les vidéos montées dans CUT sur ordinateur, ou par l’atelier du Cockpit, arrivent ici." />
      ) : (
        <View style={st.grid}>
          {list.map((v) => (
            <Pressable key={v.id} onPress={() => { tap(); navigation.navigate('Video', { id: v.id }); }} style={{ width: tile }}
              accessibilityRole="button" accessibilityLabel={`${v.name}${v.tiktokAt ? ', publiée' : ''}`}>
              <View>
                <View style={[st.ph, { width: tile, height: tile * 16 / 9 }]}><Text style={{ color: C.muted, fontSize: 26 }}>▶</Text></View>
                <Image source={full(v.poster)} style={{ width: tile, height: tile * 16 / 9, borderRadius: 16 }} contentFit="cover" transition={150} recyclingKey={String(v.id)} />
                {v.tiktokAt ? <View style={st.badge}><Text style={st.badgeText}>✓ Publiée</Text></View>
                  : v.scheduledDay ? <View style={[st.badge, { backgroundColor: 'rgba(9,8,10,0.75)' }]}><Text style={st.badgeText}>{new Date(`${v.scheduledDay}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })}</Text></View> : null}
              </View>
              <Text style={st.vName} numberOfLines={2}>{v.name}</Text>
              {!!v.songTitle && <Small numberOfLines={1}>{v.songTitle}</Small>}
            </Pressable>
          ))}
        </View>
      )}
    </>
  );
}

export function Video({ route, navigation }) {
  const { data, error, reload } = useLibrary();
  const toast = useToast();
  const { width, height } = useWindowDimensions();
  const v = data?.videos.find((x) => x.id === route.params.id);
  const [caption, setCaption] = useState(v?.caption || '');
  const [busy, setBusy] = useState('');
  const player = useVideoPlayer(v ? full(v.url) : null, (p) => { p.loop = true; });
  useLayoutEffect(() => { navigation.setOptions({ title: v?.songTitle || '' }); }, [navigation, v?.songTitle]);
  useEffect(() => { if (v) setCaption(v.caption); }, [v?.id]); // eslint-disable-line

  if (!data) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  if (!v) return <Empty title="Vidéo introuvable" text="Elle a peut-être été supprimée." />;
  const h = Math.min(height * 0.6, 560), w = Math.min(width - 36, h * 9 / 16);
  const run = (key, fn, done) => async () => { setBusy(key); try { if (await fn() !== false && done) toast(done); } catch (e) { if (!/cancel/i.test(e.message)) toast(e.message, true); } finally { setBusy(''); } };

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
    <Page>
      <View style={{ alignItems: 'center' }}>
        <VideoView player={player} style={{ width: w, height: w * 16 / 9, borderRadius: 20, backgroundColor: '#000' }} contentFit="cover" nativeControls />
      </View>
      <View style={{ gap: 6 }}>
        <H1 style={{ fontSize: 20, lineHeight: 26 }}>{v.name}</H1>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {v.tiktokAt ? <Chip label={`Publiée ${since(v.tiktokAt)}`} tone="ok" /> : <Chip label="Pas encore publiée" tone="ember" />}
          {v.origin === 'cockpit' && <Chip label="Atelier du Cockpit" />}
          {v.format ? <Chip label={v.format} /> : null}
        </View>
      </View>
      <Button kind="main" icon="↗" label="Envoyer vers TikTok, Insta…" onPress={share} busy={busy === 'share'} />
      <Card>
        <Field label="Description" value={caption} onChangeText={setCaption} multiline placeholder="Sans description" />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button style={{ flex: 1 }} small label="Copier" onPress={run('copy', () => copy(caption), 'Copiée')} disabled={!caption.trim()} />
          <Button style={{ flex: 1 }} small label="Garder" onPress={save} busy={busy === 'caption'} disabled={caption === v.caption} />
        </View>
      </Card>
      {!v.tiktokAt && <Button label="Je l’ai publiée sur TikTok" icon="✓" onPress={posted} busy={busy === 'posted'} />}
      <Small style={{ textAlign: 'center' }}>{[plural(Math.round(v.duration || 0), 'seconde'), mb(v.size || 0), `montée ${since(v.createdAt)}`].join(' · ')}</Small>
      <Button kind="quiet" label="Supprimer la vidéo" onPress={remove} busy={busy === 'remove'} />
    </Page>
  );
}

function Backgrounds() {
  const toast = useToast();
  const { width } = useWindowDimensions();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [folder, setFolder] = useState(null);
  const [sending, setSending] = useState('');
  const load = () => call('/api/cut/backgrounds').then((d) => { setData(d); setError(null); }, setError);
  useEffect(() => { load(); }, []);
  if (!data) return error ? <Failed error={error} retry={load} /> : <Loading />;
  const list = data.backgrounds.filter((b) => folder === null || b.folderId === folder);
  const tile = (width - 36 - 16) / 3;

  const add = async () => {
    if (Platform.OS !== 'web') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return toast('Autorise l’accès à tes photos dans les réglages du téléphone.', true);
    }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos', 'images'], allowsMultipleSelection: true, selectionLimit: 20, quality: 1, videoExportPreset: ImagePicker.VideoExportPreset?.Passthrough });
    if (r.canceled) return;
    let k = 0;
    for (const a of r.assets) {
      setSending(`Envoi ${++k}/${r.assets.length}…`);
      const name = (a.fileName || `${a.type === 'video' ? 'Vidéo' : 'Photo'} ${new Date().toLocaleDateString('fr-FR')}`).replace(/\.[a-z0-9]{2,5}$/i, '');
      try { await upload(`/api/cut/backgrounds?name=${encodeURIComponent(name)}${folder ? `&folder=${folder}` : ''}`, a); } catch (e) { toast(e.message, true); break; }
    }
    setSending('');
    await load();
    toast(plural(k, 'fond ajouté', 'fonds ajoutés'));
  };
  const remove = async (b) => {
    if (!await confirm('Retirer ce fond ?', `« ${b.name} » quitte ta banque de fonds.`, 'Retirer')) return;
    try { await call(`/api/cut/backgrounds/${b.id}`, null, 'DELETE'); await load(); } catch (e) { toast(e.message, true); }
  };

  return (
    <>
      <Card>
        <Kicker>Banque de fonds</Kicker>
        <P>{plural(data.backgrounds.length, 'fond')}{data.max ? ` · ${mb(data.used)} sur ${mb(data.max)}` : ` · ${mb(data.used)}`}</P>
        {data.max ? <View style={st.bar}><View style={[st.barFill, { width: `${Math.min(100, (data.used / data.max) * 100)}%` }]} /></View> : null}
        <Button kind="main" icon="＋" label={sending || 'Ajouter depuis ma galerie'} busy={!!sending} onPress={add} />
        <Small>Les vidéos et photos de ton téléphone, pour que CUT et l’atelier du Cockpit montent dessus.</Small>
      </Card>
      {data.folders.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[{ id: null, name: 'Tout' }, ...data.folders].map((f) => (
            <Pressable key={f.id ?? 'all'} onPress={() => { tap(); setFolder(f.id); }} style={[st.pill, folder === f.id && st.pillOn]} accessibilityRole="button" accessibilityState={{ selected: folder === f.id }}>
              <Text style={[st.pillText, folder === f.id && { color: C.bone }]}>{f.name}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {list.length === 0 ? <Empty title="Aucun fond ici" text="Ajoute des vidéos ou des photos depuis ta galerie." /> : (
        <View style={[st.grid, { gap: 8 }]}>
          {list.map((b) => (
            <Pressable key={b.id} onLongPress={() => remove(b)} delayLongPress={350} style={{ width: tile }} accessibilityRole="button"
              accessibilityLabel={`${b.name}. Appui long pour retirer.`} accessibilityActions={[{ name: 'delete', label: 'Retirer' }]} onAccessibilityAction={() => remove(b)}>
              {b.type.startsWith('image/') ? <Image source={full(b.url)} style={[st.bg, { width: tile, height: tile * 1.4 }]} contentFit="cover" recyclingKey={String(b.id)} />
                : <View style={[st.bg, st.bgVideo, { width: tile, height: tile * 1.4 }]}><Text style={{ color: C.emberHi, fontSize: 22 }}>▶</Text><Text style={st.bgKind}>VIDÉO</Text></View>}
              <Text style={st.bgName} numberOfLines={1}>{b.name}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {list.length > 0 && <Small style={{ textAlign: 'center' }}>Appui long sur un fond pour le retirer.</Small>}
    </>
  );
}

const st = StyleSheet.create({
  ph: { position: 'absolute', borderRadius: 16, backgroundColor: C.deep, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  pill: { paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: C.lineStrong, backgroundColor: C.glass },
  pillOn: { borderColor: C.ember, backgroundColor: C.emberSoft },
  pillText: { fontFamily: F.semi, fontSize: 14, color: C.haze, maxWidth: 180 },
  badge: { position: 'absolute', left: 8, bottom: 8, backgroundColor: 'rgba(30,110,70,0.85)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { color: C.bone, fontSize: 11.5, fontFamily: F.semi },
  vName: { fontFamily: F.semi, fontSize: 14, color: C.bone, marginTop: 8, lineHeight: 18 },
  bar: { height: 4, borderRadius: 2, backgroundColor: C.lineStrong, overflow: 'hidden' },
  barFill: { height: 4, backgroundColor: C.ember },
  bg: { borderRadius: 12, backgroundColor: C.deep },
  bgVideo: { alignItems: 'center', justifyContent: 'center', gap: 4, borderWidth: 1, borderColor: C.line },
  bgKind: { fontFamily: F.mono, fontSize: 10, letterSpacing: 1.5, color: C.haze },
  bgName: { fontSize: 12.5, color: C.text, marginTop: 5 },
});
