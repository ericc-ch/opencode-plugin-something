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

// -----------------------------------------------------------------------------
// Types: internal AST (what we walk to generate code)
// -----------------------------------------------------------------------------

export interface DBusInterface {
  name: string
  methods: DBusMethod[]
  properties: DBusProperty[]
  signals: DBusSignal[]
}

export interface DBusMethod {
  name: string
  inArgs: DBusArg[]
  outArgs: DBusArg[]
}

export interface DBusArg {
  name: string
  type: string
  direction: "in" | "out" | undefined
}

export interface DBusProperty {
  name: string
  type: string
  access: "read" | "write" | "readwrite"
}

export interface DBusSignal {
  name: string
  args: DBusArg[]
}

// -----------------------------------------------------------------------------
// Types: raw shapes from fast-xml-parser on DBus introspection XML
// (fast-xml-parser collapses single children into one value, many into an array)
// -----------------------------------------------------------------------------

export type DBusXmlOneOrMany<T> = T | T[]

export interface DBusIntrospectionXmlAnnotation {
  name: string
  value: string
}

export interface DBusIntrospectionXmlArg {
  type?: string | undefined
  name?: string | undefined
  direction?: "in" | "out" | undefined
}

export interface DBusIntrospectionXmlMethod {
  name: string
  arg?: DBusXmlOneOrMany<DBusIntrospectionXmlArg> | undefined
  annotation?: DBusXmlOneOrMany<DBusIntrospectionXmlAnnotation> | undefined
}

export interface DBusIntrospectionXmlSignal {
  name: string
  arg?: DBusXmlOneOrMany<DBusIntrospectionXmlArg> | undefined
}

export interface DBusIntrospectionXmlProperty {
  name: string
  type: string
  access?: string | undefined
  annotation?: DBusXmlOneOrMany<DBusIntrospectionXmlAnnotation> | undefined
}

export interface DBusIntrospectionXmlInterface {
  name: string
  method?: DBusXmlOneOrMany<DBusIntrospectionXmlMethod> | undefined
  signal?: DBusXmlOneOrMany<DBusIntrospectionXmlSignal> | undefined
  property?: DBusXmlOneOrMany<DBusIntrospectionXmlProperty> | undefined
}

export interface DBusIntrospectionXmlNode {
  interface?: DBusXmlOneOrMany<DBusIntrospectionXmlInterface> | undefined
}

export interface DBusIntrospectionXmlRoot {
  node: DBusIntrospectionXmlNode
}

// -----------------------------------------------------------------------------
// Helpers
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

function dbusSignatureToType(signature: string): string {
  if (!signature) return "void"
  let pos = 0

  function parseType(): string {
    if (pos >= signature.length) return "unknown"
    const char = signature[pos++]
    if (char && baseTypeMap[char]) return baseTypeMap[char]

    if (char === "a") {
      // a{kv}: DBus dictionary → Record/Map
      if (pos < signature.length && signature[pos] === "{") {
        pos++
        const keyType = parseType()
        const valueType = parseType()
        if (pos < signature.length && signature[pos] === "}") pos++
        return keyType === "string"
          ? `Record<string, ${valueType}>`
          : `Map<${keyType}, ${valueType}>`
      }
      // a<t>: DBus array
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

function toCamelCase(str: string): string {
  return str
    .replace(/[-_.]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ""))
    .replace(/^[A-Z]/, (c) => c.toLowerCase())
}

function toPascalCase(str: string): string {
  const camel = toCamelCase(str)
  return camel.charAt(0).toUpperCase() + camel.slice(1)
}

function toArr<T>(x: DBusXmlOneOrMany<T> | undefined): T[] {
  return x === undefined ? [] : Array.isArray(x) ? x : [x]
}

// -----------------------------------------------------------------------------
// Parse XML → internal AST
// -----------------------------------------------------------------------------

function parseDBusIntrospection(xml: string): DBusInterface[] {
  const xmlParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "",
    parseAttributeValue: false,
  })
  const parsed = xmlParser.parse(xml) as DBusIntrospectionXmlRoot
  if (!parsed.node) {
    throw new Error("Invalid introspection XML: missing root <node> element")
  }

  const argOf = (arg: DBusIntrospectionXmlArg, i: number): DBusArg => ({
    name: arg.name || `arg${i}`,
    type: arg.type ?? "",
    direction: arg.direction,
  })

  return toArr(parsed.node.interface).map((iface) => {
    const methods: DBusMethod[] = toArr(iface.method).map((method) => {
      const args = toArr(method.arg).map(argOf)
      return {
        name: method.name,
        inArgs: args.filter((a) => a.direction === "in"),
        outArgs: args.filter((a) => a.direction === "out"),
      }
    })
    const properties: DBusProperty[] = toArr(iface.property).map((prop) => ({
      name: prop.name,
      type: prop.type,
      access: (prop.access as DBusProperty["access"]) || "read",
    }))
    const signals: DBusSignal[] = toArr(iface.signal).map((signal) => ({
      name: signal.name,
      args: toArr(signal.arg).map(argOf),
    }))
    return { name: iface.name, methods, properties, signals }
  })
}

// -----------------------------------------------------------------------------
// Code generation
// -----------------------------------------------------------------------------

const DBUS_ERROR_CLASS = `export class DBusError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "DBusError";
  }
}`

