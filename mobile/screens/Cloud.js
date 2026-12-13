// ONIRIQUE CLOUD sur téléphone : écouter, partager, commenter, ajouter un son ou une version. L'édition fine (crédits,
// splits, mails de pack, pages de liens, dossiers) reste sur le site.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import * as DocumentPicker from 'expo-document-picker';
import { call, copy, full, shareLink, upload } from '../api';
import { Button, C, Card, Chip, Empty, F, Failed, Field, H1, Kicker, Loading, P, Page, Row, Segments, Small, clock, plural, since, tap, useToast } from '../ui';
import { usePlayer, MINI_HEIGHT } from '../player';

// Une seule lecture de « Mes sons » partagée par les trois écrans du Cloud.
let cache = null, pending = null;
const listeners = new Set();
const reloadSounds = () => (pending ||= call('/api/me/sounds').then((d) => { cache = d; listeners.forEach((f) => f(d)); return d; }).finally(() => { pending = null; }));
function useSounds() {
  const [data, setData] = useState(cache);
  const [error, setError] = useState(null);
  useEffect(() => {
    listeners.add(setData);
    reloadSounds().then(() => setError(null), setError);
    return () => listeners.delete(setData);
  }, []);
  return { data, error, reload: () => reloadSounds().then(() => setError(null), setError) };
}
const projectOf = (d, id) => d?.projects.find((p) => p.id === id);
const audible = (p) => p.kind !== 'covers' && p.kind !== 'trash';
const pickAudio = async () => {
  const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
  return r.canceled ? null : r.assets[0];
};

function Cover({ project, size, radius = 12 }) {
  if (project?.cover) return <Image source={full(project.cover)} style={{ width: size, height: size, borderRadius: radius }} transition={150} />;
  return (
    <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: C.deep, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: F.display, fontSize: size / 3, color: C.blood }}>{(project?.title || '?')[0].toUpperCase()}</Text>
    </View>
  );
}

export function CloudList({ navigation }) {
  const { data, error, reload } = useSounds();
  const player = usePlayer();
  const toast = useToast();
  const [tab, setTab] = useState('mine');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(null); // null : fermé ; '' et plus : le titre tapé

  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: () => (
      <Pressable onPress={() => { tap(); setCreating((c) => (c === null ? '' : null)); }} hitSlop={10} accessibilityRole="button" accessibilityLabel="Nouveau projet">
        <Text style={{ color: C.emberHi, fontSize: 28, lineHeight: 30 }}>+</Text>
      </Pressable>
    ) });
  }, [navigation]);

  const list = useMemo(() => {
    if (!data) return [];
    const words = q.trim().toLowerCase();
    return data.projects.filter(audible).filter((p) => (tab === 'mine' ? p.mine : !p.mine))
      .filter((p) => !words || [p.title, p.artist, ...p.tracks.map((t) => t.title)].join(' ').toLowerCase().includes(words));
  }, [data, tab, q]);

  if (!data) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  const shared = data.projects.filter(audible).filter((p) => !p.mine).length;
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
    <Page onRefresh={reload} footer={player?.now ? MINI_HEIGHT : 0}>
      {creating !== null && (
        <Card glow>
          <Field label="Nouveau projet" placeholder="Titre du projet" value={creating} onChangeText={setCreating} autoFocus onSubmitEditing={create} returnKeyType="done" />
          <Button kind="main" label="Créer" onPress={create} />
        </Card>
      )}
      <Field placeholder="Chercher un projet ou un titre" value={q} onChangeText={setQ} clearButtonMode="while-editing" accessibilityLabel="Chercher" autoCorrect={false} />
      {shared > 0 && <Segments value={tab} onChange={setTab} items={[['mine', 'Mes projets'], ['shared', 'Partagés avec moi', shared]]} />}
      {list.length === 0 ? (
        <Empty title={q ? 'Rien trouvé' : 'Aucun projet'} text={q ? 'Essaie un autre mot.' : 'Crée ton premier projet avec le + en haut, puis ajoute tes sons depuis ton téléphone.'} />
      ) : list.map((p) => (
        <Pressable key={p.id} onPress={() => { tap(); navigation.navigate('Projet', { id: p.id }); }} accessibilityRole="button"
          accessibilityLabel={`${p.title}, ${plural(p.tracks.length, 'titre')}`} style={({ pressed }) => [st.project, pressed && { backgroundColor: C.glassHi }]}>
          <Cover project={p} size={64} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={st.pTitle} numberOfLines={1}>{p.title}</Text>
            <Text style={st.pSub} numberOfLines={1}>{[p.mine ? p.artist : p.owner?.name, plural(p.tracks.length, 'titre')].filter(Boolean).join(' · ')}</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
              {p.kind === 'pack' && <Chip label="Pack" tone="ember" />}
              {p.collaborators.length > 0 && <Chip label={plural(p.collaborators.length + 1, 'membre')} />}
              {p.releaseDate ? <Chip label={`Sortie ${new Date(p.releaseDate).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`} /> : null}
            </View>
          </View>
          {player?.now?.project?.id === p.id && player.status.playing ? <Text style={{ color: C.ember }}>♪</Text> : <Text style={st.chev}>›</Text>}
        </Pressable>
      ))}
    </Page>
  );
}

