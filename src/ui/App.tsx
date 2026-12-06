import { useCallback, useState } from 'react';
import { Match } from '../core/match';
import type { MatchMode, Roster } from '../core/matchmaking';
import { GameScreen } from './GameScreen';
import { HomePage } from './HomePage';
import { Lobby } from './Lobby';

type Screen =
  | { name: 'home' }
  | { name: 'training' }
  /** `autoSearch` : la recherche démarre dès l'ouverture (revanche). */
  | { name: 'lobby'; mode: MatchMode; autoSearch: boolean }
  | { name: 'match'; match: Match };

/** Navigation minimale : accueil, recherche de partie, partie, entraînement. Un vrai routeur viendra avec les comptes. */
export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'home' });

  const startMatch = useCallback((roster: Roster, localPlayerId: string) => {
    // L'aléa des bots est tiré ici, dans l'interface : le cœur du jeu reste déterministe pour une graine donnée.
    const seed = Math.floor(Math.random() * 0xffffffff);
    setScreen({ name: 'match', match: new Match({ roster, localPlayerId, seed }) });
  }, []);
  const goHome = useCallback(() => setScreen({ name: 'home' }), []);

  switch (screen.name) {
    case 'training':
      return <GameScreen onExit={goHome} />;
    case 'lobby':
      return <Lobby initialMode={screen.mode} autoSearch={screen.autoSearch} onStart={startMatch} onBack={goHome} />;
    case 'match': {
      const mode = screen.match.roster.mode;
      return (
        <GameScreen
          match={screen.match}
          onExit={goHome}
          onRematch={() => setScreen({ name: 'lobby', mode, autoSearch: true })}
        />
      );
    }
    default:
      return (
        <HomePage
          onPlay={() => setScreen({ name: 'lobby', mode: '3v3', autoSearch: false })}
          onPlayTraining={() => setScreen({ name: 'training' })}
        />
      );
  }
}
