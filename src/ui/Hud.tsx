import { useSyncExternalStore } from 'react';
import type { AbilityHud } from '../shared/hudStore';
import { hudStore } from '../shared/hudStore';

/** Interface de combat : état de la caméra, vie, mana et compétences du héros. */
export function Hud() {
  const hud = useSyncExternalStore(hudStore.subscribe, hudStore.getState);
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

      {hud.target && (
        <section className="target-frame" aria-label="Cible">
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
          {hud.abilities.map((ability) => (
            <Slot key={ability.slot} ability={ability} mana={hud.mana} />
          ))}
        </ol>
      </section>
    </>
  );
}

function Slot({ ability, mana }: { ability: AbilityHud; mana: number }) {
  const available = ability.name !== null;
  const cooling = ability.cooldownRemaining > 0;
  const starved = available && !cooling && mana < ability.manaCost;
  const ratio = ability.cooldownTotal > 0 ? ability.cooldownRemaining / ability.cooldownTotal : 0;

  const className = ['slot', !available && 'is-locked', cooling && 'is-cooling', starved && 'is-starved']
    .filter(Boolean)
    .join(' ');
  const label = available
    ? `${ability.slot} : ${ability.name}, ${ability.manaCost} de mana${cooling ? `, recharge ${ability.cooldownRemaining.toFixed(1)} s` : ''}`
    : `${ability.slot} : pas encore disponible`;

  return (
    <li className={className} aria-label={label} title={available ? `${ability.name} (${ability.manaCost} mana)` : 'Pas encore disponible'}>
      <span className="slot-key">{ability.slot}</span>
      {available ? <RavenBoltGlyph /> : <span className="slot-lock" aria-hidden="true" />}
      {cooling && (
        <>
          <span className="slot-sweep" style={{ height: `${ratio * 100}%` }} aria-hidden="true" />
          <span className="slot-timer" aria-hidden="true">
            {ability.cooldownRemaining >= 10 ? Math.ceil(ability.cooldownRemaining) : ability.cooldownRemaining.toFixed(1)}
          </span>
        </>
      )}
      {available && <span className="slot-cost">{ability.manaCost}</span>}
    </li>
  );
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
