# L293D motor driver on perfboard: a worked layout

**In short**

- A Wemos D1 Mini drives two DC motors through an L293D (DIP-16), with a power header, a 100 µF and a 100 nF capacitor. Seven parts, thirteen nets.
- This is a harder board than the 555 blinker: too many wires have to pass between the two rows of the DIP-16 chip, so boardroute adds two jumper wires.
- Below: the circuit, the layout, why the jumpers are there, and a link to open it in the app.

---

## The circuit

The L293D is a dual H-bridge: each of its two halves drives one motor, forward or backward, from logic signals. Here the microcontroller sets the direction with two input pins per motor (IN1/IN2 and IN3/IN4) and switches each motor on and off with an enable pin (EN1, EN2).

| Part | Role |
|---|---|
| U1, Wemos D1 Mini | the controller: D1, D2, D5, D6 are the direction inputs, D7 and D0 the enables |
| U2, L293D in a DIP-16 | the motor driver: 5 V for its logic (pin 16), the motor supply on pin 8, four ground pins |
| JM1, JM2 | screw terminals for motor A and motor B |
| JP | power header for the motor supply (VM) |
| C1, 100 µF | buffer for the motor supply |
| C2, 100 nF | decoupling for the 5 V logic supply |

Keep the motor supply (VM) separate from the controller's 5 V, and join the grounds. Check your motors' voltage and current against the L293D's limits before you build this.

## The layout

<!-- board: motor-l293d | The motor driver on 14 × 18 holes with two jumper wires (the arcs). -->

Things to notice:

- **The DIP-16 is a wall.** Its pins sit in two rows only 3 holes apart, so every wire that has to get across the chip must squeeze into a narrow corridor between the rows. With four ground pins and ten signal pins on one chip, that corridor fills up quickly.
- **Two jumpers.** When the corridor is full, boardroute lets one wire hop over another: the arcs in the drawing are short insulated wires soldered on the component side. Jumpers are allowed only after about 10 seconds without a jumper-free layout, and it uses as few as possible.
- **A wider chip helps.** A DIP socket with wider row spacing leaves more room between the rows and can remove jumpers. [Can your circuit be built on one layer?](02-can-it-be-routed.md) explains why some circuits need a crossing, and what you can change.

## Try it

**[Open this circuit in boardroute →](/?example=motor-l293d)**

It loads unwired. Press **Wire**, then **Compact**, and see how many jumpers it ends up with on your run.

→ [How to plan a perfboard layout](01-perfboard-layout-explained.md) · [555 LED blinker on perfboard](09-555-blinker-on-perfboard.md) · [L293D pinout](/parts/l293d-motor-driver/) · [Wemos D1 Mini pinout](/parts/wemos-d1-mini/)
