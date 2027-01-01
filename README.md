# Generator WebUI

## About

Simple webui for "automatic1111 sd-webui-forge-neo". For local use over LAN.

![alt text](https://raw.githubusercontent.com/SlopHobbyist/thumbnails/main/generator_webui_1.png "Example Screenshot | Text to Image screen")

![alt text](https://raw.githubusercontent.com/SlopHobbyist/thumbnails/main/generator_webui_2.png "Example Screenshot | Civit AI Download screen")


## Running

1. Clone this repository beside your `sd-webui-forge-neo` folder, together with its submodule:

   ```
   git clone --recurse-submodules https://github.com/SlopHobbyist/generator_webui
   ```

   If you already cloned it without the submodule, run `git submodule update --init` in it.
2. Start [sd-webui-forge-neo](https://github.com/Haoming02/sd-webui-forge-classic/tree/neo) with `--api`, and with `--listen` to use this from other devices.
3. Run `python backend/server.py` and open http://localhost:8000/. It needs Python 3.11 or later and nothing else.

Images are saved by Forge, in its own output folder.

## Settings

If Forge is in another folder, is not on port 7860, or gets its models from elsewhere with `--model-ref`, copy `config.example.toml` to `config.toml` and change it there. Start the server again afterwards.

| Setting | What it is | Default |
| --- | --- | --- |
| `forge` | The folder of sd-webui-forge-neo | `sd-webui-forge-neo`, beside this repository |
| `models` | The folder that Forge has its models in. The same as `--model-ref`, if you use that | `models` in the Forge folder |
| `forge_port` | The port that Forge is on | `7860` |
| `port` | The port for this page | `8000` |

`--forge`, `--models`, `--forge-port` and `--port` do the same for one run.

## Forge extensions

Generating images, PNG Info and downloads work without any extensions. These parts need one:

| Extension | What needs it |
| --- | --- |
| [sd-dynamic-prompts](https://github.com/adieyal/sd-dynamic-prompts) | The Wildcards tab, and wildcards in prompts |
| [a1111-sd-webui-tagcomplete](https://github.com/DominikDoom/a1111-sd-webui-tagcomplete) | Tag completion while you type a prompt, and listing wildcards that are in `.yaml` files |
| [stable-diffusion-webui-wd14-tagger](https://github.com/hirorohi03/stable-diffusion-webui-wd14-tagger) | The Tagger tab |

Install them in Forge under Extensions > Install from URL, then restart Forge. Keep the folder names of the first two as they are, since their files are read from `extensions/sd-dynamic-prompts` and `extensions/a1111-sd-webui-tagcomplete`.

## Downloads

The Download tab gets LoRAs and checkpoints from Civitai, and puts them in the `Lora` and `Stable-diffusion` folders of the models folder. Downloads need an API key, which you get at https://civitai.com/user/account. Put it in a file named `civitai-key.txt` beside this one. Anyone who can open the page can start downloads with it, but the page never shows the key.

## Licenses

- This repository is licensed under GNU GPLv3. See `./LICENSE.txt` for more info.
- [Wavefront](https://github.com/SlopHobbyist/web-design-wavefront) design language is licensed under GNU GPLv3.
- Font and icon licenses:
  - **Sora** (`Sora-*.woff2`): Copyright 2019 The Sora Project Authors. Licensed under SIL Open Font License 1.1. See `./vendored/web-design-wavefront/assets/fonts/Sora-OFL.txt`.
  - **Roboto** (`Roboto-*.woff2`): Copyright 2011 The Roboto Project Authors. Licensed under SIL Open Font License 1.1. See `./vendored/web-design-wavefront//assets/fonts/Roboto-OFL.txt`.
  - **Roboto Mono** (`RobotoMono-*.woff2`): Copyright 2015 The Roboto Mono Project Authors. Licensed under SIL Open Font License 1.1. See `./vendored/web-design-wavefront//assets/fonts/RobotoMono-OFL.txt`.
  - **Material Icons** (`./vendored/web-design-wavefront/assets/icons.svg`, and the few outlines in `design_language.css` that `ICONS.txt` lists): Copyright Google. Licensed under Apache License 2.0. See `./vendored/web-design-wavefront//assets/icons-LICENSE.txt`.

  
## Disclosure

> **Note**: This entire project was written by AI (Claude Code: Opus 5.6). All code, architecture decisions, and implementation details were generated through AI assistance.
>
> I am a strong advocate for never mixing generated code into real repos. Projects like these should clearly disclose as such. I even have separate Github accounts for AI projects vs handwritten ones.