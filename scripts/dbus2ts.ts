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

// =============================================================================
// Types
// =============================================================================

/** Internal AST representation of a DBus interface */
export interface DBusInterface {
  name: string
  methods: DBusMethod[]
  properties: DBusProperty[]
  signals: DBusSignal[]
  description?: string
}

/** DBus method with input and output arguments */
export interface DBusMethod {
  name: string
  args: DBusArg[]
  inArgs: DBusArg[]
  outArgs: DBusArg[]
  description?: string
}

/** DBus method/property/signal argument */
export interface DBusArg {
  name: string
  type: string
  direction: "in" | "out" | undefined
  description?: string
}

/** DBus property with access control */
export interface DBusProperty {
  name: string
  type: string
  access: "read" | "write" | "readwrite"
  description?: string
}

/** DBus signal definition */
export interface DBusSignal {
  name: string
  args: DBusArg[]
  description?: string
}

/** Generator configuration options */
export interface GeneratorConfig {
  outputPath: string
  clientName?: string | undefined
  service?: string | undefined
  objectPath?: string | undefined
}

// =============================================================================
// Parser
// =============================================================================

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseAttributeValue: false,
})

/** Parse DBus introspection XML into structured interfaces */
export function parseDBusIntrospection(xml: string): DBusInterface[] {
  const parsed = xmlParser.parse(xml)

  if (!parsed.node) {
    throw new Error("Invalid introspection XML: missing root <node> element")
  }

  const node = parsed.node
  const rawInterfaces = Array.isArray(node.interface)
    ? node.interface
    : node.interface
      ? [node.interface]
      : []

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return rawInterfaces.map((iface: any) => ({
    name: iface.name,
    methods: extractMethods(iface.method),
    properties: extractProperties(iface.property),
    signals: extractSignals(iface.signal),
    description: iface.description || extractDocstring(iface.doc),
  }))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractMethods(rawMethods: any[] | any | undefined): DBusMethod[] {
  if (!rawMethods) return []
  const methods = Array.isArray(rawMethods) ? rawMethods : [rawMethods]

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return methods.map((method: any) => {
    const args = extractArgs(method.arg)
    return {
      name: method.name,
      args,
      inArgs: args.filter((a) => a.direction === "in"),
      outArgs: args.filter((a) => a.direction === "out"),
      description: method.description || extractDocstring(method.doc),
    }
  })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractProperties(rawProperties: any[] | any | undefined): DBusProperty[] {
  if (!rawProperties) return []
  const properties = Array.isArray(rawProperties) ? rawProperties : [rawProperties]

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return properties.map((prop: any) => ({
    name: prop.name,
    type: prop.type,
    access: (prop.access as DBusProperty["access"]) || "read",
    description: prop.description || extractDocstring(prop.doc),
  }))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractSignals(rawSignals: any[] | any | undefined): DBusSignal[] {
  if (!rawSignals) return []
  const signals = Array.isArray(rawSignals) ? rawSignals : [rawSignals]

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return signals.map((signal: any) => ({
    name: signal.name,
    args: extractArgs(signal.arg).map((arg) =>
      Object.assign(arg, { direction: undefined as "in" | "out" | undefined }),
    ),
    description: signal.description || extractDocstring(signal.doc),
  }))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractArgs(rawArgs: any[] | any | undefined): DBusArg[] {
  if (!rawArgs) return []
  const args = Array.isArray(rawArgs) ? rawArgs : [rawArgs]

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return args.map((arg: any, index: number) => ({
    name: arg.name || `arg${index}`,
    type: arg.type,
    direction: arg.direction as "in" | "out" | undefined,
    description: arg.description || extractDocstring(arg.doc),
  }))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractDocstring(doc: any): string | undefined {
  if (!doc) return undefined
  if (typeof doc === "string") return doc
  if (doc["#text"]) return doc["#text"]
  return undefined
}

// =============================================================================
// Type Mapper
// =============================================================================

/** Basic DBus type to TypeScript type mapping */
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

/**
 * Parse a DBus signature and convert it to a TypeScript type.
 */
export function dbusSignatureToType(signature: string): string {
  if (!signature) return "void"

  let pos = 0

  function parseType(): string {
    if (pos >= signature.length) {
      return "unknown"
    }

    const char = signature[pos++]

    if (char && baseTypeMap[char]) {
      return baseTypeMap[char]
    }

    if (char === "a") {
      if (pos < signature.length && signature[pos] === "{") {
        pos++
        const keyType = parseType()
        const valueType = parseType()

        if (pos < signature.length && signature[pos] === "}") {
          pos++
        }

        if (keyType === "string") {
          return `Record<string, ${valueType}>`
        }
        return `Map<${keyType}, ${valueType}>`
      }

      const inner = parseType()
      return `${inner}[]`
    }

    if (char === "(") {
      const types: string[] = []
      while (pos < signature.length && signature[pos] !== ")") {
        types.push(parseType())
      }

      if (pos < signature.length && signature[pos] === ")") {
        pos++
      }

      return `[${types.join(", ")}]`
    }

    return "unknown"
  }

  return parseType()
}

/** Generate a TS interface name from a method name */
export function generateInputInterfaceName(methodName: string): string {
  return `${toPascalCase(methodName)}Input`
}

export function generateOutputInterfaceName(methodName: string): string {
  return `${toPascalCase(methodName)}Output`
}

// =============================================================================
// Templates
// =============================================================================

interface ClientTemplateOptions {
  interfaceName: string
  className: string
  iface: DBusInterface
  defaultService?: string | undefined
  defaultObjectPath?: string | undefined
}

/**
 * Generate the complete TypeScript client code for an interface
 */
export function generateClientTemplate(options: ClientTemplateOptions): string {
  const { interfaceName, className, iface, defaultService, defaultObjectPath } = options
  const methodInterfaces = iface.methods
    .map((method) => {
      const hasMultipleInArgs = method.inArgs.length > 1
      const hasMultipleOutArgs = method.outArgs.length > 1

      let interfaces = ""

      if (hasMultipleInArgs) {
        interfaces += generateInputInterface(method)
      }

      if (hasMultipleOutArgs) {
        interfaces += generateOutputInterface(method)
      }

      return interfaces
    })
    .join("\n")

  const methods = iface.methods.map((m) => generateMethod(m, interfaceName)).join("\n\n  ")
  const properties = iface.properties
    .map((p) => generatePropertyMethods(p, interfaceName))
    .join("\n\n  ")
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

${generateErrorType()}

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

function generateErrorType(): string {
  return `export class DBusError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "DBusError";
  }
}`
}

function generateInputInterface(method: DBusMethod): string {
  const name = generateInputInterfaceName(method.name)
  const properties = method.inArgs
    .map((arg) => {
      const optional = arg.name.startsWith("arg") ? "?" : ""
      const docs = arg.description ? `  /** ${arg.description} */\n` : ""
      return `${docs}  ${toCamelCase(arg.name)}${optional}: ${dbusSignatureToType(arg.type)};`
    })
    .join("\n")

  const docs = method.description
    ? `/**
 * Input parameters for ${method.name}
 * ${method.description}
 */
`
    : ""

  return `${docs}export interface ${name} {
${properties}
}
`
}

function generateOutputInterface(method: DBusMethod): string {
  const name = generateOutputInterfaceName(method.name)
  const properties = method.outArgs
    .map((arg) => {
      const optional = arg.name.startsWith("arg") ? "?" : ""
      const docs = arg.description ? `  /** ${arg.description} */\n` : ""
      return `${docs}  ${toCamelCase(arg.name)}${optional}: ${dbusSignatureToType(arg.type)};`
    })
    .join("\n")

  const docs = method.description
    ? `/**
 * Output values from ${method.name}
 * ${method.description}
 */
`
    : ""

  return `${docs}export interface ${name} {
${properties}
}
`
}

function generateMethod(method: DBusMethod, interfaceName: string): string {
  const hasMultipleInArgs = method.inArgs.length > 1
  const hasMultipleOutArgs = method.outArgs.length > 1

  let inputParams: string
  let invokeArgs: string

  if (method.inArgs.length === 0) {
    inputParams = ""
    invokeArgs = "[]"
  } else if (hasMultipleInArgs) {
    const interfaceName = generateInputInterfaceName(method.name)
    inputParams = `input: ${interfaceName}`
    invokeArgs = `[${method.inArgs.map((a) => `input.${toCamelCase(a.name)}`).join(", ")}]`
  } else {
    const arg = method.inArgs[0]
    if (!arg) {
      inputParams = ""
      invokeArgs = "[]"
    } else {
      const paramName = toCamelCase(arg.name)
      const optional = arg.name.startsWith("arg") ? "?" : ""
      inputParams = `${paramName}${optional}: ${dbusSignatureToType(arg.type)}`
      invokeArgs = `[${paramName}]`
    }
  }

  let returnType: string
  let resolveValue: string

  if (method.outArgs.length === 0) {
    returnType = "void"
    resolveValue = "undefined"
  } else if (hasMultipleOutArgs) {
    const interfaceName = generateOutputInterfaceName(method.name)
    returnType = interfaceName
    resolveValue = `{
          ${method.outArgs.map((a, i) => `${toCamelCase(a.name)}: result[${i}]`).join(",\n          ")}
        }`
  } else {
    const outArg = method.outArgs[0]
    if (!outArg) {
      returnType = "void"
      resolveValue = "undefined"
    } else {
      returnType = dbusSignatureToType(outArg.type)
      resolveValue = "result[0]"
    }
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

function generatePropertyMethods(property: DBusProperty, interfaceName: string): string {
  const getter = generatePropertyGetter(property, interfaceName)

  if (property.access === "readwrite") {
    const setter = generatePropertySetter(property, interfaceName)
    return `${getter}\n\n  ${setter}`
  }

  return getter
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

// =============================================================================
// Utilities
// =============================================================================

/** Convert string to camelCase */
function toCamelCase(str: string): string {
  return str
    .replace(/[-_.]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ""))
    .replace(/^[A-Z]/, (c) => c.toLowerCase())
}

/** Convert string to PascalCase */
function toPascalCase(str: string): string {
  const camel = toCamelCase(str)
  return camel.charAt(0).toUpperCase() + camel.slice(1)
}

/** Generate class name from interface name */
function generateClassName(interfaceName: string): string {
  const parts = interfaceName.split(".")
  const lastPart = parts[parts.length - 1]
  return toPascalCase(lastPart || "Client")
}

// =============================================================================
// Generator
// =============================================================================

export class Generator {
  private config: GeneratorConfig

  constructor(config: GeneratorConfig) {
    this.config = config
  }

  async generate(xmlContent: string): Promise<void> {
    const interfaces = parseDBusIntrospection(xmlContent)

    if (interfaces.length === 0) {
      throw new Error("No interfaces found in XML")
    }

    const generatedFiles = interfaces.map((iface) => {
      const className = this.config.clientName || generateClassName(iface.name)
      const code = generateClientTemplate({
        interfaceName: iface.name,
        className,
        iface,
        defaultService: this.config.service,
        defaultObjectPath: this.config.objectPath,
      })
      return { interfaceName: iface.name, className, code }
    })

    const finalCode = generatedFiles.map((f) => f.code).join("\n\n")

    const outputDir = path.dirname(this.config.outputPath)
    try {
      await fs.mkdir(outputDir, { recursive: true })
    } catch {
      // Directory might already exist
    }

    await fs.writeFile(this.config.outputPath, finalCode, "utf-8")
  }
}

// =============================================================================
// CLI
// =============================================================================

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
      description: "Client class name (default: auto-detected from interface)",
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

    const generator = new Generator({
      outputPath: argv.output,
      clientName: argv.name,
      service: argv.service,
      objectPath: argv.path,
    })

    await generator.generate(xml)
    console.log(`Generated: ${argv.output}`)
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error)
    process.exit(1)
  }
}

// Run CLI if this file is executed directly
const isMain = import.meta.url === `file://${process.argv[1]}`
if (isMain) {
  void main()
}

export { main }
