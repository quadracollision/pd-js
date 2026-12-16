# Pd.js

Pd.js runs the Pure Data Vanilla 0.56-2 engine and libpd in a browser AudioWorklet. Open and edit standard `.pd` patches, play audio, use MIDI with browser permission, and save the source or a project ZIP.

## Run locally

Use Node.js 22 or newer. Install and activate Emscripten SDK 4.0.22 and load `emsdk_env.sh` in your shell. [Emscripten installation guide](https://emscripten.org/docs/getting_started/downloads.html)

```sh
npm run build
npm start
```

Open [localhost:8189](http://localhost:8189/) and choose **Media → Start audio**. Click a pitch in the sample patch. Drag a `.pd` file or a project ZIP into the editor to open another patch. Use **Tools → Source** to see the patch text.

Set `PORT` to change the local port. For deployment, serve the generated `web/` directory over HTTPS. Run `npm test` after building.

## Build musical devices

Open **Help** and select a lesson under **Build musical devices**. Start with **First voice**, then try **Pluck synth**, **Kick drum**, and **Eight-step bass sequencer**. The next four lessons cover filtered noise, echo, samples, and MIDI. Each patch has a suggested edit. Use **Edit → Edit Mode** to change a box, then leave Edit Mode to play the patch.

In **More musical devices**, try the filter synth, three-track drum machine, chord synth, tremolo pedal, glide bass, loop player, stereo mixer, and generative melody box. Open a drum or mixer subpatch to follow the wiring for one voice or channel.

To build **First voice** from a blank patch:

1. Choose **File → New**. In Edit Mode, use **Put → Object** to make three boxes containing `osc~ 220`, `*~ 0.06`, and `dac~ 1 2`.
2. Click the oscillator's outlet and then the multiplier's left inlet. Connect the multiplier's outlet to both inlets of `dac~`.
3. Use **Put → Message** to make a message containing `330`. Connect it to the oscillator's left inlet.
4. Leave Edit Mode, start audio, and click the message. The oscillator changes to 330 Hz. Try adding a second pitch.

The `~` objects process a continuous audio signal. A message sends a value when you click it. The volume box scales the signal before it reaches the speakers.

This edition includes the browser editor and the Vanilla objects. Desktop binary externals and subprocess objects such as `pd~` require native Pd. The build includes the upstream Pure Data, FreeType, and bundled font license notices under `web/engine/`.

## rosettastone

Find the rosettastone examples under **Help**.

- [Soft pluck with named notes](https://quadracollision.github.io/pd-js/?example=rosetta-soft-pluck) turns note names such as `C4` and `G4` into playable sounds with one `[soft-pluck]` box. Start audio and click a note. Choose **File → Save project** to keep the instrument and its library together.
- [Imported instruments](https://quadracollision.github.io/pd-js/?example=rosettastone) imports an oscillator and a chime. Start audio and click either Play toggle.
- [Temperature conversion](https://quadracollision.github.io/pd-js/?example=rosetta-temperature) wires a formula into `[define fahrenheit]` and uses `[fahrenheit]` in two places.
- [Renamed imports](https://quadracollision.github.io/pd-js/?example=rosetta-renamed-imports) imports `[convert]` from two libraries under the names `[centimeters]` and `[seconds]`.

To define your own name, make an object box such as `[osc~ 440]`, then connect its outlet to a second box containing `[define tone]`. Each new `[tone]` box is its own oscillator, with the same ports and starting frequency. You can wire a Pd abstraction to a definition the same way.

To share definitions, put them in a separate patch such as `instruments.pd`. Add it and any companion abstractions to the project. In the main patch, create `[import instruments.pd]` and place `[tone]` anywhere in that patch, including in subpatches. Imports can use a relative folder path. Use `[import instruments.pd only tone]` to select names or `[import instruments.pd rename tone lead]` to bring in one name under a different spelling.

Definition changes apply to newly created boxes. Reopen the patch to apply them to existing boxes. Save a project ZIP to keep the main patch and its companions together. rosettastone uses ordinary `.pd` patch text and runs in this browser build.
