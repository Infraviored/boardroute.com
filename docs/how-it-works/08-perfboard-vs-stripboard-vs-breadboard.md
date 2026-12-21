# Perfboard vs stripboard vs breadboard: which to use

**In short**

- A **breadboard** is for trying a circuit out: no soldering, nothing permanent.
- A **perfboard** (also called perf board, protoboard or dot board) is a plain board with separate copper pads. You connect them with wire and solder, so you decide every connection.
- A **stripboard** (Veroboard) has copper strips that already join whole rows of holes. You cut the strips where they must not connect.
- boardroute lays out **perfboard** only. It does not support stripboard or breadboards.

---

## Breadboard

A solderless breadboard holds parts and jumper wires in spring contacts. Rows of holes are already connected inside, so you build by pushing legs and wires in, and you can change your mind in seconds. It is the right tool for trying out a circuit, but it is not meant to be permanent: contacts loosen, long wires get messy, and it will not survive vibration or being carried around in a project box.

## Stripboard (Veroboard)

On a stripboard every row of holes is joined by a copper strip. That saves wiring, since a part placed across two rows is connected to whatever else sits on those rows. The price is that the layout becomes a puzzle of its own: you decide which rows carry which signal, and you cut the strips (with a drill bit or a track cutter) wherever two pins of a part would otherwise be shorted. Many classic hobby layouts are published for stripboard for this reason. [How to plan a stripboard layout](11-stripboard-layout.md) shows the method with a complete example.

## Perfboard

On a perfboard the holes have separate pads, or are joined only in a pattern you add yourself. A pad is connected to nothing until you connect it, so every link is a bent leg, a piece of bare wire, a solder bridge or an insulated jumper wire. That takes more soldering than stripboard, but there is nothing to cut and no strip pattern to design around: parts can go wherever they fit, in any direction.

## Which one should I use?

| | Breadboard | Stripboard | Perfboard |
|---|---|---|---|
| Soldering | no | yes | yes |
| Permanent | no | yes | yes |
| Connections already there | rows inside the board | rows of holes, by strip | none |
| Changing the layout | easy | cut strips, hard to undo | unsolder |
| Layout freedom | limited by the rows | limited by the strips | free |

A common path: try the circuit on a breadboard, then build the keeper on perfboard or stripboard. Choose stripboard if the circuit is simple and you like strips doing the wiring work, and perfboard if the circuit is dense, has parts with unusual footprints, or you want the freedom to place things where they fit best.

## What boardroute does

boardroute lays out **perfboard**: separate pads on a 2.54 mm (0.1 inch) grid, wired on the solder side. It places the parts, routes every connection without crossings, adds jumper wires only where the circuit needs them, and shrinks the board. It does not model the copper strips of a stripboard, so it cannot plan strip layouts or strip cuts, and it does not produce breadboard layouts either.

If you have a circuit and want a compact perfboard layout for it, open the app, pick an example or paste your circuit, and press **Wire** and then **Compact**. It runs in your browser and is free.

→ [Open boardroute](/) · [How to plan a perfboard layout](01-perfboard-layout-explained.md) · [How to plan a stripboard layout](11-stripboard-layout.md) · [FAQ](06-faq.md)
