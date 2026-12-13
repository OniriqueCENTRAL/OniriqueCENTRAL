// ONIRIQUE CLOUD sur téléphone : écouter (grand lecteur sur le fond vidéo du projet, paroles synchronisées qui défilent
// mot à mot), partager, commenter au bon moment, ajouter un son ou une version. L'édition fine (crédits, splits, mails
// de pack, pages de liens, dossiers) reste sur le site.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { call, copy, full, shareLink, upload } from '../api';
import { Bars, Button, C, Chip, Empty, F, Failed, Field, Kicker, Loading, ND, P, Page, Press, Rise, Row, Segments, Small, clock, plural, shared, since, tap, useA, useBreath, useToast } from '../ui';
import { Aurora, Fade, Tilt, Vinyl, Wave } from '../fx';
import { MINI_HEIGHT, usePlayer, versionOf } from '../player';

// Une seule lecture de « Mes sons » partagée par les écrans du Cloud.
const sounds = shared('/api/me/sounds');
const useSounds = () => sounds.use(call);
const projectOf = (d, id) => d?.projects.find((p) => p.id === id);
const audible = (p) => p.kind !== 'covers' && p.kind !== 'trash';
const isVideo = (url) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url || '');
const pickAudio = async () => {
  const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
  return r.canceled ? null : r.assets[0];
};

/** Les paroles au format LRC (comme le site) : [{ at, text, words }] ; at en secondes, null pour une ligne sans repère. */
export function parseLyrics(text) {
  const bare = (t) => t.replace(/\*\*(.+?)\*\*/g, '$1');
  return (text || '').split('\n').map((line) => {
    const m = line.match(/^\[(\d+):(\d{1,2}(?:\.\d+)?)\]\s?/), rest = m ? line.slice(m[0].length) : line;
    const words = [...rest.matchAll(/<(\d+):(\d{1,2}(?:\.\d+)?)>\s*([^<]*)/g)].map((w) => ({ at: Number(w[1]) * 60 + Number(w[2]), text: bare(w[3].trim()) })).filter((w) => w.text);
    return { at: m ? Number(m[1]) * 60 + Number(m[2]) : null, text: words.length ? words.map((w) => w.text).join(' ') : bare(rest).trim(), words: words.length ? words : null };
  });
}

async function shareProject(p, data, toast, reload) {
  try {
    const existing = data.links.find((l) => l.projectId === p.id && !l.password && !(l.expiresAt && l.expiresAt < Date.now()));
    const link = existing || await call('/api/me/sounds/links', { projectId: p.id });
    await copy(link.url);
    toast('Lien d’écoute copié');
    await shareLink(link.url, p.title);
    if (!existing) reload();
  } catch (e) { toast(e.message, true); }
}

function Cover({ project, size, radius = 12, style }) {
  const A = useA();
  if (project?.cover) return <Image source={full(project.cover)} style={[{ width: size, height: size, borderRadius: radius }, style]} transition={200} />;
  return (
    <View style={[{ width: size, height: size, borderRadius: radius, backgroundColor: A.aLo(0.55), borderWidth: 1, borderColor: A.a(0.3), alignItems: 'center', justifyContent: 'center' }, style]}>
      <Text style={{ fontFamily: F.display, fontSize: size / 2.6, color: A.hi }}>{(project?.title || '?')[0].toUpperCase()}</Text>
    </View>
  );
}

