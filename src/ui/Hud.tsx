import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AbilitySlot } from '../core/abilities';
import type { AbilityHud, MatchHud, PassiveHud } from '../shared/hudStore';
import { hudStore } from '../shared/hudStore';
import { Scoreboard, formatClock } from './Scoreboard';

/** Interface de combat : état de la caméra, vie, mana et compétences du héros. */
export function Hud() {
  const hud = useSyncExternalStore(hudStore.subscribe, hudStore.getState);
  const [showScores, setShowScores] = useState(false);

  // Tab maintenu : tableau des scores (parties à plusieurs seulement).
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      // En entraînement, Tab garde son rôle normal de navigation au clavier.
      if (e.key !== 'Tab' || hudStore.getState().match === null) return;
      e.preventDefault();
      setShowScores(true);
    };
    const up = (e: KeyboardEvent): void => {
      if (e.key === 'Tab') setShowScores(false);
    };
    const hide = (): void => setShowScores(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', hide);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', hide);
    };
  }, []);

  if (!hud.ready) return null;

  const hpRatio = hud.hp / hud.maxHp;
  const manaRatio = hud.mana / hud.maxMana;

  return (
    <>
      <div className="hud-status" role="status">
        <span className="hud-status-item">
          Éliminations {hud.kills} · Morts {hud.deaths}
        </span>
        <span className="hud-status-item">{hud.fps} FPS</span>
        <span className={`hud-status-item${hud.cameraLocked ? ' is-on' : ''}`}>
          {hud.cameraLocked ? 'Caméra verrouillée' : 'Caméra libre'}
        </span>
      </div>

      {hud.match && <MatchBar match={hud.match} />}
      {hud.match && showScores && !hud.match.result && (
        <section className="scoreboard-pop" aria-label="Tableau des scores">
          <Scoreboard match={hud.match} />
        </section>
      )}

      {hud.target && (
        <section className={`target-frame${hud.match ? ' target-frame--below' : ''}`} aria-label="Cible">
          <span className="target-name">{hud.target.name}</span>
          <div
            className="bar bar--target"
            role="progressbar"
            aria-label="Points de vie de la cible"
            aria-valuemin={0}
            aria-valuemax={hud.target.maxHp}
            aria-valuenow={hud.target.hp}
          >
            <div className="bar-fill" style={{ width: `${(hud.target.hp / hud.target.maxHp) * 100}%` }} />
            <span className="bar-text">
              {hud.target.hp} / {hud.target.maxHp}
            </span>
          </div>
          <span className="target-resists">
            Armure {hud.target.armor} · Résistance magique {hud.target.magicResist}
          </span>
        </section>
      )}

      {hud.respawnIn !== null && (
        <div className="death-veil">
          <div className="death-banner">
            <span className="death-title" role="status">
              Vous êtes tombé
            </span>
            <span className="death-timer">Retour dans {hud.respawnIn} s</span>
          </div>
        </div>
      )}

      <section className="hud-bottom" aria-label="État du champion">
        <div className="hud-identity">
          <span className="hud-name">{hud.championName}</span>
          <span className="hud-title">{hud.championTitle}</span>
        </div>

        <div className="hud-bars">
          <div
            className="bar bar--hp"
            role="progressbar"
            aria-label="Points de vie"
            aria-valuemin={0}
            aria-valuemax={hud.maxHp}
            aria-valuenow={hud.hp}
          >
            <div className="bar-ghost" style={{ width: `${hpRatio * 100}%` }} />
            <div className="bar-fill" style={{ width: `${hpRatio * 100}%` }} />
            <span className="bar-text">
              {hud.hp} / {hud.maxHp}
            </span>
          </div>
          <div
            className="bar bar--mana"
            role="progressbar"
            aria-label="Mana"
            aria-valuemin={0}
            aria-valuemax={hud.maxMana}
            aria-valuenow={hud.mana}
          >
            <div className="bar-fill" style={{ width: `${manaRatio * 100}%` }} />
            <span className="bar-text">
              {hud.mana} / {hud.maxMana}
            </span>
          </div>
        </div>

        <ol className="slots" aria-label="Compétences">
          {hud.passive && <PassiveSlot passive={hud.passive} />}
          {hud.abilities.map((ability) => (
            <Slot key={ability.slot} ability={ability} mana={hud.mana} />
          ))}
        </ol>
      </section>
    </>
  );
}

