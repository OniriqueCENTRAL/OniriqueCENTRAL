import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { NavigationContainer, DarkTheme, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { call, token, whenExpired } from './api';
import { C, F, Loading, ToastHost } from './ui';
import { MiniPlayer, PlayerProvider, usePlayer } from './player';
import { Home, Login, Me } from './screens/Accueil';
import { CloudList, Project, Track } from './screens/Cloud';
import { Cockpit } from './screens/Cockpit';
import { Cut, Video } from './screens/Cut';

const Stack = createNativeStackNavigator();
const nav = createNavigationContainerRef();
const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: C.night, card: C.night, text: C.bone, border: C.line, primary: C.ember } };
const header = {
  headerStyle: { backgroundColor: C.night }, headerTintColor: C.bone, headerShadowVisible: false,
  headerTitleStyle: { fontFamily: F.display, fontSize: 15, color: C.bone }, headerBackButtonDisplayMode: 'minimal',
  contentStyle: { backgroundColor: C.night }, animation: 'slide_from_right',
};

export default function App() {
  const [fonts] = useFonts({
    Unbounded: require('./assets/fonts/Unbounded800.ttf'),
    HankenGrotesk: require('./assets/fonts/HankenGrotesk600.ttf'),
    JetBrainsMono: require('./assets/fonts/JetBrainsMono500.ttf'),
  });
  const [route, setRoute] = useState('Accueil');
  const [me, setMe] = useState(undefined); // undefined : on vérifie le jeton ; null : pas connecté
  const refreshMe = () => call('/api/me').then(setMe);
  useEffect(() => {
    whenExpired(() => { token.clear(); setMe(null); });
    token.get().then((t) => (t ? refreshMe().catch(() => setMe(null)) : setMe(null)));
  }, []);

  return (
    <SafeAreaProvider style={{ backgroundColor: C.night }}>
      <StatusBar style="light" />
      <ToastHost>
        {!fonts || me === undefined ? <Loading /> : !me ? <Login onDone={refreshMe} /> : (
          <PlayerProvider>
            <View style={{ flex: 1, backgroundColor: C.night }}>
              <NavigationContainer ref={nav} theme={theme} onStateChange={() => setRoute(nav.getCurrentRoute()?.name || '')} documentTitle={{ formatter: () => 'ONIRIQUE' }}>
                <Stack.Navigator screenOptions={header}>
                  <Stack.Screen name="Accueil" options={{ headerShown: false }}>{(props) => <Home {...props} me={me} />}</Stack.Screen>
                  <Stack.Screen name="Moi" options={{ title: 'MON COMPTE' }}>{(props) => <Me {...props} me={me} onLogout={() => setMe(null)} />}</Stack.Screen>
                  <Stack.Screen name="Cloud" component={CloudList} options={{ title: 'CLOUD' }} />
                  <Stack.Screen name="Projet" component={Project} options={{ title: '' }} />
                  <Stack.Screen name="Titre" component={Track} options={{ title: '', animation: 'slide_from_bottom' }} />
                  <Stack.Screen name="Cockpit" component={Cockpit} options={{ title: 'COCKPIT' }} />
                  <Stack.Screen name="Cut" component={Cut} options={{ title: 'CUT' }} />
                  <Stack.Screen name="Video" component={Video} options={{ title: '' }} />
                </Stack.Navigator>
              </NavigationContainer>
              <Mini route={route} />
            </View>
          </PlayerProvider>
        )}
      </ToastHost>
    </SafeAreaProvider>
  );
}

// Le mini-lecteur se cache sur l'écran du titre en cours (il y a déjà le grand lecteur) et hors du Cloud.
function Mini({ route }) {
  const p = usePlayer();
  if (!p?.now || !['Accueil', 'Cloud', 'Projet'].includes(route)) return null;
  return <MiniPlayer onOpen={(x) => nav.navigate('Titre', { trackId: x.track.id, projectId: x.project?.id })} />;
}
