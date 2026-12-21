---
title: Mobile Development Tools
description: List Android devices and iOS simulators, manage ADB port forwarding, clear app data, and debug mobile Tauri apps.
---

# Mobile Development Tools

Tools for discovering and controlling Android emulators/devices and iOS simulators when developing Tauri v2 mobile apps.

| Operation | Legacy Tool | Summary |
|---|---|---|
| `tauri_session(op: "devices")` | `list_devices` | List available Android devices and iOS simulators. |
| `tauri_native(op: "mobile")` | — | Run ADB reverse port forwarding, clear Android app data, or list devices. |
| `tauri_logs(op: "read")` | `read_logs` | Read `android` (logcat) or `ios` (simulator) logs. |

---

## List Devices

**Consolidated:** `tauri_session(op: "devices")` · **Legacy:** `list_devices`

List connected Android devices/emulators and booted iOS simulators. Takes no required parameters.

```json
{
  "name": "tauri_session",
  "arguments": {
    "op": "devices",
    "params": {}
  }
}
```

Example output:

```text
Android Devices:
emulator-5554 device product:sdk_gphone64_arm64 model:sdk_gphone64_arm64 device:emu64a

iOS Booted Simulators:
iPhone 15 Pro (XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX) (Booted)
```

---

## Mobile Bridge Operations

**Consolidated:** `tauri_native(op: "mobile")`

Run direct ADB and iOS simulator helper commands without leaving MCP.

| Name | Type | Required | Description |
|---|---|---|---|
| `mobileAction` | `'adb_reverse' \| 'adb_clear_data' \| 'adb_devices' \| 'ios_list'` | Yes | Mobile bridge action to run (defaults to `'adb_devices'`). |
| `packageId` | `string` | For `adb_clear_data` | Android application ID (e.g., `com.example.myapp`). |
| `port` | `number` | No | TCP port for `adb_reverse` (defaults to `9223`). |

::: warning Read-only mode
`adb_reverse` and `adb_clear_data` are blocked when the server is running with `--read-only`.
:::

### Forward bridge port with ADB reverse

```json
{
  "name": "tauri_native",
  "arguments": {
    "op": "mobile",
    "params": {
      "mobileAction": "adb_reverse",
      "port": 9223
    }
  }
}
```

### Reset Android app state

```json
{
  "name": "tauri_native",
  "arguments": {
    "op": "mobile",
    "params": {
      "mobileAction": "adb_clear_data",
      "packageId": "com.example.myapp"
    }
  }
}
```

---

## Typical Mobile Workflow

1. List targets with `tauri_session(op: "devices")`.
2. Start the app with `tauri android dev` or `tauri ios dev`.
3. On Android, forward the bridge port using `tauri_native(op: "mobile", params: { mobileAction: "adb_reverse", port: 9223 })` so the app is reachable on `localhost:9223`.
4. Connect using `tauri_session(op: "connect", params: { action: "start" })` (or pass `host` for a physical device on your LAN).
5. Inspect runtime logs with `tauri_logs(op: "read", params: { source: "android" })` or `{ source: "ios" }`.
