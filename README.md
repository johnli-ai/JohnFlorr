# JohnFlorr

A cute, lightweight, florr.io-inspired multiplayer petal survival game built with Node.js, TypeScript, and Vite.

This is a fan-made learning project. It is not affiliated with or endorsed by the original florr.io team.

## Features

- Real-time petal combat and independent floating petal visuals
- Square petal drop cards with rarity, source, and probability information
- Backpack, drag-and-drop petal slots, and equip/swap interactions
- Named loadout and talent schemes with UID-aware matching
- Physical, electric, and poison damage tags with gentle body-type modifiers
- Training targets for checking damage numbers and resistance feedback
- Maze-like city map with large walls, blocks, alleys, and connected routes
- Account, guild, chat, feedback, and persistent server-side saves

## Quick start

Requirements: Node.js 18+ and npm.

Start the game server:

```bash
node server/server.js
```

In another terminal, install frontend dependencies and start Vite:

```bash
cd game
npm install
npm run dev
```

Open the local Vite address printed in the terminal.

For a production build:

```bash
cd game
npm install
npm run build
```

The built frontend is written to `game/dist/`.

## Admin configuration

The public source does not contain a default administrator password. To enable an admin account, set environment variables before starting the server:

```bash
# Windows PowerShell
$env:ADMIN_USER="your-admin-name"
$env:ADMIN_PASS="use-a-strong-password"
node server/server.js
```

```bash
# macOS / Linux
ADMIN_USER=your-admin-name ADMIN_PASS=use-a-strong-password node server/server.js
```

## Data and secrets

Runtime account, guild, feedback, and redemption data are stored under `server/data/`. These JSON files are ignored by Git and should never be committed.

Do not commit:

- `server/data/accounts.json`
- `server/data/guilds.json`
- `.env` files containing passwords, tokens, or API keys
- local screenshots, browser profiles, QA reports, or build outputs

## Development checks

```bash
cd game
npm run check
npm run build
```

The server syntax can be checked with:

```bash
node --check server/server.js
```

## Release notes

See [发布说明-2027-01-01.md](./发布说明-2027-01-01.md) for the current candidate changes and known manual verification items.
