import type { EventEmitter } from "node:events"
import type { Socket, Server as NetServer } from "node:net"
import type { Duplex } from "node:stream"

declare module "@homebridge/dbus-native" {
  export function sessionBus(opts?: ConnectionOptions): MessageBus
  export function createClient(params?: ConnectionOptions): MessageBus
  export function createConnection(opts?: ConnectionOptions): Connection
  export function createServer(handler?: (conn: Connection) => void): Server

  export const messageType: {
    invalid: 0
    methodCall: 1
    methodReturn: 2
    error: 3
    signal: 4
  }

  export interface ConnectionOptions {
    socket?: string
    port?: number
    host?: string
    busAddress?: string
    authMethods?: string[]
    server?: boolean
    stream?: Socket | Duplex
    ayBuffer?: boolean
    ReturnLongjs?: boolean
  }

  export interface DBusMessage {
    type?: number
    path?: string
    interface?: string
    destination?: string
    sender?: string
    member?: string
    serial?: number
    signature?: string
    body?: unknown[]
    errorName?: string
    replySerial?: number
  }

  export interface Connection extends EventEmitter {
    stream: Socket | Duplex
    guid?: string
    state?: string
    end(): Connection
    message(msg: DBusMessage): void
  }

  export interface Server {
    server: NetServer
    listen: NetServer["listen"]
  }

  export interface MessageBus {
    connection: Connection
    signals: EventEmitter
    invoke(
      message: DBusMessage,
      callback: (error: { name: string; message: string } | null, ...values: unknown[]) => void,
    ): void
    addMatch(match: string, callback: (error: Error | null) => void): void
    removeMatch(match: string, callback: (error: Error | null) => void): void
    mangle(path: string, iface: string, member: string): string
    mangle(msg: DBusMessage): string
    getService(name: string): unknown
    getObject(
      path: string,
      name: string,
      callback: (error: Error | null, obj?: unknown) => void,
    ): void
    getInterface(
      path: string,
      objname: string,
      name: string,
      callback: (error: Error | null, iface?: unknown) => void,
    ): void
  }
}
