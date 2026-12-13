// Le Cockpit sur téléphone : ce qui se fait avec le téléphone en main. Publier la vidéo du jour (description copiée,
// vidéo envoyée à TikTok par le menu Partager), cocher les commentaires, voir la semaine et ses chiffres. Les réglages,
// campagnes, labo, audience et réseau restent sur le site.
import { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Easing, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { call, copy, full, shareVideo, tz } from '../api';
import { Button, C, Card, Chip, CountUp, Empty, F, Failed, Field, H1, H2, Kicker, Loading, ND, P, Page, Press, Rise, Row, Segments, Small, buzz, dayName, hm, n, plural, short, tap, useA, useBreath, useToast } from '../ui';
import { Aurora, Ring, Shine } from '../fx';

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
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <Aurora height={420} strength={0.24} />
      <Page onRefresh={load} style={{ backgroundColor: 'transparent' }}>
        <Hero pilot={pilot} state={state} />
        <Rise delay={120}>
          <Segments value={tab} onChange={setTab} items={[['jour', 'Aujourd’hui', ready], ['semaine', 'Semaine'], ['chiffres', 'Chiffres']]} />
        </Rise>
        {tab === 'jour' && <Today pilot={pilot} state={state} reload={load} />}
        {tab === 'semaine' && <Week state={state} />}
        {tab === 'chiffres' && <Stats state={state} />}
      </Page>
    </View>
  );
}

