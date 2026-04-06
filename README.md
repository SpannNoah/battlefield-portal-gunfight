# Battlefield Portal - Cursed Gun Fight

A custom game mode for **Battlefield 6 Portal** built with the Portal Modding SDK (TypeScript).

## Game Rules

1. **Random loadouts** - all players spawn with the same randomized weapons, attachments, and gadgets each round
2. **No health regen** - 150 HP per player, no regeneration
3. **Elimination or timer** - eliminate the enemy team to win the round, or have the most health when time runs out
4. **Capture point tiebreaker** - in the last 10 seconds, a capture point activates; capturing it wins the round
5. **First to 5 rounds wins** (best of 10)

## Features

- **Round-based game loop** with intermission phases, combat countdowns, and automatic round resets
- **Random loadout system** - generates a new weapon + attachment + gadget loadout every two rounds, shared by all players
- **AI backfill** - bots fill empty team slots
- **Capture point system** - state machine handling idle, capturing, and contested states with VFX and world icons
- **Custom UI** - HUD showing round timer, team scores, team health, loadout preview, lobby screen, and in-game messages
- **Player management** - handles join/leave, deploy/undeploy, late joiners (spectator mode mid-round), and cleanup

## Files

- `Gunfight.ts` - The complete game mode source code
- `strings.json` - Localization string table used by the UI

## Tech

Written in TypeScript using the Battlefield Portal Modding SDK. The SDK exposes a `mod` API for controlling game state, spawning objects, managing players, and rendering UI widgets.