export function Project({ route, navigation }) {
  const { data, error, reload } = useSounds();
  const player = usePlayer();
  const toast = useToast();
  const [sending, setSending] = useState(false);
  const p = projectOf(data, route.params.id);
  const { width } = useWindowDimensions();
  useLayoutEffect(() => { navigation.setOptions({ title: p?.title || '' }); }, [navigation, p?.title]);

  if (!data) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  if (!p) return <Empty title="Projet introuvable" text="Il a peut-être été supprimé." />;
  const canAdd = p.mine || p.membersAdd;
  const playable = p.tracks.filter((t) => !t.locked && t.versions.length);

  const share = async () => {
    try {
      const existing = data.links.find((l) => l.projectId === p.id && !l.password && !(l.expiresAt && l.expiresAt < Date.now()));
      const link = existing || await call('/api/me/sounds/links', { projectId: p.id });
      await copy(link.url);
      toast('Lien d’écoute copié');
      await shareLink(link.url, p.title);
      if (!existing) reload();
    } catch (e) { toast(e.message, true); }
  };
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

  return (
    <Page onRefresh={reload} footer={player?.now ? MINI_HEIGHT : 0}>
      <View style={{ alignItems: 'center', gap: 12, paddingTop: 4 }}>
        <Cover project={p} size={Math.min(220, width * 0.55)} radius={20} />
        <View style={{ alignItems: 'center', gap: 4 }}>
          <H1 style={{ textAlign: 'center', fontSize: 22, lineHeight: 28 }}>{p.title}</H1>
          <Small>{[p.artist || p.owner?.name, plural(p.tracks.length, 'titre')].filter(Boolean).join(' · ')}</Small>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button kind="main" icon="▶" label="Écouter" style={{ flex: 1 }} disabled={!playable.length} onPress={() => player.play(playable[0], p, playable)} />
        <Button icon="↗" label="Partager" style={{ flex: 1 }} onPress={share} />
      </View>
      <Card style={{ paddingVertical: 4 }}>
        {p.tracks.length === 0 && <P muted style={{ paddingVertical: 14 }}>Aucun titre pour l’instant.</P>}
        {p.tracks.map((t, i) => {
          const on = player?.now?.track.id === t.id;
          return (
            <Row key={t.id} last={i === p.tracks.length - 1} active={on}
              accessibilityLabel={`${on && player.status.playing ? 'Pause' : 'Écouter'} ${t.title}`}
              onPress={() => (t.locked ? toast('Ce son est privé.', true) : on ? player.toggle() : player.play(t, p, playable))}
              left={<Text style={[st.num, on && { color: C.ember }]}>{on && player.status.playing ? '♪' : i + 1}</Text>}
              title={t.title}
              detail={[t.stage && t.stage.toUpperCase(), t.bpm ? `${t.bpm} BPM` : '', t.key, t.versions.length > 1 ? plural(t.versions.length, 'version') : '', t.comments.length ? plural(t.comments.length, 'commentaire') : ''].filter(Boolean).join(' · ')}
              right={(
                <Pressable onPress={() => { tap(); navigation.navigate('Titre', { trackId: t.id, projectId: p.id }); }} hitSlop={12}
                  style={st.more} accessibilityRole="button" accessibilityLabel={`Détails de ${t.title}`}>
                  <Text style={{ color: C.haze, fontSize: 20, lineHeight: 22 }}>⋯</Text>
                </Pressable>
              )} />
          );
        })}
      </Card>
      {canAdd && <Button icon="＋" label={sending ? 'Envoi du son…' : 'Ajouter un son du téléphone'} busy={sending} onPress={add} />}
      {p.collaborators.length > 0 && (
        <Small style={{ textAlign: 'center' }}>Avec {[p.owner, ...p.collaborators].filter((x) => x).map((x) => x.name).join(', ')}</Small>
      )}
    </Page>
  );
}

