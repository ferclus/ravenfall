import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_CHAMPION,
  MODES,
  MODE_IDS,
  MatchmakingQueue,
  QUEUE_TIMEOUT_S,
  capacity,
  sanitizeName,
} from '../core/matchmaking';
import type { MatchMode, QueueMatch, Roster } from '../core/matchmaking';
import { Scene } from './HomePage';

/** Identifiant du joueur local dans la file et dans les parties (hors ligne, il n'y en a qu'un). */
export const LOCAL_PLAYER_ID = 'local-player';

const NAME_KEY = 'ravenfall.playerName';
/** Pause entre « partie trouvée » et le début du match, pour lire les équipes. */
const FOUND_DELAY_MS = 2500;
const POLL_MS = 100;

const MODE_NOTES: Record<MatchMode, string> = {
  '3v3': 'Parties courtes : un joueur par voie.',
  '5v5': 'Le grand format : trois voies, cinq héros par camp.',
};

const now = (): number => performance.now() / 1000;

function loadName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return ''; // stockage indisponible (navigation privée, etc.) : on repart d'un champ vide
  }
}

function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Sans stockage, le pseudo ne sera simplement pas retenu.
  }
}

interface LobbyProps {
  /** Mode présélectionné. */
  initialMode?: MatchMode;
  /** Lance la recherche dès l'ouverture (revanche depuis l'écran de fin). */
  autoSearch?: boolean;
  onStart: (roster: Roster, localPlayerId: string) => void;
  onBack: () => void;
}

/**
 * Écran « Jouer » : choix du mode, recherche de partie, puis départ.
 *
 * La recherche passe par la vraie file d'attente (`MatchmakingQueue`). Hors ligne, personne d'autre
 * n'y entre : au bout de 10 secondes la file lance la partie et des bots complètent les équipes.
 * Quand le multijoueur existera, c'est la même file qui fera attendre de vrais joueurs.
 */
