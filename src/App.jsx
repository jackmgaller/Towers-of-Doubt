import { useState, useEffect, useCallback, useRef } from "react";

// ── Config ──

const WS_URL =
  import.meta.env.VITE_WS_URL ||
  (window.location.hostname === "localhost"
    ? "ws://localhost:3001/towers-ws"
    : `wss://${window.location.hostname.replace("towers.", "")}:443/towers-ws`);

// ── Constants & helpers ──

const SCORES = [0, 1, 2, 2, 3, 4];

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const getOwner = (t) =>
  t.markers.length === 0 ? null : t.markers[t.markers.length - 1];
const isLocked = (t) => t.markers.length >= 2;

const generateTowers = () => {
  let firstTwo = true;
  return shuffle(SCORES).map((score, i) => {
    let pw;
    if (score === 2) {
      if (firstTwo) {
        pw = 1; // opposite: (1,1)
        firstTwo = false;
      } else {
        pw = Math.random() < 0.5 ? 0 : 2; // adjacent: all on one side
      }
    } else {
      const minP = Math.max(0, score - 2);
      const maxP = Math.min(2, score);
      pw = minP + Math.floor(Math.random() * (maxP - minP + 1));
    }
    return { id: i, score, playerWhites: pw, aiWhites: score - pw, markers: [] };
  });
};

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

// ── Shared UI components ──

