# Elixer Scripts audit: making the 54 scripts uniform

**Scope:** runtime/Scripts (54), runtime/Includes (vendored and patched WaspLib + SRL-T, plus the Elixer layer), the launcher (launcher/src-tauri/src, launcher/src), runtime/script-library.json and runtime/Logs.
- This was a read-only audit.
- IDs are stable, so you can say "do C4-02".
- X-01 and X-02 were added in the final review from direct code checks. They are not in the verified input lists. D9-D18 are decisions added in the same review.
- "4 utilities" means the 3 that the launcher hides (credentials-helper, object-creator, settings-searcher) plus hcim-helper-v2, which the launcher lists as a bot. So the launcher shows 51 bots, and this report counts 50.

## 1. TL;DR

- **Two families plus strays.**
  - 30 of 54 scripts are in the TBaseScript family: 21 bank, 6 walker, 3 base.
  - 18 are custom-record. fishing is mixed, varlamore-hunter is procedural, and 4 are utilities (3 hidden in the launcher, plus hcim-helper-v2, which the launcher lists as a bot).
  - The 19 bots outside TBaseScript each build their own stop, max time, watchdog, report and logging. So "Stop after" means different things from script to script (L3-14).
- **Settings.** 17 of 54 scripts forget the user's choices (L3-16), and 30 still keep user options in code. The 34 that do save use 8+ file-name styles across JSON and INI, including a shared legacy INI used by 8 scripts (C4-33, C4-38, L4-01).
- **Antiban fit.**
  - Only kebbit-hunter uses the posture for active click methods.
  - 21 click-intensive scripts run the idle-leaning default engine: off-client parks of 1.5-12 s and wanders of 60-180 s. The logs show it (C2-03, C2-04, L5-01).
  - In the shared layer, LeaveClient ignores the park setting (L3-02), and fatigue resets every script's mouse speed each cycle (L3-01).
- **Output comes in many dialects.**
  - 8 logging styles, 9 report variants and 6 ways of ending a run.
  - 30 scripts log under the fallback name '[Bot]' (C2-15), and many runs end with no stop reason (L5-12).
  - One logger, one Finish(reason) and one report layout fix all of this (C2-16, C2-17, C2-19).
- **Banking.**
  - Only 13 of 54 use the v2 bank opener.
  - 6 search only the visible bank tab, which lets varlamore-hunter delete farm patches (C3-04).
  - 6 ignore running out of supplies (C3-05). 3 never start their bank timeouts, so they click the bank forever (C3-03).
- **37 verified script bugs (§5).** Two scripts may not compile at all: wintertodt (C4-16) and collector (C4-17, a missing comma at collector.simba:1137-1138). Both are plausible but unverified, so compile them first (§7 step 1). The worst bugs:
  - hcim-helper-v2 fires a real emergency teleport during its start-up key test (C4-11). It also pairs RemoteInput even when remote_input is off (C4-12).
  - pickpocketer on Men always runs "until death" while the GUI says that option is off (C4-13).
  - fossil-island-chopper crashes with a stack overflow instead of showing its stop message on 8 of its stop paths, including running out of digsite pendants (C4-02).
  - ammo-fletcher does not stop when its materials run out (only at Max time) and never logs out (C4-01).
- **Hygiene.**
  - Former-developer names reach the user from 3 scripts (fishing, mahogany-homes, settings-searcher), from 2 shared modules (birdhouserunner.simba:1087, walkerobjects.simba:802, 1568) and from the launcher's Tools panel.
  - bone-shards shows a legacy product name, and 7 more scripts have leftover bylines or comments.
  - Wasp branding appears in 3 scripts and in the settings tab of 50 GUIs (C2-02, C4-18, C4-19, C4-20, L2-01).
  - All of these are text-only fixes.
- **Offline-first gaps.**
  - 30 scripts fetch wiki prices at run time with no cache: 22 directly, 3 through the alch/loot handlers and 5 through consumables.simba:151.
  - 3 scripts, plus 8 that use the farm handlers, can download maps by URL. The farm handler's map comes from a third-party account (farmrunnerupdate.simba:3549) (C2-26/C3-06, C3-07).
- **Launcher data safety.**
  - If the catalog fails to load, one edit wipes 52 overrides and 23 verdicts, and the updater ships the wiped file (L2-02).
  - After a Restart, the next Run can go to a different account's client (L1-01).
  - "Clear Configs" wipes all settings without asking (L1-03).
- **Little run evidence.**
  - 27 of 54 scripts have no log at all, only 17 have a log of real work, and 31 have no verdict.
  - The most common fatal error is a 15 s mouse-move timeout: 16 of 32 fatal screenshots since July (L5-03).

## 2. The script standard

**What it is built from:**
- The WaspLib bank template (runtime/Includes/WaspLib/templates/bank_script.simba:31-173). It is still v1; replacing it is C3-16.
- TBaseScript (basescript.simba:232-383):
  - Init sets up the log, limits, WL.Activity (260 s, :281), HUD, login and Antiban.Setup.
  - DoAntiban (:330-347) applies the toggles, pauses the timer and logs back in.
  - ShouldStop (:366-383) enforces max actions and max time. BuildTextReport is at :123-148.
- TScriptForm: Setup (scriptform.simba:2125), StartScript (:2110-2114, which only closes the form) and Run (:2198-2209, which applies remote_input).
- The Elixer hooks in antibanextra.simba:
  - ElixerPickMode and ElixerLeaveClient can be overridden.
  - ElixerWaitWindow is at :491-516.
  - The DoAntiban override is at :724-830, with the chat poll at :758.

**Best existing references.** Copy the pattern, not the tags, the wasp-* config name or the bank_map key.

| Script | What to copy | Where | Caveat |
|---|---|---|---|
| glassblower | v2 bank selector + TConfigJSON save/load | glassblower.simba:347, 355, 366, 378 | writes 'wasp-glassblower' (:366); the bank_map collision hits it (C3-01/L3-10) |
| kebbit-hunter | active-method posture; cleanest typed GUI + TConfigJSON | kebbit-hunter.simba:391-412 | carries `// osrs-bot:` tags (:6, 371, 380, 388, 602); writes 'wasp-kebbit-hunter' (:945) |
| blast-furnace | report extended through an override | blast-furnace.simba:1043-1051 | — |
| wintertodt, alcher | watchdog check in GetState | wintertodt.simba:845, alcher.simba:112 | use wintertodt only after the C4-16 compile check |
| run-manager | its own display name | run-manager.simba:443 | copy the mechanism only: the value is the internal name 'RunManager' |
| charter-superglass, cooking | ElixerWaitWindow for product waits | charter-superglass:315, cooking:317, 319 | — |
| chompy, mining, run-manager, woodcutter | the only proper doc blocks | — | — |

```pascal
{$DEFINE SCRIPT_ID := '<uuid>'}          // 1 HEADER: line 1; opaque, never changes (favourites key on it)
{$DEFINE SCRIPT_REVISION := '1'}
{$DEFINE SCRIPT_GUI}                      // keep the script's current GUI-flag form (client.simba:28-32)
{$I SRL-T/main.simba}
{$I WaspLib/main.simba}
(* <Activity name>: what it does, requirements, start spot. *)

type                                      // 2 TYPES / STATE
  EState = (BANK, DO_WORK, WAIT_PRODUCT, END_SCRIPT);
  TScript = record(TBaseBankScript)       // or TBaseWalkerScript / TBaseScript
    State: EState;
    // every user option is a field filled by the form; no user-facing consts
  end;

procedure TAntiban.Setup(); override;     // 7 ANTIBAN (declared once)
begin
  Self.Skills := [ESkill.<SKILL>, ESkill.TOTAL];
  inherited;                              // upstream + Elixer layer: tasks, nap, chat
  // active click method: LOCKED_IN/FIDGET only, no off-client park
  // (today: override as kebbit-hunter.simba:391-412; later the ACTIVE class, C2-03)
end;

procedure TScript.Init(maxActions: UInt32; maxTime: UInt64); override;   // 4 INIT
begin
  inherited;                              // log, limits, WL.Activity, HUD, login, Antiban.Setup
  // v2 map/bank only: Banks.WalkOpen + the CreateBankSettingsV2 choice (glassblower.simba:378)
end;

function TScript.GetState(): EState;
begin
  if WL.Activity.IsFinished() then Exit(EState.END_SCRIPT);   // watchdog (wintertodt.simba:845)
  // bank checks: TBankItem overloads only (they search all tabs)
  // out of supplies -> stop with a named reason
end;

procedure TScript.Run(maxActions: UInt32; maxTime: UInt64);   // 5 MAIN LOOP
begin
  Self.Init(maxActions, maxTime);
  repeat
    Self.State := Self.GetState();
    Self.SetAction(ToStr(Self.State));
    case Self.State of
      EState.WAIT_PRODUCT: Antiban.ElixerWaitWindow(<expected ms>);  // engine decides park/lag
      EState.END_SCRIPT: Break;
    end;
    Self.DoAntiban();                     // the one antiban call per loop (basescript.simba:330-347)
  until Self.ShouldStop();
  // 8 STOP: one shared Finish(reason) + 'On stop' setting (proposed, C2-17)
end;

function TScript.BuildTextReport(): TStringArray; override;   // 6 REPORT (only to extend)
begin
  Result := inherited();                  // library box (basescript.simba:123-148)
end;

type                                      // 3 GUI + CONFIG PERSISTENCE
  TConfig = record(TScriptForm)
    Config: TConfigJSON;
    // controls
  end;

procedure TConfig.StartScript(sender: TObject); override;
begin
  // copy each control into Script and Self.Config.Put(...) it (glassblower.simba:355)
  inherited;
end;

procedure TConfig.Run(); override;
var
  tab: TTabSheet;
begin
  Self.Config.Setup('<config name>');     // naming = decision D1
  Self.Setup('<Activity name>');          // English; no 'Elixer', no WaspLib
  Self.Start.SetOnClick(@Self.StartScript);
  Self.AddTab('Script Settings');
  tab := Self.Tabs[High(Self.Tabs)];
  Self.CreateAccountManager(tab);
  // controls, pre-filled from Self.Config
  Self.CreateAntibanManager();
  Self.CreateWaspLibSettings();           // tab caption rename: C4-20
  inherited;                              // shows form, then applies remote_input (scriptform.simba:2198-2209)
end;

var
  Script: TScript;
  Config: TConfig;
begin
  Script.Name := '<Activity name>';       // logger, report title, log file (C2-15; run-manager.simba:443)
  {$IFDEF SCRIPT_GUI}
  Config.Run();
  {$ENDIF}
  Script.Run(WLSettings.MaxActions(), WLSettings.MaxTime());
end.
```

**Checklist**
1. **Header:** line 1 is `{$DEFINE SCRIPT_ID := '...'}`, and the ID never changes. `osr.simba` appears nowhere. The script has one doc block and a clean file name.
2. **Base record:** inherit TBaseBankScript, TBaseWalkerScript or TBaseScript. Do not rebuild that plumbing in a custom record (L3-14).
3. **Settings:** every user option lives in the GUI, is saved on Start and is pre-filled next time (L3-16). No user-facing consts.
4. **Logging:** set `Script.Name` once. All lines go through the logger as `[hh:nn:ss]:[<Name>]: ...`, with no bare WriteLn (C2-15, C2-16, C2-27).
5. **Antiban calls:**
   - Call `Self.DoAntiban()` once per loop.
   - Do waits through `Antiban.ElixerWaitWindow`.
   - Add script tasks and breaks only through helpers that respect the toggles (C2-14).
   - Never do functional checks via Antiban.AddTask.
