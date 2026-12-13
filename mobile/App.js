import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { NavigationContainer, DarkTheme, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { call, store, token, whenExpired } from './api';
import { AccentProvider, C, DEFAULT_ACCENT, F, Loading, ToastHost, accentOf, setFeel } from './ui';
import { MiniPlayer, PlayerProvider, usePlayer } from './player';
import { Home, Login, Me } from './screens/Accueil';
import { CloudList, Lecteur, Project } from './screens/Cloud';
import { Cockpit } from './screens/Cockpit';
import { Creer, Cut, Video } from './screens/Cut';

const Stack = createNativeStackNavigator();
const nav = createNavigationContainerRef();
const ACCENT = 'onirique-accent';

export default function App() {
  const [fonts] = useFonts({
    Unbounded: require('./assets/fonts/Unbounded800.ttf'),
    HankenGrotesk: require('./assets/fonts/HankenGrotesk600.ttf'),
    JetBrainsMono: require('./assets/fonts/JetBrainsMono500.ttf'),
  });
  const [route, setRoute] = useState('Accueil');
  const [me, setMe] = useState(undefined); // undefined : on vérifie le jeton ; null : pas connecté
  // La couleur du compte : la dernière connue sur ce téléphone d'abord (pas de flash de braise), puis celle du compte.
  const [accent, setAccent] = useState(null);
  const refreshMe = () => call('/api/me').then(setMe);
  useEffect(() => {
    store.get(ACCENT).then((v) => v && setAccent((x) => x || v)).catch(() => {});
    store.get('onirique-vibrations').then((v) => setFeel(v !== 'non')).catch(() => {});
    whenExpired(() => { token.clear(); setMe(null); });
    token.get().then((t) => (t ? refreshMe().catch(() => setMe(null)) : setMe(null)));
  }, []);
  useEffect(() => {
    if (!me) return;
    const hex = me.user.accent || DEFAULT_ACCENT;
    setAccent(hex);
    store.set(ACCENT, hex).catch(() => {});
  }, [me]);
  // Changer la couleur ici la change aussi sur le site (le même réglage du compte).
  const changeAccent = async (hex) => {
    const before = accent;
    setAccent(hex);
    store.set(ACCENT, hex).catch(() => {});
    try { await call('/api/me/profile', { accent: hex === DEFAULT_ACCENT ? '' : hex }); setMe((x) => x && { ...x, user: { ...x.user, accent: hex === DEFAULT_ACCENT ? '' : hex } }); }
    catch (e) { setAccent(before); throw e; }
  };

  const A = accentOf(accent || DEFAULT_ACCENT);
  const theme = useMemo(() => ({ ...DarkTheme, colors: { ...DarkTheme.colors, background: C.night, card: C.night, text: C.bone, border: C.line, primary: A.acc } }), [A.acc]);
  const header = {
    headerStyle: { backgroundColor: C.night }, headerTintColor: C.bone, headerShadowVisible: false,
    headerTitleStyle: { fontFamily: F.display, fontSize: 15, color: C.bone }, headerBackButtonDisplayMode: 'minimal',
    contentStyle: { backgroundColor: C.night }, animation: 'slide_from_right',
  };

  return (
    <SafeAreaProvider style={{ backgroundColor: C.night }}>
      <StatusBar style="light" />
      <AccentProvider hex={accent || DEFAULT_ACCENT}>
        <ToastHost>
          {!fonts || me === undefined ? <Loading /> : !me ? <Login onDone={refreshMe} /> : (
            <PlayerProvider>
              <View style={{ flex: 1, backgroundColor: C.night }}>
                <NavigationContainer ref={nav} theme={theme} onStateChange={() => setRoute(nav.getCurrentRoute()?.name || '')} documentTitle={{ formatter: () => 'ONIRIQUE' }}>
                  <Stack.Navigator screenOptions={header}>
                    <Stack.Screen name="Accueil" options={{ headerShown: false, animation: 'fade' }}>{(props) => <Home {...props} me={me} />}</Stack.Screen>
                    <Stack.Screen name="Moi" options={{ title: 'RÉGLAGES' }}>{(props) => <Me {...props} me={me} onAccent={changeAccent} onLogout={() => setMe(null)} />}</Stack.Screen>
                    <Stack.Screen name="Cloud" component={CloudList} options={{ title: 'CLOUD' }} />
                    <Stack.Screen name="Projet" component={Project} options={{ title: '', headerTransparent: true, headerStyle: { backgroundColor: 'transparent' } }} />
                    <Stack.Screen name="Lecteur" component={Lecteur} options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
                    <Stack.Screen name="Cockpit" component={Cockpit} options={{ title: 'COCKPIT' }} />
                    <Stack.Screen name="Cut" component={Cut} options={{ title: 'CUT' }} />
                    <Stack.Screen name="Creer" component={Creer} options={{ title: 'NOUVELLE VIDÉO', presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
                    <Stack.Screen name="Video" component={Video} options={{ title: '', headerTransparent: true, headerStyle: { backgroundColor: 'transparent' } }} />
                  </Stack.Navigator>
                </NavigationContainer>
                <Mini route={route} />
              </View>
            </PlayerProvider>
          )}
        </ToastHost>
      </AccentProvider>
    </SafeAreaProvider>
  );
}

// Le mini-lecteur reste sur l'accueil et dans le Cloud ; le grand lecteur s'ouvre en le touchant.
function Mini({ route }) {
  const p = usePlayer();
  if (!p?.now || !['Accueil', 'Cloud', 'Projet'].includes(route)) return null;
  return <MiniPlayer onOpen={() => nav.navigate('Lecteur')} />;
}
