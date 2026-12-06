import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { GameClient } from '../game/GameClient';
import { Hud } from './Hud';

interface GameScreenProps {
  onExit: () => void;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Écran de partie : le canvas du jeu, l'interface par-dessus, la pause et les erreurs. */
export function GameScreen({ onExit }: GameScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clientRef = useRef<GameClient | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let client: GameClient | null = null;
    try {
      client = new GameClient(canvas, { onError: (e) => setError(describeError(e)) });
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
  }, []);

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
          <button type="button" className="chip" onClick={() => clientRef.current?.hurt()}>
            Se blesser <kbd>H</kbd>
          </button>
        </div>
        <Controls />
        <Hud />
      </div>

      {paused && !error && (
        <Overlay title="Partie en pause">
          <button type="button" className="btn btn--primary" autoFocus onClick={() => setPaused(false)}>
            Reprendre
          </button>
          <button type="button" className="btn" onClick={onExit}>
            Quitter l'entraînement
          </button>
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

function Controls() {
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

function Overlay({ title, role, children }: { title: string; role?: 'alert'; children: ReactNode }) {
  return (
    <div className="overlay" role={role ?? 'dialog'} aria-modal={role ? undefined : true} aria-label={title}>
      <div className="overlay-panel">
        <h2 className="overlay-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}
