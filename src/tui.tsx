/** @jsxImportSource @opentui/solid */
import { useKeyboard, useTerminalDimensions } from "@opentui/solid"
import { createSignal } from "solid-js"
import type {
  TuiKeybindSet,
  TuiPlugin,
  TuiPluginApi,
  TuiPluginModule,
} from "@opencode-ai/plugin/tui"

// Keybind configuration
const bind = {
  open: "ctrl+shift+d",
  home: "escape,ctrl+h",
  up: "up,k",
  down: "down,j",
  reset: "r",
}

// Simple Counter Screen Component
const CounterScreen = (props: { api: TuiPluginApi; keys: TuiKeybindSet; route: string }) => {
  const dim = useTerminalDimensions()
  const [count, setCount] = createSignal<number>(0)

  useKeyboard((evt) => {
    // Only handle when this route is active
    if (props.api.route.current.name !== props.route) return

    // Don't handle if a dialog is open
    if (props.api.ui.dialog.open) return

    // Go home
    if (props.keys.match("home", evt)) {
      evt.preventDefault()
      evt.stopPropagation()
      props.api.route.navigate("home")
      return
    }

    // Increment
    if (props.keys.match("up", evt)) {
      evt.preventDefault()
      evt.stopPropagation()
      setCount((c: number) => c + 1)
      return
    }

    // Decrement
    if (props.keys.match("down", evt)) {
      evt.preventDefault()
      evt.stopPropagation()
      setCount((c: number) => c - 1)
      return
    }

    // Reset
    if (props.keys.match("reset", evt)) {
      evt.preventDefault()
      evt.stopPropagation()
      setCount(0)
      return
    }
  })

  const theme = props.api.theme.current

  return (
    <box
      width={dim().width}
      height={dim().height}
      backgroundColor={theme.background}
      flexDirection="column"
      padding={2}
    >
      <box flexDirection="row" justifyContent="space-between" paddingBottom={1}>
        <text fg={theme.text}>
          <b>🔥 Doom Counter</b>
        </text>
        <text fg={theme.textMuted}>{props.keys.print("home")} home</text>
      </box>

      <box
        border
        borderColor={theme.border}
        padding={2}
        flexDirection="column"
        gap={1}
        flexGrow={1}
      >
        <text fg={theme.text}>
          Count: <span style={{ fg: theme.accent, bold: true }}>{count()}</span>
        </text>
        <text fg={theme.textMuted}>
          {props.keys.print("up")} increase · {props.keys.print("down")} decrease ·{" "}
          {props.keys.print("reset")} reset
        </text>
      </box>

      <box paddingTop={1}>
        <text fg={theme.textMuted}>A minimal TUI plugin demo for OpenCode</text>
      </box>
    </box>
  )
}

// Main plugin function
const tui: TuiPlugin = async (api, options, meta) => {
  if (options?.enabled === false) return

  // Create keybind set with user overrides
  const keys = api.keybind.create(bind, options?.keybinds as Record<string, string> | undefined)

  // Register custom route
  api.route.register([
    {
      name: "doom-counter",
      render: () => <CounterScreen api={api} keys={keys} route="doom-counter" />,
    },
  ])

  // Register commands
  api.command.register(() => [
    {
      title: "Open Doom Counter",
      value: "doom.open",
      description: "Open the Doom counter screen",
      category: "Doom",
      keybind: keys.get("open"),
      slash: { name: "doom", aliases: ["d"] },
      onSelect: () => {
        api.route.navigate("doom-counter")
      },
    },
    {
      title: "Doom: Go Home",
      value: "doom.home",
      description: "Return to home screen",
      category: "Doom",
      enabled: api.route.current.name !== "home",
      onSelect: () => {
        api.route.navigate("home")
      },
    },
    {
      title: "Doom: Show Toast",
      value: "doom.toast",
      description: "Show a demo toast notification",
      category: "Doom",
      onSelect: () => {
        api.ui.toast({
          variant: "info",
          title: "Doom Plugin",
          message: "Hello from the Doom counter plugin!",
          duration: 3000,
        })
      },
    },
  ])

  // Register a simple slot override for home footer
  api.slots.register({
    slots: {
      home_footer(ctx) {
        const theme = ctx.theme.current
        return <text fg={theme.textMuted}>Doom plugin loaded (loads: {meta.load_count})</text>
      },
    },
  })

  // Subscribe to events
  const unsub = api.event.on("session.created", (evt) => {
    api.ui.toast({
      variant: "success",
      message: `New session started: ${evt.properties.sessionID.slice(0, 8)}`,
      duration: 2000,
    })
  })

  // Cleanup on dispose
  api.lifecycle.onDispose(() => {
    unsub()
  })
}

// Export plugin module
const plugin: TuiPluginModule & { id: string } = {
  id: "opencode-doom",
  tui,
}

export default plugin
