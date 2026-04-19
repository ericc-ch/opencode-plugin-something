#!/usr/bin/env node
/**
 * dbus2ts - TypeScript code generator for DBus interfaces
 * Generates type-safe TypeScript clients from DBus introspection XML
 */

import { XMLParser } from "fast-xml-parser"
import yargs from "yargs"
import { hideBin } from "yargs/helpers"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import { fileURLToPath } from "node:url"

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

export interface DBusInterface {
  name: string
  methods: DBusMethod[]
  properties: DBusProperty[]
  signals: DBusSignal[]
  description?: string
}

export interface DBusMethod {
  name: string
  inArgs: DBusArg[]
  outArgs: DBusArg[]
  description?: string
}

export interface DBusArg {
  name: string
  type: string
  direction: "in" | "out" | undefined
  description?: string
}

export interface DBusProperty {
  name: string
  type: string
  access: "read" | "write" | "readwrite"
  description?: string
}

export interface DBusSignal {
  name: string
  args: DBusArg[]
  description?: string
}

export interface GeneratorConfig {
  outputPath: string
  clientName?: string
  service?: string
  objectPath?: string
}

// -----------------------------------------------------------------------------
// Parser
// -----------------------------------------------------------------------------

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseAttributeValue: false,
})

/** Normalize fast-xml-parser output: one element or an array → always an array */
function asArray<T>(x: T | T[] | undefined): T[] {
  if (x === undefined) return []
  return Array.isArray(x) ? x : [x]
}

export function parseDBusIntrospection(xml: string): DBusInterface[] {
  const parsed = xmlParser.parse(xml)

  if (!parsed.node) {
    throw new Error("Invalid introspection XML: missing root <node> element")
  }

  const node = parsed.node
  return asArray(node.interface).map((iface: Record<string, unknown>) => {
    const methods = asArray(iface.method as object | object[]).map((method) => {
      const args = extractArgs((method as { arg?: unknown }).arg)
      const m = method as { name: string; description?: string; doc?: unknown }
      const desc = m.description || extractDocstring(m.doc)
      const dm: DBusMethod = {
        name: m.name,
        inArgs: args.filter((a) => a.direction === "in"),
        outArgs: args.filter((a) => a.direction === "out"),
      }
      if (desc !== undefined) dm.description = desc
      return dm
    })

    const ifaceDesc = (iface.description as string | undefined) || extractDocstring(iface.doc)
    const di: DBusInterface = {
      name: iface.name as string,
      methods,
      properties: extractProperties(iface.property),
      signals: extractSignals(iface.signal),
    }
    if (ifaceDesc !== undefined) di.description = ifaceDesc
    return di
  })
}

function extractProperties(raw: unknown): DBusProperty[] {
  return asArray(raw as object | object[]).map((prop) => {
    const p = prop as { name: string; type: string; access?: string; description?: string; doc?: unknown }
    const desc = p.description || extractDocstring(p.doc)
    const dp: DBusProperty = {
      name: p.name,
      type: p.type,
      access: (p.access as DBusProperty["access"]) || "read",
    }
    if (desc !== undefined) dp.description = desc
    return dp
  })
}

function extractSignals(raw: unknown): DBusSignal[] {
  return asArray(raw as object | object[]).map((signal) => {
    const s = signal as { name: string; arg?: unknown; description?: string; doc?: unknown }
    const desc = s.description || extractDocstring(s.doc)
    const args = extractArgs(s.arg).map((a) => {
      const sa: DBusArg = {
        name: a.name,
        type: a.type,
        direction: undefined,
      }
      if (a.description !== undefined) sa.description = a.description
      return sa
    })
    const ds: DBusSignal = { name: s.name, args }
    if (desc !== undefined) ds.description = desc
    return ds
  })
}

function extractArgs(rawArgs: unknown): DBusArg[] {
  return asArray(rawArgs as object | object[]).map((arg, index) => {
    const a = arg as { name?: string; type: string; direction?: string; description?: string; doc?: unknown }
    const desc = a.description || extractDocstring(a.doc)
    const da: DBusArg = {
      name: a.name || `arg${index}`,
      type: a.type,
      direction: a.direction as "in" | "out" | undefined,
    }
    if (desc !== undefined) da.description = desc
    return da
  })
}