6. **Antiban posture fits the method:** active methods use LOCKED_IN/FIDGET with no off-client park. Idle methods may park (C2-03, C2-04).
7. **Banking:** use the v2 opener and the TBankItem overloads. When supplies run out, stop with a named reason (C3-04, C3-05).
8. **Timers:** initialise every TCountDown before any IsFinished check (C3-03).
9. **Stopping:**
   - GetState checks WL.Activity.
   - Max time counts play minutes only.
   - Every stop goes through one Finish(reason) path (C2-17, C2-18, C2-20).
10. **Never in a script:**
    - RemoteInput.Setup, EnableRealInput or DisableRealInput, unless through the D9 library flag.
    - ClearDebug.
    - `// osrs-bot:` tags or changelog comments.
    - Fixed pixel coordinates.
    - Network access by default.
    - Wasp or former-developer text, or "Elixer" in a GUI title.

## 3. Where we stand

All 54 scripts have a row; none are missing.

**Legend**

| Column | Abbreviations |
|---|---|
| Family | TBBS = TBaseBankScript, TBWS = TBaseWalkerScript, TBS = TBaseScript, CR = custom-record |
| GUI | tmpl = template subclass; Sync = Sync(@X.Run) form; SetupOvr = overrides Setup; global = global TScriptForm override |
| Config | legacy INI = the shared extension-less legacy INI in Configs (8 scripts, e.g. collector.simba:260); consts = user options hardcoded in code; top consts = a top-of-file const block |
| Output | WL = bare WriteLn; WM = WriteMsg; ts = timestamp; tags = subsystem tags; raw = mostly bare WriteLn; lib = library report; padR = custom padR box; PR+by = ProgReport with a byline |
| Antiban | active! = active method on the idle-leaning default engine (C2-04); mixed = active and idle phases (C2-05); idle ok = fits the policy. Route: TBS = Self.DoAntiban; direct = Antiban.DoAntiban; gated = counter-gated |
| Banking | v2 = Banks.WalkOpen; v1+obj = v1 opener + a script object; own = own click/colour; vis-tab = visible-tab-only lookup; TItem = WithdrawHelper(TItem); deposit = deposit only; no-stop = running out of supplies is ignored; inv-stop = stops on inventory state |
| Log | #N = position by log date (53 = newest) |

