// Le Cockpit sur téléphone : ce qui se fait avec le téléphone en main. Publier la vidéo du jour (description copiée,
// vidéo envoyée à TikTok par le menu Partager), cocher les commentaires, voir la semaine et ses chiffres. Les réglages,
// campagnes, labo, audience et réseau restent sur le site.
import { useEffect, useState } from 'react';
import { Alert, Linking, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { call, copy, full, shareVideo, tz } from '../api';
import { Button, C, Card, Chip, Empty, F, Failed, Field, H1, H2, Kicker, Loading, P, Page, Row, Segments, Small, dayName, hm, n, plural, tap, useToast } from '../ui';

const q = `?tz=${encodeURIComponent(tz)}`;
// Les alertes qui renvoient à un onglet du site (Audience, Croissance…) n'ont pas leur place ici.
const forPhone = (a) => !/onglet|Croissance|Réseau/.test(a.text);
const confirm = (title, text, ok) => (Platform.OS === 'web' ? Promise.resolve(window.confirm(`${title}\n\n${text}`))
  : new Promise((done) => Alert.alert(title, text, [{ text: 'Annuler', style: 'cancel', onPress: () => done(false) }, { text: ok, onPress: () => done(true) }])));

export function Cockpit() {
  const [tab, setTab] = useState('jour');
  const [pilot, setPilot] = useState(null);
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const load = async () => {
    try {
      const day = await call(`/api/cockpit/pilot${q}`); // d'abord : il range avant qu'on lise
      const read = await call(`/api/cockpit${q}`);
      setPilot(day); setState(read); setError(null);
    } catch (e) { setError(e); }
  };
  useEffect(() => { load(); }, []);
  // L'atelier monte encore des vidéos : on relit toutes les 45 s.
  useEffect(() => {
    if (!pilot?.on || !pilot.items.some((i) => i.state === 'making')) return undefined;
    const t = setInterval(() => call(`/api/cockpit/pilot${q}`).then(setPilot).catch(() => {}), 45_000);
    return () => clearInterval(t);
  }, [pilot]);

  if (!pilot || !state) return error ? <Failed error={error} retry={load} /> : <Loading />;
  const ready = pilot.items.filter((i) => i.state === 'ready').length;
  return (
    <Page onRefresh={load}>
      <Segments value={tab} onChange={setTab} items={[['jour', 'Aujourd’hui', ready], ['semaine', 'Semaine'], ['chiffres', 'Chiffres']]} />
      {tab === 'jour' && <Today pilot={pilot} state={state} reload={load} />}
      {tab === 'semaine' && <Week state={state} />}
      {tab === 'chiffres' && <Stats state={state} />}
    </Page>
  );
}

function Today({ pilot, state, reload }) {
  const toast = useToast();
  const [current, setCurrent] = useState(null);
  const ready = pilot.items.filter((i) => i.state === 'ready');
  const now = ready.find((i) => i.video.id === current) || ready[0];
  const rest = pilot.items.filter((i) => i !== now);
  const total = pilot.items.length + pilot.done.length;
  const important = state.alerts.filter((a) => a.level === 'high' && forPhone(a));
  const act = (fn, done) => async () => { try { if (await fn() === false) return; await reload(); if (done) toast(done); } catch (e) { toast(e.message, true); } };
  const replies = act(() => call(`/api/cockpit/days/${pilot.day}`, { replies: !pilot.replies.done }, 'PUT'), pilot.replies.done ? 'Décoché' : 'Commentaires faits');

  return (
    <>
      <View style={st.head}>
        <View style={{ flex: 1 }}>
          <Kicker>{dayName(pilot.day)}</Kicker>
          <H1 style={{ marginTop: 4 }}>Ta journée</H1>
        </View>
        <View style={st.count} accessibilityLabel={`${pilot.done.length} publiées sur ${total}`}>
          <Text style={st.countText}>{pilot.done.length}/{total}</Text>
          <Text style={st.countSub}>publiées</Text>
        </View>
      </View>

      {important.map((a, i) => <Card key={i} glow><P>{a.text}</P></Card>)}

      {now ? <NowPost key={now.video.id} item={now} reload={reload} act={act} /> : (
        <Card>
          <H2>{pilot.mode.perDay === 0 ? 'Pause aujourd’hui' : pilot.campaigns && !pilot.campaigns.count ? 'Aucun morceau en campagne' : pilot.items.length ? 'L’atelier prépare tes vidéos' : 'Journée finie'}</H2>
          <P muted>{pilot.mode.perDay === 0 ? 'Rien à publier : profite.'
            : pilot.campaigns && !pilot.campaigns.count ? 'Choisis les morceaux à pousser dans le Cockpit sur ordinateur : l’atelier montera les vidéos et elles arriveront ici.'
            : pilot.items.length ? `Quelques minutes par vidéo. ${pilot.note ? `Atelier : ${pilot.note}.` : ''}`
            : pilot.replies.done ? 'Tout est publié et les commentaires sont faits. Bien joué.' : 'Tout est publié. Il reste les commentaires.'}</P>
          {pilot.nextAt ? <Small>La prochaine : {new Date(pilot.nextAt).toLocaleDateString('fr-FR', { weekday: 'long' })} à {hm(pilot.nextAt)}.</Small> : null}
        </Card>
      )}

      <Card style={{ paddingVertical: 4 }}>
        {rest.map((i, k) => i.video ? (
          <Row key={i.video.id} onPress={() => setCurrent(i.video.id)}
            left={<Image source={full(i.video.poster)} style={st.thumb} contentFit="cover" />}
            title={i.video.handle ? `@${i.video.handle}` : 'TikTok'} detail={`${i.video.at ? `${hm(i.video.at)} · ` : ''}« ${i.video.text || i.video.name} »`} right="›" />
        ) : (
          <Row key={`m${k}`} left={<View style={[st.thumb, st.making]}><Text style={{ color: C.haze }}>…</Text></View>}
            title={i.blocked ? 'Rien à monter' : 'L’atelier monte la vidéo'} detail={i.blocked ? 'Aucun morceau en campagne' : [i.handle && `@${i.handle}`, i.text && `« ${i.text} »`].filter(Boolean).join(' · ')} />
        ))}
        <Row title="Répondre aux commentaires" detail={pilot.replies.done ? 'Fait' : 'Une dizaine suffit'}
          left={<View style={[st.tick, pilot.replies.done && st.tickOn]}><Text style={{ color: C.bone, fontSize: 14 }}>{pilot.replies.done ? '✓' : ''}</Text></View>}
          onPress={replies} accessibilityLabel={pilot.replies.done ? 'Commentaires faits, toucher pour décocher' : 'Marquer les commentaires comme faits'}
          right={pilot.replies.url && !pilot.replies.done ? <Button small label="Ouvrir" onPress={() => Linking.openURL(pilot.replies.url)} /> : null}
          last={!pilot.done.length} />
        {pilot.done.map((d, k) => (
          <Row key={d.id} last={k === pilot.done.length - 1}
            left={<View style={[st.tick, st.tickOn]}><Text style={{ color: C.bone, fontSize: 14 }}>✓</Text></View>}
            title={`Publiée${d.handle ? ` sur @${d.handle}` : ''}`} detail={[hm(d.at), d.text && `« ${d.text} »`, d.views != null && `${n(d.views)} vues`].filter(Boolean).join(' · ')}
            onPress={d.url ? () => Linking.openURL(d.url) : undefined} right={d.url ? '↗' : null} />
        ))}
      </Card>
      {pilot.opinion.length > 0 && (
        <Card>
          <Kicker>L’avis franc</Kicker>
          {pilot.opinion.map((o, i) => <P key={i} style={{ fontSize: 15 }}>{o.level === 'ok' ? '✓ ' : '• '}{o.text}</P>)}
        </Card>
      )}
    </>
  );
}

/** La vidéo à publier maintenant : la regarder, retoucher la description, l'envoyer dans TikTok, dire qu'elle est publiée. */
function NowPost({ item, reload, act }) {
  const v = item.video;
  const toast = useToast();
  const { width, height } = useWindowDimensions();
  const [caption, setCaption] = useState(v.caption);
  const [asked, setAsked] = useState(false);
  const [sending, setSending] = useState(false);
  const player = useVideoPlayer(full(v.url), (p) => { p.loop = true; p.muted = false; });
  const handle = v.handle ? `@${v.handle}` : 'Ton compte TikTok';
  const h = Math.min(height * 0.55, 480), w = Math.min(width - 68, h * 9 / 16);

  const saveCaption = () => caption !== v.caption && call(`/api/cut/library/${v.id}`, { caption }, 'PATCH').then(() => { v.caption = caption; toast('Description gardée'); }, (e) => toast(e.message, true));
  const publish = async () => {
    setSending(true);
    try {
      if (caption.trim()) await copy(caption.trim());
      player.pause();
      await shareVideo(v.downloadUrl || v.url, `${(v.text || v.name || 'video').slice(0, 40)}.mp4`);
      setAsked(true);
      if (caption.trim()) toast('Description copiée : colle-la dans TikTok');
    } catch (e) { if (!/cancel/i.test(e.message)) toast('Le partage n’a pas marché. Réessaie.', true); } finally { setSending(false); }
  };
  const posted = act(() => call(`/api/cockpit/pilot/${v.id}/posted`, {}), 'Publiée, c’est noté');
  const replace = act(async () => {
    if (!await confirm('Remplacer cette vidéo ?', 'L’atelier en monte une autre, avec une autre phrase.', 'Remplacer')) return false;
    await call(`/api/cockpit/pilot/${v.id}/replace`, {});
  }, 'Une autre arrive');

  return (
    <Card glow style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Kicker>{v.account ? 'Change de compte dans TikTok' : 'Sur TikTok'}{v.at ? (v.at > Date.now() ? ` · à ${hm(v.at)}` : ' · dès maintenant') : ''}</Kicker>
          <Text style={st.handle}>{handle}</Text>
        </View>
        {v.experiment ? <Chip label="Expérience" tone="ember" /> : null}
      </View>
      <View style={{ alignItems: 'center' }}>
        <VideoView player={player} style={{ width: w, height: w * 16 / 9, borderRadius: 18, backgroundColor: '#000' }} contentFit="cover" nativeControls />
      </View>
      <Field label="Description à coller" value={caption} onChangeText={setCaption} onBlur={saveCaption} multiline placeholder="Sans description, comme d’habitude sur ce compte" />
      {asked ? (
        <>
          <P style={{ textAlign: 'center', fontFamily: F.semi, color: C.bone }}>C’est publié sur {v.handle ? handle : 'TikTok'} ?</P>
          <Button kind="main" icon="✓" label="Oui, c’est publié" onPress={posted} />
          <Button label="Pas encore" onPress={() => setAsked(false)} />
        </>
      ) : (
        <>
          <Button kind="main" icon="↗" label={sending ? 'La vidéo arrive…' : 'Publier sur TikTok'} busy={sending} onPress={publish} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button style={{ flex: 1 }} small label="Déjà publiée" onPress={posted} />
            {v.made ? <Button style={{ flex: 1 }} small label="Pas celle-là" onPress={replace} /> : null}
          </View>
        </>
      )}
      {(v.song || item.format || v.why) ? <Small>{[v.song, item.format, v.why].filter(Boolean).join(' · ')}</Small> : null}
    </Card>
  );
}

const STATUS = { ok: [C.ok, 'Tenu'], part: ['#e0a458', 'En partie'], none: [C.ember, 'Manqué'], pause: [C.muted, 'Pause'], joker: ['#8fb4ff', 'Joker'], future: [C.line, 'À venir'] };

function Week({ state }) {
  const w = state.week, today = state.today.day;
  const plan = state.plan.items.filter((i) => i.day >= today);
  const byDay = [...new Set(plan.map((i) => i.day))];
  return (
    <>
      <View>
        <Kicker>Mode {w.label}</Kicker>
        <H1 style={{ marginTop: 4 }}>Ta semaine</H1>
        <P muted style={{ marginTop: 4 }}>{plural(w.perDay, 'TikTok')} par jour · {w.tiktoks} publiés · {w.points} points</P>
      </View>
      <Card>
        <View style={st.days}>
          {w.days.map((d) => {
            const [color, label] = STATUS[d.status] || STATUS.future, on = d.day === today;
            return (
              <View key={d.day} style={st.day} accessibilityLabel={`${dayName(d.day)} : ${label}, ${plural(d.tiktoks, 'TikTok')}`}>
                <Text style={[st.dayName, on && { color: C.bone }]}>{new Date(`${d.day}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'narrow' })}</Text>
                <View style={[st.dot, { backgroundColor: d.status === 'future' ? 'transparent' : color, borderColor: d.status === 'future' ? C.lineStrong : color }, on && st.dotToday]}>
                  <Text style={st.dotText}>{d.status === 'future' ? '' : d.tiktoks}</Text>
                </View>
              </View>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
          {['ok', 'part', 'none'].map((k) => <Small key={k}><Text style={{ color: STATUS[k][0] }}>●</Text> {STATUS[k][1]}</Small>)}
        </View>
      </Card>
      {state.alerts.filter((a) => a.level !== 'high' && forPhone(a)).slice(0, 3).map((a, i) => <Card key={i}><P style={{ fontSize: 15 }}>{a.text}</P></Card>)}
      <H2>Au programme</H2>
      {byDay.length === 0 && <P muted>Rien de prévu pour les jours qui viennent.</P>}
      {byDay.map((day) => (
        <Card key={day} style={{ paddingVertical: 4 }}>
          <Kicker style={{ paddingTop: 12 }}>{day === today ? 'Aujourd’hui' : dayName(day)}</Kicker>
          {plan.filter((i) => i.day === day).map((i, k, all) => (
            <Row key={k} last={k === all.length - 1} title={i.text ? `« ${i.text} »` : i.title || i.format} detail={[i.title, i.format].filter(Boolean).join(' · ')}
              right={i.videoId ? <Chip label="Prête" tone="ok" /> : <Chip label="À monter" />} />
          ))}
        </Card>
      ))}
    </>
  );
}

function Stats({ state }) {
  const posts = state.posts.filter((p) => p.network === 'tiktok' || !p.network).slice(0, 30);
  const week = state.posts.filter((p) => p.postedAt > Date.now() - 7 * 864e5);
  const views = week.reduce((s, p) => s + (p.views || 0), 0);
  const best = [...week].sort((a, b) => (b.views || 0) - (a.views || 0))[0];
  return (
    <>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Stat label="Vues sur 7 jours" value={n(views)} />
        <Stat label="Publiées sur 7 jours" value={week.length} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Stat label="TikTok en tout" value={n(state.level.count)} />
        <Stat label="Prochain palier" value={state.level.next ? n(state.level.next) : '—'} />
      </View>
      {best?.views ? (
        <Card glow>
          <Kicker>La meilleure de la semaine</Kicker>
          <P style={{ color: C.bone }}>« {best.text || best.hook || best.caption.split('\n')[0] || 'Sans titre'} »</P>
          <Small>{n(best.views)} vues{best.account ? ` · @${best.account}` : ''}{best.title ? ` · ${best.title}` : ''}</Small>
        </Card>
      ) : null}
      <H2>Tes dernières publications</H2>
      <Card style={{ paddingVertical: 4 }}>
        {posts.length === 0 && <P muted style={{ paddingVertical: 14 }}>Rien de publié pour l’instant.</P>}
        {posts.map((p, i) => (
          <Row key={p.id} last={i === posts.length - 1} onPress={p.url ? () => Linking.openURL(p.url) : undefined}
            title={p.text || p.hook || p.caption.split('\n')[0] || p.format || 'Publication'}
            detail={[new Date(p.postedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }), p.account && `@${p.account}`, p.title].filter(Boolean).join(' · ')}
            right={p.views != null ? `${n(p.views)} vues` : 'en attente'} />
        ))}
      </Card>
    </>
  );
}

const Stat = ({ label, value }) => (
  <Card style={{ flex: 1, gap: 4 }}>
    <Text style={st.statValue} adjustsFontSizeToFit numberOfLines={1}>{value}</Text>
    <Small>{label}</Small>
  </Card>
);

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  count: { alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: C.lineStrong, backgroundColor: C.glass },
  countText: { fontFamily: F.display, fontSize: 20, color: C.bone },
  countSub: { fontFamily: F.mono, fontSize: 10, color: C.haze, letterSpacing: 1, textTransform: 'uppercase' },
  handle: { fontFamily: F.display, fontSize: 18, color: C.bone, marginTop: 4 },
  thumb: { width: 40, height: 56, borderRadius: 8, backgroundColor: C.deep },
  making: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line, borderStyle: 'dashed' },
  tick: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderColor: C.lineStrong, alignItems: 'center', justifyContent: 'center', marginHorizontal: 6 },
  tickOn: { backgroundColor: C.ember, borderColor: C.ember },
  days: { flexDirection: 'row', justifyContent: 'space-between' },
  day: { alignItems: 'center', gap: 8, flex: 1 },
  dayName: { fontFamily: F.mono, fontSize: 12, color: C.haze, textTransform: 'uppercase' },
  dot: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  dotToday: { transform: [{ scale: 1.12 }], shadowColor: C.ember, shadowOpacity: 0.6, shadowRadius: 8 },
  dotText: { color: C.night, fontFamily: F.semi, fontSize: 13 },
  statValue: { fontFamily: F.display, fontSize: 24, color: C.bone },
});