function extractDocstring(doc: unknown): string | undefined {
  if (!doc) return undefined
  if (typeof doc === "string") return doc
  if (typeof doc === "object" && doc !== null && "#text" in doc) {
    return String((doc as { "#text": string })["#text"])
  }
  return undefined
}

// -----------------------------------------------------------------------------
// Type mapper (DBus signature → TypeScript)
// -----------------------------------------------------------------------------

const baseTypeMap: Record<string, string> = {
  y: "number",
  b: "boolean",
  n: "number",
  q: "number",
  i: "number",
  u: "number",
  x: "bigint",
  t: "bigint",
  d: "number",
  s: "string",
  o: "string",
  g: "string",
  v: "unknown",
  h: "number",
}

export function dbusSignatureToType(signature: string): string {
  if (!signature) return "void"

  let pos = 0

  function parseType(): string {
    if (pos >= signature.length) return "unknown"

    const char = signature[pos++]

    if (char && baseTypeMap[char]) {
      return baseTypeMap[char]
    }

    if (char === "a") {
      if (pos < signature.length && signature[pos] === "{") {
        pos++
        const keyType = parseType()
        const valueType = parseType()
        if (pos < signature.length && signature[pos] === "}") pos++
        if (keyType === "string") return `Record<string, ${valueType}>`
        return `Map<${keyType}, ${valueType}>`
      }
      return `${parseType()}[]`
    }

    if (char === "(") {
      const types: string[] = []
      while (pos < signature.length && signature[pos] !== ")") {
        types.push(parseType())
      }
      if (pos < signature.length && signature[pos] === ")") pos++
      return `[${types.join(", ")}]`
    }

    return "unknown"
  }

  return parseType()
}

function ifaceNameForMethod(methodName: string, kind: "Input" | "Output"): string {
  return `${toPascalCase(methodName)}${kind}`
}

// -----------------------------------------------------------------------------
// Code generation
// -----------------------------------------------------------------------------

export interface ClientTemplateOptions {
  interfaceName: string
  className: string
  iface: DBusInterface
  defaultService?: string
  defaultObjectPath?: string
}

export function generateClientTemplate(o: ClientTemplateOptions): string {
  const { interfaceName, className, iface, defaultService, defaultObjectPath } = o
  const methodInterfaces = iface.methods
    .map((method) => {
      let out = ""
      if (method.inArgs.length > 1) {
        out += argStructInterface({
          method,
          kind: "Input",
          title: "Input parameters",
          args: method.inArgs,
        })
      }
      if (method.outArgs.length > 1) {
        out += argStructInterface({
          method,
          kind: "Output",
          title: "Output values",
          args: method.outArgs,
        })
      }
      return out
    })
    .join("\n")

  const methods = iface.methods.map((m) => generateMethod(m, interfaceName)).join("\n\n  ")
  const properties = iface.properties.map((p) => generateProperty(p, interfaceName)).join("\n\n  ")
  const signals = iface.signals.map((s) => generateSignal(s, interfaceName)).join("\n\n  ")

  const service = defaultService || `"${interfaceName.split(".").slice(0, -1).join(".")}"`
  const objectPath = defaultObjectPath || `"/${interfaceName.replace(/\./g, "/")}"`

  const docs = iface.description
    ? `/**
 * ${iface.description}
 */
`
    : ""

  return `// This file was automatically generated by dbus2ts.
// Do not modify manually.

import * as dbus from "@homebridge/dbus-native";

export class DBusError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "DBusError";
  }
}

${methodInterfaces}

${docs}export class ${className} {
  constructor(
    private bus: dbus.MessageBus,
    private service: string = ${service},
    private objectPath: string = ${objectPath}
  ) {}

  ${methods}

  ${properties}

  ${signals}
}`
}

function argStructInterface(o: {
  method: DBusMethod
  kind: "Input" | "Output"
  title: string
  args: DBusArg[]
}): string {
  const { method, kind, title, args } = o
  const name = ifaceNameForMethod(method.name, kind)
  const fields = args
    .map((arg) => {
      const optional = arg.name.startsWith("arg") ? "?" : ""
      const fieldDocs = arg.description ? `  /** ${arg.description} */\n` : ""
      return `${fieldDocs}  ${toCamelCase(arg.name)}${optional}: ${dbusSignatureToType(arg.type)};`
    })
    .join("\n")

  const header = method.description
    ? `/**
 * ${title} for ${method.name}
 * ${method.description}
 */
`
    : ""

  return `${header}export interface ${name} {
${fields}
}
`
}

