# Sandglass

A calm, slightly psychedelic hourglass beside Claude Code that shows how Claude's work is going while you wait. Two
lava lamps sit one above the other: the top holds the work still queued, the bottom fills with the work done, and
the wax heats up while Claude thinks.

![The hourglass mid-turn: a task's wax dripping through the neck into the finished work below](docs/screenshot.png)

## Install

Sandglass is a Claude Code mod. These steps are for Windows; `%USERPROFILE%` is your user folder.

1. On this repository's page, click **Code**, then **Download ZIP**.
2. Right-click the zip, choose **Extract All...**, then **Extract**.
3. Make the folder `%USERPROFILE%\.claude\mods\sandglass` and copy everything from the extracted folder into it
   (the `hooks` and `.claude-plugin` folders sit directly inside `sandglass`).
4. Open `%USERPROFILE%\.claude\settings.json` in a text editor and add this line inside its `"env"` block, with your
   own user folder written in full:
   `"CLAUDE_CODE_PLUGIN_DIRS": "C:\\Users\\<you>\\.claude\\mods\\sandglass"`.
   If that line is already there, add `;` and the new path to the end of its value instead.
5. Start a new Claude Code session and type `/sand`.

Updates: download the new zip and copy its files over the old ones. Open sessions pick up the change by themselves.

Uninstall: remove the Sandglass path from `CLAUDE_CODE_PLUGIN_DIRS` (or the whole line if it is the only one), then
delete `%USERPROFILE%\.claude\mods\sandglass`.

## Usage

Type `/sand` to open the pane. It docks beside the chat in fullscreen mode and sits above the prompt otherwise. How to
read it:

- **Heat:** builds while Claude thinks, holds while tools run, fades while idle. Warm wax lets go of each lamp's
  floor, rises, cools and sinks back; cold wax lies in a pool.
- **Top lamp:** each task still to do is a blob in its own colour, bigger for a bigger task. Without a task list, one
  blob stands for the work in hand.
- **Neck:** each tool call pinches a droplet off the current task's blob. When a task is done, the rest of it drips
  away, and whatever is left at the end of the turn drips through too.
- **Bottom lamp:** droplets of one colour fuse into that task's blob. Each carries a twinkling fleck in the colour of
  what Claude was doing (read, search, edit, run, think or other). The wax shrinks slowly, so recent work stays.
- **Under the glass:** one status line, such as `2/5 tasks · editing`, then `done · 1m 12s`.

| Command | Action |
|---|---|
| `/sand` | Open the pane |

## Known limits

- Made and tested on Windows. Other systems should work but have not been tried.
- Drawn with text-cell pixels so it works in any terminal, including the classic Windows console (on purpose).
- Opens on its own only in very wide windows; otherwise type `/sand`.
- Below about 19 columns wide the glass is too cramped to read.
- No automatic updates.
