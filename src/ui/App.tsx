import { useState } from 'react';
import { GameScreen } from './GameScreen';
import { HomePage } from './HomePage';

type Screen = 'home' | 'training';

/** Navigation minimale entre l'accueil et la partie. Un vrai routeur viendra avec le lobby. */
export function App() {
  const [screen, setScreen] = useState<Screen>('home');

  if (screen === 'training') return <GameScreen onExit={() => setScreen('home')} />;
  return <HomePage onPlayTraining={() => setScreen('training')} />;
}
