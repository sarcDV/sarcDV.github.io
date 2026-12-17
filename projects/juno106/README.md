# JUNO-106 — Virtual Analog Polyphonic Synthesizer

A browser recreation of the classic Juno-106 architecture, built with the
Web Audio API and an AudioWorklet DSP engine. No dependencies, no build step
required to play: it is a static site.

- 6 voices, DCO with saw / pulse (PWM) / sub oscillator and noise
- 2-pole VCF with resonance, key follow and envelope modulation
- HPF, VCA, ADSR envelope, LFO
- Stereo BBD-style chorus (I / II)
- 8 banks × 8 patches, manual panel mode, patch write / verify / save
- Web MIDI in / out / thru, computer keyboard playing (A–J / W–U, Z / X octave)

## Play it

Open the GitHub Pages site for this repository in a Chromium-based browser
(Chrome, Edge) for Web MIDI support, click once on the page to start the
audio engine, and play.

> **Secure context required.** AudioWorklet and Web MIDI only run on HTTPS
> or `localhost`. Served over plain HTTP on a LAN address
> (e.g. `http://192.168.1.10:8099`) the interface loads but the synth stays
> silent — the panel shows `AUDIO: NEEDS HTTPS / LOCALHOST` in that case.
> GitHub Pages serves HTTPS, so the published site works as-is.

## Run locally

```bash
node serve.js            # http://localhost:8099
PORT=8080 node serve.js  # custom port
```

To reach it from another machine on your LAN with sound, tunnel it so the
browser still sees `localhost`:

```bash
ssh -L 8099:localhost:8099 user@your-server
# then open http://localhost:8099
```

`HOST=0.0.0.0 node serve.js` exposes the interface on the LAN, but browsers
will block the audio engine over plain HTTP (see above).

## Publish on GitHub Pages

This repository is ready to publish as-is: all asset paths are relative, so
it works from a project subpath (`https://<user>.github.io/<repo>/`), and
`.nojekyll` disables Jekyll processing.

1. Push this folder to a GitHub repository (branch `main`).
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**,
   branch `main`, folder `/ (root)`, and save.
4. After a minute the synth is live at `https://<user>.github.io/<repo>/`.

The `demo/` folder (rendered WAV examples and screenshots, ~15 MB) is not
needed by the site; delete it before committing if you want a lighter repo.

## Develop

```bash
npm test        # DSP / engine / worklet test suite (node --test)
npm run build   # rebuild dist/juno-worklet.js from src/dsp/
npm run verify  # render demo WAVs and measurements into demo/
```

Layout:

- `index.html`, `styles.css` — panel UI
- `src/ui/` — controls, keyboard, MIDI bridge, main wiring
- `src/audio/engine.js` — browser-side AudioWorklet host
- `src/dsp/` — pure DSP modules (also unit-tested in Node)
- `dist/juno-worklet.js` — bundled AudioWorklet processor (generated)
- `tools/` — worklet bundler, headless self-test, audio verification
- `tests/` — test suite
- `serve.js` — zero-dependency local static server

An offline end-to-end self-test of the real worklet is available by opening
the page with `?selftest=1`.

---

Unofficial fan project for educational purposes. Not affiliated with or
endorsed by Roland. JUNO-106 is a trademark of Roland Corporation.
