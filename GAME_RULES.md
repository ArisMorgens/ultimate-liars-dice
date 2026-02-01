# Liar's Dice – Rules (Current Implementation)

## Overview
- Each player starts with 5 dice.
- Dice are rolled in secret each round.
- Players bid on the total number of dice showing a face value across all players.
- 6 is displayed as ★ and counts as **wild** for any bid.

## Phases
1. **Roll Phase**
   - Each player with at least one die must click **Roll** once.
   - After all active players roll, the game moves to bidding.

2. **Bidding Phase**
   - Players take turns placing higher bids or calling **Liar**.

## Bidding Rules
### Standard Bidding (no wild sequence)
- A bid must increase the quantity, or increase the face value with the same quantity.
- Two modes are supported:
  - **Standard**: increase quantity OR same quantity with higher face value.
  - **Increase Count Only**: only the quantity can increase.

### Wild (★) Bidding Sequence
When wild (★) is enabled, bids must follow a special sequence:

```
1, 1★, 2, 3, 2★, 4, 5, 3★, 6, 7, 4★, 8, 9, 5★, 10, 11, 6★, ...
```

Rule: **Each ★ bid is half of the next normal bid**.
- Example: `2★` comes before `4` because 2★ is half of 4.

## Wild Dice Counting
- ★ counts as **any value**, including 6.

## Calling Liar
When a player calls **Liar**:
- All dice are revealed.
- Compare the **actual** number of dice matching the bid (including ★).

### Loss Rules (Difference Rule)
- If the bid is **over** the actual count: the **bidder** loses dice equal to the difference.
- If the bid is **under** the actual count: the **challenger** loses dice equal to the difference.

### Exact Bid (Gatling Rule)
If the bid is **exactly correct**:
- **Gatling ON**: everyone except the bidder loses 1 die.
- **Gatling OFF**: the challenger loses 1 die.

## Turn Order
- First round order is **random**.
- After each round, the **next player in order** starts the next round.

## Win Condition
- Players lose dice as penalties.
- When a player reaches 0 dice, they are eliminated.
- Last player with dice wins.
