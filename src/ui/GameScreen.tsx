import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { Match } from '../core/match';
import { GameClient } from '../game/GameClient';
import { hudStore } from '../shared/hudStore';
import type { MatchHud } from '../shared/hudStore';
import { Hud } from './Hud';
import { Scoreboard, formatClock } from './Scoreboard';

interface GameScreenProps {
  onExit: () => void;
  /** Partie 3v3 / 5v5 à jouer ; absent = entraînement. */
  match?: Match;
  /** Relance une recherche dans le même mode, depuis l'écran de fin. */
  onRematch?: () => void;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Écran de partie : le canvas du jeu, l'interface par-dessus, la pause et les erreurs. */
export function GameScreen({ onExit, match, onRematch }: GameScreenProps) {
  const hud = useSyncExternalStore(hudStore.subscribe, hudStore.getState);
  const result = hud.match?.result ?? null;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clientRef = useRef<GameClient | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let client: GameClient | null = null;
    try {
      client = new GameClient(canvas, { match, onError: (e) => setError(describeError(e)) });
      client.start();
      clientRef.current = client;
    } catch (e) {
      console.error('[RAVENFALL] Démarrage impossible :', e);
      setError(describeError(e));
    }
    return () => {
      client?.destroy();
      clientRef.current = null;
    };
  }, [match]);

  useEffect(() => {
    clientRef.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.repeat) setPaused((p) => !p);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="game">
      <canvas ref={canvasRef} className="game-canvas" aria-label="Arène de jeu en vue isométrique" />
      <div className="game-vignette" aria-hidden="true" />

      <div className="game-ui">
        <div className="game-toolbar">
          <button type="button" className="chip" onClick={() => setPaused(true)}>
            Pause <kbd>Échap</kbd>
          </button>
          {!match && (
            <button type="button" className="chip" onClick={() => clientRef.current?.hurt()}>
              Se blesser <kbd>H</kbd>
            </button>
          )}
        </div>
        <Controls inMatch={match !== undefined} />
        <Hud />
      </div>

      {paused && !error && !result && (
        <Overlay title="Partie en pause">
          <button type="button" className="btn btn--primary" autoFocus onClick={() => setPaused(false)}>
            Reprendre
          </button>
          <button type="button" className="btn" onClick={onExit}>
            {match ? 'Abandonner la partie' : "Quitter l'entraînement"}
          </button>
        </Overlay>
      )}

      {result && hud.match && !error && (
        <Overlay title={endTitle(hud.match)} wide>
          <p className="overlay-text" role="status">
            {endSummary(hud.match)}
          </p>
          <Scoreboard match={hud.match} final />
          <div className="overlay-actions">
            {onRematch && (
              <button type="button" className="btn btn--primary" autoFocus onClick={onRematch}>
                Rejouer en {hud.match.label}
              </button>
            )}
            <button type="button" className="btn" autoFocus={!onRematch} onClick={onExit}>
              Retour à l'accueil
            </button>
          </div>
        </Overlay>
      )}

      {error && (
        <Overlay title="Impossible de lancer la partie" role="alert">
          <p className="overlay-text">{error}</p>
          <p className="overlay-text overlay-text--quiet">
            Vérifiez que votre navigateur est à jour et que l'accélération graphique est activée.
          </p>
          <button type="button" className="btn btn--primary" autoFocus onClick={onExit}>
            Retour à l'accueil
          </button>
        </Overlay>
      )}
    </div>
  );
}

function endTitle(match: MatchHud): string {
  const result = match.result;
  if (!result || result.winner === 'draw') return 'Égalité';
  return result.winner === match.yourTeam ? 'Victoire' : 'Défaite';
}

function endSummary(match: MatchHud): string {
  const result = match.result;
  if (!result) return '';
  const why = result.reason === 'score' ? "Limite d'éliminations atteinte" : 'Temps écoulé';
  return `Bleus ${match.scoreBlue} – ${match.scoreRed} Rouges · ${why} · ${formatClock(result.durationS)}`;
}

function Controls({ inMatch }: { inMatch: boolean }) {
  return (
    <details className="controls" open>
      <summary>Commandes</summary>
      <dl>
        <dt>
          <kbd>Clic droit</kbd>
        </dt>
        <dd>Se déplacer, ou attaquer l’ennemi visé</dd>
        <dt>
          <kbd>C</kbd>
        </dt>
        <dd>Afficher la portée d’attaque, tant que la touche est enfoncée</dd>
        <dt>
          <kbd>Q</kbd>
        </dt>
        <dd>Trait de corbeau, vers le curseur</dd>
        {inMatch && (
          <>
            <dt>
              <kbd>Tab</kbd>
            </dt>
            <dd>Tableau des scores, tant que la touche est enfoncée</dd>
          </>
        )}
        <dt>
          <kbd>W</kbd>
        </dt>
        <dd>Envol : bond vers le curseur</dd>
        <dt>
          <kbd>E</kbd>
        </dt>
        <dd>Nuée de cendres : zone au curseur</dd>
        <dt>
          <kbd>R</kbd>
        </dt>
        <dd>Cortège funèbre : sur l’ennemi visé</dd>
        <dt>
          <kbd>Flèches</kbd>
        </dt>
        <dd>Déplacer la caméra (ou pousser le curseur au bord)</dd>
        <dt>
          <kbd>Molette</kbd>
        </dt>
        <dd>Zoom</dd>
        <dt>
          <kbd>Espace</kbd>
        </dt>
        <dd>Centrer sur Corvane, tant que la touche est enfoncée</dd>
        <dt>
          <kbd>Y</kbd>
        </dt>
        <dd>Verrouiller la caméra sur Corvane</dd>
      </dl>
    </details>
  );
}

function Overlay({ title, role, wide, children }: { title: string; role?: 'alert'; wide?: boolean; children: ReactNode }) {
  return (
    <div className="overlay" role={role ?? 'dialog'} aria-modal={role ? undefined : true} aria-label={title}>
      <div className={`overlay-panel${wide ? ' overlay-panel--wide' : ''}`}>
        <h2 className="overlay-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}