export function Track({ route, navigation }) {
  const { data, error, reload } = useSounds();
  const player = usePlayer();
  const toast = useToast();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState('comments');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const p = projectOf(data, route.params.projectId);
  const t = p?.tracks.find((x) => x.id === route.params.trackId);
  useLayoutEffect(() => { navigation.setOptions({ title: p?.title || '' }); }, [navigation, p?.title]);
  // Ce titre jouait et le lecteur est passé au suivant : la page le suit.
  const wasCurrent = useRef(false);
  const nowId = player.now?.track.id;
  useEffect(() => {
    if (wasCurrent.current && nowId && nowId !== route.params.trackId) navigation.setParams({ trackId: nowId, projectId: player.now.project?.id });
    wasCurrent.current = nowId === route.params.trackId;
  }, [nowId, route.params.trackId]); // eslint-disable-line

  if (!data) return error ? <Failed error={error} retry={reload} /> : <Loading />;
  if (!t) return <Empty title="Titre introuvable" />;
  const current = player.now?.track.id === t.id, st_ = player.status;
  const pos = current ? st_.currentTime : 0, dur = current ? st_.duration || 0 : t.versions.at(-1)?.duration || 0;
  const playable = p.tracks.filter((x) => !x.locked && x.versions.length);
  const tabs = [['comments', t.comments.length ? `Retours · ${t.comments.length}` : 'Retours'], ['versions', 'Versions', t.versions.length > 1 ? t.versions.length : 0], ...(t.lyrics ? [['lyrics', 'Paroles']] : [])];
  const barW = width - 36;

  const send = async () => {
    if (!comment.trim()) return;
    setBusy(true);
    try {
      await call(`/api/me/sounds/tracks/${t.id}/comments`, { body: comment.trim(), at: Math.round(pos) });
      setComment('');
      await reload();
    } catch (e) { toast(e.message, true); } finally { setBusy(false); }
  };
  const newVersion = async () => {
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
    <Page onRefresh={reload}>
      <View style={{ alignItems: 'center', gap: 14 }}>
        <Cover project={p} size={Math.min(300, width - 90)} radius={24} />
        <View style={{ alignItems: 'center', gap: 4, width: '100%' }}>
          <Text style={st.bigTitle} numberOfLines={2}>{t.title}</Text>
          <Small>{p.artist || p.owner?.name || p.title}</Small>
        </View>
      </View>
      <View>
        <Pressable onPress={(e) => current && dur && player.seek((e.nativeEvent.locationX / barW) * dur)} style={st.seekHit}
          accessibilityRole="adjustable" accessibilityLabel="Position dans le titre" accessibilityValue={{ text: `${clock(pos)} sur ${clock(dur)}` }}>
          <View style={st.seek}><View style={[st.seekFill, { width: dur ? `${Math.min(100, (pos / dur) * 100)}%` : 0 }]} /></View>
        </Pressable>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Small>{clock(pos)}</Small><Small>{clock(dur)}</Small></View>
      </View>
      <View style={st.controls}>
        <Ctl label="⏮" a11y="Titre précédent" onPress={() => (current ? player.step(-1) : null)} />
        <Ctl label="−15" a11y="Reculer de 15 secondes" onPress={() => current && player.seek(pos - 15)} />
        <Pressable onPress={() => { tap(); current ? player.toggle() : player.play(t, p, playable); }} style={st.playBig}
          accessibilityRole="button" accessibilityLabel={current && st_.playing ? 'Pause' : 'Lecture'}>
          <Text style={{ color: C.bone, fontSize: 26, marginLeft: current && st_.playing ? 0 : 4 }}>{current && st_.playing ? '❚❚' : '▶'}</Text>
        </Pressable>
        <Ctl label="+15" a11y="Avancer de 15 secondes" onPress={() => current && player.seek(pos + 15)} />
        <Ctl label="⏭" a11y="Titre suivant" onPress={() => (current ? player.step(1) : null)} />
      </View>

      <Segments value={tab} onChange={setTab} items={tabs} />
      {tab === 'comments' && (
        <Card>
          {t.comments.length === 0 && <P muted>Pas encore de commentaire. Le tien sera placé à {clock(pos)}.</P>}
          {t.comments.map((c) => (
            <Pressable key={c.id} onPress={() => current && player.seek(c.at)} style={st.comment} accessibilityRole="button" accessibilityLabel={`Aller à ${clock(c.at)} : ${c.body}`}>
              <Text style={st.at}>{clock(c.at)}</Text>
              <View style={{ flex: 1 }}>
                <Text style={st.author}>{c.author} <Text style={{ color: C.muted, fontFamily: undefined }}>· {since(c.createdAt)}</Text></Text>
                <Text style={[st.body, c.resolved && { color: C.muted, textDecorationLine: 'line-through' }]}>{c.body}</Text>
              </View>
            </Pressable>
          ))}
          <Field placeholder={`Commenter à ${clock(pos)}`} value={comment} onChangeText={setComment} multiline accessibilityLabel="Ton commentaire" />
          <Button kind="main" label="Envoyer" onPress={send} busy={busy} disabled={!comment.trim()} />
        </Card>
      )}
      {tab === 'versions' && (
        <Card style={{ paddingVertical: 4 }}>
          {[...t.versions].reverse().map((v, i, all) => {
            const on = current && player.now.versionId === v.id;
            return <Row key={v.id} last={i === all.length - 1} active={on} onPress={() => player.play(t, p, playable, v.id)}
              left={<Text style={st.num}>V{v.n}</Text>} title={v.note || v.filename} detail={`${clock(v.duration)} · ${since(v.createdAt)}${v.id === t.currentId ? ' · celle qu’on écoute' : ''}`} />;
          })}
          {p.mine && <Button label="Ajouter une version" icon="＋" onPress={newVersion} busy={busy} style={{ marginVertical: 10 }} />}
        </Card>
      )}
      {tab === 'lyrics' && <Card><Text style={st.lyrics} selectable>{t.lyrics}</Text></Card>}
      {(t.credits?.feat || t.bpm || t.key) ? <Kicker style={{ textAlign: 'center' }}>{[t.credits?.feat && `feat. ${t.credits.feat}`, t.bpm && `${t.bpm} BPM`, t.key].filter(Boolean).join(' · ')}</Kicker> : null}
    </Page>
  );
}