/** Score des deux équipes et temps restant, en haut au centre. */
function MatchBar({ match }: { match: MatchHud }) {
  const urgent = match.timeLeft <= 30 && !match.result;
  return (
    <div className="match-bar" role="status" aria-label={`${match.label} : bleus ${match.scoreBlue}, rouges ${match.scoreRed}`}>
      <span className={`match-score match-score--blue${match.yourTeam === 'blue' ? ' is-yours' : ''}`}>{match.scoreBlue}</span>
      <span className={`match-clock${urgent ? ' is-urgent' : ''}`}>{formatClock(match.timeLeft)}</span>
      <span className={`match-score match-score--red${match.yourTeam === 'red' ? ' is-yours' : ''}`}>{match.scoreRed}</span>
      <span className="match-goal">
        {match.label} · premier à {match.scoreLimit} · <kbd>Tab</kbd> scores
      </span>
    </div>
  );
}

/** Durée de recharge en secondes, avec la virgule française : « 3,5 s ». */
const seconds = (value: number): string => `${String(value).replace('.', ',')} s`;

function Slot({ ability, mana }: { ability: AbilityHud; mana: number }) {
  const available = ability.name !== null;
  const cooling = ability.cooldownRemaining > 0;
  const starved = available && !cooling && mana < ability.manaCost;
  const ratio = ability.cooldownTotal > 0 ? ability.cooldownRemaining / ability.cooldownTotal : 0;
  const tipId = `tip-${ability.slot}`;

  const className = ['slot', !available && 'is-locked', cooling && 'is-cooling', starved && 'is-starved']
    .filter(Boolean)
    .join(' ');
  const label = available
    ? `${ability.slot} : ${ability.name}, ${ability.manaCost} de mana${cooling ? `, recharge ${ability.cooldownRemaining.toFixed(1)} s` : ''}`
    : `${ability.slot} : pas encore disponible`;

  return (
    <li className="slot-wrap" aria-describedby={available ? tipId : undefined}>
      <div className={className} role="img" aria-label={label}>
        <span className="slot-key">{ability.slot}</span>
        {available ? <Glyph slot={ability.slot} /> : <span className="slot-lock" aria-hidden="true" />}
        {cooling && (
          <>
            <span className="slot-sweep" style={{ height: `${ratio * 100}%` }} aria-hidden="true" />
            <span className="slot-timer" aria-hidden="true">
              {ability.cooldownRemaining >= 10 ? Math.ceil(ability.cooldownRemaining) : ability.cooldownRemaining.toFixed(1)}
            </span>
          </>
        )}
        {available && <span className="slot-cost">{ability.manaCost}</span>}
      </div>
      <div className="slot-tip" role="tooltip" id={tipId}>
        {available ? (
          <>
            <strong className="slot-tip-name">{ability.name}</strong>
            <span className="slot-tip-stats">
              {ability.manaCost} mana · recharge {seconds(ability.cooldownTotal)}
            </span>
            <span className="slot-tip-text">{ability.description}</span>
          </>
        ) : (
          <span className="slot-tip-text">Pas encore disponible.</span>
        )}
      </div>
    </li>
  );
}

/** Passive : pas de touche, mais une pastille par coup déjà porté dans le cycle. */
function PassiveSlot({ passive }: { passive: PassiveHud }) {
  const pips = Array.from({ length: passive.hits - 1 }, (_, i) => i < passive.stacks);
  const label = `Passive : ${passive.name}, ${passive.stacks} coup${passive.stacks > 1 ? 's' : ''} sur ${passive.hits}`;
  return (
    <li className="slot-wrap slot-wrap--passive" aria-describedby="tip-passive">
      <div className="slot slot--passive" role="img" aria-label={label}>
        <PassiveGlyph />
        <span className="slot-pips" aria-hidden="true">
          {pips.map((on, i) => (
            <span key={i} className={`slot-pip${on ? ' is-on' : ''}`} />
          ))}
        </span>
      </div>
      <div className="slot-tip" role="tooltip" id="tip-passive">
        <strong className="slot-tip-name">{passive.name}</strong>
        <span className="slot-tip-stats">Passive</span>
        <span className="slot-tip-text">{passive.description}</span>
      </div>
    </li>
  );
}

