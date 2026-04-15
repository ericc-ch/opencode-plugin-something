# OpenCode TUI Plugin System Reference

Complete technical reference for extending the OpenCode Terminal UI through plugins.

---

## Table of Contents

1. [Overview](#overview)
2. [Configuration (tui.json)](#configuration-tuijson)
3. [Plugin Structure](#plugin-structure)
4. [TUI Plugin API](#tui-plugin-api)
5. [UI Slots System](#ui-slots-system)
6. [Routes & Navigation](#routes--navigation)
7. [Commands](#commands)
8. [Keyboard & Keybinds](#keyboard--keybinds)
9. [Events System](#events-system)
10. [Dialogs & Overlays](#dialogs--overlays)
11. [Backgrounds & Floating PiP](#backgrounds--floating-pip)
12. [Examples](#examples)

---

## Overview

The TUI plugin system allows extending OpenCode's terminal interface through:

- **npm packages** - Published packages with `exports["./tui"]` entrypoint
- **Local file plugins** - TypeScript/TSX files referenced by relative path
- **Theme-only packages** - Via `oc-themes` in package.json

Runtime characteristics:

- JSX-based rendering via `@opentui/solid`
- Event-driven architecture with reactive SolidJS primitives
- Plugin isolation with scoped cleanup (5-second disposal budget)
- Hot loading/unloading via Plugin Manager UI

---

## Configuration (tui.json)

Located at `.opencode/tui.json` (project-local) or global config directory.

### Complete Schema

```json
{
  "$schema": "https://opencode.ai/tui.json",
  "theme": "smoke-theme",
  "plugin": [
    "@acme/opencode-plugin@1.2.3",
    ["./plugins/demo.tsx", { "enabled": true, "label": "demo" }]
  ],
  "plugin_enabled": {
    "acme.demo": false
  },
  "keybinds": {
    "custom_action": "ctrl+shift+x"
  },
  "scroll_speed": 1.0,
  "scroll_acceleration": {
    "enabled": true
  },
  "diff_style": "auto",
  "mouse": true
}
```

### Schema Fields Reference

| Field                 | Type                      | Required | Description                                                                      |
| --------------------- | ------------------------- | -------- | -------------------------------------------------------------------------------- |
| `$schema`             | `string`                  | No       | Schema URL for IDE support. Use `"https://opencode.ai/tui.json"`                 |
| `theme`               | `string`                  | No       | Name of active theme. Must be installed via `api.theme.install()` or `oc-themes` |
| `plugin`              | `PluginSpec[]`            | No       | Array of plugin specifications to load                                           |
| `plugin_enabled`      | `Record<string, boolean>` | No       | Plugin ID → enabled state overrides                                              |
| `keybinds`            | `Record<string, string>`  | No       | Custom keybind definitions (overrides defaults)                                  |
| `scroll_speed`        | `number` (≥0.001)         | No       | TUI scroll speed multiplier. Default: system default                             |
| `scroll_acceleration` | `{ enabled: boolean }`    | No       | Enable smooth scroll acceleration. Default: enabled                              |
| `diff_style`          | `"auto" \| "stacked"`     | No       | Diff rendering: `auto` adapts to terminal width, `stacked` always single column  |
| `mouse`               | `boolean`                 | No       | Enable mouse capture. Default: `true`                                            |

### Plugin Spec Format

Plugin entries (`plugin` array) use `PluginSpec` type:

```typescript
type PluginSpec = string | [string, PluginOptions]

type PluginOptions = Record<string, unknown> // Arbitrary options passed to plugin
```

#### String Format (Simple)

```json
{
  "plugin": [
    "@acme/opencode-plugin",
    "@acme/opencode-plugin@1.2.3",
    "./plugins/my-plugin.tsx",
    "/absolute/path/plugin.ts",
    "file:///path/to/plugin.tsx"
  ]
}
```

#### Tuple Format (With Options)

```json
{
  "plugin": [
    [
      "./plugins/tui-smoke.tsx",
      {
        "enabled": true,
        "label": "workspace",
        "keybinds": {
          "modal": "ctrl+alt+m",
          "screen": "ctrl+alt+o",
          "home": "escape,ctrl+shift+h",
          "dialog_close": "escape,q"
        },
        "custom_option": "any value here"
      }
    ]
  ]
}
```

### Plugin Spec Types

| Format           | Example                        | Description                               |
| ---------------- | ------------------------------ | ----------------------------------------- |
| npm package      | `"@scope/plugin"`              | Latest version from registry              |
| npm with version | `"@scope/plugin@1.2.3"`        | Pinned to specific version                |
| relative path    | `"./plugins/my-plugin.tsx"`    | Resolved relative to `tui.json` directory |
| absolute path    | `"/home/user/plugin.ts"`       | Full filesystem path                      |
| file URL         | `"file:///path/to/plugin.tsx"` | Explicit file protocol                    |

### Plugin Options (`PluginOptions`)

Passed as second element in tuple format. These are **plugin-defined** - the schema accepts any `Record<string, unknown>`:

Common conventions:

| Option     | Type                     | Purpose                             |
| ---------- | ------------------------ | ----------------------------------- |
| `enabled`  | `boolean`                | Enable/disable this plugin instance |
| `label`    | `string`                 | Display name override               |
| `keybinds` | `Record<string, string>` | Keybind overrides for this plugin   |

Plugins can access options via:

```tsx
const tui: TuiPlugin = async (api, options, meta) => {
  // options is the second element of the tuple
  const enabled = options?.enabled !== false // Default true
  const label = options?.label ?? "default"
  const custom = options?.custom_option
}
```

### Plugin Enable/Disable Resolution

The final enabled state is resolved in order of priority (highest wins):

1. **Runtime KV state** - `api.kv.get("plugin_enabled")` from Plugin Manager toggles
2. **`plugin_enabled` object** in `tui.json` keyed by plugin ID
3. **Tuple `enabled` option** - `"enabled": false` in plugin options
4. **Default** - `true` (plugins enabled by default)

```json
{
  "plugin": [["./plugins/smoke.tsx", { "enabled": true }]],
  "plugin_enabled": {
    "tui-smoke": false // This wins - plugin is disabled
  }
}
```

### Resolution Rules

- **npm plugins**: Deduplicated by package name, higher-precedence config wins
- **file plugins**: Deduplicated by exact resolved file spec
- **File resolution**: `package.json` `main` NOT used for TUI path loading
- **Directory fallback**: `./plugin` → `./plugin/index.ts` when `package.json` missing
- **Target-exclusive**: A module exporting `server` cannot export `tui`, and vice versa

### Keybind Overrides (`keybinds`)

Top-level `keybinds` object overrides host keybinds:

```json
{
  "keybinds": {
    "app_exit": "ctrl+x q",
    "command_list": "ctrl+x ctrl+x",
    "input_submit": "ctrl+enter",
    "input_newline": "enter",
    "custom_plugin_action": "ctrl+shift+p"
  }
}
```

See [Keyboard & Keybinds](#keyboard--keybinds) section for all available keybind names.

### Configuration Files Location

Priority order (highest to lowest):

1. **System managed** (`/etc/opencode/` or `/Library/Application Support/opencode/`)
2. **Global user config** (`~/.config/opencode/` or `~/Library/Application Support/opencode/`)
3. **Project local** (`.opencode/tui.json` in worktree)

Configs merge with higher precedence overriding lower. Arrays concatenate, objects merge deeply.

### Available Keybind Names

All keybinds that can be overridden in `tui.json`:

#### Application

| Keybind                 | Default                   | Description                                     |
| ----------------------- | ------------------------- | ----------------------------------------------- |
| `leader`                | `ctrl+x`                  | Leader key for combinations (use as `<leader>`) |
| `app_exit`              | `ctrl+c,ctrl+d,<leader>q` | Exit the application                            |
| `editor_open`           | `<leader>e`               | Open external editor                            |
| `command_list`          | `ctrl+p`                  | List available commands                         |
| `plugin_manager`        | `none`                    | Open plugin manager dialog                      |
| `terminal_suspend`      | `ctrl+z`                  | Suspend terminal                                |
| `terminal_title_toggle` | `none`                    | Toggle terminal title                           |

#### Navigation & Scrolling

| Keybind                   | Default               | Description                       |
| ------------------------- | --------------------- | --------------------------------- |
| `messages_page_up`        | `pageup,ctrl+alt+b`   | Scroll messages up by page        |
| `messages_page_down`      | `pagedown,ctrl+alt+f` | Scroll messages down by page      |
| `messages_line_up`        | `ctrl+alt+y`          | Scroll messages up by line        |
| `messages_line_down`      | `ctrl+alt+e`          | Scroll messages down by line      |
| `messages_half_page_up`   | `ctrl+alt+u`          | Scroll messages up by half page   |
| `messages_half_page_down` | `ctrl+alt+d`          | Scroll messages down by half page |
| `messages_first`          | `ctrl+g,home`         | Navigate to first message         |
| `messages_last`           | `ctrl+alt+g,end`      | Navigate to last message          |
| `messages_next`           | `none`                | Navigate to next message          |
| `messages_previous`       | `none`                | Navigate to previous message      |
| `messages_last_user`      | `none`                | Navigate to last user message     |

#### Sessions

| Keybind                       | Default        | Description                  |
| ----------------------------- | -------------- | ---------------------------- |
| `session_new`                 | `<leader>n`    | Create a new session         |
| `session_list`                | `<leader>l`    | List all sessions            |
| `session_timeline`            | `<leader>g`    | Show session timeline        |
| `session_fork`                | `none`         | Fork session from message    |
| `session_rename`              | `ctrl+r`       | Rename session               |
| `session_delete`              | `ctrl+d`       | Delete session               |
| `session_share`               | `none`         | Share current session        |
| `session_unshare`             | `none`         | Unshare current session      |
| `session_interrupt`           | `escape`       | Interrupt current session    |
| `session_compact`             | `<leader>c`    | Compact the session          |
| `session_export`              | `<leader>x`    | Export session to editor     |
| `session_child_first`         | `<leader>down` | Go to first child session    |
| `session_child_cycle`         | `right`        | Go to next child session     |
| `session_child_cycle_reverse` | `left`         | Go to previous child session |
| `session_parent`              | `up`           | Go to parent session         |

#### Sidebar & UI

| Keybind            | Default     | Description                       |
| ------------------ | ----------- | --------------------------------- |
| `sidebar_toggle`   | `<leader>b` | Toggle sidebar                    |
| `scrollbar_toggle` | `none`      | Toggle session scrollbar          |
| `username_toggle`  | `none`      | Toggle username visibility        |
| `status_view`      | `<leader>s` | View status                       |
| `tool_details`     | `none`      | Toggle tool details visibility    |
| `display_thinking` | `none`      | Toggle thinking blocks visibility |
| `tips_toggle`      | `<leader>h` | Toggle tips on home screen        |

#### Models

| Keybind                        | Default     | Description                          |
| ------------------------------ | ----------- | ------------------------------------ |
| `model_list`                   | `<leader>m` | List available models                |
| `model_provider_list`          | `ctrl+a`    | Open provider list from model dialog |
| `model_favorite_toggle`        | `ctrl+f`    | Toggle model favorite status         |
| `model_cycle_recent`           | `f2`        | Next recently used model             |
| `model_cycle_recent_reverse`   | `shift+f2`  | Previous recently used model         |
| `model_cycle_favorite`         | `none`      | Next favorite model                  |
| `model_cycle_favorite_reverse` | `none`      | Previous favorite model              |
| `variant_cycle`                | `ctrl+t`    | Cycle model variants                 |
| `variant_list`                 | `none`      | List model variants                  |

#### Agents

| Keybind               | Default     | Description    |
| --------------------- | ----------- | -------------- |
| `agent_list`          | `<leader>a` | List agents    |
| `agent_cycle`         | `tab`       | Next agent     |
| `agent_cycle_reverse` | `shift+tab` | Previous agent |

#### Input/Prompt Editing

| Keybind                         | Default                                      | Description                    |
| ------------------------------- | -------------------------------------------- | ------------------------------ |
| `input_clear`                   | `ctrl+c`                                     | Clear input field              |
| `input_paste`                   | `ctrl+v`                                     | Paste from clipboard           |
| `input_submit`                  | `return`                                     | Submit input                   |
| `input_newline`                 | `shift+return,ctrl+return,alt+return,ctrl+j` | Insert newline                 |
| `input_move_left`               | `left,ctrl+b`                                | Move cursor left               |
| `input_move_right`              | `right,ctrl+f`                               | Move cursor right              |
| `input_move_up`                 | `up`                                         | Move cursor up                 |
| `input_move_down`               | `down`                                       | Move cursor down               |
| `input_select_left`             | `shift+left`                                 | Select left                    |
| `input_select_right`            | `shift+right`                                | Select right                   |
| `input_select_up`               | `shift+up`                                   | Select up                      |
| `input_select_down`             | `shift+down`                                 | Select down                    |
| `input_line_home`               | `ctrl+a`                                     | Move to start of line          |
| `input_line_end`                | `ctrl+e`                                     | Move to end of line            |
| `input_select_line_home`        | `ctrl+shift+a`                               | Select to start of line        |
| `input_select_line_end`         | `ctrl+shift+e`                               | Select to end of line          |
| `input_visual_line_home`        | `alt+a`                                      | Move to start of visual line   |
| `input_visual_line_end`         | `alt+e`                                      | Move to end of visual line     |
| `input_select_visual_line_home` | `alt+shift+a`                                | Select to start of visual line |
| `input_select_visual_line_end`  | `alt+shift+e`                                | Select to end of visual line   |
| `input_buffer_home`             | `home`                                       | Move to start of buffer        |
| `input_buffer_end`              | `end`                                        | Move to end of buffer          |
| `input_select_buffer_home`      | `shift+home`                                 | Select to start of buffer      |
| `input_select_buffer_end`       | `shift+end`                                  | Select to end of buffer        |
| `input_delete_line`             | `ctrl+shift+d`                               | Delete line                    |
| `input_delete_to_line_end`      | `ctrl+k`                                     | Delete to end of line          |
| `input_delete_to_line_start`    | `ctrl+u`                                     | Delete to start of line        |
| `input_backspace`               | `backspace,shift+backspace`                  | Backspace                      |
| `input_delete`                  | `ctrl+d,delete,shift+delete`                 | Delete character               |
| `input_undo`                    | `ctrl+-,super+z`                             | Undo in input                  |
| `input_redo`                    | `ctrl+.,super+shift+z`                       | Redo in input                  |
| `input_word_forward`            | `alt+f,alt+right,ctrl+right`                 | Move word forward              |
| `input_word_backward`           | `alt+b,alt+left,ctrl+left`                   | Move word backward             |
| `input_select_word_forward`     | `alt+shift+f,alt+shift+right`                | Select word forward            |
| `input_select_word_backward`    | `alt+shift+b,alt+shift+left`                 | Select word backward           |
| `input_delete_word_forward`     | `alt+d,alt+delete,ctrl+delete`               | Delete word forward            |
| `input_delete_word_backward`    | `ctrl+w,ctrl+backspace,alt+backspace`        | Delete word backward           |
| `history_previous`              | `up`                                         | Previous history item          |
| `history_next`                  | `down`                                       | Next history item              |

#### Message Actions

| Keybind                   | Default     | Description                   |
| ------------------------- | ----------- | ----------------------------- |
| `messages_copy`           | `<leader>y` | Copy message                  |
| `messages_undo`           | `<leader>u` | Undo message                  |
| `messages_redo`           | `<leader>r` | Redo message                  |
| `messages_toggle_conceal` | `<leader>h` | Toggle code block concealment |
| `stash_delete`            | `ctrl+d`    | Delete stash entry            |
| `theme_list`              | `<leader>t` | List available themes         |

### Keybind Syntax

Keybind strings use these formats:

```
"ctrl+o"                    // Single key with modifier
"escape"                    // Key name
"ctrl+shift+m"             // Multiple modifiers
"ctrl+h,escape"            // Multiple bindings (comma-separated)
"left,h"                   // Alternative keys (comma-separated)
"<leader>x"                // Leader key combo
"none"                     // Disabled
```

**Available key names:**

- Letters: `a` through `z`
- Numbers: `0` through `9`
- Function keys: `f1` through `f24`
- Navigation: `up`, `down`, `left`, `right`, `home`, `end`, `pageup`, `pagedown`
- Editing: `backspace`, `delete`, `insert`, `tab`, `return`, `enter`, `escape`
- Modifiers can be combined: `ctrl`, `alt` (meta), `shift`, `super` (cmd/windows)

### Migration from opencode.json

TUI settings previously in `opencode.json` under a `tui` key should move to dedicated `tui.json`:

```json
// OLD: opencode.json
{
  "tui": {
    "theme": "dark",
    "plugin": ["foo"]
  }
}

// NEW: tui.json
{
  "theme": "dark",
  "plugin": ["foo"]
}
```

Migration happens automatically on first run if `tui.json` doesn't exist.

---

## Plugin Structure

### Minimal Plugin Module

```tsx
/** @jsxImportSource @opentui/solid */
import type { TuiPlugin, TuiPluginModule } from "@opencode-ai/plugin/tui"

const tui: TuiPlugin = async (api, options, meta) => {
  // Plugin initialization logic
  api.command.register(() => [
    {
      title: "Demo",
      value: "demo.open",
      onSelect: () => api.route.navigate("demo"),
    },
  ])
}

const plugin: TuiPluginModule & { id: string } = {
  id: "acme.demo", // Required for file plugins
  tui,
}

export default plugin
```

### Package.json for npm Plugins

```json
{
  "name": "@acme/opencode-plugin",
  "type": "module",
  "exports": {
    "./tui": {
      "import": "./dist/tui.js",
      "config": { "compact": true }
    },
    "./server": {
      "import": "./dist/server.js"
    }
  },
  "engines": {
    "opencode": "^1.0.0"
  }
}
```

**Important**: Cannot export both `server` and `tui` from same module. Use separate entrypoints.

### Theme-Only Packages

No code required - just themes:

```json
{
  "name": "@acme/opencode-theme",
  "oc-themes": ["./themes/dark.json", "./themes/light.json"]
}
```

---

## TUI Plugin API

The `api` object passed to `tui(api, options, meta)`:

### App Info

```ts
api.app.version // string - OpenCode version
```

### Commands

```ts
// Register commands (returns unregister function)
const unregister = api.command.register(() => [
  {
    title: "My Command",
    value: "my.command",
    description: "Does something",
    category: "Custom",
    keybind: "ctrl+shift+m",
    suggested: true, // Show in suggested commands
    hidden: false, // Hide from command list (still matches keybind)
    enabled: true, // Can be dynamically disabled
    slash: {
      name: "mycmd",
      aliases: ["mc"],
    },
    onSelect: () => {},
  },
])

// Trigger command by value
api.command.trigger("my.command")

// Open command dialog
api.command.show()
```

**Note**: Later registrations win for duplicate `value`. Registrations are reactive.

### Routes

```ts
// Register custom routes
api.route.register([
  {
    name: "custom-route",
    render: ({ params }) => <MyScreen params={params} />
  }
])

// Navigate
api.route.navigate("custom-route", { tab: 0, count: 1 })

// Current route info
api.route.current  // { name: "home" } | { name: "session", params: {...} } | { name: string, params? }
```

**Reserved routes**: `home`, `session` (plugin routes use any other name)

### UI Components

```ts
// Built-in components
api.ui.Dialog          // Base dialog wrapper
api.ui.DialogAlert     // Alert dialog
api.ui.DialogConfirm   // Confirm dialog
api.ui.DialogPrompt    // Prompt dialog
api.ui.DialogSelect    // Select/options dialog
api.ui.Slot            // Render host or plugin slots
api.ui.Prompt          // Full prompt component

// Toast notifications
api.ui.toast({
  variant: "info" | "success" | "warning" | "error",
  title?: string,
  message: string,
  duration?: number  // ms
})

// Dialog stack control
api.ui.dialog.replace(renderFn, onClose?)  // Replace current dialog
api.ui.dialog.clear()                      // Close all dialogs
api.ui.dialog.setSize("medium" | "large" | "xlarge")
api.ui.dialog.size    // readonly
api.ui.dialog.depth   // readonly - stack depth
api.ui.dialog.open    // readonly - boolean
```

### Keybinds

```ts
// Match key against a keybind string
api.keybind.match("ctrl+o", evt) // boolean

// Print keybind for display
api.keybind.print("app_exit") // "ctrl+x q" (with <leader> resolved)

// Create plugin-local keybind set
const bind = api.keybind.create(
  {
    // defaults
    open: "ctrl+o",
    close: "escape",
  },
  options?.keybinds, // user overrides from config
)

// Usage
bind.all // Record<string, string> - frozen
bind.get("open") // Resolves to actual keybind string
bind.match("open", evt)
bind.print("open")
```

### State & Config

```ts
// Live TUI config (frozen view)
api.tuiConfig

// Key-value store (not plugin-namespaced)
api.kv.get("key")
api.kv.get("key", fallback)
api.kv.set("key", value)
api.kv.ready // boolean

// Live host state
api.state.ready // boolean
api.state.config // SdkConfig
api.state.provider // Provider[]
api.state.path // { state, config, worktree, directory }
api.state.vcs?.branch // git branch
api.state.session.count() // number
api.state.session.diff(sessionID) // TuiSidebarFileItem[]
api.state.session.todo(sessionID) // TuiSidebarTodoItem[]
api.state.session.messages(sessionID)
api.state.session.status(sessionID)
api.state.session.permission(sessionID)
api.state.session.question(sessionID)
api.state.part(messageID) // Part[]
api.state.lsp() // TuiSidebarLspItem[]
api.state.mcp() // TuiSidebarMcpItem[]
```

### Theme

```ts
api.theme.current // TuiThemeCurrent - all color tokens
api.theme.selected // string - current theme name
api.theme.has(name) // boolean - check if installed
api.theme.set(name) // boolean - switch theme
api.theme.install("./my-theme.json") // Promise<void>
api.theme.mode() // "dark" | "light"
api.theme.ready // boolean
```

### Events

```ts
// Subscribe to events (returns unsubscribe function)
const unsub = api.event.on("session.created", (event) => {
  console.log(event.properties.sessionID)
})

// Cleanup on dispose
api.lifecycle.onDispose(() => unsub())
```

### Renderer

```ts
api.renderer // CliRenderer - low-level terminal access

// Post-processing effects
api.renderer.addPostProcessFn((buffer) => modifiedBuffer)
api.renderer.removePostProcessFn(fn)
```

### Slots

```ts
// Register slot content (returns slot plugin ID like "pluginId:0")
api.slots.register({
  order: 100,  // Lower = earlier in list
  slots: {
    home_logo(ctx, props) {
      return <box>...</box>
    },
    sidebar_content(ctx, props) {
      return <CustomContent />
    }
  }
})

// Render slots from JSX
<api.ui.Slot name="home_logo" />
<api.ui.Slot name="custom_slot" mode="single_winner" />
```

### Plugin Control

```ts
// List all plugins
api.plugins.list()  // TuiPluginStatus[]

// Activate/deactivate
api.plugins.activate(id)    // Promise<boolean>
api.plugins.deactivate(id)  // Promise<boolean>

// Runtime add (load without config change)
api.plugins.add("./plugins/new.tsx")  // Promise<boolean>

// Install from npm
api.plugins.install("@scope/plugin", { global?: boolean })
// Returns: { ok: true, dir, tui } | { ok: false, message, missing? }
```

### Lifecycle

```ts
// Abort signal - triggered before cleanup
api.lifecycle.signal // AbortSignal

// Register cleanup
const unregister = api.lifecycle.onDispose(async () => {
  await cleanup()
})
```

### Metadata

The `meta` parameter provides:

```ts
meta.id // string - resolved plugin ID
meta.source // "file" | "npm" | "internal"
meta.spec // string - original spec
meta.target // string - resolved target
meta.state // "first" | "updated" | "same"
meta.requested // string? - npm requested version
meta.version // string? - installed version
meta.modified // number? - file mtime
meta.first_time // number - timestamp
meta.last_time // number - timestamp
meta.time_changed // number
meta.load_count // number
meta.fingerprint // string
```

---

## UI Slots System

### Host-Defined Slots

| Slot                   | Props                                                   | Mode            | Description                      |
| ---------------------- | ------------------------------------------------------- | --------------- | -------------------------------- |
| `app`                  | `{}`                                                    | default         | Root overlay (renders above all) |
| `home_logo`            | `{}`                                                    | `replace`       | Home screen logo/art             |
| `home_prompt`          | `{ workspace_id?, ref? }`                               | `replace`       | Main input prompt                |
| `home_prompt_right`    | `{ workspace_id? }`                                     | default         | Right side of home prompt        |
| `home_bottom`          | `{}`                                                    | default         | Content below prompt             |
| `home_footer`          | `{}`                                                    | `single_winner` | Bottom status bar                |
| `session_prompt`       | `{ session_id, visible?, disabled?, on_submit?, ref? }` | `replace`       | Session input prompt             |
| `session_prompt_right` | `{ session_id }`                                        | default         | Right side of session prompt     |
| `sidebar_title`        | `{ session_id, title, share_url? }`                     | `single_winner` | Session title in sidebar         |
| `sidebar_content`      | `{ session_id }`                                        | default         | Main sidebar content area        |
| `sidebar_footer`       | `{ session_id }`                                        | `single_winner` | Sidebar bottom area              |

### Slot Modes

- **`replace`**: Last registered plugin wins completely
- **`single_winner`**: Only one plugin's content renders
- **default**: All registered content stacks in order

### Slot Context

```ts
type TuiSlotContext = {
  theme: TuiTheme
}
```

### Custom Slots

Plugins can define custom slots:

```tsx
// Register custom slot
api.slots.register({
  slots: {
    my_custom_slot(ctx, props) {
      return <box>...</box>
    }
  }
})

// Render it elsewhere
<api.ui.Slot name="my_custom_slot" customProp={value} />
```

### Internal Plugin Order

Sidebar content order:

- `100` - context
- `200` - mcp
- `300` - lsp
- `400` - todo
- `500` - files

Use `order` < 100 for above, > 500 for below.

---

## Routes & Navigation

### Route Types

```ts
type TuiRouteCurrent =
  | { name: "home" }
  | { name: "session"; params: { sessionID; initialPrompt? } }
  | { name: string; params?: Record<string, unknown> }
```

### Creating Routes

```tsx
api.route.register([
  {
    name: "my-screen",
    render: ({ params }) => <Screen tab={params?.tab ?? 0} count={params?.count ?? 0} />,
  },
  {
    name: "my-modal",
    render: ({ params }) => <ModalView {...params} />,
  },
])
```

### Navigation Patterns

```ts
// Simple navigation
api.route.navigate("home")

// With state params (persisted in URL)
api.route.navigate("my-screen", { tab: 1, count: 5 })

// Read current params
const current = api.route.current
if (current.name === "my-screen") {
  const tab = current.params?.tab ?? 0
}
```

### Route Keyboard Handling

```tsx
const Screen = (props: { api: TuiPluginApi }) => {
  useKeyboard((evt) => {
    // Only handle when this route is active
    if (props.api.route.current.name !== "my-screen") return

    // Block events from reaching other handlers
    if (shouldBlock) {
      evt.preventDefault()
      evt.stopPropagation()
      return
    }

    // Handle specific keys
    if (props.api.keybind.match("app_exit", evt)) {
      evt.preventDefault()
      props.api.route.navigate("home")
    }
  })

  return <box>...</box>
}
```

---

## Commands

### Command Structure

```ts
type TuiCommand = {
  title: string // Display name
  value: string // Unique identifier
  description?: string // Help text
  category?: string // Grouping
  keybind?: string // e.g., "ctrl+shift+m"
  suggested?: boolean // Show in suggested commands
  hidden?: boolean // Hide from lists (still matches keybind)
  enabled?: boolean // Can be disabled dynamically
  slash?: {
    name: string // /commandname
    aliases?: string[] // /alias1, /alias2
  }
  onSelect?: () => void // Action
}
```

### Registration

```ts
api.command.register(() => {
  const current = api.route.current

  return [
    {
      title: "Open My View",
      value: "my.open",
      category: "Custom",
      keybind: "ctrl+shift+o",
      slash: { name: "myview", aliases: ["mv"] },
      enabled: current.name !== "my-view",
      onSelect: () => api.route.navigate("my-view"),
    },
    {
      title: "My Toast",
      value: "my.toast",
      category: "Custom",
      onSelect: () => {
        api.ui.toast({
          variant: "success",
          message: "It works!",
        })
      },
    },
  ]
})
```

**Important**: Return array from callback function for reactivity.

### Command Precedence

Later registrations win for:

- Duplicate `value` strings
- Keybind conflicts

Use this to override built-in commands.

---

## Keyboard & Keybinds

### useKeyboard Hook

```tsx
import { useKeyboard } from "@opentui/solid"

const MyComponent = () => {
  useKeyboard((evt) => {
    // Event structure
    evt.name // string - key name
    evt.ctrl // boolean
    evt.meta // boolean (alt)
    evt.shift // boolean
    evt.super // boolean (cmd/windows)
    evt.leader // boolean - if after leader key

    // Control methods
    evt.preventDefault()
    evt.stopPropagation()

    // Check state
    evt.defaultPrevented // boolean
  })

  return <box>...</box>
}
```

### Event Order & Bubbling

Keyboard events flow through handlers in this order:

1. **Dialog stack** (if `dialog.open`)
2. **Active route's `useKeyboard`**
3. **Plugin slots** (`app` slot, etc.)
4. **Command keybind matching**
5. **Host app handlers**

Handlers can stop propagation:

```tsx
useKeyboard((evt) => {
  if (myCondition) {
    evt.preventDefault()
    evt.stopPropagation()
    return
  }
})
```

### Checking Default Prevention

```tsx
useKeyboard((evt) => {
  // Respect handlers that ran before
  if (evt.defaultPrevented) return

  // Your handling
})
```

### Host Keybind Override

```ts
// Override built-in "app_exit" command
api.command.register(() => [
  {
    title: "Custom Exit",
    value: "app.exit", // Same value - wins due to later registration
    keybind: "ctrl+x q",
    onSelect: () => {
      // Custom exit logic instead of default
      api.route.navigate("home")
    },
  },
])
```

### Plugin-Local Keybinds

```ts
const bind = api.keybind.create(
  {
    modal: "ctrl+shift+m",
    screen: "ctrl+shift+o",
    home: "escape,ctrl+h",
    left: "left,h",
    right: "right,l",
    up: "up,k",
    down: "down,j",
  },
  options?.keybinds, // User overrides from tui.json
)

// Usage in component
useKeyboard((evt) => {
  if (bind.match("modal", evt)) {
    evt.preventDefault()
    evt.stopPropagation()
    api.route.navigate("my-modal")
    return
  }

  if (bind.match("home", evt)) {
    evt.preventDefault()
    api.route.navigate("home")
    return
  }
})
```

### Conditional Blocking Pattern

```tsx
const Screen = (props: { api: TuiPluginApi; keys: TuiKeybindSet }) => {
  useKeyboard((evt) => {
    // Guard: only when our route is active
    if (props.api.route.current.name !== props.routeName) return

    // Guard: respect dialog state
    if (props.api.ui.dialog.open) {
      // Allow dialog_close to work
      if (props.keys.match("dialog_close", evt)) return

      // Block everything else
      evt.preventDefault()
      evt.stopPropagation()
      return
    }

    // Your key handling
    if (props.keys.match("action", evt)) {
      evt.preventDefault()
      evt.stopPropagation()
      doAction()
    }
  })

  return <box>...</box>
}
```

### Keybind Syntax

```
"ctrl+o"           // Ctrl+O
"escape"           // Escape key
"ctrl+shift+m"     // Ctrl+Shift+M
"ctrl+h,escape"    // Multiple bindings (comma-separated)
"left,h"           // Arrow or vim-style
"leader+x"         // After leader key (ctrl+x default)
```

---

## Events System

### Subscribing to Events

```ts
const unsubscribe = api.event.on("session.created", (event) => {
  console.log("New session:", event.properties.sessionID)
})

// Cleanup
api.lifecycle.onDispose(() => unsubscribe())
```

### Event Types Reference

| Event                           | Properties                                       | Description                            |
| ------------------------------- | ------------------------------------------------ | -------------------------------------- |
| `project.updated`               | `Project`                                        | Project metadata changed               |
| `server.instance.disposed`      | `{ directory }`                                  | Server instance closed                 |
| `installation.updated`          | `{ version }`                                    | OpenCode updated                       |
| `installation.update-available` | `{ version }`                                    | Update available                       |
| `server.connected`              | `{}`                                             | Connected to server                    |
| `global.disposed`               | `{}`                                             | Global cleanup                         |
| `file.edited`                   | `{ file }`                                       | File was edited                        |
| `file.watcher.updated`          | `{ file, event }`                                | File watcher event (add/change/unlink) |
| `lsp.client.diagnostics`        | `{ serverID, path }`                             | LSP diagnostics                        |
| `lsp.updated`                   | `{}`                                             | LSP status changed                     |
| `message.part.delta`            | `{ sessionID, messageID, partID, field, delta }` | Streaming content                      |
| `permission.asked`              | `PermissionRequest`                              | Permission request shown               |
| `permission.replied`            | `{ sessionID, requestID, reply }`                | Permission resolved                    |
| `session.diff`                  | `{ sessionID, files[], snapshot }`               | File changes in session                |
| `session.error`                 | `{ sessionID, error }`                           | Session error occurred                 |
| `question.asked`                | `{ sessionID, questionID, question }`            | Question shown                         |
| `question.replied`              | `{ sessionID, questionID, reply }`               | Question answered                      |
| `question.rejected`             | `{ sessionID, questionID, message }`             | Question rejected                      |
| `todo.updated`                  | `{ sessionID, todoID, content, status }`         | Todo changed                           |
| `session.status`                | `{ sessionID, status }`                          | Session status changed                 |
| `session.idle`                  | `{ sessionID }`                                  | Session went idle                      |
| `session.compacted`             | `{ sessionID }`                                  | Session was compacted                  |
| `tui.prompt.append`             | `{ text }`                                       | Text appended to prompt                |
| `tui.command.execute`           | `{ command }`                                    | Command executed                       |
| `tui.toast.show`                | `{ title?, message, variant, duration? }`        | Toast shown                            |
| `tui.session.select`            | `{ sessionID }`                                  | Session selected                       |
| `mcp.tools.changed`             | `{ server }`                                     | MCP tools changed                      |
| `mcp.browser.open.failed`       | `{ mcpName, url }`                               | Browser open failed                    |
| `command.executed`              | `{ name, sessionID, arguments, messageID }`      | Command logged                         |
| `vcs.branch.updated`            | `{ branch? }`                                    | Git branch changed                     |
| `worktree.ready`                | `{ name, branch }`                               | Worktree ready                         |
| `worktree.failed`               | `{ name }`                                       | Worktree failed                        |
| `workspace.ready`               | `{ workspaceID }`                                | Workspace ready                        |
| `workspace.failed`              | `{ workspaceID }`                                | Workspace failed                       |
| `workspace.status`              | `{ workspaceID, status }`                        | Workspace status                       |
| `message.updated`               | `{ sessionID, messageID }`                       | Message updated                        |
| `message.removed`               | `{ sessionID, messageID }`                       | Message deleted                        |
| `message.part.updated`          | `{ sessionID, messageID, partID }`               | Part updated                           |
| `message.part.removed`          | `{ sessionID, messageID, partID }`               | Part deleted                           |
| `session.created`               | `{ sessionID }`                                  | Session created                        |
| `session.updated`               | `{ sessionID }`                                  | Session updated                        |
| `session.deleted`               | `{ sessionID }`                                  | Session deleted                        |

### Reactive Event Handling

```tsx
import { createSignal, createEffect } from "solid-js"

const MyComponent = () => {
  const [messages, setMessages] = createSignal([])

  createEffect(() => {
    const unsub = api.event.on("message.part.delta", (evt) => {
      if (evt.properties.sessionID === currentSession()) {
        // Handle streaming content
      }
    })

    api.lifecycle.onDispose(() => unsub())
  })

  return <box>...</box>
}
```

---

## Dialogs & Overlays

### Built-in Dialog Components

```tsx
// Alert
api.ui.DialogAlert({
  title: "Warning",
  message: "Something happened",
  onConfirm: () => {},
})

// Confirm
api.ui.DialogConfirm({
  title: "Confirm",
  message: "Are you sure?",
  onConfirm: () => {},
  onCancel: () => {},
})

// Prompt
api.ui.DialogPrompt({
  title: "Input",
  description: () => <text>Enter value:</text>,
  placeholder: "Type here...",
  value: "default",
  busy: false,
  busyText: "Processing...",
  onConfirm: (value) => {},
  onCancel: () => {},
})

// Select
api.ui.DialogSelect({
  title: "Choose",
  options: [
    { title: "Option 1", value: 1, description: "First option" },
    { title: "Option 2", value: 2, disabled: true },
  ],
  current: 1,
  onSelect: (option) => {},
})
```

### Dialog Stack Control

```ts
// Replace current dialog
api.ui.dialog.replace(() => (
  <api.ui.Dialog onClose={() => api.ui.dialog.clear()}>
    <box>Custom content</box>
  </api.ui.Dialog>
))

// Set dialog size
api.ui.dialog.setSize("large")  // medium | large | xlarge

// Check state
if (api.ui.dialog.open) {
  console.log("Dialog depth:", api.ui.dialog.depth)
}

// Clear all
api.ui.dialog.clear()
```

### Custom Dialog Pattern

```tsx
const showCustomDialog = (api: TuiPluginApi) => {
  api.ui.dialog.setSize("medium")
  api.ui.dialog.replace(() => (
    <api.ui.Dialog onClose={() => api.ui.dialog.clear()}>
      <box padding={2} flexDirection="column" gap={1}>
        <text fg={api.theme.current.text}>
          <b>Custom Dialog</b>
        </text>
        <text fg={api.theme.current.textMuted}>Press escape to close</text>
        <box flexDirection="row" gap={1}>
          <button onClick={() => api.ui.dialog.clear()}>Close</button>
        </box>
      </box>
    </api.ui.Dialog>
  ))
}
```

### Dialog Keyboard Handling

Dialogs use `zIndex={3000}`. For custom overlays, match or exceed:

```tsx
<box
  position="absolute"
  zIndex={3000} // Same as dialogs
  width={dim().width}
  height={dim().height}
  backgroundColor={RGBA.fromInts(0, 0, 0, 150)} // Backdrop
>
  {/* Dialog content */}
</box>
```

---

## Backgrounds & Floating PiP

### Background Replacement Strategy

The `app` slot renders above all content. For true backgrounds, use lower zIndex:

```tsx
api.slots.register({
  slots: {
    app(ctx) {
      const dim = useTerminalDimensions()

      return (
        <box
          position="absolute"
          zIndex={1} // Below main UI (prompts use 1000, dialogs 3000)
          width={dim().width}
          height={dim().height}
          left={0}
          top={0}
        >
          {/* Background layer */}
          <box
            width="100%"
            height="100%"
            backgroundColor={RGBA.fromInts(20, 20, 30)} // Dark blue-black
          >
            {/* ASCII art, patterns, or effects */}
            <text>Background content</text>
          </box>
        </box>
      )
    },
  },
})
```

### Floating PiP Implementation

```tsx
const PiP = (props: { api: TuiPluginApi }) => {
  const dim = useTerminalDimensions()

  // Persistent position
  const [x, setX] = createSignal(props.api.kv.get("pip-x", 5))
  const [y, setY] = createSignal(props.api.kv.get("pip-y", 5))

  return (
    <box
      position="absolute"
      zIndex={2000} // Above content, below dialogs
      left={x()}
      top={y()}
      width={40}
      height={12}
      backgroundColor={props.api.theme.current.backgroundPanel}
      border
      borderColor={props.api.theme.current.border}
    >
      {/* Draggable header */}
      <box
        height={1}
        backgroundColor={props.api.theme.current.backgroundElement}
        onMouseDown={(evt) => {
          // Start drag logic
        }}
      >
        <text>PiP Window</text>
      </box>

      {/* Content */}
      <box flexGrow={1} padding={1}>
        <text>Content here</text>
      </box>
    </box>
  )
}
```

### Post-Processing Effects

Add effects that modify the rendered buffer:

```tsx
const tui: TuiPlugin = async (api, options) => {
  const { RGBA, VignetteEffect } = await import("@opentui/core")

  const fx = new VignetteEffect(0.35)
  const postProcess = fx.apply.bind(fx)

  api.renderer.addPostProcessFn(postProcess)

  api.lifecycle.onDispose(() => {
    api.renderer.removePostProcessFn(postProcess)
  })
}
```

### Z-Index Reference

| Layer           | zIndex | Use                |
| --------------- | ------ | ------------------ |
| Background      | 1      | Custom backgrounds |
| Main content    | 10-100 | Routes, components |
| Prompt          | 1000   | Input areas        |
| PiP / overlays  | 2000   | Floating windows   |
| Dialog backdrop | 3000   | Modal overlay      |
| Dialog content  | 3000   | Modal windows      |
| Tooltip / toast | 4000+  | Notifications      |

---

## Examples

### Complete Plugin: Background + PiP + Commands

```tsx
/** @jsxImportSource @opentui/solid */
import { useKeyboard, useTerminalDimensions } from "@opentui/solid"
import { RGBA } from "@opentui/core"
import { createSignal } from "solid-js"
import type { TuiPlugin, TuiPluginModule, TuiKeybindSet } from "@opencode-ai/plugin/tui"

const bind = {
  toggle: "ctrl+shift+p",
  move: "ctrl+shift+m",
  close: "escape",
}

const PiP = (props: { api: TuiPluginApi; keys: TuiKeybindSet }) => {
  const dim = useTerminalDimensions()
  const [visible, setVisible] = createSignal(true)
  const [x, setX] = createSignal(props.api.kv.get("pip-x", 5))
  const [y, setY] = createSignal(props.api.kv.get("pip-y", 5))

  useKeyboard((evt) => {
    if (!visible()) return
    if (props.api.ui.dialog.open) return

    if (props.keys.match("close", evt)) {
      evt.preventDefault()
      setVisible(false)
      return
    }

    if (props.keys.match("move", evt)) {
      evt.preventDefault()
      // Cycle positions
      const nextX = (x() + 10) % (dim().width - 40)
      const nextY = (y() + 5) % (dim().height - 12)
      setX(nextX)
      setY(nextY)
      props.api.kv.set("pip-x", nextX)
      props.api.kv.set("pip-y", nextY)
    }
  })

  if (!visible()) return null

  return (
    <box
      position="absolute"
      zIndex={2000}
      left={x()}
      top={y()}
      width={40}
      height={12}
      backgroundColor={props.api.theme.current.backgroundPanel}
      border
      borderColor={props.api.theme.current.border}
    >
      <box padding={1} flexDirection="column" gap={1}>
        <text fg={props.api.theme.current.text}>
          <b>PiP Demo</b>
        </text>
        <text fg={props.api.theme.current.textMuted}>{props.keys.print("move")} to move</text>
        <text fg={props.api.theme.current.textMuted}>{props.keys.print("close")} to close</text>
      </box>
    </box>
  )
}

const tui: TuiPlugin = async (api, options, meta) => {
  // Create keybind set with user overrides
  const keys = api.keybind.create(bind, options?.keybinds)

  // Register background slot
  api.slots.register({
    slots: {
      app(ctx) {
        return <PiP api={api} keys={keys} />
      },
    },
  })

  // Register commands
  api.command.register(() => [
    {
      title: "Toggle PiP",
      value: "pip.toggle",
      keybind: keys.get("toggle"),
      category: "Demo",
      onSelect: () => {
        // Toggle logic via KV or signal
        api.ui.toast({
          variant: "info",
          message: "PiP toggled",
        })
      },
    },
  ])
}

export default {
  id: "demo.pip",
  tui,
} satisfies TuiPluginModule & { id: string }
```

### Slot Override: Custom Home Logo

```tsx
api.slots.register({
  slots: {
    home_logo(ctx) {
      const art = ["  ████  ", " ██  ██ ", "████████", "██  ██  ", "██   ██ "]

      return (
        <box flexDirection="column">
          {art.map((line, i) => (
            <text fg={i === 2 ? ctx.theme.current.accent : ctx.theme.current.text}>{line}</text>
          ))}
        </box>
      )
    },
  },
})
```

### Custom Route with Full Keyboard Control

```tsx
const Screen = (props: { api: TuiPluginApi; keys: TuiKeybindSet; route: string }) => {
  const [count, setCount] = createSignal(0)
  const dim = useTerminalDimensions()

  useKeyboard((evt) => {
    // Guard: only when this route is active
    if (props.api.route.current.name !== props.route) return

    // Guard: respect dialogs
    if (props.api.ui.dialog.open) {
      if (props.keys.match("close", evt)) {
        evt.preventDefault()
        props.api.ui.dialog.clear()
      }
      return
    }

    // Navigation
    if (props.keys.match("home", evt)) {
      evt.preventDefault()
      evt.stopPropagation()
      props.api.route.navigate("home")
      return
    }

    // App actions
    if (props.keys.match("increment", evt)) {
      evt.preventDefault()
      setCount((c) => c + 1)
      return
    }

    if (props.keys.match("decrement", evt)) {
      evt.preventDefault()
      setCount((c) => c - 1)
      return
    }

    // Block all other keys
    evt.preventDefault()
    evt.stopPropagation()
  })

  return (
    <box
      width={dim().width}
      height={dim().height}
      backgroundColor={props.api.theme.current.background}
    >
      <box padding={2} flexDirection="column" gap={1}>
        <text fg={props.api.theme.current.text}>
          <b>Custom Route</b>
        </text>
        <text fg={props.api.theme.current.textMuted}>Count: {count()}</text>
        <text fg={props.api.theme.current.textMuted}>
          {props.keys.print("increment")}/{props.keys.print("decrement")} to count
        </text>
        <text fg={props.api.theme.current.textMuted}>{props.keys.print("home")} for home</text>
      </box>
    </box>
  )
}

// Register route
api.route.register([
  {
    name: "custom-counter",
    render: ({ params }) => <Screen api={api} keys={keys} route="custom-counter" />,
  },
])
```

### Event-Driven Plugin

```tsx
const tui: TuiPlugin = async (api, options, meta) => {
  let sessionCount = 0

  // Track session creation
  const unsub1 = api.event.on("session.created", (evt) => {
    sessionCount++
    api.ui.toast({
      variant: "info",
      message: `Session #${sessionCount} created`,
    })
  })

  // Track file edits
  const unsub2 = api.event.on("file.edited", (evt) => {
    console.log("File edited:", evt.properties.file)
  })

  // Cleanup on disposal
  api.lifecycle.onDispose(() => {
    unsub1()
    unsub2()
  })
}
```

---

## Troubleshooting

### Plugin Not Loading

1. Check `tui.json` syntax is valid JSON
2. Verify plugin `id` is set for file plugins
3. Check `enabled` is not `false` in tuple options
4. Look at console output for load errors
5. Verify file path is correct relative to tui.json

### Keyboard Not Working

1. Check `api.route.current.name` matches your route
2. Ensure `evt.preventDefault()` is called
3. Verify no earlier handler called `stopPropagation()`
4. Check `evt.defaultPrevented` before handling
5. Ensure `useKeyboard` is inside the component, not outside

### Slots Not Rendering

1. Verify slot name matches host slots exactly
2. Check return value is valid JSX (not `undefined`)
3. For custom slots, ensure `api.ui.Slot` is used to render
4. Check slot mode doesn't conflict with other plugins

### Styles Not Applied

1. Use `ctx.theme.current` for colors (not hardcoded)
2. Verify `/** @jsxImportSource @opentui/solid */` pragma
3. Check CSS properties are valid (camelCase in JSX)

---

## Quick Reference

### Imports

```tsx
/** @jsxImportSource @opentui/solid */
import { useKeyboard, useTerminalDimensions } from "@opentui/solid"
import { RGBA } from "@opentui/core"
import { createSignal, createEffect } from "solid-js"
import type { TuiPlugin, TuiPluginModule } from "@opencode-ai/plugin/tui"
```

### Common Patterns

```tsx
// Guard pattern
if (api.route.current.name !== "my-route") return
if (api.ui.dialog.open) return
if (evt.defaultPrevented) return

// Event blocking
evt.preventDefault()
evt.stopPropagation()

// Cleanup
api.lifecycle.onDispose(() => {
  /* cleanup */
})

// KV persistence
const value = api.kv.get("key", defaultValue)
api.kv.set("key", newValue)

// Theme colors
const { text, background, accent } = api.theme.current
```

---

_Document generated from OpenCode TUI plugin system exploration._
