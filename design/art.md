# Art Direction — Ca Trực Bể Sinh Học (SCADA Technical Diorama)

## 1. Conceit & Camera
- **World:** Municipal activated-sludge / preanoxic / submerged MBR wastewater treatment plant viewed through an industrial SCADA control room.
- **Camera:** Side-on cutaway cross-section (`PlantRenderer`) showing concrete basin walls, liquid levels, submerged equipment, overhead IR loop, and underground RAS/WAS piping, paired with a circular 400× PH2 phase-contrast optical eyepiece (`MicroscopeView`).

## 2. Color Palette & Material Ramps
- **SCADA Chassis (Slate Steel):** `#0b141b` (recessed well), `#0f1b24` (console deck), `#162632` (raised module), `#1f3342` (active steel plate), `rgba(156,180,195,0.18)` hairline bevels.
- **Typography & Data:** Crisp high-contrast ice-white `#e9f1f5`, steel-muted `#9cb4c3`, tabular numerals (`font-variant-numeric: tabular-nums`) on all readouts and sparklines.
- **Industrial Accents:** Brass valves & selection halos `#e0a44b`, aerated SCADA teal `#2ec4a6`, QCVN pass emerald `#22c55e`, caution amber `#f0a732`, alarm crimson `#e5534b`.
- **Atmosphere & Climate Shifts:** Dynamic sky & weather ramp inside the cutaway canvas — frosty pale steel with falling snow/mist at `T ≤ 15°C` (CA 03), crisp daylight at `20°C`, warm golden haze at `T ≥ 24°C` (CA 06).

## 3. Lighting & 3-Step Shading
- Overhead daylight illuminates the open-air basins with 3-step flat-vector value ramps (rim highlight, body midtone, contact shadow on concrete apron).
- Water clarity and hue shift continuously with biological state: turbid olive-brown on high bCOD/SVI, aerated turquoise-blue on healthy DO, golden-brown foam crust on Nocardioform outbreaks, dark buoyant sludge chunks on rising N₂ denitrification.
- The SCADA console below uses recessed dark steel surfaces so the bright cutaway plant stage and glowing QCVN LEDs command immediate visual hierarchy.

## 4. Three-Tier Motion Hierarchy
1. **Ambient (Low-salience):** Drifting clouds, rotating clarifier rake arm, slow anoxic impeller, gentle water surface sine waves, subtle aeration audio bed.
2. **Process Feedback (Medium-salience):** Fine-bubble aeration plumes scaling in speed/density with `DO`, IR/RAS flow chevrons, falling white alkali crystals when `alkDose > 0`, real-time SVG sparklines, and live 60fps phase-contrast Vorticella/filament motion.
3. **Event & Action Juice (High-salience):** Brass WAS handwheel rotation on `SRT` changes, skimmer blade sweep with splash droplets (`skim_foam`), chemical dosing shimmer (`ras_chlorine`), pressurized reverse-jet burst (`mbr_backwash`), rotating compliance beacon, subtle restrained camera shake, floating delta callouts (`+3.57 Kiềm`, `O₂ -310 kg/d`), and end-of-day QCVN stamp.

## 5. Interactive Equipment Map (Canvas ↔ Console)
| Canvas Hotspot | Linked Console / Modal | Visual Cue |
|---|---|---|
| `anoxic` / `ir_pipe` | `IR · Tuần hoàn nội` slider card | Brass-teal pulse border |
| `aerobic` / `blower` | `DO · Máy thổi khí` slider card | Brass-teal pulse border |
| `alkali` | `Kiềm · Phễu NaOH` slider card | Brass-teal pulse border |
| `was_valve` | `SRT · Van xả bùn` slider card | Brass-teal pulse border |
| `clarifier` | `Rửa MBR` (CA 07) or `SRT` / Intervention dock | Brass-teal pulse border |
| `microscope` | Opens `#modal-microscope` (400× PH2) | Lens turret audio + live view |
