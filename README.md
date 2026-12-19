# Multiverse RP

Multiverse RP is a self-hosted AI roleplay frontend with per-character stories, pinned facts, lorebooks, and rolling memory. Bring your own hosted AI provider or a compatible local model server.

## Download

Choose **Linux Complete** or **Windows Portable** from the GitHub release.

- For **Linux**, see the install guide and the service configuration in `linux/`.
- For **Windows**, extract the complete package and run `Start Multiverse RP.bat`. The launcher prepares a local Python runtime on first launch if required.

The source archive contains the application code. Use the complete downloads for the bundled Semantic Recall model and release setup files.

## Repository layout

| Path | Contents |
| --- | --- |
| `linux/multiverse-rp/` | Web frontend, Gallery backend, provider configuration, and service scripts |
| `windows/Multiverse RP/app/` | Portable web frontend |
| `windows/Multiverse RP/server/` | Portable Python server, Gallery API, and provider configuration |
| `windows/Multiverse RP/` | Windows launch and setup scripts |

See [CHANGELOG.md](CHANGELOG.md) for the v63z changes and upgrade instructions.