| script | family | GUI + config persistence | output/report | antiban fit | banking | last run (log) | main deviations |
|---|---|---|---|---|---|---|---|
| agility | TBWS | tmpl; JSON wasp-; consts | [Bot]+WL; lib | active!; TBS | — | #39, 11 h on 2026-11-23; mouse-timeout fatal | C2-04 C2-10 L5-01 L5-03 C4-40 C4-38 X-02 |
| alcher | TBBS | tmpl; not saved | [Bot]; lib | active!; TBS | unreachable; no-stop | #4 (~2026-09-13); misleading fatal | C4-51 C3-05 C4-27 C2-04 L3-16 |
| ammo-fletcher | TBBS | tmpl; not saved; consts | [Bot]+WL; lib+banner | active!; TBS | — | 29 s exit | C4-01 C2-04 C2-18 C3-01 L3-16 L3-01 |
| anvil-smither | TBBS | tmpl; JSON wasp- | [Bot]; lib | idle ok; TBS | v2 | none | C4-38 C2-15 C2-26 |
| ardy-knights | TBBS | tmpl; JSON -elixer; consts | [Bot]; lib | active!; TBS | v2 | old name only (#10) | C2-04 C2-10 C4-30 L5-01 L5-05 X-02 |
| blast-furnace | TBBS | tmpl; JSON wasp- | [Bot]+WL; lib+override | active!; TBS | own; vis-tab | 4 lines; prev coffer warning | L5-08 C3-04 C4-22 C2-04 C4-38 |
| bone-shards | CR | SetupOvr; not saved | WM [Bot]; PR+by | mixed; direct | own; vis-tab; inv-stop | none | C2-02 C4-31 C3-04 C2-05 C2-23 L3-16 L3-01 |
| charter-superglass | TBBS | tmpl; JSON wasp-; top consts | [Bot]; lib | idle ok; TBS | — | #53 (newest); Profit 0 | C4-38 C4-39 C2-15 L3-01 |
| chompy | TBWS | tmpl; no options | [Bot]; lib | mixed; TBS | — | none | C2-05 C2-18 C2-15 |
| collector | CR | global; legacy INI; consts | WM ts+name; padR | active!; direct | v1+obj; TItem | none | C4-17 C2-04 C4-33 C3-09 C3-11 L5-14 |
| combat | TBWS | tmpl; JSON wasp-; consts | [Bot]+WL; lib | mixed; TBS | — | #21; 76 missing-json lines | C2-05 C2-23 L5-20 L5-21 C4-38 |
| cooking | TBBS | tmpl; JSON elixer- | [Bot]; lib | idle ok; TBS | v1/v2 mix | #34, ends abruptly; prev mouse fatal | C4-07 C4-18 C2-23 L2-10 L5-03 |
| credentials-helper | utility | tmpl; n/a | silent; — | n/a | — | none (expected) | — (1 unverified note) |
| enchanter | TBBS | tmpl; JSON wasp- | [Bot]; lib | active!; TBS | v2 | none | C2-04 C3-01 C4-38 |
| farm-runner | CR | global; legacy INI | WM [Bot]; padR | idle ok; between runs only | v1+obj; TItem | #24; birdhouse skipped | C4-05 C3-03 C4-24 C4-33 C2-18 L2-10 |
| fishing | CR + TBS (aerial) | global; not saved; top consts | WM [Bot]; PR+by | mixed; direct | v1+obj; deposit; inv-stop | #41, clean stop, byline; prev headless crash | C2-02 C2-05 C2-21 C4-45 L5-13 L3-16 L3-12 |
| fletcher | TBBS | tmpl; JSON wasp- | [Bot]; lib | idle ok; TBS | v2 | 14 s exit | C3-01 C4-38 C2-15 |
| fossil-island-chopper | CR | global; legacy INI; consts | WM ts+name; PR+by | idle ok; direct + ungated extras | v1/v2 mix; vis-tab | #28; recovered failures | C4-02 C4-03 C3-02 C3-03 C3-04 C2-14 C2-02 |
| gem-cutter | TBBS | tmpl; JSON wasp- | [Bot]; lib | idle ok; TBS | v2 | none | C4-50 C3-01 C4-38 |
| gem-miner | CR | tmpl; legacy INI; consts | WM ts+name; padR | active!; direct | own; TItem | #36 (predates code); prev fixed-classic stop | C4-25 C2-04 C3-13 C4-33 L5-14 |
| gemstone-crab-slayer | TBBS | Sync; BASettings.ini; consts | raw; paint+console | idle ok; own override + own breaks | v2; typed search | 4 s exit | C4-29 C3-14 C4-19 C4-40 L4-17 L4-18 C4-33 |
| giant-mole | CR | SetupOvr; not saved | tags; paint+console | active!; direct | v2; inv-stop | none | C4-32 C2-04 C3-15 C2-18 L3-16 |
| glassblower | TBBS | Sync; JSON wasp- (ref) | [Bot]; lib | idle ok; TBS | v2 (ref) | 7 s exit | C3-01 C4-38 L5-12 |
| hcim-helper-v2 | utility | tmpl; own INI | own name; — | n/a | — | #49; double PID, teleports | C4-11 C4-12 C4-35 D9 |
| herblore | TBBS | tmpl; JSON wasp- | [Bot]; lib | idle ok; TBS | v2 | none | C4-21 C3-01 C4-38 |
| hidecrafter | TBBS | tmpl; not saved; consts | [Bot]; lib | idle ok; TBS | v1 | none | C3-01 L3-16 C2-22 L3-12 L3-01 |
| jewelry-smelter | TBBS | tmpl; JSON wasp- | [Bot]; lib | idle ok; TBS | v2 | none | C4-38 C2-15 |
| kebbit-hunter | CR | tmpl; JSON wasp- (cleanest GUI); top consts | raw; PR+by | ACTIVE (ref); direct + ungated extras | — | 5 lines; prev #37 | C2-02 C2-14 C2-18 C4-45 C4-34 |
| kraken | TBS | tmpl; no options; consts | [Bot]; lib | active!; TBS + own breaks | v2; no-stop | none | C3-05 C2-04 |
| lunar-spells | TBBS | Sync; BASettings.ini; top consts | raw; padR | own focus model; TBS | v1; vis-tab | none | C4-09 C2-01 C3-01 C3-04 C4-33 L3-01 |
| mahogany-homes | CR | global; legacy INI; consts | WM ts+name; padR | active!; direct | v1+obj; vis-tab | #26; former-dev text; prev loop failsafe | C4-18 C3-04 C4-30 C2-04 C3-07 C4-33 |
| mining | TBBS | Sync; JSON elixer-; consts | [Bot]; lib | mixed; TBS | v1/v2 mix; no-stop | none | C3-05 C2-05 L2-10 X-02 |
| motherlode-mine | CR | global; not saved; top consts | WM [Bot]; PR+by | mixed; direct + ungated extras | own; inv-stop | 19 s; prev "Pickaxe not found" | L2-15 L5-22 C2-21 C4-45 C3-13 C2-14 C2-02 |
| nightmare-zone | TBWS | tmpl; JSON wasp-; consts | [Bot]; lib | idle ok; TBS | — | none | C4-38 C2-15 |
| object-creator | utility | raw LCL; n/a | raw; — | n/a | — | none | L2-08 C2-01 |
| ore-buyer | CR | global; not saved; consts | WM [Bot]; padR | active!; gated | v1+obj | none | C2-08 C2-11 C2-04 C2-18 L3-16 L5-14 |
| pickpocketer | TBBS | tmpl; not saved; consts | [Bot]; lib | active!; TBS | v1; dead vis-tab code (WithdrawAny :677-699); no-stop | none | C4-13 C3-05 C2-04 L3-16 C4-41 X-02 |
| port-roberts-stalls | CR | tmpl; JSON PortRoberts | raw; padR | active!; direct + ungated extras | own; deposit | 7 s; prev 520 debug lines | C2-12 C3-08 C2-04 C2-14 C2-11 |
| redwoods | CR | global; legacy INI; consts | WM ts+name; padR | idle ok; gated | v1+obj; TItem; no-stop | none | C2-08 C3-05 C2-18 C4-33 L5-14 |
| run-manager | TBS | Sync; own INI | own name; never refreshed | never runs antiban | v1 | old name only; route crash | C4-06 L3-07 L5-05 L2-10 |
| runecrafter | TBWS | tmpl; not saved; consts | [Bot]+WL; lib | mixed; TBS + own WalkingTasks | — | #19, 17:53-02:30; 10,164 actions at 6 min | L5-07 C2-07 C2-05 C2-10 L3-16 X-02 |
| sawmill-runner | CR | global; not saved | WM ts+name; padR | active!; gated | own; TItem | 11 s | C2-08 C2-11 C2-04 C4-19 L3-16 |
| settings-searcher | utility | no GUI; n/a | raw; — | n/a | — | none | C4-18 L2-08 C4-30 X-01 |
| shop-buyer | CR | global; not saved; consts | WM ts+name; padR | active!; gated | v1+obj | 48 s | C4-15 C2-08 C2-11 C2-04 C3-07 L3-16 |
| smelter | TBBS | tmpl; JSON wasp- | [Bot]; lib | idle ok; TBS | v2 | none | C4-38 C2-15 |
| soul-wars | CR | global; legacy INI; consts | WM ts+name; padR | active!; gated | v1+obj; TItem | none | C3-03 C2-08 C2-04 C2-18 C4-33 C2-02 C4-43 |
| tab-maker | TBWS | tmpl; JSON wasp-; consts | [Bot]; lib | idle ok; TBS | — | none | C4-28 C4-38 |
| tanner | TBBS | tmpl; not saved | [Bot]; lib | active!; TBS | v1 | none | C4-26 C2-04 C2-10 L3-16 |
| varlamore-hunter | procedural | tmpl; own INI; consts | tags; 1-line | active!; direct | own; vis-tab | #51; stops at RESTOCK_MIXES, killed | C4-08 C3-04 C2-04 C3-07 C4-34 L3-12 L3-01 D9 |
| volcanic-ash-miner | CR | global; not saved; top consts | WM [Bot]; padR | idle ok; gated | — | oldest log | C2-18 C4-41 L2-10 L3-16 C2-02 |
| wine-maker | CR | global; legacy INI | WM ts+name; padR | idle ok; gated | v1; TItem | none | C4-14 C2-11 C2-18 C4-33 L2-10 |
| wintertodt | TBS | tmpl; JSON wasp-; consts | [Bot]+WL; lib | active!; TBS | v2; no-stop | none | C4-16 (unverified) C3-05 C2-04 C2-17 |
| woodcutter | TBBS | Sync; JSON elixer-; consts | [Bot]+WL; lib | idle ok; TBS | v1; deposit | #30; 1.83B XP/h baseline | L5-16 L5-11 C4-47 C2-15 X-02 |
| zmi-runecrafter | CR | global; not saved; top consts | tags; PR+by | active!; direct | own | none | C2-13 C2-04 C3-15 C4-19 C2-02 L3-12 |

**Gaps from profiling that have no action ID yet:**
- 14 scripts override TScriptForm globally.
- 16 scripts have a separate account tab, and 42 don't remember the last account. zmi-runecrafter preselects saved account 4 via `C_PLAYER_INDEX = 3` (zmi-runecrafter.simba:16, 26-28).
- 14 scripts have a stray `Login.PlayerIndex := 0` block.

**Input setup (L3-12, C4-12, X-01):**
- 32 scripts repeat a guarded RemoteInput block (L3-12; the cleanup is in Phase 1).
- hcim-helper-v2 forces pairing (C4-12).
- 4 scripts toggle real input (L3-12). Removing or centralising a toggle changes who can use the mouse and keyboard:
  - hidecrafter calls EnableRealInput before its run starts, with no condition (hidecrafter.simba:315). Without that call, the player's input is blocked during the run at the default block_real_input (remoteinput.simba:36).
  - fishing calls EnableRealInput only after its run has ended (fishing.simba:3356). Whether removing it changes anything depends on whether the client keeps the input state after Simba exits. That was not checked.
  - zmi-runecrafter calls DisableRealInput during its run (zmi-runecrafter.simba:1415). Removing it changes nothing at the default. With block_real_input off, the player's input would no longer be blocked.
  - varlamore-hunter has a "Block real input" checkbox (varlamore-hunter.simba:1915-1923). See D9.
- settings-searcher pairs whatever the setting says, because it has no SCRIPT_GUI (X-01).
- gemstone-crab-slayer.simba:3938 and varlamore-hunter.simba:1917, 1921 also write WLSettings.RemoteInput.BlockInput. That field (settings.simba:81) has no reader: TRemoteInput.Setup reads the JSON key instead (remoteinput.simba:36). So those writes do nothing.

**NPC attack option (X-02):** 6 scripts set the in-game NPC attack option by BioDice at start, with no GUI control: agility.simba:1020-1023, ardy-knights.simba:193-196, mining.simba:538-541, pickpocketer.simba:361-364, runecrafter.simba:202-205 and woodcutter.simba:311-314. The game stores the choice, so it stays after the run.

## 4. Uniformity backlog

Correctness fixes are in §5. Each of those changes behaviour only toward what was intended, and every row says exactly what changes.

### Phase 1: mechanical, no in-game change (text, comments, dead code)

- **C2-01 = C4-10 (+C4-35) — Remove the crude log line; clean up tone**
  - Scripts: lunar-spells; comment-only changes in gemstone-crab-slayer and object-creator. C4-35 covers 10 scripts, e.g. gemstone-crab-slayer:7221, hcim-helper-v2:325, runecrafter:318, giant-mole:2047.
  - S / low. Behaviour change: text only.
  - Why: the line is printed to the console and the log (lunar-spells.simba:1671-1673).
- **C2-02 = C4-18 (≈ L5-02, L2-01, L3-13) — Remove former-developer names, bylines and contact requests**
  - Former-developer text that reaches the user:
    - fishing.simba:1112, 2793 (Running-log byline).
    - mahogany-homes.simba:1802, 1850, 2623 (asks users to send errors to a former developer).
    - settings-searcher.simba:605, 626 (asks users to mention a former developer on Discord; 626 runs at the end of every completed run).
    - Shared modules: birdhouserunner.simba:1087 (report byline), walkerobjects.simba:802, 1568 (debug lines telling users where to send a screenshot), and the ProgReport byline in optional/handlers/farmrunnerupdate.simba:685-689.
    - The launcher Tools label (L2-01).
  - Legacy product name: bone-shards.simba:318, 985, 1093.
  - Byline and comment cleanup (7 scripts):
    - fossil-island-chopper.simba:561 and zmi-runecrafter.simba:603 show the owner's byline.
    - kebbit-hunter.simba:496, 505 and motherlode-mine.simba:319 print a bare 'by ', because the author is empty (kebbit-hunter.simba:128, motherlode-mine.simba:203).
    - soul-wars has comments only: handle comments at :463 and :478, which C4-43 deletes, and credit comments at 984, 1001 and 1016. L2-01 also lists 664, 1400 and 1412.
    - volcanic-ash-miner.simba:134 is a ProgReport that is never called.
    - cooking.simba:480 shows an old file name.
  - C4-39 covers credit comments in other scripts (e.g. lunar-spells.simba:580).
  - farmrunnerupdate.simba:3549 has a third-party account name in a map URL. It is not known to be a former developer, and C3-07 replaces that download.
  - S / low. Behaviour change: wording only. The bone-shards window title changes from the legacy product name to "Bone Shards".
  - Why: convention 3.
- **C4-19 + C4-20 (≈ L3-13, L3-20) — Drop Wasp branding; rename the "WaspLib Settings" tab and the version label**
  - Scripts: gemstone-crab-slayer (4285, 5935-5948, 8670, 8673), sawmill-runner (248), zmi-runecrafter (2004), script-descriptions.json, plus the library tab in 50 GUIs (scriptform.simba:1972-1976, 2074-2078).
  - S / low. Behaviour change: captions only. Saved settings are unaffected.
- **C2-23 — Correct the stop messages**
  - Scripts: bone-shards, combat, cooking, gemstone-crab-slayer, lunar-spells, runecrafter, wine-maker.
  - S / low. Behaviour change: text only.
  - Why: the messages say "5 minutes" while WL.Activity is 260 s (combat.simba:183; basescript.simba:281).
- **C2-24 (≈ L3-22) — Replace the em dash in the footer sentence**
  - Library change; the sentence shows in 28 scripts.
  - S / low. Behaviour change: footer text.
  - Why: it prints garbled (basescript.simba:240; alcher.log:101).
- **C2-15 — Set a display name instead of the "Bot" fallback**
  - Scripts (30): every TBS script except run-manager, plus fishing.
  - S / low. Behaviour change: the name appears in log lines, the welcome line and the report header, and in the WaspLib log and ShouldStop screenshot file names.
  - Why: basescript.simba:252-253. The pattern is run-manager.simba:443.
- **C4-34 (≈ L3-17) — Remove `// osrs-bot:` tags from scripts**
  - 37 lines in 6 scripts: varlamore-hunter 15, motherlode-mine 6, fossil-island-chopper 5, kebbit-hunter 5, port-roberts-stalls 5, runecrafter 1.
  - S / low. No behaviour change.
  - Why: convention 4.
- **C4-39 — Remove provenance, changelog and credit comments and stale TODOs**
  - 28 scripts, e.g. charter-superglass.simba:18-22, collector.simba:1486, farm-runner.simba:476, mahogany-homes.simba:794.
  - M / low. No behaviour change.
- **C4-40 — Delete commented-out code**
  - 17 scripts, e.g. gemstone-crab-slayer.simba:2841-3634 (~794 lines) and agility.simba:214-259, 598-655.
  - M / low. No behaviour change.
- **C4-41 (+L4-20) — Delete dead code: UpdateSList stubs and the legacy Includes\Farm deletes**
  - 15 scripts, e.g. sawmill-runner:167-180, wine-maker:91-101, collector:3158-3159.
  - Also delete pickpocketer's WithdrawAny (pickpocketer.simba:677-699). Nothing calls it.
  - M / low. No behaviour change, except in volcanic-ash-miner: removing Stats.GetLevel (399, 401) drops the one-time Stats-tab open and OCR at start.
- **C4-43 — Delete soul-wars' dead unloaded-minimap helpers**
  - soul-wars.simba:463-489 and the call at :495-496.
  - S / low. No behaviour change: IsUnloadedVisible never sets Result to True (:463-476), so ClickIntoUnloaded always exits at :482-483 and never clicks.
- **L3-12 (part) — Remove the 32 guarded RemoteInput blocks**
  - Each is an `if remote_input enabled and not IsSetup then Setup` block, e.g. mining.simba:1458-1461, wine-maker.simba:445-447, motherlode-mine.simba:2499-2502.
  - S / low. Behaviour change: none expected. TScriptForm.Run already applies remote_input (scriptform.simba:2198-2209), and without SCRIPT_GUI, GameClient.Setup pairs (client.simba:28-31). So the guard always finds the client already set up or the setting off.
  - Check gemstone-crab-slayer first: it pairs while building its form (gemstone-crab-slayer.simba:3691-3701) and again at :9050.
  - Not part of this cleanup: hcim-helper-v2 (C4-12), settings-searcher (X-01) and the 4 real-input toggles (§3).
- **C2-22 — Remove the 15 ClearDebug calls that do nothing**
  - Scripts: bone-shards, collector, fishing, fossil-island-chopper, gemstone-crab-slayer, hidecrafter, kebbit-hunter, lunar-spells, motherlode-mine, ore-buyer, port-roberts-stalls, redwoods, settings-searcher, shop-buyer, zmi-runecrafter.
  - S / low. No behaviour change.
  - Conflicts with L3-18: see D3.
- **L2-15 (+ header gaps from profiling) — Normalise the headers**
  - motherlode-mine's line 1 starts with `{$UNDEF SCRIPT_ID}`.
  - 7 scripts have `{$UNDEF SCRIPT_REVISION}`, lunar-spells:1-2 has trailing spaces, and 16 have a `program` line.
  - Dead SCRIPT_CHAIN guards remain, the GUI flag comes in 3 forms, and 47 scripts have no doc block.
  - S / low. No behaviour change.
  - Keep the 10 slug IDs; IDs are opaque. Do NOT add or remove SCRIPT_GUI here (client.simba:28-32). settings-searcher's missing SCRIPT_GUI is handled by X-01.

### Phase 2: shared modules, library first (no in-game change at current settings)

- **C3-16 = L3-05 = L4-19 (≈ L1-12) — A v2 bank template replaces the six v1 templates; templates and tools stop including osr.simba**
  - Library change. M / low. No behaviour change.
  - Why: the standard needs a template that compiles (templates/bank_script.simba:4, 48, 100, 157).
- **L3-16 (≈ L4-01) — A layer helper that saves on Start and pre-fills on open**
  - Wire it into the 17 scripts that forget choices: alcher, ammo-fletcher, bone-shards, chompy, fishing, giant-mole, hidecrafter, kraken, motherlode-mine, ore-buyer, pickpocketer, runecrafter, sawmill-runner, shop-buyer, tanner, volcanic-ash-miner, zmi-runecrafter. chompy and kraken have no options yet.
  - M. Behaviour change: the GUI remembers the last choices.
  - Why: StartScript only closes the form (scriptform.simba:2110-2114).
- **C4-38 ≈ L4-01, and C4-33 = L4-02 — One config naming scheme with a one-time copy-forward**
  - C4-38 covers 20 TConfigJSON scripts plus run-manager's INI. The 20 are 16 'wasp-', 3 'elixer-' and 1 '-elixer', e.g. agility.simba:1593, cooking.simba:609, ardy-knights.simba:738.
  - C4-33 covers 10 INI scripts: the shared legacy INI (collector, farm-runner, fossil-island-chopper, gem-miner, mahogany-homes, redwoods, soul-wars, wine-maker) and BASettings.ini (gemstone-crab-slayer, lunar-spells).
  - Neither covers three configs, so D1 must decide them too:
    - port-roberts-stalls: TConfigJSON 'PortRoberts.json' (port-roberts-stalls.simba:2376).
    - hcim-helper-v2: 'Configs/hcim-helper.ini' (hcim-helper-v2.simba:40).
    - varlamore-hunter: 'Configs/hunter.ini' (varlamore-hunter.simba:1911).
  - M / medium. Behaviour change: file names change. With the migration, nothing resets. If D2 moves BASettings.ini from login-keyed to slot-keyed sections, settings follow the account slot.
  - Needs D1 and D2.
- **C2-16 + C2-27 (≈ L5-19) — One line format `[hh:nn:ss]:[<Script>]: msg` through the logger**
  - C2-16: the 18 custom-record scripts plus fishing and varlamore-hunter.
  - C2-27 (26): agility, ammo-fletcher, blast-furnace, bone-shards, collector, combat, farm-runner, fishing, fossil-island-chopper, gem-miner, gemstone-crab-slayer, kebbit-hunter, lunar-spells, mahogany-homes, motherlode-mine, ore-buyer, port-roberts-stalls, redwoods, runecrafter, sawmill-runner, soul-wars, volcanic-ash-miner, wine-maker, wintertodt, woodcutter, zmi-runecrafter.
  - M and L / low. Behaviour change: console and log text only.
  - Why: the target is SRL-T base.simba:12-16.
- **C2-17 (≈ C2-11, L5-12, C4-37) — One Finish(reason) stop path plus an opt-in "On stop" setting (Script default / Log out / Stay logged in)**
  - All 50 bots. The launcher lists 51, because it shows hcim-helper-v2 as a bot. L / medium.
  - Behaviour change: one "Stopping: <reason>" line on every stop. Logout behaviour is unchanged at the default, with one exception. If D10 makes "Script default" mean C2-11's logout, then C2-17 changes behaviour for ore-buyer, port-roberts-stalls, sawmill-runner, shop-buyer and wine-maker; e.g. port-roberts-stalls logs out at Max time for the first time.
  - Why: there are 6 ways of ending a run, and runs end silently (glassblower.log:5-6).
- **C2-19 + C4-44 + C4-49 — One report layout from the library BuildTextReport, extended only by override as in blast-furnace.simba:1043-1051**
  - Scope: all 18 custom-record scripts, plus ammo-fletcher, fishing, gemstone-crab-slayer, lunar-spells, run-manager, varlamore-hunter, plus basescript, farmrunnerupdate and birdhouserunner.
  - L / low. Behaviour change: the same box and field names everywhere, TBS reports gain a title line, and there is one banner wording.
- **C2-14 — Script-added antiban tasks and breaks go through the toggles**
  - Scripts: fossil-island-chopper, kebbit-hunter, motherlode-mine, port-roberts-stalls.
  - S / low. Behaviour change: only when a user switches the toggles off (e.g. port-roberts-stalls.simba:2221-2231).
- **C2-25 (≈ L3-06) — Keep ElixerChat polling when tasks, breaks and sleep are all off**
  - Library change affecting the 30 TBS scripts. S / low.
  - Behaviour change: only with all three toggles off (basescript.simba:339).
- **C2-26 = C3-06 = L3-11 = L5-10 — Wiki prices become optional and disk-cached**
  - 30 scripts fetch prices at run time:
    - 22 directly: agility, anvil-smither, blast-furnace, collector, cooking, enchanter, fletcher, gem-cutter, glassblower, herblore, hidecrafter, jewelry-smelter, lunar-spells, mining, ore-buyer, pickpocketer, runecrafter, shop-buyer, smelter, tab-maker, tanner, woodcutter.
    - 3 through the alch and loot handlers: alcher, combat, kraken.
    - 5 through consumables.simba:151: ardy-knights, gemstone-crab-slayer, giant-mole, nightmare-zone, sawmill-runner.
    - charter-superglass is not counted: its calls are commented out (charter-superglass.simba:115-116).
  - M / low-medium.
  - Behaviour change:
    - The switch is on by default, so online runs work as today, plus a cache.
    - Offline combat and kraken runs change from looting everything to looting by threshold with cached prices. With the switch off and no cache, they keep looting everything.
    - Profit and cost show 0 for items without a price (loothandler.simba:176-179, 199-202; consumables.simba:151; alchhandler.simba:170-171).
  - Why: convention 9 (data.simba:68, 85-110).
- **C3-07 (≈ L5-10) — Load the shipped maps locally instead of by URL**
  - Scripts: mahogany-homes, shop-buyer, varlamore-hunter, plus 8 farm-handler users. This includes the farm handler's map from a third-party account's URL (farmrunnerupdate.simba:3549).
  - S / low. Behaviour change: none while the map files exist (SRL-T walker.simba:225-264, 319-355).
- **C3-09 = C4-36 — One shared opt-in projector include (optional/handlers/zoomprojector.simba)**
  - Scripts: collector, farm-runner, fossil-island-chopper, gem-miner, redwoods, sawmill-runner, shop-buyer, soul-wars, zmi-runecrafter.
  - M / medium. Behaviour change: none if the copies are identical; diff them first (collector.simba:51-136).
- **C3-11 ≈ C4-37 (+C3-12, C4-42) — Custom-record helper kit (optional/handlers/scriptkit.simba)**
  - Contents:
    - withdraw-or-stop;
    - timed bank open;
    - teleport-with-retry;
    - one ChooseOption.Select copy (collector, farm-runner, mahogany-homes, motherlode-mine, ore-buyer, redwoods, shop-buyer, volcanic-ash-miner);
    - the FR click helpers (collector:694-723).
  - soul-wars' copy of the unloaded-minimap helpers is dead and is deleted in Phase 1 (C4-43). If the kit gets a working version and soul-wars uses it, that is a Phase 3 change (see there).
  - Scope: 11-15 scripts plus farmrunnerupdate. L / medium.
  - Behaviour change: none if each call keeps its attempts, waits and messages.
  - Why: copied code (collector.simba:666-679, farm-runner.simba:851-894, sawmill-runner.simba:298-321).
  - varlamore-hunter keeps its own TFarmRunner/TBirdhouseRunner.
- **C4-46 + C4-47 + C4-48 — Shared kits for the bank family and for the two buyer scripts**
  - bankscriptkit.simba for 12 TBaseBankScript scripts: C4-46's DepositCounted/WaitProgress and EquipGear (mining:656-665 = woodcutter:389-398).
  - The attack-option block goes into a family-neutral helper, because two TBaseWalkerScript scripts have it too (agility.simba:1020-1023, runecrafter.simba:202-205). See X-02.
  - ore-buyer and shop-buyer get their own include for _HoverHelper, loaded only by those two. They are custom-record (TScript = record at ore-buyer.simba:18, shop-buyer.simba:113), and their _HoverHelper overrides are global (ore-buyer.simba:225, 267; shop-buyer.simba:668, 710, "shutoff the camera swivel"). The include must not load in combat, nightmare-zone or runecrafter.
  - L / M / M, medium. Behaviour change: none if each script keeps its wait window, except that glassblower starts reporting profit.
  - Do NOT share WalkingTasks or PathBetween.
- **X-02 — The NPC attack option becomes a GUI setting**
  - Scripts: agility (1020-1023), ardy-knights (193-196), mining (538-541), pickpocketer (361-364), runecrafter (202-205), woodcutter (311-314).
  - Each sets the in-game NPC attack option by Antiban.BioDice at start, either Hidden or Always right-click, with no GUI control. The game keeps the setting after the run.
  - S / low. Behaviour change: none if the new option defaults to today's BioDice choice. The alternative is to document the behaviour in the six descriptions.
  - Uses the family-neutral helper from C4-46-48.

### Phase 3: changes in-game behaviour (needs your OK)

- **C2-03 → C2-04 → C2-05 (≈ L3-15, L5-01) — Active posture**
  - Add a library ACTIVE attention class that copies kebbit-hunter's 4±2 / 11±5 min. The mechanism moves from per-script overrides (kebbit-hunter.simba:391-412) to that class.
  - Apply it to 21 scripts: agility, alcher, ammo-fletcher, ardy-knights, blast-furnace, collector, enchanter, gem-miner, giant-mole, kraken, mahogany-homes, ore-buyer, pickpocketer, port-roberts-stalls, sawmill-runner, shop-buyer, soul-wars, tanner, varlamore-hunter, wintertodt, zmi-runecrafter.
  - Then set a posture per phase in bone-shards, chompy, combat, fishing, mining, motherlode-mine and runecrafter. lunar-spells keeps its focus timer.
  - M / medium.
  - Behaviour change:
    - No more 1.5-12 s off-client parks, 60-180 s wanders or cooldown parks.
    - The 3.5-6 s away-mode reaction lags and the mid-cycle pauses stop (antibanextra.simba:521-529, 811-813), so these scripts do more actions per hour.
    - The Antiban Manager's attention-profile and park controls stop doing anything for these 21 scripts. That goes against convention 1 (L3-15); see D4.
    - port-roberts-stalls' jail-risk estimate reads attention_profile (port-roberts-stalls.simba:1209-1215: full_afk ×1.4, active ×0.6) and must keep reading it.
- **C2-06 = L3-02 — ElixerLeaveClient respects park_mouse (D11)**
  - Library change affecting 48 bots (all except kebbit-hunter and run-manager). S / low.
  - Behaviour change:
    - ElixerParkMouse returns False when the key is missing (antibanextra.simba:343-347), and park is off by default.
    - So users without park_mouse=true lose the 1.5-12 s off-client glances and the 60-180 s wanders.
    - The current wasplib.json has it true, so this install doesn't change (antibanextra.simba:593-610, 680). L3-19 notes that the GUI writes park_mouse when it builds the Antiban Manager tab.
- **C2-07 = L3-21 — runecrafter's forced parks go through ElixerWaitWindow**
  - S / low.
  - Behaviour change, only with AFK auto-chisel on (runecrafter.simba:12, 983):
    - With park off, there are no off-client moves in auto-chisel and AFK waits. With park on, parks follow the profile chance of 90/55/25% (runecrafter.simba:365, 406, 599).
    - Each auto-chisel or AFK wait also ends with a reaction delay of about 0.35-6 s, depending on the attention mode, with or without park (antibanextra.simba:496-498, 521-529, 806-810).
- **C2-09 — A light Elixer tick (chat poll + mode pick) every loop**
  - Scripts: farm-runner, ore-buyer, redwoods, run-manager, sawmill-runner, shop-buyer, soul-wars, volcanic-ash-miner, wine-maker.
  - M / medium.
  - Behaviour change:
    - ElixerChat replies come within one loop (chat users only).
    - For all users, the attention mode now changes on schedule between antiban calls, so posture and parks follow it in these 9 scripts. The mode is checked every loop and re-picked when ElixerModeUntil expires (antibanextra.simba:800-801), at least 2 min apart (:473-474).
  - Do this after C2-03/C2-04: ore-buyer, sawmill-runner and shop-buyer are in C2-04's list.
- **C2-10 (+L3-19) — Stop reading TWLSettings fields that nothing fills (D14)**
  - Scripts: agility, ardy-knights, fishing, gemstone-crab-slayer, pickpocketer, runecrafter, tanner, varlamore-hunter.
  - S / low. Behaviour change: agility and runecrafter start doing walking antiban: rotate, right-click, small move, tab open (settings.simba:79-81). The alternative, deleting the dead branches, changes nothing.
- **C2-11 — Log out when Max time trips inside the DoAntiban wrapper (D10)**
  - Scripts: ore-buyer, port-roberts-stalls, sawmill-runner, shop-buyer, wine-maker. Today they call TerminateScript at that checkpoint without logging out (e.g. wine-maker.simba:181-182, port-roberts-stalls.simba:901-902).
  - S / low. Behaviour change: these scripts log out at that checkpoint.
  - Fold this into C2-17's "On stop". D10 decides whether this becomes their "Script default".
- **C2-18 — No-progress watchdog (D12)**
  - Scripts: ammo-fletcher, chompy, collector, farm-runner, fishing, giant-mole, kebbit-hunter, ore-buyer, redwoods, sawmill-runner, soul-wars, volcanic-ash-miner, wine-maker.
  - M / medium. Behaviour change: stuck runs stop after N minutes instead of looping.
- **C2-20 — One meaning of "Max time": minutes of play, no ±10% jitter (D13)**
  - Scripts (18): the custom-record family except giant-mole and zmi-runecrafter, plus fishing and varlamore-hunter.
  - M / medium. Behaviour change: runs with breaks last longer (basescript.simba:376-382).
- **C2-21 — One shared debug switch**
  - Scripts: fishing, fossil-island-chopper, gem-miner, gemstone-crab-slayer, mahogany-homes, motherlode-mine, zmi-runecrafter.
  - S / low. Behaviour change: debug output in fishing, fossil-island-chopper and motherlode-mine becomes off by default.
- **C4-45 — WorldHopper.Hop replaces the custom hoppers (D15)**
  - Scripts: fishing (832-973), kebbit-hunter (181-315), motherlode-mine (497-633).
  - M / medium.
  - Behaviour change:
    - The world list is sorted before searching.
    - There is an 8 s wait after a failed hop, and offline worlds are blacklisted.
    - There is no step-and-retry on "please finish what you're doing" unless a wrapper keeps it.
    - Worlds are taken next-in-list instead of at random, unless one random world is passed.
- **C3-13 / C3-14 / C3-15 — Library-first swaps**
  - C3-13: library openers in motherlode-mine and gem-miner.
    - motherlode-mine: the same WalkClick. It also closes other interfaces, handles the bank PIN and waits 3 s instead of 6 s.
    - gem-miner: new detection and route; needs in-game tuning.
  - C3-14: TBankItem search in gemstone-crab-slayer. It no longer types item names letter by letter.
  - C3-15: library consumables in zmi-runecrafter and giant-mole. zmi clicks potions and food directly instead of using the right-click menu.
  - M / medium.
- **L3-14 — Move the custom-record family onto TBaseScript**
  - What changes for each script that moves:
    - TBaseScript.Init adds ClearDebug (basescript.simba:246-248), screenshots on terminate and on stop (:250, :370, :378), a random player when none is added (:255-256), and a log named after Self.Name (:261).
    - Its DoAntiban applies the tasks/breaks/sleep toggles (:336-340). Today these scripts call Antiban.DoAntiban directly (e.g. wine-maker.simba:185, port-roberts-stalls.simba:905).
    - Max time pauses during antiban (C2-20).
  - Scope: the 18 custom-record scripts, one at a time, after C2-17 and C2-20. varlamore-hunter is out of scope; fishing's non-aerial part is optional.
  - L / medium.
- **X-01 — settings-searcher respects remote_input (D18)**
  - settings-searcher has no SCRIPT_GUI (settings-searcher.simba:1-4), so GameClient.Setup pairs it whatever remote_input says (client.simba:28-31).
  - At the default block_real_input, pairing blocks the player's input (remoteinput.simba:36). The input comes back only when the script's own Free override re-enables it (settings-searcher.simba:10-14).
  - S / low. Behaviour change: with remote_input off, it uses the real window and no longer blocks the user's input. With remote_input on, nothing changes.
- **Optional, with C3-11:** if the kit gets a working unloaded-minimap helper and soul-wars uses it, soul-wars starts clicking into unloaded minimap areas while walking. Today's copy never clicks (C4-43).
- **L3-01, L3-03, L3-19 — layer fixes.** Their behaviour changes are listed in §7 step 3.

### Decisions only you can make

- **D1. Config naming.** C4-38/L4-01 proposes a no-arg Setup that writes Configs/<stem>.json. The alternative is an explicit 'elixer-<name>.json', because the ScriptName default silently starts a fresh file when a script is renamed (config.simba:172). Either way needs a one-time copy-forward (updater.rs:11-12). D1 must also cover the three configs outside C4-38 and C4-33: port-roberts-stalls ('PortRoberts.json', :2376), hcim-helper-v2 ('Configs/hcim-helper.ini', :40) and varlamore-hunter ('Configs/hunter.ini', :1911).
- **D2. BASettings.ini.** Rename it (C4-33/L4-02) or keep it as it is (L3-16). Its two users key it differently, and a migration must map both:
  - lunar-spells' sections are global. Its local Username is never assigned (lunar-spells.simba:2220, 2469), so the sections are ' Webhook Settings', ' AIO Lunar Settings' and ' Birdhouse Settings', each with a leading space.
  - gemstone-crab-slayer's sections are per login (gemstone-crab-slayer.simba:2127-2129).
  - If the new scheme keys settings by account slot instead of by login, gemstone-crab-slayer's settings then follow the slot, not the login.
- **D3. ClearDebug.** C2-22 removes the calls. L3-18 notes that they only work headless because overrides.simba exists, and that file is git-ignored yet tracked. Compile and do a headless run first.
- **D4. Active scripts.**
  - Confirm the 21 scripts in C2-04 and map the phases for C2-05.
  - Approve moving the posture from per-script overrides into the library ACTIVE class.
  - Decide whether these scripts ignore the attention profile or only narrow it.
  - Decide whether the Antiban Manager greys out or labels the profile and park controls for them.
- **D5. alcher "Prevent loss" (C4-27).** Wire it in (it is on by default, so runs would skip unprofitable items) or remove it.
- **D6. pickpocketer on Men (C4-13).** The minimal GUI fix, or a safe Men mode.
- **D7. Duplicate activities (L2-10).** Keep or retire cooking WINES vs wine-maker, mining MODE_ASH vs volcanic-ash-miner, and farm-runner vs run-manager. Retiring a script drops its favourites.
- **D8. zmi stuck recovery.** C2-13 (adds a counter reset, risk medium) and C4-23 (risk low) fix the same bug; pick one.
- **D9. Manual-play input.** hcim-helper-v2 is played by hand, and varlamore-hunter has a "Block real input" checkbox (varlamore-hunter.simba:1915-1923). Choose one:
  - a library flag that TRemoteInput.Setup honours next to block_real_input (remoteinput.simba:36);
  - a documented exception to checklist item 10 for these two scripts.

  If the flag replaces varlamore-hunter's checkbox, tell users: the checkbox's saved value (Configs/hunter.ini, varlamore-hunter.simba:1996, 2161) is then no longer used.
- **D10. "Script default" at stop.** For ore-buyer, port-roberts-stalls, sawmill-runner, shop-buyer and wine-maker: does C2-17's "Script default" keep today's stop without logout, or take C2-11's logout?
- **D11. Glances with park off.** Choose one:
  - Respect park_mouse in ElixerLeaveClient (C2-06). Users without park_mouse=true lose the 1.5-12 s glances and the 60-180 s wanders.
  - Add a separate default-on "glance away" option that keeps today's behaviour and can be switched off (L3-02).
- **D12. C2-18 watchdog.** How many minutes without progress before a stop, and whether this is a GUI option.
- **D13. C2-20 Max time.** Drop the ±10% jitter, or keep it as an option.
- **D14. C2-10 dead settings fields.** Wire them in, so agility and runecrafter start walking antiban, or delete the dead branches (no behaviour change).
- **D15. C4-45 world hopping.** Keep a wrapper for the step-and-retry on "please finish what you're doing"? Pass one random world to keep a random order, or accept the next-in-list order?
- **D16. The 7-client cap** (remoteinput.simba:28-34, L3-13). Its stop message mentions gold farming and the library. Keep the cap and only reword the message, or raise or remove the cap (then an 8th client is no longer refused).
- **D17. Title convention (L2-06).** Pick one title pattern. Renames change what search finds: titles that now use MLM, ZMI or POH stop matching those abbreviations if they are spelled out.
- **D18. settings-searcher and convention 1.** Exempt this utility from the TScriptForm rule, or give it a form. X-01 makes it respect remote_input either way.

## 5. Bugs found (scripts and shared script modules, ranked)

| # | ID | script | bug | where | fix changes |
|---|---|---|---|---|---|
| 1 | C4-11 = L5-09 | hcim-helper-v2 | The start-up key test fires a real emergency teleport | hcim-helper-v2.simba:88-102, 319-337 (332) | Tapping during the 5 s check no longer teleports |
| 2 | C4-13 | pickpocketer | Men always runs "pickpocket until death" (forced at 101-102) while the GUI shows it off. It never banks for food and keeps going at low HP, which is dangerous on a hardcore account | pickpocketer.simba:101-102, 842-851, 1014-1019 | Minimal fix: the box shows checked and greyed; a safe Men mode is D6 |
| 3 | C4-12 (part of L3-04) | hcim-helper-v2 | Calls GameClient.RemoteInput.Setup with no condition after the form, so it pairs even when remote_input is off | hcim-helper-v2.simba:288-292 (unconditional Setup at :292) | Delete :292. Remote input off: the real window is used, as chosen. On: no change. ClientFocused (:72-83) reads GameClient.RemoteInput.PID (:82), so it must then take the client PID from the TARGET_PID variable that the launcher sets (simba.rs:276; SRL-T remoteinput.simba:151). It must not use GetSimbaTargetPID, which fails headless (L5-13). Otherwise the focus check, which is on by default (:273, 336), never fires the teleport in real-mouse mode. Keeping the player's input while paired is D9 |
| 4 | C3-04 | varlamore-hunter, bone-shards, fossil-island-chopper, mahogany-homes, lunar-spells, blast-furnace | Bank checks by string or TItem see only the visible tab. When the item is in another tab, varlamore deletes farm patches or starts a birdhouse run without seeds | SRL-T bank.simba:1189-1195, 1259-1262; varlamore-hunter.simba:787-797 | Items in other tabs are found. pickpocketer is not listed: its WithdrawAny (:677-699) is dead code. Its food lookup (:914, in a FindInBank override) uses the same TItem call as the library's consumablehandler.simba:95, which affects every consumable-handler user; fix both together |
| 5 | C4-02 | fossil-island-chopper | TBot.Terminate calls itself, so the 8 stops that go through it overflow the stack | fossil-island-chopper.simba:576-578 (callers 691, 737, 1179, 1191, 1287, 1379, 1446, 1514). Not affected: the direct TerminateScript stops (928, 935, 992, 1016, 1105, 1237, 1311, 1762) and the loop end (1926-1938) | Shows the intended stop message |
| 6 | C4-01 | ammo-fletcher | GetState has no final Exit, so when materials run out it keeps retrying Inventory.Use. The stop checks call TerminateScript before Logout.ClickLogout, so it never logs out, and it stops early when 10-50 feathers are left | ammo-fletcher.simba:154, 208-227, 255-267 | Logs out and stops when no full set can be made. No early stop at 10-50 feathers. Max actions starts to apply |
| 7 | C4-09 | lunar-spells | Birdhouse OnComplete logs out and stops even after a successful teleport (the else covers one line) | lunar-spells.simba:1845-1862 (1859), 1973-1984 | Keeps casting |
| 8 | C4-05 | farm-runner | RPouchMethod is never set and the Catherby case tests the wrong variable, so normal-spellbook bank teleports get no runes or pouch | farm-runner.simba:129, 1388-1413 | Withdraws the runes or pouch |
| 9 | C3-03 = C4-04 | farm-runner, fossil-island-chopper, soul-wars | Bank timeouts are never started, so IsFinished stays false and the script clicks the bank forever | farm-runner.simba:1183-1185, 1254-1256, 1278-1280, 1643-1645, 1832-1834; fossil-island-chopper.simba:1088, 1095; soul-wars.simba:738, 760-766, 841 | Gives up after 45 s (farm-runner, fossil-island-chopper) or 30 s (soul-wars). soul-wars then stops with "Failed to bank" (:765-766). farm-runner and fossil-island-chopper continue with the bank closed; fossil-island-chopper can then stop with "Could not find the digsite pendant" (:1102-1105) |
| 10 | C4-06 = L5-06 | run-manager | With no reachable bank it hits a runtime error before the Castle Wars fallback; both logged runs crashed | run-manager.simba:72-81, 112-119; webgraph.simba:218 | Teleports to Castle Wars and banks |
| 11 | C2-08 | ore-buyer, redwoods, sawmill-runner, shop-buyer, soul-wars | The antiban gate compares with '=' against a fresh Random. Once the counter overshoots, there are no tasks, breaks or sleeps for the rest of the run | shop-buyer.simba:1791-1792; ore-buyer.simba:637-638; sawmill-runner.simba:559-560; redwoods.simba:1617-1618; soul-wars.simba:1934-1935 | Antiban every 15-25 shop / 3-6 chop / 4-7 game cycles |
| 12 | C4-15 | shop-buyer | The Peer and Hop flows never increment ShopCycles, so they get no antiban, breaks or sleeps at all | shop-buyer.simba:1024-1066, 1140, 1157-1177 | Antiban every 15-25 cycles |
| 13 | C4-07 | cooking | The collect-box check is inverted: it opens and closes the collect box forever and never collects | cooking.simba:382-388, 418-422, 463-465 | Collects and keeps cooking |
| 14 | C4-08 | varlamore-hunter | A dangling else in DoQuetzalTravel breaks travel without the whistle and also clicks the Outer Fortis quetzal | varlamore-hunter.simba:2415-2424 | Hunter Guild travel works |
| 15 | C4-03 | fossil-island-chopper | Stops with "We failed to restock our amulet" right after successfully wearing a new pendant | fossil-island-chopper.simba:1303-1313 | Keeps going |
| 16 | C3-02 | fossil-island-chopper | The off-island bank uses v2 Banks.WalkOpen with no v2 map loaded, so it stops with "No bank objects nor npcs available in the loaded TMap" | fossil-island-chopper.simba:1429-1431, 1655 | Walks to the nearest bank |
| 17 | C2-13 = C4-23 | zmi-runecrafter | A dangling else disables stuck recovery, so it loops until the 2-min stop | zmi-runecrafter.simba:1689-1698 (1676-1677) | Ourania teleport after 8 repeats (D8) |
| 18 | C4-14 | wine-maker | Init runs twice, so antiban tasks and the nap are registered twice and fire about twice as often | wine-maker.simba:411, 451 | Intended rate |
| 19 | C3-05 | kraken, wintertodt, mining, pickpocketer, redwoods, alcher | Running out of supplies is ignored: they repeat withdraws or carry on with no named stop | kraken.simba:371, 379-386, 483; wintertodt.simba:850-862, 888-894; mining.simba:724-736, 1150-1153; pickpocketer.simba:558-609, 762-772; redwoods.simba:602-622 (748, 755) | Logs out and stops with a reason |
| 20 | C4-51 = L5-17 | alcher | OUT_OF_ITEMS is not handled, so after 21 warnings it fails with "Can't cast alchemy for some reason" | alcher.simba:26, 110-116, 157-189; alchhandler.simba:157-161 | Stops at once with a clear message |
| 21 | C3-08 | port-roberts-stalls | Stale map-loader overrides leave the heightmap empty, so projection uses a flat map | port-roberts-stalls.simba:69-162 (149-153) | Real heights; click points may shift (risk medium) |
| 22 | C2-12 | port-roberts-stalls | GetState runs twice per loop with side effects, so the logged state is not the one executed | port-roberts-stalls.simba:2317-2353, 2359-2360 | One call and a faster loop |
| 23 | C3-01 = L3-10 | ammo-fletcher, enchanter, fletcher, gem-cutter, glassblower, herblore, hidecrafter, lunar-spells | The v1 and v2 bank selectors share the 'bank_map' key with different numbering, so they overwrite each other's choice | scriptform.simba:1551, 1617-1618, 1657, 1669-1672 | Own key; the first run keeps the bank unless 16/17 is stored. ammo-fletcher, which never banks, no longer shows a Bank Settings tab or loads a bank walker region (ammo-fletcher.simba:318) |
| 24 | C4-50 | gem-cutter | The chisel is set up as a bank item but never withdrawn, so cutting fails every pass until the activity timeout | gem-cutter.simba:49, 68, 176, 279-280 | Fetches a chisel |
| 25 | C4-21 | herblore | Weapon poison(+) and (++) fall into the plain recipe and use the wrong ingredients | herblore.simba:189 vs 270, 345 | Correct ingredients. If the GUI labels are renamed, a saved '+' or '++' choice has to be picked again |
| 26 | C4-32 | giant-mole | `if HPLevel then` is always true, so it guzzles once and the controlled loop is unreachable | giant-mole.simba:721 (cf. 684, 739) | The controlled loop runs (risk medium) |
| 27 | C4-31 | bone-shards | `:=` inside an if, so the last bone always goes to slot 27, even onto the chisel | bone-shards.simba:665, 667 | Goes to slot 26 when the chisel is in 27 |
| 28 | C4-28 | tab-maker | NotesSlot is never assigned (always slot 0), so un-noting only works if the noted clay is in the first slot | tab-maker.simba:41, 121-122 | Finds the noted clay |
| 29 | C4-24 | farm-runner | The case label "Ferox enclave" never matches the GUI value "Ferox", so the ring-of-dueling check is skipped | farm-runner.simba:368, 518-523 | The ring flag is set for Ferox. The script then withdraws and equips a Ring of dueling(8) at the next bank visit (farm-runner.simba:1341-1353), so one must be in the bank |
| 30 | C4-29 | gemstone-crab-slayer | The WalkBlind fallback's Y is wrong by a factor of 10 (Point(876, 3794)) | gemstone-crab-slayer.simba:8374-8375, 8400-8401 | Walks toward the bank (exact tile unverified) |
| 31 | C4-30 | mahogany-homes, ardy-knights, settings-searcher, shared settings handler | Wait loops with no cap or timer | mahogany-homes.simba:2457-2467; ardy-knights.simba:505-526; settings-searcher.simba:83-84 | Gives up after a cap (only in the failure case) |
| 32 | C4-25 | gem-miner | TotalActions is never incremented, so the max-actions limit is ignored | gem-miner.simba:18, 1180, 1187 | The limit works |
| 33 | C4-26 | tanner | The count adds the leftover inventory instead of the deposited leather, so count, profit and limit are wrong | tanner.simba:227-241 | Correct count |
| 34 | C4-27 | alcher | The "Prevent loss" checkbox does nothing | alcher.simba:12, 199, 211, 241-248 | D5: wire it in (on by default) or remove it |
| 35 | C4-17 | collector | "Tower of life" at 1137, 1363 vs "Tower of Life" elsewhere (confirmed). A missing comma at 1137-1138 may cause a compile error (plausible) | collector.simba:1137-1138, 1363 | Tower of Life users get the banking branch |
| 36 | C4-16 | wintertodt | LeaveRoom is called before its declaration; a compile error is **plausible but unverified** | wintertodt.simba:81-82, 412, 425, 595, 894-895 | Compiles again if it is broken now |
| 37 | C3-10 | library | Latent deposit bugs, e.g. the deposit-box check only runs while the bank is open | basescript.simba:753-755, 775-777, 783; walkerobjects.simba:2348-2354 | Nothing today |
| 38 | C4-22 | blast-furnace | The coal run-out check tests the ore item | blast-furnace.simba:780 (CoalB at 164) | Nothing in practice |

The bugs in the library layer and the launcher (L3-01, L3-03, L5-03, L2-02, L1-01, L1-08) are ranked in §6.

## 6. Beyond the scripts

### L1: launcher backend

- **L1-01 (high)** — Run uses a hidden global client. After a Restart, the next Run can go to a different account's client (lib.rs:27; commands.rs:181-187, 330-354; simba.rs:265-276; Footer.tsx:31).
- **L1-02 (med)** — Saving the AI-chat panel rewrites elixer.ini: it drops ReplyPMs, Names and Nicknames and saves a different persona (commands.rs:415-417, 456-480; elixerchat.simba:133-148).
- **L1-03 = L4-05 (med)** — "Clear Configs" wipes all user settings in one click. There is no confirmation and no check for running scripts, and the folder is not recreated (commands.rs:108-149; SettingsPage.tsx:234-238, 498-524).
- **L1-04 (med)** — The updater protects user data only through .gitignore: files that are untracked upstream get deleted, and colliding files get overwritten (updater.rs:7-12, 188-207, 236-290; tools/package-release.sh:41-55).
- **L1-05 (med)** — Panic hotkey: a failed change silently disables the old key, and keys without a modifier are accepted (commands.rs:708-731, 742-748).
- **L1-06 (med)** — Detecting running scripts depends on PowerShell/WMI every 3 s, and when that fails the update goes through anyway (simba.rs:161-211; updater.rs:388-392).
- **L1-07 = L5-04 (med)** — There is one log generation per file name. Parallel or restarted runs overwrite it, and renames orphan it (simba.rs:298-315, 322-371).
- **L1-08 (low)** — kill_script and the 3 s poll take locks in opposite order and can deadlock (commands.rs:250-258, 278-285).
- **L1-09 (low)** — A webview reload removes running scripts from the list, and they can't be stopped from the UI (channels.ts:95-155).
- **L1-10 (low)** — Paths and values from the webview are not validated; AUDIT B9 is still open (simba.rs:104, 118, 247, 256-260).
- **L1-11 ≈ L2-15 (low)** — SCRIPT_ID discovery: no line-1 check, a silent fallback to the file name, and no duplicate detection (commands.rs:389-400, 579-589).
- **L1-12 ≈ C3-16 (low)** — v1/osr.simba detection is gone, but the docs, the skill and comments still describe it (simba.rs:13-14, 262-263; Footer.tsx:73; .claude/skills/wasplib-v1-to-v2/SKILL.md:3).
- **L1-13 (low)** — Dead backend code, and "Clear Assets" does nothing (lib.rs:22-30).
- **L1-14 (low)** — "Open Simba folder" calls openPath, which the granted permissions don't allow (SettingsPage.tsx:525; desktop-schema.json:1943-1946, 1957).
- **L1-15 (low)** — wasplib.json problems: a wrong remote_input default, numbers saved as text, the file wiped on a parse error, and lost updates (commands.rs:491-541; SettingsPage.tsx:281 vs settings.simba:251-253).
- **L1-16 (low)** — "Open Simba IDE" starts in the launcher's working folder and hides failures (simba.rs:92-137, 267).
- **L1-17 (low)** — The launcher exits silently on setup errors, logs only to the console, and an outdated path override wins (lib.rs:58, 66-92, 169; main.rs:2).
- **L1-18 (low)** — Updater robustness: missing files are not repaired, partial updates are silent, and the manifest write is not atomic (updater.rs:239-241, 259-273, 367).
- **L1-19 ≈ L3-17 (low)** — 36 `// osrs-bot:` tags in launcher code (30 backend, 6 frontend), plus history-style comments (lib.rs:43, 74, 119).
- **L1-20 (low)** — The ROADMAP/AUDIT status is out of date (docs/ROADMAP.md:160-182; docs/AUDIT.md:20-35).
- **L1-21 (low)** — Build hygiene: version mismatch (app 2.2.10), placeholder metadata, msi bundle mismatch, no minimum window size, and a tracked imgui.ini (Cargo.toml:3, 5).

### L2: frontend and catalog

- **L2-02 (high)** — If script-library.json fails to load, the next author click rewrites it, wiping 52 overrides and 23 verdicts, and the updater ships the result (library.ts:56-68, 113-188; commands.rs:687). Fix: a load-error flag that blocks writes, plus a banner.
- **L2-01 ≈ C2-02 (high)** — Branding and former-developer references in the UI. Text only.
  - A handle in the Tools label (SettingsPage.tsx:41).
  - "WaspLib global config" and "every WaspLib script" (SettingsPage.tsx:275, 384, 434).
  - Descriptions desc:2, 4, 41, 44.
  - The unused old logo static/favicon.svg.
- **L2-04 (med)** — The Edit dialog drops values that equal the default. An unchanged save deletes the explicit category (18 scripts), and for cooking, fishing and mining it deletes the whole override (ScriptDetail.tsx:72-73; library.ts:179-184).
- **L2-09 (med)** — Uncaught Tauri errors show as a red `<pre>` behind the UI, a failed restart leaves a ghost "running" entry, and getData swallows errors (main.tsx:6-19; RunningLayout.tsx:124-136; api.ts:24-29).
- **L2-07 (med)** — Category-guess bugs:
  - "glassblow" maps to Thieving (categories.ts:75).
  - "smelt" (:66) is checked before "jewelry" (:84).
  - The unanchored "ecto" (:73) matches "collector".
  - "knights" maps to Attack (:85).
- **L2-05 (med)** — About 15 descriptions are wrong, and the "Auto-generated" label is false (ScriptDetail.tsx:162-166).
- **L2-08 ≈ L4-09 (med)** — Tools and utilities:
  - Utilities are hidden by file stem (scripts.ts:11-21). The list holds 3 of the 4 utilities; hcim-helper-v2 is not in it, so the launcher shows 51 bots.
  - The hard-coded Tools panel has a wrong Settings Searcher note (SettingsPage.tsx:37-44, 39).
  - settings-searcher points to a launcher menu that doesn't exist (settings-searcher.simba:406-407, 422).
  - A Run button would need a backend change (commands.rs:181-187).
- **L2-03 (med, L)** — Make the script header the single metadata source: `{$DEFINE SCRIPT_NAME/SCRIPT_CATEGORY/SCRIPT_KIND}` plus the doc block.
- **L2-06 (med)** — A title convention is needed (D17); renaming changes search hits for MLM, ZMI and POH. hcim-helper-v2's 'HCIM Helper (v2)' does not follow a pattern either.
- **L2-10 (low)** — Duplicate activities, see D7 (cooking.simba:10 vs wine-maker.simba:142-143; mining.simba:22-23, 61).
- **L2-11 (low)** — Dead online-launcher code:
  - supabase.ts (~1,920 lines) and OFFLINE_PROFILE (api.ts:4-15).
  - Unused Rust catalog fields (commands.rs:601-633) and 6 commands nothing calls.
  - Unused plugins (package.json:19-21; lib.rs:36-37; Cargo.toml:30-31).
  - A comment in display.ts:7-9 names former developers.
- **L2-12 (low)** — 14 raw `<button>`s and 1 raw `<select>`; displayTitle is duplicated (ScriptDetail.tsx:39-41 vs display.ts:20-27).
- **L2-13 (low)** — The markdown-it commonmark preset makes linkify and typographer no-ops while raw HTML is on (markdown.ts:16-19), and Shiki loads for descriptions without code. The fix gives 23 of 54 descriptions curly quotes.
- **L2-14 (low)** — The running log re-renders on every line and forces auto-scroll (channels.ts:120-137; RunningLog.tsx:14-29).
- **L2-15 ≈ L1-11 (low)** — Header and ID format; see Phase 1. A missing SCRIPT_ID silently falls back to the file stem (commands.rs:580-582).
- **L2-16 (low)** — The Running search does nothing (RunningLayout.tsx:32, 141), favourite reordering uses raw indices (library.ts:136-151), and a failed launch leaves ghost entries (Footer.tsx:64-76).

### L3: Elixer library layer

- **L3-01 (high)** — The fatigue block resets every script's mouse speed and miss chance on each antiban cycle, even with Fatigue off (antibanextra.simba:567-587, 684-685, 771-773). Behaviour change of the fix: §7 step 3.
- **L3-03 (high)** — In real-mouse mode, the LoseFocus fallback makes real left-clicks 50-300 px outside the game (SRL-T/main/client.simba:266-276; antibanextra.simba:657-661).
- **L3-02 = C2-06 (high)** — Off-client wandering runs even with "Rest mouse off-screen when idle (AFK)" switched off (antibanextra.simba:593-610, 680). Phase 3, D11.
- **L3-04 (high)** — hcim-helper-v2 pairs RemoteInput even when remote_input is off (hcim-helper-v2.simba:292; the fix is C4-12). At the default block_real_input, pairing blocks the player's own input (remoteinput.simba:36). D9 decides how a manual-play helper keeps the player's input while paired.
- **L3-06 (med)** — The Antiban Manager toggles mean different things per family (antibanextra.simba:680-682, 706-709; antiban.simba:757-764).
- **L3-07 (med)** — run-manager shows the Antiban Manager but never runs antiban (run-manager.simba:47, 200-236).
- **L3-08 (med)** — The attention-profile labels and tooltip don't match the code (scriptform.simba:1348-1353; antibanextra.simba:411-416, 448-470).
- **L3-09 (med)** — KeyFlick ignores the keybinds setting (antibanextra.simba:612-635, 681; settings.simba:214).
- **L3-10 = C3-01 (med)** — One 'bank_map' key serves two bank lists.
- **L3-11 = C2-26 (med)** — Price lookups are neither optional nor cached, and the AI chat call has no timeout (data.simba:58-74, 85-110, 192-214).
- **L3-12 (med)** — Input setup is scattered: 32 scripts repeat a guarded RemoteInput.Setup (e.g. mining.simba:1458-1461; cleanup in Phase 1), hcim-helper-v2 forces pairing (C4-12) and 4 scripts toggle real input (§3).
- **L3-13 (med)** — Branding and former-developer names reach the user (scriptform.simba:1976, 2077-2078). This includes the gold-farming/instance warning in remoteinput.simba:28-34 (D16).
- **L3-14 (med)** — The custom-record family re-implements TBaseScript plumbing (basescript.simba:232-302). Phase 3, needs your OK.
- **L3-15 ≈ C2-03 (med)** — The active-method fit exists only as a kebbit-hunter override (kebbit-hunter.simba:376-432).
- **L3-16 (med)** — There is no helper for saving script settings, and 17 scripts forget choices (scriptform.simba:2110-2114; config.simba:172-194).
- **L3-05 = C3-16 (med)** — The templates are v1 and don't compile against v2.
- **L3-17 (low)** — Tag hygiene:
  - `// Elixer:` tags (antibanextra.simba:234, 257, 555, 589, 612, 637, 655, 663; scriptform.simba:978).
  - `// bakon-bot:` (overrides.simba:1).
  - osrs-bot tags that leaked into scripts.
- **L3-18 (low)** — overrides.simba and CHANGELOG.md are git-ignored yet tracked, and ClearDebug is handled in three places (WaspLib/.gitignore:3-4). See D3.
- **L3-19 (low)** — The "hug_debug" typo resets HUD debug on every start (settings.simba:257-261, 308).
- **L3-20 (low)** — ELIXER_VERSION is barely used; the version panel shows the vendored versions instead (misc.simba:11-13; scriptform.simba:1992-2088).
- **L3-21 = C2-07 (low)** — ElixerWaitWindow is barely used (charter-superglass:315, cooking:317, 319), and runecrafter parks directly.
- **L3-22 (low)** — A cursor pull in stats.simba:267-273, and the em dash at basescript.simba:240.

### L4: repo, docs and config

- **L4-06 (med)** — Tracked files are effectively public, because the updater pulls without authentication (updater.rs:149, 163, 250), and they ship to friends. They include:
  - A personal name and path (.claude/skills/wasplib-v1-to-v2/SKILL.md:58, 72).
  - A live-API test harness with player-style names.
  - A credentials.simba under the WaspLib docs (not opened).
- **L4-01 ≈ C4-38 (med)** — 8+ config naming styles, two formats and two path roots. The relative "Configs/" path depends on the working folder (simba.rs:267).
- **L4-02 = C4-33 (med)** — The shared legacy INI (8 scripts, e.g. collector.simba:260) and BASettings.ini: a former-developer name, shared sections and sections keyed by login.
- **L4-03 (med)** — runtime/README.md ships in every install and describes folders and patches that no longer exist (README.md:11-12, 14, 17-21, 25-29, 33-34, 44).
- **L4-04 (med)** — All 20 images in runtime/Resources are unreferenced but tracked and shipped, and their names carry old-brand abbreviations.
- **L4-05 = L1-03 (med)** — Also, "Clear Assets" targets a folder that nothing writes to (commands.rs:108-122, 140-145).
- **L4-07 (med)** — The dev setup docs rely on the git-ignored launcher/.tools and name a release asset that is no longer produced (.gitignore:11; run-osrs-bot.cmd:3; README.md:87; SETUP.md:120).
- **L4-08 (low)** — Factual errors in README.md (README.md:5, 25-28, 44, 46-47, 68).
- **L4-09 ≈ L2-08 (low)** — The setup texts disagree: the profile is "elixer" in SETUP.md:48 but "bot" in START-HERE.txt:17, 24, 62.
- **L4-10 ≈ L5-05 (low)** — Orphan configs (wasp-ardougne-knights.json, elixer-shop-buyer.json, launcher.json), stale logs and stray files.
- **L4-11 (low)** — .gitignore drift: stale or ineffective rules, an over-broad *.bmp, and Configs subfolders that aren't ignored.
- **L4-12 (low)** — check.ps1 still swaps junctions and sorts scripts into v1/v2 batches (check.ps1:36-45, 56-75). Its osr.simba match at :58 is now the only automated check of convention 2.
- **L4-13 (low)** — WaspQuests is an unused v1 library that still ships, and its 7za.exe only serves the release script.
- **L4-14 (low)** — The release zip ships everything tracked, including dead weight (tools/package-release.sh:23-36).
- **L4-15 (low)** — The v1-to-v2 skill and the roadmap still describe _v2 folders, junctions and generation detection.
- **L4-16 (low)** — Script screenshots use three naming styles and a path relative to the working folder, with no cleanup (gemstone-crab-slayer.simba:4731-4747; lunar-spells.simba:580-587; mahogany-homes.simba:4083-4089).
- **L4-17 (low)** — gemstone-crab-slayer saves HUD colours to one INI section and reads them from another (:2527, 2549 vs 2593, 2605).
- **L4-18 (low)** — gemstone-crab-slayer passes the Discord webhook URL where a config file name is expected; this is latent (:5986-5987; discord.simba:232-254).
- **L4-19 = C3-16 (low)** — 6 of 7 templates, 9 of 12 tools and gear_generator.simba:1 include osr.simba.
- **L4-20 ≈ C4-41 (low)** — Dead legacy Includes\Farm deletes and commented-out subscription checks (collector.simba:3155-3159; fossil-island-chopper.simba:1945-1946; soul-wars.simba:2087-2088).

### L5: log health

- **L5-03 (high)** — The 15 s mouse-move timeout crash ends long unattended runs, even while logged out on a break or sleep. It accounts for 16 of 32 fatal screenshots since July (SRL-T/utils/input/mouse.simba:312-320; WaspLib base.simba:40-50; antibanextra.simba:541-553; agility.log:1999-2000).
- **L5-09 = C4-11 + C4-12 (high)** — hcim-helper-v2's teleport and forced RemoteInput both show in its log (lines 8-11).
- **L5-01 ≈ C2-04 (high)** — Active methods park off-client and use away modes (agility.log:679, 891, 1213; agility.prev.log:419, 433, 734; also the ardy-knights, port-roberts-stalls and alcher logs).
- **L5-02 ≈ C2-02 (high)** — Former-developer bylines and contact requests are shown to the user (fishing.log:10-11, 28-29, 472-473, 511). The same goes for bone-shards, mahogany-homes, settings-searcher, the birdhouse module and the walker debug helper.
- **L5-14 (med)** — 11 scripts refuse resizable clients ("Client must be in fixed-classic"), which breaks the any-layout rule (gem-miner.simba:837; farm-runner.simba:1910; mahogany-homes.simba:4366; sawmill-runner.simba:480).
- **L5-06 = C4-06 (med)** — run-manager: both logged runs crashed with a route error ("Points ... don't connect", webgraph.simba:218), so its "works" verdict has no log behind it.
- **L5-08 (med)** — blast-furnace: the "broken" verdict matches the logs. The coffer is read from a fixed-position box with one exact colour, which breaks convention 14 (blast-furnace.simba:174-186, 242-253, 328-344).
- **L5-07 (med)** — runecrafter retries "don't connect" walk failures without a cap, and Total Actions is inflated: 10,164 after 6 min (runecrafter.simba:163-174, 748-766).
- **L5-13 (med)** — A start-up crash: "GetSimbaTargetPID not available when running headless" (fishing.prev.log:2; SRL-T client.simba:317-319).
- **L5-11 (med)** — The Runtime in reports jumps back and forth, because the SRL-T stopwatch forgets earlier pauses while paused (time.simba:211-217; woodcutter.log:466, 496).
- **L5-12 ≈ C2-17 (med)** — Many runs end with no stop reason (glassblower.log:5-6; sawmill-runner.log:8; shop-buyer.log:11; port-roberts-stalls.log:6).
- **L5-04 = L1-07 (med)** — Logs carry no date, only one earlier run is kept, and parallel runs overwrite one file.
- **L5-05 ≈ L4-10 (med)** — 8 orphan logs from 4 old names; run-manager and ardy-knights have never logged under their current names (simba.rs:256-260).
- **L5-10 = C2-26 / C3-07 (med)** — Network at run time: 30 scripts fetch prices (C2-26), and map PNGs are fetched from GitHub when missing.
- **L5-15 (low)** — Verdicts vs logs: several "works" verdicts have no successful run on disk, and 31 scripts have no verdict at all.
- **L5-16 (low)** — Wrong counters: a misread XP baseline (woodcutter.log:36-38 shows 1.83B XP/h), profit that is never counted, and per-hour rates from seconds of data (xpbar.simba:11-43).
- **L5-17 = C4-51 (low)** — alcher fails with a misleading fatal after 21 warnings (alcher.log:464-485).
- **L5-18 (low)** — Shared birdhouse module: a misleading "Cannot do run", untagged withdraw lines, a silently skipped run and object dumps of about 3 KB per birdhouse (birdhouserunner.simba:695, 1036-1063, 1288).
- **L5-19 ≈ C2-16 / C2-27 (low)** — Log output is not uniform: untagged or untimestamped lines and garbled characters.
- **L5-20 (low)** — combat prints about 76 "Couldn't find <id>.json" lines at every start, because the bundled item database is older than the current item IDs (data.simba:61, 136-144).
- **L5-21 (low)** — Other loop signs:
  - combat runs 2,869-5,452 cycles per 10 min.
  - 10 login attempts happen within one second.
  - kebbit-hunter does a camera spin after every login.
  - The Mahogany Homes loop failsafe fires.
- **L5-22 (low)** — motherlode-mine stopped with "Pickaxe not found" right after logging in (motherlode-mine.prev.log:8-12; motherlode-mine.simba:836-867, 2318-2333).
- **Note, not a verified item:** gemstone-crab-slayer's GPU-fix button runs `taskkill /f /im RuneLite.exe` (gemstone-crab-slayer.simba:8788), which closes every RuneLite client when several are open.

## 7. Suggested order of work

1. **Compile check, then the safety and run-breaking bugs (mostly S).**
   - Compile wintertodt and collector (C4-16, C4-17).
   - Then fix §5 #1-18:
     - C4-11.
     - C4-12, after D9. Include the ClientFocused change: take the PID from TARGET_PID, not GetSimbaTargetPID.
     - C4-13 (decide D6).
     - C3-04 (M / medium).
     - C4-08, C4-02, C4-03, C3-02, C3-03, C4-01, C4-09, C4-05, C4-06, C2-08, C4-15, C4-07.
     - For zmi, C4-23 (risk low), or decide D8 first.
     - C4-14.
2. **Launcher data safety (S).** Fix L2-02, L1-01, L1-03/L4-05 and L1-02, and decide what stays in the effectively public repo (L4-06).
3. **Layer fixes every script inherits (each changes behaviour; needs your OK).**
   - L3-01: the fatigue block stops resetting Mouse.Speed and MissChance on every antiban call (antibanextra.simba:771-773).
     - Values a script sets then stay, instead of falling back after the first antiban call.
     - lunar-spells' "Script speed" (lunar-spells.simba:525-530; NORMAL/FAST/TURBO add 17-27) stays, so FAST and TURBO run much faster.
     - ammo-fletcher's 21-24 speed and 3% miss chance (ammo-fletcher.simba:122-123) stay.
     - charter-superglass, hidecrafter, bone-shards and varlamore-hunter also set these values (L3-01). Other scripts that set them, e.g. kebbit-hunter.simba:822-823 and motherlode-mine.simba:2313-2315, should be checked too.
   - L3-03: in real-mouse mode, the LoseFocus fallback stops left-clicking outside the game.
   - L3-19: HUD debug stops resetting at every start.
   - C2-06/L3-02 is now in step 7 (D11).
   - Then investigate the mouse-timeout crash (L5-03).
4. **Phase 1 sweep (no in-game change).** Do C2-01, C2-02/C4-18, C4-19/C4-20, C2-23, C2-24, C2-15, C4-34, C4-39, C4-40, C4-41, C4-43, the L3-12 guarded-block cleanup, L2-01 and L2-15. Then run one compile pass.
5. **Foundation.** Build the v2 template (C3-16) and the settings-save helper (L3-16). Decide D1/D2 and migrate (C4-38, C4-33). Fix the remaining §5 bugs.
6. **Uniform plumbing.** Add the logger (C2-16, C2-27), the Finish(reason) stop path (C2-17, after D10) and one report layout (C2-19/C4-44/C4-49).
7. **Behaviour changes, with your OK.**
   - Antiban fit (D4): C2-03, then C2-04, then C2-05.
   - Then C2-06 (D11), C2-07, C2-09 (after C2-03/C2-04), C2-10 (D14), C2-18 (D12), C2-20 (D13) and C2-21.
   - After C2-17 and C2-20, move the custom-record family onto TBaseScript one script at a time (L3-14).
   - Also X-01 (D18), C4-45 (D15) and C3-13 to C3-15.
8. **Kits, offline-first, docs.**
   - Kits: C3-09/C4-36, C3-11/C4-37, C4-46 to C4-48 and X-02.
   - Offline-first: C2-26/C3-06 and C3-07.
   - Repo and docs cleanup: L4-03, L4-07 to L4-15 and L1-20.

---

**Footer**

- **Counts.** The adversarial verification checked 195 items: 62 confirmed and 133 corrected. Corrected items carry the corrected text. X-01 and X-02 come from the final review's own code checks and are not counted here. Confirmed/corrected per group:

  | Group | Confirmed | Corrected |
  |---|---|---|
  | C2 | 7 | 20 |
  | C3 | 7 | 9 |
  | C4 | 19 | 32 |
  | L1 | 11 | 10 |
  | L2 | 3 | 13 |
  | L3 | 6 | 16 |
  | L4 | 7 | 13 |
  | L5 | 2 | 20 |

- **Unverified parts of verified items:**
  - C4-16: the compile error is plausible.
  - C4-17: the missing comma is present (collector.simba:1137-1138), but whether it breaks the compile is unverified. The label mismatch itself is confirmed.
  - C4-29: the exact tile needs a map check.
  - Real-input toggles: whether removing fishing's end-of-run EnableRealInput (fishing.simba:3356) changes anything was not checked.
- **Unverified profiling observations (17 scripts).** These were reported as plausible, not confirmed, and are not actions here:
  - kraken: WITHDRAW_FOOD loop (384-385).
  - combat: threshold jitter re-saved (828, 841) and an uncapped WaitCombatEnd (221-222).
  - motherlode-mine: sack OCR (779, 792).
  - port-roberts-stalls: a wait on float equality (1668).
  - redwoods: logs counted twice (1321-1324 / 1414-1420).
  - object-creator: TPA helpers (268-271, 401-405).
  - ore-buyer: zero-coin check (622-626).
  - smelter: cannonball ratio.
  - kebbit-hunter: Breaks[1].
  - nightmare-zone: pixel OCR (470-476).
  - runecrafter: unbounded loops.
  - agility: PathBetween disables RSW (1501).
  - woodcutter: restoring the sawmill checkbox (1002-1007).
  - jewelry-smelter: no action counting (369).
  - credentials-helper: inherited RemoteInput injection.
  - volcanic-ash-miner: an uninitialised crash countdown (275-294) and mineashObj always True (302-340).
  - sawmill-runner: StrToInt on free text (149).
  - (hidecrafter's unconditional EnableRealInput at 315 was checked in the final review and is now in §3.)
- **Settings-not-saved count.** L3-16 counts 17 (including chompy and kraken). L4-01 counts 20, because it adds the 3 tools.
- **No compile check was run in this audit.** It used only Read, Grep and Glob. No file was changed and nothing was run. The credentials files and the API-key config were not opened.
- **C1 actions were not in the inputs.** The profiling refers to C1-02, C1-06, C1-24 and C1-30, but their text was not supplied, so no C1 item appears in this report.