// towers.ts — Multiplayer Towers of Doubt WebSocket handler
// In-memory rooms, server-authoritative game state, no auth required.

const SCORES = [0, 1, 2, 2, 3, 4];

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < 4; i++) code += Math.floor(Math.random() * 10);
  return code;
}

// ── Types ──

interface Tower {
  id: number;
  score: number;
  p1Whites: number;
  p2Whites: number;
  markers: Role[];
}

type Role = "p1" | "p2";

interface Room {
  code: string;
  p1: WebSocket | null;
  p2: WebSocket | null;
  towers: Tower[];
  phase: "waiting" | "peek" | "play" | "round_end" | "game_over";
  p1Peek: number | null;
  p2Peek: number | null;
  peekTurn: Role; // whose turn to peek
  currentTurn: Role;
  p1Pts: number;
  p2Pts: number;
  firstPlayer: Role;
  roundNum: number;
  ready: Set<Role>;
}

// ── Room storage ──

const rooms = new Map<string, Room>();

// Clean up stale rooms every 10 minutes (rooms with no players for >5 min)
setInterval(() => {
  for (const [code, room] of rooms) {
    if (!room.p1 && !room.p2) rooms.delete(code);
  }
}, 10 * 60 * 1000);

// ── Game logic ──

function generateTowers(): Tower[] {
  // The two 2-point towers get distinct splits:
  // one is "opposite" (1,1) and one is "adjacent" (2,0 or 0,2)
  let firstTwo = true;
  return shuffle(SCORES).map((score, i) => {
    let p1w: number;
    if (score === 2) {
      if (firstTwo) {
        p1w = 1; // opposite: (1,1)
        firstTwo = false;
      } else {
        p1w = Math.random() < 0.5 ? 0 : 2; // adjacent: all on one side
      }
    } else {
      const minP = Math.max(0, score - 2);
      const maxP = Math.min(2, score);
      p1w = minP + Math.floor(Math.random() * (maxP - minP + 1));
    }
    return { id: i, score, p1Whites: p1w, p2Whites: score - p1w, markers: [] };
  });
}

function getOwner(t: Tower): Role | null {
  return t.markers.length === 0 ? null : t.markers[t.markers.length - 1];
}

function isLocked(t: Tower): boolean {
  return t.markers.length >= 2;
}

function countOwned(who: Role, towers: Tower[]): number {
  return towers.filter((t) => getOwner(t) === who).length;
}

function determineWinner(towers: Tower[]): Role | "tie" {
  const p1Towers = towers.filter((t) => getOwner(t) === "p1");
  const p2Towers = towers.filter((t) => getOwner(t) === "p2");
  const p1S = p1Towers.map((t) => t.score).sort((a, b) => b - a);
  const p2S = p2Towers.map((t) => t.score).sort((a, b) => b - a);

  // Both 2-point towers = auto-win
  if (p1S.length === 2 && p1S[0] === 2 && p1S[1] === 2) return "p1";
  if (p2S.length === 2 && p2S[0] === 2 && p2S[1] === 2) return "p2";

  const p1Total = p1S.reduce((a, b) => a + b, 0);
  const p2Total = p2S.reduce((a, b) => a + b, 0);
  if (p1Total !== p2Total) return p1Total > p2Total ? "p1" : "p2";

  // Tiebreaker: highest lowest-value tower
  const p1Low = p1S[p1S.length - 1] ?? 0;
  const p2Low = p2S[p2S.length - 1] ?? 0;
  if (p1Low !== p2Low) return p1Low > p2Low ? "p1" : "p2";

  return "tie";
}

// ── Messaging helpers ──

