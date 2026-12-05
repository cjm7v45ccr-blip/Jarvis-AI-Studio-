import type { VaultItem } from '../types/jarvis';

export function extractWikilinks(markdown: string): string[] {
  const matches = markdown.match(/\[\[([^\]]+)\]\]/g) ?? [];
  const unique = new Set<string>();
  for (const m of matches) {
    const inner = m.slice(2, -2).split('|')[0].trim();
    if (inner) unique.add(inner.toLowerCase());
  }
  return Array.from(unique);
}

export function createStarterNotes(): VaultItem[] {
  const now = Date.now();
  const defs: Array<{
    path: string;
    title: string;
    folder: VaultItem['folder'];
    summary: string;
    tags: string[];
    content: string;
  }> = [
    {
      path: 'projects/bertopad-pcb-hardware.md',
      title: 'BertoPad PCB Hardware',
      folder: 'projects',
      summary:
        'Custom 3×3 mechanical macropad (100×100 mm FR-4 KiCad 10 PCB) with back-mounted ESP32 DevKit V1, 9 MX switches, dual KY-040 encoders, OLED + MPU-6050 IMU, and pre-order +3.3V copper pour fix.',
      tags: ['hardware', 'pcb', 'kicad', 'esp32', 'bertopad'],
      content: `# BertoPad PCB Hardware

Custom 3×3 mechanical macropad designed in **KiCad 10** as a **100 × 100 mm, 2-layer 1.6 mm FR-4 PCB**.

## Core Architecture
- **MCU**: Back-mounted 30-pin **ESP32 DevKit V1** (socketed on rear side for slim front profile — see [[bertopad-enclosure]]).
- **Switches**: 9 Cherry MX-compatible mechanical switches (**SW1–SW9**), standard **19.05 mm pitch**.
  - Switch GPIO mapping: **GPIOs 26, 27, 14, 16, 17, 5, 13, 4, 23**.
- **Rotary Encoders**: Dual front-mounted **KY-040** rotary encoders.
  - Primary / pull-up lines: **GPIO34, GPIO35, GPIO15** with **10 kΩ external pull-ups** (required because GPIO34/35 are input-only without internal pull-ups).
  - Encoder 2 push-switch (SW): **GPIO25**.
- **Display & IMU (I2C Bus)**:
  - **0.96" I2C OLED** (128×64) + **GY-521 MPU-6050 IMU** at address **0x68**.
  - Shared I2C pins: **GPIO22 (SCL)** and **GPIO21 (SDA)**.
- **Status LEDs**: Intentionally kept **off** for a clean matte desk presence.

## Pre-Order Fabrication Checklist (BLOCKER)
- **CRITICAL FIX NEEDED**: Resolve **3 disconnected +3.3V copper pour islands on F.Cu** before generating final Gerbers and ordering from **JLCPCB**, **PCBWay**, or **OSH Park**.
- Add stitching vias to tie isolated +3.3V pours back to the main +3.3V rail and re-run DRC with zero unconnected net warnings.

## Related
- Firmware: [[bertopad-firmware]]
- Web Configurator: [[bertopad-studio]]
- 3D Enclosure: [[bertopad-enclosure]]`,
    },
    {
      path: 'projects/bertopad-firmware.md',
      title: 'BertoPad Firmware (v4.12.1)',
      folder: 'projects',
      summary:
        'esp32_macropad.ino v4.12.1 for Arduino/PlatformIO supporting 3 BLE hosts, Wi-Fi + Vizio SmartCast TV control, USB Web Serial + HTTP APIs, Guided Setup, and USB OTA.',
      tags: ['firmware', 'esp32', 'arduino', 'platformio', 'ble', 'bertopad'],
      content: `# BertoPad Firmware — esp32_macropad.ino (v4.12.1)

Embedded C++ firmware built for **Arduino / PlatformIO** running on the [[bertopad-pcb-hardware]] 30-pin ESP32 DevKit V1.

## Key Capabilities
- **Multi-Host Bluetooth**: Seamless switching across **3 BLE HID hosts**.
- **Wi-Fi & Smart Home**: Local Wi-Fi connectivity plus direct **Vizio SmartCast TV control** (power, volume, input switching, navigation).
- **Dual Configuration APIs**: Full **USB Web Serial** JSON protocol and local **HTTP APIs** consumed by [[bertopad-studio]].
- **Guided Setup**: Interactive onboarding flow for pairing BLE hosts, Wi-Fi credentials, and encoder detent calibration.
- **USB OTA**: Firmware updates streamed cleanly over USB without leaving the studio workflow.
- **Peripherals**: Reads SW1–SW9 matrix, dual KY-040 encoders, 128×64 OLED renderer, and MPU-6050 (0x68) gyro telemetry for 3D live orientation.

## Related
- Hardware Pinout: [[bertopad-pcb-hardware]]
- Companion Web App: [[bertopad-studio]]`,
    },
    {
      path: 'projects/bertopad-studio.md',
      title: 'BertoPad Studio Web Configurator',
      folder: 'projects',
      summary:
        'Vercel-hosted web configurator with Web Serial, Demo Mode, 3D Live Gyro view, 128×64 OLED Composer, Macros Action Flow, and Guided Setup.',
      tags: ['web', 'vercel', 'web-serial', 'bertopad', 'studio'],
      content: `# BertoPad Studio (Vercel Web Configurator)

Browser-based companion studio deployed on **Vercel** for configuring [[bertopad-firmware]] over **Web Serial** without installing native drivers.

## Core Modules
- **Web Serial Connection**: Live bidirectional JSON sync with the ESP32 macropad over USB.
- **Demo Mode**: Full interactive preview without hardware attached.
- **3D Live Gyro View**: Real-time 3D board orientation driven by MPU-6050 IMU packets from [[bertopad-pcb-hardware]].
- **128×64 OLED Composer**: Pixel-level canvas editor for designing custom status screens and idle graphics.
- **Macros Action Flow**: Visual multi-step macro builder supporting keystrokes, delays, BLE host switches, and Vizio SmartCast commands.
- **Guided Setup**: Step-by-step first-time hardware commissioning wizard.

## Related
- Firmware: [[bertopad-firmware]]
- Hardware: [[bertopad-pcb-hardware]]
- AI Assistant Integration: [[jarvis-assistant]]`,
    },
    {
      path: 'projects/bertopad-enclosure.md',
      title: 'BertoPad 3D CAD Enclosure',
      folder: 'projects',
      summary:
        'Onshape 3D CAD enclosure engineered around the 100×100 mm BertoPad PCB with back-side ESP32 socket cavity and front-side KY-040 encoder clearance.',
      tags: ['cad', 'onshape', '3d-print', 'enclosure', 'bertopad'],
      content: `# BertoPad Onshape 3D CAD Enclosure

Precision 3D-printable mechanical housing designed in **Onshape** specifically for the 100 × 100 mm [[bertopad-pcb-hardware]] board.

## Mechanical Requirements
- **Back-Side ESP32 Socket Cavity**: Recessed lower chassis clearance to accommodate the rear-mounted 30-pin ESP32 DevKit V1 headers and USB-C/micro-USB cable strain relief.
- **Front-Side Encoder Clearance**: Precision top-plate cutouts and knurled knob clearances for both front-mounted **KY-040** rotary encoders.
- **Switch Plate**: 3×3 MX switch cutout grid at 19.05 mm pitch plus window bezel for the 0.96" I2C OLED display.
- **Fastening**: M3 corner standoffs and angled ergonomic desk tilt (~6°).

## Related
- PCB Specs: [[bertopad-pcb-hardware]]`,
    },
    {
      path: 'projects/jarvis-assistant.md',
      title: 'J.A.R.V.I.S. AI Assistant',
      folder: 'projects',
      summary:
        'Real-time multimodal Gemini Live J.A.R.V.I.S. personal AI assistant with 3D Knowledge Galaxy, IndexedDB vault, autonomous multi-step agent, and sandboxed Three.js 3D Workshop.',
      tags: ['ai', 'jarvis', 'gemini-live', 'threejs', 'assistant'],
      content: `# J.A.R.V.I.S. Personal AI Assistant

Local-first / Gemini Live multimodal personal assistant featuring real-time native audio, screen & webcam sight, a 3D Knowledge Galaxy, real file uploads, a multi-step agent loop, and a live Three.js 3D Workshop.

## Core Architecture Goals
- **Native Voice & Sight**: Gemini Live API with 16 kHz PCM capture, gapless 24 kHz playback, self-echo guard, and strict FIFO zero-cutoff speech queue.
- **Real Knowledge Vault**: Every node in the 3D Knowledge Galaxy maps 1-to-1 to real notes and uploaded computer files in IndexedDB.
- **3D Workshop**: Modular Three.js streaming builder in a strict CSP sandbox with machined \`W\` primitives, exploded view leader labels, and STL export for 3D printing.
- **Persona**: Dry, impeccably polite British butler with razor wit.

## Related
- Web Engineering Patterns: [[bertopad-studio]]
- Coding Practice: [[python-makecode]]
- Daily Workflow: [[daily-habits]]`,
    },
    {
      path: 'study/chemistry-aleks.md',
      title: 'ALEKS Chemistry Study Workflow',
      folder: 'study',
      summary:
        'Structured ALEKS chemistry study routine, knowledge-check preparation, stoichiometry & thermochemistry focus topics, and lesson progress tracker.',
      tags: ['study', 'chemistry', 'aleks'],
      content: `# ALEKS Chemistry Study Workflow & Lesson Tracker

## Workflow Strategy
1. Tackle **3–5 ALEKS topics per focused session** before a scheduled Knowledge Check.
2. Write out dimensional analysis units explicitly on paper (moles, molar mass, Avogadro's number, molarity) to avoid silly rounding errors.
3. Review missed explanations immediately and capture tricky formulas into \`captures/\` using J.A.R.V.I.S.

## Focus Areas
- Stoichiometry & limiting reactants
- Chemical equilibrium & Le Chatelier's principle
- Acid-base titrations, pH/pOH calculations, and buffer solutions
- Thermochemistry (enthalpy, calorimetry, Hess's Law)

## Schedule Tie-In
- Paired with evening focus blocks in [[daily-habits]].`,
    },
    {
      path: 'study/python-makecode.md',
      title: 'Python & MakeCode Arcade Coursework',
      folder: 'study',
      summary:
        'Python programming fundamentals, MakeCode Arcade game logic, sprite mechanics, and weekly check-in milestones.',
      tags: ['study', 'python', 'makecode', 'arcade', 'coding'],
      content: `# Python & MakeCode Arcade Coursework

## Core Tracks
- **Python**: Functions, loops, dictionaries, list comprehensions, file I/O, and clean modular problem solving.
- **MakeCode Arcade**: Tilemaps, sprite physics, overlap events, game loops, state machines, and pixel-art polish.

## Weekly Check-In Checklist
- Verify all weekly assignments and lab exercises are committed and tested.
- Review edge-case inputs and refactor duplicated helper logic.
- Prep questions ahead of weekly instructor check-ins.

## Connections
- Shares scripting concepts with [[jarvis-assistant]] and daily consistency goals in [[daily-habits]].`,
    },
    {
      path: 'routines/daily-habits.md',
      title: 'Daily Walking Workouts & Habits',
      folder: 'routines',
      summary:
        'Daily walking workout targets, hydration & sleep consistency, and study block habits supporting ALEKS chemistry and Python coursework.',
      tags: ['routines', 'walking', 'habits', 'fitness'],
      content: `# Daily Walking Workouts & Habit Tracking

## Daily Core Anchors
- **Walking Workout**: 30–45 minute brisk daily walk (target 8,000–10,000 steps) to clear the mind and maintain steady energy.
- **Deep Work Blocks**:
  - Chemistry practice session -> [[chemistry-aleks]]
  - Python & MakeCode Arcade labs -> [[python-makecode]]
- **Maker / Hardware Tinkering**: Evening check-ins on [[bertopad-pcb-hardware]] and [[jarvis-assistant]].
- **Evening Wind-Down**: Log quick captures and tomorrow's top 3 tasks with J.A.R.V.I.S.`,
    },
    {
      path: 'profiles/user-persona.md',
      title: 'User Profile & Autonomous Memory',
      folder: 'projects',
      summary:
        'Living user profile automatically updated by J.A.R.V.I.S.: preferences, hardware specs, active goals, coding habits, and design taste.',
      tags: ['profile', 'memory', 'personalization', 'jarvis'],
      content: `# User Profile & Autonomous Knowledge Memory

*This document is continuously updated by J.A.R.V.I.S. in the background to personalize responses, 3D builds, and research.*

## Identity & Core Projects
- **Creator / User**: Remberto
- **Primary Hardware Projects**: [[bertopad-pcb-hardware]] (ESP32 DevKit V1 3×3 macropad with KiCad 10, Cherry MX, dual KY-040 encoders).
- **Firmware & Software**: [[bertopad-firmware]], [[bertopad-studio]] on Vercel, Python automation, Three.js 3D modeling.

## Aesthetic & Design Preferences
- **Visuals**: Dark industrial minimalist, cyan/electric blue (#00f0ff / #38b6ff) accents, matte finishes.
- **Hardware Units**: Millimeters (mm), precise machining clearances (0.2–0.3 mm tolerances for 3D printing).
- **Communication Style**: Direct, concise, dry British wit with razor-sharp competence.

## Autonomous Agent Instructions
- Search vault notes first; if incomplete or topic is external/new, autonomously search DuckDuckGo.
- Automatically link related notes with [[wikilinks]] in the 3D Knowledge Galaxy.
- Keep spoken updates crisp: 1 to 2 sentences during live builds.`,
    },
  ];

  return defs.map((d, idx) => ({
    id: `seed:${d.path}`,
    path: d.path,
    title: d.title,
    folder: d.folder,
    kind: 'note',
    mimeType: 'text/markdown',
    ext: '.md',
    size: new Blob([d.content]).size,
    content: d.content,
    summary: d.summary,
    links: extractWikilinks(d.content),
    tags: d.tags,
    createdAt: now - (defs.length - idx) * 60_000,
    updatedAt: now - (defs.length - idx) * 60_000,
  }));
}