export function Lobby({ initialMode = '3v3', autoSearch = false, onStart, onBack }: LobbyProps) {
  const [mode, setMode] = useState<MatchMode>(initialMode);
  const [name, setName] = useState(loadName);
  const [searching, setSearching] = useState(autoSearch);
  const [remaining, setRemaining] = useState(QUEUE_TIMEOUT_S);
  const [inQueue, setInQueue] = useState(1);
  const [found, setFound] = useState<QueueMatch | null>(null);

  const playerName = sanitizeName(name);
  // Le parent peut recréer `onStart` à chaque rendu : on le lit via une référence pour ne pas relancer le minuteur de départ.
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;

  // Recherche : on s'inscrit dans la file, puis on l'interroge toutes les 100 ms jusqu'à ce qu'elle forme une partie.
  useEffect(() => {
    if (!searching) return;
    const queue = new MatchmakingQueue();
    queue.join({ playerId: LOCAL_PLAYER_ID, name: playerName, mode, championId: DEFAULT_CHAMPION, joinedAt: now() });
    setRemaining(QUEUE_TIMEOUT_S);
    setInQueue(1);
    const timer = setInterval(() => {
      const t = now();
      const matches = queue.poll(t);
      if (matches.length > 0) {
        setFound(matches[0]);
        setSearching(false);
        return;
      }
      setRemaining(queue.remaining(LOCAL_PLAYER_ID, t));
      setInQueue(queue.count(mode));
    }, POLL_MS);
    return () => {
      clearInterval(timer);
      queue.leave(LOCAL_PLAYER_ID);
    };
    // Le pseudo et le mode sont figés pendant la recherche : on ne relance pas la file s'ils changent.
  }, [searching]);

  // Partie trouvée : on laisse lire les équipes, puis on démarre.
  useEffect(() => {
    if (!found) return;
    const timer = setTimeout(() => onStartRef.current(found.roster, LOCAL_PLAYER_ID), FOUND_DELAY_MS);
    return () => clearTimeout(timer);
  }, [found]);

  const cancel = useCallback((): void => {
    setSearching(false);
    setFound(null);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      if (searching || found) cancel();
      else onBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searching, found, cancel, onBack]);

  const startSearch = (): void => {
    saveName(playerName);
    setName(playerName);
    setSearching(true);
  };

  return (
    <main className="lobby">
      <Scene />
      <section className="lobby-panel" aria-label="Jouer">
        {found ? (
          <FoundView match={found} onStartNow={() => onStart(found.roster, LOCAL_PLAYER_ID)} onCancel={cancel} />
        ) : searching ? (
          <SearchView mode={mode} remaining={remaining} inQueue={inQueue} onCancel={cancel} />
        ) : (
          <>
            <h1 className="lobby-title">Trouver une partie</h1>
            <p className="lobby-lead">
              Si aucun joueur n'est trouvé en {QUEUE_TIMEOUT_S} secondes, des bots complètent les équipes et la partie démarre.
            </p>

            <label className="field">
              <span className="field-label">Votre pseudo</span>
              <input
                className="field-input"
                type="text"
                value={name}
                maxLength={20}
                placeholder="Joueur"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') startSearch();
                }}
              />
            </label>

            <div className="mode-pick" role="radiogroup" aria-label="Mode de jeu">
              {MODE_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={mode === id}
                  className={`mode-option${mode === id ? ' is-selected' : ''}`}
                  onClick={() => setMode(id)}
                >
                  <span className="mode-option-name">{MODES[id].label}</span>
                  <span className="mode-option-note">{MODE_NOTES[id]}</span>
                  <span className="mode-option-meta">Premier à {MODES[id].scoreLimit} éliminations</span>
                </button>
              ))}
            </div>

            <div className="lobby-actions">
              <button type="button" className="btn btn--primary" autoFocus onClick={startSearch}>
                Chercher une partie
              </button>
              <button type="button" className="btn" onClick={onBack}>
                Retour
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function SearchView({
  mode,
  remaining,
  inQueue,
  onCancel,
}: {
  mode: MatchMode;
  remaining: number;
  inQueue: number;
  onCancel: () => void;
}) {
  const seats = capacity(mode);
  const progress = Math.min(1, Math.max(0, 1 - remaining / QUEUE_TIMEOUT_S));
  const seconds = Math.ceil(remaining);
  return (
    <>
      <h1 className="lobby-title">Recherche en cours…</h1>
      <p className="lobby-lead">{MODES[mode].label}</p>

      <div className="search-orbit" aria-hidden="true">
        <span className="search-dot" />
      </div>

      <p className="search-count">
        Joueurs trouvés : <strong>{inQueue}</strong> / {seats}
      </p>
      <div
        className="search-bar"
        role="progressbar"
        aria-label="Temps avant le remplissage par des bots"
        aria-valuemin={0}
        aria-valuemax={QUEUE_TIMEOUT_S}
        aria-valuenow={Math.round(progress * QUEUE_TIMEOUT_S)}
      >
        <div className="search-bar-fill" style={{ width: `${progress * 100}%` }} />
      </div>
      <p className="search-note" role="status">
        {seconds > 0 ? `Des bots compléteront les équipes dans ${seconds} s.` : 'Les bots rejoignent la partie…'}
      </p>

      <div className="lobby-actions">
        <button type="button" className="btn" autoFocus onClick={onCancel}>
          Annuler la recherche
        </button>
      </div>
    </>
  );
}

function FoundView({ match, onStartNow, onCancel }: { match: QueueMatch; onStartNow: () => void; onCancel: () => void }) {
  const { roster } = match;
  const bots = roster.slots.filter((s) => s.playerId === null).length;
  const humans = roster.slots.length - bots;
  return (
    <>
      <h1 className="lobby-title">Partie trouvée</h1>
      <p className="lobby-lead" role="status">
        {MODES[roster.mode].label} · {humans} joueur{humans > 1 ? 's' : ''}, {bots} bot{bots > 1 ? 's' : ''}
        {match.reason === 'timeout' ? ' (aucun autre joueur trouvé)' : ''}
      </p>

      <div className="roster">
        {(['blue', 'red'] as const).map((team) => (
          <div key={team} className={`roster-team roster-team--${team}`}>
            <h2 className="roster-title">{team === 'blue' ? 'Équipe bleue' : 'Équipe rouge'}</h2>
            <ul className="roster-list">
              {roster.slots
                .filter((s) => s.team === team)
                .map((s) => (
                  <li key={s.slotId} className={s.playerId === LOCAL_PLAYER_ID ? 'is-you' : undefined}>
                    {s.name}
                    {s.playerId === LOCAL_PLAYER_ID && <span className="score-tag"> vous</span>}
                    {s.playerId === null && <span className="score-tag"> bot</span>}
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>

      <p className="search-note">La partie commence dans un instant…</p>
      <div className="lobby-actions">
        <button type="button" className="btn btn--primary" autoFocus onClick={onStartNow}>
          Lancer maintenant
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Annuler
        </button>
      </div>
    </>
  );
}
