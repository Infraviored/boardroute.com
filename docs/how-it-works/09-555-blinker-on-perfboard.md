# 555 LED blinker on perfboard: a worked layout

**In short**

- The classic astable 555 circuit: a timer chip, three resistors, three capacitors, an LED and a power header. Nine parts, seven nets.
- boardroute's best layout is 8 × 7 = 56 holes, wired without any jumper wire.
- Below: what the circuit does, how to read the layout, and a link that opens it in the app so you can run it yourself.

---

## The circuit

A 555 timer wired as an astable oscillator switches its output on and off by itself. The output (pin 3) drives an LED through a 330 Ω resistor. Two resistors (1 kΩ and 10 kΩ) and a 10 µF capacitor set the speed: with these values it blinks about seven times per second. Change the capacitor or the resistors to slow it down.

| Part | Value | Connects |
|---|---|---|
| U1 | NE555, DIP-8 | the timer |
| R1 | 1 kΩ | supply to discharge (pin 7) |
| R2 | 10 kΩ | discharge (pin 7) to threshold (pins 2 and 6) |
| C1 | 10 µF | threshold to ground |
| C2 | 10 nF | control (pin 5) to ground |
| C3 | 100 nF | supply to ground, close to the chip |
| R3 | 330 Ω | output (pin 3) to the LED |
| D1 | red LED | R3 to ground |
| J1 | 2-pin header | power in |

## The layout

<!-- board: blinker555 | The 555 blinker on 8 × 7 = 56 holes. Each colour is one net; pins are circles, wires run between them on the solder side. -->

The drawing shows the board the way boardroute draws it: the parts as they sit on top, the wires underneath. To build it, turn the board over: the solder side is a mirror image, so use the **B** key in the app to see it the way you will work on it.

Things to notice:

- **The chip is in the middle.** The DIP-8 takes a block 4 holes long, its two rows 3 holes apart. The small parts are packed around it.
- **Many connections need no wire.** Several pins sit right next to a pin of the same net, so one solder bridge or one bent leg joins them. The search deliberately looks for such placements.
- **No jumpers.** This circuit can be wired on one layer, so no wire has to hop over another.
- **56 holes is not proven minimal.** The part bodies alone need at least 40 holes, so the true minimum lies somewhere between 40 and 56. Nobody knows where.

## Try it

**[Open this circuit in boardroute →](/?example=blinker-555)**

It loads unwired. Press **Wire** to get a first working layout, then **Compact** to let the search shrink it. Every run is a little different. Then drag parts around and press **Compact** again to see how it adapts.

→ [How to plan a perfboard layout](01-perfboard-layout-explained.md) · [How wires find their way](03-how-wires-negotiate.md) · [L293D motor driver on perfboard](10-l293d-motor-driver-on-perfboard.md) · [NE555 pinout](/parts/ne555-timer/) · [The same circuit on stripboard](11-stripboard-layout.md)
