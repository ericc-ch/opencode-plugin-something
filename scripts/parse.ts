import { XMLParser } from "fast-xml-parser"
import fs from "node:fs/promises"

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "" })

const filePath = new URL("../fixtures/file-chooser-introspection.xml", import.meta.url)

const xml = await fs.readFile(filePath, "utf-8")

const json = parser.parse(xml)

console.log(JSON.stringify(json, null, 2))
