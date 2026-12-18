# Sandglass

A calm, slightly psychedelic hourglass beside Claude Code: two lava lamps, one
above the other, in a frame of lacquered bases and metal pillars that slowly
cycles through the spectrum. It shows how Claude's work is going while you
wait.

## Reading it

- **Heat.** Both lamps share one heat. It builds while Claude thinks, holds
  while tools run, and fades while idle (it carries over between quick turns).
  Cold wax lies in a pool on each lamp's floor. Once warm, blobs let go, rise
  as teardrops, cool, and sink back to reheat. The liquid glows brighter the
  hotter the lamps are.
- **Top lamp: work queued.** Each remaining task is a blob of wax in its own
  colour. A bigger blob means a more complex task (a longer subject and
  description). Without a task list, one blob stands for the work in hand.
  Blobs that touch cling together, and their colours swirl where they meet.
- **Neck:** the task Claude is working on sinks into the funnel, and each tool
  call pinches a droplet off it that falls through the neck. When a task is
  done, the rest of its blob drips away.
- **Bottom lamp: work done.** It starts empty. Droplets settle into it and
  behave like the wax above. Wax of one colour fuses when it touches, so each
  task builds its own blob. Every droplet carries a twinkling fleck in the
  colour of what Claude was doing: read, search, edit, run, think, or other
  (each has its own hue).
- Whatever is still in the top lamp drips through when the turn ends. The
  bottom lamp keeps its wax across turns, slowly shrinking (faster when it's
  crowded), so recent work stays visible.
- **Under the glass:** one line of status, e.g. `2/5 tasks · editing`, then
  `done · 1m 12s`.

## Using it

Type `/sand` in any Claude Code session to open the pane. It opens on its own
only in very wide windows. It docks beside the chat in fullscreen mode, or sits
above the prompt otherwise.

## Install / update

Every Claude Code session loads the installed copy at
`%USERPROFILE%\.claude\mods\sandglass`, named in the `env` block of
`%USERPROFILE%\.claude\settings.json` (write your own user folder in full):

```json
"env": { "CLAUDE_CODE_PLUGIN_DIRS": "C:\\Users\\<you>\\.claude\\mods\\sandglass" }
```

This folder is the source. After editing, run:

```powershell
powershell -ExecutionPolicy Bypass -File .\sync.ps1
```

To turn it off everywhere, remove that `env` line.

## Files

| File | What it is |
| --- | --- |
| `hooks/register.tsx` | The whole mod: simulation, colours, hooks, pane |
| `hooks/hooks.json` | Points Claude Code at the module |
| `.claude-plugin/plugin.json` | Name, version, description |
| `tsconfig.json` | Type-checking against the engine's generated types |
| `sync.ps1` | Copies this folder to the installed copy and validates it |
