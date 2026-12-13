// Le lecteur du Cloud : un seul pour toute l'appli, il continue d'un écran à l'autre (et écran verrouillé), passe au
// titre suivant du projet, et montre un mini-lecteur en verre en bas des écrans.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { BlurView } from 'expo-blur';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { full } from './api';
import { Bars, C, F, ND, tap, useA } from './ui';

const Ctx = createContext(null);
export const usePlayer = () => useContext(Ctx);
export const versionOf = (track, versionId) => track.versions.find((v) => v.id === versionId) || track.versions.find((v) => v.id === track.currentId) || track.versions.at(-1);

export function PlayerProvider({ children }) {
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [now, setNow] = useState(null); // { track, project, queue, versionId }
  const nowRef = useRef(null);
  nowRef.current = now;

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(() => {});
  }, []);

  const play = (track, project, queue = project?.tracks || [track], versionId = null) => {
    const url = versionOf(track, versionId)?.url;
    if (!url) return;
    setNow({ track, project, queue: queue.filter((t) => !t.locked && t.versions.length), versionId });
    player.replace({ uri: full(url) });
    player.play();
    if (ND) player.setActiveForLockScreen?.(true, { title: track.title, artist: project?.artist || project?.title || 'ONIRIQUE', artworkUrl: project?.cover ? full(project.cover) : undefined });
  };
  const step = (k) => {
    const x = nowRef.current;
    if (!x) return;
    const i = x.queue.findIndex((t) => t.id === x.track.id), next = x.queue[i + k];
    if (next) play(next, x.project, x.queue);
    else if (k < 0) player.seekTo(0);
  };
  // Fin du titre : le suivant du projet.
  useEffect(() => { if (status.didJustFinish) step(1); }, [status.didJustFinish]); // eslint-disable-line

  const value = {
    now, status, play, step,
    // Les données du Cloud ont été relues : le titre en cours garde ses nouveaux retours, versions et paroles.
    refresh: (projects) => setNow((x) => {
      const p = x && projects.find((y) => y.id === x.project?.id), t = p?.tracks.find((y) => y.id === x.track.id);
      return t ? { ...x, project: p, track: t, queue: x.queue.map((q) => p.tracks.find((y) => y.id === q.id) || q) } : x;
    }),
    toggle: () => (status.playing ? player.pause() : player.play()),
    seek: (sec) => player.seekTo(Math.max(0, Math.min(sec, status.duration || sec))),
    isPlaying: (id) => now?.track.id === id && status.playing,
    stop: () => { player.pause(); if (ND) player.setActiveForLockScreen?.(false); setNow(null); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Le mini-lecteur posé en bas : il monte quand un titre démarre ; toucher ouvre le grand lecteur, le bouton met en pause. */
export function MiniPlayer({ onOpen }) {
  const p = usePlayer();
  const A = useA();
  const insets = useSafeAreaInsets();
  const rise = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(rise, { toValue: p?.now ? 1 : 0, useNativeDriver: ND, speed: 14, bounciness: 6 }).start(); }, [!!p?.now]); // eslint-disable-line
  if (!p?.now) return null;
  const { track, project } = p.now, ratio = p.status.duration ? p.status.currentTime / p.status.duration : 0;
  return (
    <Animated.View style={[m.wrap, { bottom: insets.bottom + 10, opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [90, 0] }) }] }]}>
      <BlurView intensity={50} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: Platform.OS === 'ios' ? 'rgba(20,14,16,0.55)' : 'rgba(26,20,22,0.96)' }]} />
      <Pressable style={m.body} onPress={() => { tap(); onOpen(p.now); }} accessibilityRole="button" accessibilityLabel={`Ouvrir le lecteur : ${track.title}`}>
        {project?.cover ? <Image source={full(project.cover)} style={m.cover} /> : <View style={[m.cover, { backgroundColor: A.lo }]} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={m.title} numberOfLines={1}>{track.title}</Text>
          <Text style={m.sub} numberOfLines={1}>{project?.artist || project?.title}</Text>
        </View>
        <Bars playing={p.status.playing} color={A.hi} />
      </Pressable>
      <Pressable onPress={() => { tap(); p.toggle(); }} style={m.btn} hitSlop={8} accessibilityRole="button" accessibilityLabel={p.status.playing ? 'Pause' : 'Lecture'}>
        <Text style={m.icon}>{p.status.playing ? '❚❚' : '▶'}</Text>
      </Pressable>
      <View style={m.track}><View style={[m.fill, { width: `${ratio * 100}%`, backgroundColor: A.acc }]} /></View>
    </Animated.View>
  );
}
export const MINI_HEIGHT = 76;

const m = StyleSheet.create({
  wrap: { position: 'absolute', left: 10, right: 10, height: 64, borderRadius: 20, borderWidth: 1, borderColor: C.lineStrong,
    flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 4, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, height: '100%', paddingRight: 6 },
  cover: { width: 46, height: 46, borderRadius: 11 },
  title: { fontFamily: F.semi, fontSize: 15, color: C.bone },
  sub: { fontSize: 13, color: C.haze, marginTop: 1 },
  btn: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  icon: { color: C.bone, fontSize: 18 },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: C.line },
  fill: { height: 2 },
});