/** Le fond d'un projet : sa vidéo en boucle (muette), son image, ou sa pochette floutée. */
function Backdrop({ project, dim = 0.45 }) {
  const url = project?.background;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {isVideo(url) ? <LoopVideo url={full(url)} />
        : url || project?.cover ? <Image source={full(url || project.cover)} blurRadius={url ? 0 : 40} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} /> : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(9,8,10,${dim})` }]} />
    </View>
  );
}
function LoopVideo({ url }) {
  const v = useVideoPlayer(url, (p) => { p.loop = true; p.muted = true; p.play(); });
  return <VideoView player={v} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} />;
}

/** Les projets en carrousel 3D : celui du milieu de face, les autres tournés sur les côtés ; on glisse ou on touche. */
function Flow({ list, sel, onSel, onOpen }) {
  const A = useA();
  const pos = useRef(new Animated.Value(sel)).current;
  const start = useRef(sel);
  const selRef = useRef(sel);
  selRef.current = sel;
  const go = (i) => {
    const k = Math.max(0, Math.min(list.length - 1, i));
    Animated.spring(pos, { toValue: k, useNativeDriver: ND, speed: 14, bounciness: 6 }).start();
    if (k !== selRef.current) { tap(); onSel(k); }
  };
  useEffect(() => { if (sel > list.length - 1) go(list.length - 1); }, [list.length]); // eslint-disable-line
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderGrant: () => { pos.stopAnimation((v) => { start.current = v; }); },
    onPanResponderMove: (_, g) => pos.setValue(start.current - g.dx / STEP),
    onPanResponderRelease: (_, g) => go(Math.round(start.current - (g.dx + g.vx * 160) / STEP)),
    onPanResponderTerminate: () => go(selRef.current),
  })).current;
  const near = list.map((p, i) => [p, i]).filter(([, i]) => Math.abs(i - sel) <= 3);
  return (
    <View style={st.flow} {...pan.panHandlers}>
      <LinearGradient pointerEvents="none" colors={[A.a(0), A.a(0.28), A.a(0)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={st.floor} />
      {near.sort(([, a], [, b]) => Math.abs(b - sel) - Math.abs(a - sel)).map(([p, i]) => {
        const r = [i - 3, i - 2, i - 1, i, i + 1, i + 2, i + 3];
        return (
          <Animated.View key={p.id} style={[st.flowItem, {
            opacity: pos.interpolate({ inputRange: r, outputRange: [0, 0.45, 0.75, 1, 0.75, 0.45, 0], extrapolate: 'clamp' }),
            transform: [
              { perspective: 900 },
              { translateX: pos.interpolate({ inputRange: r, outputRange: [330, 220, 112, 0, -112, -220, -330], extrapolate: 'clamp' }) },
              { rotateY: pos.interpolate({ inputRange: r, outputRange: ['-60deg', '-56deg', '-52deg', '0deg', '52deg', '56deg', '60deg'], extrapolate: 'clamp' }) },
              { scale: pos.interpolate({ inputRange: r, outputRange: [0.8, 0.84, 0.9, 1, 0.9, 0.84, 0.8], extrapolate: 'clamp' }) },
            ] }]}>
            <Pressable onPress={() => (i === sel ? onOpen(p) : go(i))} accessibilityRole="button" accessibilityLabel={i === sel ? `Ouvrir ${p.title}` : `Voir ${p.title}`}>
              <Cover project={p} size={170} radius={22} style={st.flowCover} />
            </Pressable>
          </Animated.View>
        );
      })}
    </View>
  );
}
const STEP = 112;

/** Le projet choisi dans le carrousel : son titre, écouter, partager, et ses titres. */
function Picked({ list, navigation, data, reload }) {
  const A = useA();
  const player = usePlayer();
  const toast = useToast();
  const [sel, setSel] = useState(0);
  const p = list[Math.min(sel, list.length - 1)];
  const playable = p.tracks.filter((t) => !t.locked && t.versions.length);
  const open = (x) => navigation.navigate('Projet', { id: x.id });
  const playTrack = (t) => {
    if (t.locked) return toast('Ce son est privé.', true);
    if (player.now?.track.id === t.id) return navigation.navigate('Lecteur');
    player.play(t, p, playable);
  };
  return (
    <>
      <Flow list={list} sel={sel} onSel={setSel} onOpen={open} />
      <Rise key={p.id} y={10} style={{ alignItems: 'center', gap: 4 }}>
        <Text style={[st.heroTitle, { fontSize: 22, lineHeight: 30 }]} numberOfLines={2}>{p.title}</Text>
        <Small>{[p.mine ? p.artist : p.owner?.name, plural(p.tracks.length, 'titre'), p.releaseDate && `sortie le ${new Date(p.releaseDate).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`].filter(Boolean).join(' · ')}</Small>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
          {p.kind === 'pack' && <Chip label="Pack" tone="ember" />}
          {p.collaborators.length > 0 && <Chip label={plural(p.collaborators.length + 1, 'membre')} />}
        </View>
      </Rise>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button kind="main" icon="▶" label="Écouter" style={{ flex: 1 }} disabled={!playable.length} onPress={() => { player.play(playable[0], p, playable); navigation.navigate('Lecteur'); }} />
        <Button icon="↗" label="Partager" style={{ flex: 1 }} onPress={() => shareProject(p, data, toast, reload)} />
      </View>
      <View style={st.list}>
        {p.tracks.length === 0 && <P muted style={{ padding: 16 }}>Aucun titre pour l’instant.</P>}
        {p.tracks.slice(0, 8).map((t, i) => {
          const on = player?.now?.track.id === t.id, v = t.versions.length ? versionOf(t) : null;
          return (
            <Row key={t.id} active={on} onPress={() => playTrack(t)} accessibilityLabel={on ? `Ouvrir le lecteur : ${t.title}` : `Écouter ${t.title}`}
              left={<View style={st.num}>{on ? <Bars playing={player.status.playing} color={A.hi} /> : <Text style={st.numText}>{i + 1}</Text>}</View>}
              title={t.title} detail={[t.bpm ? `${t.bpm} BPM` : '', t.key, t.lyrics ? 'Paroles' : ''].filter(Boolean).join(' · ')}
              right={v?.duration ? <Text style={[st.dur, { marginRight: 14 }]}>{clock(v.duration)}</Text> : null} />
          );
        })}
        <Row last title="Ouvrir le projet" detail={p.tracks.length > 8 ? `Les ${p.tracks.length} titres, ajouter un son` : 'Ajouter un son, les retours'} onPress={() => open(p)} right={<Text style={st.chev}>›</Text>} />
      </View>
    </>
  );
}

export function CloudList({ navigation }) {
  const { data, error, reload } = useSounds();
  const A = useA();
  const player = usePlayer();
  const toast = useToast();
  const [tab, setTab] = useState('mine');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(null); // null : fermé ; '' et plus : le titre tapé

  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: () => (
      <Pressable onPress={() => { tap(); setCreating((c) => (c === null ? '' : null)); }} hitSlop={10} accessibilityRole="button" accessibilityLabel="Nouveau projet"
        style={[st.plus, { backgroundColor: A.a(0.18), borderColor: A.a(0.4) }]}>
        <Text style={{ color: A.hi, fontSize: 22, lineHeight: 24 }}>+</Text>
      </Pressable>
    ) });
  }, [navigation, A]);

  const list = useMemo(() => {
    if (!data) return [];
    const words = q.trim().toLowerCase();
    return data.projects.filter(audible).filter((p) => (tab === 'mine' ? p.mine : !p.mine))
      .filter((p) => !words || [p.title, p.artist, ...p.tracks.map((t) => t.title)].join(' ').toLowerCase().includes(words));
  }, [data, tab, q]);

  if (!data) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  const shared_ = data.projects.filter(audible).filter((p) => !p.mine).length;
  const titles = data.projects.filter(audible).reduce((s, p) => s + p.tracks.length, 0);
  const create = async () => {
    const title = creating.trim();
    if (!title) return;
    try {
      const { id } = await call('/api/me/sounds/projects', { title });
      setCreating(null);
      await reload();
      navigation.navigate('Projet', { id });
    } catch (e) { toast(e.message, true); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <Aurora height={300} strength={0.2} />
      <Page onRefresh={reload} footer={player?.now ? MINI_HEIGHT : 0} style={{ backgroundColor: 'transparent' }}>
        <Rise>
          <Kicker accent>{plural(data.projects.filter(audible).length, 'projet')} · {plural(titles, 'titre')}</Kicker>
        </Rise>
        {creating !== null && (
          <Rise y={-10}>
            <View style={[st.create, { borderColor: A.a(0.4), backgroundColor: A.a(0.07) }]}>
              <Field label="Nouveau projet" placeholder="Titre du projet" value={creating} onChangeText={setCreating} autoFocus onSubmitEditing={create} returnKeyType="done" />
              <Button kind="main" label="Créer le projet" onPress={create} />
            </View>
          </Rise>
        )}
        <Field placeholder="Chercher un projet ou un titre" value={q} onChangeText={setQ} clearButtonMode="while-editing" accessibilityLabel="Chercher" autoCorrect={false} />
        {shared_ > 0 && <Segments value={tab} onChange={setTab} items={[['mine', 'Mes projets'], ['shared', 'Partagés avec moi', shared_]]} />}
        {list.length === 0 ? (
          <Empty title={q ? 'Rien trouvé' : 'Aucun projet'} text={q ? 'Essaie un autre mot.' : 'Crée ton premier projet avec le + en haut, puis ajoute tes sons depuis ton téléphone.'} />
        ) : <Picked key={tab + q} list={list} navigation={navigation} data={data} reload={reload} />}
      </Page>
    </View>
  );
}

export function Project({ route, navigation }) {
  const { data, error, reload } = useSounds();
  const A = useA();
  const player = usePlayer();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [sending, setSending] = useState(false);
  const p = projectOf(data, route.params.id);
  const scrollY = useRef(new Animated.Value(0)).current;

  if (!data) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  if (!p) return <Empty title="Projet introuvable" text="Il a peut-être été supprimé." />;
  const canAdd = p.mine || p.membersAdd;
  const playable = p.tracks.filter((t) => !t.locked && t.versions.length);
  const hero = Math.min(470, width * 1.15) + insets.top;
  const add = async () => {
    const file = await pickAudio();
    if (!file) return;
    setSending(true);
    try {
      await upload(`/api/me/sounds/projects/${p.id}/tracks?filename=${encodeURIComponent(file.name)}`, file);
      await reload();
      toast('Son ajouté');
    } catch (e) { toast(e.message, true); } finally { setSending(false); }
  };
  const playTrack = (t) => {
    if (t.locked) return toast('Ce son est privé.', true);
    if (player.now?.track.id === t.id) return navigation.navigate('Lecteur');
    player.play(t, p, playable);
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <Animated.View style={[st.hero, { height: hero, transform: [{ translateY: scrollY.interpolate({ inputRange: [-200, 0, 400], outputRange: [0, 0, -160], extrapolate: 'clamp' }) },
        { scale: scrollY.interpolate({ inputRange: [-200, 0], outputRange: [1.35, 1], extrapolate: 'clamp' }) }] }]}>
        <Backdrop project={p} dim={0.3} />
        <Aurora height={hero} strength={0.22} />
        <Fade from="rgba(9,8,10,0)" to={C.night} style={{ top: hero * 0.35 }} />
      </Animated.View>
      <Animated.ScrollView onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: ND })} scrollEventThrottle={16}
        contentContainerStyle={{ paddingTop: hero - 250, paddingHorizontal: 18, paddingBottom: insets.bottom + 40 + (player?.now ? MINI_HEIGHT : 0), gap: 16 }}>
        <Rise style={{ alignItems: 'center', gap: 12 }}>
          <Cover project={p} size={136} radius={22} style={st.coverShadow} />
          <View style={{ alignItems: 'center', gap: 4 }}>
            <Text style={st.heroTitle} numberOfLines={2}>{p.title}</Text>
            <Small>{[p.artist || p.owner?.name, plural(p.tracks.length, 'titre')].filter(Boolean).join(' · ')}</Small>
          </View>
        </Rise>
        <Rise delay={80} style={{ flexDirection: 'row', gap: 10 }}>
          <Button kind="main" icon="▶" label="Écouter" style={{ flex: 1 }} disabled={!playable.length} onPress={() => { player.play(playable[0], p, playable); navigation.navigate('Lecteur'); }} />
          <Button icon="↗" label="Partager" style={{ flex: 1 }} onPress={() => shareProject(p, data, toast, reload)} />
        </Rise>
        <Rise delay={140} style={st.list}>
          {p.tracks.length === 0 && <P muted style={{ padding: 16 }}>Aucun titre pour l’instant.</P>}
          {p.tracks.map((t, i) => {
            const on = player?.now?.track.id === t.id, v = t.versions.length ? versionOf(t) : null;
            return (
              <Row key={t.id} last={i === p.tracks.length - 1} active={on}
                accessibilityLabel={on ? `Ouvrir le lecteur : ${t.title}` : `Écouter ${t.title}`} onPress={() => playTrack(t)}
                left={<View style={st.num}>{on ? <Bars playing={player.status.playing} color={A.hi} /> : <Text style={st.numText}>{i + 1}</Text>}</View>}
                title={t.title}
                detail={[t.stage && t.stage.toUpperCase(), t.bpm ? `${t.bpm} BPM` : '', t.key, t.lyrics ? 'Paroles' : '', t.comments.length ? plural(t.comments.length, 'retour') : ''].filter(Boolean).join(' · ')}
                right={v?.duration ? <Text style={[st.dur, { marginRight: 14 }]}>{clock(v.duration)}</Text> : null} />
            );
          })}
        </Rise>
        {canAdd && <Button icon="＋" label={sending ? 'Envoi du son…' : 'Ajouter un son du téléphone'} busy={sending} onPress={add} />}
        {p.collaborators.length > 0 && <Small style={{ textAlign: 'center' }}>Avec {[p.owner, ...p.collaborators].filter(Boolean).map((x) => x.name).join(', ')}</Small>}
      </Animated.ScrollView>
    </View>
  );
}

/** La pochette en 3D et son vinyle : il sort sur la droite quand ça joue, tourne, et s'arrête à la pause. */
function Deck({ project, size, playing }) {
  const A = useA();
  const out = useRef(new Animated.Value(playing ? 1 : 0)).current;
  const halo = useBreath(1400, playing);
  useEffect(() => { Animated.spring(out, { toValue: playing ? 1 : 0, useNativeDriver: ND, speed: 6, bounciness: 7 }).start(); }, [playing, out]);
  const sleeve = size * 0.84, disc = sleeve * 0.94;
  const slide = out.interpolate({ inputRange: [0, 1], outputRange: [sleeve * 0.16, sleeve * 0.42] });
  return (
    <Tilt x={8} y={10} duration={4200} style={{ width: sleeve + sleeve * 0.42, height: sleeve, alignSelf: 'center' }}>
      <Animated.View style={[st.coverGlow, { width: sleeve, height: sleeve, borderRadius: 18, shadowColor: A.acc, opacity: halo.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }]} />
      <Animated.View style={{ position: 'absolute', top: (sleeve - disc) / 2, left: (sleeve - disc) / 2, transform: [{ translateX: slide }] }}>
        <Vinyl size={disc} image={project?.cover ? full(project.cover) : null} spinning={playing} />
      </Animated.View>
      <Cover project={project} size={sleeve} radius={18} style={st.coverShadow} />
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.18)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0 }} end={{ x: 0.7, y: 0.7 }}
        style={{ position: 'absolute', width: sleeve, height: sleeve, borderRadius: 18 }} />
    </Tilt>
  );
}

/** Le temps de lecture lissé entre deux nouvelles du lecteur (elles arrivent toutes les 250 ms) : les mots s'allument au bon moment. */
function useSmoothTime(status, on) {
  const base = useRef({ t: 0, at: 0 });
  const [, tick] = useState(0);
  if (base.current.t !== status.currentTime) base.current = { t: status.currentTime, at: Date.now() };
  useEffect(() => {
    if (!on || !status.playing) return undefined;
    const id = setInterval(() => tick((k) => k + 1), 90);
    return () => clearInterval(id);
  }, [on, status.playing]);
  return status.playing ? base.current.t + Math.min(0.3, (Date.now() - base.current.at) / 1000) : status.currentTime;
}

/** Le grand lecteur : fond vidéo du projet, pochette ou paroles synchronisées, forme d'onde avec les retours posés dessus. */
export function Lecteur({ navigation }) {
  const { data, reload } = useSounds();
  const A = useA();
  const player = usePlayer();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [view, setView] = useState('cover');
  const [sheet, setSheet] = useState(null); // 'retours' | 'versions'
  const x = player.now;
  useEffect(() => { if (data && x) player.refresh(data.projects); }, [data]); // eslint-disable-line
  const lines = useMemo(() => parseLyrics(x?.track.lyrics), [x?.track.lyrics]);
  const time = useSmoothTime(player.status, view === 'lyrics');
  const playing = player.status.playing;

  if (!x) return <View style={{ flex: 1, backgroundColor: C.night }}><Empty title="Rien en lecture" action={<Button label="Fermer" onPress={() => navigation.goBack()} />} /></View>;
  const { track: t, project: p } = x;
  const dur = player.status.duration || versionOf(t, x.versionId)?.duration || 0;
  const pos = player.status.currentTime;
  const hasLyrics = lines.some((l) => l.text);
  const coverSize = Math.min(width - 72, height * 0.36);
  const waveW = width - 48;

  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <Backdrop project={p} dim={view === 'lyrics' ? 0.72 : 0.6} />
      <Aurora height={height * 0.6} strength={0.2} />
      <Fade from="rgba(9,8,10,0)" to="rgba(9,8,10,0.92)" style={{ top: height * 0.38 }} />
      <View style={[st.top, { paddingTop: insets.top + 6 }]}>
        <Pressable onPress={() => { tap(); navigation.goBack(); }} hitSlop={12} style={st.round} accessibilityRole="button" accessibilityLabel="Fermer le lecteur">
          <Text style={{ color: C.bone, fontSize: 20, marginTop: -2 }}>⌄</Text>
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Kicker style={{ fontSize: 10.5 }}>En lecture</Kicker>
          <Text style={st.topTitle} numberOfLines={1}>{p?.title}</Text>
        </View>
        <Pressable onPress={() => { tap(); data && p && shareProject(p, data, () => {}, reload); }} hitSlop={12} style={st.round} accessibilityRole="button" accessibilityLabel="Partager le lien d’écoute">
          <Text style={{ color: C.bone, fontSize: 16 }}>↗</Text>
        </Pressable>
      </View>

      <View style={{ flex: 1, justifyContent: 'center', overflow: 'hidden' }}>
        {view === 'lyrics' ? <Lyrics lines={lines} time={time} onSeek={(at) => { player.seek(at); if (!playing) player.toggle(); }} title={t.title} />
          : (
            <Deck project={p} size={coverSize} playing={playing} />
          )}
        {view === 'lyrics' ? <LinearGradient pointerEvents="none" colors={['rgba(9,8,10,0.9)', 'rgba(9,8,10,0)']} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 56 }} /> : null}
      </View>

      <View style={{ paddingHorizontal: 24, paddingBottom: insets.bottom + 18, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={st.title} numberOfLines={1}>{t.title}</Text>
            <Text style={st.artist} numberOfLines={1}>{[p?.artist || p?.owner?.name, t.credits?.feat && `feat. ${t.credits.feat}`].filter(Boolean).join(' · ') || 'ONIRIQUE CLOUD'}</Text>
          </View>
          {x.versionId && x.versionId !== t.currentId ? <Chip label={`V${versionOf(t, x.versionId).n}`} tone="ember" /> : null}
        </View>
        <View>
          <Wave peaks={versionOf(t, x.versionId)?.peaks} seed={t.id} progress={dur ? pos / dur : 0} width={waveW} height={46}
            marks={dur ? t.comments.map((c) => c.at / dur).filter((k) => k >= 0 && k <= 1) : []} onSeek={(k) => player.seek(k * dur)} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: -6 }}>
            <Text style={st.time}>{clock(pos)}</Text><Text style={st.time}>−{clock(Math.max(0, dur - pos))}</Text>
          </View>
        </View>
        <View style={st.controls}>
          <Ctl label="−15" a11y="Reculer de 15 secondes" onPress={() => player.seek(pos - 15)} />
          <Ctl label="⏮" big a11y="Titre précédent" onPress={() => player.step(-1)} />
          <Press onPress={player.toggle} scaleTo={0.9} style={[st.play, { backgroundColor: A.acc, shadowColor: A.acc }]} accessibilityLabel={playing ? 'Pause' : 'Lecture'}>
            <Text style={{ color: A.on, fontSize: 28, marginLeft: playing ? 0 : 5 }}>{playing ? '❚❚' : '▶'}</Text>
          </Press>
          <Ctl label="⏭" big a11y="Titre suivant" onPress={() => player.step(1)} />
          <Ctl label="+15" a11y="Avancer de 15 secondes" onPress={() => player.seek(pos + 15)} />
        </View>
        <View style={st.tools}>
          <Tool label="Paroles" on={view === 'lyrics'} disabled={!hasLyrics} onPress={() => setView(view === 'lyrics' ? 'cover' : 'lyrics')} />
          <Tool label={t.comments.length ? `Retours · ${t.comments.length}` : 'Retours'} onPress={() => setSheet('retours')} />
          <Tool label={t.versions.length > 1 ? `Versions · ${t.versions.length}` : 'Versions'} onPress={() => setSheet('versions')} />
        </View>
      </View>
      <Sheet open={sheet === 'retours'} onClose={() => setSheet(null)} title="Retours">
        <Comments track={t} pos={pos} onSeek={(at) => { player.seek(at); setSheet(null); }} reload={reload} />
      </Sheet>
      <Sheet open={sheet === 'versions'} onClose={() => setSheet(null)} title="Versions">
        <Versions track={t} project={p} reload={reload} onPlay={(v) => { player.play(t, p, x.queue, v.id); setSheet(null); }} current={x.versionId || t.currentId} />
      </Sheet>
    </View>
  );
}

const Ctl = ({ label, a11y, onPress, big }) => (
  <Pressable onPress={() => { tap(); onPress(); }} style={st.ctl} hitSlop={6} accessibilityRole="button" accessibilityLabel={a11y}>
    {({ pressed }) => <Text style={{ color: pressed ? C.haze : C.bone, fontFamily: big ? undefined : F.mono, fontSize: big ? 24 : 14 }}>{label}</Text>}
  </Pressable>
);
function Tool({ label, on, onPress, disabled }) {
  const A = useA();
  return (
    <Pressable onPress={() => { tap(); onPress(); }} disabled={disabled} accessibilityRole="button" accessibilityState={{ selected: !!on, disabled: !!disabled }}
      style={[st.tool, on && { backgroundColor: A.a(0.22), borderColor: A.a(0.55) }, disabled && { opacity: 0.35 }]}>
      <Text style={[st.toolText, on && { color: C.bone }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** Les paroles : la ligne chantée s'allume (mot à mot quand elles sont calées au mot) et reste au tiers de l'écran ; toucher une ligne y va. */
function Lyrics({ lines, time, onSeek, title }) {
  const A = useA();
  const ref = useRef(null);
  const ys = useRef([]);
  const [h, setH] = useState(0);
  const hold = useRef(0);
  const synced = lines.some((l) => l.at != null);
  let current = -1;
  if (synced) for (let i = 0; i < lines.length; i++) if (lines[i].at != null && lines[i].at <= time + 0.15) current = i;
  useEffect(() => {
    if (current < 0 || Date.now() < hold.current || ys.current[current] == null) return;
    ref.current?.scrollTo({ y: Math.max(0, ys.current[current] - h * 0.3), animated: true });
  }, [current, h]);
  if (!lines.some((l) => l.text)) return <Empty title="Pas encore de paroles" text={`Ajoute celles de « ${title} » sur le site : elles s’afficheront ici, synchronisées.`} />;
  return (
    <ScrollView ref={ref} onLayout={(e) => setH(e.nativeEvent.layout.height)} onScrollBeginDrag={() => { hold.current = Date.now() + 4000; }}
      contentContainerStyle={{ paddingHorizontal: 26, paddingTop: h * 0.25, paddingBottom: h * 0.6 }} showsVerticalScrollIndicator={false}>
      {lines.map((l, i) => (
        <View key={i} onLayout={(e) => { ys.current[i] = e.nativeEvent.layout.y; }}>
          <Line line={l} state={!synced ? 'plain' : i === current ? 'on' : i < current ? 'past' : 'next'} time={i === current ? time : 0} color={A.hi}
            onPress={l.at != null ? () => onSeek(l.at) : undefined} />
        </View>
      ))}
      {synced ? null : <Small style={{ marginTop: 18 }}>Paroles pas encore calées sur le son : cale-les sur le site pour qu’elles défilent.</Small>}
    </ScrollView>
  );
}
const Line = memo(function Line({ line, state, time, color, onPress }) {
  // En profondeur : les lignes passées basculent vers le haut, la suivante attend penchée, celle chantée est de face.
  const depth = { past: -1, on: 0, next: 1, plain: 0 }[state];
  const v = useRef(new Animated.Value(depth)).current;
  useEffect(() => { Animated.spring(v, { toValue: depth, useNativeDriver: ND, speed: 12, bounciness: 5 }).start(); }, [depth, v]);
  if (!line.text) return <Text style={[st.line, { fontSize: 22, color: C.muted }]}>{line.at != null ? '♪' : ' '}</Text>;
  const base = state === 'on' ? C.bone : state === 'past' ? 'rgba(244,236,236,0.32)' : state === 'plain' ? C.text : 'rgba(244,236,236,0.5)';
  return (
    <Pressable onPress={onPress && (() => { tap(); onPress(); })} disabled={!onPress} accessibilityRole={onPress ? 'button' : 'text'}>
      <Animated.View style={{ transformOrigin: 'left center', transform: [{ perspective: 700 },
        { rotateX: v.interpolate({ inputRange: [-1, 0, 1], outputRange: ['34deg', '0deg', '-16deg'] }) },
        { scale: v.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.9, state === 'plain' ? 1 : 1.04, 0.95] }) }] }}>
        <Text style={[st.line, { color: base }]}>
          {state === 'on' && line.words
            ? line.words.map((w, k) => <Text key={k} style={{ color: w.at <= time + 0.05 ? C.bone : 'rgba(244,236,236,0.42)', textShadowColor: w.at <= time + 0.05 ? color : 'transparent', textShadowRadius: 14 }}>{w.text}{k < line.words.length - 1 ? ' ' : ''}</Text>)
            : line.text}
        </Text>
      </Animated.View>
    </Pressable>
  );
});

/** Une feuille qui monte du bas (retours, versions). */
function Sheet({ open, onClose, title, children }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={st.backdrop} onPress={onClose} accessibilityLabel="Fermer" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ maxHeight: height * 0.78 }}>
        <View style={[st.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={st.handle} />
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
            <Text style={[st.title, { flex: 1, fontSize: 18 }]}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Fermer"><Text style={{ color: C.haze, fontSize: 22 }}>✕</Text></Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 6 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Comments({ track: t, pos, onSeek, reload }) {
  const A = useA();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const at = useRef(pos);
  if (!text) at.current = pos; // le moment est pris quand on commence à écrire
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await call(`/api/me/sounds/tracks/${t.id}/comments`, { body: text.trim(), at: Math.round(at.current) });
      setText('');
      await reload();
      toast('Retour posé');
    } catch (e) { toast(e.message, true); } finally { setBusy(false); }
  };
  return (
    <>
      {t.comments.length === 0 && <P muted>Pas encore de retour. Le tien se posera à {clock(at.current)}.</P>}
      {[...t.comments].sort((a, b) => a.at - b.at).map((c) => (
        <Pressable key={c.id} onPress={() => { tap(); onSeek(c.at); }} style={st.comment} accessibilityRole="button" accessibilityLabel={`Aller à ${clock(c.at)} : ${c.body}`}>
          <View style={[st.at, { backgroundColor: A.a(0.16) }]}><Text style={[st.atText, { color: A.hi }]}>{clock(c.at)}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={st.author}>{c.author} <Text style={{ color: C.muted, fontFamily: undefined }}>· {since(c.createdAt)}</Text></Text>
            <Text style={[st.body, c.resolved && { color: C.muted, textDecorationLine: 'line-through' }]}>{c.body}</Text>
          </View>
        </Pressable>
      ))}
      <Field placeholder={`Ton retour à ${clock(at.current)}`} value={text} onChangeText={setText} multiline accessibilityLabel="Ton retour" />
      <Button kind="main" label="Poser le retour" onPress={send} busy={busy} disabled={!text.trim()} />
    </>
  );
}

function Versions({ track: t, project: p, reload, onPlay, current }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const file = await pickAudio();
    if (!file) return;
    setBusy(true);
    try {
      await upload(`/api/me/sounds/tracks/${t.id}/versions?filename=${encodeURIComponent(file.name)}`, file);
      await reload();
      toast('Nouvelle version ajoutée');
    } catch (e) { toast(e.message, true); } finally { setBusy(false); }
  };
  return (
    <>
      {[...t.versions].reverse().map((v, i, all) => (
        <Row key={v.id} last={i === all.length - 1} active={v.id === current} onPress={() => onPlay(v)}
          left={<Text style={st.numText}>V{v.n}</Text>} title={v.note || v.filename}
          detail={`${clock(v.duration)} · ${since(v.createdAt)}${v.id === t.currentId ? ' · celle qu’on écoute' : ''}`} />
      ))}
      {p?.mine && <Button label="Ajouter une version" icon="＋" onPress={add} busy={busy} />}
    </>
  );
}

const st = StyleSheet.create({
  plus: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  create: { borderWidth: 1, borderRadius: 22, padding: 16, gap: 12 },
  project: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 10, borderRadius: 20, borderWidth: 1, borderColor: 'transparent' },
  pTitle: { fontFamily: F.semi, fontSize: 16.5, color: C.bone },
  pSub: { fontSize: 13.5, color: C.haze },
  chev: { fontSize: 26, color: C.muted, marginRight: 4 },
  hero: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  flow: { height: 210, marginHorizontal: -18, alignItems: 'center', justifyContent: 'center' },
  flowItem: { position: 'absolute', top: 10 },
  flowCover: { shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 22, shadowOffset: { width: 0, height: 16 }, elevation: 12 },
  floor: { position: 'absolute', left: 30, right: 30, bottom: 2, height: 26, borderRadius: 999, opacity: 0.9 },
  coverShadow: { shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 24, shadowOffset: { width: 0, height: 12 } },
  heroTitle: { fontFamily: F.display, fontSize: 26, lineHeight: 32, color: C.bone, textAlign: 'center' },
  list: { backgroundColor: 'rgba(18,16,18,0.7)', borderRadius: 22, borderWidth: 1, borderColor: C.line, paddingLeft: 14 },
  num: { width: 22, alignItems: 'center' },
  numText: { fontFamily: F.mono, fontSize: 13, color: C.haze, textAlign: 'center', minWidth: 22 },
  dur: { fontFamily: F.mono, fontSize: 12.5, color: C.haze },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 10 },
  round: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  topTitle: { fontFamily: F.semi, fontSize: 14, color: C.bone, marginTop: 2 },
  coverGlow: { position: 'absolute', shadowOpacity: 0.7, shadowRadius: 40, shadowOffset: { width: 0, height: 10 }, backgroundColor: C.deep },
  title: { fontFamily: F.display, fontSize: 21, lineHeight: 27, color: C.bone },
  artist: { fontSize: 15, color: C.text, marginTop: 2 },
  time: { fontFamily: F.mono, fontSize: 11.5, color: C.haze },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ctl: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  play: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.55, shadowRadius: 22, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  tools: { flexDirection: 'row', gap: 8 },
  tool: { flex: 1, minHeight: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: C.line, paddingHorizontal: 6 },
  toolText: { fontFamily: F.semi, fontSize: 13.5, color: C.text },
  line: { fontFamily: F.semi, fontSize: 27, lineHeight: 36, fontWeight: '700', marginVertical: 7 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: '#151113', borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: C.lineStrong, paddingHorizontal: 18, paddingTop: 10 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.lineStrong, marginBottom: 12 },
  comment: { flexDirection: 'row', gap: 12, paddingVertical: 6 },
  at: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3, alignSelf: 'flex-start', marginTop: 1 },
  atText: { fontFamily: F.mono, fontSize: 12 },
  author: { fontFamily: F.semi, fontSize: 14, color: C.bone },
  body: { fontSize: 15, lineHeight: 21, color: C.text, marginTop: 2 },
});