function generateMethod(method: DBusMethod, interfaceName: string): string {
  const multiIn = method.inArgs.length > 1
  const multiOut = method.outArgs.length > 1

  let inputParams: string
  let invokeArgs: string

  if (method.inArgs.length === 0) {
    inputParams = ""
    invokeArgs = "[]"
  } else if (multiIn) {
    inputParams = `input: ${ifaceNameForMethod(method.name, "Input")}`
    invokeArgs = `[${method.inArgs.map((a) => `input.${toCamelCase(a.name)}`).join(", ")}]`
  } else {
    const arg = method.inArgs[0]!
    const paramName = toCamelCase(arg.name)
    const optional = arg.name.startsWith("arg") ? "?" : ""
    inputParams = `${paramName}${optional}: ${dbusSignatureToType(arg.type)}`
    invokeArgs = `[${paramName}]`
  }

  let returnType: string
  let resolveValue: string

  if (method.outArgs.length === 0) {
    returnType = "void"
    resolveValue = "undefined"
  } else if (multiOut) {
    returnType = ifaceNameForMethod(method.name, "Output")
    resolveValue = `{
          ${method.outArgs.map((a, i) => `${toCamelCase(a.name)}: result[${i}]`).join(",\n          ")}
        }`
  } else {
    returnType = dbusSignatureToType(method.outArgs[0]!.type)
    resolveValue = "result[0]"
  }

  const signature = method.inArgs.map((a) => a.type).join("")

  const docs = method.description
    ? `/**
 * ${method.description}
 */
`
    : ""

  return `${docs}async ${toCamelCase(method.name)}(${inputParams}): Promise<${returnType}> {
    return new Promise((resolve, reject) => {
      this.bus.invoke(
        {
          destination: this.service,
          path: this.objectPath,
          interface: "${interfaceName}",
          member: "${method.name}",
          signature: "${signature}",
          body: ${invokeArgs}
        },
        (err: any, result: any) => {
          if (err) {
            reject(new DBusError(err.name || "Unknown", err.message || String(err)));
          } else {
            resolve(${resolveValue});
          }
        }
      );
    });
  }`
}

function generateProperty(property: DBusProperty, interfaceName: string): string {
  const getter = property.access !== "write" ? generatePropertyGetter(property, interfaceName) : ""
  const setter = property.access !== "read" ? generatePropertySetter(property, interfaceName) : ""

  if (getter && setter) return `${getter}\n\n  ${setter}`
  return getter || setter
}

function generatePropertyGetter(property: DBusProperty, interfaceName: string): string {
  const docs = property.description
    ? `/**
 * Get ${property.description.toLowerCase()}
 */
`
    : ""

  return `${docs}async get${toPascalCase(property.name)}(): Promise<${dbusSignatureToType(property.type)}> {
    return new Promise((resolve, reject) => {
      this.bus.invoke(
        {
          destination: this.service,
          path: this.objectPath,
          interface: "org.freedesktop.DBus.Properties",
          member: "Get",
          signature: "ss",
          body: ["${interfaceName}", "${property.name}"]
        },
        (err: any, result: any) => {
          if (err) {
            reject(new DBusError(err.name || "Unknown", err.message || String(err)));
          } else {
            resolve(result[1][0]);
          }
        }
      );
    });
  }`
}

function generatePropertySetter(property: DBusProperty, interfaceName: string): string {
  const docs = property.description
    ? `/**
 * Set ${property.description.toLowerCase()}
 */
`
    : ""

  return `${docs}async set${toPascalCase(property.name)}(value: ${dbusSignatureToType(property.type)}): Promise<void> {
    return new Promise((resolve, reject) => {
      this.bus.invoke(
        {
          destination: this.service,
          path: this.objectPath,
          interface: "org.freedesktop.DBus.Properties",
          member: "Set",
          signature: "ssv",
          body: ["${interfaceName}", "${property.name}", ["${property.type}", value]]
        },
        (err: any) => {
          if (err) {
            reject(new DBusError(err.name || "Unknown", err.message || String(err)));
          } else {
            resolve(undefined);
          }
        }
      );
    });
  }`
}

