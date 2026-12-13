// Le lecteur du Cloud : un seul pour toute l'appli, il continue d'un écran à l'autre (et écran verrouillé), passe au
// titre suivant du projet, et montre un mini-lecteur en bas des écrans.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { full } from './api';
import { C, F, tap } from './ui';

const Ctx = createContext(null);
export const usePlayer = () => useContext(Ctx);
const urlOf = (track, versionId) => (track.versions.find((v) => v.id === versionId) || track.versions.find((v) => v.id === track.currentId) || track.versions.at(-1))?.url;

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
    const url = urlOf(track, versionId);
    if (!url) return;
    setNow({ track, project, queue: queue.filter((t) => !t.locked), versionId });
    player.replace({ uri: full(url) });
    player.play();
    if (Platform.OS !== 'web') player.setActiveForLockScreen?.(true, { title: track.title, artist: project?.artist || project?.title || 'ONIRIQUE', artworkUrl: project?.cover ? full(project.cover) : undefined });
  };
  const step = (k) => {
    const x = nowRef.current;
    if (!x) return;
    const i = x.queue.findIndex((t) => t.id === x.track.id), next = x.queue[i + k];
    if (next) play(next, x.project, x.queue);
  };
  // Fin du titre : le suivant du projet.
  useEffect(() => { if (status.didJustFinish) step(1); }, [status.didJustFinish]); // eslint-disable-line

  const value = {
    now, status, play, step,
    toggle: () => (status.playing ? player.pause() : player.play()),
    seek: (sec) => player.seekTo(Math.max(0, sec)),
    isPlaying: (id) => now?.track.id === id && status.playing,
    stop: () => { player.pause(); if (Platform.OS !== 'web') player.setActiveForLockScreen?.(false); setNow(null); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Le mini-lecteur posé en bas : toucher ouvre le titre, le bouton met en pause. */
export function MiniPlayer({ onOpen }) {
  const p = usePlayer();
  const insets = useSafeAreaInsets();
  if (!p?.now) return null;
  const { track, project } = p.now, ratio = p.status.duration ? p.status.currentTime / p.status.duration : 0;
  return (
    <View style={[m.wrap, { bottom: insets.bottom + 10 }]}>
      <Pressable style={m.body} onPress={() => { tap(); onOpen(p.now); }} accessibilityRole="button" accessibilityLabel={`Ouvrir ${track.title}`}>
        {project?.cover ? <Image source={full(project.cover)} style={m.cover} /> : <View style={[m.cover, { backgroundColor: C.blood }]} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={m.title} numberOfLines={1}>{track.title}</Text>
          <Text style={m.sub} numberOfLines={1}>{project?.title}</Text>
        </View>
      </Pressable>
      <Pressable onPress={() => { tap(); p.toggle(); }} style={m.btn} hitSlop={8} accessibilityRole="button" accessibilityLabel={p.status.playing ? 'Pause' : 'Lecture'}>
        <Text style={m.icon}>{p.status.playing ? '❚❚' : '▶'}</Text>
      </Pressable>
      <View style={m.track}><View style={[m.fill, { width: `${ratio * 100}%` }]} /></View>
    </View>
  );
}
export const MINI_HEIGHT = 76;

const m = StyleSheet.create({
  wrap: { position: 'absolute', left: 10, right: 10, height: 64, borderRadius: 18, backgroundColor: '#1a1416', borderWidth: 1, borderColor: C.lineStrong,
    flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 4, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, height: '100%' },
  cover: { width: 46, height: 46, borderRadius: 10 },
  title: { fontFamily: F.semi, fontSize: 15, color: C.bone },
  sub: { fontSize: 13, color: C.haze, marginTop: 1 },
  btn: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  icon: { color: C.bone, fontSize: 18 },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: C.line },
  fill: { height: 2, backgroundColor: C.ember },
});
