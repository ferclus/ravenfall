import { mulberry32 } from '../core/math';

interface HomePageProps {
  /** Ouvre l'écran de recherche de partie (3v3 / 5v5). */
  onPlay: () => void;
  onPlayTraining: () => void;
}

const UPCOMING_MODES = [{ name: 'Conquête', note: 'Un mode à part, pensé plus tard.' }] as const;

export function HomePage({ onPlay, onPlayTraining }: HomePageProps) {
  return (
    <main className="home">
      <Scene />

      <header className="home-title">
        <h1 className="wordmark" aria-label="Ravenfall">
          <span className="wordmark-raven" aria-hidden="true">
            RAVEN
          </span>
          <span className="wordmark-fall" aria-hidden="true">
            {['F', 'A', 'L', 'L'].map((letter, i) => (
              <span key={i} style={{ ['--i' as string]: i }}>
                {letter}
              </span>
            ))}
          </span>
        </h1>
        <p className="tagline">Les corbeaux ne tombent pas. Ils se posent sur ce qu'il reste.</p>
      </header>

      <nav className="modes" aria-label="Modes de jeu">
        <button type="button" className="mode-play" onClick={onPlay}>
          <span className="mode-play-name">Jouer</span>
          <span className="mode-play-note">3 contre 3 ou 5 contre 5. Si personne n'est trouvé en 10 secondes, des bots complètent les équipes.</span>
        </button>
        <button type="button" className="mode-train" onClick={onPlayTraining}>
          <span className="mode-train-name">Lancer l'entraînement</span>
          <span className="mode-train-note">Arène complète, mannequins, aucun adversaire.</span>
        </button>
        <ul className="mode-list">
          {UPCOMING_MODES.map((mode) => (
            <li key={mode.name} className="mode-soon">
              <span className="mode-soon-name">{mode.name}</span>
              <span className="mode-soon-note">{mode.note}</span>
              <span className="mode-soon-tag">Bientôt</span>
            </li>
          ))}
        </ul>
      </nav>

      <footer className="home-foot">Prototype jouable, version 0.1. Un MOBA original, directement dans le navigateur.</footer>
    </main>
  );
}

// ------------------------------------------------------------------ décor

const rng = mulberry32(1307);
/** Étoiles tirées une fois pour toutes : le décor est identique à chaque visite. */
const STARS = Array.from({ length: 70 }, () => ({
  x: Math.round(rng() * 1600),
  y: Math.round(rng() * 520),
  r: 0.6 + rng() * 1.4,
  o: 0.25 + rng() * 0.6,
}));

/** Oiseau en vol : position, taille, inclinaison. */
const FLIGHT = [
  { x: 930, y: 190, s: 1.0, r: -8 },
  { x: 1010, y: 130, s: 0.7, r: -14 },
  { x: 860, y: 270, s: 0.55, r: 6 },
] as const;

/** Décor nocturne partagé par l'accueil et l'écran de recherche de partie. */
export function Scene() {
  return (
    <svg
      className="scene"
      viewBox="0 0 1600 900"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#060710" />
          <stop offset="0.6" stopColor="#14172f" />
          <stop offset="1" stopColor="#2c2340" />
        </linearGradient>
        <radialGradient id="moon-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#dce3ff" stopOpacity="0.32" />
          <stop offset="1" stopColor="#dce3ff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="moon-face" cx="38%" cy="36%" r="75%">
          <stop offset="0" stopColor="#f6f0e0" />
          <stop offset="1" stopColor="#b4b3c8" />
        </radialGradient>
      </defs>

      <rect width="1600" height="900" fill="url(#sky)" />
      {STARS.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#e9e4ff" opacity={s.o} />
      ))}

      <circle cx="1180" cy="280" r="300" fill="url(#moon-glow)" />
      <circle cx="1180" cy="280" r="104" fill="url(#moon-face)" />
      <circle cx="1150" cy="258" r="17" fill="#8f8eab" opacity="0.32" />
      <circle cx="1208" cy="312" r="24" fill="#8f8eab" opacity="0.26" />
      <circle cx="1170" cy="326" r="9" fill="#8f8eab" opacity="0.3" />

      {FLIGHT.map((b, i) => (
        <path
          key={i}
          transform={`translate(${b.x} ${b.y}) rotate(${b.r}) scale(${b.s})`}
          d="M-38 6 C-26 -18 -9 -16 0 2 C9 -16 26 -18 38 6 C22 -3 9 2 0 12 C-9 2 -22 -3 -38 6 Z"
          fill="#05060d"
        />
      ))}

      {/* Crêtes lointaines */}
      <path
        d="M0 650 L90 598 L170 632 L262 548 L344 596 L436 524 L522 588 L612 552 L702 610 L800 566 L902 620 L1010 570 L1112 628 L1214 584 L1322 646 L1424 604 L1504 636 L1600 596 L1600 900 L0 900 Z"
        fill="#1a1c3a"
      />
      {/* Crêtes proches et tour en ruine */}
      <path
        d="M0 752 L140 712 L250 738 L292 668 L292 566 L310 566 L310 590 L328 590 L328 548 L350 548 L350 604 L366 604 L366 664 L404 736 L566 706 L706 746 L866 716 L1006 756 L1186 720 L1346 766 L1486 736 L1600 756 L1600 900 L0 900 Z"
        fill="#0b0d1f"
      />
      {/* Corbeau perché sur la tour */}
      <g transform="translate(338 546)" fill="#04050b">
        <ellipse cx="0" cy="-9" rx="15" ry="9" transform="rotate(-16)" />
        <circle cx="13" cy="-21" r="6.5" />
        <path d="M18 -23 L30 -19 L18 -17 Z" />
        <path d="M-11 -4 L-38 5 L-12 1 Z" />
      </g>
      <path d="M0 830 L220 800 L520 826 L860 804 L1180 832 L1600 806 L1600 900 L0 900 Z" fill="#06070f" />
    </svg>
  );
}
