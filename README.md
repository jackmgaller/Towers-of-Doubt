# Towers of Doubt

A deduction and bluffing card game where two players compete to claim the highest-value towers. Play against AI or online against a friend.

**[Play it here](https://towers.tuesday-life.com)**

## Rules

Six towers are placed between the two players. Each tower has a hidden score drawn from the set **{0, 1, 2, 2, 3, 4}**. You can see the diamonds on your side of each tower, giving you partial information — but not the full picture.

**Peek phase** — Each player secretly peeks at one tower to learn its exact score.

**Play phase** — Players take turns placing markers to claim towers, two each. You can place on an unclaimed tower or on top of an opponent's single marker to steal it. A tower with two markers is locked.

**Scoring** — Once both players own two towers, all scores are revealed:
- Highest total score wins the round
- Owning **both** 2-point towers is an automatic win
- Tiebreaker: the player whose lowest tower scores higher wins

The round loser goes first next round. First to **3 round wins** takes the game.

## Stack

- **Frontend:** React 19, Vite, Tailwind CSS 4
- **Backend:** Deno, WebSocket-based multiplayer with in-memory room state

## Development

```bash
npm install
npm run dev
```