const Diamond = ({ white, size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20">
    <rect
      x="3" y="3" width="14" height="14" rx="1.5"
      transform="rotate(45 10 10)"
      fill={white ? "#f0ece6" : "#1a1a1a"}
      stroke={white ? "#d4cfc5" : "#3d3d3d"}
      strokeWidth="1.5"
    />
  </svg>
);

const Chip = ({ filled }) => {
  // 11-point star
  const points = 11;
  const outer = 9;
  const inner = 4.5;
  const cx = 10, cy = 10;
  let d = "";
  for (let i = 0; i < points; i++) {
    const angle = (Math.PI * 2 * i) / points - Math.PI / 2;
    const midAngle = angle + Math.PI / points;
    const ox = cx + outer * Math.cos(angle);
    const oy = cy + outer * Math.sin(angle);
    const ix = cx + inner * Math.cos(midAngle);
    const iy = cy + inner * Math.sin(midAngle);
    d += `${i === 0 ? "M" : "L"}${ox},${oy}L${ix},${iy}`;
  }
  d += "Z";
  return (
    <svg width="20" height="20" viewBox="0 0 20 20">
      <path
        d={d}
        fill={filled ? "#facc15" : "transparent"}
        stroke={filled ? "#eab308" : "#d6d3d1"}
        strokeWidth="1"
      />
    </svg>
  );
};

// ── Main component ──

export default function TowerOfDoubt() {
  // --- Mode: null (main menu), "ai", or "online" ---
  const [mode, setMode] = useState(null);

  // --- Shared game state ---
  const [phase, setPhase] = useState("menu");
  const [towers, setTowers] = useState([]);
  const [playerPeek, setPlayerPeek] = useState(null);
  const [opponentPeek, setOpponentPeek] = useState(null);
  const [currentTurn, setCurrentTurn] = useState("player");
  const [playerPts, setPlayerPts] = useState(0);
  const [opponentPts, setOpponentPts] = useState(0);
  const [roundWinner, setRoundWinner] = useState(null);
  const [firstPlayer, setFirstPlayer] = useState("player");
  const [roundNum, setRoundNum] = useState(0);
  const [showRules, setShowRules] = useState(false);
  const [revealAll, setRevealAll] = useState(false);
  const aiTimerRef = useRef(null);

  // --- Online-specific state ---
  const wsRef = useRef(null);
  const roleRef = useRef(null);
  const [role, _setRole] = useState(null); // "p1" | "p2"
  const setRole = (r) => { roleRef.current = r; _setRole(r); };
  const [roomCode, setRoomCode] = useState("");
  const [lobbyState, setLobbyState] = useState("idle"); // idle | waiting | join_input
  const [joinInput, setJoinInput] = useState("");
  const [waitingForOpponent, setWaitingForOpponent] = useState(false);
  const [wsError, setWsError] = useState(null);
  const [peeked, setPeeked] = useState(false); // have I peeked this round?
  const [opponentPeeked, setOpponentPeeked] = useState(false);
  const [myPeekTurn, setMyPeekTurn] = useState(false); // is it my turn to peek?

  // ── Online: WebSocket connection ──

  const connectWs = useCallback(() => {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsError(null);
        resolve(ws);
      };

      ws.onerror = () => {
        setWsError("Connection failed");
        reject(new Error("Connection failed"));
      };

      ws.onclose = () => {
        wsRef.current = null;
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        handleServerMessage(msg);
      };
    });
  }, []);

  const sendMsg = useCallback((msg) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  // Translate server tower format → local format for rendering
  const serverTowersToLocal = useCallback(
    (serverTowers, myRole) => {
      // In online mode, "player" = me, "opponent" = them
      // Server uses "p1"/"p2" in markers
      return serverTowers.map((t) => ({
        id: t.id,
        score: t.score, // null if hidden
        whites: t.whites, // diamonds visible to me (0-2)
        markers: t.markers.map((m) => (m === myRole ? "player" : "opponent")),
        peeked: t.peeked,
      }));
    },
    []
  );

  // Handle messages from the server
  // Uses roleRef (not role state) to avoid stale closure issues
  const handleServerMessage = useCallback(
    (msg) => {
      const myRole = roleRef.current;
      switch (msg.type) {
        case "created":
          setRoomCode(msg.room);
          setRole(msg.role);
          setLobbyState("waiting");
          break;

        case "joined":
          setRoomCode(msg.room);
          setRole(msg.role);
          setLobbyState("idle");
          break;

        case "opponent_joined":
          setLobbyState("idle");
          break;

        case "round_start":
          setTowers(serverTowersToLocal(msg.towers, myRole));
          setPlayerPeek(null);
          setOpponentPeek(null);
          setRoundWinner(null);
          setRevealAll(false);
          setRoundNum(msg.roundNum);
          setPlayerPts(myRole === "p1" ? msg.p1Pts : msg.p2Pts);
          setOpponentPts(myRole === "p1" ? msg.p2Pts : msg.p1Pts);
          setPhase("peek_player");
          setPeeked(false);
          setOpponentPeeked(false);
          setMyPeekTurn(msg.peekTurn === myRole);
          setWaitingForOpponent(false);
          break;

        case "peek_result":
          setPlayerPeek(msg.tower);
          setTowers(serverTowersToLocal(msg.towers, myRole));
          setPeeked(true);
          setMyPeekTurn(false);
          break;

        case "peek_turn":
          setMyPeekTurn(true);
          break;

        case "opponent_peeked":
          setOpponentPeek(msg.tower);
          setOpponentPeeked(true);
          break;

        case "peeks_done":
          setTowers(serverTowersToLocal(msg.towers, myRole));
          setOpponentPeek(msg.opponentPeek);
          setCurrentTurn(msg.currentTurn === myRole ? "player" : "opponent");
          setPhase("play");
          break;

        case "marker_placed":
          setTowers(serverTowersToLocal(msg.towers, myRole));
          setCurrentTurn(msg.currentTurn === myRole ? "player" : "opponent");
          break;

        case "round_end": {
          setTowers(serverTowersToLocal(msg.towers, myRole));
          setRevealAll(true);
          setPhase("round_end");
          setPlayerPts(myRole === "p1" ? msg.p1Pts : msg.p2Pts);
          setOpponentPts(myRole === "p1" ? msg.p2Pts : msg.p1Pts);
          const winner =
            msg.winner === "tie"
              ? "tie"
              : msg.winner === myRole
              ? "player"
              : "opponent";
          setRoundWinner(winner);
          setWaitingForOpponent(false);
          break;
        }

        case "game_over": {
          setTowers(serverTowersToLocal(msg.towers, myRole));
          setRevealAll(true);
          setPlayerPts(myRole === "p1" ? msg.p1Pts : msg.p2Pts);
          setOpponentPts(myRole === "p1" ? msg.p2Pts : msg.p1Pts);
          const winner =
            msg.winner === "tie"
              ? "tie"
              : msg.winner === myRole
              ? "player"
              : "opponent";
          setRoundWinner(winner);
          setPhase("game_over");
          setWaitingForOpponent(false);
          break;
        }

        case "waiting_opponent":
          setWaitingForOpponent(true);
          break;

        case "opponent_disconnected":
          setWsError("Opponent disconnected");
          setPhase("menu");
          setMode(null);
          setLobbyState("idle");
          break;

        case "error":
          setWsError(msg.message);
          break;
      }
    },
    [serverTowersToLocal]
  );

  // Re-attach message handler when role changes (so handleServerMessage has fresh role)
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      handleServerMessage(msg);
    };
  }, [handleServerMessage]);

  // ── Online: lobby actions ──

  const handleCreateRoom = async () => {
    try {
      const ws = await connectWs();
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "created") {
          setRoomCode(msg.room);
          setRole(msg.role);
          setLobbyState("waiting");
        }
        // Re-attach full handler after we get the role
        handleServerMessage(msg);
      };
      ws.send(JSON.stringify({ type: "create" }));
    } catch {
      // error already set by connectWs
    }
  };

  const handleJoinRoom = async () => {
    if (!joinInput.trim()) return;
    try {
      const ws = await connectWs();
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "joined") {
          setRole(msg.role);
          setLobbyState("idle");
          // We need to handle round_start that comes right after join
          // Re-attach the full handler with the new role
          ws.onmessage = (e) => handleServerMessage(JSON.parse(e.data));
        }
        handleServerMessage(msg);
      };
      ws.send(JSON.stringify({ type: "join", room: joinInput.trim() }));
    } catch {
      // error already set
    }
  };

  // ── AI mode logic (unchanged from original) ──

  const countOwned = (who, twrs) => twrs.filter((t) => getOwner(t) === who).length;

  const [aiPeeksFirst, setAiPeeksFirst] = useState(false);

  const startRound = useCallback(() => {
    setTowers(generateTowers());
    setPlayerPeek(null);
    setOpponentPeek(null);
    setRoundWinner(null);
    setRevealAll(false);
    setRoundNum((r) => r + 1);
  }, []);

  // Determine peek order after round number updates (AI mode only)
  const roundNumRef = useRef(0);
  useEffect(() => {
    if (mode !== "ai" || roundNum === 0 || roundNum === roundNumRef.current) return;
    roundNumRef.current = roundNum;

    // Round 1: random. Later: winner peeks first (loser gets 2nd-peek advantage)
    let aiFirst;
    if (roundNum === 1) {
      aiFirst = Math.random() < 0.5;
    } else {
      // firstPlayer = previous round winner. Winner peeks first.
      aiFirst = firstPlayer === "ai";
    }
    setAiPeeksFirst(aiFirst);
    setPhase(aiFirst ? "peek_ai_first" : "peek_player");
  }, [mode, roundNum, firstPlayer]);

  const startAiGame = () => {
    setMode("ai");
    setPlayerPts(0);
    setOpponentPts(0);
    setFirstPlayer("player");
    setRoundNum(0);
    startRound();
  };

  const startOnline = () => {
    setMode("online");
    setPhase("lobby");
    setPlayerPts(0);
    setOpponentPts(0);
    setRoomCode("");
    setJoinInput("");
    setLobbyState("idle");
    setWsError(null);
  };

  const backToMenu = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setMode(null);
    setPhase("menu");
    setLobbyState("idle");
    setRole(null);
    setRoomCode("");
    setWsError(null);
  };

  const endRound = useCallback(
    (twrs) => {
      const winner = determineWinner(twrs);
      setRoundWinner(winner === "player" ? "player" : winner === "ai" ? "opponent" : "tie");
      setRevealAll(true);
      setPhase("round_end");
      if (winner === "player") {
        setPlayerPts((p) => p + 1);
        setFirstPlayer("player");
      } else if (winner === "ai") {
        setOpponentPts((p) => p + 1);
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

  // AI peeks first (when AI won last round or random)
  useEffect(() => {
    if (mode !== "ai" || phase !== "peek_ai_first") return;
    const t = setTimeout(() => {
      const choices = towers.map((_, i) => i);
      const pick = choices[Math.floor(Math.random() * choices.length)];
      setOpponentPeek(pick);
      setPhase("peek_player"); // now player peeks
    }, 900);
    return () => clearTimeout(t);
  }, [mode, phase, towers]);

  // AI peeks second (after player has peeked)
  useEffect(() => {
    if (mode !== "ai" || phase !== "peek_ai") return;
    const t = setTimeout(() => {
      const choices = towers.map((_, i) => i).filter((i) => i !== playerPeek);
      setOpponentPeek(choices[Math.floor(Math.random() * choices.length)]);
      setCurrentTurn(firstPlayer);
      setPhase("play");
    }, 900);
    return () => clearTimeout(t);
  }, [mode, phase, towers, playerPeek, firstPlayer]);

  // AI play turn
  useEffect(() => {
    if (mode !== "ai" || phase !== "play" || currentTurn !== "ai") return;
    if (countOwned("ai", towers) >= 2) {
      setCurrentTurn("player");
      return;
    }
    aiTimerRef.current = setTimeout(() => {
      const available = towers.filter((t) => !isLocked(t));
      if (available.length === 0) return;

      const scored = available.map((t) => {
        let est =
          t.id === opponentPeek ? t.score : t.aiWhites * 1.6 + Math.random() * 0.6;
        if (getOwner(t) === "player" && est > 2) est += 1.2;
        if (getOwner(t) === "ai" && t.markers.length === 1 && est >= 2) est += 0.8;
        if (getOwner(t) === "ai" && t.markers.length === 1 && est < 1.5) est -= 0.5;
        return { id: t.id, est };
      });
      scored.sort((a, b) => b.est - a.est);
      const pick =
        Math.random() < 0.75 || scored.length <= 1 ? 0 : Math.min(1, scored.length - 1);
      placeMarker(scored[pick].id, "ai");
    }, 1100);
    return () => clearTimeout(aiTimerRef.current);
  }, [mode, phase, currentTurn, towers, opponentPeek, placeMarker]);

  // Check game over (AI mode)
  useEffect(() => {
    if (mode !== "ai") return;
    if (playerPts >= 3 || opponentPts >= 3) setPhase("game_over");
  }, [mode, playerPts, opponentPts]);

  // ── Click handlers ──

  const handlePeek = (idx) => {
    if (mode === "ai") {
      if (phase !== "peek_player") return;
      if (opponentPeek === idx) return; // can't peek same tower AI already peeked
      setPlayerPeek(idx);
      if (aiPeeksFirst) {
        // AI already peeked, both done — go to play
        setCurrentTurn(firstPlayer);
        setPhase("play");
      } else {
        // Player peeked first, now AI peeks
        setPhase("peek_ai");
      }
    } else if (mode === "online") {
      if (phase !== "peek_player" || peeked || !myPeekTurn) return;
      if (opponentPeek === idx) return;
      sendMsg({ type: "peek", tower: idx });
    }
  };

  const handleTowerClick = (idx) => {
    if (phase === "peek_player") {
      if (mode === "online" && (peeked || !myPeekTurn)) return;
      handlePeek(idx);
      return;
    }
    if (phase !== "play") return;

    if (mode === "ai") {
      if (currentTurn !== "player") return;
      if (isLocked(towers[idx])) return;
      if (countOwned("player", towers) >= 2) return;
      placeMarker(idx, "player");
    } else if (mode === "online") {
      if (currentTurn !== "player") return;
      sendMsg({ type: "place", tower: idx });
    }
  };

  const handleNextRound = () => {
    if (mode === "ai") {
      startRound();
    } else {
      sendMsg({ type: "next_round" });
      setWaitingForOpponent(true);
    }
  };

  const handlePlayAgain = () => {
    if (mode === "ai") {
      startAiGame();
    } else {
      sendMsg({ type: "play_again" });
      setWaitingForOpponent(true);
    }
  };

  // ── Derived state ──

  const isAi = mode === "ai";
  const opponentLabel = isAi ? "AI" : "Opponent";

  const canPlayerAct =
    phase === "play" &&
    currentTurn === "player" &&
    (() => {
      if (mode === "ai") return countOwned("player", towers) < 2;
      // online: server validates, but we check locally for cursor hints
      const myMarkers = towers.filter(
        (t) => getOwner(t) === "player"
      ).length;
      return myMarkers < 2;
    })();

  const getMessage = () => {
    if (phase === "peek_ai_first") return "AI is peeking at a tower...";
    if (phase === "peek_player") {
      if (mode === "online") {
        if (peeked) return "Waiting for opponent to peek...";
        if (myPeekTurn && opponentPeeked)
          return "Opponent peeked — select a tower to peek (not theirs)";
        if (myPeekTurn) return "Your turn — select a tower to peek";
        return "Waiting for opponent to peek first...";
      }
      if (mode === "ai" && aiPeeksFirst)
        return "AI peeked — select a tower to peek (not theirs)";
      return "Select a tower to peek at its hidden score";
    }
    if (phase === "peek_ai") return "AI is peeking at a tower...";
    if (phase === "play") {
      if (currentTurn === "player") {
        const owned = mode === "ai"
          ? countOwned("player", towers)
          : towers.filter((t) => getOwner(t) === "player").length;
        return owned >= 2 ? "Waiting — you own 2 towers" : "Your turn — claim a tower";
      }
      return isAi ? "AI is thinking..." : "Opponent's turn...";
    }
    if (phase === "round_end") {
      if (roundWinner === "player") return "You won this round!";
      if (roundWinner === "opponent") return `${opponentLabel} won this round`;
      return "Round tied — no point awarded";
    }
    if (phase === "game_over") {
      return playerPts >= 3 ? "You win the game!" : `${opponentLabel} wins the game`;
    }
    return "";
  };

  const bothTwosWin =
    revealAll &&
    roundWinner &&
    roundWinner !== "tie" &&
    (() => {
      const winnerKey = roundWinner === "player" ? "player" : "opponent";
      const winTowers = towers.filter((t) => getOwner(t) === winnerKey);
      return (
        winTowers.length === 2 && winTowers[0].score === 2 && winTowers[1].score === 2
      );
    })();

  // ── Render: Main Menu ──

  if (phase === "menu" || (mode === null && phase !== "lobby")) {
    return (
      <div
        style={{ fontFamily: "'Newsreader', Georgia, serif" }}
        className="min-h-screen flex flex-col items-center justify-center p-6 bg-stone-50 text-stone-800"
      >
        <h1 className="text-5xl font-light tracking-tight mb-2">Tower of Doubt</h1>
        <p
          style={{ fontFamily: "'DM Sans', sans-serif" }}
          className="text-stone-500 text-sm mb-10 max-w-xs text-center leading-relaxed"
        >
          Deduce, bluff, and claim the highest-value towers before your opponent.
        </p>

        <div className="flex flex-col gap-3 mb-4">
          <button
            onClick={startAiGame}
            style={{ fontFamily: "'DM Sans', sans-serif" }}
            className="px-8 py-3 bg-stone-800 text-stone-50 text-sm font-medium rounded-lg hover:bg-stone-700 transition-colors"
          >
            Play vs AI
          </button>
          <button
            onClick={startOnline}
            style={{ fontFamily: "'DM Sans', sans-serif" }}
            className="px-8 py-3 bg-violet-700 text-white text-sm font-medium rounded-lg hover:bg-violet-600 transition-colors"
          >
            Play Online
          </button>
        </div>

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
            <p>
              Six towers are placed between you and your opponent. Each tower has a hidden
              score (0-4), but you can only see the diamonds on <em>your</em> side.
            </p>
            <p>
              Before play begins, you each peek at one tower's true score. Then you take
              turns placing markers to claim towers — two each.
            </p>
            <p>
              <strong>Win the round</strong> by having the higher total score across your
              two towers. Or collect <em>both</em> 2-point towers for an automatic win.
            </p>
            <p>First to 3 round wins takes the game.</p>
          </div>
        )}
      </div>
    );
  }

  // ── Render: Online Lobby ──

  if (phase === "lobby") {
    return (
      <div
        style={{ fontFamily: "'DM Sans', sans-serif" }}
        className="min-h-screen flex flex-col items-center justify-center p-6 bg-stone-50 text-stone-800"
      >
        <h1
          style={{ fontFamily: "'Newsreader', Georgia, serif" }}
          className="text-3xl font-light tracking-tight mb-8"
        >
          Online Play
        </h1>

        {wsError && (
          <div className="mb-4 px-4 py-2 bg-red-50 text-red-700 text-sm rounded-lg border border-red-200">
            {wsError}
          </div>
        )}

        {lobbyState === "idle" && (
          <div className="flex flex-col gap-3 items-center">
            <button
              onClick={handleCreateRoom}
              className="px-8 py-3 bg-violet-700 text-white text-sm font-medium rounded-lg hover:bg-violet-600 transition-colors w-64"
            >
              Create Room
            </button>
            <div className="text-xs text-stone-400 my-2">or</div>
            <button
              onClick={() => setLobbyState("join_input")}
              className="px-8 py-3 bg-stone-800 text-stone-50 text-sm font-medium rounded-lg hover:bg-stone-700 transition-colors w-64"
            >
              Join Room
            </button>
            <button
              onClick={backToMenu}
              className="mt-4 text-sm text-stone-400 hover:text-stone-600 transition-colors underline underline-offset-4"
            >
              Back
            </button>
          </div>
        )}

        {lobbyState === "waiting" && (
          <div className="flex flex-col items-center gap-4">
            <p className="text-sm text-stone-500">Share this code with your opponent:</p>
            <div className="text-4xl font-mono font-bold tracking-[0.3em] text-violet-700 bg-white px-6 py-3 rounded-xl border-2 border-violet-200 select-all">
              {roomCode}
            </div>
            <p className="text-xs text-stone-400 animate-pulse">
              Waiting for opponent to join...
            </p>
            <button
              onClick={backToMenu}
              className="mt-4 text-sm text-stone-400 hover:text-stone-600 transition-colors underline underline-offset-4"
            >
              Cancel
            </button>
          </div>
        )}

        {lobbyState === "join_input" && (
          <div className="flex flex-col items-center gap-4">
            <p className="text-sm text-stone-500">Enter the room code:</p>
            <input
              type="tel"
              inputMode="numeric"
              pattern="[0-9]*"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
              onKeyDown={(e) => e.key === "Enter" && handleJoinRoom()}
              placeholder="0000"
              className="text-3xl font-mono font-bold tracking-[0.3em] text-center text-stone-800 bg-white px-6 py-3 rounded-xl border-2 border-stone-200 focus:border-violet-400 focus:outline-none w-48"
              maxLength={4}
              autoFocus
            />
            <button
              onClick={handleJoinRoom}
              disabled={joinInput.length < 4}
              className="px-8 py-3 bg-violet-700 text-white text-sm font-medium rounded-lg hover:bg-violet-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Join
            </button>
            <button
              onClick={() => setLobbyState("idle")}
              className="text-sm text-stone-400 hover:text-stone-600 transition-colors underline underline-offset-4"
            >
              Back
            </button>
          </div>
        )}
      </div>
    );
  }

  // ── Render: Game Board (shared between AI and online) ──

  // Get diamond whites for a tower. In AI mode, use playerWhites. In online mode, use whites.
  const getWhites = (t) => (mode === "online" ? t.whites : t.playerWhites);

  // Get score for display (online towers have score=null when hidden)
  const getScore = (t, idx) => {
    if (mode === "online") return t.score; // null if hidden, number if revealed/peeked
    return revealAll || playerPeek === idx ? t.score : null;
  };

  // Determine if a tower is clickable
  const isClickable = (t, idx) => {
    if (phase === "peek_player") {
      if (mode === "online") return myPeekTurn && !peeked && opponentPeek !== idx;
      if (mode === "ai") return opponentPeek !== idx; // can't peek AI's tower
      return true;
    }
    return canPlayerAct && !isLocked(t);
  };

  // Normalize marker labels: in online mode markers are already "player"/"opponent".
  // In AI mode, markers are "player"/"ai" — we map "ai" to "opponent" for consistent rendering.
  const normalizeMarker = (m) => (m === "ai" ? "opponent" : m);

  // Check if a tower's peek badge should show
  const isPlayerPeeked = (idx) => playerPeek === idx;
  const isOpponentPeeked = (idx) => {
    if (mode === "ai") {
      // Show AI's peek badge during peek_player (if AI peeked first) and during play
      return opponentPeek === idx && phase !== "peek_ai" && phase !== "peek_ai_first";
    }
    // Online: show as soon as we know
    return opponentPeek === idx;
  };

  return (
    <div
      style={{ fontFamily: "'DM Sans', sans-serif" }}
      className="min-h-screen flex flex-col items-center bg-stone-50 text-stone-800 p-4 pt-6"
    >
      {/* Header */}
      <div className="w-full max-w-md flex items-center justify-between mb-1">
        <h1
          style={{ fontFamily: "'Newsreader', Georgia, serif" }}
          className="text-xl font-light tracking-tight"
        >
          Tower of Doubt
        </h1>
        <div className="flex items-center gap-3">
          {mode === "online" && roomCode && (
            <span className="text-xs font-mono text-violet-500 bg-violet-50 px-2 py-0.5 rounded">
              {roomCode}
            </span>
          )}
          <span className="text-xs text-stone-400">Round {roundNum}</span>
        </div>
      </div>

      {/* Score bar */}
      <div className="w-full max-w-md flex items-center justify-between mb-5 px-1">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-violet-700 uppercase tracking-wider">
            You
          </span>
          <div className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <Chip key={i} filled={i < playerPts} />
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <Chip key={i} filled={i < opponentPts} />
            ))}
          </div>
          <span className="text-xs font-medium text-stone-500 uppercase tracking-wider">
            {opponentLabel}
          </span>
        </div>
      </div>

      {/* Message */}
      <div
        className={`mb-5 text-sm font-medium text-center transition-colors duration-300 ${
          phase === "round_end" || phase === "game_over"
            ? roundWinner === "player" || playerPts >= 3
              ? "text-violet-700"
              : roundWinner === "opponent" || opponentPts >= 3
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
          const normalizedOwner = owner ? normalizeMarker(owner) : null;
          const locked = isLocked(t);
          const clickable = isClickable(t, i);
          const score = getScore(t, i);
          const whites = getWhites(t);
          const playerPeekedHere = isPlayerPeeked(i);
          const opponentPeekedHere = isOpponentPeeked(i);

          return (
            <div
              key={i}
              onClick={() => handleTowerClick(i)}
              className={`flex flex-col items-center ${
                clickable ? "cursor-pointer" : ""
              }`}
            >
              {/* Tower body */}
              <div
                className={`relative w-14 rounded-lg border-2 flex flex-col items-center justify-center gap-2 py-4 transition-all duration-300 ${
                  revealAll && normalizedOwner === "player"
                    ? "border-violet-400 bg-violet-950"
                    : revealAll && normalizedOwner === "opponent"
                    ? "border-stone-500 bg-stone-800"
                    : normalizedOwner === "player"
                    ? "border-violet-400 bg-stone-900"
                    : normalizedOwner === "opponent"
                    ? "border-stone-500 bg-stone-900"
                    : clickable
                    ? "border-stone-700 bg-stone-900 hover:border-stone-500 hover:shadow-md hover:shadow-stone-400/10"
                    : "border-stone-700 bg-stone-900"
                } ${locked ? "opacity-90" : ""}`}
              >
                {/* Diamonds or score */}
                {revealAll ? (
                  <span
                    style={{ fontFamily: "'Newsreader', Georgia, serif" }}
                    className="text-2xl font-light text-stone-200"
                  >
                    {score ?? "?"}
                  </span>
                ) : (
                  <>
                    <Diamond white={whites >= 1} />
                    <Diamond white={whites >= 2} />
                  </>
                )}

                {/* Peek badges */}
                {playerPeekedHere && !revealAll && score !== null && (
                  <div className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-violet-600 text-white text-xs flex items-center justify-center font-medium shadow-sm">
                    {score}
                  </div>
                )}
                {opponentPeekedHere && (
                  <div className="absolute -top-2.5 -left-2.5 w-5 h-5 rounded-full bg-stone-400 text-white text-xs flex items-center justify-center shadow-sm">
                    ?
                  </div>
                )}
              </div>

              {/* Markers */}
              <div className="flex flex-col items-center gap-0.5 mt-1.5 h-8">
                {t.markers.map((m, mi) => {
                  const nm = normalizeMarker(m);
                  return (
                    <div
                      key={mi}
                      className={`w-3.5 h-3.5 rounded-full border-2 ${
                        nm === "player"
                          ? "bg-violet-500 border-violet-600"
                          : "bg-stone-400 border-stone-500"
                      } ${
                        mi === t.markers.length - 1
                          ? "ring-2 ring-offset-1 " +
                            (nm === "player" ? "ring-violet-200" : "ring-stone-200")
                          : ""
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Tower score reference */}
      <div className="flex items-center gap-1.5 text-xs text-stone-400 mb-5">
        <span>Possible scores:</span>
        {[0, 1, 2, 2, 3, 4].map((s, i) => (
          <span
            key={i}
            className="w-5 h-5 rounded bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-500 font-medium"
          >
            {s}
          </span>
        ))}
      </div>

      {/* Round end actions */}
      {phase === "round_end" && (
        <div className="flex flex-col items-center gap-3">
          <div className="text-xs text-stone-400">
            {towers
              .filter((t) => getOwner(t) === "player")
              .map((t) => t.score)
              .join(" + ")}{" "}
            ={" "}
            {towers
              .filter((t) => getOwner(t) === "player")
              .reduce((a, t) => a + t.score, 0)}{" "}
            (you)
            {" · "}
            {towers
              .filter((t) => normalizeMarker(getOwner(t)) === "opponent")
              .map((t) => t.score)
              .join(" + ")}{" "}
            ={" "}
            {towers
              .filter((t) => normalizeMarker(getOwner(t)) === "opponent")
              .reduce((a, t) => a + t.score, 0)}{" "}
            ({opponentLabel.toLowerCase()})
          </div>
          {waitingForOpponent ? (
            <p className="text-sm text-stone-400 animate-pulse">
              Waiting for opponent...
            </p>
          ) : (
            <button
              onClick={handleNextRound}
              className="px-6 py-2.5 bg-stone-800 text-stone-50 text-sm font-medium rounded-lg hover:bg-stone-700 transition-colors"
            >
              Next Round
            </button>
          )}
        </div>
      )}

      {/* Game over actions */}
      {phase === "game_over" && (
        <div className="flex flex-col items-center gap-3">
          {waitingForOpponent ? (
            <p className="text-sm text-stone-400 animate-pulse">
              Waiting for opponent...
            </p>
          ) : (
            <button
              onClick={handlePlayAgain}
              className="px-6 py-2.5 bg-stone-800 text-stone-50 text-sm font-medium rounded-lg hover:bg-stone-700 transition-colors"
            >
              Play Again
            </button>
          )}
          <button
            onClick={backToMenu}
            className="text-sm text-stone-400 hover:text-stone-600 transition-colors underline underline-offset-4"
          >
            Back to menu
          </button>
        </div>
      )}
    </div>
  );
}
