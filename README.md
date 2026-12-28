# Elixer

An Old School RuneScape bot for Windows 10/11: a launcher with a library of
scripts for most skills. Pick a script, pick your RuneLite window, press Run.

- **Sends nothing about you.** No sign-up, no database, no tracking. Your
  logins, settings and stats stay on your own PC; everything else is in this
  public repo. Otherwise it only downloads public data, such as updates from
  GitHub and Grand Exchange prices from the OSRS Wiki. Two optional extras do
  send data, and only once you set them up yourself: AI chat replies (to
  Anthropic, with your own API key) and Discord notifications (to your own
  webhook).
- **Updates by itself.** New and fixed scripts arrive on their own, but never
  while a script is running. A new launcher version waits for your click on
  Update.

<p>
  <img src="launcher/static/skills/Attack.png" alt="" width="16"/>
  <img src="launcher/static/skills/Mining.png" alt="" width="16"/>
  <img src="launcher/static/skills/Fishing.png" alt="" width="16"/>
  <img src="launcher/static/skills/Magic.png" alt="" width="16"/>
  <img src="launcher/static/skills/Thieving.png" alt="" width="16"/>
  <img src="launcher/static/skills/Woodcutting.png" alt="" width="16"/>
</p>

## Download

**[Download elixer-osrs-bot-all-in-one.zip](https://github.com/Bakon/elixer-osrs-bot/releases/latest/download/elixer-osrs-bot-all-in-one.zip)**
(latest version). That one zip is everything: the launcher, the bot and all
scripts. The only other thing you need is RuneLite.

The [Releases page](https://github.com/Bakon/elixer-osrs-bot/releases/latest)
has the same zip, plus two files you can ignore:

- `elixer-launcher.exe`: just the launcher, without the scripts. The Update
  button uses it to update your launcher, so you never need it yourself.
- "Source code": GitHub adds that to every release automatically.

## Setup (one time)

### 1. Unzip

Extract the whole zip to a fixed place, for example your Desktop. Keep
`Elixer Launcher.exe` next to the `runtime` folder; never move it out.

### 2. Load the Bare profile in RuneLite

The bot reads the screen, so RuneLite plugins and overlays can confuse it.
Don't just make a new profile: RuneLite switches a lot of plugins on in a new
one (fishing spot and agility course highlights, for example). The zip has the
profile the scripts are made on, with those plugins off.

1. Open RuneLite like you normally do (Jagex Launcher → RuneLite).
2. Click the wrench icon (Configuration) on the right, then the **Profiles**
   tab at the top.
3. Click **Import profile** and pick `Bare profile.properties` from the
   folder you unzipped.
4. Rename the profile it adds to `Bare` and double-click it to make it active
   (an orange line means active).
5. Close the RuneLite sidebar (the arrow on the right edge), so only the game
   is visible. Never open it while a script is running.

Don't switch on more plugins, unless a script's description says it needs one.

### 3. Game layout

Log in, then in the game: Settings tab (wrench) → Display (monitor icon) →
**Game client layout: Fixed - Classic layout**.

## Running a script

1. Double-click `Elixer Launcher.exe`. If Windows says "Windows protected your
   PC": click **More info** → **Run anyway**.
2. Bottom right: choose your RuneLite client (press refresh if the list is
   empty).
3. Pick a script on the left, read its description (the items and location it
   needs) and press **Run**.
4. A settings window opens. The first time only, in the **Account Manager**
   tab:
   - Username: your character name.
   - Password: anything, for example `x`. A Jagex account doesn't use it, but
     it can't be empty.
   - Bank PIN: only if you have one.
   - Click **Add Account**. Every script uses it from now on.
5. Press **Start**. To stop, press **Stop** in the launcher: the script lets go
   of any held keys and mouse buttons and gives you your mouse and keyboard
   back in RuneLite.

## Updating

Scripts update by themselves. The launcher checks shortly after it starts and
then every hour, and puts new scripts in place only while no script is
running (otherwise as soon as your last one stops). A message at the bottom
right shows what changed.

A new launcher version gives the **Update** button at the bottom left a dot;
hover it to see the version. Stop your scripts, then click it: the launcher
updates and restarts. Updates only download what changed and never touch your
account or settings.

## If something goes wrong

- **"No scripts found"**: the zip isn't fully extracted, or you opened the exe
  from inside the zip. Extract everything first.
- **Mouse does nothing, or the script can't find the client**: your antivirus
  may have removed a file. Add the folder as an exception in Windows Security,
  then extract the zip again.
- **The script misclicks or reads the screen wrong**: you're not on the `Bare`
  profile, switched plugins on there, the sidebar is open, or the layout isn't
  "Fixed - Classic".
- **RuneLite ignores your mouse after a script stopped, or keeps holding shift
  or turning the camera**: pick that client and run **Release Client**.
- Every run is logged in `runtime\Logs`. When asking for help, send the log of
  the script that failed.

Botting is against the OSRS rules. Use accounts you can afford to lose.

---

## For developers

The launcher is a Tauri 2 app (Rust + React 19). It runs the scripts on the
[Simba](https://github.com/Villavu/Simba) colour-bot engine, which is
committed in `runtime/` together with its libraries.

```
elixer-osrs-bot/
├── docs/                        # audits, roadmap, the Bare RuneLite profile
├── launcher/                    # desktop app: Tauri 2 + React 19 (Vite)
│   ├── src/                     # React frontend
│   └── src-tauri/               # Rust backend (Simba runner, updater)
├── runtime/                     # Simba 1400 + everything it needs
│   ├── Scripts/                 # every .simba script, flat
│   └── Includes/                # WaspLib, SRL-T, WaspQuests (vendored)
└── tools/package-release.sh     # builds the all-in-one release zip
```

The capitalized `Scripts/`, `Includes/`, `Configs/` and `Data/` folders are
Simba's own convention, so they keep their names. Per-user state (settings in
`runtime/Configs/`, `credentials.simba`, logs) is gitignored. The launcher
finds `runtime/` by walking up from its own exe, so there are no hardcoded
paths.

### Building the launcher

Needs Node 24, pnpm and a Rust GNU toolchain (no MSVC; see
`launcher/src-tauri/.cargo/config.toml`).

```sh
cd launcher
pnpm install
pnpm tauri build --no-bundle
```

Always build through the Tauri CLI: a plain `cargo build --release` gives an
exe that looks for a dev server on `localhost:1420` instead of the built-in
frontend. Every build raises the patch version by itself
(`launcher/scripts/bump-version.mjs`), so don't raise it by hand.

For development with hot reload: `pnpm tauri dev`.

### Releasing

1. Build the launcher, then commit and push the raised version in
   `launcher/package.json`.
2. `tools/package-release.sh <output-dir> <launcher-exe>` builds
   `elixer-osrs-bot-all-in-one.zip` from the pushed commit.
3. Create a GitHub release `vX.Y.Z` (the version from step 1) with the zip and
   the exe, named exactly `elixer-launcher.exe`.

Scripts and libraries reach everyone by themselves (within the hour, once no
script runs) as soon as they're pushed to `main`. Changes to the launcher
itself only reach people through a new release.

## Credits & licensing

Built on the work of the WaspScripts community. See
[runtime/README.md](runtime/README.md) for the licenses (Simba, SRL-T and
WaspLib are GPL-3.0) and the licensing status of the preserved scripts. The
launcher is a heavily stripped offline fork of
[wasp-launcher](https://github.com/WaspScripts/wasp-launcher) (GPL-3.0).

Personal use only. Botting violates the OSRS terms of service; use it at your
own risk, on accounts you can afford to lose.