/** Le haut du Cockpit : l'anneau de la journée, et le cap vers le prochain palier. */
function Hero({ pilot, state }) {
  const A = useA();
  const total = pilot.items.length + pilot.done.length, done = pilot.done.length;
  const level = state.level, prev = [...(level.levels || [])].reverse().find((x) => x <= level.count) || 0;
  const toNext = level.next ? (level.count - prev) / (level.next - prev) : 1;
  const bar = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(bar, { toValue: toNext, duration: 1200, delay: 300, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(); }, [toNext, bar]);
  const pause = pilot.mode.perDay === 0;
  return (
    <Rise style={h.hero}>
      <Ring size={128} stroke={11} progress={total ? done / total : pause ? 1 : 0}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          <CountUp value={done} style={h.big} format={(x) => String(Math.round(x))} />
          <Text style={h.of}>/{total}</Text>
        </View>
        <Text style={h.ringLabel}>{pause ? 'pause' : 'publiées'}</Text>
      </Ring>
      <View style={{ flex: 1, gap: 6 }}>
        <Kicker accent>{dayName(pilot.day)}</Kicker>
        <H1 style={{ fontSize: 24, lineHeight: 30 }}>{pause ? 'Jour de pause' : done >= total && total ? 'Journée faite' : 'Ta journée'}</H1>
        <Small>Mode {state.week.label} · {plural(state.week.perDay, 'TikTok')} par jour</Small>
        <View style={{ marginTop: 6, gap: 5 }}>
          <View style={h.track}><Animated.View style={[h.fill, { backgroundColor: A.acc, width: bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} /></View>
          <Text style={h.level}>{n(level.count)} TikTok{level.next ? ` · palier ${n(level.next)}` : ''}</Text>
        </View>
      </View>
    </Rise>
  );
}

function Today({ pilot, state, reload }) {
  const A = useA();
  const toast = useToast();
  const [current, setCurrent] = useState(null);
  const ready = pilot.items.filter((i) => i.state === 'ready');
  const now = ready.find((i) => i.video.id === current) || ready[0];
  const rest = pilot.items.filter((i) => i !== now);
  const important = state.alerts.filter((a) => a.level === 'high' && forPhone(a));
  const act = (fn, done) => async () => { try { if (await fn() === false) return; await reload(); if (done) { buzz(); toast(done); } } catch (e) { toast(e.message, true); } };
  const replies = act(() => call(`/api/cockpit/days/${pilot.day}`, { replies: !pilot.replies.done }, 'PUT'), pilot.replies.done ? 'Décoché' : 'Commentaires faits');

  return (
    <>
      {important.map((a, i) => <Rise key={i} delay={160 + i * 60}><Card glow><P style={{ color: C.bone }}>{a.text}</P></Card></Rise>)}

      {now ? <Rise delay={180}><NowPost key={now.video.id} item={now} act={act} /></Rise> : (
        <Rise delay={180}>
          <Card style={{ alignItems: 'center', paddingVertical: 26 }}>
            <Text style={{ fontSize: 38 }}>{pilot.mode.perDay === 0 ? '☾' : pilot.items.length ? '✂' : '✓'}</Text>
            <H2 style={{ textAlign: 'center' }}>{pilot.mode.perDay === 0 ? 'Pause aujourd’hui' : pilot.campaigns && !pilot.campaigns.count ? 'Aucun morceau en campagne' : pilot.items.length ? 'L’atelier prépare tes vidéos' : 'Journée finie'}</H2>
            <P muted style={{ textAlign: 'center' }}>{pilot.mode.perDay === 0 ? 'Rien à publier : profite.'
              : pilot.campaigns && !pilot.campaigns.count ? 'Choisis les morceaux à pousser dans le Cockpit sur ordinateur : l’atelier montera les vidéos et elles arriveront ici.'
              : pilot.items.length ? `Quelques minutes par vidéo. ${pilot.note ? `Atelier : ${pilot.note}.` : ''}`
              : pilot.replies.done ? 'Tout est publié et les commentaires sont faits. Bien joué.' : 'Tout est publié. Il reste les commentaires.'}</P>
            {pilot.nextAt ? <Small>La prochaine : {new Date(pilot.nextAt).toLocaleDateString('fr-FR', { weekday: 'long' })} à {hm(pilot.nextAt)}.</Small> : null}
          </Card>
        </Rise>
      )}

      {rest.length > 0 && (
        <Rise delay={240}>
          <Kicker style={{ marginBottom: 10 }}>Ensuite</Kicker>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -18 }} contentContainerStyle={{ paddingHorizontal: 18, gap: 12 }}>
            {rest.map((i, k) => i.video ? (
              <Press key={i.video.id} onPress={() => setCurrent(i.video.id)} style={t.next} accessibilityLabel={`Préparer : ${i.video.text || i.video.name}`}>
                <Poster uri={i.video.poster} style={t.nextPoster} />
                <View style={t.nextTime}><Text style={t.nextTimeText}>{i.video.at ? hm(i.video.at) : 'prête'}</Text></View>
                <Text style={t.nextText} numberOfLines={2}>{i.video.handle ? `@${i.video.handle} · ` : ''}« {i.video.text || i.video.name} »</Text>
              </Press>
            ) : <Making key={`m${k}`} item={i} />)}
          </ScrollView>
        </Rise>
      )}

      <Rise delay={300}>
        <Card style={{ paddingVertical: 4 }}>
          <Row title="Répondre aux commentaires" detail={pilot.replies.done ? 'Fait' : 'Une dizaine suffit'} onPress={replies}
            left={<Tick on={pilot.replies.done} />} accessibilityLabel={pilot.replies.done ? 'Commentaires faits, toucher pour décocher' : 'Marquer les commentaires comme faits'}
            right={pilot.replies.url && !pilot.replies.done ? <Button small label="Ouvrir" onPress={() => Linking.openURL(pilot.replies.url)} /> : null}
            last={!pilot.done.length} />
          {pilot.done.map((d, k) => (
            <Row key={d.id} last={k === pilot.done.length - 1} left={<Tick on />}
              title={`Publiée${d.handle ? ` sur @${d.handle}` : ''}`} detail={[hm(d.at), d.text && `« ${d.text} »`, d.views != null && `${n(d.views)} vues`].filter(Boolean).join(' · ')}
              onPress={d.url ? () => Linking.openURL(d.url) : undefined} right={d.url ? '↗' : null} />
          ))}
        </Card>
      </Rise>
      {pilot.opinion.length > 0 && (
        <Rise delay={360}>
          <Card>
            <Kicker accent>L’avis franc</Kicker>
            {pilot.opinion.map((o, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
                <Text style={{ color: o.level === 'ok' ? C.ok : A.hi, fontSize: 15, lineHeight: 22 }}>{o.level === 'ok' ? '✓' : '•'}</Text>
                <P style={{ fontSize: 15, flex: 1 }}>{o.text}</P>
              </View>
            ))}
          </Card>
        </Rise>
      )}
    </>
  );
}

