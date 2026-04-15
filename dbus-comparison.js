/* eslint-disable @typescript-eslint/no-require-imports, eslint-plugin-import/no-commonjs */
// === WITHOUT dbus2js ===
// Raw manual approach - you write all the DBus call details yourself

const dbus = require("@homebridge/dbus-native")
const bus = dbus.sessionBus()

// You have to know: destination, path, interface name, member name
// You have to know the exact DBus signature format ('ssa{sv}')
bus.invoke(
  {
    destination: "org.freedesktop.portal.Desktop",
    path: "/org/freedesktop/portal/desktop",
    interface: "org.freedesktop.portal.FileChooser",
    member: "OpenFile",
    body: ["", "Pick a file", { multiple: true }], // params
    signature: "ssa{sv}", // string, string, array of {string:variant}
  },
  (err, result) => {
    if (err) console.error("Failed:", err)
    else console.log("Handle:", result) // returns a handle path like '/org/freedesktop/portal/desktop/request/1/5'
  },
)

// === WITH dbus2js ===
// Generated code gives you a nice typed interface

// First generate the file:
// dbus2js --service org.freedesktop.portal.Desktop --path /org/freedesktop/portal/desktop > portal.js

const FileChooser = require("./portal.js")["org.freedesktop.portal.FileChooser"]
const chooser = new FileChooser(bus)

// Now you just call methods like regular JS functions!
chooser.OpenFile("", "Pick a file", { multiple: true }, (err, handle) => {
  if (err) console.error("Failed:", err)
  else console.log("Handle:", handle)
})

// It's also self-documenting - IDE can show you available methods:
chooser.OpenFile // ✓ Easy to discover
chooser.SaveFile // ✓ Easy to discover
chooser.SaveFiles // ✓ Easy to discover

// Without the generated code, you'd need to:
// 1. Look up the XML introspection manually
// 2. Figure out the signature for each method
// 3. Construct the bus.invoke() call with all details
// 4. Hope you got the signature right (runtime error if wrong)

// Another example: listening to signals

// === WITHOUT dbus2js ===
// Manual signal setup - error prone
bus.addMatch("type='signal',member='Response'", (err) => {
  if (err) throw err
})
const signalName = bus.mangle(
  "/org/freedesktop/portal/desktop/request/1/5",
  "org.freedesktop.portal.Request",
  "Response",
)
bus.signals.on(signalName, (messageBody) => {
  console.log("Response:", messageBody)
})

// === WITH dbus2js ===
// Generated code handles the messy signal setup
chooser.addListener("Response", (results) => {
  console.log("Response:", results)
})
