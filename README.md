<!-- markdownlint-disable first-line-heading -->
<!-- markdownlint-disable fenced-code-language -->
<!-- markdownlint-disable no-inline-html -->

[![GitHub Release](https://img.shields.io/github/release/dermotduffy/advanced-camera-card.svg?style=flat-square)](https://github.com/dermotduffy/advanced-camera-card/releases)
[![CI Status](https://img.shields.io/github/actions/workflow/status/dermotduffy/advanced-camera-card/ci.yml?style=flat-square)](https://github.com/dermotduffy/advanced-camera-card/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/dermotduffy/advanced-camera-card.svg?style=flat-square)](LICENSE)
[![HACS](https://img.shields.io/badge/HACS-default-orange.svg?style=flat-square)](https://hacs.xyz)
[![Sponsor](https://img.shields.io/static/v1?label=Sponsor&message=%E2%9D%A4&logo=GitHub&color=%23fe8e86&style=flat-square)](https://github.com/sponsors/dermotduffy)

<img src="https://raw.githubusercontent.com/dermotduffy/advanced-camera-card/main/docs/images/advanced-camera-card.png" alt="Advanced Camera Card" width="500px">

# Advanced Camera Card

Formerly known as: `Frigate Card`

> [!NOTE]
>
> **Modified fork.** This is a modified version of
> [dermotduffy/advanced-camera-card](https://github.com/dermotduffy/advanced-camera-card)
> (MIT License, copyright (c) 2021 Dermot Duffy -- see [LICENSE](LICENSE)). It
> adds a half-duplex (push-to-talk) microphone mode for cameras that cannot talk
> and listen at the same time: see
> [`live.microphone.mode`](docs/configuration/live.md#microphone) and
> [Half-duplex cameras](docs/usage/2-way-audio.md#half-duplex-cameras). It is
> otherwise unchanged and is not supported by the original author.

A comprehensive camera card for Home Assistant.

- Live viewing of multiple cameras.
- Clips, snapshot and review browsing via mini-gallery.
- Automatic updating to continually show latest clip / snapshot.
- Support for filtering events by zone and label.
- Arbitrary entity access via menu (e.g. motion sensor access).
- Fullscreen mode.
- Grid or carousel/swipeable media, thumbnails and cameras.
- Direct media downloads.
- Lovelace visual editing.
- Full [Picture Elements](https://www.home-assistant.io/dashboards/picture-elements/) support.
- Theme friendly.

See [full documentation](https://dermotduffy.github.io/advanced-camera-card).