const Poster = ({ uri, style }) => (
  <View style={[style, { backgroundColor: C.deep, overflow: 'hidden' }]}>
    <Text style={{ position: 'absolute', alignSelf: 'center', top: '42%', color: C.muted, fontSize: 22 }}>▶</Text>
    <Image source={full(uri)} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
  </View>
);

/** Une vidéo que l'atelier est en train de monter : un reflet passe dessus. */
function Making({ item }) {
  const A = useA();
  return (
    <View style={[t.next, { opacity: 0.9 }]}>
      <View style={[t.nextPoster, t.making, { borderColor: A.a(0.35) }]}>
        <Shine width={140} />
        <Text style={{ color: A.hi, fontSize: 22 }}>✂</Text>
        <Text style={t.makingText}>{item.blocked ? 'Rien à monter' : 'Montage…'}</Text>
      </View>
      <Text style={t.nextText} numberOfLines={2}>{item.blocked ? 'Aucun morceau en campagne' : item.text ? `« ${item.text} »` : 'L’atelier s’en occupe'}</Text>
    </View>
  );
}

function Tick({ on }) {
  const A = useA();
  const v = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => { Animated.spring(v, { toValue: on ? 1 : 0, useNativeDriver: ND, speed: 14, bounciness: 14 }).start(); }, [on, v]);
  return (
    <View style={[t.tick, on && { borderColor: A.acc }]}>
      <Animated.View style={[t.tickFill, { backgroundColor: A.acc, opacity: v, transform: [{ scale: v }] }]}><Text style={{ color: A.on, fontSize: 14, fontWeight: '700' }}>✓</Text></Animated.View>
    </View>
  );
}

/** La vidéo à publier maintenant : la regarder, retoucher la description, l'envoyer dans TikTok, dire qu'elle est publiée. */
function NowPost({ item, act }) {
  const A = useA();
  const v = item.video;
  const toast = useToast();
  const { width, height } = useWindowDimensions();
  const [caption, setCaption] = useState(v.caption);
  const [asked, setAsked] = useState(false);
  const [sending, setSending] = useState(false);
  const [muted, setMuted] = useState(true);
  const player = useVideoPlayer(full(v.url), (p) => { p.loop = true; p.muted = true; p.play(); });
  const glow = useBreath(1600);
  const handle = v.handle ? `@${v.handle}` : 'Ton compte TikTok';
  const h_ = Math.min(height * 0.56, 500), w = Math.min(width - 72, h_ * 9 / 16);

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
    <View style={[t.now, { borderColor: A.a(0.4) }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Kicker accent>{v.account ? 'Change de compte dans TikTok' : 'À publier'}{v.at ? (v.at > Date.now() ? ` · à ${hm(v.at)}` : ' · maintenant') : ''}</Kicker>
          <Text style={t.handle}>{handle}</Text>
        </View>
        {v.experiment ? <Chip label="Expérience" tone="ember" /> : null}
      </View>
      <View style={{ alignItems: 'center', paddingVertical: 4 }}>
        <Animated.View style={[t.halo, { width: w + 16, height: w * 16 / 9 + 16, borderColor: A.acc, shadowColor: A.acc, opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.9] }) }]} />
        <Pressable onPress={() => { tap(); player.muted = !muted; setMuted(!muted); }} accessibilityRole="button" accessibilityLabel={muted ? 'Mettre le son' : 'Couper le son'}>
          <VideoView player={player} style={{ width: w, height: w * 16 / 9, borderRadius: 20, backgroundColor: '#000' }} contentFit="cover" nativeControls={false} />
          <View style={t.sound}><Text style={{ color: C.bone, fontSize: 13 }}>{muted ? '🔇  Toucher pour le son' : '🔊'}</Text></View>
        </Pressable>
      </View>
      {!!v.text && <Text style={t.hook}>« {v.text} »</Text>}
      <Field label="Description à coller" value={caption} onChangeText={setCaption} onBlur={saveCaption} multiline placeholder="Sans description, comme d’habitude sur ce compte" />
      {asked ? (
        <Rise y={10} style={{ gap: 10 }}>
          <P style={{ textAlign: 'center', fontFamily: F.semi, color: C.bone }}>C’est publié sur {v.handle ? handle : 'TikTok'} ?</P>
          <Button kind="main" icon="✓" label="Oui, c’est publié" onPress={posted} />
          <Button label="Pas encore" onPress={() => setAsked(false)} />
        </Rise>
      ) : (
        <>
          <Button kind="main" icon="↗" label={sending ? 'La vidéo arrive…' : 'Publier sur TikTok'} busy={sending} onPress={publish}><Shine /></Button>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button style={{ flex: 1 }} small label="Déjà publiée" onPress={posted} />
            {v.made ? <Button style={{ flex: 1 }} small label="Pas celle-là" onPress={replace} /> : null}
          </View>
        </>
      )}
      {(v.song || item.format || v.why) ? <Small>{[v.song, item.format, v.why].filter(Boolean).join(' · ')}</Small> : null}
    </View>
  );
}

