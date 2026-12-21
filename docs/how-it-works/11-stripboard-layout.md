# How to plan a stripboard layout

**In short**

- On a **stripboard** (Veroboard) every row of holes is one copper strip. A strip is a wire you get for free.
- Give each net a strip, put the parts **across** the strips, and **cut** a strip wherever two pins of a part would be joined by mistake.
- Under every DIP chip, cut all strips between the two pin rows.
- Below is a complete 555 blinker as a strip table, with every cut and link.
- boardroute plans **perfboard** (separate pads), not strips. If your strip layout fills up with cuts and links, the same circuit is often easier there.

---

## How the board works

The holes are 2.54 mm (0.1 inch) apart, as on perfboard. The difference is the copper: the holes of one row are connected by a strip along the whole board, and neighbouring strips are not connected.

That gives you three tools:

| Tool | What it does |
|---|---|
| Strip | connects everything soldered into the same row |
| Cut | splits one strip into two separate parts |
| Link | a piece of wire that connects two strips |

The parts themselves do the rest. A resistor whose legs go into two different strips connects these two strips.

## The method, step by step

1. **List the nets.** A net is a group of pins that are connected: ground, supply, "pin 2, pin 6 and the capacitor". Every net needs at least one strip.
2. **Place the chips first,** with their pin rows across the strips, so every pin gets its own strip. Resistors and capacitors can go around them.
3. **Cut under each chip.** Pin 1 and pin 8 of a DIP-8 sit on the same strip. Without a cut between them they are shorted. A DIP-8 needs four cuts, a DIP-16 eight.
4. **Name the strips.** After the cut, each strip has a left and a right half. Write the net next to each half.
5. **Join what belongs together.** If a net sits on two strips, add a link. If a part belongs between two nets, put it across their strips.
6. **Keep resistors and links off their own strip.** A resistor that lies along one strip is bridged by the copper and does nothing, unless you cut the strip below it.
7. **Draw it from both sides.** You place parts from the top but cut the strips from below, where left and right are swapped. This is the most common mistake.

## Example: a 555 LED blinker

The chip sits across four strips, A to D. All four are cut between the pin rows. Strip E stays whole.

| Strip | Left half | Cut | Right half |
|---|---|---|---|
| A | pin 1, **GND** | yes | pin 8, **VCC** |
| B | pin 2, TRIG | yes | pin 7, DIS |
| C | pin 3, OUT | yes | pin 6, THR |
| D | pin 4, RESET | yes | pin 5, CTRL |
| E | **LED** | no | LED |

These parts and links complete it:

| Part | From | To |
|---|---|---|
| Link 1 | B left (pin 2) | C right (pin 6) |
| Link 2 | D left (pin 4) | A right (VCC) |
| R1, 1 kΩ | A right (VCC) | B right (pin 7) |
| R2, 100 kΩ | B right (pin 7) | C right (pin 6) |
| C1, 10 µF | B left (plus) | A left (minus, GND) |
| C2, 10 nF | D right (pin 5) | A left (GND) |
| R3, 330 Ω | C left (pin 3) | E |
| LED | E (longer leg) | A left (GND) |
| Supply, 9 V | A right (plus) | A left (minus) |

Four cuts, two links, five strips. With these values the LED flashes about seven times in ten seconds.

## Make the cuts and check them

A strip is cut at a hole, with a track cutter or a 3 mm drill bit turned by hand. Turn it until no copper is left at the edge of the hole. A thin remaining bridge is hard to see and easy to miss.

Before you put the chip in, check with a multimeter in continuity mode and no power connected:

- both sides of each cut: **no** beep
- each strip against its neighbours: **no** beep, otherwise solder has run across
- supply plus against ground: **no** beep

## Software for stripboard layouts

- **[DIY Layout Creator](https://github.com/bancika/diy-layout-creator)** is free and open source. You draw the layout by hand, on stripboard, perfboard and other board types.
- **[VeroRoute](https://sourceforge.net/projects/veroroute/)** is free and open source too, and made for Veroboard.
- **Squared paper** works for small circuits: one line per strip, a cross for each cut.

## When perfboard is easier

On stripboard the strips decide where parts can go. With several chips or a module such as an ESP32, most strips have to be cut, and many links are needed. On perfboard nothing is connected until you connect it, so there is nothing to cut.

That is also the kind of board **boardroute** can plan for you: enter the circuit, press **Wire** and **Compact**, and you get the finished layout with all wires. A 555 blinker like the one above fits on 8 × 7 holes there:

<!-- board: blinker555 | A 555 blinker on perfboard, laid out by boardroute on 8 × 7 = 56 holes: no cuts and no jumper wires. -->

You can build this layout on perfboard with separate pads. It does **not** work on stripboard, because the strips would short it.

→ [Open the 555 blinker in boardroute](/?example=blinker-555) · [Perfboard, stripboard or breadboard?](08-perfboard-vs-stripboard-vs-breadboard.md) · [How to plan a perfboard layout](01-perfboard-layout-explained.md) · [NE555 pinout](/parts/ne555-timer/)
