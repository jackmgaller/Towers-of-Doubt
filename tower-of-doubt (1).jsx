import { useState, useEffect, useCallback, useRef } from "react";

const SCORES = [0, 1, 2, 2, 3, 4];

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const getOwner = (t) => (t.markers.length === 0 ? null : t.markers[t.markers.length - 1]);
const isLocked = (t) => t.markers.length >= 2;

const generateTowers = () =>
  shuffle(SCORES).map((score, i) => {
    const minP = Math.max(0, score - 2);
    const maxP = Math.min(2, score);
    const pw = minP + Math.floor(Math.random() * (maxP - minP + 1));
    return { id: i, score, playerWhites: pw, aiWhites: score - pw, markers: [] };
  });

const determineWinner = (towers) => {
  const pTowers = towers.filter((t) => getOwner(t) === "player");
  const aTowers = towers.filter((t) => getOwner(t) === "ai");
  const pS = pTowers.map((t) => t.score).sort((a, b) => b - a);
  const aS = aTowers.map((t) => t.score).sort((a, b) => b - a);

  if (pS.length === 2 && pS[0] === 2 && pS[1] === 2) return "player";
  if (aS.length === 2 && aS[0] === 2 && aS[1] === 2) return "ai";

  const pTotal = pS.reduce((a, b) => a + b, 0);
  const aTotal = aS.reduce((a, b) => a + b, 0);
  if (pTotal !== aTotal) return pTotal > aTotal ? "player" : "ai";

  const pLow = pS[pS.length - 1] ?? 0;
  const aLow = aS[aS.length - 1] ?? 0;
  if (pLow !== aLow) return pLow > aLow ? "player" : "ai";
  return "tie";
};