function generateSignal(signal: DBusSignal, interfaceName: string): string {
  const callbackParams = signal.args
    .map((arg) => `${toCamelCase(arg.name)}: ${dbusSignatureToType(arg.type)}`)
    .join(", ")

  const handlerArgs = signal.args.map((_, i) => `body[${i}]`).join(", ")

  const docs = signal.description
    ? `/**
 * Subscribe to ${signal.description.toLowerCase()}
 * @param callback - Handler for signal events
 * @returns Unsubscribe function
 */
`
    : `/**
 * Subscribe to ${signal.name} signal
 * @param callback - Handler for signal events
 * @returns Unsubscribe function
 */
`

  return `${docs}on${toPascalCase(signal.name)}(
    callback: (${callbackParams}) => void
  ): () => void {
    const mangleKey = JSON.stringify({
      path: this.objectPath,
      interface: "${interfaceName}",
      member: "${signal.name}"
    });

    const handler = (body: any[]) => callback(${handlerArgs});

    const matchRule = \`type='signal',path='\${this.objectPath}',interface='${interfaceName}',member='${signal.name}'\`;
    this.bus.addMatch(matchRule, (err: any) => {
      if (err) {
        console.error(\`Failed to subscribe to ${signal.name} signal:\`, err);
      }
    });

    this.bus.signals.on(mangleKey, handler);

    return () => {
      this.bus.signals.removeListener(mangleKey, handler);
    };
  }`
}

function toCamelCase(str: string): string {
  return str
    .replace(/[-_.]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ""))
    .replace(/^[A-Z]/, (c) => c.toLowerCase())
}

function toPascalCase(str: string): string {
  const camel = toCamelCase(str)
  return camel.charAt(0).toUpperCase() + camel.slice(1)
}

function generateClassName(interfaceName: string): string {
  const lastPart = interfaceName.split(".").pop()
  return toPascalCase(lastPart || "Client")
}

export async function generateDBusClient(xmlContent: string, config: GeneratorConfig): Promise<void> {
  const interfaces = parseDBusIntrospection(xmlContent)

  if (interfaces.length === 0) {
    throw new Error("No interfaces found in XML")
  }

  if (interfaces.length > 1 && config.clientName) {
    throw new Error(
      'Option "name" applies to a single interface; omit it when the XML defines multiple interfaces (class names are derived per interface).',
    )
  }

  const finalCode = interfaces
    .map((iface) => {
      const className = config.clientName || generateClassName(iface.name)
      return generateClientTemplate({
        interfaceName: iface.name,
        className,
        iface,
        ...(config.service !== undefined ? { defaultService: config.service } : {}),
        ...(config.objectPath !== undefined ? { defaultObjectPath: config.objectPath } : {}),
      })
    })
    .join("\n\n")

  await fs.mkdir(path.dirname(config.outputPath), { recursive: true })
  await fs.writeFile(config.outputPath, finalCode, "utf-8")
}

// -----------------------------------------------------------------------------
// CLI
// -----------------------------------------------------------------------------

async function main() {
  const argv = await yargs(hideBin(process.argv))
    .scriptName("dbus2ts")
    .usage("$0 [options]")
    .option("input", {
      alias: "i",
      type: "string",
      description: "Input XML file path",
      demandOption: true,
    })
    .option("output", {
      alias: "o",
      type: "string",
      description: "Output TypeScript file path",
      default: "generated-client.ts",
    })
    .option("name", {
      alias: "n",
      type: "string",
      description: "Client class name (single-interface XML only; default: from interface name)",
    })
    .option("service", {
      type: "string",
      description: "Default service name",
    })
    .option("path", {
      type: "string",
      description: "Default object path",
    })
    .help()
    .version()
    .strict()
    .parse()

  try {
    const xml = await fs.readFile(argv.input, "utf-8")
    await generateDBusClient(xml, {
      outputPath: argv.output,
      ...(argv.name !== undefined ? { clientName: argv.name } : {}),
      ...(argv.service !== undefined ? { service: argv.service } : {}),
      ...(argv.path !== undefined ? { objectPath: argv.path } : {}),
    })
    console.log(`Generated: ${argv.output}`)
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error)
    process.exit(1)
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
if (isMain) {
  void main()
}

export { main }
