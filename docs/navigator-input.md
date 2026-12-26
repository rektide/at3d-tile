---
type: Guide
title: SpaceNavigator input
resource: /docs/navigator-input.md
description: Check the local Linux joystick stream or browser Gamepad input for USB 046d:c626.
status: draft
generated: { by: "model:openai/gpt-6.3-astra", at: 2026-12-26 }
sources:
  - resource: "opencode://ses_d4b8bd7f8ffez931HwoSgQgmto"
    title: Implemented both input paths and checked neutral hardware state through Chromium and Vite
  - resource: https://github.com/torvalds/linux/blob/master/Documentation/input/joydev/joystick-api.rst
    title: Initial state, absolute joystick events and normalization
  - resource: https://developer.mozilla.org/en-US/docs/Web/API/Gamepad_API/Using_the_Gamepad_API
    title: Browser exposure, connection events and polling
---

# SpaceNavigator input

Run `pnpm dev` on the Linux desktop with the SpaceNavigator connected.
Open the loopback URL Vite prints and select `auto` or `linux`. In DevTools
Network, inspect `/__navigator/events` → **EventStream**, or run:

```sh
curl -N http://127.0.0.1:5173/__navigator/events
```

Expect a `connected` snapshot, then changes only. Push right, pull toward
you and press down in turn: X, Y and Z should go positive. The next three
axes are RX, RY, RZ. All six use `[-1, 1]`; the buttons set bits 0 and 1.
Hold a deflection (silence means unchanged), release to zero, then unplug:
expect `waiting` with zeros and a fresh snapshot after reconnect.

The [dev middleware](../scripts/navigator.ts) shares one read-only
[Linux joystick reader](../scripts/navigator-linux.ts) among local clients.
It finds USB `046d:c626` via sysfs, needs only normal read access to the
matching `/dev/input/jsN`, and closes it when the last client leaves.

On static hosts, [auto](../src/navigator/input.ts) uses the Gamepad API.
Focus the HTTPS or localhost page and press a device button. The browser
must expose the matching USB IDs and six raw axes with two buttons. If it
doesn't, use local Vite. Select `gamepad` to test that path in development.
