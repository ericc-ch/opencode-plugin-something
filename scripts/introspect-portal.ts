#!/usr/bin/env node
/**
 * One-off script to introspect portal file chooser interface
 * Saves the introspection XML to fixtures/
 */

import * as dbus from "@homebridge/dbus-native"
import * as fs from "node:fs/promises"
import * as path from "node:path"

const FIXTURES_DIR = "fixtures"
const OUTPUT_FILE = path.join(FIXTURES_DIR, "file-chooser-introspection.xml")

// Portal file chooser service details
const SERVICE = "org.freedesktop.portal.Desktop"
const OBJECT_PATH = "/org/freedesktop/portal/desktop"
const INTROSPECTABLE_IFACE = "org.freedesktop.DBus.Introspectable"

async function introspectInterface(bus: dbus.MessageBus): Promise<void> {
  return new Promise((resolve, reject) => {
    bus.invoke(
      {
        destination: SERVICE,
        path: OBJECT_PATH,
        interface: INTROSPECTABLE_IFACE,
        member: "Introspect",
      },
      async (err, result) => {
        if (err) {
          reject(new Error(`Introspection failed: ${err.name} - ${err.message}`))
          return
        }

        try {
          // Ensure fixtures directory exists
          await fs.mkdir(FIXTURES_DIR, { recursive: true })

          // result is typically [xml_string]
          const xml = Array.isArray(result) ? result[0] : result

          if (typeof xml !== "string") {
            reject(new Error("Invalid introspection result: expected string"))
            return
          }

          await fs.writeFile(OUTPUT_FILE, xml, "utf-8")
          console.log(`Introspection XML saved to: ${OUTPUT_FILE}`)
          console.log(`File size: ${xml.length} bytes`)
          resolve()
        } catch (writeErr) {
          reject(writeErr)
        }
      },
    )
  })
}

async function main(): Promise<void> {
  const bus = dbus.sessionBus()

  // Handle connection errors via the connection event emitter
  bus.connection.on("error", (err: Error) => {
    console.error("DBus connection error:", err.message)
    process.exit(1)
  })

  // Wait for connection then introspect
  return new Promise((resolve, reject) => {
    bus.connection.on("connect", () => {
      console.log("Connected to session bus")
      console.log(`Introspecting ${SERVICE} at ${OBJECT_PATH}...`)

      introspectInterface(bus)
        .then(() => {
          console.log("Done!")
          bus.connection.stream.end()
          resolve()
        })
        .catch((err: unknown) => {
          console.error("Error:", err)
          bus.connection.stream.end()
          reject(err)
        })
    })
  })
}

main()
  .then(() => process.exit(0))
  .catch(() => process.exit(1))
