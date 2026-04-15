import * as dbus from "@homebridge/dbus-native"

const bus = dbus.sessionBus()

// Inspect the XDG Desktop Portal FileChooser interface
const service = bus.getService("org.freedesktop.portal.Desktop") as {
  getInterface(
    path: string,
    iface: string,
    callback: (err: Error | null, iface?: Record<string, unknown>) => void,
  ): void
}

const objectPath = "/org/freedesktop/portal/desktop"
const interfaceName = "org.freedesktop.portal.FileChooser"

console.log(`Inspecting FileChooser interface...`)
console.log(`Service: org.freedesktop.portal.Desktop`)
console.log(`Object Path: ${objectPath}`)
console.log(`Interface: ${interfaceName}\n`)

service.getInterface(
  objectPath,
  interfaceName,
  (err: Error | null, iface?: Record<string, unknown>) => {
    if (err || !iface) {
      console.error(
        "Error getting FileChooser interface:",
        err?.message ?? "Failed to get interface",
      )
      console.log("\nNote: The portal may not be available. Common reasons:")
      console.log("  - Not running in a desktop environment with portals")
      console.log("  - xdg-desktop-portal package not installed")
      process.exit(1)
    }

    console.log("FileChooser interface found!")
    console.log("============================\n")

    // Print all available methods and properties
    console.log("Available methods/properties on interface object:")
    console.log(
      Object.keys(iface)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .filter((k) => typeof (iface as Record<string, any>)[k] === "function")
        .join("\n"),
    )

    // Try to introspect the interface
    const introspectable = bus.getService("org.freedesktop.portal.Desktop") as {
      getInterface(
        path: string,
        iface: string,
        callback: (
          err: Error | null,
          iface?: Record<string, (callback: (err: Error | null, xml?: string) => void) => void>,
        ) => void,
      ): void
    }
    introspectable.getInterface(
      objectPath,
      "org.freedesktop.DBus.Introspectable",
      (
        err: Error | null,
        introspectIface?: Record<
          string,
          (callback: (err: Error | null, xml?: string) => void) => void
        >,
      ) => {
        if (err || !introspectIface) {
          console.log("\nCould not introspect interface")
          process.exit(0)
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ;(introspectIface as any).Introspect((err: Error | null, xml?: string) => {
          if (err || !xml) {
            console.log("\nIntrospection failed:", err?.message)
            process.exit(0)
          }

          console.log("\n\nIntrospection XML:")
          console.log("==================\n")
          console.log(xml)
          process.exit(0)
        })
      },
    )
  },
)
