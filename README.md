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

This edition includes the browser editor and the Vanilla objects. Desktop binary externals and subprocess objects such as `pd~` require native Pd. The build includes the upstream Pure Data, FreeType, and bundled font license notices under `web/engine/`.