function Glyph({ slot }: { slot: AbilitySlot }) {
  switch (slot) {
    case 'Q':
      return <RavenBoltGlyph />;
    case 'W':
      return <FlightGlyph />;
    case 'E':
      return <AshCloudGlyph />;
    case 'R':
      return <FuneralFlockGlyph />;
  }
}

/** Pictogramme de « Trait de corbeau » : une plume lancée en biais. */
function RavenBoltGlyph() {
  return (
    <svg className="slot-glyph" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path d="M8 40 C14 24 26 12 42 8 C38 20 26 34 8 40 Z" fill="#b98cff" opacity="0.92" />
      <path d="M8 40 L36 14" stroke="#1b1230" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M17 30 L11 27 M22 25 L16 21 M27 20 L22 15 M32 16 L28 11" stroke="#1b1230" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}

/** « Envol » : une aile déployée et des traits de vitesse. */
function FlightGlyph() {
  return (
    <svg className="slot-glyph" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path d="M6 30 C14 15 28 10 43 12 C35 17 31 23 31 31 C25 25 15 25 6 30 Z" fill="#7fd0ff" opacity="0.92" />
      <path d="M13 28 C20 21 28 17 37 15" stroke="#10243a" strokeWidth="1.3" strokeLinecap="round" fill="none" opacity="0.7" />
      <path d="M5 37 L24 34 M10 42 L28 39 M17 46 L31 44" stroke="#7fd0ff" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}

/** « Nuée de cendres » : une spirale de braises autour d'un point d'impact. */
function AshCloudGlyph() {
  return (
    <svg className="slot-glyph" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r="17" fill="none" stroke="#ffb067" strokeWidth="3" strokeDasharray="11 7" strokeLinecap="round" opacity="0.9" />
      <circle cx="24" cy="24" r="10" fill="none" stroke="#ffb067" strokeWidth="2.5" strokeDasharray="7 6" strokeLinecap="round" opacity="0.75" />
      <circle cx="24" cy="24" r="3.4" fill="#ffd9a0" />
      <circle cx="40" cy="14" r="1.6" fill="#ffd9a0" opacity="0.8" />
      <circle cx="9" cy="33" r="1.4" fill="#ffd9a0" opacity="0.7" />
    </svg>
  );
}

/** « Cortège funèbre » : un corbeau aux ailes ouvertes, qui fond sur sa proie. */
function FuneralFlockGlyph() {
  return (
    <svg className="slot-glyph" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path d="M3 25 C11 14 19 13 24 21 C29 13 37 14 45 25 C37 23 31 25 24 36 C17 25 11 23 3 25 Z" fill="#ff6a8a" opacity="0.94" />
      <path d="M24 21 L24 36" stroke="#2a0c18" strokeWidth="1.5" strokeLinecap="round" opacity="0.8" />
      <path d="M24 36 L27 41 L22 41 Z" fill="#ffd0da" />
      <path d="M9 24 C14 19 19 19 22 23 M39 24 C34 19 29 19 26 23" stroke="#2a0c18" strokeWidth="1.1" fill="none" strokeLinecap="round" opacity="0.6" />
    </svg>
  );
}

/** Passive « Plume de cendre » : une plume claire. */
function PassiveGlyph() {
  return (
    <svg className="slot-glyph slot-glyph--passive" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path d="M10 40 C12 25 24 12 40 9 C38 23 28 36 10 40 Z" fill="#d9d4e6" opacity="0.9" />
      <path d="M10 40 L33 15" stroke="#1b1230" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
