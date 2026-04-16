# dbus2ts AST-Based Code Generation Plan

## 1. Problem & Motivation

### Context

The current `dbus2ts` script at `scripts/dbus2ts.ts` uses string concatenation for generating TypeScript client code from DBus introspection XML. While functional, this approach creates maintenance challenges as the codebase grows.

### User Pain Points

- **Hard to maintain**: String templates scattered across ~300 lines of code are difficult to read and modify
- **No structure**: Code generation logic tightly coupled with formatting (newlines, indentation)
- **Error-prone**: Manual string manipulation risks syntax errors (missing braces, incorrect escaping)
- **Limited extensibility**: Adding new features requires extensive template surgery
- **No type safety**: String concatenation doesn't catch TypeScript AST structure errors at compile time

## 2. Success Criteria & End State

### Success Definition

- All code generation uses TypeScript Compiler API (AST → source code via printer)
- Generated code maintains functional parity with current output
- Code is more maintainable and extensible

### Key Workflows

1. Parse DBus XML → Internal AST (unchanged)
2. Transform Internal AST → TypeScript AST nodes
3. Print TypeScript AST → Source code file

## 3. Scope, Constraints & Risks

### In Scope

- Rewrite template generation functions to use TypeScript Compiler API
- Use `ts.factory` for AST node creation
- Use `ts.createPrinter()` for code emission
- Update code generation for: client class, methods, properties, signals, interfaces
- Create new AST builder module for organizing code generation
- Update tests for new AST-based output

### Out of Scope

- XML parsing logic (parsers stay unchanged)
- Type mapping from DBus signatures to TypeScript types
- CLI interface and argument parsing
- Adding new features to generated client code
- Automatic code formatting with Prettier
- Preserving exact formatting of generated code

### Technical Constraints

- Must use TypeScript Compiler API (already in devDependencies)
- Public API can break (we have permission)
- Must pass `pnpm run check` (typecheck, test, lint)

### Risks & Mitigation

| Risk                                  | Mitigation                                                |
| ------------------------------------- | --------------------------------------------------------- |
| Breaking existing code generation     | Comprehensive test coverage before and after              |
| Complex AST construction              | Build utility helpers for common patterns                 |
| Generated code doesn't compile        | Test that output compiles successfully                    |
| Output format changes break consumers | Document breaking changes; formatting is end-user concern |

## 4. High Level Implementation Strategy

### Architecture Overview

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│  DBus XML       │────▶│  Internal AST    │────▶│  TypeScript AST │
│  (unchanged)    │     │  (unchanged)     │     │  (new layer)    │
└─────────────────┘     └──────────────────┘     └─────────────────┘
                                                          │
                                                          ▼
                                                   ┌─────────────────┐
                                                   │  ts.createPrinter│
                                                   │  .printFile()   │
                                                   └─────────────────┘
                                                          │
                                                          ▼
                                                   ┌─────────────────┐
                                                   │  .ts Source File│
                                                   └─────────────────┘
```

### Component Structure

```
scripts/dbus2ts/
├── index.ts           # Main entry point, exports, CLI
├── parser.ts          # XML parsing (moved from current)
├── types.ts           # Internal AST types (DBusInterface, etc.)
├── mapper.ts          # Type mapping (dbusSignatureToType)
├── ast-builder.ts     # AST construction utilities (new)
├── transformer.ts     # DBus AST → TypeScript AST (new)
└── emitter.ts         # Code printing (ts.createPrinter)
```

### Key Technical Decisions

1. **TypeScript Compiler API over other libraries**: Already in dependencies, no additional packages needed
2. **AST-first approach**: Build all code as AST before any string conversion
3. **Functional transformation**: Pure functions from DBus types → ts.Node types
4. **Separate transformation from emission**: Transformer produces AST, emitter prints it

### Data Flow

```mermaid
flowchart TD
    A[DBus XML String] -->|parseDBusIntrospection| B[DBusInterface[]]
    B -->|transformInterface| C[ts.ClassDeclaration[]]
    B -->|createInputInterface| D[ts.InterfaceDeclaration[]]
    B -->|createOutputInterface| E[ts.InterfaceDeclaration[]]
    C --> F[ts.SourceFile]
    D --> F
    E --> F
    F -->|ts.createPrinter| G[Final TypeScript Code]
