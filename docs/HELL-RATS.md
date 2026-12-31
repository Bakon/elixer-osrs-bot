# Plan: Hell-Rat spices (Evil Dave's basement)

A script that has your cat hunt hell-rats in the Basement of Doom (Evil Dave's
basement, Edgeville), picks up the spices, combines them to 4 doses and banks
them at Edgeville.

## What the game does (OSRS Wiki)

- **Where:** Doris's house, just west of Edgeville bank. Trapdoor (object
  12267): `Open`, then `Go-down`. Examine: "What evil lurks below?" The
  basement has one floor; the four Hell-Rat Behemoths sit in the corner rooms
  behind curtains. The script stays in the open main area.
- **Requirements:** Recipe for Disaster, Freeing Evil Dave started (the wiki
  pages disagree: some say Shadow of the Storm). Without having talked to Doris
  the rats drop only ashes.
- **Hunting:** right-click the cat, `Chase` (options: Pick-up, Talk-to, Chase,
  Interact). The cat pounces on a rat in range, one attempt per command. Since
  4 June 2025 a chasing cat no longer delays your character.
- **Catch chance:** cat 50%, wily cat 50% (+12.5–50% extra roll), lazy cat 33%
  (+ extra roll), kitten 10%, **overgrown cat 0%** (can't chase rats).
  Hellcats have the same chance as their normal kind.
- **Hellcat:** after 7 caught hell-rats the cat turns into a hellcat (NPC names
  "Hellcat", "Wily hellcat", "Lazy hellcat"). It looks different, so the cat
  has to be recognised in both forms. A bucket of milk turns it back.
- **Drop per catch:** always ashes, plus one spice: red, yellow, orange or
  brown, 1–4 doses, each of the 16 at 1/16.
- **Combining:** spice on spice of the same colour, like potions, up to (4).
  What is left is an "Empty spice shaker": can't be traded or sold.

Rough rate: a caught rat gives on average 2.5 doses, so 0.625 doses of one
colour. One (4) of a chosen colour takes about 6.4 catches, about 13 chases
with a 50% cat. "Any" gives one (4) per 1.6 catches.

## Flow

1. **Start** in Edgeville (near the bank) or in the basement.
2. **Cat:** a cat following you is used as is. Otherwise a cat in the
   inventory is dropped. Otherwise one is taken from the bank and dropped.
   No cat anywhere: stop with a clear message. Only cat, wily cat and lazy cat
   (and their hellcat forms); a kitten or overgrown cat stops the script with
   a message.
3. **To the basement:** walk to Doris's house, `Open` and `Go-down` the trapdoor,
   walk into the main area.
4. **Hunt:** right-click the cat, `Chase`. Wait until the attempt is over.
5. **Loot:** pick up the spice where the rat died; leave the ashes.
6. **Combine:** same colour onto each other until (4); drop the empty spice
   shakers.
7. **Full inventory:** out of the basement, bank the spices at Edgeville
   (the cat stays a follower), back down.
8. **Stop** when the bank and inventory together hold the chosen number of (4)
   spices.

Ironman-safe: everything is banked; only empty spice shakers are dropped and
ashes are left on the floor.

## Settings (GUI)

- **Stop at** [number] of [Any, Red, Yellow, Orange, Brown] spices (4), counted
  in the bank plus inventory. 0 = don't stop.
- The shared Antiban, General and Account tabs.

## To find out live (test session)

These aren't on the wiki; Julio stands in the basement with a cat while the
client is recorded (`record.py`), then each piece is built from what it shows.

1. The chat messages for a catch, a miss, and "can't reach the prey".
2. Where the drop lands: on the floor where the rat died, or elsewhere.
3. How the cat and the hell-rats look on screen, for both the cat and the
   hellcat form, and how to tell our cat apart from the rats (uptext,
   right-click menu).
4. Whether the basement is on the library's map, so walking and the position
   work down there.
5. The way out of the basement (object name and option).
6. Whether "Call follower" can bring a cat that wandered off back.
7. Whether looting works with the RuneLite Ground Items plugin's default
   settings, or by hovering the drop and reading the uptext.

## Sources

- https://oldschool.runescape.wiki/w/Hell-Rat
- https://oldschool.runescape.wiki/w/Basement_of_Doom
- https://oldschool.runescape.wiki/w/Trapdoor_(Basement_of_Doom)
- https://oldschool.runescape.wiki/w/Hellcat
- https://oldschool.runescape.wiki/w/Cat
- https://oldschool.runescape.wiki/w/Rat
- https://oldschool.runescape.wiki/w/Empty_spice_shaker
- Video, spices for spicy stew: https://www.youtube.com/watch?v=9HahvWmj3Zw
- Video, orange/red/brown/yellow spice: https://www.youtube.com/watch?v=WrsJfzqmHVQ
- Video, how to get a hellcat: https://www.youtube.com/watch?v=pKFvn_y6gYM
- Basement map (wiki image): https://oldschool.runescape.wiki/images/Basement_of_Doom.png