const Ctl = ({ label, a11y, onPress }) => (
  <Pressable onPress={() => { tap(); onPress(); }} style={st.ctl} hitSlop={6} accessibilityRole="button" accessibilityLabel={a11y}>
    <Text style={{ color: C.text, fontFamily: F.mono, fontSize: 15 }}>{label}</Text>
  </Pressable>
);

const st = StyleSheet.create({
  project: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 10, marginHorizontal: -10, borderRadius: 18 },
  pTitle: { fontFamily: F.semi, fontSize: 16.5, color: C.bone },
  pSub: { fontSize: 13.5, color: C.haze },
  chev: { fontSize: 26, color: C.muted },
  num: { width: 26, textAlign: 'center', fontFamily: F.mono, fontSize: 13, color: C.haze },
  more: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  bigTitle: { fontFamily: F.display, fontSize: 22, lineHeight: 28, color: C.bone, textAlign: 'center' },
  seekHit: { paddingVertical: 12 },
  seek: { height: 4, borderRadius: 2, backgroundColor: C.lineStrong, overflow: 'hidden' },
  seekFill: { height: 4, backgroundColor: C.ember },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  ctl: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  playBig: { width: 76, height: 76, borderRadius: 38, backgroundColor: C.ember, alignItems: 'center', justifyContent: 'center',
    shadowColor: C.ember, shadowOpacity: 0.45, shadowRadius: 20, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  comment: { flexDirection: 'row', gap: 12, paddingVertical: 8 },
  at: { fontFamily: F.mono, fontSize: 12.5, color: C.emberHi, width: 40, paddingTop: 2 },
  author: { fontFamily: F.semi, fontSize: 14, color: C.bone },
  body: { fontSize: 15, lineHeight: 21, color: C.text, marginTop: 2 },
  lyrics: { fontSize: 16, lineHeight: 26, color: C.text },
});