```

## 5. Implementation Roadmap

### Phase 1: Setup & Infrastructure

**Goal**: Create directory structure and foundational modules

- [ ] Create `scripts/dbus2ts/` directory
- [ ] Create `types.ts` - Move internal AST types (DBusInterface, DBusMethod, etc.)
- [ ] Create `parser.ts` - Move XML parsing logic
- [ ] Create `mapper.ts` - Move type mapping logic (dbusSignatureToType)
- [ ] Create `ast-builder.ts` - AST construction utilities module
- [ ] Create `emitter.ts` - Code printing module using `ts.createPrinter()`
- [ ] Create `transformer.ts` - Main transformation logic (stub for now)
- [ ] Update `index.ts` - Re-export from new structure, CLI entry point
- [ ] Ensure existing tests still pass after file reorganization

### Phase 2: AST Builder Implementation

**Goal**: Implement helper functions for common AST patterns

- [ ] `createImportDeclaration()` - `import * as dbus from "@homebridge/dbus-native"`
- [ ] `createDBusErrorClass()` - The DBusError class with constructor
- [ ] `createInterfaceDeclaration()` - Export interface with optional JSDoc
- [ ] `createClassDeclaration()` - Export class with constructor
- [ ] `createConstructorDeclaration()` - Constructor with bus, service, objectPath params
- [ ] `createMethodDeclaration()` - Async method returning Promise
- [ ] `createPropertyGetter()` - get<Property>() method
- [ ] `createPropertySetter()` - set<Property>() method
- [ ] `createSignalMethod()` - on<Signal>() subscription method
- [ ] `addJSDocComment()` - Helper for adding JSDoc to any node
- [ ] Utility: PascalCase/camelCase conversion helpers

### Phase 3: Transformer Implementation

**Goal**: Convert DBus AST to TypeScript AST

- [ ] `transformInterface(iface, config)` → `ts.ClassDeclaration`
- [ ] `transformMethod(method, ifaceName)` → `ts.MethodDeclaration`
  - Handle 0, 1, or multiple input args
  - Handle 0, 1, or multiple output args
  - Generate Promise wrapper with bus.invoke()
- [ ] `transformProperty(prop, ifaceName)` → `[getter, optionalSetter]`
- [ ] `transformSignal(signal, ifaceName)` → `ts.MethodDeclaration`
  - Include addMatch, signals.on, unsubscribe logic
- [ ] `createInputInterface(method)` → `ts.InterfaceDeclaration | null`
  - Only for methods with multiple input args
- [ ] `createOutputInterface(method)` → `ts.InterfaceDeclaration | null`
  - Only for methods with multiple output args
- [ ] `transformAll(interfaces, config)` → Complete `ts.SourceFile`

### Phase 4: Integration & Generator Update

**Goal**: Wire everything together in the Generator class

- [ ] Update `Generator.generate()` to use new pipeline:
  1. Parse XML (existing)
  2. Transform to TypeScript AST (new)
  3. Create source file with all declarations
  4. Print to string
  5. Write to file
- [ ] Remove old string-based template functions
- [ ] Update exports in `index.ts`
- [ ] Clean up any dead code

### Phase 5: Testing & Validation

**Goal**: Ensure generated code is correct and tests pass

- [ ] Update existing tests to work with new AST-based output
- [ ] Add unit tests for AST builder utilities
- [ ] Add unit tests for transformer functions
- [ ] **Fixture Testing**: Test against `fixtures/file-chooser-introspection.xml`
  - [ ] Generate TypeScript client for all interfaces in fixture
  - [ ] Verify generated code compiles without errors
  - [ ] Test complex types: `a{sv}`, `a{sa{sv}}`, `as`, `av`, `o`
  - [ ] Test all method patterns: 0 args, single arg, multiple args
  - [ ] Test all property access patterns: read-only, readwrite
  - [ ] Test signals with multiple arguments
  - [ ] Verify generated classes have correct interface names
- [ ] **Live DBus Testing**: Test against real system services
  - [ ] Introspect `org.freedesktop.DBus` (bus daemon)
  - [ ] Introspect `org.freedesktop.portal.Desktop` services if available
  - [ ] Test with `dbus-send` or direct introspection calls
  - [ ] Verify generated clients can connect to real services
  - [ ] Test at least 3 different real-world interfaces
- [ ] **Integration Tests**: Create test that generates and compiles code
- [ ] Run full test suite: `pnpm run check`
- [ ] Compare generated output functionality with previous version

### Phase 6: Cleanup & Finalization

**Goal**: Remove old code and finalize

- [ ] Delete old monolithic `dbus2ts.ts` if fully migrated
- [ ] Remove any unused exports
- [ ] Update any documentation references
- [ ] Final review and verify `pnpm run check` passes

## 6. Testing Strategy

### Test Sources

#### 1. Fixture File: `fixtures/file-chooser-introspection.xml`

This file contains real-world DBus introspection data from the xdg-desktop-portal:

**Interfaces to test:**

- `org.freedesktop.DBus.Properties` - Standard property interface (Get, GetAll, Set, PropertiesChanged)
- `org.freedesktop.DBus.Introspectable` - Simple interface (Introspect)
- `org.freedesktop.DBus.Peer` - Ping/GetMachineId
- `org.freedesktop.portal.Settings` - Complex types: `a{sa{sv}}`, signals, read-only property
- `org.freedesktop.portal.Notification` - Multiple methods, signals with args, read-only properties
- `org.freedesktop.portal.FileChooser` - Methods with multiple input args, `a{sv}` maps

**Key test cases from fixture:**

- Methods with no args (Ping)
- Methods with single output (Introspect, GetMachineId)
- Methods with multiple inputs (ReadOne, OpenFile)
- Methods with complex return types (ReadAll → `a{sa{sv}}`)
- Properties with read-only access
- Signals with multiple arguments
- Annotations (Qt type hints - should be ignored but not break parsing)

#### 2. Live DBus Services

For real-world validation, test against actual system services:

**Target services:**

- `org.freedesktop.DBus` - The message bus itself
- `org.freedesktop.portal.Desktop` - Portal services (if running)
- Session/system bus services available on test environment

**Test approach:**

```bash
# Introspect live services
dbus-send --session --dest=org.freedesktop.DBus --type=method_call --print-reply /org/freedesktop/DBus org.freedesktop.DBus.Introspectable.Introspect

# Use generated client to call methods
```

### Test Coverage Requirements

- [ ] All interface types from fixture generate valid TypeScript
- [ ] Generated code passes TypeScript compilation
- [ ] Live introspected interfaces generate valid code
- [ ] At least 80% code coverage on new AST modules

## 7. Success Metrics

- [ ] All tests pass (`pnpm run test`)
- [ ] No type errors (`pnpm run typecheck`)
- [ ] No lint errors (`pnpm run lint`)
- [ ] Generated code compiles successfully
- [ ] Generated code maintains functional parity with old version
- [ ] Fixture file `file-chooser-introspection.xml` generates working client code
- [ ] Live DBus introspection produces valid TypeScript for at least 3 real services
