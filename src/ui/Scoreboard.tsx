import type { MatchHud, ScoreRowHud } from '../shared/hudStore';

const TEAM_NAME = { blue: 'Équipe bleue', red: 'Équipe rouge' } as const;

/**
 * Tableau des scores d'une partie : une table par équipe, la vôtre en premier.
 * `final` (partie terminée) n'estompe plus les héros à terre : l'état « à terre » n'a plus de sens.
 */
export function Scoreboard({ match, final = false }: { match: MatchHud; final?: boolean }) {
  const first = match.yourTeam === 'red' ? 'red' : 'blue';
  const teams = first === 'blue' ? (['blue', 'red'] as const) : (['red', 'blue'] as const);
  return (
    <div className="scoreboard">
      {teams.map((team) => (
        <TeamTable
          key={team}
          team={team}
          rows={match.rows.filter((r) => r.team === team)}
          score={team === 'blue' ? match.scoreBlue : match.scoreRed}
          yours={match.yourTeam === team}
          final={final}
        />
      ))}
    </div>
  );
}

function TeamTable({
  team,
  rows,
  score,
  yours,
  final,
}: {
  team: 'blue' | 'red';
  rows: ScoreRowHud[];
  score: number;
  yours: boolean;
  final: boolean;
}) {
  return (
    <table className={`score-table score-table--${team}`} aria-label={`${TEAM_NAME[team]}, ${score} éliminations`}>
      <thead>
        <tr>
          <th colSpan={3} className="score-caption">
            <div className="score-caption-inner">
              <span>
                {TEAM_NAME[team]}
                {yours && <span className="score-yours"> · la vôtre</span>}
              </span>
              <span className="score-total">{score}</span>
            </div>
          </th>
        </tr>
        <tr>
          <th scope="col">Joueur</th>
          <th scope="col" className="score-num" title="Éliminations">
            Élim.
          </th>
          <th scope="col" className="score-num" title="Morts">
            Morts
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.heroId} className={['score-row', row.isYou && 'is-you', !row.alive && !final && 'is-down'].filter(Boolean).join(' ')}>
            <th scope="row">
              {row.name}
              {row.isYou && <span className="score-tag"> vous</span>}
              {row.isBot && <span className="score-tag"> bot</span>}
            </th>
            <td className="score-num">{row.kills}</td>
            <td className="score-num">{row.deaths}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Minutes et secondes : 125 -> « 2:05 ». */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