const Diamond = ({ white, size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20">
    <rect
      x="3"
      y="3"
      width="14"
      height="14"
      rx="1.5"
      transform="rotate(45 10 10)"
      fill={white ? "#f0ece6" : "#1a1a1a"}
      stroke={white ? "#d4cfc5" : "#3d3d3d"}
      strokeWidth="1.5"
    />
  </svg>
);

const Chip = ({ filled }) => (
  <div
    className={`w-3.5 h-3.5 rounded-full border-2 ${
      filled ? "border-amber-600 bg-amber-400" : "border-stone-300 bg-transparent"
    }`}
  />
);

export default function TowerOfDoubt() {
  const [phase, setPhase] = useState("menu");
  const [towers, setTowers] = useState([]);
  const [playerPeek, setPlayerPeek] = useState(null);
  const [aiPeek, setAiPeek] = useState(null);
  const [currentTurn, setCurrentTurn] = useState("player");
  const [playerPts, setPlayerPts] = useState(0);
  const [aiPts, setAiPts] = useState(0);
  const [roundWinner, setRoundWinner] = useState(null);
  const [firstPlayer, setFirstPlayer] = useState("player");
  const [roundNum, setRoundNum] = useState(0);
  const [showRules, setShowRules] = useState(false);
  const [revealAll, setRevealAll] = useState(false);
  const aiTimerRef = useRef(null);

  const countOwned = (who, twrs) => twrs.filter((t) => getOwner(t) === who).length;

  const startRound = useCallback(() => {
    setTowers(generateTowers());
    setPlayerPeek(null);
    setAiPeek(null);
    setRoundWinner(null);
    setRevealAll(false);
    setRoundNum((r) => r + 1);
    setPhase("peek_player");
  }, []);

  const startGame = () => {
    setPlayerPts(0);
    setAiPts(0);
    setFirstPlayer("player");
    setRoundNum(0);
    startRound();
  };

  const endRound = useCallback(
    (twrs) => {
      const winner = determineWinner(twrs);
      setRoundWinner(winner);
      setRevealAll(true);
      setPhase("round_end");
      if (winner === "player") {
        setPlayerPts((p) => p + 1);
        setFirstPlayer("player");
      } else if (winner === "ai") {
        setAiPts((p) => p + 1);
        setFirstPlayer("ai");
      }
    },
    []
  );

  const placeMarker = useCallback(
    (towerIdx, who) => {
      const newTowers = towers.map((t, i) => ({
        ...t,
        markers: i === towerIdx ? [...t.markers, who] : [...t.markers],
      }));
      setTowers(newTowers);

      const pOwn = countOwned("player", newTowers);
      const aOwn = countOwned("ai", newTowers);

      if (pOwn >= 2 && aOwn >= 2) {
        endRound(newTowers);
      } else {
        const other = who === "player" ? "ai" : "player";
        const otherOwn = other === "player" ? pOwn : aOwn;
        if (otherOwn >= 2) {
          setCurrentTurn(who);
        } else {
          setCurrentTurn(other);
        }
      }
    },
    [towers, endRound]
  );

  // Handle player peek
  const handlePeek = (idx) => {
    if (phase !== "peek_player") return;
    setPlayerPeek(idx);
    setPhase("peek_ai");
  };

  // AI peek
  useEffect(() => {
    if (phase !== "peek_ai") return;
    const t = setTimeout(() => {
      const choices = towers.map((_, i) => i).filter((i) => i !== playerPeek);
      setAiPeek(choices[Math.floor(Math.random() * choices.length)]);
      setCurrentTurn(firstPlayer);
      setPhase("play");
    }, 900);
    return () => clearTimeout(t);
  }, [phase, towers, playerPeek, firstPlayer]);

  // AI play turn
  useEffect(() => {
    if (phase !== "play" || currentTurn !== "ai") return;
    if (countOwned("ai", towers) >= 2) {
      setCurrentTurn("player");
      return;
    }
    aiTimerRef.current = setTimeout(() => {
      const available = towers.filter((t) => !isLocked(t));
      if (available.length === 0) return;

      const scored = available.map((t) => {
        let est = t.id === aiPeek ? t.score : t.aiWhites * 1.6 + Math.random() * 0.6;
        if (getOwner(t) === "player" && est > 2) est += 1.2;
        if (getOwner(t) === "ai" && t.markers.length === 1 && est >= 2) est += 0.8;
        if (getOwner(t) === "ai" && t.markers.length === 1 && est < 1.5) est -= 0.5;
        return { id: t.id, est };
      });
      scored.sort((a, b) => b.est - a.est);
      const pick = Math.random() < 0.75 || scored.length <= 1 ? 0 : Math.min(1, scored.length - 1);
      placeMarker(scored[pick].id, "ai");
    }, 1100);
    return () => clearTimeout(aiTimerRef.current);
  }, [phase, currentTurn, towers, aiPeek, placeMarker]);

  // Check game over
  useEffect(() => {
    if (playerPts >= 3 || aiPts >= 3) setPhase("game_over");
  }, [playerPts, aiPts]);

  const handleTowerClick = (idx) => {
    if (phase === "peek_player") {
      handlePeek(idx);
      return;
    }
    if (phase !== "play" || currentTurn !== "player") return;
    if (isLocked(towers[idx])) return;
    if (countOwned("player", towers) >= 2) return;
    placeMarker(idx, "player");
  };

  const canPlayerAct =
    phase === "play" && currentTurn === "player" && countOwned("player", towers) < 2;

  const getMessage = () => {
    if (phase === "peek_player") return "Select a tower to peek at its hidden score";
    if (phase === "peek_ai") return "AI is peeking at a tower…";
    if (phase === "play") {
      if (currentTurn === "player") {
        return countOwned("player", towers) >= 2 ? "Waiting — you own 2 towers" : "Your turn — claim a tower";
      }
      return "AI is thinking…";
    }
    if (phase === "round_end") {
      if (roundWinner === "player") return "You won this round!";
      if (roundWinner === "ai") return "AI won this round";
      return "Round tied — no point awarded";
    }
    if (phase === "game_over") return playerPts >= 3 ? "You win the game!" : "AI wins the game";
    return "";
  };

  const bothTwosWin =
    revealAll &&
    roundWinner &&
    (() => {
      const winTowers = towers.filter((t) => getOwner(t) === roundWinner);
      return winTowers.length === 2 && winTowers[0].score === 2 && winTowers[1].score === 2;
    })();

  // ── Menu ──
  if (phase === "menu") {
    return (
      <div
        style={{ fontFamily: "'Newsreader', Georgia, serif" }}
        className="min-h-screen flex flex-col items-center justify-center p-6 bg-stone-50 text-stone-800"
      >
        <style>{`@import url('https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,300;6..72,400;6..72,600&family=DM+Sans:wght@400;500;600&display=swap');`}</style>
        <h1 className="text-5xl font-light tracking-tight mb-2">Tower of Doubt</h1>
        <p style={{ fontFamily: "'DM Sans', sans-serif" }} className="text-stone-500 text-sm mb-10 max-w-xs text-center leading-relaxed">
          Deduce, bluff, and claim the highest-value towers before your opponent.
        </p>
        <button
          onClick={startGame}
          style={{ fontFamily: "'DM Sans', sans-serif" }}
          className="px-8 py-3 bg-stone-800 text-stone-50 text-sm font-medium rounded-lg hover:bg-stone-700 transition-colors mb-4"
        >
          Play vs AI
        </button>
        <button
          onClick={() => setShowRules((r) => !r)}
          style={{ fontFamily: "'DM Sans', sans-serif" }}
          className="text-sm text-stone-400 hover:text-stone-600 transition-colors underline underline-offset-4"
        >
          How to play
        </button>
        {showRules && (
          <div
            style={{ fontFamily: "'DM Sans', sans-serif" }}
            className="mt-6 max-w-sm text-sm text-stone-600 leading-relaxed space-y-3 bg-white rounded-xl p-5 border border-stone-200"
          >
            <p>Six towers are placed between you and the AI. Each tower has a hidden score (0–4), but you can only see the diamonds on <em>your</em> side.</p>
            <p>Before play begins, you each peek at one tower's true score. Then you take turns placing markers to claim towers — two each.</p>
            <p><strong>Win the round</strong> by having the higher total score across your two towers. Or collect <em>both</em> 2-point towers for an automatic win.</p>
            <p>First to 3 round wins takes the game.</p>
          </div>
        )}
      </div>
    );
  }

  // ── Game ──
  return (
    <div
      style={{ fontFamily: "'DM Sans', sans-serif" }}
      className="min-h-screen flex flex-col items-center bg-stone-50 text-stone-800 p-4 pt-6"
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,300;6..72,400;6..72,600&family=DM+Sans:wght@400;500;600&display=swap');`}</style>

      {/* Header */}
      <div className="w-full max-w-md flex items-center justify-between mb-1">
        <h1 style={{ fontFamily: "'Newsreader', Georgia, serif" }} className="text-xl font-light tracking-tight">
          Tower of Doubt
        </h1>
        <span className="text-xs text-stone-400">Round {roundNum}</span>
      </div>

      {/* Score bar */}
      <div className="w-full max-w-md flex items-center justify-between mb-5 px-1">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-violet-700 uppercase tracking-wider">You</span>
          <div className="flex gap-1">{[0, 1, 2].map((i) => <Chip key={i} filled={i < playerPts} />)}</div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex gap-1">{[0, 1, 2].map((i) => <Chip key={i} filled={i < aiPts} />)}</div>
          <span className="text-xs font-medium text-stone-500 uppercase tracking-wider">AI</span>
        </div>
      </div>

      {/* Message */}
      <div
        className={`mb-5 text-sm font-medium text-center transition-colors duration-300 ${
          phase === "round_end" || phase === "game_over"
            ? roundWinner === "player" || playerPts >= 3
              ? "text-violet-700"
              : roundWinner === "ai" || aiPts >= 3
              ? "text-stone-500"
              : "text-stone-400"
            : "text-stone-600"
        }`}
      >
        {getMessage()}
        {bothTwosWin && (
          <span className="block text-xs mt-1 text-amber-600 font-normal">
            Won by collecting both 2-point towers!
          </span>
        )}
      </div>

      {/* Towers */}
      <div className="grid grid-cols-6 gap-2.5 mb-6">
        {towers.map((t, i) => {
          const owner = getOwner(t);
          const locked = isLocked(t);
          const isClickable =
            (phase === "peek_player") ||
            (canPlayerAct && !locked);
          const showScore = revealAll || playerPeek === i;
          const isPlayerPeeked = playerPeek === i;
          const isAiPeeked = aiPeek === i && phase !== "peek_ai" && phase !== "peek_player";

          return (
            <div
              key={i}
              onClick={() => handleTowerClick(i)}
              className={`flex flex-col items-center ${isClickable ? "cursor-pointer" : ""}`}
            >
              {/* Tower body */}
              <div
                className={`relative w-14 rounded-lg border-2 flex flex-col items-center justify-center gap-2 py-4 transition-all duration-300 ${
                  revealAll && owner === "player"
                    ? "border-violet-400 bg-violet-950"
                    : revealAll && owner === "ai"
                    ? "border-stone-500 bg-stone-800"
                    : owner === "player"
                    ? "border-violet-400 bg-stone-900"
                    : owner === "ai"
                    ? "border-stone-500 bg-stone-900"
                    : isClickable
                    ? "border-stone-700 bg-stone-900 hover:border-stone-500 hover:shadow-md hover:shadow-stone-400/10"
                    : "border-stone-700 bg-stone-900"
                } ${locked ? "opacity-90" : ""}`}
              >
                {/* Diamonds */}
                {revealAll ? (
                  <span
                    style={{ fontFamily: "'Newsreader', Georgia, serif" }}
                    className="text-2xl font-light text-stone-200"
                  >
                    {t.score}
                  </span>
                ) : (
                  <>
                    <Diamond white={t.playerWhites >= 1} />
                    <Diamond white={t.playerWhites >= 2} />
                  </>
                )}

                {/* Peek badges */}
                {isPlayerPeeked && !revealAll && (
                  <div className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-violet-600 text-white text-xs flex items-center justify-center font-medium shadow-sm">
                    {t.score}
                  </div>
                )}
                {isAiPeeked && (
                  <div className="absolute -top-2.5 -left-2.5 w-5 h-5 rounded-full bg-stone-400 text-white text-xs flex items-center justify-center shadow-sm">
                    ?
                  </div>
                )}
              </div>

              {/* Markers */}
              <div className="flex flex-col items-center gap-0.5 mt-1.5 h-8">
                {t.markers.map((m, mi) => (
                  <div
                    key={mi}
                    className={`w-3.5 h-3.5 rounded-full border-2 ${
                      m === "player"
                        ? "bg-violet-500 border-violet-600"
                        : "bg-stone-400 border-stone-500"
                    } ${mi === t.markers.length - 1 ? "ring-2 ring-offset-1 " + (m === "player" ? "ring-violet-200" : "ring-stone-200") : ""}`}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Tower score reference */}
      {phase !== "menu" && (
        <div className="flex items-center gap-1.5 text-xs text-stone-400 mb-5">
          <span>Possible scores:</span>
          {[0, 1, 2, 2, 3, 4].map((s, i) => (
            <span key={i} className="w-5 h-5 rounded bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-500 font-medium">
              {s}
            </span>
          ))}
        </div>
      )}

      {/* Round end / Game over actions */}
      {phase === "round_end" && (
        <div className="flex flex-col items-center gap-3">
          <div className="text-xs text-stone-400">
            {towers
              .filter((t) => getOwner(t) === "player")
              .map((t) => t.score)
              .join(" + ")}{" "}
            = {towers.filter((t) => getOwner(t) === "player").reduce((a, t) => a + t.score, 0)} (you)
            {" · "}
            {towers
              .filter((t) => getOwner(t) === "ai")
              .map((t) => t.score)
              .join(" + ")}{" "}
            = {towers.filter((t) => getOwner(t) === "ai").reduce((a, t) => a + t.score, 0)} (AI)
          </div>
          <button
            onClick={startRound}
            className="px-6 py-2.5 bg-stone-800 text-stone-50 text-sm font-medium rounded-lg hover:bg-stone-700 transition-colors"
          >
            Next Round
          </button>
        </div>
      )}
      {phase === "game_over" && (
        <button
          onClick={startGame}
          className="px-6 py-2.5 bg-stone-800 text-stone-50 text-sm font-medium rounded-lg hover:bg-stone-700 transition-colors"
        >
          Play Again
        </button>
      )}
    </div>
  );
}