function send(ws: WebSocket | null, msg: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function getSocket(room: Room, role: Role): WebSocket | null {
  return role === "p1" ? room.p1 : room.p2;
}

function otherRole(r: Role): Role {
  return r === "p1" ? "p2" : "p1";
}

/** Build the tower array visible to a specific player. Hides scores unless peeked or revealed. */
function towersForPlayer(
  towers: Tower[],
  role: Role,
  peekIdx: number | null,
  reveal: boolean,
): unknown[] {
  return towers.map((t, i) => ({
    id: t.id,
    whites: role === "p1" ? t.p1Whites : t.p2Whites,
    markers: t.markers,
    score: reveal || i === peekIdx ? t.score : null,
    peeked: i === peekIdx,
  }));
}

// ── Round lifecycle ──

function startRound(room: Room) {
  room.towers = generateTowers();
  room.p1Peek = null;
  room.p2Peek = null;
  room.roundNum++;
  room.phase = "peek";
  room.currentTurn = room.firstPlayer;
  room.ready = new Set();

  // Peek order: round 1 = random, later rounds = winner peeks first (loser gets 2nd-peek advantage)
  if (room.roundNum === 1) {
    room.peekTurn = Math.random() < 0.5 ? "p1" : "p2";
  } else {
    // firstPlayer is set to the previous round's winner
    room.peekTurn = room.firstPlayer;
  }

  for (const role of ["p1", "p2"] as Role[]) {
    send(getSocket(room, role), {
      type: "round_start",
      roundNum: room.roundNum,
      towers: towersForPlayer(room.towers, role, null, false),
      p1Pts: room.p1Pts,
      p2Pts: room.p2Pts,
      phase: "peek",
      peekTurn: room.peekTurn,
    });
  }
}

function checkPeeksDone(room: Room) {
  if (room.p1Peek === null || room.p2Peek === null) return;

  room.phase = "play";

  for (const role of ["p1", "p2"] as Role[]) {
    const myPeek = role === "p1" ? room.p1Peek : room.p2Peek;
    const theirPeek = role === "p1" ? room.p2Peek : room.p1Peek;
    send(getSocket(room, role), {
      type: "peeks_done",
      towers: towersForPlayer(room.towers, role, myPeek, false),
      opponentPeek: theirPeek,
      currentTurn: room.currentTurn,
    });
  }
}

function handlePlace(room: Room, role: Role, towerIdx: number) {
  if (room.phase !== "play") return;
  if (room.currentTurn !== role) return;
  if (towerIdx < 0 || towerIdx >= 6) return;

  const tower = room.towers[towerIdx];
  if (isLocked(tower)) return;
  if (countOwned(role, room.towers) >= 2) return;

  tower.markers.push(role);

  const p1Own = countOwned("p1", room.towers);
  const p2Own = countOwned("p2", room.towers);

  if (p1Own >= 2 && p2Own >= 2) {
    // Round over
    const winner = determineWinner(room.towers);
    if (winner === "p1") {
      room.p1Pts++;
      room.firstPlayer = "p1";
    } else if (winner === "p2") {
      room.p2Pts++;
      room.firstPlayer = "p2";
    }

    const gameOver = room.p1Pts >= 3 || room.p2Pts >= 3;
    room.phase = gameOver ? "game_over" : "round_end";
    room.ready = new Set();

    for (const r of ["p1", "p2"] as Role[]) {
      const myPeek = r === "p1" ? room.p1Peek : room.p2Peek;
      send(getSocket(room, r), {
        type: gameOver ? "game_over" : "round_end",
        towers: towersForPlayer(room.towers, r, myPeek, true),
        winner,
        p1Pts: room.p1Pts,
        p2Pts: room.p2Pts,
      });
    }
  } else {
    // Determine next turn
    const other = otherRole(role);
    const otherOwn = other === "p1" ? p1Own : p2Own;
    room.currentTurn = otherOwn >= 2 ? role : other;

    for (const r of ["p1", "p2"] as Role[]) {
      const myPeek = r === "p1" ? room.p1Peek : room.p2Peek;
      send(getSocket(room, r), {
        type: "marker_placed",
        tower: towerIdx,
        by: role,
        towers: towersForPlayer(room.towers, r, myPeek, false),
        currentTurn: room.currentTurn,
      });
    }
  }
}

// ── WebSocket handler ──

export function handleTowersWebSocket(req: Request): Response {
  const { socket, response } = Deno.upgradeWebSocket(req);
  let room: Room | null = null;
  let role: Role | null = null;

  socket.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }

    switch (msg.type) {
      case "create": {
        let code: string;
        do {
          code = generateRoomCode();
        } while (rooms.has(code));

        room = {
          code,
          p1: socket,
          p2: null,
          towers: [],
          phase: "waiting",
          p1Peek: null,
          p2Peek: null,
          peekTurn: "p1",
          currentTurn: "p1",
          p1Pts: 0,
          p2Pts: 0,
          firstPlayer: "p1",
          roundNum: 0,
          ready: new Set(),
        };
        rooms.set(code, room);
        role = "p1";
        send(socket, { type: "created", room: code, role: "p1" });
        break;
      }

      case "join": {
        const code = msg.room as string;
        const target = rooms.get(code);
        if (!target || target.p2 || target.phase !== "waiting") {
          send(socket, { type: "error", message: "Room not found or full" });
          return;
        }
        target.p2 = socket;
        room = target;
        role = "p2";
        send(socket, { type: "joined", room: code, role: "p2" });
        send(target.p1!, { type: "opponent_joined" });
        startRound(room);
        break;
      }

      case "peek": {
        if (!room || room.phase !== "peek" || !role) return;
        if (room.peekTurn !== role) return; // not your turn to peek
        const idx = msg.tower as number;
        if (typeof idx !== "number" || idx < 0 || idx >= 6) return;

        // Can't peek same tower as opponent
        const theirPeek = role === "p1" ? room.p2Peek : room.p1Peek;
        if (theirPeek === idx) {
          send(socket, { type: "error", message: "Opponent already peeked that tower" });
          return;
        }

        const other = otherRole(role);
        if (role === "p1") room.p1Peek = idx;
        else room.p2Peek = idx;

        // Send peek result to the peeking player
        send(socket, {
          type: "peek_result",
          tower: idx,
          score: room.towers[idx].score,
          towers: towersForPlayer(room.towers, role, idx, false),
        });

        // Tell opponent which tower was peeked, and that it's now their turn
        send(getSocket(room, other), { type: "opponent_peeked", tower: idx });

        // If both have peeked, go to play. Otherwise, switch peek turn.
        if (room.p1Peek !== null && room.p2Peek !== null) {
          checkPeeksDone(room);
        } else {
          room.peekTurn = other;
          send(getSocket(room, other), { type: "peek_turn" });
        }
        break;
      }

      case "place": {
        if (!room || !role) return;
        handlePlace(room, role, msg.tower as number);
        break;
      }

      case "next_round": {
        if (!room || room.phase !== "round_end" || !role) return;
        room.ready.add(role);
        if (room.ready.size >= 2) {
          startRound(room);
        } else {
          send(socket, { type: "waiting_opponent" });
        }
        break;
      }

      case "play_again": {
        if (!room || room.phase !== "game_over" || !role) return;
        room.ready.add(role);
        if (room.ready.size >= 2) {
          room.p1Pts = 0;
          room.p2Pts = 0;
          room.roundNum = 0;
          room.firstPlayer = "p1";
          startRound(room);
        } else {
          send(socket, { type: "waiting_opponent" });
        }
        break;
      }
    }
  };

  socket.onclose = () => {
    if (!room) return;
    const other = role === "p1" ? room.p2 : room.p1;
    send(other, { type: "opponent_disconnected" });

    if (role === "p1") room.p1 = null;
    else room.p2 = null;

    if (!room.p1 && !room.p2) rooms.delete(room.code);
  };

  return response;
}