// Input/Output shape interfaces for methods with 2+ args in a direction
function generateShapeInterface(
  methodName: string,
  kind: "Input" | "Output",
  args: DBusArg[],
): string {
  const name = `${toPascalCase(methodName)}${kind}`
  const properties = args
    .map((arg) => {
      // `arg%d` fallback names (from extract) are treated as optional
      const optional = arg.name.startsWith("arg") ? "?" : ""
      return `  ${toCamelCase(arg.name)}${optional}: ${dbusSignatureToType(arg.type)};`
    })
    .join("\n")
  return `export interface ${name} {\n${properties}\n}\n`
}

function generateMethod(method: DBusMethod, interfaceName: string): string {
  let inputParams: string
  let invokeArgs: string
  if (method.inArgs.length === 0) {
    inputParams = ""
    invokeArgs = "[]"
  } else if (method.inArgs.length > 1) {
    inputParams = `input: ${toPascalCase(method.name)}Input`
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
  } else if (method.outArgs.length > 1) {
    returnType = `${toPascalCase(method.name)}Output`
    resolveValue = `{
          ${method.outArgs.map((a, i) => `${toCamelCase(a.name)}: result[${i}]`).join(",\n          ")}
        }`
  } else {
    returnType = dbusSignatureToType(method.outArgs[0]!.type)
    resolveValue = "result[0]"
  }

  const signature = method.inArgs.map((a) => a.type).join("")

  return `async ${toCamelCase(method.name)}(${inputParams}): Promise<${returnType}> {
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

function generatePropertyAccessor(
  property: DBusProperty,
  interfaceName: string,
  op: "get" | "set",
): string {
  const isGet = op === "get"
  const tsType = dbusSignatureToType(property.type)
  const decl = isGet
    ? `get${toPascalCase(property.name)}(): Promise<${tsType}>`
    : `set${toPascalCase(property.name)}(value: ${tsType}): Promise<void>`
  const member = isGet ? "Get" : "Set"
  const signature = isGet ? "ss" : "ssv"
  const body = isGet
    ? `["${interfaceName}", "${property.name}"]`
    : `["${interfaceName}", "${property.name}", ["${property.type}", value]]`
  const cbArgs = isGet ? "(err: any, result: any)" : "(err: any)"
  const resolveExpr = isGet ? "result[1][0]" : "undefined"

  return `async ${decl} {
    return new Promise((resolve, reject) => {
      this.bus.invoke(
        {
          destination: this.service,
          path: this.objectPath,
          interface: "org.freedesktop.DBus.Properties",
          member: "${member}",
          signature: "${signature}",
          body: ${body}
        },
        ${cbArgs} => {
          if (err) {
            reject(new DBusError(err.name || "Unknown", err.message || String(err)));
          } else {
            resolve(${resolveExpr});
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

  return `/**
 * Subscribe to ${signal.name} signal
 * @param callback - Handler for signal events
 * @returns Unsubscribe function
 */
on${toPascalCase(signal.name)}(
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
      description: "Client class name (default: auto-detected from interface)",
    })
    .option("service", { type: "string", description: "Default service name" })
    .option("path", { type: "string", description: "Default object path" })
    .help()
    .version()
    .strict()
    .parse()

  try {
    const xml = await fs.readFile(argv.input, "utf-8")
    const interfaces = parseDBusIntrospection(xml)
    if (interfaces.length === 0) throw new Error("No interfaces found in XML")

    const classes = interfaces.map((iface) => {
      const interfaceName = iface.name
      const parts = interfaceName.split(".")
      const lastPart = parts[parts.length - 1]
      const className = argv.name || toPascalCase(lastPart || "Client")
      const defaultService = argv.service ?? parts.slice(0, -1).join(".")
      const defaultObjectPath = argv.path ?? `/${interfaceName.replace(/\./g, "/")}`

      const shapeInterfaces = iface.methods
        .map((method) => {
          let out = ""
          if (method.inArgs.length > 1) {
            out += generateShapeInterface(method.name, "Input", method.inArgs)
          }
          if (method.outArgs.length > 1) {
            out += generateShapeInterface(method.name, "Output", method.outArgs)
          }
          return out
        })
        .join("\n")

      const methods = iface.methods.map((m) => generateMethod(m, interfaceName)).join("\n\n  ")
      const properties = iface.properties
        .map((p) => {
          const getter = generatePropertyAccessor(p, interfaceName, "get")
          return p.access === "readwrite"
            ? `${getter}\n\n  ${generatePropertyAccessor(p, interfaceName, "set")}`
            : getter
        })
        .join("\n\n  ")
      const signals = iface.signals.map((s) => generateSignal(s, interfaceName)).join("\n\n  ")

      return `// This file was automatically generated by dbus2ts.
// Do not modify manually.

import * as dbus from "@homebridge/dbus-native";

${DBUS_ERROR_CLASS}

${shapeInterfaces}

export class ${className} {
  constructor(
    private bus: dbus.MessageBus,
    private service: string = "${defaultService}",
    private objectPath: string = "${defaultObjectPath}"
  ) {}

  ${methods}

  ${properties}

  ${signals}
}`
    })

    const finalCode = classes.join("\n\n")

    await fs.mkdir(path.dirname(argv.output), { recursive: true })
    await fs.writeFile(argv.output, finalCode, "utf-8")
    console.log(`Generated: ${argv.output}`)
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error)
    process.exit(1)
  }
}

void main()