const STATUS = { ok: [C.ok, 'Tenu'], part: [C.warn, 'En partie'], none: [C.ember, 'Manqué'], pause: [C.muted, 'Pause'], joker: ['#8fb4ff', 'Joker'], future: [C.lineStrong, 'À venir'] };

/** Une colonne de la semaine : elle pousse jusqu'à sa hauteur. */
function DayBar({ d, perDay, today, delay }) {
  const A = useA();
  const g = useRef(new Animated.Value(0)).current;
  const [color, label] = STATUS[d.status] || STATUS.future, on = d.day === today;
  const k = d.status === 'future' ? 0.06 : Math.max(0.08, Math.min(1, d.tiktoks / Math.max(1, perDay)));
  useEffect(() => { Animated.spring(g, { toValue: k, delay, useNativeDriver: false, speed: 6, bounciness: 6 }).start(); }, [k]); // eslint-disable-line
  return (
    <View style={w.col} accessibilityLabel={`${dayName(d.day)} : ${label}, ${plural(d.tiktoks, 'TikTok')}`}>
      <Text style={[w.count, { color: on ? C.bone : C.haze }]}>{d.status === 'future' ? '' : d.tiktoks}</Text>
      <View style={w.slot}>
        <Animated.View style={[w.bar, { backgroundColor: d.status === 'future' ? 'transparent' : color, borderColor: color, height: g.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
          on && { shadowColor: A.acc, shadowOpacity: 0.8, shadowRadius: 10 }]} />
      </View>
      <View style={[w.dayPill, on && { backgroundColor: A.acc }]}>
        <Text style={[w.dayName, on && { color: A.on }]}>{new Date(`${d.day}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'narrow' })}</Text>
      </View>
    </View>
  );
}

function Week({ state }) {
  const wk = state.week, today = state.today.day;
  const plan = state.plan.items.filter((i) => i.day >= today);
  const byDay = [...new Set(plan.map((i) => i.day))];
  return (
    <>
      <Rise delay={160}>
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
            <View>
              <Kicker>Mode {wk.label}</Kicker>
              <H2 style={{ marginTop: 4 }}>Ta semaine</H2>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <CountUp value={wk.points} style={w.points} />
              <Text style={w.pointsLabel}>points</Text>
            </View>
          </View>
          <View style={w.chart}>
            {wk.days.map((d, i) => <DayBar key={d.day} d={d} perDay={wk.perDay} today={today} delay={i * 70} />)}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {['ok', 'part', 'none'].map((k) => <Small key={k}><Text style={{ color: STATUS[k][0] }}>●</Text> {STATUS[k][1]}</Small>)}
            <Small style={{ marginLeft: 'auto' }}>{plural(wk.tiktoks, 'TikTok')} publiés</Small>
          </View>
        </Card>
      </Rise>
      {state.alerts.filter((a) => a.level !== 'high' && forPhone(a)).slice(0, 3).map((a, i) => <Rise key={i} delay={220 + i * 50}><Card><P style={{ fontSize: 15 }}>{a.text}</P></Card></Rise>)}
      <Rise delay={260}><H2>Au programme</H2></Rise>
      {byDay.length === 0 && <P muted>Rien de prévu pour les jours qui viennent.</P>}
      {byDay.map((day, k) => (
        <Rise key={day} delay={300 + k * 60}>
          <Card style={{ paddingVertical: 4 }}>
            <Kicker accent={day === today} style={{ paddingTop: 12 }}>{day === today ? 'Aujourd’hui' : dayName(day)}</Kicker>
            {plan.filter((i) => i.day === day).map((i, j, all) => (
              <Row key={j} last={j === all.length - 1} title={i.text ? `« ${i.text} »` : i.title || i.format} detail={[i.title, i.format].filter(Boolean).join(' · ')}
                right={i.videoId ? <Chip label="Prête" tone="ok" /> : <Chip label="À monter" />} />
            ))}
          </Card>
        </Rise>
      ))}
    </>
  );
}

/** Les vues des dernières publications : une barre par vidéo, la meilleure allumée. */
function ViewsChart({ posts }) {
  const A = useA();
  const list = posts.filter((p) => p.views != null).slice(0, 14).reverse();
  const max = Math.max(1, ...list.map((p) => p.views));
  const best = list.reduce((b, p) => (!b || p.views > b.views ? p : b), null);
  return (
    <View style={s.chart}>
      {list.map((p, i) => <ViewBar key={p.id} k={p.views / max} best={p === best} delay={i * 45} color={p === best ? A.hi : A.a(0.55)} />)}
    </View>
  );
}
function ViewBar({ k, best, delay, color }) {
  const g = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(g, { toValue: Math.max(0.04, k), duration: 800, delay, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(); }, [k]); // eslint-disable-line
  return <View style={s.slot}><Animated.View style={[s.bar, { backgroundColor: color, height: g.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }, best && { shadowColor: color, shadowOpacity: 0.9, shadowRadius: 10 }]} /></View>;
}

function Stats({ state }) {
  const A = useA();
  const posts = state.posts.filter((p) => p.network === 'tiktok' || !p.network).slice(0, 30);
  const week = state.posts.filter((p) => p.postedAt > Date.now() - 7 * 864e5);
  const views = week.reduce((sum, p) => sum + (p.views || 0), 0);
  const best = [...week].sort((a, b) => (b.views || 0) - (a.views || 0))[0];
  const title = (p) => p.text || p.hook || (p.caption || '').split('\n')[0] || p.format || 'Publication';
  return (
    <>
      <Rise delay={160}>
        <View style={[s.big, { borderColor: A.a(0.35), backgroundColor: A.a(0.08) }]}>
          <Kicker accent>Vues sur 7 jours</Kicker>
          <CountUp value={views} style={s.bigValue} duration={1300} />
          <Small>{plural(week.length, 'vidéo publiée', 'vidéos publiées')} cette semaine</Small>
          {posts.some((p) => p.views != null) ? <ViewsChart posts={posts} /> : null}
        </View>
      </Rise>
      <Rise delay={220} style={{ flexDirection: 'row', gap: 10 }}>
        <Stat label="TikTok en tout" value={state.level.count} />
        <Stat label="Prochain palier" value={state.level.next} />
      </Rise>
      {best?.views ? (
        <Rise delay={280}>
          <Card glow>
            <Kicker accent>La meilleure de la semaine</Kicker>
            <Text style={s.bestTitle}>« {title(best)} »</Text>
            <Small>{n(best.views)} vues{best.account ? ` · @${best.account}` : ''}{best.title ? ` · ${best.title}` : ''}</Small>
          </Card>
        </Rise>
      ) : null}
      <Rise delay={320}><H2>Tes dernières publications</H2></Rise>
      <Rise delay={360}>
        <Card style={{ paddingVertical: 4 }}>
          {posts.length === 0 && <P muted style={{ paddingVertical: 14 }}>Rien de publié pour l’instant.</P>}
          {posts.map((p, i) => (
            <Row key={p.id} last={i === posts.length - 1} onPress={p.url ? () => Linking.openURL(p.url) : undefined} title={title(p)}
              detail={[new Date(p.postedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }), p.account && `@${p.account}`, p.title].filter(Boolean).join(' · ')}
              right={p.views != null ? <Text style={[s.views, p === best && { color: A.hi }]}>{short(p.views)}</Text> : <Text style={s.views}>en attente</Text>} />
          ))}
        </Card>
      </Rise>
    </>
  );
}

const Stat = ({ label, value }) => (
  <Card style={{ flex: 1, gap: 4 }}>
    {value == null ? <Text style={s.statValue}>—</Text> : <CountUp value={value} style={s.statValue} />}
    <Small>{label}</Small>
  </Card>
);

const h = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingTop: 4 },
  big: { fontFamily: F.display, fontSize: 34, color: C.bone },
  of: { fontFamily: F.display, fontSize: 16, color: C.haze },
  ringLabel: { fontFamily: F.mono, fontSize: 10, letterSpacing: 1.4, color: C.haze, textTransform: 'uppercase', marginTop: 2 },
  track: { height: 6, borderRadius: 3, backgroundColor: C.line, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  level: { fontFamily: F.mono, fontSize: 11, color: C.haze },
});
const t = StyleSheet.create({
  now: { borderWidth: 1, borderRadius: 26, padding: 16, gap: 14, backgroundColor: 'rgba(18,16,18,0.82)' },
  handle: { fontFamily: F.display, fontSize: 19, color: C.bone, marginTop: 4 },
  halo: { position: 'absolute', top: -4, borderRadius: 26, borderWidth: 1.5, shadowOpacity: 0.9, shadowRadius: 24, shadowOffset: { width: 0, height: 0 } },
  sound: { position: 'absolute', bottom: 10, alignSelf: 'center', backgroundColor: 'rgba(9,8,10,0.65)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  hook: { fontFamily: F.display, fontSize: 17, lineHeight: 24, color: C.bone, textAlign: 'center' },
  next: { width: 118, gap: 8 },
  nextPoster: { width: 118, height: 118 * 16 / 9, borderRadius: 16 },
  nextTime: { position: 'absolute', top: 8, left: 8, backgroundColor: 'rgba(9,8,10,0.7)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  nextTimeText: { fontFamily: F.mono, fontSize: 11, color: C.bone },
  nextText: { fontSize: 13, lineHeight: 17, color: C.text },
  making: { alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderStyle: 'dashed', overflow: 'hidden', backgroundColor: C.deep },
  makingText: { fontFamily: F.mono, fontSize: 11, color: C.haze, letterSpacing: 1 },
  tick: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderColor: C.lineStrong, alignItems: 'center', justifyContent: 'center', marginHorizontal: 6, overflow: 'hidden' },
  tickFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
const w = StyleSheet.create({
  points: { fontFamily: F.display, fontSize: 24, color: C.bone },
  pointsLabel: { fontFamily: F.mono, fontSize: 10, color: C.haze, letterSpacing: 1.2, textTransform: 'uppercase' },
  chart: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingTop: 8 },
  col: { flex: 1, alignItems: 'center', gap: 6 },
  count: { fontFamily: F.mono, fontSize: 12, height: 16 },
  slot: { width: '100%', height: 110, justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '72%', borderRadius: 8, borderWidth: 1.5 },
  dayPill: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  dayName: { fontFamily: F.mono, fontSize: 12, color: C.haze, textTransform: 'uppercase' },
});
const s = StyleSheet.create({
  big: { borderWidth: 1, borderRadius: 26, padding: 18, gap: 6 },
  bigValue: { fontFamily: F.display, fontSize: 44, lineHeight: 52, color: C.bone },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 5, height: 90, marginTop: 12 },
  slot: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 5 },
  bestTitle: { fontFamily: F.display, fontSize: 17, lineHeight: 24, color: C.bone },
  statValue: { fontFamily: F.display, fontSize: 24, color: C.bone },
  views: { fontFamily: F.mono, fontSize: 12.5, color: C.haze },
});
