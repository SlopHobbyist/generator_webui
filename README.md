# Generator WebUI

## About

Simple webui for "automatic1111 sd-webui-forge-neo" and "lm studio". For local use over LAN.

## Running

1. Start sd-webui-forge-neo with `--api`, and with `--listen` to use this from other devices. Its port is set at the top of `website/forge.js`.
2. Run `python backend/server.py` and open http://localhost:8000/. It needs Python 3.9 or later and nothing else. `--forge` takes the path of the Forge folder, and `--port` another port.

Images are saved by Forge, in its own output folder.

## License

- This repository is licensed under GNU GPLv3. See `./LICENSE.txt` for more info.
- [Wavefront](https://github.com/SlopHobbyist/web-design-wavefront) design language is licensed under GNU GPLv3.
- Font and icon licenses:
  - **Sora** (`Sora-*.woff2`): Copyright 2019 The Sora Project Authors. Licensed under SIL Open Font License 1.1. See `./vendored/web-design-wavefront/assets/fonts/Sora-OFL.txt`.
  - **Roboto** (`Roboto-*.woff2`): Copyright 2011 The Roboto Project Authors. Licensed under SIL Open Font License 1.1. See `./vendored/web-design-wavefront//assets/fonts/Roboto-OFL.txt`.
  - **Roboto Mono** (`RobotoMono-*.woff2`): Copyright 2015 The Roboto Mono Project Authors. Licensed under SIL Open Font License 1.1. See `./vendored/web-design-wavefront//assets/fonts/RobotoMono-OFL.txt`.
  - **Material Icons** (`./vendored/web-design-wavefront/assets/icons.svg`, and the few outlines in `design_language.css` that `ICONS.txt` lists): Copyright Google. Licensed under Apache License 2.0. See `./vendored/web-design-wavefront//assets/icons-LICENSE.txt`.